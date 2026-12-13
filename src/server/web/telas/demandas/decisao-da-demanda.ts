/**
 * Os painéis de decisão da página da demanda: o gate do estado (aprovação da demanda ou do planejamento) e o PR de cada
 * rodada que espera o Auditor. Cada painel diz de onde vem a decisão, mostra os indicadores que abrem os artefatos na
 * janela e traz as ações que a decisão já tinha. Funções puras que devolvem HTML.
 */
import type { EstadoDemanda } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { etapaDoPapel } from "../../apresentacao/etapas.ts";
import { markdown, markdownEmLinha } from "../../apresentacao/markdown.ts";
import { escapar } from "../../apresentacao/render.ts";
import type { ArtefatoMedido } from "../visualizador/visualizador.ts";
import {
  abridorDaEvidencia,
  atributoDoArtefato,
  type ContextoDasEvidencias,
  contextoDasEvidencias,
  type Evidencia,
  evidenciaDaDemanda,
  leituraDaEvidencia,
  type Pagina,
  ultimaDeCadaTipo,
} from "./artefatos-da-demanda.ts";

/** O campo com rótulo, o erro que o montar preenche logo depois dele e o id que o botão aponta. */
const campoDeTexto = (id: string, rotulo: string): string =>
  `<label class="dm-campo" for="${id}"><span>${rotulo}</span><textarea id="${id}" rows="2" aria-describedby="${id}-erro"></textarea><span class="msg-erro" id="${id}-erro" role="alert" hidden></span></label>`;

/** Um indicador: o nome em cima, a leitura em baixo com a bolinha do tom, e o clique que abre o artefato. */
function indicador(rotulo: string, e: Evidencia, contexto: ContextoDasEvidencias): string {
  const { texto, tom } = leituraDaEvidencia(e);
  return abridorDaEvidencia(
    e,
    contexto,
    `dm-chip dm-indicador dm-indicador-${tom}`,
    `<span class="dm-indicador-nome">${escapar(rotulo)}</span><span class="dm-indicador-valor">${escapar(texto === "" ? "abrir" : texto)}</span>`,
  );
}

/** Os indicadores do painel, na ordem pedida e só dos tipos que têm evidência; de cada tipo, a última. */
function indicadores(
  pedidos: readonly (readonly [tipo: string, rotulo: string])[],
  evidencias: readonly Evidencia[],
  contexto: ContextoDasEvidencias,
): string {
  const ultimas = ultimaDeCadaTipo(evidencias);
  const html = pedidos.flatMap(([tipo, rotulo]) => {
    const e = ultimas.find((candidata) => candidata.tipo === tipo);
    return e === undefined ? [] : [indicador(rotulo, e, contexto)];
  });
  return html.length > 0 ? `<div class="dm-indicadores">${html.join("")}</div>` : "";
}

interface PainelDeDecisao {
  id: string;
  origem: string;
  titulo: string;
  corpo: string;
  campos: string;
  acoes: string;
}

const painel = ({ id, origem, titulo, corpo, campos, acoes }: PainelDeDecisao): string =>
  `<section class="dm-painel-decisao" id="${escapar(id)}" aria-labelledby="titulo-${escapar(id)}"><span class="dm-painel-origem">${origem}</span><h2 id="titulo-${escapar(id)}">${titulo}</h2>${corpo}<div class="dm-painel-campos">${campos}</div><div class="dm-painel-acoes">${acoes}</div></section>`;

const INDICADORES_DA_DEMANDA = [
  ["comportamento", "Comportamento"],
  ["criterios_aceite", "Critérios"],
  ["desenho_solucao", "Desenho"],
  ["relatorio_impactos_arquitetura", "Impacto"],
] as const;

const INDICADORES_DO_PLANEJAMENTO = [
  ["plano", "Plano"],
  ["criterios_aceite", "Critérios"],
] as const;

const INDICADORES_DO_PR = [
  ["comprovacao_criterios", "Critérios"],
  ["execucao_testes", "Testes"],
  ["matriz_fitness", "Fitness"],
  ["relatorio_sonar", "SonarQube"],
  ["arquivos_alterados", "Arquivos"],
] as const;

