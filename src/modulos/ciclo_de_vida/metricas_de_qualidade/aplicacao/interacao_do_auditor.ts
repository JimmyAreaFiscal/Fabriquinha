import type { DatabaseSync } from "node:sqlite";
import { montarSessoesDeAgente } from "../../../sessoes/publico.ts";
import { EtapaTicket, etapaDonaDoGate, TipoEvidencia } from "../../etapas/publico.ts";
import { evidenciasDoTipoDasDemandas } from "../../evidencias/publico.ts";
import { type Decisao, MOTIVO_APROVACAO_AUTOMATICA_PR, type ResumoDaDemanda } from "../../processo/publico.ts";
import {
  inicioDaMedicao,
  lerEventosDeArtefato,
  lerEventosDeInteracao,
  lerEventosDeVisita,
} from "../armazenamento/eventos_de_interacao.ts";
import { TIPO_DE_ARTEFATO_PR } from "../nucleo/abertura_de_artefato.ts";
import type { EventoDeInteracao } from "../nucleo/interacao_do_auditor.ts";
import { Periodo } from "../nucleo/periodo.ts";
import { type PaginaVisitavel, PAGINAS_VISITAVEIS } from "../nucleo/visita_de_tela.ts";
import { somarMeses } from "../../../../shared/nucleo/periodo.ts";
import { mesDoInstante, type Relogio } from "../../../../shared/nucleo/relogio.ts";

const GATES = ["gate_demanda", "gate_planejamento", "gate_pr"] as const;
type GateMedido = (typeof GATES)[number];
interface FiltroDaInteracao {
  projeto?: string;
  de?: string;
  ate?: string;
}
interface LeituraDeAndamentos {
  andamentos(filtro: { arquivadas: boolean }): ResumoDaDemanda[];
}
type Mudanca = "reprovacao" | "ajuste_na_conversa" | "resposta_fora_da_recomendada" | "nota_abaixo_de_5";

const PeriodoDasMetricas = Periodo.refine((p) => p.ate <= somarMeses(p.de, 23), "o período tem no máximo 24 meses");

const periodo = ({ projeto, de, ate }: FiltroDaInteracao, relogio: Relogio) => {
  const fim = ate ?? mesDoInstante(relogio.agora());
  const periodoValidado = PeriodoDasMetricas.parse({ projeto, de: de ?? somarMeses(fim, -11), ate: fim });
  return {
    projeto,
    de: `${periodoValidado.de}-01T00:00:00.000Z`,
    ate: `${somarMeses(periodoValidado.ate, 1)}-01T00:00:00.000Z`,
  };
};

const mudaNaConversa = (eventos: readonly EventoDeInteracao[]) => ({
  ajuste: eventos.some((evento) => evento.tipo === "mensagem_livre"),
  respostaFora: eventos.some(
    (evento) =>
      evento.tipo === "resposta_a_pergunta" && evento.recomendada !== null && evento.tipoDeResposta !== "recomendada",
  ),
});

function eventosDoGate(
  eventos: readonly EventoDeInteracao[],
  etapa: string,
  rodadaId: number | null,
  ticketIds: Set<number>,
  sessaoPorId: Map<string, { demanda_id: string; ticket_id: number }>,
): EventoDeInteracao[] {
  return eventos.filter((evento) => {
    if (rodadaId === null && evento.etapa !== etapa) return false;
    const sessao = sessaoPorId.get(evento.sessao);
    return sessao?.demanda_id === evento.demanda && ticketIds.has(sessao.ticket_id);
  });
}

function classificarMudancas(decisao: Decisao, eventos: readonly EventoDeInteracao[]): Mudanca[] {
  const mudancas: Mudanca[] = [];
  const conversa = mudaNaConversa(eventos);
  if (decisao.resultado === "reprovado") mudancas.push("reprovacao");
  if (conversa.ajuste) mudancas.push("ajuste_na_conversa");
  if (conversa.respostaFora) mudancas.push("resposta_fora_da_recomendada");
  if (decisao.gate === "gate_pr" && decisao.nota !== undefined && decisao.nota < 5) mudancas.push("nota_abaixo_de_5");
  return mudancas;
}

const percentual = (parte: number, total: number) => (total === 0 ? null : (100 * parte) / total);

const chaveDoArtefato = (demanda: string, tipo: string, dono: string) => `${demanda}|${tipo}|${dono}`;

function donoDaEvidencia(evidencia: { demanda_id: string; ticket_id: number | null; rodada_id: number | null }) {
  if (evidencia.ticket_id !== null) return `${evidencia.demanda_id}.T${String(evidencia.ticket_id)}`;
  if (evidencia.rodada_id !== null) return `${evidencia.demanda_id}.R${String(evidencia.rodada_id)}`;
  return "";
}

