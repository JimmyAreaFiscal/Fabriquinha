import type { DatabaseSync } from "node:sqlite";
import { montarSessoesDeAgente } from "../../../sessoes/publico.ts";
import {
  CATALOGO_ETAPAS,
  catalogoDaEtapa,
  EtapaTicket,
  type ProdutorDaEvidencia,
  type TipoEvidencia,
} from "../../etapas/publico.ts";
import { type EvidenciaRegistrada, evidenciasRegistradasNoPeriodo } from "../../evidencias/publico.ts";
import type { ResumoDaDemanda } from "../../processo/publico.ts";
import { lerEventosDeArtefato } from "../armazenamento/eventos_de_interacao.ts";
import { TIPO_DE_ARTEFATO_PR } from "../nucleo/abertura_de_artefato.ts";
import { custoDeEscreverTokens, tokensEstimadosDoTexto } from "../nucleo/custo_de_escrita.ts";
import { percentualDaParteNoTotal } from "../nucleo/interacao_do_auditor.ts";

type TipoDeArtefato = TipoEvidencia | typeof TIPO_DE_ARTEFATO_PR;

/** Os artefatos de um tipo que uma Etapa entregou no período e o que o agente gastou para escrevê-los. */
interface ArtefatosEntregues {
  chavesDosArtefatos: Set<string>;
  tokensEscritos: number;
  custoDeEscrita: number;
  escritosSemPreco: number;
}

const nenhumArtefatoEntregue = (): ArtefatosEntregues => ({
  chavesDosArtefatos: new Set(),
  tokensEscritos: 0,
  custoDeEscrita: 0,
  escritosSemPreco: 0,
});

const chaveDoArtefato = (demanda: string, tipo: string, dono: string) => `${demanda}|${tipo}|${dono}`;

const chaveDoTicket = (demanda: string, ticket: number) => `${demanda}.T${String(ticket)}`;

const chaveDaEntrega = (etapa: EtapaTicket, tipo: string) => `${etapa}|${tipo}`;

function donoDaEvidencia(evidencia: Pick<EvidenciaRegistrada, "demanda_id" | "ticket_id" | "rodada_id">) {
  if (evidencia.ticket_id !== null) return chaveDoTicket(evidencia.demanda_id, evidencia.ticket_id);
  if (evidencia.rodada_id !== null) return `${evidencia.demanda_id}.R${String(evidencia.rodada_id)}`;
  return "";
}

/** A evidência do PR aberto vale por dois artefatos: os dados dela e o PR que o Auditor abre na hospedagem. */
const tiposDeArtefatoDaEvidencia = (tipo: string): string[] =>
  tipo === "pr_aberto" ? [tipo, TIPO_DE_ARTEFATO_PR] : [tipo];

/**
 * A Etapa que entregou a evidência: a do ticket dela ou, sem ticket, a primeira do fluxo que exige o tipo. Fica sem
 * Etapa a evidência de um tipo que nenhuma exige mais.
 */
function etapaQueEntregouAEvidencia(
  evidencia: EvidenciaRegistrada,
  etapaPorTicket: ReadonlyMap<string, EtapaTicket>,
): EtapaTicket | undefined {
  if (evidencia.ticket_id !== null) return etapaPorTicket.get(chaveDoTicket(evidencia.demanda_id, evidencia.ticket_id));
  return CATALOGO_ETAPAS.find((exigida) => exigida.tipo === evidencia.tipo)?.etapa;
}

/** Soma à entrega o que o agente gastou para escrever os dados da evidência; a que não é de agente não soma nada. */
function somarEscritaDoAgente(
  entregues: ArtefatosEntregues,
  evidencia: EvidenciaRegistrada,
  precoDeSaidaPorExecucao: ReadonlyMap<string, number>,
): void {
  if (evidencia.execucaoDoAutor === null) return;
  const tokens = tokensEstimadosDoTexto(evidencia.caracteresDosDados);
  const precoDeSaida = precoDeSaidaPorExecucao.get(evidencia.execucaoDoAutor);
  entregues.tokensEscritos += tokens;
  if (precoDeSaida === undefined) entregues.escritosSemPreco++;
  else entregues.custoDeEscrita += custoDeEscreverTokens(tokens, precoDeSaida);
}

