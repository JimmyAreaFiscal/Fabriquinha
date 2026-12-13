/**
 * Personas no DOM: lê `/api/personas` e a rota de métricas por persona, desenha com as funções puras de personas.ts e
 * mostra o erro da API ao lado do campo. Os testes de ponta a ponta (e2e/) o exercitam no navegador.
 */
import type { Persona } from "../../../../modulos/sessoes/publico.ts";
import type { MetricasPorPersona } from "../../../system/api/contrato/metricas.ts";
import type {
  HistoricoDoArquivoDaMemoria,
  ListaDaMemoriaDaPersona,
  ListaDeEntradasDaMemoria,
  ListaDeReprocessamentosDaMemoria,
  PersonaComHistorico,
} from "../../../system/api/contrato/personas.ts";
import { agoraNoNavegador } from "../../compartilhado/agora_no_navegador.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { api, ErroDaApi, mostrarErro } from "../../dom.ts";
import { type Erros, errosDoZod } from "../configuracao/configuracao.ts";
import { mesDe, periodoPadrao } from "../metricas/metricas.ts";
import {
  corpoDaPersona,
  type EstadoDaMemoria,
  paginaDaPersona,
  paginaDePersonas,
  RASCUNHO_VAZIO,
  rascunhoDaPersona,
  rascunhoDoFormulario,
  secaoDaMemoria,
} from "./personas.ts";

/** Os erros de campo do 400 da API; o que não vem por campo (nome repetido, por exemplo) vai para o aviso. */
function errosDaApi(erro: unknown): Erros {
  const erros: Erros =
    erro instanceof ErroDaApi && erro.status === 400 ? errosDoZod(erro.message) : new Map<string, string[]>();
  if (erros.size === 0) mostrarErro(erro);
  return erros;
}

/** A página `/personas`; os ouvintes saem com `signal`, quando o Auditor sai dela. */
export async function montarPersonas(main: HTMLElement, _params: Parametros, signal: AbortSignal): Promise<void> {
  let personas = await api<Persona[]>("/api/personas", { signal });
  let editando: Persona | undefined;
  let rascunho = RASCUNHO_VAZIO;
  let erros: Erros = new Map();

  function desenhar(): void {
    main.innerHTML = paginaDePersonas(personas, { rascunho, erros, editando });
  }

  function recomecar(persona?: Persona): void {
    editando = persona;
    rascunho = persona ? rascunhoDaPersona(persona) : RASCUNHO_VAZIO;
    erros = new Map();
    desenhar();
  }

  async function salvar(form: HTMLFormElement): Promise<void> {
    const digitado = rascunhoDoFormulario(new FormData(form));
    const { nome, ...semNome } = corpoDaPersona(digitado);
    try {
      await api(editando ? `/api/personas/${String(editando.id)}` : "/api/personas", {
        method: editando ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editando ? semNome : { nome, ...semNome }),
      });
    } catch (erro) {
      rascunho = digitado;
      erros = errosDaApi(erro);
      desenhar();
      return;
    }
    personas = await api<Persona[]>("/api/personas", { signal });
    recomecar();
  }

  main.addEventListener(
    "click",
    (evento) => {
      const alvo = evento.target instanceof Element ? evento.target : null;
      const idParaEditar = alvo?.closest<HTMLElement>("[data-editar]")?.dataset.editar;
      if (idParaEditar) recomecar(personas.find((persona) => String(persona.id) === idParaEditar));
      else if (alvo?.closest("[data-cancelar]")) recomecar();
    },
    { signal },
  );
  main.addEventListener(
    "submit",
    (evento) => {
      if (!(evento.target instanceof HTMLFormElement) || !evento.target.hasAttribute("data-persona")) return;
      evento.preventDefault();
      salvar(evento.target).catch(mostrarErro);
    },
    { signal },
  );
  desenhar();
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

