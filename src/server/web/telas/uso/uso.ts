/**
 * A página Uso da Fabriquinha: o que o Auditor abriu, leu, visitou e decidiu, posto ao lado do que cada Etapa do fluxo
 * custou, para ele achar o que a fábrica gera e ele não usa. Funções puras que devolvem HTML; o texto que vem do servidor
 * passa por `escapar`.
 */
import type { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { InteracaoDoAuditor } from "../../../system/api/contrato/metricas.ts";
import { etapaDoSdlc, etapasNaOrdemDoFluxo, rotuloDoGate } from "../../apresentacao/etapas.ts";
import { compacto, custo, escapar, plural, TITULOS } from "../../apresentacao/render.ts";
import { tipoDaEvidencia } from "../demandas/artefatos-da-demanda.ts";
import { filtrosDoPeriodo, rotuloMes } from "../metricas/metricas.ts";

type EtapaDoFluxo = InteracaoDoAuditor["fluxo"][number];
type ArtefatoDaEtapa = EtapaDoFluxo["artefatos"][number];
type TelaVisitada = InteracaoDoAuditor["telas"][number];
type DecisoesDoGate = InteracaoDoAuditor["gates"][number];
type PerguntasDaEtapa = InteracaoDoAuditor["etapas"][number];

/** A ordem das Etapas na lista: a do fluxo da demanda ou a do custo, da mais cara para a mais barata. */
export type OrdemDoFluxo = "fluxo" | "custo";

/** As abas de "tudo o que foi medido": o que o fluxo por Etapa não mostra. */
export type AbaDoQueFoiMedido = "telas" | "decisoes" | "perguntas";

/** O que o Auditor escolheu na página. `projeto` vazio é "todos". */
export interface EstadoDoUso {
  projeto: string;
  de: string;
  ate: string;
  ordem: OrdemDoFluxo;
  /** As Etapas com os artefatos à mostra. */
  etapasAbertas: ReadonlySet<string>;
  /** "Tudo o que foi medido" aberto, e a aba escolhida nele. */
  detalhes: boolean;
  aba: AbaDoQueFoiMedido;
}

export interface DadosDoUso {
  projetos: readonly string[];
  interacao: InteracaoDoAuditor;
  /** O mês corrente, no fuso do navegador. */
  atual: string;
}

const SETA_PARA_A_DIREITA =
  '<svg class="seta" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

const numeroInteiro = (valor: number): string => valor.toLocaleString("pt-BR", { maximumFractionDigits: 0 });

const numeroComAteUmaCasa = (valor: number): string => valor.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** `38%`; sem total a comparar, um travessão. */
const percentualDaParte = (parte: number, total: number): string =>
  total === 0 ? "—" : `${numeroInteiro((100 * parte) / total)}%`;

const somar = (valores: readonly number[]): number => valores.reduce((soma, valor) => soma + valor, 0);

const FORMATO_DO_DIA = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

/** A barra com o rótulo ao lado: `parte` de `total`, com o rótulo em destaque quando a parte é zero. */
function medidorDeUso({ parte, total, rotulo }: { parte: number; total: number; rotulo?: string }): string {
  const texto = rotulo ?? `${numeroInteiro(parte)} de ${numeroInteiro(total)}`;
  const preenchimento =
    parte === 0
      ? ""
      : `<span class="medidor-preenchimento" style="width:${((100 * parte) / total).toFixed(1)}%"></span>`;
  return `<span class="medidor"><span class="medidor-trilho">${preenchimento}</span><span class="medidor-rotulo${parte === 0 ? " zerado" : ""}">${texto}</span></span>`;
}

/** O lugar do medidor quando não há o que medir, com o motivo no rótulo. */
const medidorSemMedida = (motivo: string): string =>
  `<span class="medidor"><span class="medidor-trilho"></span><span class="medidor-rotulo sem-medida">${motivo}</span></span>`;

const TIPO_DO_ARTEFATO_PR = "pr";

const nomeDoArtefato = (tipo: ArtefatoDaEtapa["tipo"]): string =>
  tipo === TIPO_DO_ARTEFATO_PR ? "PR na hospedagem" : tipoDaEvidencia(tipo);

const QUEM_PRODUZ_O_ARTEFATO: Record<ArtefatoDaEtapa["produtor"], string> = {
  agente: "escrito pelo agente",
  fabriquinha: "gerado pela Fabriquinha",
  externo: "escrito na sua sessão",
};

function medidorDeAberturaDoArtefato(artefato: ArtefatoDaEtapa): string {
  if (artefato.gerados === 0) return medidorSemMedida("não gerado");
  return medidorDeUso({ parte: artefato.abertos, total: artefato.gerados });
}

function medidorDeLeituraDoArtefato(artefato: ArtefatoDaEtapa): string {
  if (artefato.lidosAteOFim === null) return medidorSemMedida("não medido");
  if (artefato.abertos === 0) return medidorSemMedida("nada aberto");
  return medidorDeUso({ parte: artefato.lidosAteOFim, total: artefato.abertos });
}

/** `≈ US$ 1,98`; o custo que não chega a um centavo sai como `< US$ 0,01`, e não como zero. */
const custoEstimado = (valor: number): string => (valor > 0 && valor < 0.01 ? "&lt; US$ 0,01" : `≈ ${custo(valor)}`);

/**
 * Quanto custou escrever os artefatos: os tokens do texto pelo preço do modelo, só no que o agente escreve. O que a
 * Fabriquinha gera não gasta tokens, e o que vem da sessão do Auditor não é medido aqui. Quando nenhum dos escritos
 * tem preço no catálogo, a célula diz isso em vez de mostrar custo zero.
 */
function custoDeEscritaDoArtefato(artefato: ArtefatoDaEtapa): string {
  if (artefato.produtor === "fabriquinha") return '<span class="sem-medida">sem tokens</span>';
  if (artefato.produtor === "externo") return '<span class="sem-medida">não medido</span>';
  if (artefato.gerados === 0) return '<span class="sem-medida">—</span>';
  const tokensEscritos = `${compacto(artefato.tokensEscritos)} tokens`;
  if (artefato.escritosSemPreco === artefato.gerados)
    return `<span class="sem-medida">sem preço</span><small>${tokensEscritos}</small>`;
  const semPreco = artefato.escritosSemPreco === 0 ? "" : ` · ${numeroInteiro(artefato.escritosSemPreco)} sem preço`;
  return `${custoEstimado(artefato.custoDeEscrita)}<small>${tokensEscritos}${semPreco}</small>`;
}

function tabelaDosArtefatosDaEtapa(artefatos: readonly ArtefatoDaEtapa[]): string {
  if (artefatos.length === 0) return '<p class="sem-artefatos">Esta etapa não entrega artefato para você abrir.</p>';
  const linhas = artefatos
    .toSorted((a, b) => b.custoDeEscrita - a.custoDeEscrita || b.gerados - a.gerados)
    .map(
      (artefato) => `<tr data-artefato="${artefato.tipo}">
        <td><span class="nome-do-artefato"><strong>${escapar(nomeDoArtefato(artefato.tipo))}</strong><span>${QUEM_PRODUZ_O_ARTEFATO[artefato.produtor]}</span></span></td>
        <td class="coluna-do-medidor" data-rotulo="Você abriu">${medidorDeAberturaDoArtefato(artefato)}</td>
        <td class="coluna-do-medidor" data-rotulo="Leu até o fim">${medidorDeLeituraDoArtefato(artefato)}</td>
        <td class="num custo-de-escrita">${custoDeEscritaDoArtefato(artefato)}</td>
      </tr>`,
    );
  return `<table class="tabela tabela-empilhavel"><thead><tr><th>Artefato</th><th class="coluna-do-medidor">Você abriu</th><th class="coluna-do-medidor">Leu até o fim</th><th class="num custo-de-escrita">Custo de escrita</th></tr></thead><tbody>${linhas.join("")}</tbody></table>`;
}

const artefatosEntregues = (etapa: EtapaDoFluxo): ArtefatoDaEtapa[] =>
  etapa.artefatos.filter((artefato) => artefato.gerados > 0);

const totalDeArtefatosGerados = (etapas: readonly EtapaDoFluxo[]): number =>
  somar(etapas.flatMap((etapa) => etapa.artefatos.map((artefato) => artefato.gerados)));

const totalDeArtefatosAbertos = (etapas: readonly EtapaDoFluxo[]): number =>
  somar(etapas.flatMap((etapa) => etapa.artefatos.map((artefato) => artefato.abertos)));

/** A Etapa entregou artefatos e o Auditor não abriu nenhum. */
const etapaSemNadaAberto = (etapa: EtapaDoFluxo): boolean =>
  totalDeArtefatosGerados([etapa]) > 0 && totalDeArtefatosAbertos([etapa]) === 0;

/** Quem trabalhou na Etapa no período: as execuções dos agentes e as sessões externas que declararam o uso. */
function trabalhoDaEtapa({ execucoes, sessoesExternas }: EtapaDoFluxo): string {
  const partes = [
    ...(execucoes > 0 ? [plural(execucoes, "execução", "execuções", numeroInteiro)] : []),
    ...(sessoesExternas > 0 ? [plural(sessoesExternas, "sessão sua", "sessões suas", numeroInteiro)] : []),
  ];
  return partes.length > 0 ? partes.join(" · ") : "sem execução no período";
}

function entregasDaEtapa(etapa: EtapaDoFluxo): string {
  const entregues = artefatosEntregues(etapa).length;
  return entregues === 0 ? "não entregou artefato" : `entregou ${plural(entregues, "artefato", "artefatos")}`;
}

const barraDeCustoSemValor = (motivo: string): string =>
  `<span class="barra-de-custo"><span class="medidor-trilho"></span><span class="medidor-rotulo sem-medida">${motivo}</span></span>`;

/**
 * A barra do custo da Etapa, relativa ao da Etapa mais cara. O custo que soma só parte das sessões leva `≥`; quando
 * nenhuma sessão da Etapa declarou o custo, ele não foi medido.
 */
function barraDeCustoDaEtapa(etapa: EtapaDoFluxo, maiorCustoDeEtapa: number): string {
  if (etapa.execucoes === 0 && etapa.sessoesExternas === 0) return barraDeCustoSemValor("sem custo");
  if (etapa.custo.conhecido === 0 && etapa.custo.trabalhosSemCusto > 0) return barraDeCustoSemValor("não medido");
  const preenchimento =
    etapa.custo.conhecido === 0
      ? ""
      : `<span class="medidor-preenchimento" style="width:${((100 * etapa.custo.conhecido) / maiorCustoDeEtapa).toFixed(1)}%"></span>`;
  const rotulo = `${etapa.custo.trabalhosSemCusto > 0 ? "≥ " : ""}${custo(etapa.custo.conhecido)}`;
  return `<span class="barra-de-custo"><span class="medidor-trilho">${preenchimento}</span><span class="medidor-rotulo">${rotulo}</span></span>`;
}

function aberturaDaEtapa(etapa: EtapaDoFluxo): string {
  const gerados = totalDeArtefatosGerados([etapa]);
  if (gerados === 0) return medidorSemMedida("nada a abrir");
  return medidorDeUso({ parte: totalDeArtefatosAbertos([etapa]), total: gerados });
}

/** O Gate da Etapa, quando é um dos que o Auditor decide e a página mede. */
function gateQueOAuditorDecide(etapa: EtapaTicket, gatesMedidos: readonly DecisoesDoGate[]): string {
  const gate = etapaDoSdlc(etapa).gate;
  if (gate === undefined || !gatesMedidos.some((medido) => medido.gate === gate.nome)) return "";
  return `<span class="tag gate-da-etapa">${escapar(gate.rotulo)}</span>`;
}

const tituloDaEtapa = (etapa: EtapaTicket): string => etapaDoSdlc(etapa).exibicao.nasMetricas.titulo;

function etapaDoFluxo(
  etapa: EtapaDoFluxo,
  maiorCustoDeEtapa: number,
  { interacao }: DadosDoUso,
  { etapasAbertas }: EstadoDoUso,
): string {
  return `<details class="etapa-do-fluxo" data-etapa="${etapa.etapa}"${etapasAbertas.has(etapa.etapa) ? " open" : ""}>
    <summary><svg class="seta-da-etapa" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
      <span class="identidade-da-etapa"><span class="nome-da-etapa">${escapar(tituloDaEtapa(etapa.etapa))}${gateQueOAuditorDecide(etapa.etapa, interacao.gates)}</span><span class="trabalho-da-etapa">${trabalhoDaEtapa(etapa)} · ${entregasDaEtapa(etapa)}</span></span>
      ${barraDeCustoDaEtapa(etapa, maiorCustoDeEtapa)}
      ${aberturaDaEtapa(etapa)}
    </summary>
    <div class="artefatos-da-etapa">${tabelaDosArtefatosDaEtapa(etapa.artefatos)}</div>
  </details>`;
}

/** As Etapas na ordem escolhida: a do fluxo da demanda ou da mais cara para a mais barata. */
function etapasNaOrdemEscolhida(fluxo: readonly EtapaDoFluxo[], ordem: OrdemDoFluxo): EtapaDoFluxo[] {
  const ordemDoFluxo = etapasNaOrdemDoFluxo();
  const naOrdemDoFluxo = fluxo.toSorted((a, b) => ordemDoFluxo.indexOf(a.etapa) - ordemDoFluxo.indexOf(b.etapa));
  return ordem === "fluxo" ? naOrdemDoFluxo : naOrdemDoFluxo.toSorted((a, b) => b.custo.conhecido - a.custo.conhecido);
}

const ORDENS_DO_FLUXO: readonly (readonly [OrdemDoFluxo, string])[] = [
  ["fluxo", "Na ordem do fluxo"],
  ["custo", "Maior custo primeiro"],
];

function fluxoPorEtapa(dadosDoUso: DadosDoUso, estadoDoUso: EstadoDoUso): string {
  const { fluxo } = dadosDoUso.interacao;
  const maiorCustoDeEtapa = Math.max(0, ...fluxo.map((etapa) => etapa.custo.conhecido));
  const botoesDeOrdem = ORDENS_DO_FLUXO.map(
    ([ordem, rotulo]) =>
      `<button type="button" aria-pressed="${String(estadoDoUso.ordem === ordem)}" data-ordem-do-fluxo="${ordem}">${rotulo}</button>`,
  ).join("");
  const etapas = etapasNaOrdemEscolhida(fluxo, estadoDoUso.ordem)
    .map((etapa) => etapaDoFluxo(etapa, maiorCustoDeEtapa, dadosDoUso, estadoDoUso))
    .join("");
  return `<section class="fluxo-do-uso" aria-label="Fluxo por etapa">
    <div class="barra-do-fluxo"><span class="explicacao">Cada etapa mostra quanto custou e quanto do que ela entregou você abriu. Clique na etapa para ver os artefatos.</span>
      <span class="segmentado" role="group" aria-label="Ordem das etapas">${botoesDeOrdem}</span></div>
    <div class="superficie">
      <div class="cabecalho-do-fluxo" aria-hidden="true"><span></span><span>Etapa</span><span>Custo no período</span><span>Você abriu</span></div>
      ${etapas}
    </div>
  </section>`;
}

const QUANTAS_ETAPAS_MAIS_CARAS = 3;

function indicadoresDoPeriodo({ fluxo }: InteracaoDoAuditor): string {
  const custoDoPeriodo = somar(fluxo.map((etapa) => etapa.custo.conhecido));
  const execucoesDoPeriodo = somar(fluxo.map((etapa) => etapa.execucoes));
  const etapasMaisCaras = fluxo
    .filter((etapa) => etapa.custo.conhecido > 0)
    .toSorted((a, b) => b.custo.conhecido - a.custo.conhecido)
    .slice(0, QUANTAS_ETAPAS_MAIS_CARAS);
  const custoDasMaisCaras = somar(etapasMaisCaras.map((etapa) => etapa.custo.conhecido));
  const nomesDasMaisCaras = etapasMaisCaras.map((etapa) => escapar(tituloDaEtapa(etapa.etapa))).join(", ");
  const geradosDasMaisCaras = totalDeArtefatosGerados(etapasMaisCaras);
  const abertosDasMaisCaras = totalDeArtefatosAbertos(etapasMaisCaras);
  const etapasQueEntregaram = fluxo.filter((etapa) => totalDeArtefatosGerados([etapa]) > 0);
  const indicador = (rotulo: string, valor: string, apoio: string, classe = "") =>
    `<div class="indicador-do-uso${classe}"><span class="indicador-rotulo">${rotulo}</span><span class="indicador-valor">${valor}</span><span class="indicador-apoio">${apoio}</span></div>`;
  return `<section class="indicadores-do-uso" aria-label="Resumo do período">
    ${indicador("Custo do período", custo(custoDoPeriodo), plural(execucoesDoPeriodo, "execução", "execuções", numeroInteiro))}
    ${indicador(
      "As três etapas mais caras",
      `${percentualDaParte(custoDasMaisCaras, custoDoPeriodo)} <small>do custo</small>`,
      nomesDasMaisCaras || "nenhuma etapa com custo",
    )}
    ${indicador(
      "O que você abriu delas",
      `${numeroInteiro(abertosDasMaisCaras)} <small>de ${numeroInteiro(geradosDasMaisCaras)}</small>`,
      geradosDasMaisCaras === 0
        ? "nenhum artefato entregue"
        : `${percentualDaParte(abertosDasMaisCaras, geradosDasMaisCaras)} dos artefatos que entregaram`,
      " indicador-em-destaque",
    )}
    ${indicador(
      "Etapas sem nada aberto",
      `${numeroInteiro(etapasQueEntregaram.filter(etapaSemNadaAberto).length)} <small>de ${numeroInteiro(etapasQueEntregaram.length)}</small>`,
      "das etapas que entregaram artefato",
    )}
  </section>`;
}

const nomeDaTela = (pagina: TelaVisitada["pagina"]): string =>
  pagina === "visualizador" ? "Visualizador de artefatos" : TITULOS[pagina];

function telasVisitadas(telas: readonly TelaVisitada[]): string {
  const maiorNumeroDeVisitas = Math.max(0, ...telas.map((tela) => tela.visitas));
  const linhas = telas
    .toSorted((a, b) => b.visitas - a.visitas)
    .map((tela) => {
      const semVisita = tela.visitas === 0;
      return `<tr data-tela="${tela.pagina}">
        <td><span class="nome-do-artefato"><strong>${nomeDaTela(tela.pagina)}</strong></span></td>
        <td class="coluna-do-medidor" data-rotulo="Visitas">${medidorDeUso({ parte: tela.visitas, total: maiorNumeroDeVisitas, rotulo: numeroInteiro(tela.visitas) })}</td>
        <td class="num" data-rotulo="Cliques por visita">${tela.cliquesPorVisita === null ? "—" : numeroComAteUmaCasa(tela.cliquesPorVisita)}</td>
        <td class="coluna-do-medidor" data-rotulo="Rolou até o fim">${semVisita ? medidorSemMedida("sem visita") : medidorDeUso({ parte: tela.roladas, total: tela.visitas, rotulo: percentualDaParte(tela.roladas, tela.visitas) })}</td>
      </tr>`;
    });
  return `<table class="tabela tabela-empilhavel"><thead><tr><th>Tela</th><th>Visitas</th><th class="num">Cliques por visita</th><th>Rolou até o fim</th></tr></thead><tbody>${linhas.join("")}</tbody></table>`;
}

const MUDANCAS_NA_DECISAO: readonly (readonly [chave: keyof DecisoesDoGate["mudancas"], rotulo: string])[] = [
  ["reprovacao", "Reprovação"],
  ["ajuste_na_conversa", "Ajuste na conversa"],
  ["resposta_fora_da_recomendada", "Resposta fora da recomendada"],
  ["nota_abaixo_de_5", "Nota abaixo de 5"],
];

const comInicialMaiuscula = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1);

