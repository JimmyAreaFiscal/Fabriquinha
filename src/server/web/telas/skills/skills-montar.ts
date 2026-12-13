/**
 * Página /skills no DOM: lê as rotas /api/skills, desenha com as funções puras de skills.ts e skills-nova.ts, troca só
 * a coluna que mudou (sem recarregar) e mostra o texto de erro da API ao lado do formulário, sem perder o digitado. Os
 * testes de ponta a ponta (e2e/) a exercitam no navegador.
 */
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { etapasDoSdlc } from "../../apresentacao/etapas.ts";
import { api, ErroDaApi, mostrarErro } from "../../dom.ts";
import {
  type AbaDaSkill,
  catalogoDeSkills,
  corpoDaAtribuicaoDaSkill,
  detalheDaSkill,
  detalheSemSkill,
  etapasComRotulo,
  colunasDaGrade,
  type FiltroDeOrigem,
  janelaDeAtribuicao,
  type Skill,
  type SkillsPorEtapa,
  type VersaoDaSkill,
} from "./skills.ts";
import { editorDaNovaSkill, instalacaoPorGit, instalacaoPorPasta, painelDaNovaSkill } from "./skills-nova.ts";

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

interface EstadoDaTela {
  skills: readonly Skill[];
  atribuicoes: SkillsPorEtapa;
  filtro: FiltroDeOrigem;
  escolhida: string | null;
  aba: AbaDaSkill;
  versoes: readonly VersaoDaSkill[];
  edicao?: { conteudo: string; erro?: string };
  aviso?: string;
}

