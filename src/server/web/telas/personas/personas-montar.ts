/**
 * Personas no DOM: lê `/api/personas` e, da persona escolhida, a memória, os projetos com a alocação e as métricas do
 * período; desenha com as funções puras de personas.ts e mostra o erro da API ao lado do campo. Os testes de ponta a
 * ponta (e2e/) o exercitam no navegador.
 */
import type { Modelo, Persona } from "../../../../modulos/sessoes/publico.ts";
import type { ProjetoCadastrado } from "../../../system/api/contrato/configuracao.ts";
import type { MetricasPorPersona } from "../../../system/api/contrato/metricas.ts";
import type {
  ConversaComPersonaAberta,
  HistoricoDoArquivoDaMemoria,
  ListaDaMemoriaDaPersona,
  ListaDeEntradasDaMemoria,
  ListaDeReprocessamentosDaMemoria,
  PaginaDeAprendizadosDaPersona,
  PersonaComHistorico,
} from "../../../system/api/contrato/personas.ts";
import { caminhoDaSessao } from "../../apresentacao/render.ts";
import { usarVersaoDosRostos } from "../../apresentacao/rosto_da_persona.ts";
import {
  MENSAGEM_DE_MODELO_INDISPONIVEL,
  modeloDisponivel,
  opcoesDeModelo,
} from "../../apresentacao/seletor_de_modelo.ts";
import { agoraNoNavegador } from "../../compartilhado/agora_no_navegador.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { api, ErroDaApi, irPara, mostrarErro } from "../../dom.ts";
import { type Erros, errosDoZod } from "../configuracao/configuracao.ts";
import { mesDe, periodoPadrao } from "../metricas/metricas.ts";
import { ABAS_DA_PERSONA, type AbaDaPersona, confirmacaoDeDeletar, type DadosDaPersona } from "./detalhe-da-persona.ts";
import type { AprendizadosCarregados } from "./aprendizados-da-persona.ts";
import { type EdicaoDaMemoria, MEMORIA_SEM_EDICAO } from "./memoria-da-persona.ts";
import {
  corpoDaPersona,
  type PainelDePersonas,
  paginaDePersonas,
  RASCUNHO_VAZIO,
  rascunhoDaPersona,
  rascunhoDoFormulario,
  type SituacaoDasPersonas,
} from "./personas.ts";

type FormularioDePersonas = Extract<PainelDePersonas, { modo: "formulario" }>;

/** Os erros de campo do 400 da API; o que não vem por campo (nome repetido, por exemplo) vai para o aviso. */
function errosDaApi(erro: unknown): Erros {
  const erros: Erros =
    erro instanceof ErroDaApi && erro.status === 400 ? errosDoZod(erro.message) : new Map<string, string[]>();
  if (erros.size === 0) mostrarErro(erro);
  return erros;
}

/** A persona com o histórico, a memória, os projetos e as métricas dela nos últimos 12 meses. */
async function carregarDadosDaPersona(id: string, signal: AbortSignal): Promise<DadosDaPersona> {
  const { de, ate } = periodoPadrao(mesDe(agoraNoNavegador()));
  const caminhoDaPersona = `/api/personas/${encodeURIComponent(id)}`;
  const [persona, memoria, entradas, reprocessamentos, primeiraPaginaDeAprendizados, projetos, metricas] =
    await Promise.all([
      api<PersonaComHistorico>(caminhoDaPersona, { signal }),
      api<ListaDaMemoriaDaPersona>(`${caminhoDaPersona}/memoria`, { signal }),
      api<ListaDeEntradasDaMemoria>(`${caminhoDaPersona}/memoria/entradas`, { signal }),
      api<ListaDeReprocessamentosDaMemoria>(`${caminhoDaPersona}/memoria/reprocessamentos`, { signal }),
      api<PaginaDeAprendizadosDaPersona>(`${caminhoDaPersona}/aprendizados`, { signal }),
      api<ProjetoCadastrado[]>("/api/projetos", { signal }),
      api<MetricasPorPersona>(`/api/metricas/personas?${new URLSearchParams({ de, ate }).toString()}`, { signal }),
    ]);
  return {
    persona,
    memoria,
    edicaoDaMemoria: { ...MEMORIA_SEM_EDICAO, entradas, reprocessamentos },
    aprendizados: primeiraPaginaDeAprendizados,
    projetos,
    metricas: metricas.find((linha) => linha.persona_id === persona.id),
    periodo: { de, ate },
  };
}