function decisoesDoGate(gate: DecisoesDoGate): string {
  const fato = (rotulo: string, valor: number) => `<dt>${rotulo}</dt><dd>${numeroInteiro(valor)}</dd>`;
  const aprovadasSemMudanca =
    gate.total === 0
      ? `<p class="numero-do-gate sem-medida">sem decisões</p>${medidorSemMedida("sem dados")}`
      : `<p class="numero-do-gate">${percentualDaParte(gate.semMudanca, gate.total)} <small>aprovadas sem mudança</small></p>${medidorDeUso({ parte: gate.semMudanca, total: gate.total })}`;
  return `<article class="superficie cartao-do-gate" data-gate="${gate.gate}">
    <h3>${escapar(comInicialMaiuscula(rotuloDoGate(gate.gate)))}</h3>
    ${aprovadasSemMudanca}
    <dl class="lista-de-fatos">${fato("Decisões suas", gate.total)}${MUDANCAS_NA_DECISAO.map(([chave, rotulo]) => fato(rotulo, gate.mudancas[chave])).join("")}</dl>
  </article>`;
}

function perguntasPorEtapa(perguntas: readonly PerguntasDaEtapa[]): string {
  const ordemDoFluxo = etapasNaOrdemDoFluxo();
  const linhas = perguntas
    .toSorted((a, b) => ordemDoFluxo.indexOf(a.etapa) - ordemDoFluxo.indexOf(b.etapa))
    .map(
      (daEtapa) => `<tr data-perguntas-da-etapa="${daEtapa.etapa}">
        <td><span class="nome-do-artefato"><strong>${escapar(tituloDaEtapa(daEtapa.etapa))}</strong></span></td>
        <td class="num" data-rotulo="Perguntas com recomendação">${numeroInteiro(daEtapa.total)}</td>
        <td class="coluna-do-medidor" data-rotulo="Recomendada aceita">${daEtapa.total === 0 ? medidorSemMedida("sem dados") : medidorDeUso({ parte: daEtapa.recomendadas, total: daEtapa.total })}</td>
      </tr>`,
    );
  return `<table class="tabela tabela-empilhavel"><thead><tr><th>Etapa</th><th class="num">Perguntas com recomendação</th><th>Recomendada aceita</th></tr></thead><tbody>${linhas.join("")}</tbody></table>`;
}