export async function montarSkills(main: HTMLElement, _params: Parametros, signal: AbortSignal): Promise<void> {
  const [skillsIniciais, globais] = await Promise.all([
    api<Skill[]>("/api/skills", { signal }),
    api<{ etapas: SkillsPorEtapa }>("/api/skills/atribuicoes", { signal }),
  ]);
  const etapasDoCatalogo = etapasDoSdlc().etapas;
  const etapasDaJanela = colunasDaGrade(etapasDoCatalogo);
  const etapasDoUso = etapasComRotulo(etapasDoCatalogo);
  if (signal.aborted) return;

  const tela: EstadoDaTela = {
    skills: skillsIniciais,
    atribuicoes: globais.etapas,
    filtro: "todas",
    escolhida: skillsIniciais[0]?.nome ?? null,
    aba: "conteudo",
    versoes: [],
  };
  main.innerHTML = `<div class="skills" data-skills>${catalogoDeSkills(tela.skills, tela.filtro, tela.escolhida)}${detalheSemSkill()}<dialog class="skills-janela" aria-label="Atribuir skill" data-janela-de-atribuicao></dialog></div>`;
  const raiz = main.querySelector<HTMLElement>("[data-skills]");
  const janela = main.querySelector<HTMLDialogElement>("[data-janela-de-atribuicao]");
  if (!raiz || !janela) return;

  const skillEscolhida = (): Skill | undefined => tela.skills.find(({ nome }) => nome === tela.escolhida);

  const trocarSecao = (secao: string, html: string): void => {
    const atual = raiz.querySelector(`[data-secao="${secao}"]`);
    if (atual) atual.outerHTML = html;
  };

  const desenharLista = (): void => {
    const rolagemDaLista = raiz.querySelector(".skills-lista")?.scrollTop ?? 0;
    trocarSecao("lista", catalogoDeSkills(tela.skills, tela.filtro, tela.escolhida));
    raiz.querySelector(".skills-lista")?.scrollTo({ top: rolagemDaLista });
  };

  const desenharDetalhe = (): void => {
    const skill = skillEscolhida();
    const { aba, versoes, atribuicoes, edicao, aviso } = tela;
    tela.aviso = undefined;
    trocarSecao(
      "detalhe",
      skill === undefined
        ? detalheSemSkill()
        : detalheDaSkill({ skill, aba, versoes, etapas: etapasDoUso, atribuicoes, edicao, aviso }),
    );
  };

  const lerVersoes = async (skill: Skill | undefined): Promise<VersaoDaSkill[]> =>
    skill?.origem.tipo === "conteudo" ? api<VersaoDaSkill[]>(`${caminhoDaSkill(skill.nome)}/versoes`, { signal }) : [];

  const escolherSkill = async (nome: string | null, aviso?: string): Promise<void> => {
    tela.escolhida = nome;
    const versoes = await lerVersoes(skillEscolhida());
    if (signal.aborted || tela.escolhida !== nome) return;
    tela.aba = "conteudo";
    tela.versoes = versoes;
    tela.edicao = undefined;
    tela.aviso = aviso;
    desenharLista();
    desenharDetalhe();
  };

  const recarregarCatalogo = async (): Promise<void> => {
    tela.skills = await api<Skill[]>("/api/skills", { signal });
  };

  const salvarVersao = async (formulario: HTMLFormElement): Promise<void> => {
    const conteudo = textoDoCampo(lerCampos(formulario), "conteudo");
    const nome = tela.escolhida ?? "";
    try {
      const salva = await api<VersaoDaSkill>(caminhoDaSkill(nome), comJson("PUT", { conteudo }));
      await recarregarCatalogo();
      await escolherSkill(nome, `Versão ${String(salva.versao)} salva.`);
    } catch (erro) {
      mostrarFalhaAoLadoDoFormulario(erro, (texto) => {
        tela.edicao = { conteudo, erro: texto };
        desenharDetalhe();
      });
    }
  };

  const criarSkill = async (formulario: HTMLFormElement): Promise<void> => {
    const conteudo = textoDoCampo(lerCampos(formulario), "conteudo");
    try {
      const criada = await api<Skill>("/api/skills", comJson("POST", { origem: { tipo: "conteudo", conteudo } }));
      await recarregarCatalogo();
      await escolherSkill(criada.nome, "Versão 1 salva.");
    } catch (erro) {
      mostrarFalhaAoLadoDoFormulario(erro, (texto) => {
        trocarSecao("conteudo", editorDaNovaSkill(conteudo, texto));
      });
    }
  };

  const instalarSkill = async (tipo: "git" | "pasta", formulario: HTMLFormElement): Promise<void> => {
    const campos = lerCampos(formulario);
    const caminho = textoDoCampo(campos, "caminho");
    const valoresGit = { url: textoDoCampo(campos, "url"), ref: textoDoCampo(campos, "ref"), caminho };
    const origem = tipo === "git" ? { tipo, ...valoresGit } : { tipo, caminho };
    try {
      const instalada = await api<Skill>("/api/skills", comJson("POST", { origem }));
      await recarregarCatalogo();
      await escolherSkill(instalada.nome, "Skill instalada.");
    } catch (erro) {
      mostrarFalhaAoLadoDoFormulario(erro, (texto) => {
        if (tipo === "git") trocarSecao("git", instalacaoPorGit(valoresGit, texto));
        else trocarSecao("pasta", instalacaoPorPasta(caminho, texto));
      });
    }
  };

  const abrirAtribuicao = (): void => {
    const skill = skillEscolhida();
    if (skill === undefined) return;
    janela.innerHTML = janelaDeAtribuicao(skill, etapasDaJanela, tela.atribuicoes);
    janela.showModal();
  };

  const salvarAtribuicao = async (formulario: HTMLFormElement): Promise<void> => {
    const skill = skillEscolhida();
    if (skill === undefined) return;
    const etapasMarcadas = [...formulario.querySelectorAll<HTMLInputElement>("[data-etapa]:checked")].map(
      (marca) => marca.dataset.etapa ?? "",
    );
    const corpo = corpoDaAtribuicaoDaSkill(etapasDaJanela, tela.atribuicoes, skill.nome, etapasMarcadas);
    try {
      const gravado = await api<{ etapas: SkillsPorEtapa }>("/api/skills/atribuicoes", comJson("PUT", corpo));
      tela.atribuicoes = gravado.etapas;
      tela.aviso = "Atribuição salva.";
      janela.close();
      desenharDetalhe();
      raiz.querySelector<HTMLElement>("[data-atribuir]")?.focus();
    } catch (erro) {
      mostrarFalhaAoLadoDoFormulario(erro, (texto) => {
        const marcadasNaJanela = { ...tela.atribuicoes, ...corpo.etapas };
        janela.innerHTML = janelaDeAtribuicao(skill, etapasDaJanela, marcadasNaJanela, texto);
      });
    }
  };

  const mostrarModoDaNovaSkill = (modo: string): void => {
    for (const botao of raiz.querySelectorAll<HTMLElement>("[data-modo]")) {
      botao.setAttribute("aria-selected", String(botao.dataset.modo === modo));
    }
    for (const painelDaNova of raiz.querySelectorAll<HTMLElement>("[data-painel-da-nova]")) {
      painelDaNova.hidden = painelDaNova.dataset.painelDaNova !== modo;
    }
  };

  const iniciarEdicao = (): void => {
    if (skillEscolhida()?.origem.tipo !== "conteudo") return;
    tela.aba = "conteudo";
    tela.edicao = { conteudo: tela.versoes.at(-1)?.conteudo ?? "" };
    desenharDetalhe();
    raiz.querySelector<HTMLTextAreaElement>("[data-editor] textarea")?.focus();
  };

  const tratarClique = (alvo: Element): void => {
    const nomeDaSkill = alvo.closest<HTMLElement>("[data-skill]")?.dataset.skill;
    const filtro = alvo.closest<HTMLElement>("[data-filtro]")?.dataset.filtro;
    const aba = alvo.closest<HTMLElement>("[data-aba]")?.dataset.aba;
    const modo = alvo.closest<HTMLElement>("[data-modo]")?.dataset.modo;
    if (nomeDaSkill !== undefined) escolherSkill(nomeDaSkill).catch(mostrarErro);
    else if (filtro !== undefined) {
      tela.filtro = filtro as FiltroDeOrigem;
      desenharLista();
    } else if (aba !== undefined) {
      tela.aba = aba as AbaDaSkill;
      tela.edicao = undefined;
      desenharDetalhe();
    } else if (modo !== undefined) mostrarModoDaNovaSkill(modo);
    else if (alvo.closest("[data-nova]")) trocarSecao("detalhe", painelDaNovaSkill());
    else if (alvo.closest("[data-editar]")) iniciarEdicao();
    else if (alvo.closest("[data-atribuir]")) abrirAtribuicao();
    else if (alvo.closest("[data-fechar-atribuicao]")) janela.close();
    else if (alvo.closest("[data-cancelar-edicao], [data-cancelar-nova]")) {
      tela.edicao = undefined;
      desenharDetalhe();
    }
  };

  raiz.addEventListener("click", (evento) => {
    if (evento.target instanceof Element) tratarClique(evento.target);
  });

  raiz.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const formulario = evento.target instanceof HTMLFormElement ? evento.target : null;
    if (!formulario) return;
    const tipoDaInstalacao = formulario.dataset.instalar;
    let trabalho = () => salvarAtribuicao(formulario);
    if (tipoDaInstalacao === "git" || tipoDaInstalacao === "pasta") {
      trabalho = () => instalarSkill(tipoDaInstalacao, formulario);
    } else if (formulario.dataset.editor === "nova") {
      trabalho = () => criarSkill(formulario);
    } else if (formulario.dataset.editor === "versao") {
      trabalho = () => salvarVersao(formulario);
    }
    bloquearBotaoEnquanto(formulario, trabalho).catch(mostrarErro);
  });

  await escolherSkill(tela.escolhida);
}
