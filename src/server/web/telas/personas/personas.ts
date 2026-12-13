/**
 * Personas (MELHORIAS §9) como funções puras: a lista com o formulário de criar e editar, e a página de uma persona com o
 * histórico das trocas e as métricas dela. O DOM e a rede ficam em personas-montar.ts.
 */
import type { Persona } from "../../../../modulos/sessoes/publico.ts";
import type { MetricasPorPersona } from "../../../system/api/contrato/metricas.ts";
import type {
  HistoricoDoArquivoDaMemoria,
  ListaDaMemoriaDaPersona,
  ListaDeEntradasDaMemoria,
  ListaDeReprocessamentosDaMemoria,
  PersonaComHistorico,
  VersaoDoArquivoDaMemoria,
} from "../../../system/api/contrato/personas.ts";
import { caminhoDaDemanda, diaMes, escapar, hora, nomeDoModelo } from "../../apresentacao/render.ts";
import { EFFORTS, type Erros, idDe, marca } from "../configuracao/configuracao.ts";
import { tabelaPorPersona } from "../metricas/metricas.ts";

const CAMPOS_DO_RASCUNHO = ["nome", "papel", "autor_nome", "autor_email", "prompt_base", "modelo", "effort"] as const;

/** O que o formulário tem: um texto por campo, com o modelo como `provedor/nome`. */
type RascunhoDaPersona = Record<(typeof CAMPOS_DO_RASCUNHO)[number], string>;

export const RASCUNHO_VAZIO: RascunhoDaPersona = {
  nome: "",
  papel: "",
  autor_nome: "",
  autor_email: "",
  prompt_base: "",
  modelo: "",
  effort: "medium",
};

/** O formulário de edição começa com os valores gravados da persona. */
export const rascunhoDaPersona = (persona: Persona): RascunhoDaPersona => ({
  nome: persona.nome,
  papel: persona.papel,
  autor_nome: persona.autor_git.nome,
  autor_email: persona.autor_git.email,
  prompt_base: persona.prompt_base,
  modelo: `${persona.modelo.provedor}/${persona.modelo.nome}`,
  effort: persona.effort,
});

/** Lê os campos do formulário (um `FormData`), na ordem do rascunho. */
export const rascunhoDoFormulario = (dados: Pick<FormData, "get">): RascunhoDaPersona =>
  Object.fromEntries(
    CAMPOS_DO_RASCUNHO.map((campo) => [campo, (dados.get(campo) as string | null) ?? ""]),
  ) as RascunhoDaPersona;

/** O corpo da API: o modelo vira `{ provedor, nome }`, partido na primeira barra; sem barra, o nome fica vazio e a API recusa. */
export function corpoDaPersona(rascunho: RascunhoDaPersona) {
  const [provedor = "", ...restoDoModelo] = rascunho.modelo.trim().split("/");
  return {
    nome: rascunho.nome,
    papel: rascunho.papel,
    autor_git: { nome: rascunho.autor_nome, email: rascunho.autor_email },
    prompt_base: rascunho.prompt_base,
    modelo: { provedor, nome: restoDoModelo.join("/") },
    effort: rascunho.effort,
  };
}

interface OpcoesDoFormulario {
  rascunho: RascunhoDaPersona;
  erros: Erros;
  /** A persona em edição; sem ela, o formulário cadastra uma nova. */
  editando?: Persona;
}

function campoDeTexto(
  erros: Erros,
  caminho: string,
  campo: keyof RascunhoDaPersona,
  rotulo: string,
  valor: string,
  atributos = "",
): string {
  const m = marca(erros, caminho);
  return `<div class="campo${m.classe}"><label for="${idDe(caminho)}">${rotulo}</label><input type="text" id="${idDe(caminho)}" name="${campo}" value="${escapar(valor)}"${atributos}${m.aria}>${m.msg}</div>`;
}

