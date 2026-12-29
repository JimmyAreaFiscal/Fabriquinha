/**
 * Personas (MELHORIAS §9) como funções puras: a lista à esquerda e, à direita, o detalhe da persona escolhida ou o
 * formulário de criar e editar. O detalhe e as abas ficam em detalhe-da-persona.ts; o DOM e a rede, em personas-montar.ts.
 */
import type { Modelo, Persona } from "../../../../modulos/sessoes/publico.ts";
import { diaMes, escapar } from "../../apresentacao/render.ts";
import { rostoDaPersona } from "../../apresentacao/rosto_da_persona.ts";
import { seletorDeModelo } from "../../apresentacao/seletor_de_modelo.ts";
import { EFFORTS, type Erros, idDe, marca } from "../configuracao/configuracao.ts";
import { type DadosDaPersona, detalheDaPersona, type AbaDaPersona } from "./detalhe-da-persona.ts";

export type SituacaoDasPersonas = "ativas" | "deletadas";

const CAMPOS_DO_RASCUNHO = [
  "nome",
  "papel",
  "autor_nome",
  "autor_email",
  "prompt_base",
  "modelo_provedor",
  "modelo_nome",
  "effort",
] as const;

/** O que o formulário tem: um texto por campo, com o modelo em provedor e nome. */
type RascunhoDaPersona = Record<(typeof CAMPOS_DO_RASCUNHO)[number], string>;

export const RASCUNHO_VAZIO: RascunhoDaPersona = {
  nome: "",
  papel: "",
  autor_nome: "",
  autor_email: "",
  prompt_base: "",
  modelo_provedor: "",
  modelo_nome: "",
  effort: "medium",
};

/** O formulário de edição começa com os valores gravados da persona. */
export const rascunhoDaPersona = (persona: Persona): RascunhoDaPersona => ({
  nome: persona.nome,
  papel: persona.papel,
  autor_nome: persona.autor_git.nome,
  autor_email: persona.autor_git.email,
  prompt_base: persona.prompt_base,
  modelo_provedor: persona.modelo.provedor,
  modelo_nome: persona.modelo.nome,
  effort: persona.effort,
});

/** Lê os campos do formulário (um `FormData`), na ordem do rascunho. */
export const rascunhoDoFormulario = (dados: Pick<FormData, "get">): RascunhoDaPersona =>
  Object.fromEntries(
    CAMPOS_DO_RASCUNHO.map((campo) => [campo, (dados.get(campo) as string | null) ?? ""]),
  ) as RascunhoDaPersona;

/** O corpo da API: o modelo vira `{ provedor, nome }` e o autor Git vai aninhado. */
export function corpoDaPersona(rascunho: RascunhoDaPersona) {
  return {
    nome: rascunho.nome,
    papel: rascunho.papel,
    autor_git: { nome: rascunho.autor_nome, email: rascunho.autor_email },
    prompt_base: rascunho.prompt_base,
    modelo: { provedor: rascunho.modelo_provedor, nome: rascunho.modelo_nome },
    effort: rascunho.effort,
  };
}

interface OpcoesDoFormulario {
  rascunho: RascunhoDaPersona;
  erros: Erros;
  /** A persona em edição; sem ela, o formulário cadastra uma nova. */
  editando?: Persona;
}

/** O que o painel à direita mostra: o detalhe da persona escolhida, numa aba, ou o formulário. */
export type PainelDePersonas =
  { modo: "detalhe"; dados: DadosDaPersona; aba: AbaDaPersona } | ({ modo: "formulario" } & OpcoesDoFormulario);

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

const mensagemDoModelo = (erros: Erros): string | undefined =>
  [...erros]
    .filter(([caminho]) => caminho === "modelo" || caminho.startsWith("modelo."))
    .flatMap(([, mensagens]) => mensagens)
    .join("; ") || undefined;

