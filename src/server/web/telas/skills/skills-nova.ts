/**
 * O painel "Nova skill" de /skills como funções puras: escrever o `SKILL.md` aqui, instalar por Git ou por uma pasta do
 * host. Os três formulários ficam no painel e o controle segmentado mostra um; o DOM e a rede ficam em skills-montar.ts.
 */
import { escapar } from "../../apresentacao/render.ts";
import { mensagemDeErro } from "./skills.ts";

type ModoDaNovaSkill = "conteudo" | "git" | "pasta";

interface ValoresDaInstalacaoPorGit {
  url: string;
  ref: string;
  caminho: string;
}

const INSTALACAO_POR_GIT_EM_BRANCO: ValoresDaInstalacaoPorGit = { url: "", ref: "", caminho: "" };
const SKILL_MD_MODELO = "---\nname: \ndescription: \n---\n";

const MODOS: readonly (readonly [ModoDaNovaSkill, string])[] = [
  ["conteudo", "Escrever aqui"],
  ["git", "Do Git"],
  ["pasta", "De uma pasta"],
];

const botoesDoRodape = (rotuloDoEnvio: string): string =>
  `<button type="button" class="btn" data-cancelar-nova>Cancelar</button><button type="submit" class="btn btn-primario">${rotuloDoEnvio}</button>`;

function campoDeTexto(id: string, rotulo: string, campo: string, valorInicial: string, exemplo: string): string {
  return `<div class="skills-campo"><label for="${id}">${rotulo}</label><input id="${id}" class="mono" data-campo="${campo}" value="${escapar(valorInicial)}" placeholder="${exemplo}"></div>`;
}

function formularioDeInstalacao(tipo: "git" | "pasta", titulo: string, campos: string, erro?: string): string {
  return `<form class="skills-instalacao" data-secao="${tipo}" data-instalar="${tipo}" aria-label="${titulo}" novalidate>${campos}<div class="skills-rodape">${mensagemDeErro(erro)}${botoesDoRodape("Instalar")}</div></form>`;
}

export function instalacaoPorGit(valores: ValoresDaInstalacaoPorGit, erro?: string): string {
  const campos = [
    campoDeTexto("git-url", "URL", "url", valores.url, "https://github.com/org/repo.git"),
    campoDeTexto("git-ref", "Ref", "ref", valores.ref, "main"),
    campoDeTexto("git-caminho", "Caminho", "caminho", valores.caminho, "skills/revisao-sql"),
  ];
  return formularioDeInstalacao("git", "Instalar por Git", campos.join(""), erro);
}

export function instalacaoPorPasta(caminho: string, erro?: string): string {
  const campo = campoDeTexto(
    "pasta-caminho",
    "Caminho da pasta no host",
    "caminho",
    caminho,
    "/home/usuario/skills/estilo-da-casa",
  );
  return formularioDeInstalacao("pasta", "Instalar por pasta", campo, erro);
}

/** O `SKILL.md` da skill nova, a partir do modelo; o erro da API fica ao lado dos botões sem perder o texto. */
export function editorDaNovaSkill(conteudo: string, erro?: string): string {
  return `<form class="skills-editor" data-secao="conteudo" data-editor="nova" novalidate><label for="skills-md-da-nova">SKILL.md · salvar cria a versão 1</label><textarea id="skills-md-da-nova" data-campo="conteudo" rows="20" spellcheck="false">${escapar(conteudo)}</textarea><div class="skills-rodape">${mensagemDeErro(erro)}${botoesDoRodape("Criar skill")}</div></form>`;
}

/** A coluna da direita ao pedir "+ Nova skill": o segmentado dos três jeitos e um formulário por jeito. */
export function painelDaNovaSkill(): string {
  const formularios: Record<ModoDaNovaSkill, string> = {
    conteudo: editorDaNovaSkill(SKILL_MD_MODELO),
    git: instalacaoPorGit(INSTALACAO_POR_GIT_EM_BRANCO),
    pasta: instalacaoPorPasta(""),
  };
  const botoes = MODOS.map(
    ([modo, rotulo]) =>
      `<button type="button" role="tab" id="skills-modo-${modo}" aria-controls="skills-painel-${modo}" aria-selected="${String(modo === "conteudo")}" data-modo="${modo}">${rotulo}</button>`,
  );
  const paineis = MODOS.map(
    ([modo]) =>
      `<div role="tabpanel" id="skills-painel-${modo}" aria-labelledby="skills-modo-${modo}" data-painel-da-nova="${modo}"${modo === "conteudo" ? "" : " hidden"}>${formularios[modo]}</div>`,
  );
  return `<section class="skills-detalhe" data-secao="detalhe" aria-label="Nova skill"><header class="skills-detalhe-cabeca"><div class="skills-identidade"><h2>Nova skill</h2><p class="skills-descricao">Escreva o SKILL.md aqui ou instale uma skill de um repositório Git ou de uma pasta do host.</p></div></header><div class="segmentado skills-modos" role="tablist" aria-label="Como trazer a skill">${botoes.join("")}</div>${paineis.join("")}</section>`;
}