function entregasPorEtapaETipo(
  banco: DatabaseSync,
  andamentos: readonly ResumoDaDemanda[],
  { de, ate }: { de: string; ate: string },
) {
  const etapaPorTicket = new Map(
    andamentos.flatMap((resumo) =>
      resumo.tickets.map((ticket) => [chaveDoTicket(resumo.demanda.id, ticket.ticket_id), ticket.etapa] as const),
    ),
  );
  const evidencias = evidenciasRegistradasNoPeriodo(banco, {
    demandas: andamentos.map((resumo) => resumo.demanda.id),
    de,
    ate,
  });
  const precoDeSaidaPorExecucao = montarSessoesDeAgente({ banco }).precoDeSaidaDasExecucoes(
    evidencias.flatMap((evidencia) => evidencia.execucaoDoAutor ?? []),
  );
  const entregas = new Map<string, ArtefatosEntregues>();
  const chavesComAnexo = new Set<string>();
  for (const evidencia of evidencias) {
    const etapa = etapaQueEntregouAEvidencia(evidencia, etapaPorTicket);
    if (etapa === undefined) continue;
    for (const tipo of tiposDeArtefatoDaEvidencia(evidencia.tipo)) {
      const entregues = entregas.get(chaveDaEntrega(etapa, tipo)) ?? nenhumArtefatoEntregue();
      const chave = chaveDoArtefato(evidencia.demanda_id, tipo, donoDaEvidencia(evidencia));
      entregues.chavesDosArtefatos.add(chave);
      if (evidencia.comAnexo) chavesComAnexo.add(chave);
      somarEscritaDoAgente(entregues, evidencia, precoDeSaidaPorExecucao);
      entregas.set(chaveDaEntrega(etapa, tipo), entregues);
    }
  }
  return { entregas, chavesComAnexo };
}

function artefatosAbertosELidos(
  banco: DatabaseSync,
  recorte: { de: string; projeto?: string },
  chavesComAnexo: ReadonlySet<string>,
) {
  const chavesAbertas = new Set<string>();
  const chavesLidas = new Set<string>();
  for (const evento of lerEventosDeArtefato(banco, { ...recorte, ate: "9999-12-31T00:00:00.000Z" })) {
    const chave = chaveDoArtefato(evento.demanda, evento.tipoDeArtefato, evento.ticket ?? evento.rodada ?? "");
    if (evento.tipo === "abertura_de_artefato") chavesAbertas.add(chave);
    else if (evento.classe !== "dados" || !chavesComAnexo.has(chave)) chavesLidas.add(chave);
  }
  return { chavesAbertas, chavesLidas };
}

/**
 * Os artefatos que cada Etapa exige, na ordem do fluxo: quantos ela entregou no período `[de, ate)`, quantos o Auditor
 * abriu e leu até o fim, e quanto custou ao agente escrevê-los (os tokens do texto pelo preço de saída do modelo da
 * execução que o escreveu). O tipo que a Etapa exige e não entregou vem zerado.
 */
export function artefatosPorEtapa(
  banco: DatabaseSync,
  andamentos: readonly ResumoDaDemanda[],
  recorte: { de: string; ate: string; projeto?: string },
) {
  const { entregas, chavesComAnexo } = entregasPorEtapaETipo(banco, andamentos, recorte);
  const { chavesAbertas, chavesLidas } = artefatosAbertosELidos(banco, recorte, chavesComAnexo);
  const artefatoDoTipo = (etapa: EtapaTicket, tipo: TipoDeArtefato, produtor: ProdutorDaEvidencia) => {
    const entregues = entregas.get(chaveDaEntrega(etapa, tipo)) ?? nenhumArtefatoEntregue();
    const abertos = [...entregues.chavesDosArtefatos].filter((chave) => chavesAbertas.has(chave));
    const lidos = abertos.filter((chave) => chavesLidas.has(chave));
    const soTemAbertura = tipo === TIPO_DE_ARTEFATO_PR;
    return {
      tipo,
      produtor,
      gerados: entregues.chavesDosArtefatos.size,
      abertos: abertos.length,
      lidosAteOFim: soTemAbertura ? null : lidos.length,
      taxaDeAbertura: percentualDaParteNoTotal(abertos.length, entregues.chavesDosArtefatos.size),
      taxaDeLeituraAteOFim: soTemAbertura ? null : percentualDaParteNoTotal(lidos.length, abertos.length),
      tokensEscritos: entregues.tokensEscritos,
      custoDeEscrita: entregues.custoDeEscrita,
      escritosSemPreco: entregues.escritosSemPreco,
    };
  };
  return EtapaTicket.options.map((etapa) => ({
    etapa,
    artefatos: catalogoDaEtapa(etapa).flatMap((exigida) =>
      tiposDeArtefatoDaEvidencia(exigida.tipo).map((tipo) =>
        artefatoDoTipo(etapa, tipo as TipoDeArtefato, exigida.produtor),
      ),
    ),
  }));
}
