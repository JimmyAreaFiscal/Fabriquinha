import { z } from "zod";
import {
  CICLO_DA_DEMANDA,
  type CondicaoDeRetomada,
  type ContextoDaRetomada,
  EstadoDemanda,
  estaOcupado,
  etapaDoEstado,
  gateQueEsperaGenteNaRodada,
  motivoDaFalhaDoTicket,
  podeTentarEncerramento,
  type ResumoDaDemanda,
  retomadaPrevista,
  type RetomadaPrevista,
  tentativasDoTicket,
  type TicketDemanda,
} from "../../processo/publico.ts";
import { CATALOGO_DE_ETAPAS, Endereco, etapaDoPapel, NomeGate } from "../../etapas/publico.ts";
import { GrafoDeDependencias } from "../../../../shared/nucleo/demanda/grafo_de_dependencias.ts";
import { Instante, Motivo, motivo } from "../../../../shared/nucleo/primitivos.ts";

const ehEndereco = z.custom<Endereco>((candidato) => candidato instanceof Endereco);

const ehDaEtapaExterna = (estado: EstadoDemanda): boolean => {
  const etapa = etapaDoEstado(estado);
  return etapa !== undefined && CATALOGO_DE_ETAPAS[etapa].executor === "externo";
};

/**
 * Os estados em andamento em que o agendador despacha (planejamento, execução, revisão da demanda e encerramento): fora
 * da conversa do Auditor (a Etapa externa) e dos Gates, cuja Etapa é a do ticket que eles esperam, não a do estado.
 */
export const ESTADOS_DESPACHADOS = EstadoDemanda.options.filter(
  (estado) =>
    CICLO_DA_DEMANDA.estaEmAndamento(estado) &&
    !ehDaEtapaExterna(estado) &&
    (etapaDoEstado(estado) ?? estado) === estado,
);

/** As retomadas previstas por `ticket_id`; vazio em demanda que o agendador não retoma. */
export function retomadasPrevistas(
  agregado: ResumoDaDemanda,
  contexto: ContextoDaRetomada<TicketDemanda>,
): Map<number, RetomadaPrevista> {
  const tickets = ESTADOS_DESPACHADOS.includes(agregado.demanda.estado) ? agregado.tickets : [];
  return new Map(
    tickets.flatMap((ticket) => {
      const prevista = retomadaPrevista(agregado.tentativas, ticket, contexto);
      return prevista ? [[ticket.ticket_id, prevista] as const] : [];
    }),
  );
}

/** Por que um item não foi despachado; o Auditor o vê, em vez de só o log do serviço. */
/** @testes o teste confere cada motivo; a produção o usa pelo tipo `MotivoDeRecusa` */
export const MotivoDeRecusa = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("limite_de_paralelismo"), em_uso: z.number().int(), limite: z.number() }),
  z.object({ tipo: z.literal("dependencia_pendente"), aguarda: z.array(ehEndereco) }),
  z.object({ tipo: z.literal("aguarda_merge_da_predecessora"), aguarda: z.array(ehEndereco) }),
  z.object({ tipo: z.literal("gate_aguardando"), gate: NomeGate }),
  z.object({ tipo: z.literal("ocupado"), por: ehEndereco }),
  z.object({ tipo: z.literal("bloqueado"), motivo: Motivo }),
  z.object({
    tipo: z.literal("retomada_automatica"),
    volta_em: Instante.optional(),
    condicao: z.custom<CondicaoDeRetomada>().optional(),
    motivo: Motivo.optional(),
  }),
  z.object({ tipo: z.literal("aguarda_acao_externa") }),
]);
export type MotivoDeRecusa = z.infer<typeof MotivoDeRecusa>;

/**
 * Uma demanda em andamento com os ids das predecessoras que ainda a bloqueiam (`predecessoras_pendentes`), a predecessora
 * de cuja branch ela parte (`partida`, só quando a revisão integral aprovada dela a liberou antes do merge) e as que
 * ainda não concluíram, cujo merge do PR final o encerramento aguarda (`por_integrar`, vazio quando omitido). `retomadas`
 * diz, por `ticket_id`, os tickets falhos que voltam sozinhos.
 */