/** O conteúdo de cada aba de "tudo o que foi medido", na ordem em que as abas aparecem. */
const ABAS_DO_QUE_FOI_MEDIDO: Record<
  AbaDoQueFoiMedido,
  { rotulo: string; explicacao: string; conteudo: (interacao: InteracaoDoAuditor) => string }
> = {
  telas: {
    rotulo: "Telas",
    explicacao:
      "Cliques por visita: cliques em botão, link, chip e aba sobre as visitas. Rolou até o fim: visitas roladas até o fim, ou em página que coube na janela. As páginas globais só aparecem em todos os projetos.",
    conteudo: ({ telas }) => telasVisitadas(telas),
  },
  decisoes: {
    rotulo: "Decisões",
    explicacao:
      "Aprovada sem mudança: aprovação sem reprovação, ajuste na conversa, resposta fora da recomendada nem nota abaixo de 5. As aprovações automáticas da Fabriquinha ficam de fora.",
    conteudo: ({ gates }) => `<div class="cartoes-dos-gates">${gates.map(decisoesDoGate).join("")}</div>`,
  },
  perguntas: {
    rotulo: "Perguntas",
    explicacao:
      "Recomendada aceita: respostas na opção recomendada sobre as respostas a perguntas que vieram com recomendação.",
    conteudo: ({ etapas }) => perguntasPorEtapa(etapas),
  },
};

