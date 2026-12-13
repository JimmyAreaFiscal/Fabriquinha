/**
 * As métricas de cada persona (I-345): a média das notas do PR e os PRs reprovados de cada persona que atuou na rodada,
 * as reprovações do planejamento da persona do `planejar`, as reprovações técnicas e as devoluções do Auditor das
 * Tentativas da execução dela, e o Uso das execuções. A execução sem persona (anterior à atribuição) fica fora.
 */
import { Uso } from "../../../../sessoes/publico.ts";
import type { Tentativa } from "../../../processo/publico.ts";
import { CATALOGO_DE_ETAPAS, etapaDonaDoGate } from "../../../etapas/publico.ts";
import { noPeriodo, type Recorte } from "../../nucleo/metrica.ts";
import {
  type EscopoDosFatos,
  escopoDoRecorte,
  lerDecisoesDoRecorte,
  lerExecucoesDoEscopo,
  lerTentativasDoEscopo,
  type OrigemDosFatos,
  ticketsCitados,
} from "../leitura_dos_fatos.ts";

const ETAPAS_QUE_ATUAM_NA_RODADA: ReadonlySet<string> = new Set(
  Object.values(CATALOGO_DE_ETAPAS)
    .filter((definicao) => definicao.fase === "desenvolvimento")
    .map((definicao) => definicao.nome),
);

export interface MetricasDaPersona {
  persona_id: number;
  /** `null` sem nota. */
  media_das_notas_do_pr: number | null;
  prs_reprovados: number;
  reprovacoes_no_planejamento: number;
  reprovacoes_tecnicas: number;
  devolucoes_do_auditor: number;
  execucoes: number;
  falhas: number;
  duracaoMs: number;
  uso: Uso;
}

interface Acumulado {
  somaDasNotas: number;
  quantidadeDeNotas: number;
  prs_reprovados: number;
  reprovacoes_no_planejamento: number;
  reprovacoes_tecnicas: number;
  devolucoes_do_auditor: number;
  execucoes: number;
  falhas: number;
  duracaoMs: number;
  uso: Uso;
}

const chaveDaRodada = (demandaId: string, rodadaId: number | null) => `${demandaId}\0${String(rodadaId)}`;
const chaveDoTicket = (demandaId: string, ticketId: number) => `${demandaId}\0${String(ticketId)}`;

function agruparPersonasPor<Fato extends { persona_id: number | null }>(
  fatos: readonly Fato[],
  chaveDoFato: (fato: Fato) => string,
): Map<string, Set<number>> {
  const personasPorChave = new Map<string, Set<number>>();
  for (const fato of fatos) {
    if (fato.persona_id === null) continue;
    const chave = chaveDoFato(fato);
    personasPorChave.set(chave, (personasPorChave.get(chave) ?? new Set()).add(fato.persona_id));
  }
  return personasPorChave;
}

