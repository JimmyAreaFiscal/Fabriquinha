import type { EstadoDemanda, EtapaTicket, TipoMetrica } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { CustoDoUso, LinhaDeUso } from "../../../../modulos/sessoes/publico.ts";
import type {
  InteracaoDoAuditor,
  MetricasDasDemandas,
  MetricasDoMes,
  MetricasPorPersona,
  ValorDaMetricaDoTipo,
} from "../../../system/api/contrato/metricas.ts";
import { caminhoDaDemanda, compacto, custo, duracao, escapar, plural as pluralDe } from "../../apresentacao/render.ts";
import { aparenciaDoEstado, etapaDoSdlc, etapasNaOrdemDoFluxo } from "../../apresentacao/etapas.ts";
import { pilula } from "../demandas/demandas.ts";

type MetricasMes = MetricasDoMes;
type MetricasDaEtapa = MetricasMes["etapas"][number];
type Nivel = MetricasMes["niveis"][number]["nivel"];
type MetricasDaDemandaNoPeriodo = MetricasDasDemandas["demandas"][number];

const indice = (mes: string): number => {
  const [ano = 0, m = 0] = mes.split("-").map(Number);
  return ano * 12 + m - 1;
};

const FORMATO_DO_MES = new Intl.DateTimeFormat("pt-BR", { year: "numeric", month: "2-digit" });

/** O mês de um instante (milissegundos), no fuso do navegador. */
export const mesDe = (instante: number): string => {
  const partes = Object.fromEntries(FORMATO_DO_MES.formatToParts(instante).map((p) => [p.type, p.value]));
  return `${String(partes.year)}-${String(partes.month)}`;
};