export interface DemandaParaDespacho {
  agregado: ResumoDaDemanda;
  predecessoras_pendentes: readonly string[];
  partida?: string;
  por_integrar?: readonly string[];
  retomadas?: ReadonlyMap<number, RetomadaPrevista>;
}

/**
 * O que o Despacho lê, num snapshot só: as demandas em andamento, os tickets com trabalho vivo (execução aberta) e os
 * tickets em execução cujo Espaço espera um sandbox livre (quem só corta no limite, como a leitura do Auditor, os omite).
 */
export interface SituacaoDoDespacho {
  demandas: readonly DemandaParaDespacho[];
  vivos: readonly Endereco[];
  naFilaDeSandbox?: readonly Endereco[];
}

/** O ticket que pode rodar agora. */
type ItemPronto = TicketDemanda;

export interface ResultadoDoDespacho {
  prontos: ItemPronto[];
  recusas: Map<Endereco, MotivoDeRecusa>;
}

type Recusar = (ticket: TicketDemanda, motivoDaRecusa: MotivoDeRecusa) => void;

const enderecoDoTicket = (t: TicketDemanda): Endereco => Endereco.doTicket(t.demanda_id, t.ticket_id);

/**
 * O "Executar agora" do Auditor fura a espera do merge humano (é o "Atualizar" do PR final) e a recusa do limite quando
 * ainda há vaga; qualquer outro motivo o impede.
 */
export const recusaImpedeExecutarAgora = (recusa: MotivoDeRecusa): boolean =>
  recusa.tipo !== "aguarda_acao_externa" && !(recusa.tipo === "limite_de_paralelismo" && recusa.em_uso < recusa.limite);

/** `recusas` é indexado pela instância de `Endereco`; quem procura um item usa esta busca pelo endereço público. */
export const motivoDeRecusaDoItem = (
  recusas: ReadonlyMap<Endereco, MotivoDeRecusa>,
  item: Endereco,
): MotivoDeRecusa | undefined => [...recusas].find(([endereco]) => endereco.toString() === item.toString())?.[1];

const menorAberto = (ag: ResumoDaDemanda, etapa: TicketDemanda["etapa"] | undefined): TicketDemanda[] =>
  ag.tickets
    .filter((t) => t.etapa === etapa && t.estado === "aberto")
    .sort((a, b) => a.ticket_id - b.ticket_id)
    .slice(0, 1);

const estaEntre = (enderecos: readonly Endereco[], t: TicketDemanda): boolean =>
  enderecos.some((e) => e.demanda_id === t.demanda_id && e.ticket_id === t.ticket_id);

const estaVivo = estaEntre;

const decisaoMaisRecente = (ag: ResumoDaDemanda, t: TicketDemanda) =>
  ag.decisoes.filter((d) => d.ticket_id === t.ticket_id).at(-1);

const planejaADemanda = (t: TicketDemanda): boolean => CATALOGO_DE_ETAPAS[t.etapa].papel === "planeja_a_demanda";

const ehPlanejamentoReprovado = (ag: ResumoDaDemanda, t: TicketDemanda): boolean =>
  planejaADemanda(t) && decisaoMaisRecente(ag, t)?.resultado === "reprovado";

/**
 * O planejamento reprovado em execução, sem trabalho vivo e sem Tentativa nova desde a última recusa, é pronto como os
 * outros: a retomada abre a Tentativa seguinte, e é ela que o tira daqui (o agente que sai sem submeter não retoma em laço).
 */
function aguardaRetomada(ag: ResumoDaDemanda, t: TicketDemanda, vivos: readonly Endereco[]): boolean {
  const recusa = decisaoMaisRecente(ag, t);
  if (!planejaADemanda(t) || t.estado !== "em_execucao" || recusa?.resultado !== "reprovado" || estaVivo(vivos, t)) {
    return false;
  }
  return !tentativasDoTicket(ag.tentativas, t.ticket_id).some((x) => Date.parse(x.inicio) >= Date.parse(recusa.em));
}