function artefatosGeradosPorTipo(
  banco: DatabaseSync,
  demandas: readonly string[],
  { de, ate }: { de: string; ate: string },
): { geradosPorTipo: Map<string, Set<string>>; comAnexo: Set<string> } {
  const geradosPorTipo = new Map<string, Set<string>>();
  const comAnexo = new Set<string>();
  if (demandas.length === 0) return { geradosPorTipo, comAnexo };
  for (const tipo of TipoEvidencia.options) {
    for (const evidencia of evidenciasDoTipoDasDemandas(banco, { demandas, tipo })) {
      if (evidencia.em < de || evidencia.em >= ate) continue;
      const dono = donoDaEvidencia(evidencia);
      const nomes = tipo === "pr_aberto" ? [tipo, TIPO_DE_ARTEFATO_PR] : [tipo];
      for (const nome of nomes) {
        const chaves = geradosPorTipo.get(nome) ?? new Set<string>();
        const chave = chaveDoArtefato(evidencia.demanda_id, nome, dono);
        chaves.add(chave);
        if (evidencia.comAnexo) comAnexo.add(chave);
        geradosPorTipo.set(nome, chaves);
      }
    }
  }
  return { geradosPorTipo, comAnexo };
}

function consultarArtefatos(
  banco: DatabaseSync,
  demandas: readonly string[],
  recorte: { de: string; ate: string; projeto?: string },
) {
  const { geradosPorTipo, comAnexo } = artefatosGeradosPorTipo(banco, demandas, recorte);
  const abertos = new Set<string>();
  const lidos = new Set<string>();
  for (const evento of lerEventosDeArtefato(banco, { ...recorte, ate: "9999-12-31T00:00:00.000Z" })) {
    const chave = chaveDoArtefato(evento.demanda, evento.tipoDeArtefato, evento.ticket ?? evento.rodada ?? "");
    if (evento.tipo === "abertura_de_artefato") abertos.add(chave);
    else if (evento.classe !== "dados" || !comAnexo.has(chave)) lidos.add(chave);
  }
  return [...geradosPorTipo]
    .map(([tipo, gerados]) => {
      const abertosDoTipo = [...gerados].filter((chave) => abertos.has(chave));
      const lidosDoTipo = abertosDoTipo.filter((chave) => lidos.has(chave));
      const soAbertura = tipo === TIPO_DE_ARTEFATO_PR;
      return {
        tipo: tipo as TipoEvidencia | typeof TIPO_DE_ARTEFATO_PR,
        gerados: gerados.size,
        abertos: abertosDoTipo.length,
        lidosAteOFim: soAbertura ? null : lidosDoTipo.length,
        taxaDeAbertura: percentual(abertosDoTipo.length, gerados.size),
        taxaDeLeituraAteOFim: soAbertura ? null : percentual(lidosDoTipo.length, abertosDoTipo.length),
      };
    })
    .toSorted((a, b) => a.tipo.localeCompare(b.tipo));
}

const PAGINAS_GLOBAIS: readonly PaginaVisitavel[] = [
  "inicio",
  "mesa",
  "metricas",
  "historico",
  "ambientes",
  "configuracao",
];

function telasVisitadas(banco: DatabaseSync, { de, ate, projeto }: { de: string; ate: string; projeto?: string }) {
  const eventos = lerEventosDeVisita(banco, { projeto, de, ate: "9999-12-31T00:00:00.000Z" });
  const paginaDaVisita = new Map<string, PaginaVisitavel>();
  for (const evento of eventos)
    if (evento.tipo === "visita_de_tela" && evento.instante < ate) paginaDaVisita.set(evento.visita, evento.pagina);
  const cliquesPorPagina = new Map<PaginaVisitavel, number>();
  const visitasRoladasAteOFim = new Set<string>();
  for (const evento of eventos) {
    const pagina = paginaDaVisita.get(evento.visita);
    if (pagina === undefined) continue;
    if (evento.tipo === "clique_na_visita") cliquesPorPagina.set(pagina, (cliquesPorPagina.get(pagina) ?? 0) + 1);
    else if (evento.tipo === "fim_da_visita") visitasRoladasAteOFim.add(evento.visita);
  }
  const visitasPorPagina = new Map<PaginaVisitavel, number>();
  const roladasPorPagina = new Map<PaginaVisitavel, number>();
  for (const [visita, pagina] of paginaDaVisita) {
    visitasPorPagina.set(pagina, (visitasPorPagina.get(pagina) ?? 0) + 1);
    if (visitasRoladasAteOFim.has(visita)) roladasPorPagina.set(pagina, (roladasPorPagina.get(pagina) ?? 0) + 1);
  }
  return PAGINAS_VISITAVEIS.filter((pagina) => projeto === undefined || !PAGINAS_GLOBAIS.includes(pagina)).map(
    (pagina) => {
      const visitas = visitasPorPagina.get(pagina) ?? 0;
      const cliques = cliquesPorPagina.get(pagina) ?? 0;
      const roladas = roladasPorPagina.get(pagina) ?? 0;
      return {
        pagina,
        visitas,
        cliques,
        roladas,
        cliquesPorVisita: visitas === 0 ? null : cliques / visitas,
        taxaDeRolagemAteOFim: percentual(roladas, visitas),
      };
    },
  );
}

