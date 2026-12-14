/**
 * O caminho de cada demanda em andamento até o próximo gate humano: as Etapas que faltam, na ordem do SDLC, até a que
 * tem gate do Auditor (ou até a espera do merge humano do PR final), com os tickets que já existem para elas. Na
 * execução, cada rodada pronta é uma trilha, e o gate mais próximo é o do primeiro `gate_pr` a ser alcançado. O caminho
 * até o fim segue em fila única: o que falta das rodadas, uma depois da outra, e então a revisão e o encerramento da demanda.
 */
import { CATALOGO_DE_ETAPAS, type EtapaTicket, type NomeGate, ORDEM_DO_SDLC } from "../../etapas/publico.ts";
import {
  desdeAReabertura,
  etapaDoEstado,
  gateQueEsperaGenteNaRodada,
  POLITICA_DE_TENTATIVAS,
  type ResumoDaDemanda,
  tentativasDoTicket,
  type TicketDemanda,
} from "../../processo/publico.ts";

const GATE_DO_MERGE_HUMANO = "aguardando_merge_humano";

/** O gate do Auditor que cada Etapa com gate humano declara: a espera dele é de gente, não de trabalho. */
export const GATE_HUMANO_DA_ETAPA: ReadonlyMap<string, NomeGate> = new Map(
  Object.values(CATALOGO_DE_ETAPAS).flatMap(({ nome, gate }) =>
    gate?.decisor === "auditor" ? [[nome, gate.nome]] : [],
  ),
);

/** Uma Etapa do caminho: o ticket que já existe para ela (ainda sem concluir) ou nenhum, se a Etapa ainda não abriu. */
export interface PassoDoCaminho {
  etapa: EtapaTicket;
  rodadaId?: number;
  ticket?: TicketDemanda;
}

/** Os passos que faltam até encerrar a demanda, ou por que o fim não tem como ser previsto. */
export type CaminhoAteOFim = { passos: PassoDoCaminho[] } | { semPrevisao: string };

export type CaminhoDaDemanda =
  | { tipo: "fora_da_previsao" }
  | { tipo: "sem_previsao"; motivo: string }
  | { tipo: "ate_o_gate"; gate: string; trilhas: PassoDoCaminho[][]; ateOFim: CaminhoAteOFim };

const POSICAO_DAS_RODADAS_NA_DEMANDA = ORDEM_DO_SDLC.demanda.indexOf("em_execucao");
const ESTADOS_ANTES_DAS_RODADAS: readonly string[] = ORDEM_DO_SDLC.demanda.slice(0, POSICAO_DAS_RODADAS_NA_DEMANDA);
const ETAPAS_DEPOIS_DAS_RODADAS = ORDEM_DO_SDLC.demanda.slice(POSICAO_DAS_RODADAS_NA_DEMANDA + 1) as EtapaTicket[];

const etapasAPartirDe = (ordem: readonly string[], inicio: string): EtapaTicket[] =>
  ordem.slice(ordem.indexOf(inicio)) as EtapaTicket[];

/** As Etapas de `inicio` até a primeira com gate do Auditor, e o nome do gate; sem gate, até a espera do merge humano. */
function etapasAteOGate(ordem: readonly string[], inicio: string): { etapas: EtapaTicket[]; gate: string } {
  const etapas: EtapaTicket[] = [];
  for (const nome of ordem.slice(ordem.indexOf(inicio))) {
    const etapa = nome as EtapaTicket;
    etapas.push(etapa);
    const gate = CATALOGO_DE_ETAPAS[etapa].gate;
    if (gate?.decisor === "auditor") return { etapas, gate: gate.nome };
  }
  return { etapas, gate: GATE_DO_MERGE_HUMANO };
}

const estaPorConcluir = (ticket: TicketDemanda): boolean =>
  ticket.estado !== "concluido" && ticket.estado !== "cancelado";

function passosDaEtapa(resumo: ResumoDaDemanda, etapa: EtapaTicket, rodadaId?: number): PassoDoCaminho[] {
  const tickets = resumo.tickets
    .filter((ticket) => ticket.etapa === etapa && ticket.rodada_id === rodadaId && estaPorConcluir(ticket))
    .sort((a, b) => a.ticket_id - b.ticket_id);
  return tickets.length === 0 ? [{ etapa, rodadaId }] : tickets.map((ticket) => ({ etapa, rodadaId, ticket }));
}

