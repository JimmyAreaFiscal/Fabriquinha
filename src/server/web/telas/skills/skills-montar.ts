/**
 * Página /skills no DOM: lê as rotas /api/skills, desenha com as funções puras de skills.ts, atualiza só a seção que
 * mudou (sem recarregar) e mostra o texto de erro da API ao lado do formulário, sem perder o digitado. Os testes de
 * ponta a ponta (e2e/) o exercitam no navegador.
 */
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { etapasDoSdlc } from "../../apresentacao/etapas.ts";
import { api, ErroDaApi, mostrarErro } from "../../dom.ts";
import {
  cabecalhoDaPagina,
  catalogoDeSkills,
  colunasDaGrade,
  corpoDasAtribuicoesGlobais,
  descricaoDoSkillMd,
  editorDeSkill,
  type EstadoDoEditor,
  gradeDoPadraoGlobal,
  INSTALACAO_POR_GIT_EM_BRANCO,
  instalacaoPorGit,
  instalacaoPorPasta,
  SKILL_MD_MODELO,
  type Skill,
  type SkillsPorEtapa,
  type VersaoDaSkill,
} from "./skills.ts";

const caminhoDaSkill = (nome: string): string => `/api/skills/${encodeURIComponent(nome)}`;

const comJson = (method: string, corpo: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(corpo),
});

const textoDoCampo = (campos: Record<string, string>, nome: string): string => campos[nome] ?? "";

function lerCampos(formulario: Element): Record<string, string> {
  return Object.fromEntries(
    [...formulario.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-campo]")].map((campo) => [
      campo.dataset.campo ?? "",
      campo.value,
    ]),
  );
}

function mostrarFalhaAoLadoDoFormulario(erro: unknown, desenharComTexto: (texto: string) => void): void {
  if (erro instanceof ErroDaApi && erro.status !== 401) desenharComTexto(erro.message);
  else mostrarErro(erro);
}

async function bloquearBotaoEnquanto(formulario: HTMLFormElement, trabalho: () => Promise<void>): Promise<void> {
  const botao = formulario.querySelector<HTMLButtonElement>('[type="submit"]');
  if (botao) botao.disabled = true;
  try {
    await trabalho();
  } finally {
    if (botao) botao.disabled = false;
  }
}

async function lerDescricoesDasSkillsDeConteudo(
  skills: readonly Skill[],
  signal: AbortSignal,
): Promise<Record<string, string>> {
  const pares = await Promise.all(
    skills
      .filter(({ origem }) => origem.tipo === "conteudo")
      .map(async ({ nome }) => {
        const versoes = await api<VersaoDaSkill[]>(`${caminhoDaSkill(nome)}/versoes`, { signal });
        return [nome, descricaoDoSkillMd(versoes.at(-1)?.conteudo ?? "")] as const;
      }),
  );
  return Object.fromEntries(pares);
}