function formularioDePersona({ rascunho, erros, editando }: OpcoesDoFormulario): string {
  const prompt = marca(erros, "prompt_base");
  const effort = marca(erros, "effort");
  const opcoesDeEffort = EFFORTS.map(
    (nivel) => `<option value="${nivel}"${nivel === rascunho.effort ? " selected" : ""}>${nivel}</option>`,
  );
  const cancelar = editando ? '<button type="button" class="btn" data-cancelar>Cancelar</button>' : "";
  return `<form class="form" data-persona novalidate>
    <div class="grade">
      ${campoDeTexto(erros, "nome", "nome", "Nome", rascunho.nome, editando ? " readonly" : "")}
      ${campoDeTexto(erros, "papel", "papel", "Papel", rascunho.papel)}
      ${campoDeTexto(erros, "autor_git.nome", "autor_nome", "Autor Git · nome", rascunho.autor_nome)}
      ${campoDeTexto(erros, "autor_git.email", "autor_email", "Autor Git · e-mail", rascunho.autor_email)}
      ${campoDeTexto(erros, "modelo", "modelo", "Modelo (provedor/nome)", rascunho.modelo, ' placeholder="claude-bridge/claude-opus-5-5"')}
      <div class="campo${effort.classe}"><label for="${idDe("effort")}">Effort</label><select id="${idDe("effort")}" name="effort"${effort.aria}>${opcoesDeEffort.join("")}</select>${effort.msg}</div>
      <div class="campo largo${prompt.classe}"><label for="${idDe("prompt_base")}">Prompt base</label><textarea id="${idDe("prompt_base")}" name="prompt_base" rows="6"${prompt.aria}>${escapar(rascunho.prompt_base)}</textarea>${prompt.msg}</div>
    </div>
    <div class="rodape-form">${cancelar}<button type="submit" class="btn btn-primario">${editando ? "Salvar persona" : "Cadastrar persona"}</button></div>
  </form>`;
}

function linhaDaPersona(persona: Persona): string {
  const { id, nome, papel, autor_git, modelo, effort } = persona;
  return `<tr><td><a href="/personas/${String(id)}">${escapar(nome)}</a></td><td>${escapar(papel)}</td><td>${escapar(autor_git.nome)} &lt;${escapar(autor_git.email)}&gt;</td><td class="mono">${escapar(modelo.provedor)}/${escapar(modelo.nome)}</td><td>${effort}</td><td><button type="button" class="btn" data-editar="${String(id)}">Editar</button></td></tr>`;
}

/** A página `/personas`: as personas cadastradas e o formulário de criar ou editar. */
export function paginaDePersonas(personas: readonly Persona[], formulario: OpcoesDoFormulario): string {
  const lista =
    personas.length > 0
      ? `<div class="rola"><table class="tabela tabela-personas"><thead><tr><th>Nome</th><th>Papel</th><th>Autor Git</th><th>Modelo</th><th>Effort</th><th></th></tr></thead><tbody>${personas.map(linhaDaPersona).join("")}</tbody></table></div>`
      : '<p class="muted">Nenhuma persona cadastrada.</p>';
  const titulo = formulario.editando ? `Editar ${escapar(formulario.editando.nome)}` : "Nova persona";
  return `<div class="cabeca-pagina"><h1>Personas</h1><span class="muted">quem planeja, implementa, revisa e encerra</span></div>${lista}<div class="titulo-secao"><h2>${titulo}</h2></div>${formularioDePersona(formulario)}`;
}

function linhaDoHistorico({
  campo,
  valor_anterior,
  valor_novo,
  alterada_em,
}: PersonaComHistorico["historico"][number]) {
  return `<tr><td><time datetime="${escapar(alterada_em)}">${diaMes(alterada_em)} ${hora(alterada_em)}</time></td><td><code>${campo}</code></td><td class="corta" title="${escapar(valor_anterior)}">${escapar(valor_anterior)}</td><td>→</td><td class="corta" title="${escapar(valor_novo)}">${escapar(valor_novo)}</td></tr>`;
}

/** A página `/personas/:id`: os dados, o histórico das trocas e as métricas da persona no período. */
export function paginaDaPersona(
  persona: PersonaComHistorico,
  metricas: MetricasPorPersona[number] | undefined,
  periodo: { de: string; ate: string },
): string {
  const historico =
    persona.historico.length > 0
      ? `<div class="rola"><table class="tabela tabela-historico-da-persona"><thead><tr><th>Quando</th><th>Campo</th><th>Antes</th><th></th><th>Depois</th></tr></thead><tbody>${persona.historico.map(linhaDoHistorico).join("")}</tbody></table></div>`
      : '<p class="muted">Nenhuma alteração desde o cadastro.</p>';
  const metricasDaPersona = metricas ? tabelaPorPersona([metricas]) : '<p class="muted">Sem métricas no período.</p>';
  return `<div class="cabeca-pagina"><h1>${escapar(persona.nome)}</h1><span class="muted">${escapar(persona.papel)}</span><span class="acoes"><a class="btn" href="/personas">Personas</a></span></div>
  <dl class="dados-da-persona"><dt>Autor Git</dt><dd>${escapar(persona.autor_git.nome)} &lt;${escapar(persona.autor_git.email)}&gt;</dd><dt>Modelo</dt><dd class="mono">${escapar(nomeDoModelo(persona.modelo))}</dd><dt>Effort</dt><dd>${persona.effort}</dd><dt>Prompt base</dt><dd><pre>${escapar(persona.prompt_base)}</pre></dd></dl>
  <div data-memoria></div>
  <div class="titulo-secao"><h2>Histórico de alterações</h2></div>${historico}
  <div class="titulo-secao"><h2>Métricas</h2><span class="muted">${periodo.de} a ${periodo.ate}</span></div>${metricasDaPersona}`;
}