/** O mês `n` meses depois (ou antes, com `n` negativo). */
/** @testes função pura da tela, testada sem montar o DOM */
export function somarMeses(mes: string, n: number): string {
  const i = indice(mes) + n;
  return `${String(Math.floor(i / 12))}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/** Quantos meses há de `de` a `ate`, inclusive. */
/** @testes função pura da tela, testada sem montar o DOM */
export const contarMeses = (de: string, ate: string): number => indice(ate) - indice(de) + 1;

/** Os meses de `de` a `ate`, inclusive. */
const mesesDe = (de: string, ate: string): string[] =>
  Array.from({ length: contarMeses(de, ate) }, (_, i) => somarMeses(de, i));

/** `outubro`. */
const FORMATO_DO_MES_POR_EXTENSO = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });
const extenso = (mes: string): string => FORMATO_DO_MES_POR_EXTENSO.format(Date.UTC(0, indice(mes) % 12, 1));

/** `out/26`. */
/** @testes função pura da tela, testada sem montar o DOM */
export const rotuloMes = (mes: string): string => `${extenso(mes).slice(0, 3)}/${mes.slice(2, 4)}`;

const numero = (v: number, casas = 0): string =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });

/** Uma contagem, ou a média de contagens com uma casa. */
const qtd = (v: number): string => numero(v, Number.isInteger(v) ? 0 : 1);

/** A média simples, sem os `null` (mês sem nota fica fora); `null` quando não sobra nada. */
/** @testes função pura da tela, testada sem montar o DOM */
export function media(valores: readonly (number | null)[]): number | null {
  const v = valores.filter((x) => x !== null);
  return v.length > 0 ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** A variação do valor contra a média, em %; vazia quando um dos dois falta ou a média é zero. */
/** @testes função pura da tela, testada sem montar o DOM */
export function variacao(atual: number | null, med: number | null): string {
  if (atual === null || med === null || med === 0) return "";
  const p = Math.round(((atual - med) / med) * 100);
  let seta = "=";
  if (p > 0) seta = "▲";
  else if (p < 0) seta = "▼";
  return `<span class="delta" title="contra a média">${seta} ${String(Math.abs(p))}%</span>`;
}

export type Metrica = "custo" | "tokens" | "demandas" | "tickets" | "prs" | "nota" | "alteracoes";
export type Coluna =
  | "demanda"
  | "titulo"
  | "projeto"
  | "estado"
  | "custo"
  | "tokens"
  | "execucoes"
  | "falhas"
  | "reprovacoes"
  | "duracao"
  | "conformidade"
  | "nota";

/** Os recortes dos detalhes do mês, um por aba. */
export type AbaDosDetalhes = "etapa" | "persona" | "modelo" | "demanda" | "nivel" | "interacao" | "outros";

/** O que o Auditor escolheu na página. `projeto` vazio é "todos". */
export interface EstadoDasMetricas {
  projeto: string;
  de: string;
  ate: string;
  foco: string;
  metrica: Metrica;
  ordem: readonly [Coluna, 1 | -1];
  tabela: boolean;
  /** Os detalhes do mês abertos, e a aba escolhida neles. */
  detalhes: boolean;
  aba: AbaDosDetalhes;
}

export interface DadosDasMetricas {
  projetos: readonly string[];
  /** Um por mês de `de` a `ate` (`GET /api/metricas`). */
  meses: readonly MetricasMes[];
  demandas: readonly MetricasDaDemandaNoPeriodo[];
  interacao: InteracaoDoAuditor;
  /** Uma linha por persona cadastrada no período (`GET /api/metricas/personas`). */
  personas: MetricasPorPersona;
  /** O Uso somado das `demandas`, com a conformidade e a nota do período, que o servidor entrega para o rodapé da tabela. */
  totalDasDemandas: MetricasDasDemandas["total"];
  /** O mês corrente: o último que os filtros oferecem. */
  atual: string;
}

/** O mês em foco depois de trocar um filtro: o mesmo, se o período ainda o contém; senão, o último mês dele. */
export const focoNoPeriodo = ({ de, ate, foco }: Pick<EstadoDasMetricas, "de" | "ate" | "foco">): string =>
  foco >= de && foco <= ate ? foco : ate;

/** O período padrão (F7 §4.2): os 11 meses anteriores mais o corrente, com o foco no corrente. */
export function periodoPadrao(atual: string): Pick<EstadoDasMetricas, "de" | "ate" | "foco"> {
  return { de: somarMeses(atual, -11), ate: atual, foco: atual };
}

interface DefMetrica {
  nome: string;
  valor(m: MetricasMes): number | null;
  formato(v: number): string;
  eixo(v: number): string;
  /** O número que acompanha o valor (as registradas das concluídas), com o nome dele. */
  par?: { valor(m: MetricasMes): number; nome: string };
  /** O complemento do valor no card. */
  extra(m: MetricasMes): string;
  /** O teto do eixo, quando a escala é fixa (a nota, de 1 a 5). */
  teto?: number;
  /** Contagem: o eixo anda de inteiro em inteiro. */
  inteiro?: boolean;
}

const plural = (n: number, um: string, varios: string): string => pluralDe(n, um, varios, qtd);

/** O valor da Métrica de `tipo` no mês: a nota humana e as alterações posteriores são de uma só Etapa cada. */
const valorNoMes = <Tipo extends TipoMetrica>(m: MetricasMes, tipo: Tipo): ValorDaMetricaDoTipo<Tipo> =>
  m.etapas.flatMap((e) => e.metricas).find((x) => x.definicao.tipo === tipo)?.valor as ValorDaMetricaDoTipo<Tipo>;
const notaDoMes = (m: MetricasMes) => valorNoMes(m, "nota_humana");
const alteracoesDoMes = (m: MetricasMes) => valorNoMes(m, "alteracoes_posteriores");

const METRICAS: Record<Metrica, DefMetrica> = {
  custo: {
    nome: "Custo",
    valor: (m) => m.total.custo.conhecido,
    formato: custo,
    eixo: (v) => `$${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}`,
    extra: () => "",
  },
  tokens: {
    nome: "Tokens",
    valor: (m) => m.total.tokens.total,
    formato: compacto,
    eixo: compacto,
    extra: () => "",
    inteiro: true,
  },
  demandas: {
    nome: "Demandas concluídas",
    valor: (m) => m.demandas.concluidas,
    formato: qtd,
    eixo: qtd,
    par: { valor: (m) => m.demandas.registradas, nome: "registradas" },
    extra: (m) => ` <small>de ${qtd(m.demandas.registradas)} registradas</small>`,
    inteiro: true,
  },
  tickets: {
    nome: "Tickets concluídos",
    valor: (m) => m.tickets.concluidos,
    formato: qtd,
    eixo: qtd,
    par: { valor: (m) => m.tickets.criados, nome: "criados" },
    extra: (m) => ` <small>de ${qtd(m.tickets.criados)} criados</small>`,
    inteiro: true,
  },
  prs: {
    nome: "PRs mergeados",
    valor: (m) => m.prs.mergeados,
    formato: qtd,
    eixo: qtd,
    par: { valor: (m) => m.prs.abertos, nome: "abertos" },
    extra: (m) => ` <small>de ${qtd(m.prs.abertos)} abertos</small>`,
    inteiro: true,
  },
  nota: {
    nome: "Nota humana",
    valor: (m) => notaDoMes(m).media,
    formato: (v) => numero(v, 1),
    eixo: qtd,
    par: { valor: (m) => notaDoMes(m).quantidade, nome: "notas dadas" },
    extra: (m) => ` <small>de 5 · ${plural(notaDoMes(m).quantidade, "nota", "notas")}</small>`,
    teto: 5,
    inteiro: true,
  },
  alteracoes: {
    nome: "Alterações posteriores (linhas)",
    valor: (m) => alteracoesDoMes(m).alteradasPorHumanos,
    formato: qtd,
    eixo: qtd,
    par: { valor: (m) => alteracoesDoMes(m).adicionadas, nome: "linhas adicionadas" },
    extra: (m) => ` <small>de ${qtd(alteracoesDoMes(m).adicionadas)} adicionadas</small>`,
    inteiro: true,
  },
};

/** Os quatro cards do topo da página. */
const METRICAS_DO_TOPO: readonly Metrica[] = ["custo", "demandas", "prs", "nota"];
/** Os cards que ficam na aba Outros indicadores, atrás do clique nos detalhes. */
const OUTROS_INDICADORES: readonly Metrica[] = ["tokens", "tickets", "alteracoes"];

/** O mês do período; fora dele é defeito de quem chama. */
function doPeriodo(meses: readonly MetricasMes[], mes: string): MetricasMes {
  const achado = meses.find((m) => m.mes === mes);
  if (!achado) throw new Error(`${mes} está fora do período`);
  return achado;
}

/** O mês em foco, a posição dele e os meses do período anteriores a ele, que formam a média. */
function recorte(meses: readonly MetricasMes[], foco: string) {
  const anteriores = meses.filter((m) => m.mes < foco);
  return { k: anteriores.length, atual: doPeriodo(meses, foco), anteriores };
}

function opcoesDeMes(atual: string, escolhido: string, desabilitado: (mes: string) => boolean): string {
  // ponytail: oferece os últimos 36 meses; ampliar quando houver histórico mais antigo que valha comparar.
  return mesesDe(somarMeses(atual, -35), atual)
    .map(
      (m) =>
        `<option value="${m}"${m === escolhido ? " selected" : ""}${desabilitado(m) ? " disabled" : ""}>${rotuloMes(m)}</option>`,
    )
    .join("");
}

/** A frase da comparação (F7 §4.4), sob o título da página. */
/** @testes função pura da tela, testada sem montar o DOM */
export function resumo({ de, foco }: Pick<EstadoDasMetricas, "de" | "foco">): string {
  const n = contarMeses(de, foco) - 1;
  if (n === 0) return `${rotuloMes(foco)} é o primeiro mês do período: sem média para comparar`;
  if (n === 1) return `${rotuloMes(foco)} comparado com o mês anterior (${rotuloMes(de)})`;
  return `${rotuloMes(foco)} comparado com a média dos ${qtd(n)} meses anteriores (${rotuloMes(de)} a ${rotuloMes(somarMeses(foco, -1))})`;
}

const SETA_PARA_BAIXO =
  '<svg class="seta" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const SETA_PARA_A_DIREITA =
  '<svg class="seta" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

/** O projeto e o período, à direita do título; "últimos 12 meses" só aparece quando o período foi trocado. */
function filtros(dados: DadosDasMetricas, e: EstadoDasMetricas): string {
  const projetos = dados.projetos
    .map((p) => `<option value="${escapar(p)}"${p === e.projeto ? " selected" : ""}>${escapar(p)}</option>`)
    .join("");
  const de = opcoesDeMes(dados.atual, e.de, (m) => m > e.ate || contarMeses(m, e.ate) > 24);
  const ate = opcoesDeMes(dados.atual, e.ate, (m) => m < e.de || contarMeses(e.de, m) > 24);
  const padrao = periodoPadrao(dados.atual);
  const voltarAoPadrao =
    e.de === padrao.de && e.ate === padrao.ate
      ? ""
      : '<button type="button" class="btn btn-fantasma" data-padrao>últimos 12 meses</button>';
  return `<div class="filtros-das-metricas">${voltarAoPadrao}
    <span class="seletor-das-metricas"><select aria-label="Projeto" data-filtro="projeto"><option value="">Todos os projetos</option>${projetos}</select>${SETA_PARA_BAIXO}</span>
    <span class="seletor-das-metricas seletor-do-periodo"><select aria-label="De" data-filtro="de">${de}</select><span aria-hidden="true">–</span><select aria-label="Até" data-filtro="ate">${ate}</select>${SETA_PARA_BAIXO}</span>
  </div>`;
}

/**
 * O custo do jeito que o servidor o escreve, com o aviso em destaque: o das sessões sem custo
 * (`≥ US$ 4,20 (1 sessão sem custo)`) num tom, e o do custo só estimado (`US$ 4,20 (estimado em 1 sessão)`) em outro.
 */
function custoEmDestaque(texto: string, { trabalhosSemCusto }: CustoDoUso): string {
  const corte = texto.indexOf(" (");
  const classe = trabalhosSemCusto > 0 ? "sem-custo" : "estimado";
  return corte < 0 ? texto : `${texto.slice(0, corte)} <small class="${classe}">${texto.slice(corte + 1)}</small>`;
}

/** Os cards das `chaves`: valor do mês em foco, média dos anteriores e variação; o escolhido fica marcado. */
function cards(
  meses: readonly MetricasMes[],
  e: EstadoDasMetricas,
  chaves: readonly Metrica[],
  classe: string,
): string {
  const { atual, anteriores } = recorte(meses, e.foco);
  const card = (chave: Metrica) => {
    const def = METRICAS[chave];
    const valor = def.valor(atual);
    const med = media(anteriores.map((m) => def.valor(m)));
    const fmt = (v: number | null) => (v === null ? "—" : def.formato(v));
    const comparacao = anteriores.length === 0 ? "sem meses anteriores" : `média ${fmt(med)}`;
    return `<button type="button" class="kpi" data-metrica="${chave}" aria-pressed="${String(e.metrica === chave)}">
      <span class="rotulo">${def.nome}</span><span class="kpi-valor">${chave === "custo" ? custoEmDestaque(atual.total.textoDoCusto, atual.total.custo) : fmt(valor)}${def.extra(atual)}</span>
      <span class="kpi-media">${comparacao}${variacao(valor, med)}</span></button>`;
  };
  return `<div class="${classe}">${chaves.map(card).join("")}</div>`;
}

/** O passo "redondo" (1, 2 ou 5 × 10ⁿ) para cerca de 4 linhas de grade até `topo`. */
function passo(topo: number): number {
  const bruto = (topo || 1) / 4;
  const p = 10 ** Math.floor(Math.log10(bruto));
  const n = bruto / p;
  if (n <= 2) return 2 * p;
  if (n <= 5) return 5 * p;
  return 10 * p;
}

/** O mês em foco destacado, os da média num tom e os posteriores apagados. */
function classeDaColuna(i: number, foco: number): string {
  if (i === foco) return "barra-do-foco";
  return i < foco ? "barra-da-media" : "barra-posterior";
}

/** A escala do eixo: o passo da grade, quantas linhas cabem e a altura, em %, de um valor. */
function escalaDoEixo(def: DefMetrica, topo: number) {
  const minimo = def.inteiro ? 1 : 0;
  const p = def.teto ? 1 : Math.max(minimo, passo(topo));
  const linhas = Math.max(1, Math.ceil(topo / p));
  const maximo = p * linhas;
  return { p, linhas, altura: (v: number) => `${((v / maximo) * 100).toFixed(1)}%` };
}

/**
 * Evolução por mês do card escolhido (F7 §4.4): uma coluna fina por mês, num só eixo com a grade discreta, o mês em
 * foco destacado e com o valor, os meses da média num tom, os posteriores apagados e a linha tracejada da média.
 * Cada mês é um botão da altura do gráfico, que mostra a dica e, no clique, leva o foco para ele.
 */
/** @testes função pura da tela, testada sem montar o DOM */
export function evolucao(meses: readonly MetricasMes[], e: EstadoDasMetricas): string {
  const def = METRICAS[e.metrica];
  const { k: kFoco, anteriores } = recorte(meses, e.foco);
  const valores = meses.map((m) => def.valor(m));
  const med = media(anteriores.map((m) => def.valor(m)));
  const { p, linhas, altura } = escalaDoEixo(def, def.teto ?? Math.max(...valores.map(Number), med ?? 0));
  const grade = Array.from(
    { length: linhas + 1 },
    (_, i) => `<span class="grade-do-eixo" style="bottom:${altura(p * i)}"><span>${def.eixo(p * i)}</span></span>`,
  ).join("");
  const linhaDaMedia =
    med === null
      ? ""
      : `<span class="linha-da-media" style="bottom:${altura(med)}"><span>média ${def.formato(med)}</span></span>`;
  const colunas = meses.map((mes, i) => {
    const valor = def.valor(mes);
    const texto = valor === null ? "—" : def.formato(valor);
    const barra = valor
      ? `<span class="barra-do-mes ${classeDaColuna(i, kFoco)}" style="height:${altura(valor)}"></span>`
      : "";
    const rotulo =
      i === kFoco && valor !== null
        ? `<span class="valor-da-coluna" style="bottom:${altura(valor)}">${texto}</span>`
        : "";
    return `<button type="button" class="coluna-do-mes" data-mes="${mes.mes}" aria-pressed="${String(i === kFoco)}" aria-label="${rotuloMes(mes.mes)}: ${texto}">${barra}${rotulo}</button>`;
  });
  const rotulosDosMeses = meses.map(
    (mes, i) => `<span${i === kFoco ? ' class="foco"' : ""}>${rotuloMes(mes.mes)}</span>`,
  );
  return `<div class="grafico-mensal"><div class="plano-do-grafico"><div class="grade-e-media" aria-hidden="true">${grade}${linhaDaMedia}</div>
    <div class="colunas-dos-meses" role="group" aria-label="Mês em foco">${colunas.join("")}</div></div>
    <div class="meses-do-grafico" aria-hidden="true">${rotulosDosMeses.join("")}</div></div>`;
}

/** Uma linha da dica: a cor da marca, o valor e o nome. */
type LinhaDaDica = readonly [cor: string, valor: string, nome: string];

/** A dica de um mês do gráfico: o valor, o par e, no mês em foco, a média dos anteriores. */
export function dica(
  meses: readonly MetricasMes[],
  e: EstadoDasMetricas,
  mes: string,
): { titulo: string; linhas: LinhaDaDica[] } {
  const def = METRICAS[e.metrica];
  const { anteriores } = recorte(meses, e.foco);
  const m = doPeriodo(meses, mes);
  const v = def.valor(m);
  const linhas: LinhaDaDica[] = [["var(--acento)", v === null ? "—" : def.formato(v), def.nome.toLowerCase()]];
  if (def.par) linhas.push(["var(--mudo)", qtd(def.par.valor(m)), def.par.nome]);
  const med = media(anteriores.map((x) => def.valor(x)));
  if (m.mes === e.foco && med !== null) linhas.push(["var(--mudo)", def.formato(med), "média dos anteriores"]);
  return { titulo: `${rotuloMes(m.mes)} · ${m.mes === e.foco ? "em foco" : "clique para focar"}`, linhas };
}

/** O **ver tabela** do gráfico: os mesmos números, mês a mês. */
/** @testes função pura da tela, testada sem montar o DOM */
export function tabelaDaEvolucao(meses: readonly MetricasMes[], e: EstadoDasMetricas): string {
  const def = METRICAS[e.metrica];
  const linhas = meses.map((m) => {
    const v = def.valor(m);
    const foco = m.mes === e.foco ? ' <span class="muted">· em foco</span>' : "";
    const par = def.par ? `<td class="num">${qtd(def.par.valor(m))}</td>` : "";
    return `<tr><td>${rotuloMes(m.mes)}${foco}</td><td class="num">${v === null ? "—" : def.formato(v)}</td>${par}</tr>`;
  });
  const par = def.par ? `<th class="num">${def.par.nome}</th>` : "";
  return `<div class="rola"><table class="tabela"><thead><tr><th>Mês</th><th class="num">${def.nome}</th>${par}</tr></thead><tbody>${linhas.join("")}</tbody></table></div>`;
}

/** A legenda do gráfico: só as marcas que ele desenha. */
function legendaDaEvolucao(meses: readonly MetricasMes[], e: EstadoDasMetricas): string {
  const temMedia = recorte(meses, e.foco).anteriores.length > 0;
  const daMedia = temMedia
    ? '<span><i class="marca-da-media"></i>meses da média</span><span><i class="marca-da-linha"></i>média</span>'
    : "";
  return `<div class="legenda-do-grafico"><span><i class="marca-do-foco"></i>${rotuloMes(e.foco)}</span>${daMedia}</div>`;
}

function blocoDaEvolucao(meses: readonly MetricasMes[], e: EstadoDasMetricas): string {
  const def = METRICAS[e.metrica];
  const area = e.tabela ? tabelaDaEvolucao(meses, e) : evolucao(meses, e);
  return `<section class="evolucao superficie" aria-label="Evolução por mês"><div class="cabeca-da-evolucao"><h2>${def.nome} por mês</h2>
    ${e.tabela ? "" : legendaDaEvolucao(meses, e)}
    <button type="button" class="ver-tabela" data-tabela>${e.tabela ? "ver gráfico" : "ver tabela"}</button></div>
    <div data-evolucao>${area}</div></section>`;
}

/** O que a seção mostra de cada Métrica de Sucesso: o número que se compara com a média e o complemento dele. */
interface ApresentacaoDaMetrica<Valor> {
  numero(valor: Valor): number | null;
  formato(numero: number): string;
  detalhe(valor: Valor): string;
}

const APRESENTACAO_DAS_METRICAS: {
  aprovacoes_e_reprovacoes: ApresentacaoDaMetrica<ValorDaMetricaDoTipo<"aprovacoes_e_reprovacoes">>;
  conformidade_com_o_plano: ApresentacaoDaMetrica<ValorDaMetricaDoTipo<"conformidade_com_o_plano">>;
  alteracoes_posteriores: ApresentacaoDaMetrica<ValorDaMetricaDoTipo<"alteracoes_posteriores">>;
  exigencias_de_alteracao: ApresentacaoDaMetrica<ValorDaMetricaDoTipo<"exigencias_de_alteracao">>;
  bugs_nos_arquivos_revisados: ApresentacaoDaMetrica<ValorDaMetricaDoTipo<"bugs_nos_arquivos_revisados">>;
  nota_humana: ApresentacaoDaMetrica<ValorDaMetricaDoTipo<"nota_humana">>;
} = {
  aprovacoes_e_reprovacoes: {
    numero: (v) => v.reprovacoes,
    formato: qtd,
    detalhe: (v) =>
      `de ${plural(v.aprovacoes + v.reprovacoes, "Gate", "Gates")} · ${plural(v.aprovacoes, "aprovação", "aprovações")}`,
  },
  conformidade_com_o_plano: {
    numero: (v) => (v.percentual === null ? null : v.percentual / 100),
    formato: (v) => numero(v, 2),
    detalhe: (v) => `Jaccard médio · ${plural(v.rodadas.length, "PR", "PRs")}`,
  },
  alteracoes_posteriores: {
    numero: (v) => v.alteradasPorHumanos,
    formato: qtd,
    detalhe: (v) => `de ${qtd(v.adicionadas)} linhas adicionadas`,
  },
  exigencias_de_alteracao: {
    numero: (v) => v.reprovacoes,
    formato: qtd,
    detalhe: (v) => (v.reprovacoes === 1 ? "reprovação" : "reprovações"),
  },
  bugs_nos_arquivos_revisados: {
    numero: (v) => v.alteradasPorHumanos,
    formato: qtd,
    detalhe: () => "linhas alteradas por humanos",
  },
  nota_humana: {
    numero: (v) => v.media,
    formato: (v) => numero(v, 1),
    detalhe: (v) => `de 5 · ${plural(v.quantidade, "nota", "notas")}`,
  },
};

/** O valor da Métrica de `tipo` na Etapa do mês: toda Etapa do catálogo vem em todo mês. */
const valorDaEtapa = (m: MetricasMes, etapa: EtapaTicket, tipo: TipoMetrica): unknown =>
  m.etapas
    .filter((x) => x.etapa === etapa)
    .flatMap((x) => x.metricas)
    .find((x) => x.definicao.tipo === tipo)?.valor;

/** O Uso é a Métrica de todas as Etapas. */
const usoDaEtapa = (etapa: MetricasDaEtapa) =>
  etapa.metricas.find((m) => m.definicao.tipo === "uso") as {
    definicao: MetricasDaEtapa["metricas"][number]["definicao"];
    valor: ValorDaMetricaDoTipo<"uso">;
  };

const tokensDoModelo = (x: LinhaDeUso): number =>
  x.tokens_entrada + x.tokens_saida + x.tokens_cache_leitura + x.tokens_cache_escrita;

/** A comparação do card com a média dos meses anteriores: o texto da média e a variação. */
function comparacaoComAMedia(
  valor: number | null,
  anteriores: readonly (number | null)[],
  formato: (v: number) => string,
): string {
  if (anteriores.length === 0) return "sem meses anteriores";
  const med = media(anteriores);
  return `média ${med === null ? "—" : formato(med)}${variacao(valor, med)}`;
}

function metricaDeSucesso(
  { definicao, valor }: MetricasDaEtapa["metricas"][number],
  etapa: EtapaTicket,
  { anteriores }: ReturnType<typeof recorte>,
): string {
  const apresentacao = APRESENTACAO_DAS_METRICAS[
    definicao.tipo as keyof typeof APRESENTACAO_DAS_METRICAS
  ] as ApresentacaoDaMetrica<unknown>;
  const atual = apresentacao.numero(valor);
  const dosAnteriores = anteriores.map((m) => apresentacao.numero(valorDaEtapa(m, etapa, definicao.tipo)));
  return `<div class="metrica-sucesso"><span class="rotulo">${escapar(definicao.rotulo)}</span>
        <span class="kpi-valor">${atual === null ? "—" : apresentacao.formato(atual)} <small>${apresentacao.detalhe(valor)}</small></span>
        <span class="kpi-media">${comparacaoComAMedia(atual, dosAnteriores, (n) => apresentacao.formato(n))}</span>
        <span class="fonte">${escapar(definicao.fonte)}</span></div>`;
}

/** O custo de um modelo: "sem custo" quando desconhecido, e o valor com a marca "estimado" quando veio do catálogo de preços. */
const custoDoModelo = (x: LinhaDeUso): string => {
  if (x.custo === null) return "sem custo";
  return x.custo_estimado ? `${custo(x.custo)} <small class="estimado">estimado</small>` : custo(x.custo);
};

/** Uma linha de modelo do Uso: o nome, o provedor, a trilha por tipo na largura relativa ao maior, os tokens e o custo. */
function linhaDoModelo(x: LinhaDeUso, maximo: number): string {
  const [provedor = "", ...nome] = x.modelo.split("/");
  const rotulo = nome.length > 0 ? `${escapar(nome.join("/"))}<small>${escapar(provedor)}</small>` : escapar(provedor);
  const partes = [
    ["cache", x.tokens_cache_leitura + x.tokens_cache_escrita, "var(--serie-3)"],
    ["entrada", x.tokens_entrada, "var(--serie-1)"],
    ["saída", x.tokens_saida, "var(--serie-2)"],
  ] as const;
  const trilha = partes
    .filter(([, v]) => v > 0)
    .map(
      ([nomeDoTipo, v, cor]) =>
        `<i style="flex:${String(v)};background:${cor}" title="${nomeDoTipo} ${compacto(v)}"></i>`,
    )
    .join("");
  return `<div class="uso-modelo"><span class="nome">${rotulo}</span>
      <div class="trilho-do-modelo"><div class="trilha" style="width:${((tokensDoModelo(x) / maximo) * 100).toFixed(1)}%">${trilha}</div></div>
      <span class="vals"><small>${compacto(tokensDoModelo(x))}</small><b>${custoDoModelo(x)}</b></span></div>`;
}

/** Os modelos do mais caro ao mais barato; o custo desconhecido fica depois dos conhecidos. */
const modelosPorCusto = (modelos: readonly LinhaDeUso[]): LinhaDeUso[] =>
  modelos.toSorted((a, b) => (b.custo ?? -1) - (a.custo ?? -1) || tokensDoModelo(b) - tokensDoModelo(a));

function usoDaSecao(
  etapa: MetricasDaEtapa,
  maximo: number,
  { anteriores }: ReturnType<typeof recorte>,
  rotuloDoMes: string,
): string {
  const { definicao, valor: uso } = usoDaEtapa(etapa);
  const dosAnteriores = anteriores.map(
    (m) => (valorDaEtapa(m, etapa.etapa, "uso") as ValorDaMetricaDoTipo<"uso">).custo.conhecido,
  );
  const sessoes = uso.custoExterno.sessoes;
  const partes = [`${compacto(uso.tokens.total)} tokens`];
  if (sessoes > 0) partes.push(plural(sessoes, "sessão declarada pelo produtor", "sessões declaradas pelo produtor"));
  if (uso.execucoes > 0 || sessoes === 0) {
    partes.push(plural(uso.execucoes, "execução", "execuções"), plural(uso.falhas, "falha", "falhas"));
    if (uso.execucoes > 0) partes.push(`${duracao(uso.duracaoMs / uso.execucoes)} por execução`);
  }
  const modelos =
    uso.modelos.length > 0
      ? modelosPorCusto(uso.modelos)
          .map((x) => linhaDoModelo(x, maximo))
          .join("")
      : `<p class="muted">Nenhum modelo usado em ${rotuloDoMes}.</p>`;
  return `<div class="uso-etapa"><span class="rotulo">${escapar(definicao.rotulo)}</span>
      <span class="kpi-valor">${custoEmDestaque(uso.textoDoCusto, uso.custo)}</span>
      <span class="kpi-media">${comparacaoComAMedia(uso.custo.conhecido, dosAnteriores, custo)}</span>
      <span class="fonte">${partes.join(" · ")}</span>
      <div class="modelos-etapa">${modelos}</div></div>`;
}

const LEGENDA_DOS_TOKENS =
  '<div class="legenda-do-grafico legenda-dos-tokens"><span><i style="background:var(--serie-3)"></i>cache</span><span><i style="background:var(--serie-1)"></i>entrada</span><span><i style="background:var(--serie-2)"></i>saída</span></div>';

/** A frase que explica o recorte aberto, acima do conteúdo dele. */
const descricaoDoRecorte = (texto: string, extra = ""): string =>
  `<div class="descricao-do-recorte"><p>${texto}</p>${extra}</div>`;

function porEtapa(meses: readonly MetricasMes[], e: EstadoDasMetricas): string {
  const contexto = recorte(meses, e.foco);
  const rotuloDoMes = rotuloMes(e.foco);
  const ordem = etapasNaOrdemDoFluxo();
  const etapas = contexto.atual.etapas.toSorted((a, b) => ordem.indexOf(a.etapa) - ordem.indexOf(b.etapa));
  const maximo = Math.max(1, ...etapas.flatMap((x) => usoDaEtapa(x).valor.modelos.map(tokensDoModelo)));
  const secoes = etapas.map((etapa) => {
    const { exibicao, escopo: escopoDaEtapa } = etapaDoSdlc(etapa.etapa);
    const { titulo, modo } = exibicao.nasMetricas;
    const escopo = escopoDaEtapa.charAt(0).toUpperCase() + escopoDaEtapa.slice(1);
    const deSucesso = etapa.metricas.filter((m) => m.definicao.tipo !== "uso");
    const metricas =
      deSucesso.length > 0
        ? deSucesso.map((m) => metricaDeSucesso(m, etapa.etapa, contexto)).join("")
        : '<p class="muted">Só Uso: o catálogo não declara outra Métrica.</p>';
    return `<section class="etapa-metricas superficie" aria-label="${escapar(titulo)}">
    <div class="cabeca-da-etapa"><h3>${escapar(titulo)}</h3><span class="sub">${escapar(modo)} · por ${escopo}</span></div>
    <div class="metricas-sucesso">${metricas}</div>
    ${usoDaSecao(etapa, maximo, contexto, rotuloDoMes)}
  </section>`;
  });
  return `${descricaoDoRecorte(`${rotuloDoMes} · as Métricas de Sucesso de cada Etapa e o Uso, contra a média dos meses anteriores`, LEGENDA_DOS_TOKENS)}
  <div class="grade-de-etapas">${secoes.join("")}</div>`;
}

const NOME_DO_NIVEL: Record<Nivel, string> = {
  execucao: "Execução",
  sessao: "Sessão",
  ticket: "Ticket",
  rodada: "Rodada",
  demanda: "Demanda",
  projeto: "Projeto",
};

/** Os níveis do agrupamento execução → projeto: cada um soma o mesmo total do mês, e o aviso das sessões sem custo fecha o bloco. */
function porNivel(m: MetricasMes): string {
  const linhas = m.niveis.map(
    (n) => `<tr><td>${NOME_DO_NIVEL[n.nivel]}</td><td class="num">${qtd(n.grupos)}</td>
      <td class="num">${qtd(n.total.execucoes)}</td><td class="num">${compacto(n.total.tokens.total)}</td><td class="num">${n.total.textoDoCusto}</td></tr>`,
  );
  const { trabalhosSemCusto: semCusto, trabalhosComCustoEstimado: estimados } = m.total.custo;
  const avisos = [
    ...(semCusto > 0
      ? [
          `≥: ${plural(semCusto, "sessão sem custo informado", "sessões sem custo informado")}; o custo delas fica fora da soma.`,
        ]
      : []),
    ...(estimados > 0
      ? [
          `estimado: o pi não informou o custo de ${plural(estimados, "sessão", "sessões")}; ele foi estimado pelo preço do catálogo de modelos.`,
        ]
      : []),
  ];
  const aviso = avisos.map((linha) => `\n    <p class="aviso-do-recorte">${linha}</p>`).join("");
  return `${descricaoDoRecorte(`${rotuloMes(m.mes)} · execução → sessão → ticket → rodada → demanda → projeto: a soma de cada nível é o total do mês`)}
    <div class="rola"><table class="tabela"><thead><tr><th>Nível</th><th class="num">Grupos</th><th class="num">Execuções</th><th class="num">Tokens</th><th class="num">Custo</th></tr></thead>
    <tbody>${linhas.join("")}</tbody></table></div>${aviso}`;
}

function porModelo(m: MetricasMes): string {
  const rotulo = rotuloMes(m.mes);
  const modelos = modelosPorCusto(m.total.modelos);
  const maximo = Math.max(...modelos.map(tokensDoModelo)) || 1;
  const itens = modelos.map((x) => linhaDoModelo(x, maximo));
  const estimado = modelos.some((x) => x.custo_estimado) ? " ou, marcado, estimado pelo preço do catálogo" : "";
  if (itens.length === 0) return descricaoDoRecorte(`Nenhum modelo usado em ${rotulo}.`);
  return `${descricaoDoRecorte(`${rotulo} · tokens por tipo e custo como o pi calculou${estimado}`, LEGENDA_DOS_TOKENS)}
    <div class="lista-de-modelos">${itens.join("")}</div>`;
}

const TEXTO: ReadonlySet<Coluna> = new Set(["titulo", "projeto", "estado"]);

function valorDaColuna(d: MetricasDaDemandaNoPeriodo, c: Coluna): string | number | null {
  switch (c) {
    case "demanda":
      return d.demanda;
    case "titulo":
      return d.titulo;
    case "projeto":
      return d.projeto;
    case "estado":
      return aparenciaDoEstado(d.estado as EstadoDemanda)[0];
    case "custo":
      return d.custo.conhecido;
    case "tokens":
      return d.tokens.total;
    case "duracao":
      return d.duracaoMs;
    case "conformidade":
      return d.conformidade;
    case "nota":
      return d.nota;
    default:
      return d[c];
  }
}

/** A ordem depois de um clique no cabeçalho: a mesma coluna inverte; outra começa crescente no texto e na demanda. */
export function proximaOrdem(
  [coluna, direcao]: EstadoDasMetricas["ordem"],
  clicada: Coluna,
): EstadoDasMetricas["ordem"] {
  if (coluna === clicada) return [clicada, direcao === 1 ? -1 : 1];
  return [clicada, TEXTO.has(clicada) || clicada === "demanda" ? 1 : -1];
}

function ordenar(demandas: readonly MetricasDaDemandaNoPeriodo[], [coluna, direcao]: EstadoDasMetricas["ordem"]) {
  return demandas.toSorted((a, b) => {
    const va = valorDaColuna(a, coluna);
    const vb = valorDaColuna(b, coluna);
    const d =
      typeof va === "string" && typeof vb === "string"
        ? va.localeCompare(vb, "pt-BR", { numeric: true })
        : Number(va ?? -1) - Number(vb ?? -1);
    return d * direcao;
  });
}

/** O Jaccard do plano × arquivos alterados, de 0 a 1 com duas casas. */
const conformidadeEmTexto = (percentual: number | null): string =>
  percentual === null ? "—" : numero(percentual / 100, 2);
const notaEmTexto = (nota: number | null): string => (nota === null ? "—" : numero(nota, 1));

function tabelaDeDemandas(
  { demandas, totalDasDemandas }: Pick<DadosDasMetricas, "demandas" | "totalDasDemandas">,
  e: EstadoDasMetricas,
): string {
  const todos = e.projeto === "";
  const [coluna, direcao] = e.ordem;
  const aria = direcao < 0 ? "descending" : "ascending";
  const th = (c: Coluna, rotulo: string, num = true) => {
    const sort = coluna === c ? ` aria-sort="${aria}"` : "";
    return `<th class="${num ? "num " : ""}ordenavel"${sort}><button type="button" data-ordem="${c}">${rotulo}</button></th>`;
  };
  const linhas = ordenar(demandas, e.ordem).map(
    (d) => `<tr><td><a class="id" href="${caminhoDaDemanda(d.demanda)}">${escapar(d.demanda)}</a></td>
      <td class="titulo-da-demanda">${escapar(d.titulo)}</td>
      ${todos ? `<td class="muted">${escapar(d.projeto)}</td>` : ""}
      <td>${pilula(aparenciaDoEstado(d.estado as EstadoDemanda))}</td>
      <td class="num">${d.textoDoCusto}</td><td class="num">${compacto(d.tokens.total)}</td>
      <td class="num">${qtd(d.execucoes)}</td><td class="num">${qtd(d.falhas)}</td><td class="num">${qtd(d.reprovacoes)}</td>
      <td class="num">${duracao(d.duracaoMs)}</td><td class="num">${conformidadeEmTexto(d.conformidade)}</td><td class="num">${notaEmTexto(d.nota)}</td></tr>`,
  );
  const soma = (f: (d: MetricasDaDemandaNoPeriodo) => number) => demandas.reduce((t, d) => t + f(d), 0);
  return `<div class="rola"><table class="tabela tabela-demandas"><thead><tr>${th("demanda", "Demanda", false)}${th("titulo", "Título", false)}${todos ? th("projeto", "Projeto", false) : ""}${th("estado", "Fase", false)}${th("custo", "Custo")}${th("tokens", "Tokens")}${th("execucoes", "Execuções")}${th("falhas", "Falhas")}${th("reprovacoes", "Reprovações")}${th("duracao", "Duração")}${th("conformidade", "Conformidade")}${th("nota", "Nota humana")}</tr></thead>
    <tbody>${linhas.join("")}</tbody>
    <tfoot><tr><td colspan="${todos ? "4" : "3"}">${plural(demandas.length, "demanda", "demandas")}</td><td class="num">${totalDasDemandas.textoDoCusto}</td><td class="num">${compacto(totalDasDemandas.tokens.total)}</td><td class="num">${qtd(soma((d) => d.execucoes))}</td><td class="num">${qtd(soma((d) => d.falhas))}</td><td class="num">${qtd(soma((d) => d.reprovacoes))}</td><td class="num">${duracao(soma((d) => d.duracaoMs))}</td><td class="num">${conformidadeEmTexto(totalDasDemandas.conformidade)}</td><td class="num">${notaEmTexto(totalDasDemandas.nota)}</td></tr></tfoot>
    </table></div>`;
}

function porDemanda(dados: Pick<DadosDasMetricas, "demandas" | "totalDasDemandas">, e: EstadoDasMetricas): string {
  const escopo = e.projeto === "" ? "todos os projetos" : escapar(e.projeto);
  const corpo =
    dados.demandas.length > 0
      ? tabelaDeDemandas(dados, e)
      : '<p class="muted">Nenhuma demanda com execução no período.</p>';
  return `${descricaoDoRecorte(`Demandas com execução de ${rotuloMes(e.de)} a ${rotuloMes(e.ate)} · ${escopo} · clique no cabeçalho para ordenar · ≥ há sessão sem custo informado · conformidade: Jaccard do plano × arquivos alterados · nota: média do Gate do PR`)}
    ${corpo}`;
}

export function tabelaPorPersona(personas: MetricasPorPersona): string {
  const linhas = personas.map(
    (p) => `<tr><td><a href="/personas/${String(p.persona_id)}">${escapar(p.nome)}</a></td>
      <td class="muted">${escapar(p.papel)}</td>
      <td class="num">${notaEmTexto(p.media_das_notas_do_pr)}</td><td class="num">${qtd(p.prs_reprovados)}</td>
      <td class="num">${qtd(p.reprovacoes_no_planejamento)}</td><td class="num">${qtd(p.reprovacoes_tecnicas)}</td>
      <td class="num">${qtd(p.devolucoes_do_auditor)}</td>
      <td class="num">${compacto(p.uso.tokens.total)}</td><td class="num">${p.uso.textoDoCusto}</td></tr>`,
  );
  return `<div class="rola"><table class="tabela tabela-personas"><thead><tr><th>Persona</th><th>Papel</th><th class="num">Nota média do PR</th><th class="num">PRs reprovados</th><th class="num">Reprovações no planejamento</th><th class="num">Reprovações técnicas</th><th class="num">Devoluções do Auditor</th><th class="num">Tokens</th><th class="num">Custo</th></tr></thead>
    <tbody>${linhas.join("")}</tbody></table></div>`;
}

function porPersona(personas: MetricasPorPersona, e: EstadoDasMetricas): string {
  const corpo = personas.length > 0 ? tabelaPorPersona(personas) : '<p class="muted">Nenhuma persona cadastrada.</p>';
  return `${descricaoDoRecorte(`Personas de ${rotuloMes(e.de)} a ${rotuloMes(e.ate)} · nota e reprovação do PR contam para cada persona que atuou na rodada · execução sem persona fica de fora`)}
    ${corpo}`;
}

const PERCENTUAL_SEM_DADOS = "sem dados";

const taxaDaInteracao = (percentual: number | null, parte: number, total: number): string =>
  percentual === null ? PERCENTUAL_SEM_DADOS : `${qtd(percentual)}% (${qtd(parte)} de ${qtd(total)})`;

const COLUNAS_DE_MUDANCA_DO_GATE: readonly (readonly [
  chave: keyof InteracaoDoAuditor["gates"][number]["mudancas"],
  rotulo: string,
])[] = [
  ["reprovacao", "Reprovação"],
  ["ajuste_na_conversa", "Ajuste na conversa"],
  ["resposta_fora_da_recomendada", "Resposta fora da recomendada"],
  ["nota_abaixo_de_5", "Nota abaixo de 5"],
];

/** Um bloco da Interação do Auditor: o título, a explicação e a tabela. */
const blocoDaInteracao = (titulo: string, explicacao: string, cabecalho: string, linhas: readonly string[]): string =>
  `<section class="bloco-da-interacao" aria-label="${titulo}"><div class="cabeca-do-bloco"><h3>${titulo}</h3><span class="sub">${explicacao}</span></div>
    <div class="rola"><table class="tabela"><thead><tr>${cabecalho}</tr></thead>
    <tbody>${linhas.join("")}</tbody></table></div></section>`;

function perguntasPorEtapa({ etapas }: InteracaoDoAuditor): string {
  const ordem = etapasNaOrdemDoFluxo();
  const linhas = etapas
    .toSorted((a, b) => ordem.indexOf(a.etapa) - ordem.indexOf(b.etapa))
    .map(
      (linha) =>
        `<tr><td>${escapar(etapaDoSdlc(linha.etapa).exibicao.nasMetricas.titulo)}</td><td class="num">${taxaDaInteracao(linha.percentual, linha.recomendadas, linha.total)}</td></tr>`,
    );
  return blocoDaInteracao(
    "Perguntas por Etapa",
    "recomendada aceita: respostas na opção recomendada sobre as respostas a perguntas com recomendação",
    '<th>Etapa</th><th class="num">Recomendada aceita</th>',
    linhas,
  );
}

function decisoesPorGate({ gates }: InteracaoDoAuditor): string {
  const cabecalhos = COLUNAS_DE_MUDANCA_DO_GATE.map(([, rotulo]) => `<th class="num">${rotulo}</th>`).join("");
  const linhas = gates.map((gate) => {
    const mudancas = COLUNAS_DE_MUDANCA_DO_GATE.map(
      ([chave]) => `<td class="num">${qtd(gate.mudancas[chave])}</td>`,
    ).join("");
    return `<tr><td>${gate.gate}</td><td class="num">${qtd(gate.total)}</td><td class="num">${taxaDaInteracao(gate.aprovadoSemMudanca, gate.semMudanca, gate.total)}</td>${mudancas}</tr>`;
  });
  return blocoDaInteracao(
    "Decisões por Gate",
    "aprovado sem mudança: aprovação sem reprovação, ajuste na conversa, resposta fora da recomendada nem nota abaixo de 5",
    `<th>Gate</th><th class="num">Decisões</th><th class="num">Aprovado sem mudança</th>${cabecalhos}`,
    linhas,
  );
}

const LEITURA_DO_PR_NAO_MEDIDA = "não medido";

function leituraDoArtefato(artefato: InteracaoDoAuditor["artefatos"][number]): string {
  if (artefato.lidosAteOFim === null) return LEITURA_DO_PR_NAO_MEDIDA;
  return taxaDaInteracao(artefato.taxaDeLeituraAteOFim, artefato.lidosAteOFim, artefato.abertos);
}

function artefatosAbertos({ artefatos }: InteracaoDoAuditor): string {
  const linhas = artefatos.map(
    (artefato) =>
      `<tr><td>${escapar(artefato.tipo)}</td><td class="num">${taxaDaInteracao(artefato.taxaDeAbertura, artefato.abertos, artefato.gerados)}</td><td class="num">${leituraDoArtefato(artefato)}</td></tr>`,
  );
  return blocoDaInteracao(
    "Artefatos abertos e lidos",
    "abertura: artefatos abertos sobre os gerados no período · leitura até o fim: lidos até o fim sobre os abertos",
    '<th>Artefato</th><th class="num">Abertura</th><th class="num">Leitura até o fim</th>',
    linhas,
  );
}

function telasVisitadas({ telas }: InteracaoDoAuditor): string {
  const linhas = telas.map(
    (tela) =>
      `<tr><td>${escapar(tela.pagina)}</td><td class="num">${qtd(tela.visitas)}</td><td class="num">${tela.cliquesPorVisita === null ? PERCENTUAL_SEM_DADOS : qtd(tela.cliquesPorVisita)}</td><td class="num">${taxaDaInteracao(tela.taxaDeRolagemAteOFim, tela.roladas, tela.visitas)}</td></tr>`,
  );
  return blocoDaInteracao(
    "Telas visitadas",
    "cliques por visita: cliques em botão, link, chip e aba sobre as visitas · rolagem até o fim: visitas roladas até o fim, ou em página que coube na janela, sobre as visitas · páginas globais só em todos os projetos",
    '<th>Tela</th><th class="num">Visitas</th><th class="num">Cliques por visita</th><th class="num">Rolagem até o fim</th>',
    linhas,
  );
}

function interacaoDoAuditor(interacao: InteracaoDoAuditor, e: EstadoDasMetricas): string {
  return `${descricaoDoRecorte(`${rotuloMes(e.de)} a ${rotuloMes(e.ate)} · só números, contados desde a entrega da medição`)}
  ${perguntasPorEtapa(interacao)}\n  ${decisoesPorGate(interacao)}\n  ${artefatosAbertos(interacao)}\n  ${telasVisitadas(interacao)}`;
}

function outrosIndicadores(meses: readonly MetricasMes[], e: EstadoDasMetricas): string {
  return `${descricaoDoRecorte(`${rotuloMes(e.foco)} · clique num indicador para vê-lo no gráfico por mês`)}
  ${cards(meses, e, OUTROS_INDICADORES, "kpis kpis-outros")}`;
}

/** O conteúdo de cada aba dos detalhes do mês, na ordem em que as abas aparecem. */
const ABAS_DOS_DETALHES: Record<
  AbaDosDetalhes,
  { rotulo: string; conteudo: (dados: DadosDasMetricas, e: EstadoDasMetricas) => string }
> = {
  etapa: { rotulo: "Por etapa", conteudo: (dados, e) => porEtapa(dados.meses, e) },
  persona: { rotulo: "Por persona", conteudo: (dados, e) => porPersona(dados.personas, e) },
  modelo: { rotulo: "Por modelo", conteudo: (dados, e) => porModelo(recorte(dados.meses, e.foco).atual) },
  demanda: { rotulo: "Por demanda", conteudo: (dados, e) => porDemanda(dados, e) },
  nivel: { rotulo: "Por nível", conteudo: (dados, e) => porNivel(recorte(dados.meses, e.foco).atual) },
  interacao: { rotulo: "Interação do Auditor", conteudo: (dados, e) => interacaoDoAuditor(dados.interacao, e) },
  outros: { rotulo: "Outros indicadores", conteudo: (dados, e) => outrosIndicadores(dados.meses, e) },
};

/** O botão "Ver os detalhes do mês" e, aberto, as abas com o conteúdo da escolhida. */
function detalhesDoMes(dados: DadosDasMetricas, e: EstadoDasMetricas): string {
  const botao = `<button type="button" class="btn alternar-detalhes" data-detalhes aria-expanded="${String(e.detalhes)}">${SETA_PARA_A_DIREITA}${e.detalhes ? "Esconder os detalhes" : "Ver os detalhes do mês"}</button>`;
  if (!e.detalhes) return `<section class="detalhes-do-mes" aria-label="Detalhes do mês">${botao}</section>`;
  const abas = (Object.keys(ABAS_DOS_DETALHES) as AbaDosDetalhes[])
    .map(
      (aba) =>
        `<button type="button" role="tab" id="aba-${aba}" aria-controls="painel-do-recorte" aria-selected="${String(aba === e.aba)}" data-aba="${aba}">${ABAS_DOS_DETALHES[aba].rotulo}</button>`,
    )
    .join("");
  return `<section class="detalhes-do-mes" aria-label="Detalhes do mês">${botao}
    <div class="abas" role="tablist" aria-label="Recorte">${abas}</div>
    <div class="painel-do-recorte" role="tabpanel" id="painel-do-recorte" aria-labelledby="aba-${e.aba}">${ABAS_DOS_DETALHES[e.aba].conteudo(dados, e)}</div></section>`;
}

/** A página `/metrics`: o título com os filtros, os quatro cards, o gráfico por mês e os detalhes atrás de um clique. */
export function paginaDeMetricas(dados: DadosDasMetricas, e: EstadoDasMetricas): string {
  const { meses } = dados;
  return `<header class="cabeca-das-metricas"><div class="titulo-das-metricas"><h1>Métricas</h1><span class="resumo">${resumo(e)}</span></div>
  ${filtros(dados, e)}</header>
  ${cards(meses, e, METRICAS_DO_TOPO, "kpis")}
  ${blocoDaEvolucao(meses, e)}
  ${detalhesDoMes(dados, e)}
  <div class="dica-do-grafico" data-dica hidden></div>`;
}

/** A frase do Início (F7 §4.4): o mês corrente de todos os projetos, com as contagens como nas Métricas e o link para elas. */
export function fraseDoMes(m: MetricasMes): string {
  const b = (v: number) => `<b>${qtd(v)}</b>`;
  const nome = extenso(m.mes);
  return `<p class="frase-mes">${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${m.mes.slice(0, 4)}, todos os projetos: <b>${m.total.textoDoCusto}</b> · <b>${compacto(m.total.tokens.total)}</b> tokens · demandas ${b(m.demandas.registradas)} registradas, ${b(m.demandas.concluidas)} concluídas · tickets ${b(m.tickets.criados)} criados, ${b(m.tickets.concluidos)} concluídos · PRs ${b(m.prs.abertos)} abertos, ${b(m.prs.mergeados)} mergeados <a href="/metrics">Métricas →</a></p>`;
}

/** Os 6 cards do Projeto (F7 §4.4): o mês corrente só do projeto. */
export function cardsDoMes(m: MetricasMes): string {
  const t = m.total.tokens;
  const alteracoes = alteracoesDoMes(m);
  const card = (rotulo: string, valor: string, sub: string) =>
    `<div class="kpi superficie"><span class="rotulo">${rotulo}</span><span class="kpi-valor">${valor}</span><span class="kpi-sub">${sub}</span></div>`;
  const par = (a: number, b: number) => `${qtd(a)} <small class="muted">/ ${qtd(b)}</small>`;
  return `<div class="kpis-mes">
    ${card(`Custo · ${extenso(m.mes)}`, m.total.textoDoCusto, plural(m.total.execucoes, "execução", "execuções"))}
    ${card("Tokens", compacto(t.total), `${compacto(t.entrada)} entrada · ${compacto(t.saida)} saída · ${compacto(t.cacheLeitura)} cache lido · ${compacto(t.cacheEscrita)} cache escrito`)}
    ${card("Demandas", par(m.demandas.registradas, m.demandas.concluidas), "registradas / concluídas")}
    ${card("Tickets", par(m.tickets.criados, m.tickets.concluidos), "criados / concluídos")}
    ${card("PRs", par(m.prs.abertos, m.prs.mergeados), "abertos / mergeados")}
    ${card("Alterações posteriores", par(alteracoes.alteradasPorHumanos, alteracoes.adicionadas), "linhas alteradas / adicionadas")}
  </div>`;
}