/** O botão "Ver tudo o que foi medido" e, aberto, as abas com o conteúdo da escolhida. */
function tudoOQueFoiMedido({ interacao }: DadosDoUso, { detalhes, aba }: EstadoDoUso): string {
  const botao = `<button type="button" class="btn alternar-detalhes" data-detalhes aria-expanded="${String(detalhes)}">${SETA_PARA_A_DIREITA}${detalhes ? "Esconder os detalhes" : "Ver tudo o que foi medido"}</button>`;
  if (!detalhes) return `<section class="detalhes-do-uso" aria-label="Tudo o que foi medido">${botao}</section>`;
  const abas = (Object.keys(ABAS_DO_QUE_FOI_MEDIDO) as AbaDoQueFoiMedido[])
    .map(
      (daLista) =>
        `<button type="button" role="tab" id="aba-${daLista}" aria-controls="painel-do-que-foi-medido" aria-selected="${String(daLista === aba)}" data-aba="${daLista}">${ABAS_DO_QUE_FOI_MEDIDO[daLista].rotulo}</button>`,
    )
    .join("");
  return `<section class="detalhes-do-uso" aria-label="Tudo o que foi medido">${botao}
    <div class="abas" role="tablist" aria-label="O que foi medido">${abas}</div>
    <div class="painel-do-que-foi-medido" role="tabpanel" id="painel-do-que-foi-medido" aria-labelledby="aba-${aba}">
      <p class="explicacao">${ABAS_DO_QUE_FOI_MEDIDO[aba].explicacao}</p>
      ${ABAS_DO_QUE_FOI_MEDIDO[aba].conteudo(interacao)}
    </div></section>`;
}