interface ArquivoAbertoDaMemoria {
  arquivo: string;
  historico: HistoricoDoArquivoDaMemoria;
  conteudo: string;
  erro?: string;
  erroDaReversao?: string;
}

export interface EstadoDaMemoria {
  persona: string;
  arquivos: ListaDaMemoriaDaPersona;
  entradas: ListaDeEntradasDaMemoria;
  reprocessamentos: ListaDeReprocessamentosDaMemoria;
  novo: { arquivo: string; conteudo: string; erro?: string };
  aberto?: ArquivoAbertoDaMemoria;
}

const RESULTADO_DO_REPROCESSAMENTO = {
  sucesso: ["Sucesso", "pill-ok"],
  falha: ["Falhou", "pill-falha"],
} as const;

const errosDoCampo = (campo: string, mensagem: string | undefined): Erros =>
  new Map(mensagem === undefined ? [] : [[campo, [mensagem]]]);

const instanteDaMemoria = (em: string): string => `<time datetime="${escapar(em)}">${diaMes(em)} ${hora(em)}</time>`;

const linkParaDemanda = (demanda: string, referencia = demanda): string =>
  `<a href="${caminhoDaDemanda(demanda)}${referencia === demanda ? "" : `#${escapar(referencia)}`}">${escapar(referencia)}</a>`;

function origemDaVersao({ origem, referencia }: VersaoDoArquivoDaMemoria): string {
  if (referencia === undefined) return origem;
  if (origem === "reprocessamento") return `${origem} ${linkParaDemanda(referencia)}`;
  return `${origem} (versão ${escapar(referencia)})`;
}

function linhaDoArquivoDaMemoria(versao: VersaoDoArquivoDaMemoria): string {
  const primeiraLinha = (versao.conteudo ?? "").split("\n", 1).join("");
  return `<tr><td><button type="button" class="btn mono" data-abrir="${escapar(versao.arquivo)}">${escapar(versao.arquivo)}</button></td><td class="corta" title="${escapar(primeiraLinha)}">${escapar(primeiraLinha)}</td><td>${String(versao.versao)}</td><td>${origemDaVersao(versao)}</td><td>${instanteDaMemoria(versao.em)}</td></tr>`;
}

function listaDeArquivosDaMemoria(arquivos: ListaDaMemoriaDaPersona): string {
  if (arquivos.length === 0) return '<p class="muted">Nenhum arquivo na memória.</p>';
  return `<div class="rola"><table class="tabela tabela-memoria"><thead><tr><th>Arquivo</th><th>Primeira linha</th><th>Versão</th><th>Origem</th><th>Última mudança</th></tr></thead><tbody>${arquivos.map(linhaDoArquivoDaMemoria).join("")}</tbody></table></div>`;
}

function versaoDoHistoricoDaMemoria(versao: VersaoDoArquivoDaMemoria, atual: number): string {
  const reverter =
    versao.versao === atual
      ? ""
      : `<button type="button" class="btn" data-reverter="${String(versao.versao)}">Reverter</button>`;
  const conteudo = versao.conteudo === undefined ? "apagado" : escapar(versao.conteudo);
  return `<li><div class="versao-da-memoria"><strong>versão ${String(versao.versao)}</strong><span>${origemDaVersao(versao)}</span>${instanteDaMemoria(versao.em)}${reverter}</div><details><summary>Conteúdo</summary><pre>${conteudo}</pre></details></li>`;
}

function editorDoArquivoDaMemoria(aberto: ArquivoAbertoDaMemoria | undefined): string {
  if (aberto === undefined) return "";
  const { arquivo, historico, conteudo, erro, erroDaReversao } = aberto;
  const campo = marca(errosDoCampo("conteudo", erro), "conteudo", "memoria-editar");
  const atual = Math.max(...historico.map((versao) => versao.versao));
  const versoes = [...historico].reverse().map((versao) => versaoDoHistoricoDaMemoria(versao, atual));
  const falhaDaReversao = marca(errosDoCampo("reversao", erroDaReversao), "reversao", "memoria-editar");
  return `<form class="form" data-memoria-editar="${escapar(arquivo)}" novalidate>
    <h3 class="mono">${escapar(arquivo)}</h3>
    <div class="campo largo${campo.classe}"><label for="${idDe("conteudo", "memoria-editar")}">Conteúdo de ${escapar(arquivo)}</label><textarea id="${idDe("conteudo", "memoria-editar")}" name="conteudo" rows="10"${campo.aria}>${escapar(conteudo)}</textarea>${campo.msg}</div>
    <div class="rodape-form"><button type="button" class="btn" data-apagar="${escapar(arquivo)}">Apagar</button><button type="submit" class="btn btn-primario">Salvar</button></div>
  </form>
  <h3>Histórico de ${escapar(arquivo)}</h3>${falhaDaReversao.msg}<ol class="historico-da-memoria">${versoes.join("")}</ol>`;
}

