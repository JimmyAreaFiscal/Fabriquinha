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
  registrarPRDaRodada,
  submeterEvidencia,
  type TicketDemanda,
} from "../../../processo/publico.ts";
import { encontrado, ErroDeRegra, existe } from "../../../../../shared/nucleo/erros.ts";
import { ticketAtualDaEtapa } from "../../../planejamento/publico.ts";
import { espacoDoTicket, type ProblemasDoPR, type ProjetoDoRepositorio } from "../../../../repositorio/publico.ts";
import { LIMITE_DO_CORPO } from "./documentacao_do_pr/corpo_do_pr.ts";
import { type AutoriaDoPR, montarPRRodada, marcaDoPRRodada } from "./documentacao_do_pr/pr_rodada.ts";
import { produtividadeDaRodada } from "../../../metricas_de_qualidade/publico.ts";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import { anotar, logDaOperacao } from "../../../../../shared/infra/registro.ts";
import { ConferenciaDoPR, linhasDeFalha, montarVerificacoesDaEtapa } from "../../../verificacoes/publico.ts";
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

/** O mesmo teto de palavras do `Markdown` da descrição do ticket. */
const LIMITE_DE_PALAVRAS_DA_DESCRICAO = 1000;
/** O que o título das linhas, as cercas e o aviso das omitidas ocupam depois do que a descrição já diz. */
const PALAVRAS_RESERVADAS_AO_AVISO_DAS_OMITIDAS = 30;

type CheckFalho = ProblemasDoPR["checksFalhos"][number];

/** O nome do arquivo do log do check dentro dos logs da devolução do ticket corretivo dele. */
const arquivoDoLogDoCheck = (nome: string): string => `ci-${nome.replaceAll(/[^\w.-]+/g, "_")}.log`;

/**
 * O log dos passos que falharam do check, ou `undefined` quando a hospedagem não o entrega (CLI sem autenticação, log
 * ainda indisponível, erro dela): o ticket corretivo nasce só com o link e o motivo vai ao log da operação.
 */
async function baixarLogDoCheckFalho(
  repositorio: ModulosDoCiclo["repositorio"],
  projeto: Pick<ProjetoDoRepositorio, "nome" | "raiz_git" | "hospedagem">,
  idDoPR: string,
  check: CheckFalho,
  log: string,
): Promise<string | undefined> {
  try {
    return await repositorio.logDoCheckFalho(projeto, idDoPR, check);
  } catch (erro) {
    anotar(log, `não baixou o log do check ${check.nome}; o ticket corretivo vai só com o link: ${String(erro)}`);
    return undefined;
  }
}

/**
 * A descrição do ticket corretivo do check: o link e, com o log, as primeiras linhas das falhas dele dentro do limite
 * da descrição, com o aviso de quantas omitiu. O arquivo do log segue completo.
 */
function descricaoDoTicketCorretivoDoCheck(
  abertura: string,
  check: CheckFalho,
  logDoCheck: string | undefined,
): string {
  if (logDoCheck === undefined) return abertura;
  const comArquivoDoLog = `${abertura}\n\nO log completo dos passos que falharam está em ${arquivoDoLogDoCheck(check.nome)}, entre os logs da devolução.`;
  const linhasDasFalhas = linhasDeFalha(logDoCheck).flatMap((falha) => falha.split("\n"));
  if (linhasDasFalhas.length === 0) return comArquivoDoLog;
  let palavrasRestantes =
    LIMITE_DE_PALAVRAS_DA_DESCRICAO - palavras(comArquivoDoLog) - PALAVRAS_RESERVADAS_AO_AVISO_DAS_OMITIDAS;
  const linhasMantidas: string[] = [];
  for (const linha of linhasDasFalhas) {
    palavrasRestantes -= palavras(linha);
    if (palavrasRestantes < 0) break;
    linhasMantidas.push(linha);
  }
  const omitidas = linhasDasFalhas.length - linhasMantidas.length;
  const avisoDasOmitidas =
    omitidas > 0 ? `\n\n(${String(omitidas)} linhas de falha omitidas: veja o log completo)` : "";
  return `${comArquivoDoLog}\n\nLinhas das falhas:\n\n\`\`\`\n${linhasMantidas.join("\n")}\n\`\`\`${avisoDasOmitidas}`;
}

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
  fatos: { documentacao_entregue: boolean; conflito: boolean; check_falho: boolean; correcoes?: unknown[] },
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
 * 4. Publica (ou atualiza, pela marca do ticket) o PR da branch da rodada para a da demanda e grava o `pr_aberto`.
 * 5. Confere conflito e checks do PR: com problema volta a `implementar`, sem ele vai ao gate.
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
  const relatorio = produtividadeDaRodada(sessoes.metricas({ demandas: [demanda.id], periodo: {} }), doRodada);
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
    conferencia_do_pr: () => new ConferenciaDoPR(repositorio, projeto, publicado.id, log),
  });
  const problemas = await conferenciaDoPR.conferir();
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
        descricaoDoTicketCorretivoDoCheck(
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
  const ultimoTicketAntes = Math.max(...ag.tickets.map((t) => t.ticket_id));
  const conferido = conferir(banco, relogio, ref, ticket, {
    documentacao_entregue: true,
    conflito: problemas.conflito,
    check_falho: problemas.checksFalhos.length > 0,
    ...(correcoes.length > 0 && { correcoes }),
  });
  const ticketsCorretivos = conferido.tickets
    .filter((t) => t.rodada_id === ref.rodada_id && t.etapa === "implementar" && t.ticket_id > ultimoTicketAntes)
    .sort((a, b) => a.ticket_id - b.ticket_id);
  problemas.checksFalhos.forEach((check, i) => {
    const logDoCheck = logsDosChecksFalhos[i];
    if (logDoCheck === undefined) return;
    const corretivoDoCheck = encontrado(
      ticketsCorretivos[i],
      `a conferência não criou o ticket corretivo do check ${check.nome}`,
      "confira o banco",
    );
    gravarLogsDaDevolucao(raiz, corretivoDoCheck, [{ nome: arquivoDoLogDoCheck(check.nome), texto: logDoCheck }]);
  });
  return conferido;
}