/** O período pedido e desde quando os números contam: o começo dele ou, se veio depois, o da medição. */
function resumoDoPeriodo({ de, ate }: EstadoDoUso, { periodoMedido }: InteracaoDoAuditor): string {
  const meses = de === ate ? rotuloMes(de) : `${rotuloMes(de)} a ${rotuloMes(ate)}`;
  return `O que você abriu, leu e decidiu · ${meses} · contado desde ${FORMATO_DO_DIA.format(Date.parse(periodoMedido.inicio))}`;
}

/** A página `/uso`: o título com os filtros, os indicadores, o fluxo por Etapa e o resto atrás de um clique. */
export function paginaDoUso(dadosDoUso: DadosDoUso, estadoDoUso: EstadoDoUso): string {
  return `<header class="cabeca-das-metricas"><div class="titulo-das-metricas"><h1>Uso da Fabriquinha</h1><span class="resumo">${resumoDoPeriodo(estadoDoUso, dadosDoUso.interacao)}</span></div>
  ${filtrosDoPeriodo(dadosDoUso, estadoDoUso)}</header>
  ${indicadoresDoPeriodo(dadosDoUso.interacao)}
  ${fluxoPorEtapa(dadosDoUso, estadoDoUso)}
  <p class="nota-do-uso">O custo da etapa é o medido nas execuções dela. O custo de escrita (≈) é estimativa: os tokens do texto que o agente escreveu no artefato, contados pelo tamanho dele, pelo preço de saída do modelo que o escreveu. Conta só a escrita, não o trabalho para chegar nele: é um piso.</p>
  ${tudoOQueFoiMedido(dadosDoUso, estadoDoUso)}`;
}