/** A demanda já espera uma pessoa (gate do Auditor, merge do PR final), ou o trabalho dela é externo ou terminou. */
function jaEstaParadaNoGate(resumo: ResumoDaDemanda): boolean {
  const { estado } = resumo.demanda;
  if (estado === "em_execucao") return resumo.rodadas.some((rodada) => gateQueEsperaGenteNaRodada(rodada.estado));
  const etapa = etapaDoEstado(estado);
  return (
    etapa !== estado ||
    CATALOGO_DE_ETAPAS[etapa].executor === "externo" ||
    resumo.encerramento?.aguardando_merge_humano === true
  );
}

function ticketFalhoQueEsperaOAuditor(resumo: ResumoDaDemanda): TicketDemanda | undefined {
  return resumo.tickets.find(
    (ticket) =>
      ticket.estado === "falhou" &&
      POLITICA_DE_TENTATIVAS.proximoPasso(
        ticket.etapa,
        desdeAReabertura(tentativasDoTicket(resumo.tentativas, ticket.ticket_id)),
      ).tipo === "bloquear",
  );
}

/** As rodadas em andamento cujas predecessoras já concluíram: as que podem chegar ao gate sem esperar o Auditor. */
function trilhasDasRodadasProntas(resumo: ResumoDaDemanda): { gate: string; trilhas: PassoDoCaminho[][] }[] {
  const concluida = (rodadaId: number) =>
    resumo.rodadas.some((rodada) => rodada.rodada_id === rodadaId && rodada.estado === "concluida");
  return resumo.rodadas
    .filter(
      (rodada) =>
        rodada.estado !== "concluida" &&
        resumo.dependencias_rodada
          .filter((dependencia) => dependencia.rodada_id === rodada.rodada_id)
          .every((dependencia) => concluida(dependencia.depende_rodada_id)),
    )
    .map((rodada) => {
      const { etapas, gate } = etapasAteOGate(ORDEM_DO_SDLC.rodada, rodada.estado);
      return { gate, trilhas: [etapas.flatMap((etapa) => passosDaEtapa(resumo, etapa, rodada.rodada_id))] };
    });
}

function caminhoAteOFim(resumo: ResumoDaDemanda): CaminhoAteOFim {
  const { estado } = resumo.demanda;
  if (ESTADOS_ANTES_DAS_RODADAS.includes(estado))
    return { semPrevisao: "as rodadas da demanda ainda não foram planejadas" };
  const emExecucao = estado === "em_execucao";
  const etapasDaDemanda = emExecucao ? ETAPAS_DEPOIS_DAS_RODADAS : etapasAPartirDe(ORDEM_DO_SDLC.demanda, estado);
  const rodadasQueFaltam = emExecucao
    ? resumo.rodadas.filter((rodada) => rodada.estado !== "concluida").sort((a, b) => a.rodada_id - b.rodada_id)
    : [];
  return {
    passos: [
      ...rodadasQueFaltam.flatMap((rodada) =>
        etapasAPartirDe(ORDEM_DO_SDLC.rodada, rodada.estado).flatMap((etapa) =>
          passosDaEtapa(resumo, etapa, rodada.rodada_id),
        ),
      ),
      ...etapasDaDemanda.flatMap((etapa) => passosDaEtapa(resumo, etapa)),
    ],
  };
}

/** O caminho da demanda até o próximo gate humano e até o fim, ou por que ela fica fora da previsão ou sem previsão. */
export function caminhoAteOGate(resumo: ResumoDaDemanda): CaminhoDaDemanda {
  if (jaEstaParadaNoGate(resumo)) return { tipo: "fora_da_previsao" };
  const falho = ticketFalhoQueEsperaOAuditor(resumo);
  if (falho) return { tipo: "sem_previsao", motivo: `o ticket ${String(falho.ticket_id)} falhou e espera o Auditor` };
  if (resumo.demanda.estado !== "em_execucao") {
    const { etapas, gate } = etapasAteOGate(ORDEM_DO_SDLC.demanda, resumo.demanda.estado);
    return {
      tipo: "ate_o_gate",
      gate,
      trilhas: [etapas.flatMap((etapa) => passosDaEtapa(resumo, etapa))],
      ateOFim: caminhoAteOFim(resumo),
    };
  }
  const rodadasProntas = trilhasDasRodadasProntas(resumo);
  const [primeira] = rodadasProntas;
  if (primeira === undefined) return { tipo: "sem_previsao", motivo: "nenhuma rodada está pronta para andar" };
  return {
    tipo: "ate_o_gate",
    gate: primeira.gate,
    trilhas: rodadasProntas.flatMap(({ trilhas }) => trilhas),
    ateOFim: caminhoAteOFim(resumo),
  };
}
