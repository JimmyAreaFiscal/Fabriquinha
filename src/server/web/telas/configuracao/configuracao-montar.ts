/**
 * Configuração (F7 §4.4) no DOM: lê a API, desenha com as funções puras de configuracao.ts, lê os formulários e
 * mostra os erros do 422 ao lado dos campos. Os testes de ponta a ponta (e2e/) o exercitam no navegador.
 */
import type { Effort, Modelo } from "../../../../modulos/sessoes/publico.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import type { ListaDePastas } from "../../../system/api/contrato/pastas.ts";
import type {
  EstadoDaConfiguracao,
  EstadoDoAmbiente,
  ProjetoCadastrado,
} from "../../../system/api/contrato/configuracao.ts";
import { api, avisar, ErroDaApi, mostrarErro } from "../../dom.ts";
import { opcoesDeModelo } from "../../apresentacao/seletor_de_modelo.ts";
import {
  agendador,
  ambiente,
  confirmacaoDeEliminar,
  confirmacaoDeRemover,
  conteudoDasPastas,
  dialogoDePastas,
  type Erros,
  errosDasLinhasSemPersona,
  errosDoZod,
  etapasDoFormulario,
  formularioDeProjeto,
  menu,
  NOVO,
  pagina,
  type PersonaDaGrade,
  type ProjetoListado,
  projetoInexistente,
  rascunhoDe,
  type Rascunho,
  selecao,
} from "./configuracao.ts";

const postar = (corpo: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(corpo),
});

/** Os erros de campo do 422; qualquer outro erro vai para o aviso, e o formulário volta sem erro de campo. */
function errosDe(erro: unknown): Erros {
  if (erro instanceof ErroDaApi && erro.status === 422) return errosDoZod(erro.message);
  mostrarErro(erro);
  return new Map();
}

const valor = (raiz: ParentNode, seletor: string): string =>
  raiz.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(seletor)?.value ?? "";

const linhasPreenchidas = (raiz: ParentNode, seletor: string): string[] =>
  valor(raiz, seletor)
    .split("\n")
    .map((linha) => linha.trim())
    .filter(Boolean);

/** O que o formulário do agendador tem agora, no formato do F4 §3. */
const lerAgendador = (form: HTMLFormElement) => ({
  agendadorAtivo: form.querySelector<HTMLInputElement>('[name="agendadorAtivo"]')?.checked ?? false,
  intervaloMin: Number(valor(form, '[name="intervaloMin"]')),
  timeoutMin: Number(valor(form, '[name="timeoutMin"]')),
  ociosidadeMin: Number(valor(form, '[name="ociosidadeMin"]')),
});

/**
 * O que o formulário do projeto tem agora, no formato do F1 §3.3 sem a hospedagem nem os campos do fluxo legado, com o
 * persona e o effort de cada etapa; a etapa sem persona nem effort fica de fora.
 */
function lerProjeto(form: HTMLFormElement, hospedagem: Rascunho["hospedagem"]): Rascunho {
  const lerAlocacao = (caminho: string): Rascunho["auditor_automatico"] => {
    const persona = Number(valor(form, `[name="${caminho}.persona_id"]`));
    const effort = valor(form, `[name="${caminho}.effort"]`);
    const provedor = valor(form, `[name="${caminho}.modelo.provedor"]`);
    const nome = valor(form, `[name="${caminho}.modelo.nome"]`);
    return {
      ...(persona && { persona_id: persona }),
      ...(effort && { effort: effort as Effort }),
      ...(provedor && nome && { modelo: { provedor, nome } }),
    };
  };
  const configuracoes: Rascunho["configuracoes"] = {};
  for (const [etapa] of etapasDoFormulario()) {
    const alocacao = lerAlocacao(`configuracoes.${etapa}`);
    if (alocacao.persona_id || alocacao.effort || alocacao.modelo) configuracoes[etapa] = alocacao;
  }
  const arquivosDeDependencias = linhasPreenchidas(form, '[name="arquivos_de_dependencias"]');
  return {
    nome: valor(form, '[name="nome"]'),
    raiz_git: valor(form, '[name="raiz_git"]'),
    branch_base: valor(form, '[name="branch_base"]'),
    harness: valor(form, '[name="harness"]') as Rascunho["harness"],
    ...(arquivosDeDependencias.length > 0 && { arquivos_de_dependencias: arquivosDeDependencias }),
    ...(hospedagem && { hospedagem }),
    preparacao: [...form.querySelectorAll<HTMLInputElement>('[data-lista="preparacao"] input')].map((i) => i.value),
    instalacao: [...form.querySelectorAll<HTMLInputElement>('[data-lista="instalacao"] input')].map((i) => i.value),
    configuracoes,
    auditor_automatico: lerAlocacao("auditor_automatico"),
  };
}

