/**
 * O painel da demanda selecionada na Mesa de Trabalho, ao lado do céu: em que pé ela está, o que deve fazer, de quem
 * depende, quem depende dela e a previsão. O que o céu já sabe sai na hora; a descrição e a previsão vêm da página da
 * demanda (`GET /api/demandas/:id`) e, enquanto ela não chega, o painel diz que está carregando. Toda demanda citada
 * é um link que abre a página dela em nova aba. Funções puras que devolvem HTML.
 */
import type { PaginaDaDemanda } from "../../../../system/api/contrato/demanda.ts";
import { markdown } from "../../../apresentacao/markdown.ts";
import { caminhoDaDemanda, escapar } from "../../../apresentacao/render.ts";
import { resumoDaDescricao } from "../../demandas/pagina-da-demanda.ts";
import { colunasDoPlaneta, type Constelacao, type PlanetaDaDemanda } from "../constelacao.ts";
import { diaEHora, distanciaAteOInstante } from "../previsao/quando.ts";
import { raioDoNivel } from "../sistema/sistema.ts";

/** A página da demanda que o painel espera: ainda carregando, lida, ou o erro que a leitura deu. */
export type LeituraDaDemanda =
  { situacao: "carregando" } | { situacao: "lida"; pagina: PaginaDaDemanda } | { erro: string };

const listaEmPortugues = new Intl.ListFormat("pt-BR", { type: "conjunction" });

const linkDaDemanda = (demanda: string, titulo: string): string =>
  `<a class="painel-demanda" href="${caminhoDaDemanda(demanda)}" target="_blank" rel="noopener" title="Abrir a demanda em nova aba"><b>${escapar(demanda)}</b><span>${escapar(titulo)}</span><i aria-hidden="true">↗</i></a>`;

const itemDaArvore = (profundidade: number, conteudo: string): string =>
  `<li style="--profundidade:${String(profundidade)}">${profundidade > 0 ? '<span class="painel-seta" aria-hidden="true">↳</span>' : ""}${conteudo}</li>`;

const secao = (titulo: string, corpo: string): string => `<section><h3>${titulo}</h3>${corpo}</section>`;

function iconeDoPlaneta({ nivel }: PlanetaDaDemanda): string {
  const raio = String(raioDoNivel(nivel) * 2);
  return `<svg viewBox="-24 -24 48 48" aria-hidden="true"><ellipse class="painel-icone-orbita" rx="22" ry="12"/><circle class="planeta-corpo" r="${raio}"/><circle class="planeta-sombra" r="${raio}"/></svg>`;
}

interface SituacaoDoPlaneta {
  pilula: string;
  frase: string;
}

/** As demandas que a bloqueiam e o que falta a elas, no singular ou no plural: "I-1 e I-2 forem concluídas". */
function esperaDasBloqueadoras({ bloqueios }: PlanetaDaDemanda): string {
  return `${listaEmPortugues.format(bloqueios)} ${bloqueios.length === 1 ? "for concluída" : "forem concluídas"}`;
}

/** Tudo o que vale para a demanda agora: bloqueada, esperando você, com agente; sem nada disso, parada na coluna. */
function situacoesDoPlaneta(planeta: PlanetaDaDemanda): SituacaoDoPlaneta[] {
  const colunas = colunasDoPlaneta(planeta);
  const situacoes: SituacaoDoPlaneta[] = [];
  if (planeta.bloqueios.length > 0) {
    const concluir = planeta.bloqueios.length === 1 ? "ser concluída" : "serem concluídas";
    situacoes.push({
      pilula: '<span class="pill pill-falha">Bloqueada</span>',
      frase: `Espera ${listaEmPortugues.format(planeta.bloqueios)} ${concluir}. Depois segue em ${colunas}.`,
    });
  }
  if (planeta.colunaQueAguardaVoce !== undefined) {
    situacoes.push({
      pilula: '<span class="pill pill-aguarda">Aguarda você</span>',
      frase: `Espera a sua decisão em ${planeta.colunaQueAguardaVoce}.`,
    });
  }
  if (planeta.etapasEmExecucao.length > 0) {
    situacoes.push({
      pilula: '<span class="pill pill-rodando">Agente trabalhando</span>',
      frase: `O agente trabalha em ${colunas}.`,
    });
  }
  if (situacoes.length > 0) return situacoes;
  return [
    { pilula: '<span class="pill">Sem agente</span>', frase: `Está em ${colunas}, sem agente trabalhando agora.` },
  ];
}