/** A seção Memória da persona: os arquivos, o editor com o histórico, o arquivo novo, as entradas e os reprocessamentos. */
function montarMemoriaDaPersona(secao: HTMLElement, persona: PersonaComHistorico, signal: AbortSignal): Promise<void> {
  const base = `/api/personas/${String(persona.id)}/memoria`;
  const caminhoDoArquivo = (arquivo: string): string => `${base}/${encodeURIComponent(arquivo)}`;
  let estado: EstadoDaMemoria;

  const desenhar = (): void => {
    secao.innerHTML = secaoDaMemoria(estado);
  };

  async function recarregarArquivos(): Promise<void> {
    estado = { ...estado, arquivos: await api<ListaDaMemoriaDaPersona>(base, { signal }) };
  }

  async function abrirArquivo(
    arquivo: string,
    ajustes: { erro?: string; erroDaReversao?: string } = {},
  ): Promise<void> {
    const historico = await api<HistoricoDoArquivoDaMemoria>(`${caminhoDoArquivo(arquivo)}/historico`, { signal });
    const conteudo = historico.at(-1)?.conteudo ?? "";
    estado = { ...estado, aberto: { arquivo, historico, conteudo, ...ajustes } };
  }

  async function salvarArquivo(form: HTMLFormElement, arquivo: string): Promise<void> {
    const conteudo = textoDoCampo(new FormData(form), "conteudo");
    const erro = await mensagemDaApiQueRecusou(() =>
      api(caminhoDoArquivo(arquivo), { ...comoJson("PUT", { conteudo }), signal }),
    );
    if (erro === undefined) {
      await recarregarArquivos();
      await abrirArquivo(arquivo);
    } else if (estado.aberto) estado = { ...estado, aberto: { ...estado.aberto, conteudo, erro } };
    desenhar();
  }

  async function apagarArquivo(arquivo: string): Promise<void> {
    if (!window.confirm(`Apagar ${arquivo}? O histórico continua e o próximo ticket não receberá o arquivo.`)) return;
    const erro = await mensagemDaApiQueRecusou(() => api(caminhoDoArquivo(arquivo), { method: "DELETE", signal }));
    if (erro === undefined) {
      await recarregarArquivos();
      estado = { ...estado, aberto: undefined };
    } else if (estado.aberto) estado = { ...estado, aberto: { ...estado.aberto, erro } };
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

  async function criarArquivo(form: HTMLFormElement): Promise<void> {
    const dados = new FormData(form);
    const novo = { arquivo: textoDoCampo(dados, "arquivo"), conteudo: textoDoCampo(dados, "conteudo") };
    const erro = await mensagemDaApiQueRecusou(() => api(base, { ...comoJson("POST", novo), signal }));
    if (erro === undefined) await recarregarArquivos();
    estado = { ...estado, novo: erro === undefined ? { arquivo: "", conteudo: "" } : { ...novo, erro } };
    desenhar();
  }

  secao.addEventListener(
    "click",
    (evento) => {
      const alvo = evento.target instanceof Element ? evento.target : null;
      const arquivoParaAbrir = alvo?.closest<HTMLElement>("[data-abrir]")?.dataset.abrir;
      const arquivoParaApagar = alvo?.closest<HTMLElement>("[data-apagar]")?.dataset.apagar;
      const versaoParaReverter = alvo?.closest<HTMLElement>("[data-reverter]")?.dataset.reverter;
      const arquivoAberto = estado.aberto?.arquivo;
      if (arquivoParaAbrir) abrirArquivo(arquivoParaAbrir).then(desenhar).catch(mostrarErro);
      else if (arquivoParaApagar) apagarArquivo(arquivoParaApagar).catch(mostrarErro);
      else if (versaoParaReverter && arquivoAberto) {
        reverterArquivo(arquivoAberto, Number(versaoParaReverter)).catch(mostrarErro);
      }
    },
    { signal },
  );
  secao.addEventListener(
    "submit",
    (evento) => {
      if (!(evento.target instanceof HTMLFormElement)) return;
      evento.preventDefault();
      const arquivoEmEdicao = evento.target.dataset.memoriaEditar;
      if (arquivoEmEdicao) salvarArquivo(evento.target, arquivoEmEdicao).catch(mostrarErro);
      else if (evento.target.hasAttribute("data-memoria-novo")) criarArquivo(evento.target).catch(mostrarErro);
    },
    { signal },
  );

  return Promise.all([
    api<ListaDaMemoriaDaPersona>(base, { signal }),
    api<ListaDeEntradasDaMemoria>(`${base}/entradas`, { signal }),
    api<ListaDeReprocessamentosDaMemoria>(`${base}/reprocessamentos`, { signal }),
  ]).then(([arquivos, entradas, reprocessamentos]) => {
    estado = { persona: persona.nome, arquivos, entradas, reprocessamentos, novo: { arquivo: "", conteudo: "" } };
    desenhar();
  });
}

/** A página `/personas/:id`: a persona com o histórico e as métricas dela nos últimos 12 meses. */
export async function montarPersona(main: HTMLElement, params: Parametros, signal: AbortSignal): Promise<void> {
  const periodo = periodoPadrao(mesDe(agoraNoNavegador()));
  const consulta = new URLSearchParams({ de: periodo.de, ate: periodo.ate });
  const [persona, metricas] = await Promise.all([
    api<PersonaComHistorico>(`/api/personas/${encodeURIComponent(params.id ?? "")}`, { signal }),
    api<MetricasPorPersona>(`/api/metricas/personas?${consulta.toString()}`, { signal }),
  ]);
  main.innerHTML = paginaDaPersona(
    persona,
    metricas.find((linha) => linha.persona_id === persona.id),
    periodo,
  );
  const secaoDaMemoria = main.querySelector<HTMLElement>("[data-memoria]");
  if (secaoDaMemoria) await montarMemoriaDaPersona(secaoDaMemoria, persona, signal);
}