/** O botão de enviar ocupado enquanto o servidor confere (o `git ls-remote` e o `gh` levam segundos). */
function ocupar(form: HTMLFormElement, texto: string): void {
  const botao = form.querySelector<HTMLButtonElement>('[type="submit"]');
  if (botao) {
    botao.disabled = true;
    botao.textContent = texto;
  }
}

function montarAgendador(
  main: HTMLElement,
  signal: AbortSignal,
  menuHtml: string,
  estado: EstadoDaConfiguracao,
  erros: Erros,
): void {
  main.innerHTML = pagina(menuHtml, agendador(estado, erros));
  const form = main.querySelector<HTMLFormElement>("[data-agendador]");
  form?.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const dados = lerAgendador(form);
    ocupar(form, "Salvando…");
    api("/api/configuracao", postar(dados))
      .then(() => montarConfiguracao(main, {}, signal))
      .catch((error_: unknown) => {
        if (!signal.aborted) montarAgendador(main, signal, menuHtml, { ...estado, ...dados }, errosDe(error_));
      });
  });
}

/** O que o formulário do Ambiente tem agora, no formato de `ConfiguracaoDoAmbiente`; a capacidade vazia é sem limite. */
const lerAmbiente = (form: HTMLFormElement): EstadoDoAmbiente["configuracao"] => {
  const capacidade = valor(form, '[name="capacidade_do_conjunto"]');
  return {
    tipo: valor(form, '[name="tipo"]') as EstadoDoAmbiente["configuracao"]["tipo"],
    memoria_maxima_mb: Number(valor(form, '[name="memoria_maxima_mb"]')),
    cpus: Number(valor(form, '[name="cpus"]')),
    capacidade_do_conjunto: capacidade === "" ? null : Number(capacidade),
    destinos_de_rede: linhasPreenchidas(form, '[name="destinos_de_rede"]'),
  };
};

/** O Ambiente: salvar grava o tipo e os limites; Eliminar pede confirmação e o 409 do alocado vai para o aviso. */
function montarAmbiente(
  main: HTMLElement,
  signal: AbortSignal,
  menuHtml: string,
  estado: EstadoDoAmbiente,
  erros: Erros,
): void {
  main.innerHTML = pagina(menuHtml, ambiente(estado, erros));
  const form = main.querySelector<HTMLFormElement>("[data-ambiente]");
  form?.addEventListener("submit", (evento) => {
    evento.preventDefault();
    const dados = lerAmbiente(form);
    ocupar(form, "Salvando…");
    api("/api/ambiente", postar(dados))
      .then(() => montarConfiguracao(main, {}, signal))
      .catch((error_: unknown) => {
        if (!signal.aborted)
          montarAmbiente(main, signal, menuHtml, { ...estado, configuracao: dados }, errosDe(error_));
      });
  });
  main.querySelector(".conjunto-ambiente")?.addEventListener("click", (evento) => {
    const id =
      evento.target instanceof Element
        ? evento.target.closest<HTMLElement>("[data-eliminar]")?.dataset.eliminar
        : undefined;
    if (id === undefined) return;
    main.querySelector("[data-dialogo-eliminar]")?.remove();
    main.querySelector(".painel-config")?.insertAdjacentHTML("beforeend", confirmacaoDeEliminar(id));
    const dialogo = main.querySelector<HTMLDialogElement>("[data-dialogo-eliminar]");
    dialogo?.showModal();
    dialogo?.querySelector("[data-confirmar-eliminar]")?.addEventListener("click", (clique) => {
      (clique.currentTarget as HTMLButtonElement).disabled = true;
      api(`/api/ambiente/${encodeURIComponent(id)}`, { method: "DELETE" })
        .then(() => {
          dialogo.close();
          return montarConfiguracao(main, {}, signal);
        })
        .catch((error_: unknown) => {
          dialogo.close();
          mostrarErro(error_);
        });
    });
  });
}

