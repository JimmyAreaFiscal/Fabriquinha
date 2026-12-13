import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";
import { FABRIQUINHA, formatarTicketRef, Endereco, type EtapaTicket } from "../../../etapas/publico.ts";
import { encontrado, ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import type { Ambiente } from "../../../../ambiente/publico.ts";
import { espacoDoTicket } from "../../../../repositorio/publico.ts";
import { escrever, raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { type AgregadoDemanda, carregarDemanda, submeterEvidencia } from "../../../processo/publico.ts";
import { VerificacaoDeFitness, montarVerificacoesDaEtapa } from "../../../verificacoes/publico.ts";
import { projetosCadastrados, type ProjetoConduzido } from "../projetos_cadastrados.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";

interface PedidoDeMatrizFitness {
  etapa: EtapaTicket;
  projeto: ProjetoConduzido;
  ambiente: Ambiente;
  worktree: string;
  dono: ReturnType<typeof Endereco.doTicket>;
  /** Gravado na mesma transação da matriz, antes dela: as duas evidências entram juntas ou nenhuma entra. */
  arquivosAlterados?: object;
}

/**
 * Roda as fitness functions do projeto na worktree e grava a `matriz_fitness` do ticket com o log de cada linha (regravar
 * substitui).
 */
export async function gravarMatrizFitnessDoTicket(
  banco: ModulosDoCiclo["banco"],
  { etapa, projeto, ambiente, worktree, dono, arquivosAlterados }: PedidoDeMatrizFitness,
): Promise<void> {
  const { fitness: verificacaoDeFitness } = montarVerificacoesDaEtapa(etapa, {
    fitness: () => new VerificacaoDeFitness(projeto),
  });
  const fitness = await verificacaoDeFitness.coletar({ ambiente, worktree });
  const linhas = (fitness.dados.linhas as Record<string, unknown>[]).map((l) => ({
    ...l,
    log: `${String(l.nome)}.log`,
  }));

  const pastaDosLogs = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-logs-")));
  try {
    const caminhosDosLogs = fitness.logs.map(({ nome, texto }) => {
      const caminho = join(pastaDosLogs, nome);
      writeFileSync(caminho, texto);
      return caminho;
    });
    const origens = {
      worktree: pastaDosLogs,
      saida: pastaDosLogs,
      fora: "da pasta dos logs",
      copie: "a pasta dos logs",
    };
    escrever(banco, () => {
      const evidencias = [
        ...(arquivosAlterados ? [["arquivos_alterados", arquivosAlterados, []] as const] : []),
        ["matriz_fitness", { linhas }, caminhosDosLogs] as const,
      ];
      for (const [tipo, dados, anexos] of evidencias) {
        const avaliacao = submeterEvidencia(banco, { tipo, dono, produtor: FABRIQUINHA, dados, anexos }, { origens });
        if (avaliacao.resultado === "recusada")
          throw new ErroDeRegra(avaliacao.motivo, "corrija o que a fitness apontou");
      }
    });
  } finally {
    rmSync(pastaDosLogs, { recursive: true, force: true });
  }
}

type AlteracoesDoEspaco = Awaited<ReturnType<ModulosDoCiclo["repositorio"]["alteracoesDoEspaco"]>>;

/**
 * O `arquivos_alterados` das alterações, cada arquivo com o caminho que o plano deu aos tickets indicados que o casou, e
 * os caminhos do plano que ninguém tocou.
 */
export function arquivosAlteradosComPrevistos(
  ag: AgregadoDemanda,
  ticketsDoPlano: ReadonlySet<number>,
  { base, head, arquivos }: AlteracoesDoEspaco,
): object {
  const previstos = [
    ...new Set(ag.caminhos_ticket.filter((c) => ticketsDoPlano.has(c.ticket_id)).map((c) => c.caminho)),
  ];
  const casa = (a: (typeof arquivos)[number], padrao: string) =>
    matchesGlob(a.caminho, padrao) || (a.caminhoAnterior !== undefined && matchesGlob(a.caminhoAnterior, padrao));
  return {
    base,
    head,
    arquivos: arquivos.map((a) => ({
      caminho: a.caminho,
      status: a.status,
      adicionadas: a.adicionadas,
      removidas: a.removidas,
      previsto: previstos.find((p) => casa(a, p)) ?? null,
    })),
    previstosNaoTocados: previstos.filter((p) => !arquivos.some((a) => casa(a, p))),
  };
}

/**
 * `arquivos_alterados` e `matriz_fitness` da rodada do ticket revisor, gravadas como evidência dele (regravar substitui).
 * Devolve o Espaço da rodada que ela criou para rodar a fitness.
 */
export async function prepararRevisaoRodada(
  { banco, repositorio }: Pick<ModulosDoCiclo, "banco" | "repositorio">,
  ref: { demanda_id: string; ticket_id: number },
): Promise<{ pasta: string; ambiente: Ambiente }> {
  const { demanda_id, ticket_id } = ref;
  const ag = carregarDemanda(banco, demanda_id);
  const { rodada_id } = encontrado(
    ag.tickets.find((t) => t.ticket_id === ticket_id),
    `o ticket ${formatarTicketRef(ref)} não existe`,
    "use um ticket da demanda",
  );
  if (rodada_id === undefined) {
    throw new ErroDeRegra(
      `o ticket ${formatarTicketRef(ref)} não é de uma rodada`,
      "use o ticket revisar_rodada de uma rodada da demanda",
    );
  }
  const projeto = projetosCadastrados().carregarProjeto(banco, ag.demanda.projeto);

  const raiz = raizDo(banco);
  const espacoDaRodada = espacoDoTicket(ag, { rodada_id }, projeto, raiz);
  const { pasta: worktree, ambiente } = await repositorio.prepararEspaco(projeto, espacoDaRodada, `${raiz}/log`);

  const delRodada = new Set(
    ag.tickets.filter((t) => t.rodada_id === rodada_id && t.etapa === "implementar").map((t) => t.ticket_id),
  );
  const alterados = arquivosAlteradosComPrevistos(
    ag,
    delRodada,
    await repositorio.alteracoesDoEspaco(projeto, espacoDaRodada),
  );

  await gravarMatrizFitnessDoTicket(banco, {
    etapa: "revisar_rodada",
    projeto,
    ambiente,
    worktree,
    dono: Endereco.doTicket(demanda_id, ticket_id),
    arquivosAlterados: alterados,
  });
  return { pasta: worktree, ambiente };
}
