/**
 * O detalhe de uma persona como funções puras: o cabeçalho com o avatar, o modelo, o esforço e o autor Git, e as abas
 * Memória, Onde atua, Métricas, Prompt base e Histórico, com o que as APIs de personas, memória, projetos e métricas dão.
 */
import type { Persona } from "../../../../modulos/sessoes/publico.ts";
import type { ProjetoCadastrado } from "../../../system/api/contrato/configuracao.ts";
import type { MetricasPorPersona } from "../../../system/api/contrato/metricas.ts";
import type {
  ListaDaMemoriaDaPersona,
  ListaDeEntradasDaMemoria,
  PersonaComHistorico,
} from "../../../system/api/contrato/personas.ts";
import { etapasDoSdlc } from "../../apresentacao/etapas.ts";
import { caminhoDaDemanda, compacto, diaMes, escapar, hora } from "../../apresentacao/render.ts";
import { ancoraDoArtefato } from "../demandas/artefatos-da-demanda.ts";
import { rotuloMes } from "../metricas/metricas.ts";
import { abaDaMemoria, type EdicaoDaMemoria, MEMORIA_SEM_EDICAO } from "./memoria-da-persona.ts";

export const ABAS_DA_PERSONA = ["memoria", "feedbacks", "atua", "metricas", "prompt", "historico"] as const;
export type AbaDaPersona = (typeof ABAS_DA_PERSONA)[number];

const ROTULO_DA_ABA: Record<AbaDaPersona, string> = {
  memoria: "Memória",
  feedbacks: "Feedbacks",
  atua: "Onde atua",
  metricas: "Métricas",
  prompt: "Prompt base",
  historico: "Histórico",
};

/** O que o detalhe mostra: a persona com o histórico, a memória, os projetos com a alocação e as métricas do período. */
export interface DadosDaPersona {
  persona: PersonaComHistorico;
  memoria: ListaDaMemoriaDaPersona;
  edicaoDaMemoria?: EdicaoDaMemoria;
  projetos: readonly Pick<ProjetoCadastrado, "nome" | "etapas" | "persona_auditor_automatico">[];
  metricas: MetricasPorPersona[number] | undefined;
  periodo: { de: string; ate: string };
}

const CLASSE_DO_AVATAR_DAS_PERSONAS_PADRAO: Readonly<Record<number, string>> = {
  1: " avatar-desenvolvimento",
  2: " avatar-revisao",
  3: " avatar-encerramento",
};

/** O círculo com as duas primeiras letras do nome, na cor da persona padrão; as cadastradas depois ficam neutras. */
export function avatarDaPersona(
  persona: Pick<Persona, "id" | "nome">,
  tamanho: "na-lista" | "no-detalhe" = "na-lista",
) {
  const sigla = Array.from(new Intl.Segmenter("pt-BR").segment(persona.nome), ({ segment }) => segment)
    .slice(0, 2)
    .join("");
  const cor = CLASSE_DO_AVATAR_DAS_PERSONAS_PADRAO[persona.id] ?? "";
  return `<span class="avatar-persona avatar-${tamanho}${cor}" aria-hidden="true">${escapar(sigla)}</span>`;
}

/** As ações das Etapas em que a persona está alocada no projeto, na ordem do SDLC, e o Auditor automático por último. */
function ondeAtuaNoProjeto(personaId: number, projeto: DadosDaPersona["projetos"][number]): string[] {
  const etapasAlocadas = new Set<string>(
    projeto.etapas.filter((alocada) => alocada.persona_id === personaId).map((alocada) => alocada.etapa),
  );
  const acoes = etapasDoSdlc()
    .etapas.filter((etapa) => etapasAlocadas.has(etapa.nome))
    .map((etapa) => etapa.exibicao.acao);
  return projeto.persona_auditor_automatico === personaId ? [...acoes, "Auditor automático"] : acoes;
}

function abaOndeAtua(personaId: number, projetos: DadosDaPersona["projetos"]): string {
  const linhas = projetos.flatMap((projeto) => {
    const acoes = ondeAtuaNoProjeto(personaId, projeto);
    if (acoes.length === 0) return [];
    const caminhoDaAlocacao = `/config?projeto=${encodeURIComponent(projeto.nome)}`;
    return [
      `<li class="linha-onde-atua"><a class="projeto-onde-atua" href="${caminhoDaAlocacao}">${escapar(projeto.nome)}</a><span class="etapas-onde-atua">${acoes.map(escapar).join(", ")}</span></li>`,
    ];
  });
  if (linhas.length === 0) return '<p class="muted">Não está alocada a nenhuma etapa dos projetos cadastrados.</p>';
  return `<ul class="onde-atua">${linhas.join("")}</ul>`;
}