/** O diálogo de remover o projeto salvo: só o DELETE apaga; ao concluir, volta a `/config` com os avisos do disco. */
function montarRemocao(main: HTMLElement, signal: AbortSignal, salvo: ProjetoListado): void {
  main.querySelector(".painel-config")?.insertAdjacentHTML("beforeend", confirmacaoDeRemover(salvo.nome));
  const dialogo = main.querySelector<HTMLDialogElement>("[data-dialogo-remover]");
  main.querySelector("[data-remover-projeto]")?.addEventListener("click", () => dialogo?.showModal());
  dialogo?.querySelector("[data-confirmar-remover]")?.addEventListener("click", (evento) => {
    (evento.currentTarget as HTMLButtonElement).disabled = true;
    api<{ avisos: string[] }>(`/api/projetos/${encodeURIComponent(salvo.nome)}`, { method: "DELETE" })
      .then(async ({ avisos }) => {
        dialogo.close();
        history.replaceState(null, "", "/config");
        await montarConfiguracao(main, {}, signal);
        if (avisos.length > 0) avisar(avisos.join("; "));
      })
      .catch((error_: unknown) => {
        dialogo.close();
        mostrarErro(error_);
      });
  });
}

/**
 * O navegador de pastas da raiz Git: abre na pasta do campo (ou no home, se vazio ou inválido), entra e volta pelas
 * pastas, e Escolher preenche o campo com o caminho absoluto da pasta aberta.
 */
function montarNavegadorDePastas(main: HTMLElement, form: HTMLFormElement, signal: AbortSignal): void {
  main.querySelector(".painel-config")?.insertAdjacentHTML("beforeend", dialogoDePastas());
  const dialogo = main.querySelector<HTMLDialogElement>("[data-dialogo-pastas]");
  const conteudo = dialogo?.querySelector("[data-conteudo-pastas]");
  const erro = dialogo?.querySelector<HTMLElement>("[data-erro-pastas]");
  const campoDaRaizGit = form.querySelector<HTMLInputElement>('[name="raiz_git"]');
  if (!dialogo || !conteudo || !erro || !campoDaRaizGit) return;
  let pastaAberta = "";
  const abrirPasta = async (caminho: string): Promise<void> => {
    const consulta = caminho ? `?caminho=${encodeURIComponent(caminho)}` : "";
    const lista = await api<ListaDePastas>(`/api/pastas${consulta}`, { signal });
    pastaAberta = lista.caminho;
    erro.hidden = true;
    conteudo.innerHTML = conteudoDasPastas(lista);
  };
  main.querySelector("[data-abrir-pastas]")?.addEventListener("click", () => {
    abrirPasta(campoDaRaizGit.value.trim())
      .catch((error_: unknown) => {
        if (error_ instanceof ErroDaApi && error_.status === 422) return abrirPasta("");
        throw error_;
      })
      .then(() => {
        dialogo.showModal();
      })
      .catch(mostrarErro);
  });
  conteudo.addEventListener("click", (evento) => {
    const destino = evento.target instanceof Element ? evento.target.closest<HTMLElement>("[data-pasta]") : null;
    if (!destino?.dataset.pasta) return;
    abrirPasta(destino.dataset.pasta).catch((error_: unknown) => {
      erro.textContent = error_ instanceof Error ? error_.message : String(error_);
      erro.hidden = false;
    });
  });
  dialogo.querySelector("[data-escolher-pasta]")?.addEventListener("click", () => {
    campoDaRaizGit.value = pastaAberta;
    dialogo.close();
  });
}

