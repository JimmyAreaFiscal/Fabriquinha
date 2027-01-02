/**
 * Serviço Encerramento da rodada (comparacao-sdlc-implementacao.md §§4 e 6): o que a `ConducaoDeEncerrarRodada` faz depois do
 * agente (documentação) até o gate do PR: relatório de produtividade, ponta da demanda (D04), PR da rodada, `pr_aberto` e
 * conferência. A decisão do Auditor sobre o PR fica fora. Tickets e rodadas só pelo endereço público (D09).
 */
import type { DatabaseSync } from "node:sqlite";
import { FABRIQUINHA, formatarRodadaRef, formatarTicketRef, Endereco } from "../../../etapas/publico.ts";
import {
  type AgregadoDemanda,
  carregarDemanda,
  conferirPRDaRodada,
  registrarEsperaDoAvalNaRodada,
  registrarPRDaRodada,
  submeterEvidencia,
  ticketAtualDaEtapa,
  type TicketDemanda,
  metricasDosTickets,
} from "../../../processo/publico.ts";
import { encontrado, ErroDeRegra, existe } from "../../../../../shared/nucleo/erros.ts";
import { correcaoDoComentario, fundamentoDaRodada, gravarComentarioDaRodada } from "./comentarios_da_rodada.ts";
import { postarRespostas, separarThreadsEProporRespostas } from "../encerrar_demanda/respostas_aos_comentarios.ts";
import { espacoDoTicket } from "../../../../repositorio/publico.ts";
import { LIMITE_DO_CORPO } from "./documentacao_do_pr/corpo_do_pr.ts";
import { type AutoriaDoPR, montarPRRodada, marcaDoPRRodada } from "./documentacao_do_pr/pr_rodada.ts";
import { produtividadeDaRodada } from "../../../metricas_de_qualidade/publico.ts";
import { escrever, raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { anotar, logDaOperacao } from "../../../../../shared/infra/registro.ts";
import {
  arquivoDoLogDoCheck,
  baixarLogDoCheckFalho,
  ConferenciaDoPR,
  descricaoDoCheckFalho,
  montarVerificacoesDaEtapa,
} from "../verificacoes/publico.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import { buscarPersona, type SessoesDeAgente } from "../../../../sessoes/publico.ts";
import { gravarLogsDaDevolucao } from "../implementar/logs_da_devolucao.ts";
import { execucoesDoTicket } from "../politica_dos_agentes/processo_do_ticket.ts";
import { projetosCadastrados } from "../projetos_cadastrados.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";

export interface RefRodada {
  demanda_id: string;
  rodada_id: number;
}

/** Tempo máximo do resumo do contexto do PR; passado, o PR vai sem o contexto. */
const LIMITE_RESUMO_MS = 3 * 60_000;

/**
 * O contexto do PR (demanda, tickets e custo) resumido por uma chamada do pi com o modelo padrão. O Uso da consulta conta
 * para a rodada: vai à última execução do `encerrar_rodada`, que é da rodada.
 */
async function resumirContextoDoPR(
  sessoes: SessoesDeAgente,
  ticket: TicketDemanda,
  contexto: string,
  limite: number,
): Promise<string | undefined> {
  const prompt = [
    `Resuma, em português e em Markdown, o contexto do pull request abaixo em no máximo ${String(limite)} caracteres.`,
    "Mantenha o porquê da demanda, os endereços (como I-206.R2 e I-206.T3) e o custo total.",
    "Não use títulos (#). Responda só com o resumo.",
    contexto,
  ].join("\n\n");
  const execucaoDoEncerramento = execucoesDoTicket(sessoes, ticket).at(-1);
  const saida = await sessoes.consultar({
    prompt,
    limiteMs: LIMITE_RESUMO_MS,
    ...(execucaoDoEncerramento && { execucao: execucaoDoEncerramento.id }),
  });
  return saida?.trim();
}

/** A rodada em `encerrar_rodada`, numa demanda em `em_execucao`. */
function rodadaEmEncerramento(ag: AgregadoDemanda, ref: RefRodada) {
  const rodada = existe(
    ag.rodadas.find((r) => r.rodada_id === ref.rodada_id),
    `a rodada ${formatarRodadaRef(ref)} não existe`,
    "use uma rodada da demanda",
  );
  if (ag.demanda.estado !== "em_execucao" || rodada.estado !== "encerrar_rodada") {
    throw new ErroDeRegra(
      `a rodada ${formatarRodadaRef(ref)} está em ${rodada.estado} e a demanda em ${ag.demanda.estado}`,
      "só se encerra a rodada em encerrar_rodada, numa demanda em em_execucao",
    );
  }
  return rodada;
}

/** O `encerrar_rodada` atual da rodada em encerramento, em execução. */
function encerramentoEmExecucao(ag: AgregadoDemanda, ref: RefRodada) {
  const ticket = existe(
    ticketAtualDaEtapa(ag, "encerrar_rodada", ref.rodada_id),
    `a rodada ${formatarRodadaRef(ref)} não tem ticket encerrar_rodada`,
    "confira o estado da rodada",
  );
  if (ticket.estado !== "em_execucao") {
    throw new ErroDeRegra(
      `o ticket ${formatarTicketRef(ticket)} está ${ticket.estado}`,
      "só o encerrar_rodada em_execucao segue",
    );
  }
  return ticket;
}

/** Uma correção da rodada: id local, na rodada, sem dependências (o domínio renumera). */
const correcao = (ref: RefRodada, n: number, titulo: string, descricao: string, arquivos_previstos: string[] = []) => ({
  demanda_id: ref.demanda_id,
  ticket_id: n,
  rodada_id: ref.rodada_id,
  titulo: titulo.replaceAll(/\s+/g, " ").slice(0, 120),
  descricao,
  arquivos_previstos,
});

/** As evidências do encerramento não têm anexo: nenhuma origem é lida. */
const SEM_ORIGEM_DE_ANEXO = { worktree: "", saida: "", fora: "", copie: "" };

/** Submete a evidência da Fabriquinha ao ticket; a recusa sobe como erro, que falha o ticket, e nada é gravado. */
function submeterEvidenciaDoEncerramento(
  banco: DatabaseSync,
  ticket: TicketDemanda,
  tipo: "relatorio_produtividade" | "pr_aberto",
  dados: unknown,
): void {
  const avaliacao = submeterEvidencia(
    banco,
    {
      tipo,
      dono: Endereco.doTicket(ticket.demanda_id, ticket.ticket_id),
      produtor: FABRIQUINHA,
      dados,
      anexos: [],
    },
    { origens: SEM_ORIGEM_DE_ANEXO },
  );
  if (avaliacao.resultado === "recusada") {
    throw new ErroDeRegra(avaliacao.motivo, `corrija o ${tipo} do encerramento da rodada e reabra o ticket`);
  }
}

/** Os fatos da conferência vão ao domínio, que volta a `implementar` com as correções ou leva ao gate. */
function conferir(
  banco: DatabaseSync,
  relogio: Relogio,
  ref: RefRodada,
  ticket: TicketDemanda,
  fatos: {
    documentacao_entregue: boolean;
    conflito: boolean;
    check_falho: boolean;
    comentario_aberto: boolean;
    correcoes?: unknown[];
  },
): AgregadoDemanda {
  return conferirPRDaRodada(
    banco,
    ref.demanda_id,
    { ...ref, ticket_id: ticket.ticket_id, ...fatos },
    FABRIQUINHA,
    relogio,
  );
}

/**
 * Conclui o `encerrar_rodada` em execução até a conferência do PR. Repetível: o ticket não muda antes dela.
 * 1. Sem `mensagem_pr` e `aula_codigo` do ticket, o domínio recusa a conferência e o ticket segue em execução.
 * 2. Grava o `relatorio_produtividade`.
 * 3. Incorpora a ponta da demanda (D04); conflito volta a `implementar` com uma correção para o merge, sem PR.
 * 4. Publica (ou atualiza, pela marca do ticket) o PR da branch da rodada para a da demanda, vinculado aos
 *    itens do Boards da demanda, e grava o `pr_aberto`.
 * 5. Confere conflito, checks e comentários abertos do PR. A thread já tratada ganha resposta proposta.
 * 6. Com problema ou thread nova volta a `implementar`. Sem eles: com resposta sem o aval do Auditor, o ticket volta a
 *    `aberto`; aceitas, são postadas e resolvidas e o PR é conferido de novo; sem resposta a dar, vai ao gate.
 * O erro sobe para a condução falhar o ticket; o `pr_aberto` só existe com o PR publicado.
 */
export async function conferirEncerramentoRodada(
  modulos: Pick<ModulosDoCiclo, "banco" | "repositorio" | "sessoes">,
  relogio: Relogio,
  ref: RefRodada,
): Promise<AgregadoDemanda> {
  const { banco } = modulos;
  const ag = carregarDemanda(banco, ref.demanda_id);
  const rodada = rodadaEmEncerramento(ag, ref);
  const ticket = encerramentoEmExecucao(ag, ref);
  const entregue = (tipo: string) => ag.evidencias.some((e) => e.ticket_id === ticket.ticket_id && e.tipo === tipo);
  if (!entregue("mensagem_pr") || !entregue("aula_codigo")) {
    return conferir(banco, relogio, ref, ticket, {
      documentacao_entregue: false,
      conflito: false,
      check_falho: false,
      comentario_aberto: false,
    });
  }
  return publicarEConferir(modulos, relogio, ag, ref, rodada.branch, ticket);
}

/** A persona e o modelo e o effort da última execução do ticket; `undefined` na execução anterior às personas. */
function autoriaDaUltimaExecucao(
  banco: DatabaseSync,
  sessoes: SessoesDeAgente,
  ticket: TicketDemanda,
): AutoriaDoPR | undefined {
  const execucao = execucoesDoTicket(sessoes, ticket).at(-1);
  if (execucao?.persona_id === undefined) return undefined;
  const persona = encontrado(
    buscarPersona(banco, execucao.persona_id),
    `a persona ${String(execucao.persona_id)} da execução ${execucao.id} não existe`,
    "confira o banco",
  );
  return { persona, configuracao_agente: execucao.configuracao_agente };
}

async function publicarEConferir(
  { banco, repositorio, sessoes }: Pick<ModulosDoCiclo, "banco" | "repositorio" | "sessoes">,
  relogio: Relogio,
  ag: AgregadoDemanda,
  ref: RefRodada,
  branchRodada: string,
  ticket: TicketDemanda,
): Promise<AgregadoDemanda> {
  const { demanda } = ag;
  const refRodada = formatarRodadaRef(ref);
  const projeto = projetosCadastrados().carregarProjeto(banco, demanda.projeto);
  const raiz = raizDo(banco);
  const log = logDaOperacao(raiz, `encerramento-${refRodada}`);

  const doRodada = ag.tickets.filter((t) => t.rodada_id === ref.rodada_id);
  const relatorio = produtividadeDaRodada(
    metricasDosTickets(sessoes, { demandas: [demanda.id], periodo: {} }),
    doRodada,
  );
  submeterEvidenciaDoEncerramento(banco, ticket, "relatorio_produtividade", relatorio);

  const espaco = espacoDoTicket(ag, { rodada_id: ref.rodada_id }, projeto, raiz);
  const { atualizacao } = await repositorio.prepararEspaco(projeto, espaco, log, { atualizarComBase: true });
  if (atualizacao?.status === "conflito") {
    const arquivosEmConflito = atualizacao.arquivos.join(", ");
    const correcoes = [
      correcao(
        ref,
        1,
        `Resolver o conflito da ${refRodada} com ${demanda.branch}`,
        `A ${refRodada} não incorpora a ponta de ${demanda.branch}: ${arquivosEmConflito} conflita(m). ` +
          "Resolva o conflito de todos na rodada.",
        atualizacao.arquivos,
      ),
    ];
    return conferir(banco, relogio, ref, ticket, {
      documentacao_entregue: true,
      conflito: true,
      check_falho: false,
      comentario_aberto: false,
      correcoes,
    });
  }

  const pr = await montarPRRodada(
    ag,
    ref.rodada_id,
    ticket.ticket_id,
    relatorio,
    LIMITE_DO_CORPO[projeto.hospedagem],
    async (contexto, limite) => {
      const resumo = await resumirContextoDoPR(sessoes, ticket, contexto, limite);
      if (resumo === undefined || resumo.length > limite) {
        anotar(log, `${refRodada}: o pi não resumiu o contexto do PR em ${String(limite)} caracteres; vai sem ele`);
      }
      return resumo;
    },
    autoriaDaUltimaExecucao(banco, sessoes, ticket),
  );
  const recusarCommitOrfao = (orfao: string) =>
    new ErroDeRegra(
      `a branch ${branchRodada} tem o commit ${orfao.slice(0, 12)}, que nenhum ticket de desenvolvimento da ${refRodada} registrou: ` +
        "um agente commitou fora do desenvolvimento, e esse commit não sobe no PR",
      `desfaça com git -C ${espaco.pasta} reset --hard HEAD~1, repetindo até a HEAD ` +
        "ser um commit de ticket da Fabriquinha, e reabra o ticket",
    );
  const anteriores = new Set<number | undefined>(
    doRodada.filter((t) => t.etapa === "encerrar_rodada" && t.ticket_id < ticket.ticket_id).map((t) => t.ticket_id),
  );
  const conhecidos = ag.evidencias
    .filter((e) => e.tipo === "pr_aberto" && anteriores.has(e.ticket_id))
    .map((e) => (e.dados as { id: string }).id);
  const publicado = await repositorio.publicarPR(
    projeto,
    espaco,
    {
      titulo: pr.titulo,
      corpo: pr.publicado,
      conhecidos,
      marca: marcaDoPRRodada(demanda.id, ticket.ticket_id),
      itens: demanda.itens_do_boards?.map(({ numero }) => numero),
      tickets: doRodada.filter((t) => t.etapa === "implementar").map((t) => t.ticket_id),
      recusarCommitOrfao,
    },
    log,
  );
  submeterEvidenciaDoEncerramento(banco, ticket, "pr_aberto", {
    ...publicado,
    hospedagem: projeto.hospedagem,
    base: demanda.branch,
    corpoCompleto: pr.completo,
    condensado: pr.completo !== pr.publicado,
  });
  registrarPRDaRodada(banco, demanda.id, ref.rodada_id, {
    numero: Number(publicado.id),
    url: publicado.url,
    head: publicado.head,
    estado: "aberto",
    atualizado_em: relogio.agora(),
  });
  anotar(log, `${refRodada}: PR ${publicado.id} publicado, ${publicado.url}`);

  const { conferencia_do_pr: conferenciaDoPR } = montarVerificacoesDaEtapa("encerrar_rodada", {
    conferencia_do_pr: () =>
      new ConferenciaDoPR(repositorio, projeto, publicado.id, log, { lerComentariosAbertos: true }),
  });
  const problemas = await conferenciaDoPR.conferir();
  const { novas, respostas } = await separarThreadsEProporRespostas(
    { banco, repositorio, sessoes },
    ag,
    projeto,
    Number(publicado.id),
    problemas.comentariosAbertos,
    fundamentoDaRodada,
  );
  const logsDosChecksFalhos: (string | undefined)[] = [];
  for (const check of problemas.checksFalhos) {
    logsDosChecksFalhos.push(await baixarLogDoCheckFalho(repositorio, projeto, publicado.id, check, log));
  }
  const correcoes = [
    ...(problemas.conflito
      ? [
          correcao(
            ref,
            1,
            `Resolver o conflito do PR da ${refRodada} com ${demanda.branch}`,
            `O PR ${publicado.url} da ${refRodada} conflita com ${demanda.branch}. Resolva o conflito na rodada.`,
          ),
        ]
      : []),
    ...problemas.checksFalhos.map((check, i) =>
      correcao(
        ref,
        i + 1 + Number(problemas.conflito),
        `Corrigir o check ${check.nome} do PR da ${refRodada}`,
        descricaoDoCheckFalho(
          `O check ${check.nome} falhou no PR ${publicado.url} da ${refRodada}${[check.url]
            .filter((u): u is string => Boolean(u))
            .map((u) => ` (${u})`)
            .join("")}. Corrija a causa.`,
          check,
          logsDosChecksFalhos[i],
        ),
      ),
    ),
  ];
  const correcoesAntesDosComentarios = correcoes.length;
  for (const [i, comentario] of novas.entries()) {
    const { titulo, descricao } = correcaoDoComentario(ref, publicado.url, comentario);
    correcoes.push(correcao(ref, correcoesAntesDosComentarios + i + 1, titulo, descricao));
  }
  if (correcoes.length === 0 && respostas.some((r) => r.estado === "proposta")) {
    const encerramento = { ...ref, ticket_id: ticket.ticket_id };
    return registrarEsperaDoAvalNaRodada(banco, demanda.id, encerramento, FABRIQUINHA, relogio);
  }
  if (correcoes.length === 0 && respostas.length > 0) {
    await postarRespostas({ banco, repositorio, sessoes }, projeto, respostas);
    return conferirEncerramentoRodada({ banco, repositorio, sessoes }, relogio, ref);
  }
  const ultimoTicketAntes = Math.max(...ag.tickets.map((t) => t.ticket_id));
  const { conferido, ticketsCorretivos } = escrever(banco, () => {
    const conferido = conferir(banco, relogio, ref, ticket, {
      documentacao_entregue: true,
      conflito: problemas.conflito,
      check_falho: problemas.checksFalhos.length > 0,
      comentario_aberto: novas.length > 0,
      ...(correcoes.length > 0 && { correcoes }),
    });
    const ticketsCorretivos = conferido.tickets
      .filter((t) => t.rodada_id === ref.rodada_id && t.etapa === "implementar" && t.ticket_id > ultimoTicketAntes)
      .sort((a, b) => a.ticket_id - b.ticket_id);
    novas.forEach((comentario, i) => {
      const corretivo = encontrado(
        ticketsCorretivos[correcoesAntesDosComentarios + i],
        `a conferência não criou o ticket corretivo do comentário ${comentario.url}`,
        "confira o banco",
      );
      const destino = { ...ref, pr: Number(publicado.id), ticket_id: corretivo.ticket_id };
      gravarComentarioDaRodada(banco, destino, comentario);
    });
    return { conferido, ticketsCorretivos };
  });
  problemas.checksFalhos.forEach((check, i) => {
    const logDoCheck = logsDosChecksFalhos[i];
    if (logDoCheck === undefined) return;
    const corretivoDoCheck = encontrado(
      ticketsCorretivos[i + Number(problemas.conflito)],
      `a conferência não criou o ticket corretivo do check ${check.nome}`,
      "confira o banco",
    );
    gravarLogsDaDevolucao(raiz, corretivoDoCheck, [{ nome: arquivoDoLogDoCheck(check.nome), texto: logDoCheck }]);
  });
  return conferido;
}