/** O planejamento é o primeiro trabalho da demanda: espera as predecessoras dela. */
function prontosDoPlanejamento(
  { agregado: ag, predecessoras_pendentes: pendentes }: DemandaParaDespacho,
  etapa: TicketDemanda["etapa"],
  vivos: readonly Endereco[],
  recusar: Recusar,
): TicketDemanda[] {
  const [aberto] = menorAberto(ag, etapa);
  const retomado = ag.tickets.find((t) => aguardaRetomada(ag, t, vivos));
  const prontos = retomado ? [retomado] : [];
  if (aberto === undefined) return prontos;
  if (pendentes.length === 0) return [aberto, ...prontos];
  recusar(aberto, { tipo: "dependencia_pendente", aguarda: pendentes.map((id) => Endereco.daDemanda(id)) });
  return prontos;
}

/**
 * A integração da demanda, quando o encerramento pode ser tentado e as predecessoras não concluídas já tiveram o PR final
 * integrado, e a resolução do conflito que ela abriu. O agendador relê o PR a cada ciclo; o Auditor, não: a ação dele é o
 * merge na plataforma.
 */
function prontosDoEncerramento(
  ag: ResumoDaDemanda,
  etapa: TicketDemanda["etapa"],
  porIntegrar: readonly string[],
  recusar: Recusar,
): TicketDemanda[] {
  const tentaveis = podeTentarEncerramento(ag) ? menorAberto(ag, etapa) : [];
  const conflito = menorAberto(ag, etapaDoPapel("resolve_o_conflito_da_integracao"));
  if (porIntegrar.length > 0) {
    for (const t of tentaveis) {
      recusar(t, { tipo: "aguarda_merge_da_predecessora", aguarda: porIntegrar.map((id) => Endereco.daDemanda(id)) });
    }
    return conflito;
  }
  if (ag.encerramento?.aguardando_merge_humano) {
    for (const t of tentaveis) recusar(t, { tipo: "aguarda_acao_externa" });
  }
  return [...tentaveis, ...conflito];
}

/** Em `em_execucao`, um ticket por rodada livre: a rodada sem Dependência pendente e sem ticket ocupando-a. */
function prontosDaExecucao(ag: ResumoDaDemanda, recusar: Recusar): TicketDemanda[] {
  const { id: demandaId } = ag.demanda;
  const ticketConcluido = (ticketId: number) =>
    ag.tickets.some((t) => t.ticket_id === ticketId && t.estado === "concluido");
  const rodadaConcluida = (rodadaId: number) =>
    ag.rodadas.some((r) => r.rodada_id === rodadaId && r.estado === "concluida");
  const dependenciasDosTickets = GrafoDeDependencias.dosTickets(ag);
  const dependenciasDasRodadas = GrafoDeDependencias.dasRodadas(ag);
  const ticketOcupandoARodada = (rodadaId: number | undefined) =>
    ag.tickets.find((t) => t.rodada_id === rodadaId && estaOcupado(ag, enderecoDoTicket(t)));
  const ticketOcupandoADemanda = ticketOcupandoARodada(undefined);
  return ag.rodadas.flatMap((rodada) => {
    const abertos = ag.tickets.filter((t) => t.rodada_id === rodada.rodada_id && t.estado === "aberto");
    const gateAguardando = gateQueEsperaGenteNaRodada(rodada.estado);
    if (gateAguardando) {
      for (const t of abertos) recusar(t, { tipo: "gate_aguardando", gate: gateAguardando });
      return [];
    }
    const etapa = etapaDoEstado(rodada.estado);
    const rodadasPendentes = dependenciasDasRodadas
      .pendentes(rodada.rodada_id, rodadaConcluida)
      .map((rodadaId) => Endereco.daRodada(demandaId, rodadaId));
    const ticketOcupandoARodadaAtual = ticketOcupandoARodada(rodada.rodada_id);
    const impedimentoDoTicket = (t: TicketDemanda): MotivoDeRecusa | undefined => {
      if (ticketOcupandoADemanda) return { tipo: "ocupado", por: enderecoDoTicket(ticketOcupandoADemanda) };
      const aguarda = [
        ...dependenciasDosTickets.pendentes(t.ticket_id, ticketConcluido).map((id) => Endereco.doTicket(demandaId, id)),
        ...rodadasPendentes,
      ];
      if (aguarda.length > 0) return { tipo: "dependencia_pendente", aguarda };
      if (ticketOcupandoARodadaAtual) return { tipo: "ocupado", por: enderecoDoTicket(ticketOcupandoARodadaAtual) };
      return undefined;
    };
    const livres = abertos
      .filter((t) => t.etapa === etapa)
      .filter((t) => {
        const impedimento = impedimentoDoTicket(t);
        if (impedimento) recusar(t, impedimento);
        return impedimento === undefined;
      });
    return livres.sort((a, b) => a.ticket_id - b.ticket_id).slice(0, 1);
  });
}