/** A mensagem que a API mandou para a chamada que ela recusou; qualquer outra falha segue como erro. */
async function mensagemDaApiQueRecusou(chamada: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await chamada();
    return undefined;
  } catch (erro) {
    if (erro instanceof ErroDaApi && erro.status !== 401) return erro.message;
    throw erro;
  }
}

const textoDoCampo = (dados: FormData, campo: string): string => {
  const valor = dados.get(campo);
  return typeof valor === "string" ? valor : "";
};

const comoJson = (metodo: string, corpo: object): RequestInit => ({
  method: metodo,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(corpo),
});

const formularioVazio = (): FormularioDePersonas => ({
  modo: "formulario",
  rascunho: RASCUNHO_VAZIO,
  erros: new Map(),
});

const ehAbaDaPersona = (aba: string | undefined): aba is AbaDaPersona => ABAS_DA_PERSONA.some((cada) => cada === aba);

function marcarErroSeSubstitutaNaoEscolhida(substituta: HTMLSelectElement): boolean {
  const naoEscolhida = substituta.value === "";
  substituta.closest(".campo")?.classList.toggle("erro", naoEscolhida);
  substituta.ariaInvalid = String(naoEscolhida);
  const mensagem = substituta.nextElementSibling;
  if (mensagem instanceof HTMLElement) mensagem.hidden = !naoEscolhida;
  return naoEscolhida;
}

function situacaoDaTela(daPersona: DadosDaPersona | undefined): SituacaoDasPersonas {
  if (daPersona) return daPersona.persona.deletada_em === undefined ? "ativas" : "deletadas";
  return new URLSearchParams(location.search).get("situacao") === "deletadas" ? "deletadas" : "ativas";
}

/**
 * A tela das personas: a lista e, à direita, a persona do caminho (ou a primeira) com as abas, ou o formulário de
 * cadastrar e editar. Os ouvintes saem com `signal`, quando o Auditor sai dela.
 */