export function consultarInteracaoDoAuditor(
  banco: DatabaseSync,
  cicloDeVida: LeituraDeAndamentos,
  filtro: FiltroDaInteracao,
  relogio: Relogio,
) {
  const recorte = periodo(filtro, relogio);
  const inicioMedicao = inicioDaMedicao(banco);
  const eventos = lerEventosDeInteracao(banco, { ...recorte, de: inicioMedicao });
  const sessoes = montarSessoesDeAgente({ banco }).listar({
    sessoes: [...new Set(eventos.map((evento) => evento.sessao))],
  });
  const sessaoPorId = new Map(sessoes.map(({ id, demanda_id, ticket_id }) => [id, { demanda_id, ticket_id }]));
  const eventosDoPeriodo = eventos.filter((evento) => evento.instante >= recorte.de);
  const etapas = new Map<string, { recomendadas: number; total: number }>();
  for (const evento of eventosDoPeriodo) {
    if (evento.tipo !== "resposta_a_pergunta" || evento.recomendada === null) continue;
    const total = etapas.get(evento.etapa) ?? { recomendadas: 0, total: 0 };
    total.total++;
    if (evento.tipoDeResposta === "recomendada") total.recomendadas++;
    etapas.set(evento.etapa, total);
  }

  const porGate = Object.fromEntries(
    GATES.map((gate) => [
      gate,
      {
        decisoes: 0,
        semMudanca: 0,
        mudancas: { reprovacao: 0, ajuste_na_conversa: 0, resposta_fora_da_recomendada: 0, nota_abaixo_de_5: 0 },
      },
    ]),
  ) as Record<GateMedido, { decisoes: number; semMudanca: number; mudancas: Record<Mudanca, number> }>;
  const andamentos = cicloDeVida
    .andamentos({ arquivadas: true })
    .filter((resumo) => !recorte.projeto || resumo.demanda.projeto === recorte.projeto);
  for (const resumo of andamentos) {
    for (const decisao of resumo.decisoes) {
      if (
        !GATES.includes(decisao.gate as GateMedido) ||
        decisao.por.tipo !== "auditor" ||
        decisao.em < inicioMedicao ||
        decisao.em < recorte.de ||
        decisao.em >= recorte.ate
      )
        continue;
      if (decisao.gate === "gate_pr" && decisao.motivo === MOTIVO_APROVACAO_AUTOMATICA_PR) continue;
      const chave = decisao.gate as GateMedido;
      const registro = porGate[chave];
      const ticket = resumo.tickets.find((item) => item.ticket_id === decisao.ticket_id);
      const rodadaId = ticket?.rodada_id ?? null;
      const etapaDona = etapaDonaDoGate(chave);
      const ticketsDaRodada =
        chave === "gate_pr"
          ? new Set(resumo.tickets.filter((item) => item.rodada_id === rodadaId).map((item) => item.ticket_id))
          : new Set([decisao.ticket_id]);
      const conversa = eventosDoGate(
        eventos.filter((evento) => evento.demanda === resumo.demanda.id && evento.instante <= decisao.em),
        etapaDona,
        rodadaId,
        ticketsDaRodada,
        sessaoPorId,
      );
      const mudancas = classificarMudancas(decisao, conversa);
      registro.decisoes++;
      if (mudancas.length === 0) registro.semMudanca++;
      for (const mudanca of mudancas) registro.mudancas[mudanca]++;
    }
  }
  const artefatos = consultarArtefatos(
    banco,
    andamentos.map((resumo) => resumo.demanda.id),
    { ...recorte, de: recorte.de > inicioMedicao ? recorte.de : inicioMedicao },
  );
  const telas = telasVisitadas(banco, {
    ...recorte,
    de: recorte.de > inicioMedicao ? recorte.de : inicioMedicao,
  });
  return {
    artefatos,
    telas,
    etapas: EtapaTicket.options.map((etapa) => {
      const total = etapas.get(etapa) ?? { recomendadas: 0, total: 0 };
      return {
        etapa,
        total: total.total,
        recomendadas: total.recomendadas,
        percentual: total.total === 0 ? null : (100 * total.recomendadas) / total.total,
      };
    }),
    gates: GATES.map((gate) => {
      const registro = porGate[gate];
      return {
        gate,
        total: registro.decisoes,
        aprovadoSemMudanca: registro.decisoes === 0 ? null : (100 * registro.semMudanca) / registro.decisoes,
        semMudanca: registro.semMudanca,
        mudancas: registro.mudancas,
      };
    }),
  };
}