const numero = (valorDaMetrica: number, casas: number): string =>
  valorDaMetrica.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });

function abaDeMetricas(metricas: DadosDaPersona["metricas"], periodo: DadosDaPersona["periodo"]): string {
  const explicacao = `<p class="explicacao-da-aba">De ${rotuloMes(periodo.de)} a ${rotuloMes(periodo.ate)}; a nota e a reprovação do PR contam para cada persona que atuou na rodada</p>`;
  if (metricas === undefined) return `${explicacao}<p class="muted">Sem métricas no período.</p>`;
  const cartoes: [rotulo: string, valor: string][] = [
    ["Nota média do PR", metricas.media_das_notas_do_pr === null ? "—" : numero(metricas.media_das_notas_do_pr, 1)],
    ["PRs reprovados", numero(metricas.prs_reprovados, 0)],
    ["Reprovações no planejamento", numero(metricas.reprovacoes_no_planejamento, 0)],
    ["Reprovações técnicas", numero(metricas.reprovacoes_tecnicas, 0)],
    ["Devoluções do Auditor", numero(metricas.devolucoes_do_auditor, 0)],
    ["Execuções", numero(metricas.uso.execucoes, 0)],
    ["Tokens", compacto(metricas.uso.tokens.total)],
    ["Custo", metricas.uso.textoDoCusto],
  ];
  const semExecucoes =
    metricas.uso.execucoes === 0 ? '<p class="muted">Sem execuções registradas com esta persona no período.</p>' : "";
  return `${explicacao}<dl class="metricas-da-persona">${cartoes.map(([rotulo, valorDaMetrica]) => `<div class="metrica-da-persona"><dt>${rotulo}</dt><dd>${escapar(valorDaMetrica)}</dd></div>`).join("")}</dl>${semExecucoes}`;
}

function linhaDoHistorico({
  campo,
  valor_anterior,
  valor_novo,
  alterada_em,
}: PersonaComHistorico["historico"][number]) {
  return `<tr><td><time datetime="${escapar(alterada_em)}">${diaMes(alterada_em)} ${hora(alterada_em)}</time></td><td><code>${campo}</code></td><td class="corta" title="${escapar(valor_anterior)}">${escapar(valor_anterior)}</td><td class="seta" aria-hidden="true">→</td><td class="corta" title="${escapar(valor_novo)}">${escapar(valor_novo)}</td></tr>`;
}

function abaDoHistorico(historico: PersonaComHistorico["historico"]): string {
  if (historico.length === 0) return '<p class="muted">Nenhuma alteração desde o cadastro.</p>';
  return `<div class="rola"><table class="tabela tabela-historico-da-persona"><thead><tr><th>Quando</th><th>Campo</th><th>Antes</th><th></th><th>Depois</th></tr></thead><tbody>${historico.map(linhaDoHistorico).join("")}</tbody></table></div>`;
}

const ROTULO_DO_ARTEFATO_DO_FEEDBACK = {
  commit: "Commit",
  decisao: "Decisão",
  evidencia: "Evidência",
  resposta: "Resposta automática",
} as const;

function linkParaOArtefatoDoFeedback({
  demanda_id,
  artefato_tipo,
  artefato_id,
}: ListaDeEntradasDaMemoria[number]): string {
  if (artefato_tipo === undefined || artefato_id === undefined)
    return `<a href="${caminhoDaDemanda(demanda_id)}">${escapar(demanda_id)}</a>`;
  return `<a href="${caminhoDaDemanda(demanda_id)}#${ancoraDoArtefato(artefato_tipo, artefato_id)}">${ROTULO_DO_ARTEFATO_DO_FEEDBACK[artefato_tipo]} de ${escapar(demanda_id)}</a>`;
}