async function montarTelaDePersonas(main: HTMLElement, idDoCaminho: string | undefined, signal: AbortSignal) {
  let dadosDaPersona = idDoCaminho === undefined ? undefined : await carregarDadosDaPersona(idDoCaminho, signal);
  const situacao = situacaoDaTela(dadosDaPersona);
  const listarPersonas = () => api<Persona[]>(`/api/personas?situacao=${situacao}`, { signal });
  const listarModelos = () => api<Modelo[]>("/api/modelos", { signal }).catch(() => undefined);
  let personas = await listarPersonas();
  const primeira = personas[0];
  if (dadosDaPersona === undefined && primeira)
    dadosDaPersona = await carregarDadosDaPersona(String(primeira.id), signal);
  let aba: AbaDaPersona = "memoria";
  const formularioSemPersonaAberta = (): FormularioDePersonas | undefined =>
    dadosDaPersona || situacao === "deletadas" ? undefined : formularioVazio();
  let formulario = formularioSemPersonaAberta();
  let modelos: Modelo[] | undefined = formulario && (await listarModelos());

  const edicaoAtual = (): EdicaoDaMemoria => dadosDaPersona?.edicaoDaMemoria ?? MEMORIA_SEM_EDICAO;
  const alterarEdicao = (parcial: Partial<EdicaoDaMemoria>): void => {
    if (dadosDaPersona) dadosDaPersona = { ...dadosDaPersona, edicaoDaMemoria: { ...edicaoAtual(), ...parcial } };
  };
  const caminhoDaMemoria = (): string => `/api/personas/${String(dadosDaPersona?.persona.id)}/memoria`;
  const caminhoDoArquivo = (arquivo: string): string => `${caminhoDaMemoria()}/${encodeURIComponent(arquivo)}`;

  async function recarregarArquivos(): Promise<void> {
    if (dadosDaPersona)
      dadosDaPersona = {
        ...dadosDaPersona,
        memoria: await api<ListaDaMemoriaDaPersona>(caminhoDaMemoria(), { signal }),
      };
  }

  async function abrirArquivo(
    arquivo: string,
    ajustes: { erro?: string; erroDaReversao?: string } = {},
  ): Promise<void> {
    const historico = await api<HistoricoDoArquivoDaMemoria>(`${caminhoDoArquivo(arquivo)}/historico`, { signal });
    const conteudo = historico.at(-1)?.conteudo ?? "";
    alterarEdicao({ aberto: { arquivo, historico, conteudo, ...ajustes } });
  }

  async function salvarArquivo(form: HTMLFormElement, arquivo: string): Promise<void> {
    const conteudo = textoDoCampo(new FormData(form), "conteudo");
    const erro = await mensagemDaApiQueRecusou(() =>
      api(caminhoDoArquivo(arquivo), { ...comoJson("PUT", { conteudo }), signal }),
    );
    const aberto = edicaoAtual().aberto;
    if (erro === undefined) {
      await recarregarArquivos();
      await abrirArquivo(arquivo);
    } else alterarEdicao({ aberto: { arquivo, historico: aberto?.historico ?? [], conteudo, erro } });
    desenhar();
  }

  async function reverterArquivo(arquivo: string, versao: number): Promise<void> {
    const erroDaReversao = await mensagemDaApiQueRecusou(() =>
      api(`${caminhoDoArquivo(arquivo)}/reverter`, { ...comoJson("POST", { versao }), signal }),
    );
    if (erroDaReversao === undefined) await recarregarArquivos();
    await abrirArquivo(arquivo, { erroDaReversao });
    desenhar();
  }

  async function recarregarEntradas(): Promise<void> {
    alterarEdicao({
      entradas: await api<ListaDeEntradasDaMemoria>(`${caminhoDaMemoria()}/entradas`, { signal }),
    });
  }

  const caminhoDosAprendizados = (): string => `/api/personas/${String(dadosDaPersona?.persona.id)}/aprendizados`;

  async function recarregarAprendizados(erro?: string): Promise<void> {
    const paginaAberta = dadosDaPersona?.aprendizados?.pagina ?? 0;
    const paginas: PaginaDeAprendizadosDaPersona[] = [];
    for (let pagina = 0; pagina <= paginaAberta; pagina++)
      paginas.push(
        await api<PaginaDeAprendizadosDaPersona>(`${caminhoDosAprendizados()}?pagina=${String(pagina)}`, { signal }),
      );
    const ultima = paginas.at(-1);
    if (dadosDaPersona && ultima)
      dadosDaPersona = {
        ...dadosDaPersona,
        aprendizados: {
          itens: paginas.flatMap(({ itens }) => itens),
          pagina: ultima.pagina,
          tem_mais: ultima.tem_mais,
          erro,
        },
      };
  }

  async function mostrarMaisAprendizados(): Promise<void> {
    const atuais = dadosDaPersona?.aprendizados;
    if (!dadosDaPersona || !atuais) return;
    const proxima = await api<PaginaDeAprendizadosDaPersona>(
      `${caminhoDosAprendizados()}?pagina=${String(atuais.pagina + 1)}`,
      { signal },
    );
    const aprendizados: AprendizadosCarregados = {
      itens: [...atuais.itens, ...proxima.itens],
      pagina: proxima.pagina,
      tem_mais: proxima.tem_mais,
    };
    dadosDaPersona = { ...dadosDaPersona, aprendizados };
    desenhar();
  }

  async function desfazerFato(fato: string): Promise<void> {
    const erro = await mensagemDaApiQueRecusou(() =>
      api(`/api/personas/${String(dadosDaPersona?.persona.id)}/fatos/${fato}/arquivar`, { method: "POST", signal }),
    );
    await recarregarAprendizados(erro);
    desenhar();
  }

  async function desfazerAprendizado(versao: number): Promise<void> {
    const erro = await mensagemDaApiQueRecusou(() =>
      api(`${caminhoDosAprendizados()}/${String(versao)}/desfazer`, { method: "POST", signal }),
    );
    await recarregarArquivos();
    alterarEdicao({ aberto: undefined });
    await recarregarAprendizados(erro);
    desenhar();
  }

  async function agirNosAprendizados(botao: HTMLButtonElement): Promise<void> {
    const acao = botao.dataset.aprendizado;
    if (acao === "mais") await mostrarMaisAprendizados();
    else if (acao === "desfazer-fato") await desfazerFato(String(botao.dataset.id));
    else await desfazerAprendizado(Number(botao.dataset.id));
  }

  async function agirNoFeedback(botao: HTMLButtonElement): Promise<void> {
    const acao = botao.dataset.feedback;
    const item = botao.closest<HTMLElement>("[data-entrada]");
    const formulario = item?.querySelector<HTMLElement>(".feedback-da-persona-form");
    const campo = formulario?.querySelector("textarea");
    const caminho = `/api/personas/feedback/${String(item?.dataset.entrada)}`;
    if (acao === "editar" || acao === "cancelar") {
      if (formulario) formulario.hidden = acao === "cancelar";
      if (acao === "editar") campo?.focus();
      return;
    }
    if (acao === "apagar") {
      if (!window.confirm("Apagar este feedback?")) return;
      try {
        await api(caminho, { method: "DELETE", signal });
      } finally {
        await recarregarEntradas();
        desenhar();
      }
      return;
    }
    const texto = campo?.value.trim() ?? "";
    const erro =
      texto === ""
        ? "O feedback é obrigatório."
        : await mensagemDaApiQueRecusou(() => api(caminho, { ...comoJson("PATCH", { texto }), signal }));
    const mensagem = campo?.nextElementSibling;
    if (erro !== undefined && mensagem instanceof HTMLElement) {
      mensagem.textContent = erro;
      mensagem.hidden = false;
      return;
    }
    await recarregarEntradas();
    desenhar();
  }

  function desenhar(): void {
    const detalhe: PainelDePersonas | undefined = dadosDaPersona && { modo: "detalhe", dados: dadosDaPersona, aba };
    const pagina = paginaDePersonas(personas, formulario ?? detalhe, modelos, situacao);
    main.innerHTML = pagina;
  }

  async function gerarOutroRosto(id: string): Promise<void> {
    await api(`/api/personas/${id}/rosto`, { method: "POST", signal });
    const versaoDosRostos = String(Date.now());
    usarVersaoDosRostos(versaoDosRostos);
    for (const rosto of main.querySelectorAll<HTMLImageElement>("img.avatar-persona"))
      rosto.src = `${new URL(rosto.src).pathname}?v=${versaoDosRostos}`;
  }

  async function deletarPersona(dialogo: HTMLDialogElement, id: number): Promise<void> {
    const substituta = dialogo.querySelector<HTMLSelectElement>("[data-substituta]");
    if (substituta && marcarErroSeSubstitutaNaoEscolhida(substituta)) return;
    const corpo = substituta ? { substituta_id: Number(substituta.value) } : {};
    const recusa = await mensagemDaApiQueRecusou(() =>
      api(`/api/personas/${String(id)}/deletar`, { ...comoJson("POST", corpo), signal }),
    );
    if (recusa === undefined) {
      irPara("/personas");
      return;
    }
    const mensagem = dialogo.querySelector<HTMLElement>("[data-recusa]");
    if (mensagem) {
      mensagem.textContent = recusa;
      mensagem.hidden = false;
    }
  }

  function abrirConfirmacaoDeDeletar({ persona, projetos }: DadosDaPersona): void {
    main.insertAdjacentHTML("beforeend", confirmacaoDeDeletar(persona, projetos, personas));
    const dialogo = main.querySelector<HTMLDialogElement>("[data-dialogo-deletar]");
    dialogo?.addEventListener("close", () => {
      dialogo.remove();
    });
    dialogo?.querySelector("[data-confirmar-delecao]")?.addEventListener("click", () => {
      deletarPersona(dialogo, persona.id).catch((erro: unknown) => {
        dialogo.close();
        mostrarErro(erro);
      });
    });
    dialogo?.showModal();
  }

  async function restaurarPersona(id: string): Promise<void> {
    await api(`/api/personas/${id}/restaurar`, { method: "POST", signal });
    irPara(`/personas/${id}`);
  }

  async function conversarComAPersona(id: string): Promise<void> {
    const { sessao_id } = await api<ConversaComPersonaAberta>(`/api/personas/${id}/conversas`, {
      method: "POST",
      signal,
    });
    irPara(caminhoDaSessao(sessao_id));
  }

  async function abrirFormulario(novoFormulario: FormularioDePersonas, campoComFoco: string): Promise<void> {
    modelos = await listarModelos();
    formulario = novoFormulario;
    desenhar();
    main.querySelector<HTMLElement>(`[name="${campoComFoco}"]`)?.focus();
  }

  async function salvar(form: HTMLFormElement, editando: Persona | undefined): Promise<void> {
    const digitado = rascunhoDoFormulario(new FormData(form));
    const { nome, ...semNome } = corpoDaPersona(digitado);
    if (!modelos || !modeloDisponivel(modelos, semNome.modelo)) {
      const erros: Erros = new Map([["modelo", [MENSAGEM_DE_MODELO_INDISPONIVEL]]]);
      formulario = { modo: "formulario", rascunho: digitado, erros, editando };
      desenhar();
      return;
    }
    let salva: Persona;
    try {
      salva = await api<Persona>(editando ? `/api/personas/${String(editando.id)}` : "/api/personas", {
        method: editando ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editando ? semNome : { nome, ...semNome }),
      });
    } catch (erro) {
      formulario = { modo: "formulario", rascunho: digitado, erros: errosDaApi(erro), editando };
      desenhar();
      return;
    }
    if (!editando) {
      irPara(`/personas/${String(salva.id)}`);
      return;
    }
    [personas, dadosDaPersona] = await Promise.all([
      listarPersonas(),
      carregarDadosDaPersona(String(editando.id), signal),
    ]);
    formulario = undefined;
    desenhar();
  }

  main.addEventListener(
    "click",
    (evento) => {
      const alvo = evento.target instanceof Element ? evento.target : null;
      const abaEscolhida = alvo?.closest<HTMLElement>("[data-aba]")?.dataset.aba;
      const arquivoParaAbrir = alvo?.closest<HTMLElement>("[data-abrir]")?.dataset.abrir;
      const versaoParaReverter = alvo?.closest<HTMLElement>("[data-reverter]")?.dataset.reverter;
      const arquivoAberto = edicaoAtual().aberto?.arquivo;
      const botaoDoFeedback = alvo?.closest<HTMLButtonElement>("button[data-feedback]");
      const botaoDoAprendizado = alvo?.closest<HTMLButtonElement>("button[data-aprendizado]");
      const personaParaNovoRosto = alvo?.closest<HTMLElement>("[data-gerar-rosto]")?.dataset.gerarRosto;
      const personaParaConversar = alvo?.closest<HTMLElement>("[data-conversar]")?.dataset.conversar;
      const personaParaRestaurar = alvo?.closest<HTMLElement>("[data-restaurar]")?.dataset.restaurar;
      if (alvo?.closest("[data-deletar]") && dadosDaPersona) abrirConfirmacaoDeDeletar(dadosDaPersona);
      else if (personaParaRestaurar) restaurarPersona(personaParaRestaurar).catch(mostrarErro);
      else if (personaParaNovoRosto) gerarOutroRosto(personaParaNovoRosto).catch(mostrarErro);
      else if (personaParaConversar) conversarComAPersona(personaParaConversar).catch(mostrarErro);
      else if (botaoDoAprendizado) agirNosAprendizados(botaoDoAprendizado).catch(mostrarErro);
      else if (botaoDoFeedback) agirNoFeedback(botaoDoFeedback).catch(mostrarErro);
      else if (arquivoParaAbrir) abrirArquivo(arquivoParaAbrir).then(desenhar).catch(mostrarErro);
      else if (versaoParaReverter && arquivoAberto)
        reverterArquivo(arquivoAberto, Number(versaoParaReverter)).catch(mostrarErro);
      else if (ehAbaDaPersona(abaEscolhida)) {
        aba = abaEscolhida;
        desenhar();
        main.querySelector<HTMLElement>(`[data-aba="${abaEscolhida}"]`)?.focus();
      } else if (alvo?.closest("[data-nova-persona]")) abrirFormulario(formularioVazio(), "nome").catch(mostrarErro);
      else if (alvo?.closest("[data-editar]") && dadosDaPersona) {
        const { persona } = dadosDaPersona;
        abrirFormulario(
          { modo: "formulario", rascunho: rascunhoDaPersona(persona), erros: new Map(), editando: persona },
          "papel",
        ).catch(mostrarErro);
      } else if (alvo?.closest("[data-cancelar]")) {
        formulario = formularioSemPersonaAberta();
        desenhar();
      }
    },
    { signal },
  );
  main.addEventListener(
    "change",
    ({ target }) => {
      if (!(target instanceof HTMLSelectElement) || !target.hasAttribute("data-provedor-do-modelo")) return;
      const modelo = target.form?.querySelector<HTMLSelectElement>("select[name=modelo_nome]");
      if (!modelo || !modelos) return;
      modelo.innerHTML = opcoesDeModelo(modelos, { provedor: target.value, nome: "" });
      modelo.disabled = target.value === "";
    },
    { signal },
  );
  main.addEventListener(
    "submit",
    (evento) => {
      if (!(evento.target instanceof HTMLFormElement)) return;
      const arquivoEmEdicao = evento.target.dataset.memoriaEditar;
      if (arquivoEmEdicao) {
        evento.preventDefault();
        salvarArquivo(evento.target, arquivoEmEdicao).catch(mostrarErro);
      } else if (evento.target.hasAttribute("data-persona")) {
        evento.preventDefault();
        salvar(evento.target, formulario?.editando).catch(mostrarErro);
      }
    },
    { signal },
  );
  desenhar();
}

/** A página `/personas`: a lista com a primeira persona aberta. */
export async function montarPersonas(main: HTMLElement, _params: Parametros, signal: AbortSignal): Promise<void> {
  await montarTelaDePersonas(main, undefined, signal);
}

/** A página `/personas/:id`: a lista com a persona do caminho aberta. */
export async function montarPersona(main: HTMLElement, params: Parametros, signal: AbortSignal): Promise<void> {
  await montarTelaDePersonas(main, params.id ?? "", signal);
}