function progressoDosTickets({ luasExecutadas, luasPorFazer }: PlanetaDaDemanda): string {
  const total = luasExecutadas + luasPorFazer;
  if (total === 0) return "";
  const porcentagem = ((luasExecutadas / total) * 100).toFixed(0);
  const executados = luasExecutadas === 1 ? "executado" : "executados";
  return `<div class="painel-progresso" aria-hidden="true"><i style="width:${porcentagem}%"></i></div><div class="painel-numeros"><span>${String(luasExecutadas)} ${executados}</span><span>${String(luasPorFazer)} por fazer</span></div>`;
}

function oQueDeveFazer(leitura: LeituraDaDemanda): string {
  if ("erro" in leitura) return `<p class="muted">${escapar(leitura.erro)}</p>`;
  if (leitura.situacao === "carregando") return '<p class="muted">Carregando…</p>';
  return `<div class="md painel-descricao">${markdown(resumoDaDescricao(leitura.pagina.demanda.descricao))}</div>`;
}

type PlanetasDoCeu = ReadonlyMap<string, PlanetaDaDemanda>;

const tituloNoCeu = (planetas: PlanetasDoCeu, demanda: string): string => planetas.get(demanda)?.titulo ?? "";

/** Os planetas em volta dos quais este gira, do livre da ponta até o que ele orbita. */
function cadeiaDeOrbitas(planeta: PlanetaDaDemanda, planetas: PlanetasDoCeu): PlanetaDaDemanda[] {
  const mestre = planeta.orbita === undefined ? undefined : planetas.get(planeta.orbita);
  return mestre ? [...cadeiaDeOrbitas(mestre, planetas), mestre] : [];
}

/** De quem a demanda depende: a cadeia de órbitas até ela e, fora da cadeia, as outras que também a bloqueiam. */
function dependeDe(planeta: PlanetaDaDemanda, planetas: PlanetasDoCeu): string {
  if (planeta.bloqueios.length === 0) return "";
  const cadeia = cadeiaDeOrbitas(planeta, planetas);
  const daCadeia = cadeia.map((mestre, profundidade) =>
    itemDaArvore(profundidade, linkDaDemanda(mestre.demanda, mestre.titulo)),
  );
  const estaDemanda =
    cadeia.length > 0
      ? [itemDaArvore(cadeia.length, `<span class="painel-esta">${escapar(planeta.demanda)} (esta)</span>`)]
      : [];
  const foraDaCadeia = planeta.bloqueios
    .filter((bloqueio) => bloqueio !== planeta.orbita)
    .map((bloqueio) => itemDaArvore(0, linkDaDemanda(bloqueio, tituloNoCeu(planetas, bloqueio))));
  return secao(
    "Depende de",
    `<ol class="painel-cadeia">${[...daCadeia, ...estaDemanda, ...foraDaCadeia].join("")}</ol>`,
  );
}

/** Quem a demanda bloqueia, com quem estes bloqueiam embaixo; a dependência circular não é seguida de novo. */
function arvoreDeDependentes(
  demanda: string,
  planetas: PlanetasDoCeu,
  jaNaArvore: ReadonlySet<string>,
  profundidade: number,
): string {
  return [...planetas.values()]
    .filter((dependente) => dependente.bloqueios.includes(demanda) && !jaNaArvore.has(dependente.demanda))
    .map(
      (dependente) =>
        itemDaArvore(profundidade, linkDaDemanda(dependente.demanda, dependente.titulo)) +
        arvoreDeDependentes(
          dependente.demanda,
          planetas,
          new Set([...jaNaArvore, dependente.demanda]),
          profundidade + 1,
        ),
    )
    .join("");
}

function dependemDela(planeta: PlanetaDaDemanda, planetas: PlanetasDoCeu): string {
  const arvore = arvoreDeDependentes(planeta.demanda, planetas, new Set([planeta.demanda]), 0);
  return arvore === "" ? "" : secao("Dependem dela", `<ol class="painel-cadeia">${arvore}</ol>`);
}

const linhaDoTempo = (termo: string, valor: string, detalhe: string): string =>
  `<dt>${termo}</dt><dd>${escapar(valor)}<small>${escapar(detalhe)}</small></dd>`;

type InicioDaExecucao = PaginaDaDemanda["execucoes"][number]["inicio"];

/** O início da execução mais antiga da demanda; sem execução, não há. Os instantes ISO se comparam como texto. */
const inicioDaPrimeiraExecucao = (pagina: PaginaDaDemanda): InicioDaExecucao | undefined =>
  pagina.execucoes.reduce<InicioDaExecucao | undefined>(
    (maisAntigo, { inicio }) => (maisAntigo === undefined || inicio < maisAntigo ? inicio : maisAntigo),
    undefined,
  );