interface DecisaoDoPlano {
  decisao: string;
  motivo: string;
  alternativas_descartadas: string[];
}

/** As decisões que o agente registrou no último plano; sem nenhuma, o bloco diz que o plano não registrou. */
function decisoesDoPlano(evidenciasDoPlanejamento: readonly Evidencia[]): string {
  const plano = evidenciasDoPlanejamento.findLast((e) => e.tipo === "plano")?.dados as
    { decisoes?: DecisaoDoPlano[] } | undefined;
  const decisoes = plano?.decisoes ?? [];
  const corpo =
    decisoes.length === 0
      ? '<p class="muted">O plano não registrou decisões.</p>'
      : `<ul class="dm-decisoes-do-plano">${decisoes
          .map(
            (d) =>
              `<li><strong>${escapar(d.decisao)}</strong><div class="md">${markdownEmLinha(d.motivo)}</div>${
                d.alternativas_descartadas.length > 0
                  ? `<div class="muted">Alternativas descartadas: ${d.alternativas_descartadas.map(escapar).join("; ")}</div>`
                  : ""
              }</li>`,
          )
          .join("")}</ul>`;
  return `<div class="dm-bloco-do-painel"><div class="titulo-bloco">Decisões do plano</div>${corpo}</div>`;
}

/** As evidências da própria demanda, sem rodada nem ticket. */
const daPropriaDemanda = (p: Pagina): Evidencia[] =>
  p.evidencias.filter((e) => e.rodada === undefined && e.ticket === undefined);

/** Os gates que o estado pede: a rota da decisão, os rótulos dos dois botões e o que o painel mostra para decidir. */
const GATES: Partial<
  Record<
    EstadoDemanda,
    { titulo: string; rota: string; aprovar: string; reprovar: string; leitura: (p: Pagina) => LeituraDoGate }
  >
> = {
  gate_demanda: {
    titulo: "Aprovação da demanda",
    rota: "decisao",
    aprovar: "Aprovar",
    reprovar: "Reprovar",
    leitura: (p) => {
      const desenho = evidenciaDaDemanda(p, "desenho_solucao")?.dados as { resumo?: unknown } | undefined;
      return {
        consultadas: daPropriaDemanda(p),
        pedidos: INDICADORES_DA_DEMANDA,
        corpo:
          typeof desenho?.resumo === "string"
            ? `<div class="md dm-painel-texto">${markdown(desenho.resumo)}</div>`
            : "",
      };
    },
  },
  gate_planejamento: {
    titulo: "Aprovação do planejamento",
    rota: "planejamento/decisao",
    aprovar: "Aprovar planejamento",
    reprovar: "Reprovar planejamento",
    leitura: (p) => {
      const planejadores = p.tickets.filter((t) => t.etapa === etapaDoPapel("planeja_a_demanda")).map((t) => t.ref);
      const doPlanejamento = p.evidencias.filter((e) => e.ticket !== undefined && planejadores.includes(e.ticket));
      return {
        consultadas: daPropriaDemanda(p).concat(doPlanejamento),
        pedidos: INDICADORES_DO_PLANEJAMENTO,
        corpo: decisoesDoPlano(doPlanejamento),
      };
    },
  },
};

interface LeituraDoGate {
  consultadas: Evidencia[];
  pedidos: readonly (readonly [string, string])[];
  corpo: string;
}

/**
 * O painel do gate do estado (aprovação da demanda ou do planejamento); fora de um gate, nada. O motivo só vale para
 * reprovar.
 */
function painelDoGate(p: Pagina, contexto: ContextoDasEvidencias): string {
  const { id, estado } = p.demanda;
  const g = GATES[estado];
  if (!g) return "";
  const campo = `motivo-${g.rota.replaceAll("/", "-")}`;
  const { consultadas, pedidos, corpo } = g.leitura(p);
  const botao = (resultado: "aprovado" | "reprovado", rotulo: string) =>
    `<button type="button" class="btn ${resultado === "aprovado" ? "btn-primario" : ""}" data-gate="${resultado}" data-caminho="/api/demandas/${escapar(id)}/${g.rota}" data-campo="${campo}">${rotulo}</button>`;
  return painel({
    id: "gate",
    origem: `${escapar(id)} · ${escapar(g.titulo.toLowerCase())}`,
    titulo: g.titulo,
    corpo: `${corpo}${indicadores(pedidos, consultadas, contexto)}`,
    campos: campoDeTexto(campo, `Motivo (obrigatório para ${g.reprovar.toLowerCase()})`),
    acoes: `${botao("aprovado", g.aprovar)}${botao("reprovado", g.reprovar)}`,
  });
}