export async function montarSkills(main: HTMLElement, _params: Parametros, signal: AbortSignal): Promise<void> {
  const [skillsIniciais, globais] = await Promise.all([
    api<Skill[]>("/api/skills", { signal }),
    api<{ etapas: SkillsPorEtapa }>("/api/skills/atribuicoes", { signal }),
  ]);
  let skills = skillsIniciais;
  let descricoes = await lerDescricoesDasSkillsDeConteudo(skills, signal);
  let atribuicoes = globais.etapas;
  let editor: EstadoDoEditor | undefined;
  const colunas = colunasDaGrade(etapasDoSdlc().etapas);
  if (signal.aborted) return;

  main.innerHTML = `<div data-skills>${cabecalhoDaPagina()}${catalogoDeSkills(skills, descricoes)}${editorDeSkill(undefined)}${instalacaoPorGit(INSTALACAO_POR_GIT_EM_BRANCO)}${instalacaoPorPasta("")}${gradeDoPadraoGlobal(skills, colunas, atribuicoes)}</div>`;
  const raiz = main.querySelector<HTMLElement>("[data-skills]");
  if (!raiz) return;

  const trocarSecao = (secao: string, html: string): void => {
    const atual = raiz.querySelector(`[data-secao="${secao}"]`);
    if (atual) atual.outerHTML = html;
  };

  const lerAtribuicoesMarcadasNaGrade = (): SkillsPorEtapa => {
    const marcadas = [...raiz.querySelectorAll<HTMLInputElement>("[data-grade] input:checked")].map((marca) => ({
      skill: marca.dataset.skill ?? "",
      etapa: marca.dataset.etapa ?? "",
    }));
    return corpoDasAtribuicoesGlobais(colunas, marcadas).etapas;
  };

  const abrirEditor = (estado: EstadoDoEditor | undefined): void => {
    editor = estado;
    trocarSecao("editor", editorDeSkill(estado));
  };

  const recarregarCatalogo = async (): Promise<void> => {
    const novoCatalogo = await api<Skill[]>("/api/skills", { signal });
    const novasDescricoes = await lerDescricoesDasSkillsDeConteudo(novoCatalogo, signal);
    if (signal.aborted) return;
    skills = novoCatalogo;
    descricoes = novasDescricoes;
    atribuicoes = lerAtribuicoesMarcadasNaGrade();
    trocarSecao("catalogo", catalogoDeSkills(skills, descricoes));
    trocarSecao("grade", gradeDoPadraoGlobal(skills, colunas, atribuicoes));
  };

  const editarSkill = async (nome: string): Promise<void> => {
    const versoes = await api<VersaoDaSkill[]>(`${caminhoDaSkill(nome)}/versoes`, { signal });
    abrirEditor({ nomeDaSkill: nome, conteudo: versoes.at(-1)?.conteudo ?? "", versoes });
  };

  const salvarEditor = async (formulario: HTMLFormElement): Promise<void> => {
    const conteudo = textoDoCampo(lerCampos(formulario), "conteudo");
    const nomeAnterior = editor?.nomeDaSkill ?? null;
    const versoesAnteriores = editor?.versoes ?? [];
    try {
      let nome = nomeAnterior;
      if (nome === null) {
        nome = (await api<Skill>("/api/skills", comJson("POST", { origem: { tipo: "conteudo", conteudo } }))).nome;
      } else {
        await api(caminhoDaSkill(nome), comJson("PUT", { conteudo }));
      }
      const versoes = await api<VersaoDaSkill[]>(`${caminhoDaSkill(nome)}/versoes`, { signal });
      abrirEditor({ nomeDaSkill: nome, conteudo, versoes, salvo: true });
      await recarregarCatalogo();
    } catch (erro) {
      mostrarFalhaAoLadoDoFormulario(erro, (texto) => {
        abrirEditor({ nomeDaSkill: nomeAnterior, conteudo, versoes: versoesAnteriores, erro: texto });
      });
    }
  };

  const instalarSkill = async (tipo: "git" | "pasta", formulario: HTMLFormElement): Promise<void> => {
    const campos = lerCampos(formulario);
    const caminho = textoDoCampo(campos, "caminho");
    const valoresGit = { url: textoDoCampo(campos, "url"), ref: textoDoCampo(campos, "ref"), caminho };
    const origem = tipo === "git" ? { tipo, ...valoresGit } : { tipo, caminho };
    const desenharFormulario = (valores: typeof valoresGit, erro?: string): void => {
      if (tipo === "git") trocarSecao("git", instalacaoPorGit(valores, erro));
      else trocarSecao("pasta", instalacaoPorPasta(valores.caminho, erro));
    };
    try {
      await api("/api/skills", comJson("POST", { origem }));
      desenharFormulario(INSTALACAO_POR_GIT_EM_BRANCO);
      await recarregarCatalogo();
    } catch (erro) {
      mostrarFalhaAoLadoDoFormulario(erro, (texto) => {
        desenharFormulario(valoresGit, texto);
      });
    }
  };

  const salvarPadraoGlobal = async (): Promise<void> => {
    const corpo = { etapas: lerAtribuicoesMarcadasNaGrade() };
    try {
      const gravado = await api<{ etapas: SkillsPorEtapa }>("/api/skills/atribuicoes", comJson("PUT", corpo));
      atribuicoes = gravado.etapas;
      trocarSecao("grade", gradeDoPadraoGlobal(skills, colunas, atribuicoes, { salvo: true }));
    } catch (erro) {
      atribuicoes = corpo.etapas;
      mostrarFalhaAoLadoDoFormulario(erro, (texto) => {
        trocarSecao("grade", gradeDoPadraoGlobal(skills, colunas, atribuicoes, { erro: texto }));
      });
    }
  };

  raiz.addEventListener("click", (evento) => {
    const alvo = evento.target instanceof Element ? evento.target : null;
    const nomeParaEditar = alvo?.closest<HTMLElement>("[data-editar]")?.dataset.editar;
    if (alvo?.closest("[data-nova]")) abrirEditor({ nomeDaSkill: null, conteudo: SKILL_MD_MODELO, versoes: [] });
    else if (nomeParaEditar !== undefined) editarSkill(nomeParaEditar).catch(mostrarErro);
    else if (alvo?.closest("[data-fechar-editor]")) abrirEditor(undefined);
  });

  raiz.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const formulario = evento.target instanceof HTMLFormElement ? evento.target : null;
    if (!formulario) return;
    const tipoDaInstalacao = formulario.dataset.instalar;
    let trabalho = salvarPadraoGlobal;
    if (tipoDaInstalacao === "git" || tipoDaInstalacao === "pasta") {
      trabalho = () => instalarSkill(tipoDaInstalacao, formulario);
    } else if (formulario.matches("[data-editor]")) {
      trabalho = () => salvarEditor(formulario);
    }
    bloquearBotaoEnquanto(formulario, trabalho).catch(mostrarErro);
  });
}
