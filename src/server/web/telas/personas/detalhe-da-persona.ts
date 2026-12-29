/**
 * O detalhe de uma persona como funções puras: o cabeçalho com o avatar, o modelo, o esforço e o autor Git, as abas
 * Memória, Aprendizados, Onde atua, Métricas, Prompt base e Histórico, com o que as APIs de personas, memória, projetos
 * e métricas dão, e a confirmação de deletar.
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
import { rostoDaPersona } from "../../apresentacao/rosto_da_persona.ts";
import { ancoraDoArtefato } from "../demandas/artefatos-da-demanda.ts";
import { rotuloMes } from "../metricas/metricas.ts";
import { abaDeAprendizados, APRENDIZADOS_SEM_CARGA, type AprendizadosCarregados } from "./aprendizados-da-persona.ts";
import { abaDaMemoria, type EdicaoDaMemoria, MEMORIA_SEM_EDICAO, type ModoDaAba } from "./memoria-da-persona.ts";

export const ABAS_DA_PERSONA = [
  "memoria",
  "aprendizados",
  "feedbacks",
  "atua",
  "metricas",
  "prompt",
  "historico",
] as const;
export type AbaDaPersona = (typeof ABAS_DA_PERSONA)[number];

const ROTULO_DA_ABA: Record<AbaDaPersona, string> = {
  memoria: "Memória",
  aprendizados: "Aprendizados",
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
  aprendizados?: AprendizadosCarregados;
  projetos: readonly Pick<ProjetoCadastrado, "nome" | "etapas" | "persona_auditor_automatico">[];
  metricas: MetricasPorPersona[number] | undefined;
  periodo: { de: string; ate: string };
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

const ORIENTACAO_DO_INCORPORADO =
  '<p class="muted">Já entrou na memória: para mudar, edite o arquivo da memória na aba <button type="button" class="btn btn-pequeno" data-aba="memoria">Memória</button></p>';

function edicaoDoFeedbackPendente({ id, texto }: ListaDeEntradasDaMemoria[number]): string {
  const campo = `feedback-da-persona-${String(id)}`;
  return `<div class="rodape-form"><button type="button" class="btn btn-pequeno" data-feedback="editar">Editar</button><button type="button" class="btn btn-pequeno btn-perigo" data-feedback="apagar">Apagar</button></div><div class="feedback-da-persona-form" hidden><label for="${campo}">Feedback à persona</label><textarea id="${campo}" rows="3" aria-describedby="${campo}-erro">${escapar(texto)}</textarea><span class="msg-erro" id="${campo}-erro" role="alert" hidden></span><div class="rodape-form"><button type="button" class="btn btn-pequeno btn-primario" data-feedback="salvar">Salvar</button><button type="button" class="btn btn-pequeno" data-feedback="cancelar">Cancelar</button></div></div>`;
}

function itemDoFeedback(entrada: ListaDeEntradasDaMemoria[number], modo: ModoDaAba): string {
  const origem = `<time datetime="${escapar(entrada.em)}">${diaMes(entrada.em)} ${hora(entrada.em)}</time> ${linkParaOArtefatoDoFeedback(entrada)}`;
  const texto = `<pre>${escapar(entrada.texto)}</pre>`;
  const incorporado = entrada.reprocessamento_id !== undefined;
  const situacao = incorporado
    ? '<span class="pill pill-ok">Incorporado</span>'
    : '<span class="pill pill-neutro">Pendente</span>';
  const orientacaoOuEdicao = incorporado ? ORIENTACAO_DO_INCORPORADO : edicaoDoFeedbackPendente(entrada);
  return `<li data-entrada="${String(entrada.id)}">${situacao} ${origem}${texto}${modo === "edicao" ? orientacaoOuEdicao : ""}</li>`;
}

function abaDeFeedbacks(entradas: ListaDeEntradasDaMemoria, modo: ModoDaAba): string {
  const sobreAEdicao =
    modo === "edicao"
      ? "; o pendente vai nas próximas execuções e ainda se edita, o incorporado já está na memória"
      : "";
  const explicacao = `<p class="explicacao-da-aba">O que o Auditor pediu a esta persona nos artefatos que ela fez${sobreAEdicao}</p>`;
  const feedbacks = entradas.filter(({ fonte }) => fonte === "feedback");
  if (feedbacks.length === 0) return `${explicacao}<p class="muted">Nenhum feedback recebido.</p>`;
  return `${explicacao}<ul class="entradas-da-memoria">${feedbacks.map((entrada) => itemDoFeedback(entrada, modo)).join("")}</ul>`;
}

function conteudoDaAba(dadosDaPersona: DadosDaPersona, aba: AbaDaPersona): string {
  const { persona, memoria, edicaoDaMemoria = MEMORIA_SEM_EDICAO } = dadosDaPersona;
  const modo: ModoDaAba = persona.deletada_em === undefined ? "edicao" : "somente-leitura";
  if (aba === "memoria") return abaDaMemoria(persona.nome, memoria, edicaoDaMemoria, modo);
  if (aba === "aprendizados")
    return abaDeAprendizados(dadosDaPersona.aprendizados ?? APRENDIZADOS_SEM_CARGA, memoria, modo);
  if (aba === "feedbacks") return abaDeFeedbacks(edicaoDaMemoria.entradas, modo);
  if (aba === "atua") return abaOndeAtua(persona.id, dadosDaPersona.projetos);
  if (aba === "metricas") return abaDeMetricas(dadosDaPersona.metricas, dadosDaPersona.periodo);
  if (aba === "prompt") return `<pre class="prompt-da-persona">${escapar(persona.prompt_base)}</pre>`;
  return abaDoHistorico(persona.historico);
}

function botaoDaAba(aba: AbaDaPersona, abaAtual: AbaDaPersona): string {
  const selecionada = aba === abaAtual;
  return `<button type="button" role="tab" id="aba-da-persona-${aba}" aria-controls="painel-da-aba-da-persona" aria-selected="${String(selecionada)}" data-aba="${aba}">${ROTULO_DA_ABA[aba]}</button>`;
}

function acoesDaPersona({ id, deletada_em }: PersonaComHistorico): string {
  if (deletada_em !== undefined)
    return `<span class="pill pill-neutro">Deletada em ${diaMes(deletada_em)}</span><button type="button" class="btn btn-primario" data-restaurar="${String(id)}">Restaurar</button>`;
  return `<button type="button" class="btn btn-perigo" data-deletar="${String(id)}">Deletar</button><button type="button" class="btn" data-gerar-rosto="${String(id)}">Gerar outro rosto</button><button type="button" class="btn" data-editar="${String(id)}">Editar</button><button type="button" class="btn btn-primario" data-conversar="${String(id)}">Conversar</button>`;
}

type PersonaNaConfirmacao = Pick<Persona, "id" | "nome">;

function escolhaDaSubstituta(outrasAtivas: readonly PersonaNaConfirmacao[]): string {
  if (outrasAtivas.length === 0) return "<p>É preciso cadastrar outra persona antes de deletar esta.</p>";
  const opcoes = outrasAtivas.map(({ id, nome }) => `<option value="${String(id)}">${escapar(nome)}</option>`);
  return `<div class="campo"><label for="campo-substituta">Quem assume essas etapas</label><select id="campo-substituta" data-substituta aria-describedby="campo-substituta-erro"><option value="">escolha uma persona</option>${opcoes.join("")}</select><span class="msg-erro" id="campo-substituta-erro" role="alert" hidden>Escolha quem assume essas etapas.</span></div>`;
}

/** O diálogo de deletar: onde a persona atua e, se atua, a escolha obrigatória de quem assume. */
export function confirmacaoDeDeletar(
  { id, nome }: PersonaNaConfirmacao,
  projetos: DadosDaPersona["projetos"],
  ativas: readonly PersonaNaConfirmacao[],
): string {
  const alocacoes = projetos.flatMap((projeto) => {
    const acoes = ondeAtuaNoProjeto(id, projeto);
    if (acoes.length === 0) return [];
    return [`<li><strong>${escapar(projeto.nome)}</strong> ${acoes.map(escapar).join(", ")}</li>`];
  });
  const outrasAtivas = ativas.filter((ativa) => ativa.id !== id);
  const atua = alocacoes.length > 0;
  const ondeAtuaEQuemAssume = atua
    ? `<p>Atua em</p><ul>${alocacoes.join("")}</ul>${escolhaDaSubstituta(outrasAtivas)}`
    : "";
  const desabilitado = atua && outrasAtivas.length === 0 ? " disabled" : "";
  return `<dialog class="dialogo dialogo-deletar" data-dialogo-deletar aria-labelledby="titulo-deletar"><h2 id="titulo-deletar">Deletar ${escapar(nome)}?</h2><p>Ela sai da equipe. O que fez nas demandas continua no histórico, e você pode restaurá-la.</p>${ondeAtuaEQuemAssume}<p class="msg-erro" role="alert" data-recusa hidden></p><form method="dialog" class="dialogo-botoes"><button class="btn">Cancelar</button><button type="button" class="btn btn-perigo-cheio" data-confirmar-delecao${desabilitado}>Deletar persona</button></form></dialog>`;
}