function itemDoFeedback(entrada: ListaDeEntradasDaMemoria[number]): string {
  const origem = `<time datetime="${escapar(entrada.em)}">${diaMes(entrada.em)} ${hora(entrada.em)}</time> ${linkParaOArtefatoDoFeedback(entrada)}`;
  const texto = `<pre>${escapar(entrada.texto)}</pre>`;
  if (entrada.reprocessamento_id !== undefined)
    return `<li data-entrada="${String(entrada.id)}"><span class="pill pill-ok">Incorporado</span> ${origem}${texto}<p class="muted">Já entrou na memória: para mudar, edite o arquivo da memória na aba <button type="button" class="btn btn-pequeno" data-aba="memoria">Memória</button></p></li>`;
  const campo = `feedback-da-persona-${String(entrada.id)}`;
  return `<li data-entrada="${String(entrada.id)}"><span class="pill pill-neutro">Pendente</span> ${origem}${texto}<div class="rodape-form"><button type="button" class="btn btn-pequeno" data-feedback="editar">Editar</button><button type="button" class="btn btn-pequeno btn-perigo" data-feedback="apagar">Apagar</button></div><div class="feedback-da-persona-form" hidden><label for="${campo}">Feedback à persona</label><textarea id="${campo}" rows="3" aria-describedby="${campo}-erro">${escapar(entrada.texto)}</textarea><span class="msg-erro" id="${campo}-erro" role="alert" hidden></span><div class="rodape-form"><button type="button" class="btn btn-pequeno btn-primario" data-feedback="salvar">Salvar</button><button type="button" class="btn btn-pequeno" data-feedback="cancelar">Cancelar</button></div></div></li>`;
}

function abaDeFeedbacks(entradas: ListaDeEntradasDaMemoria): string {
  const explicacao =
    '<p class="explicacao-da-aba">O que o Auditor pediu a esta persona nos artefatos que ela fez; o pendente vai nas próximas execuções e ainda se edita, o incorporado já está na memória</p>';
  const feedbacks = entradas.filter(({ fonte }) => fonte === "feedback");
  if (feedbacks.length === 0) return `${explicacao}<p class="muted">Nenhum feedback recebido.</p>`;
  return `${explicacao}<ul class="entradas-da-memoria">${feedbacks.map(itemDoFeedback).join("")}</ul>`;
}

function conteudoDaAba(dadosDaPersona: DadosDaPersona, aba: AbaDaPersona): string {
  const { persona } = dadosDaPersona;
  if (aba === "memoria")
    return abaDaMemoria(persona.nome, dadosDaPersona.memoria, dadosDaPersona.edicaoDaMemoria ?? MEMORIA_SEM_EDICAO);
  if (aba === "feedbacks") return abaDeFeedbacks((dadosDaPersona.edicaoDaMemoria ?? MEMORIA_SEM_EDICAO).entradas);
  if (aba === "atua") return abaOndeAtua(persona.id, dadosDaPersona.projetos);
  if (aba === "metricas") return abaDeMetricas(dadosDaPersona.metricas, dadosDaPersona.periodo);
  if (aba === "prompt") return `<pre class="prompt-da-persona">${escapar(persona.prompt_base)}</pre>`;
  return abaDoHistorico(persona.historico);
}

function botaoDaAba(aba: AbaDaPersona, abaAtual: AbaDaPersona): string {
  const selecionada = aba === abaAtual;
  return `<button type="button" role="tab" id="aba-da-persona-${aba}" aria-controls="painel-da-aba-da-persona" aria-selected="${String(selecionada)}" data-aba="${aba}">${ROTULO_DA_ABA[aba]}</button>`;
}

/** O painel à direita: quem é a persona, como roda, e a aba escolhida. */
export function detalheDaPersona(dadosDaPersona: DadosDaPersona, aba: AbaDaPersona): string {
  const { persona } = dadosDaPersona;
  const { autor_git, modelo } = persona;
  return `<section class="painel-da-persona superficie" aria-labelledby="titulo-da-persona">
    <div class="topo-da-persona">
      <div class="identidade-da-persona">${avatarDaPersona(persona, "no-detalhe")}<div class="nome-e-papel"><h2 id="titulo-da-persona">${escapar(persona.nome)}</h2><span class="papel-da-persona">${escapar(persona.papel)}</span></div><button type="button" class="btn" data-editar="${String(persona.id)}">Editar</button></div>
      <dl class="dados-da-persona"><div><dt>Modelo</dt><dd title="${escapar(modelo.provedor)}/${escapar(modelo.nome)}">${escapar(modelo.nome)}</dd></div><div><dt>Esforço</dt><dd>${persona.effort}</dd></div><div><dt>Autor Git</dt><dd class="mono" title="${escapar(autor_git.nome)} &lt;${escapar(autor_git.email)}&gt;">${escapar(autor_git.email)}</dd></div></dl>
      <div class="abas abas-da-persona" role="tablist" aria-label="Seções da persona">${ABAS_DA_PERSONA.map((cada) => botaoDaAba(cada, aba)).join("")}</div>
    </div>
    <div class="conteudo-da-aba" role="tabpanel" id="painel-da-aba-da-persona" aria-labelledby="aba-da-persona-${aba}" tabindex="0">${conteudoDaAba(dadosDaPersona, aba)}</div>
  </section>`;
}
