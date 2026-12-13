/**
 * Configuração SDLC do projeto no DOM: lê a API, desenha com as funções puras de sdlc.ts, Adicionar e Remover sem
 * rede, Salvar com os erros do 422 ao lado dos campos. Os testes de ponta a ponta (e2e/) o exercitam no navegador.
 */
import type { Parametros } from "../../compartilhado/caminhos.ts";
import type { ConfiguracaoSdlcDoProjeto } from "../../../system/api/contrato/sdlc.ts";
import type { SkillDoCatalogo } from "../../../system/api/contrato/skills.ts";
import { etapasDoSdlc } from "../../apresentacao/etapas.ts";
import { api, ErroDaApi, mostrarErro } from "../../dom.ts";
import { colunasDaGrade } from "../skills/skills.ts";
import {
  adicionar,
  CAMPOS_DO_PROJETO,
  corpoDoAjusteDeSkills,
  doProjeto,
  type Estado,
  errosDoServidor,
  estadoInicial,
  formulario,
  GRUPOS,
  type GrupoDeLista,
  type Linha,
  paraProjeto,
  remover,
  skillsPorEtapa,
  type SkillsDoProjetoPorEtapa,
  vazio,
} from "./sdlc.ts";

const valor = (raiz: ParentNode, campo: string): string =>
  raiz.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-campo="${campo}"]`)?.value ?? "";

/** O que o formulário tem agora, em texto. */
function ler(form: HTMLFormElement): Estado {
  const linhas = (grupo: string, campos: readonly string[]): Linha[] =>
    [...form.querySelectorAll(`[data-grupo="${grupo}"] [data-linha]`)].map((linha) =>
      Object.fromEntries(campos.map((c) => [c, valor(linha, c)])),
    );
  const projeto = Object.fromEntries(CAMPOS_DO_PROJETO.map((c) => [c, valor(form, c)])) as Pick<
    Estado,
    (typeof CAMPOS_DO_PROJETO)[number]
  >;
  const listas = Object.fromEntries(
    GRUPOS.map((g) => [
      g.chave,
      linhas(
        g.chave,
        g.campos.map(([c]) => c),
      ),
    ]),
  ) as Record<GrupoDeLista, Linha[]>;
  return { ...projeto, ...listas };
}

export async function montarSdlc(main: HTMLElement, params: Parametros, signal: AbortSignal): Promise<void> {
  const nome = params.projeto ?? "";
  const { configurada, configuracao, cursor_commit_humano } = await api<ConfiguracaoSdlcDoProjeto>(
    `/api/projetos/${encodeURIComponent(nome)}/configuracao-sdlc`,
    { signal },
  );
  const rascunho = doProjeto(configuracao, cursor_commit_humano);
  const caminhoDasSkills = `/api/projects/${encodeURIComponent(nome)}/skills`;
  const [catalogo, skillsDoProjeto] = await Promise.all([
    api<SkillDoCatalogo[]>("/api/skills", { signal }),
    api<{ etapas: SkillsDoProjetoPorEtapa }>(caminhoDasSkills, { signal }),
  ]);
  const skills = catalogo.map(({ nome: skill, origem }) => ({ nome: skill, embutida: origem.tipo === "embutida" }));
  const etapas = colunasDaGrade(etapasDoSdlc().etapas);
  const secaoDeSkills = document.createElement("div");
  secaoDeSkills.innerHTML = skillsPorEtapa(skills, etapas, skillsDoProjeto.etapas);
  secaoDeSkills.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const form = secaoDeSkills.querySelector<HTMLFormElement>("[data-skills-projeto]");
    if (!form) return;
    const marcas = [...form.querySelectorAll<HTMLInputElement>("input[data-skill]:not(:disabled)")].map((caixa) => ({
      skill: caixa.dataset.skill ?? "",
      etapa: caixa.dataset.etapa ?? "",
      marcada: caixa.checked,
      herdada: caixa.dataset.herdada === "true",
    }));
    api<{ etapas: SkillsDoProjetoPorEtapa }>(caminhoDasSkills, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpoDoAjusteDeSkills(etapas, marcas)),
    })
      .then((r) => {
        if (!signal.aborted) secaoDeSkills.innerHTML = skillsPorEtapa(skills, etapas, r.etapas, { salvo: true });
      })
      .catch((error_: unknown) => {
        if (signal.aborted) return;
        if (!(error_ instanceof ErroDaApi) || error_.status === 401) {
          mostrarErro(error_);
          return;
        }
        form.querySelector(".falha")?.remove();
        const falha = document.createElement("span");
        falha.className = "msg-erro falha";
        falha.setAttribute("role", "alert");
        falha.textContent = error_.message;
        form.querySelector(".rodape-form")?.prepend(falha);
      });
  });

  const desenhar = (
    estado: Estado,
    erros = new Map<string, string[]>(),
    extra: { falha?: string; salvo?: boolean } = {},
  ) => {
    main.innerHTML = formulario(nome, estado, { erros, ...extra });
    main.append(secaoDeSkills);
    const form = main.querySelector<HTMLFormElement>("[data-sdlc]");
    if (!form) return;
    form.addEventListener("click", (evento) => {
      const alvo = evento.target instanceof Element ? evento.target : null;
      const chave = alvo?.closest<HTMLElement>("[data-adicionar]")?.dataset.adicionar as GrupoDeLista | undefined;
      const linha = alvo?.closest("[data-remover]")?.closest("[data-linha]");
      if (chave) {
        desenhar(adicionar(ler(form), chave), erros);
      } else if (linha) {
        const secao = linha.closest<HTMLElement>("[data-grupo]");
        const indice = [...(secao?.querySelectorAll("[data-linha]") ?? [])].indexOf(linha);
        desenhar(remover(ler(form), secao?.dataset.grupo as GrupoDeLista, indice));
      }
    });
    form.addEventListener("submit", (evento) => {
      evento.preventDefault();
      const lido = ler(form);
      const corpo = paraProjeto(lido, nome);
      const botao = form.querySelector<HTMLButtonElement>('[type="submit"]');
      if (botao) botao.disabled = true;
      api<ConfiguracaoSdlcDoProjeto>(`/api/projetos/${encodeURIComponent(nome)}/configuracao-sdlc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      })
        .then((r) => {
          if (!signal.aborted) desenhar(doProjeto(r.configuracao), undefined, { salvo: true });
        })
        .catch((error_: unknown) => {
          if (signal.aborted) return;
          if (error_ instanceof ErroDaApi && error_.status === 422) desenhar(lido, errosDoServidor(error_.message));
          else if (error_ instanceof ErroDaApi && error_.status !== 401)
            desenhar(lido, undefined, { falha: error_.message });
          else {
            mostrarErro(error_);
            desenhar(lido);
          }
        });
    });
  };

  if (configurada) {
    desenhar(rascunho);
    return;
  }
  main.innerHTML = vazio(nome);
  main.append(secaoDeSkills);
  main.querySelector("[data-criar]")?.addEventListener("click", () => {
    desenhar(estadoInicial(rascunho));
  });
}