/** Quando a demanda começou: o início da primeira execução dela; a bloqueada sem execução começa quando for liberada. */
function comecoDaDemanda(planeta: PlanetaDaDemanda, pagina: PaginaDaDemanda, agora: number): string {
  const primeiroInicio = inicioDaPrimeiraExecucao(pagina);
  if (primeiroInicio !== undefined) {
    return linhaDoTempo("Começou", diaEHora(primeiroInicio), distanciaAteOInstante(primeiroInicio, agora));
  }
  if (planeta.bloqueios.length === 0) return "";
  return linhaDoTempo("Começa", "Depois da liberação", `quando ${esperaDasBloqueadoras(planeta)}`);
}

/** Quando a demanda chega a um gate do Auditor: já chegou, não tem data enquanto bloqueada, ou o horário previsto. */
function chegadaAoGate(planeta: PlanetaDaDemanda, pagina: PaginaDaDemanda, agora: number): string {
  const termo = "Chega ao seu gate";
  if (planeta.colunaQueAguardaVoce !== undefined) return linhaDoTempo(termo, "Já chegou", "aguardando você");
  if (planeta.bloqueios.length > 0) return linhaDoTempo(termo, "Sem data", "só depois de liberada");
  const { previsao } = pagina;
  if (previsao === undefined) return linhaDoTempo(termo, "Sem previsão", "");
  if ("sem_previsao" in previsao) return linhaDoTempo(termo, "Sem previsão", previsao.sem_previsao);
  return linhaDoTempo(
    termo,
    diaEHora(previsao.chega_em),
    `${distanciaAteOInstante(previsao.chega_em, agora)} · ${previsao.gate}`,
  );
}

/** Quanto do caminho entre o começo e a chegada prevista ao gate já passou; sem os dois horários, não há o que medir. */
function caminhoPercorridoAteOGate(pagina: PaginaDaDemanda, agora: number): string {
  const primeiroInicio = inicioDaPrimeiraExecucao(pagina);
  const { previsao } = pagina;
  if (primeiroInicio === undefined || previsao === undefined || "sem_previsao" in previsao) return "";
  const comeco = Date.parse(primeiroInicio);
  const percorrido = Math.min(1, Math.max(0, (agora - comeco) / (Date.parse(previsao.chega_em) - comeco)));
  return `<div class="painel-caminho" aria-hidden="true"><i style="width:${(percorrido * 100).toFixed(1)}%"></i></div>`;
}

function previsaoDaDemanda(planeta: PlanetaDaDemanda, leitura: LeituraDaDemanda, agora: number): string {
  if ("erro" in leitura) return "";
  if (leitura.situacao === "carregando") return secao("Previsão", '<p class="muted">Carregando…</p>');
  const { pagina } = leitura;
  const parada = planeta.colunaQueAguardaVoce !== undefined || planeta.bloqueios.length > 0;
  return secao(
    "Previsão",
    `<dl class="painel-tempo">${comecoDaDemanda(planeta, pagina, agora)}${chegadaAoGate(planeta, pagina, agora)}</dl>${parada ? "" : caminhoPercorridoAteOGate(pagina, agora)}`,
  );
}

/** O painel inteiro da demanda do planeta, com o que a leitura da página dela já trouxe. */
export function painelDaDemanda(
  planeta: PlanetaDaDemanda,
  constelacao: Constelacao,
  leitura: LeituraDaDemanda,
  agora: number,
): string {
  const planetas = new Map(constelacao.planetas.map((doCeu) => [doCeu.demanda, doCeu]));
  const situacoes = situacoesDoPlaneta(planeta);
  const tipo = planeta.nivel === 0 ? "Demanda" : `Demanda dependente · nível ${String(planeta.nivel)}`;
  return `<button type="button" class="btn btn-icone btn-fantasma painel-fechar" data-fechar-painel aria-label="Fechar">×</button>
  <a class="painel-topo" href="${caminhoDaDemanda(planeta.demanda)}" target="_blank" rel="noopener" title="Abrir a demanda em nova aba">${iconeDoPlaneta(planeta)}<span><span class="painel-tipo">${tipo}</span><span class="painel-id">${escapar(planeta.demanda)} <span class="painel-abre-aba" aria-hidden="true">↗</span></span><span class="painel-titulo">${escapar(planeta.titulo)}</span></span></a>
  <div class="painel-estado">${situacoes.map(({ pilula }) => pilula).join("")}<span class="painel-fase">${escapar(colunasDoPlaneta(planeta))}</span></div>
  ${secao(planeta.nivel === 0 ? "O que está acontecendo" : "Situação", `<p>${escapar(situacoes.map(({ frase }) => frase).join(" "))}</p>${progressoDosTickets(planeta)}`)}
  ${secao("O que deve fazer", oQueDeveFazer(leitura))}
  ${dependeDe(planeta, planetas)}
  ${dependemDela(planeta, planetas)}
  ${previsaoDaDemanda(planeta, leitura, agora)}`;
}