/** O painel à direita: quem é a persona, como roda, e a aba escolhida. */
export function detalheDaPersona(dadosDaPersona: DadosDaPersona, aba: AbaDaPersona): string {
  const { persona } = dadosDaPersona;
  const { autor_git, modelo } = persona;
  return `<section class="painel-da-persona superficie" aria-labelledby="titulo-da-persona">
    <div class="topo-da-persona">
      <div class="identidade-da-persona">${rostoDaPersona(persona.id, persona.nome, "no-detalhe")}<div class="nome-e-papel"><h2 id="titulo-da-persona">${escapar(persona.nome)}</h2><span class="papel-da-persona">${escapar(persona.papel)}</span></div>${acoesDaPersona(persona)}</div>
      <dl class="dados-da-persona"><div><dt>Modelo</dt><dd title="${escapar(modelo.provedor)}/${escapar(modelo.nome)}">${escapar(modelo.nome)}</dd></div><div><dt>Esforço</dt><dd>${persona.effort}</dd></div><div><dt>Autor Git</dt><dd class="mono" title="${escapar(autor_git.nome)} &lt;${escapar(autor_git.email)}&gt;">${escapar(autor_git.email)}</dd></div></dl>
      <div class="abas abas-da-persona" role="tablist" aria-label="Seções da persona">${ABAS_DA_PERSONA.map((cada) => botaoDaAba(cada, aba)).join("")}</div>
    </div>
    <div class="conteudo-da-aba" role="tabpanel" id="painel-da-aba-da-persona" aria-labelledby="aba-da-persona-${aba}" tabindex="0">${conteudoDaAba(dadosDaPersona, aba)}</div>
  </section>`;
}