function formularioDeNovoArquivoDaMemoria({ arquivo, conteudo, erro }: EstadoDaMemoria["novo"]): string {
  const nome = marca(errosDoCampo("arquivo", erro), "arquivo", "memoria-novo");
  return `<form class="form" data-memoria-novo novalidate>
    <div class="campo${nome.classe}"><label for="${idDe("arquivo", "memoria-novo")}">Nome do arquivo novo</label><input type="text" id="${idDe("arquivo", "memoria-novo")}" name="arquivo" value="${escapar(arquivo)}" placeholder="testes.md"${nome.aria}>${nome.msg}</div>
    <div class="campo largo"><label for="${idDe("conteudo", "memoria-novo")}">Conteúdo do arquivo novo</label><textarea id="${idDe("conteudo", "memoria-novo")}" name="conteudo" rows="4">${escapar(conteudo)}</textarea></div>
    <div class="rodape-form"><button type="submit" class="btn btn-primario">Criar arquivo</button></div>
  </form>`;
}

function origemDaEntradaDaMemoria({ demanda_id, rodada_id, ticket_id }: ListaDeEntradasDaMemoria[number]): string {
  if (ticket_id !== undefined) return linkParaDemanda(demanda_id, `${demanda_id}.T${String(ticket_id)}`);
  if (rodada_id !== undefined) return linkParaDemanda(demanda_id, `${demanda_id}.R${String(rodada_id)}`);
  return linkParaDemanda(demanda_id);
}

function itemDaEntradaDaMemoria(entrada: ListaDeEntradasDaMemoria[number]): string {
  return `<li><code>${entrada.fonte}</code> ${instanteDaMemoria(entrada.em)} ${origemDaEntradaDaMemoria(entrada)}<pre>${escapar(entrada.texto)}</pre></li>`;
}

function entradasDaMemoria(entradas: ListaDeEntradasDaMemoria): string {
  const pendentes = entradas.filter((entrada) => entrada.reprocessamento_id === undefined);
  const incorporadas = entradas.filter((entrada) => entrada.reprocessamento_id !== undefined);
  const listaDePendentes =
    pendentes.length === 0
      ? '<p class="muted">Nenhuma entrada pendente.</p>'
      : `<ul class="entradas-da-memoria">${pendentes.map(itemDaEntradaDaMemoria).join("")}</ul>`;
  return `${listaDePendentes}<details class="entradas-incorporadas"><summary>Incorporadas (${String(incorporadas.length)})</summary><ul class="entradas-da-memoria">${incorporadas.map(itemDaEntradaDaMemoria).join("")}</ul></details>`;
}

function linhaDoReprocessamentoDaMemoria(
  persona: string,
  { demanda_id, resultado, motivo, em }: ListaDeReprocessamentosDaMemoria[number],
): string {
  const [rotulo, classe] = RESULTADO_DO_REPROCESSAMENTO[resultado];
  return `<tr><td>${instanteDaMemoria(em)}</td><td>${escapar(persona)}</td><td><span class="pill ${classe}">${rotulo}</span></td><td>${linkParaDemanda(demanda_id)}</td><td>${escapar(motivo ?? "")}</td></tr>`;
}

function reprocessamentosDaMemoria(persona: string, reprocessamentos: ListaDeReprocessamentosDaMemoria): string {
  if (reprocessamentos.length === 0) return '<p class="muted">Nenhum reprocessamento.</p>';
  return `<div class="rola"><table class="tabela tabela-reprocessamentos"><thead><tr><th>Quando</th><th>Persona</th><th>Resultado</th><th>Demanda</th><th>Motivo da falha</th></tr></thead><tbody>${reprocessamentos.map((reprocessamento) => linhaDoReprocessamentoDaMemoria(persona, reprocessamento)).join("")}</tbody></table></div>`;
}

/** A seção Memória de `/personas/:id`: arquivos, editor com histórico, arquivo novo, entradas e reprocessamentos. */
export function secaoDaMemoria(estado: EstadoDaMemoria): string {
  return `<div class="titulo-secao"><h2>Memória</h2></div>${listaDeArquivosDaMemoria(estado.arquivos)}${editorDoArquivoDaMemoria(estado.aberto)}
  <div class="titulo-secao"><h2>Novo arquivo</h2></div>${formularioDeNovoArquivoDaMemoria(estado.novo)}
  <div class="titulo-secao"><h2>Entradas pendentes</h2></div>${entradasDaMemoria(estado.entradas)}
  <div class="titulo-secao"><h2>Reprocessamentos</h2></div>${reprocessamentosDaMemoria(estado.persona, estado.reprocessamentos)}`;
}