function avaliarDemanda(demanda: DemandaParaDespacho, vivos: readonly Endereco[], recusar: Recusar): TicketDemanda[] {
  const { agregado: ag, retomadas } = demanda;
  for (const t of ag.tickets.filter((x) => x.estado === "falhou")) {
    const causa = motivoDaFalhaDoTicket(ag.tentativas, t);
    const retomada = retomadas?.get(t.ticket_id);
    recusar(
      t,
      retomada
        ? { tipo: "retomada_automatica", ...retomada, ...(causa !== undefined && { motivo: motivo(causa) }) }
        : {
            tipo: "bloqueado",
            motivo: motivo(causa === undefined ? "Tentativas esgotadas" : `Tentativas esgotadas: ${causa}`),
          },
    );
  }
  if (ag.demanda.estado === "em_execucao") return prontosDaExecucao(ag, recusar);
  const etapa = etapaDoEstado(ag.demanda.estado);
  if (etapa === undefined || etapa !== ag.demanda.estado || CATALOGO_DE_ETAPAS[etapa].executor === "externo") return [];
  const { papel } = CATALOGO_DE_ETAPAS[etapa];
  if (papel === "planeja_a_demanda") return prontosDoPlanejamento(demanda, etapa, vivos, recusar);
  if (papel === "integra_a_demanda") return prontosDoEncerramento(ag, etapa, demanda.por_integrar ?? [], recusar);
  return ag.rodadas.every((r) => r.estado === "concluida") ? menorAberto(ag, etapa) : [];
}

/**
 * O ticket que integra a demanda com o PR final à espera do merge humano só relê o PR, sem rodar agente: sai mesmo com
 * o limite cheio e não gasta vaga.
 */
const releituraDoPrAEsperaDoMerge = (ag: ResumoDaDemanda, t: TicketDemanda): boolean =>
  ag.encerramento?.aguardando_merge_humano === true && CATALOGO_DE_ETAPAS[t.etapa].papel === "integra_a_demanda";

/**
 * Ocupa vaga do limite o ticket em execução, menos o que espera gente (o da sessão de ajustes e a âncora do Gate da
 * rodada no estado de espera dele), o planejamento reprovado sem trabalho vivo, o que espera um sandbox livre (ele não
 * roda, e se contasse os que esperam encheriam o limite e os Espaços que seguram os sandboxes não despachariam o
 * próximo) e a releitura do PR à espera do merge.
 */
function ocupaVaga(
  ag: ResumoDaDemanda,
  t: TicketDemanda,
  vivos: readonly Endereco[],
  naFilaDeSandbox: readonly Endereco[],
): boolean {
  const gateDaEtapa = CATALOGO_DE_ETAPAS[t.etapa].gate;
  const rodadaEsperaOGateDaEtapa = ag.rodadas.some(
    (r) => r.rodada_id === t.rodada_id && gateDaEtapa?.esperaEmEstadoProprio === true && r.estado === gateDaEtapa.nome,
  );
  return (
    t.estado === "em_execucao" &&
    gateQueEsperaGenteNaRodada(t.etapa) === undefined &&
    !rodadaEsperaOGateDaEtapa &&
    !(ehPlanejamentoReprovado(ag, t) && !estaVivo(vivos, t)) &&
    !estaEntre(naFilaDeSandbox, t) &&
    !releituraDoPrAEsperaDoMerge(ag, t)
  );
}