/** As métricas de cada persona com execução ou fato atribuído no escopo, na ordem do id da persona. */
function metricasPorPersonaDoEscopo(escopo: EscopoDosFatos): MetricasDaPersona[] {
  const { execucoes, usoPorExecucao } = lerExecucoesDoEscopo(escopo);
  const ticketDe = ticketsCitados(escopo);
  const execucoesComEtapa = execucoes.map((execucao) => ({
    ...execucao,
    ...ticketDe(execucao.demanda_id, execucao.ticket_id),
  }));
  const personasDaRodada = agruparPersonasPor(
    execucoesComEtapa.filter(({ etapa }) => ETAPAS_QUE_ATUAM_NA_RODADA.has(etapa)),
    ({ demanda_id, rodada_id }) => chaveDaRodada(demanda_id, rodada_id),
  );
  const personasDoTicket = agruparPersonasPor(execucoesComEtapa, ({ demanda_id, ticket_id }) =>
    chaveDoTicket(demanda_id, ticket_id),
  );
  const personaDaExecucao = new Map(execucoes.map(({ id, persona_id }) => [id, persona_id]));

  const acumulados = new Map<number, Acumulado>();
  const daPersona = (personaId: number): Acumulado => {
    const existente = acumulados.get(personaId);
    if (existente) return existente;
    const novo: Acumulado = {
      somaDasNotas: 0,
      quantidadeDeNotas: 0,
      prs_reprovados: 0,
      reprovacoes_no_planejamento: 0,
      reprovacoes_tecnicas: 0,
      devolucoes_do_auditor: 0,
      execucoes: 0,
      falhas: 0,
      duracaoMs: 0,
      uso: Uso.vazio(),
    };
    acumulados.set(personaId, novo);
    return novo;
  };

  const etapaDoGateDoPr = etapaDonaDoGate("gate_pr");
  const etapaDoGateDoPlanejamento = etapaDonaDoGate("gate_planejamento");
  for (const decisao of lerDecisoesDoRecorte(escopo)) {
    if (decisao.etapa === etapaDoGateDoPr) {
      const { rodada_id } = ticketDe(decisao.demanda_id, decisao.ticket_id);
      for (const personaId of personasDaRodada.get(chaveDaRodada(decisao.demanda_id, rodada_id)) ?? []) {
        const persona = daPersona(personaId);
        if (decisao.reprovada) persona.prs_reprovados += 1;
        else if (decisao.nota !== null) {
          persona.somaDasNotas += decisao.nota;
          persona.quantidadeDeNotas += 1;
        }
      }
    } else if (decisao.etapa === etapaDoGateDoPlanejamento && decisao.reprovada) {
      for (const personaId of personasDoTicket.get(chaveDoTicket(decisao.demanda_id, decisao.ticket_id)) ?? [])
        daPersona(personaId).reprovacoes_no_planejamento += 1;
    }
  }

  const tentativas = lerTentativasDoEscopo(escopo);
  const personaDaExecucaoDaTentativa = (tentativa: Tentativa) =>
    tentativa.processo_id === undefined ? undefined : personaDaExecucao.get(tentativa.processo_id);
  const personaDaReaberturaDoAuditor = (reabertura: Tentativa) =>
    tentativas
      .filter(
        (anterior) =>
          anterior.ticket.demanda_id === reabertura.ticket.demanda_id &&
          anterior.ticket.ticket_id === reabertura.ticket.ticket_id &&
          anterior.numero < reabertura.numero &&
          typeof personaDaExecucaoDaTentativa(anterior) === "number",
      )
      .toSorted((a, b) => b.numero - a.numero)
      .map(personaDaExecucaoDaTentativa)[0];
  for (const tentativa of tentativas) {
    const personaId =
      tentativa.processo_id === undefined && tentativa.instrucao !== undefined
        ? personaDaReaberturaDoAuditor(tentativa)
        : personaDaExecucaoDaTentativa(tentativa);
    if (typeof personaId !== "number" || !noPeriodo(tentativa.inicio, escopo.periodo)) continue;
    if (tentativa.resultado?.tipo === "reprovacao") daPersona(personaId).reprovacoes_tecnicas += 1;
    if (tentativa.instrucao !== undefined) daPersona(personaId).devolucoes_do_auditor += 1;
  }

  for (const execucao of execucoes) {
    if (execucao.persona_id === null || !noPeriodo(execucao.inicio, escopo.periodo)) continue;
    const persona = daPersona(execucao.persona_id);
    persona.execucoes += 1;
    if (execucao.falha) persona.falhas += 1;
    persona.duracaoMs += execucao.duracaoMs;
    persona.uso = persona.uso.somar(usoPorExecucao.get(execucao.id) ?? Uso.vazio());
  }

  return [...acumulados]
    .toSorted(([a], [b]) => a - b)
    .map(([persona_id, { somaDasNotas, quantidadeDeNotas, ...resto }]) => ({
      persona_id,
      media_das_notas_do_pr: quantidadeDeNotas === 0 ? null : somaDasNotas / quantidadeDeNotas,
      ...resto,
    }));
}

/** As métricas por persona do recorte; a demanda inexistente falha, como nas demais Métricas. */
export const metricasPorPersona = (origem: OrigemDosFatos, recorte: Recorte): MetricasDaPersona[] =>
  metricasPorPersonaDoEscopo(escopoDoRecorte(origem, recorte));