function montarProjeto(
  main: HTMLElement,
  signal: AbortSignal,
  menuHtml: string,
  salvo: ProjetoCadastrado | undefined,
  ambienteEmMicrovm: boolean,
  personas: readonly PersonaDaGrade[],
  modelos: readonly Modelo[] | undefined,
): void {
  const rodaNoHost = ambienteEmMicrovm && salvo !== undefined && !salvo.arquivos_de_dependencias?.length;
  const inicial: Rascunho = salvo ? rascunhoDe(salvo) : NOVO;
  const desenhar = (p: Rascunho, erros: Erros, falha?: string): void => {
    main.innerHTML = pagina(
      menuHtml,
      formularioDeProjeto(p, { novo: !salvo, erros, rodaNoHost, falha, personas, modelos }),
    );
    const form = main.querySelector<HTMLFormElement>("[data-projeto]");
    if (!form) return;
    if (salvo) montarRemocao(main, signal, salvo);
    montarNavegadorDePastas(main, form, signal);
    form.addEventListener("change", (evento) => {
      const alvo = evento.target;
      if (!(alvo instanceof HTMLSelectElement)) return;
      alvo.classList.toggle("padrao", !alvo.value);
      if (!alvo.hasAttribute("data-provedor-do-modelo") || !modelos) return;
      const modelo = form.querySelector<HTMLSelectElement>(`select[name="${alvo.name.replace(/provedor$/, "nome")}"]`);
      if (!modelo) return;
      modelo.innerHTML = opcoesDeModelo(modelos, { provedor: alvo.value, nome: "" });
      modelo.disabled = alvo.value === "";
      modelo.classList.add("padrao");
    });
    form.addEventListener("click", (evento) => {
      const alvo = evento.target instanceof Element ? evento.target : null;
      const adicionar = alvo?.closest<HTMLElement>("[data-adicionar]")?.dataset.adicionar;
      const remover = alvo?.closest("[data-remover]")?.closest(".item-lista");
      if (alvo?.closest("[data-cancelar]")) {
        desenhar(inicial, new Map());
      } else if (adicionar === "preparacao" || adicionar === "instalacao") {
        const p = lerProjeto(form, inicial.hospedagem);
        desenhar({ ...p, [adicionar]: [...p[adicionar], ""] }, erros);
      } else if (remover) {
        remover.remove();
        desenhar(lerProjeto(form, inicial.hospedagem), new Map());
      }
    });
    form.addEventListener("submit", (evento) => {
      evento.preventDefault();
      const p = lerProjeto(form, inicial.hospedagem);
      const errosDePersona = errosDasLinhasSemPersona(p, personas);
      if (errosDePersona.size > 0) {
        desenhar(p, errosDePersona);
        return;
      }
      ocupar(form, "Conferindo…");
      const caminho = salvo ? `/api/projetos/${encodeURIComponent(salvo.nome)}` : "/api/projetos";
      api<ProjetoListado>(caminho, postar(p))
        .then(async (gravado) => {
          if (!salvo) history.pushState(null, "", `/config?projeto=${encodeURIComponent(gravado.nome)}`);
          await montarConfiguracao(main, {}, signal);
        })
        .catch((error_: unknown) => {
          if (signal.aborted) return;
          if (error_ instanceof ErroDaApi && error_.status !== 422 && error_.status !== 401)
            desenhar(p, new Map(), error_.message);
          else desenhar(p, errosDe(error_));
        });
    });
  };
  desenhar(inicial, new Map());
}

/** A página `/config`: o item do menu vem do endereço (`?projeto=<nome>`, `?novo`), e cada link troca o item. */
export async function montarConfiguracao(main: HTMLElement, _params: Parametros, signal: AbortSignal): Promise<void> {
  const sel = selecao(location.search);
  const [estado, projetos] = await Promise.all([
    api<EstadoDaConfiguracao>("/api/configuracao", { signal }),
    api<ProjetoCadastrado[]>("/api/projetos", { signal }),
  ]);
  const menuHtml = menu(estado, projetos, sel);
  if (sel.tipo === "agendador") {
    montarAgendador(main, signal, menuHtml, estado, new Map());
    return;
  }
  if (sel.tipo === "ambiente") {
    montarAmbiente(main, signal, menuHtml, await api<EstadoDoAmbiente>("/api/ambiente", { signal }), new Map());
    return;
  }
  const salvo = sel.tipo === "projeto" ? projetos.find((p) => p.nome === sel.nome) : undefined;
  if (sel.tipo === "projeto" && !salvo) {
    main.innerHTML = pagina(menuHtml, projetoInexistente(sel.nome));
    return;
  }
  const [{ configuracao }, personas, modelos] = await Promise.all([
    api<EstadoDoAmbiente>("/api/ambiente", { signal }),
    api<PersonaDaGrade[]>("/api/personas", { signal }),
    api<Modelo[]>("/api/modelos", { signal }).catch(() => undefined),
  ]);
  montarProjeto(main, signal, menuHtml, salvo, configuracao.tipo === "microvm", personas, modelos);
}