/**
 * O link que abre o PR na hospedagem, para o Auditor ler o diff antes de decidir; só com endereço http(s). Leva o
 * `data-artefato` do tipo `pr`, que a página usa para gravar a abertura. O `pr_aberto` é do ticket que encerrou a rodada,
 * e é por ele que a abertura é contada; sem esse ticket, vale a rodada.
 */
function linkDoPR(
  pr: { id: string; url: string } | undefined,
  dono: Pick<ArtefatoMedido, "ticket" | "rodada">,
): string {
  if (!pr || !/^https?:\/\//.test(pr.url)) return "";
  const hospedagem = new URL(pr.url).hostname.endsWith("github.com") ? "GitHub" : "Azure DevOps";
  const artefato = atributoDoArtefato({ tipoDeArtefato: "pr", ...dono, classe: "pr" });
  return `<a class="link dm-abrir-pr" href="${escapar(pr.url)}" target="_blank" rel="noopener" ${artefato}>Abrir PR #${escapar(pr.id)} no ${hospedagem} ↗</a>`;
}

/** O painel do PR da rodada (CA-20 a CA-23): aprovar com nota 1–5, ou pedir ajustes com motivo e sem nota (D03). */
function painelDoPR(r: Pagina["rodadas"][number], p: Pagina, contexto: ContextoDasEvidencias): string {
  const { ref, pr } = r;
  const base = `/api/demandas/rodadas/${escapar(ref)}/pr`;
  const motivo = `motivo-${escapar(ref)}`;
  const nota = `nota-${escapar(ref)}`;
  const posicao = p.rodadas.indexOf(r) + 1;
  const encerra = r.ticket_atual_por_etapa[etapaDoPapel("publica_o_pr_da_rodada")];
  const notas = [1, 2, 3, 4, 5].map((n) => `<option value="${String(n)}">${String(n)}</option>`).join("");
  const origem = [
    escapar(ref),
    ...(pr === undefined ? [] : [`PR #${escapar(pr.id)}`]),
    `rodada ${String(posicao)} de ${String(p.rodadas.length)}`,
  ].join(" · ");
  return painel({
    id: `pr-${ref}`,
    origem,
    titulo: escapar(r.titulo),
    corpo: indicadores(
      INDICADORES_DO_PR,
      p.evidencias.filter((e) => contexto.rodadaDe(e) === ref),
      contexto,
    ),
    campos: `<label class="dm-campo dm-campo-nota" for="${nota}"><span>Nota (obrigatória para aprovar o PR)</span><select id="${nota}" aria-describedby="${nota}-erro"><option value="">Escolha a nota</option>${notas}</select><span class="msg-erro" id="${nota}-erro" role="alert" hidden></span></label>${campoDeTexto(motivo, "Motivo (obrigatório para pedir ajustes)")}`,
    acoes: `<button type="button" class="btn btn-primario" data-gate="aprovado" data-caminho="${base}" data-nota="${nota}">Aprovar PR${pr === undefined ? "" : ` #${escapar(pr.id)}`}</button><button type="button" class="btn" data-gate="reprovado" data-caminho="${base}" data-campo="${motivo}">Pedir ajustes</button><span class="dm-espaco"></span>${linkDoPR(pr, encerra === undefined ? { rodada: ref } : { ticket: encerra })}`,
  });
}

/** Os painéis do que espera a decisão do Auditor: o gate do estado e o PR de cada rodada em aprovação. */
export function paineisDeDecisao(p: Pagina): string {
  const contexto = contextoDasEvidencias(p);
  return [
    painelDoGate(p, contexto),
    ...p.rodadas.filter((r) => r.estado === "gate_pr").map((r) => painelDoPR(r, p, contexto)),
  ].join("");
}
