/**
 * Aba Etapas e agentes do projeto no DOM: lê a API, desenha com as funções puras de sdlc.ts, abre o ajuste das skills
 * de uma etapa por vez, e no formulário da configuração SDLC faz Adicionar e Remover sem rede e Salvar com os erros do
 * 422 ao lado dos campos. Os testes de ponta a ponta (e2e/) a exercitam no navegador.
 */
import type { Persona } from "../../../../modulos/sessoes/publico.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import type { ConfiguracaoSdlcDoProjeto } from "../../../system/api/contrato/sdlc.ts";
import type { SkillDoCatalogo } from "../../../system/api/contrato/skills.ts";
import { etapasDoSdlc } from "../../apresentacao/etapas.ts";
import { api, ErroDaApi, mostrarErro } from "../../dom.ts";
import { lerMesCorrenteDoProjeto } from "../projeto/projeto-montar.ts";
import { colunasDaGrade } from "../skills/skills.ts";
import {
  adicionar,
  agentesDasEtapas,
  CAMPOS_DO_PROJETO,
  corpoDoAjusteDeSkills,
  doProjeto,
  type Estado,
  errosDoServidor,
  estadoInicial,
  etapasEAgentes,
  formulario,
  GRUPOS,
  type GrupoDeLista,
  type Linha,
  paginaDeEtapas,
  paraProjeto,
  remover,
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

/** A falha do servidor no rodapé de quem salvou, no lugar da anterior. */
function mostrarFalhaAoSalvar(onde: Element, mensagem: string): void {
  onde.querySelector(".falha")?.remove();
  const falha = document.createElement("span");
  falha.className = "msg-erro falha";
  falha.setAttribute("role", "alert");
  falha.textContent = mensagem;
  onde.prepend(falha);
}

interface DadosDasEtapas {
  nome: string;
  configuracao: ConfiguracaoSdlcDoProjeto["configuracao"];
  catalogo: readonly SkillDoCatalogo[];
  personas: readonly Persona[];
  skillsDoProjeto: SkillsDoProjetoPorEtapa;
}

/** As etapas com quem as faz e as skills; o Ajustar abre uma etapa por vez, e fechar descarta o que não foi salvo. */
function montarEtapasEAgentes(lugar: HTMLElement, dadosDasEtapas: DadosDasEtapas, signal: AbortSignal): void {
  const caminhoDasSkills = `/api/projects/${encodeURIComponent(dadosDasEtapas.nome)}/skills`;
  const skills = dadosDasEtapas.catalogo.map(({ nome, origem }) => ({ nome, embutida: origem.tipo === "embutida" }));
  const etapas = colunasDaGrade(etapasDoSdlc().etapas);
  const agentes = agentesDasEtapas(etapas, dadosDasEtapas.configuracao.etapas, dadosDasEtapas.personas);
  let skillsDoProjeto = dadosDasEtapas.skillsDoProjeto;
  const desenhar = (opcoes: { aberta?: string; salvo?: boolean } = {}) => {
    lugar.innerHTML = etapasEAgentes(agentes, skills, skillsDoProjeto, opcoes);
  };
  lugar.addEventListener(
    "click",
    (evento) => {
      const botao = evento.target instanceof Element ? evento.target.closest<HTMLElement>("[data-ajustar]") : null;
      if (!botao) return;
      const etapa = botao.dataset.ajustar ?? "";
      desenhar({ aberta: botao.getAttribute("aria-expanded") === "true" ? undefined : etapa });
      lugar.querySelector<HTMLElement>(`[data-ajustar="${etapa}"]`)?.focus();
    },
    { signal },
  );
  lugar.addEventListener(
    "submit",
    (evento) => {
      evento.preventDefault();
      const form = evento.target as HTMLFormElement;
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
        .then((skillsSalvas) => {
          if (signal.aborted) return;
          skillsDoProjeto = skillsSalvas.etapas;
          desenhar({ salvo: true });
        })
        .catch((error_: unknown) => {
          if (signal.aborted) return;
          if (!(error_ instanceof ErroDaApi) || error_.status === 401) {
            mostrarErro(error_);
            return;
          }
          const ajusteAberto = form.querySelector(".ajuste-da-etapa:not([hidden])");
          if (ajusteAberto) mostrarFalhaAoSalvar(ajusteAberto, error_.message);
        });
    },
    { signal },
  );
  desenhar();
}

/** O formulário da configuração SDLC; sem configuração gravada, a mensagem e o botão que o abre. */
function montarConfiguracaoSdlc(
  lugar: HTMLElement,
  nome: string,
  { configurada, configuracao, cursor_commit_humano }: ConfiguracaoSdlcDoProjeto,
  signal: AbortSignal,
): void {
  const rascunho = doProjeto(configuracao, cursor_commit_humano);
  const desenhar = (
    estado: Estado,
    erros = new Map<string, string[]>(),
    extra: { falha?: string; salvo?: boolean } = {},
  ) => {
    lugar.innerHTML = formulario(estado, { erros, ...extra });
    const form = lugar.querySelector<HTMLFormElement>("[data-sdlc]");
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
  lugar.innerHTML = vazio(nome);
  lugar.querySelector("[data-criar]")?.addEventListener("click", () => {
    desenhar(estadoInicial(rascunho));
  });
}

/** A página `/projects/:projeto/sdlc`, a aba Etapas e agentes. */
export async function montarSdlc(main: HTMLElement, params: Parametros, signal: AbortSignal): Promise<void> {
  const nome = params.projeto ?? "";
  const [sdlc, catalogo, personas, skillsDoProjeto, mes] = await Promise.all([
    api<ConfiguracaoSdlcDoProjeto>(`/api/projetos/${encodeURIComponent(nome)}/configuracao-sdlc`, { signal }),
    api<SkillDoCatalogo[]>("/api/skills", { signal }),
    api<Persona[]>("/api/personas", { signal }),
    api<{ etapas: SkillsDoProjetoPorEtapa }>(`/api/projects/${encodeURIComponent(nome)}/skills`, { signal }),
    lerMesCorrenteDoProjeto(nome, signal),
  ]);
  main.innerHTML = paginaDeEtapas(nome, mes);
  const lugarDasEtapas = main.querySelector<HTMLElement>("[data-etapas-e-agentes]");
  const lugarDaConfiguracao = main.querySelector<HTMLElement>("[data-configuracao-sdlc]");
  if (!lugarDasEtapas || !lugarDaConfiguracao) return;
  montarEtapasEAgentes(
    lugarDasEtapas,
    { nome, configuracao: sdlc.configuracao, catalogo, personas, skillsDoProjeto: skillsDoProjeto.etapas },
    signal,
  );
  montarConfiguracaoSdlc(lugarDaConfiguracao, nome, sdlc, signal);
}