function formularioDePersona(
  { rascunho, erros, editando }: OpcoesDoFormulario,
  modelos: readonly Modelo[] | undefined,
): string {
  const prompt = marca(erros, "prompt_base");
  const effort = marca(erros, "effort");
  const opcoesDeEffort = EFFORTS.map(
    (nivel) => `<option value="${nivel}"${nivel === rascunho.effort ? " selected" : ""}>${nivel}</option>`,
  );
  const titulo = editando ? `Editar ${escapar(editando.nome)}` : "Nova persona";
  return `<section class="painel-da-persona superficie" aria-labelledby="titulo-do-formulario-da-persona">
    <form class="form formulario-da-persona" data-persona novalidate>
      <h2 id="titulo-do-formulario-da-persona">${titulo}</h2>
      <div class="grade">
        ${campoDeTexto(erros, "nome", "nome", "Nome", rascunho.nome, editando ? " readonly" : "")}
        ${campoDeTexto(erros, "papel", "papel", "Papel", rascunho.papel)}
        ${campoDeTexto(erros, "autor_git.nome", "autor_nome", "Autor Git · nome", rascunho.autor_nome)}
        ${campoDeTexto(erros, "autor_git.email", "autor_email", "Autor Git · e-mail", rascunho.autor_email)}
        ${seletorDeModelo({ modelos, escolhido: { provedor: rascunho.modelo_provedor, nome: rascunho.modelo_nome }, mensagem: mensagemDoModelo(erros) })}
        <div class="campo${effort.classe}"><label for="${idDe("effort")}">Effort</label><select id="${idDe("effort")}" name="effort"${effort.aria}>${opcoesDeEffort.join("")}</select>${effort.msg}</div>
        <div class="campo largo${prompt.classe}"><label for="${idDe("prompt_base")}">Prompt base</label><textarea id="${idDe("prompt_base")}" name="prompt_base" rows="6"${prompt.aria}>${escapar(rascunho.prompt_base)}</textarea>${prompt.msg}</div>
      </div>
      <div class="rodape-form"><button type="button" class="btn" data-cancelar>Cancelar</button><button type="submit" class="btn btn-primario"${modelos === undefined ? " disabled" : ""}>${editando ? "Salvar persona" : "Cadastrar persona"}</button></div>
    </form>
  </section>`;
}

function itemDaLista(persona: Persona, escolhida: number | undefined): string {
  const atual = persona.id === escolhida ? ' aria-current="true"' : "";
  const segundaLinha =
    persona.deletada_em === undefined
      ? `<span class="papel-do-item" title="${escapar(persona.papel)}">${escapar(persona.papel)}</span>`
      : `<span class="papel-do-item">Deletada em ${diaMes(persona.deletada_em)}</span>`;
  return `<li><a class="item-da-persona" href="/personas/${String(persona.id)}"${atual}>${rostoDaPersona(persona.id, persona.nome, "na-lista")}<span class="identificacao-do-item"><span class="nome-do-item">${escapar(persona.nome)}</span>${segundaLinha}</span></a></li>`;
}

/** A persona marcada na lista: a do detalhe, a que se edita ou, ao cadastrar uma nova, nenhuma. */
function personaEscolhida(painelEscolhido: PainelDePersonas | undefined): number | undefined {
  if (painelEscolhido?.modo === "detalhe") return painelEscolhido.dados.persona.id;
  return painelEscolhido?.editando?.id;
}

function conteudoDoPainel(
  painelEscolhido: PainelDePersonas | undefined,
  modelos: readonly Modelo[] | undefined,
): string {
  if (painelEscolhido === undefined) return "";
  if (painelEscolhido.modo === "detalhe") return detalheDaPersona(painelEscolhido.dados, painelEscolhido.aba);
  return formularioDePersona(painelEscolhido, modelos);
}

const TELA_DA_SITUACAO = {
  ativas: {
    titulo: "Personas",
    listaVazia: "Nenhuma persona cadastrada.",
    outraLista: '<a class="btn" href="/personas?situacao=deletadas">Ver Personas Deletadas</a>',
  },
  deletadas: {
    titulo: "Personas deletadas",
    listaVazia: "Nenhuma persona deletada.",
    outraLista: '<a class="btn" href="/personas">Ver Personas Ativas</a>',
  },
} as const;

/** As páginas `/personas` e `/personas/:id`: as personas à esquerda e o painel à direita; sem `modelos`, o formulário não salva. */
export function paginaDePersonas(
  personas: readonly Persona[],
  painelEscolhido: PainelDePersonas | undefined,
  modelos: readonly Modelo[] | undefined,
  situacao: SituacaoDasPersonas = "ativas",
): string {
  const escolhida = personaEscolhida(painelEscolhido);
  const { titulo, listaVazia, outraLista } = TELA_DA_SITUACAO[situacao];
  const listaDePersonas =
    personas.length > 0
      ? `<ul class="lista-de-personas" aria-label="Personas">${personas.map((persona) => itemDaLista(persona, escolhida)).join("")}</ul>`
      : `<p class="muted lista-de-personas">${listaVazia}</p>`;
  return `<div class="cabeca-pagina cabeca-de-personas"><div class="titulo-de-personas"><h1>${titulo}</h1><p class="muted">Quem trabalha nas demandas, com o que sabe e como se sai</p></div><span class="acoes">${outraLista}<button type="button" class="btn btn-primario" data-nova-persona>Nova persona</button></span></div>
  <div class="personas">${listaDePersonas}${conteudoDoPainel(painelEscolhido, modelos)}</div>`;
}