const numeroDaDemanda = (id: string): [number, string] => {
  const i = id.lastIndexOf("-");
  return [Number(id.slice(i + 1)), id.slice(0, i)];
};

/** Por demanda (número, depois prefixo), rodada e ticket. */
function porDemandaRodadaETicket(a: TicketDemanda, b: TicketDemanda): number {
  const [na, pa] = numeroDaDemanda(a.demanda_id);
  const [nb, pb] = numeroDaDemanda(b.demanda_id);
  return na - nb || pa.localeCompare(pb) || (a.rodada_id ?? 0) - (b.rodada_id ?? 0) || a.ticket_id - b.ticket_id;
}

export class Despacho {
  private readonly limiteDeParalelismo: number;

  /** Sem limite, só a seleção importa: é o que a reserva, a Pendência e a página da demanda precisam. */
  constructor(limiteDeParalelismo: number = Number.POSITIVE_INFINITY) {
    this.limiteDeParalelismo = limiteDeParalelismo;
  }

  /**
   * Seleciona os prontos, ordena e corta no limite; o resto vai a `recusas` com o motivo. A releitura do PR à espera do
   * merge fica fora do corte.
   */
  selecionar({ demandas, vivos, naFilaDeSandbox = [] }: SituacaoDoDespacho): ResultadoDoDespacho {
    const recusas = new Map<Endereco, MotivoDeRecusa>();
    const recusar: Recusar = (ticket, motivoDaRecusa) => recusas.set(enderecoDoTicket(ticket), motivoDaRecusa);
    const selecionados = demandas
      .flatMap((demanda) => avaliarDemanda(demanda, vivos, recusar))
      .sort(porDemandaRodadaETicket);
    const emUso = demandas.reduce(
      (total, { agregado }) =>
        total + agregado.tickets.filter((t) => ocupaVaga(agregado, t, vivos, naFilaDeSandbox)).length,
      0,
    );
    const vagas = Math.max(0, this.limiteDeParalelismo - emUso);
    const releituras = new Set(
      demandas.flatMap(({ agregado }) => agregado.tickets.filter((t) => releituraDoPrAEsperaDoMerge(agregado, t))),
    );
    const excedentes = new Set(selecionados.filter((t) => !releituras.has(t)).slice(vagas));
    for (const excedente of excedentes) {
      recusar(excedente, { tipo: "limite_de_paralelismo", em_uso: emUso, limite: this.limiteDeParalelismo });
    }
    return { prontos: selecionados.filter((t) => !excedentes.has(t)), recusas };
  }
}

/**
 * A situação de uma demanda só, para quem sabe apenas se as predecessoras estão satisfeitas, não quais faltam, e quais
 * predecessoras ainda esperam o merge do PR final (`porIntegrar`).
 */
export const situacaoDeUmaDemanda = (
  agregado: ResumoDaDemanda,
  predecessorasSatisfeitas: boolean,
  porIntegrar: readonly string[] = [],
): SituacaoDoDespacho => ({
  demandas: [
    {
      agregado,
      predecessoras_pendentes: predecessorasSatisfeitas ? [] : [agregado.demanda.id],
      por_integrar: porIntegrar,
    },
  ],
  vivos: [],
});

/**
 * O que o Auditor pode mandar executar agora: o ticket aberto, sem ação externa à espera. A retomada do planejamento
 * (ticket em execução) é do agendador, e o merge do PR final é do humano, na plataforma.
 */
export const prontosParaExecutarAgora = ({ prontos, recusas }: ResultadoDoDespacho): ItemPronto[] =>
  prontos.filter((t) => t.estado === "aberto" && motivoDeRecusaDoItem(recusas, enderecoDoTicket(t)) === undefined);
