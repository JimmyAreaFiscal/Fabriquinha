/**
 * Personas no DOM: lê `/api/personas` e a rota de métricas por persona, desenha com as funções puras de personas.ts e
 * mostra o erro da API ao lado do campo. Os testes de ponta a ponta (e2e/) o exercitam no navegador.
 */
import type { Persona } from "../../../../modulos/sessoes/publico.ts";
import type { MetricasPorPersona } from "../../../system/api/contrato/metricas.ts";
import type { PersonaComHistorico } from "../../../system/api/contrato/personas.ts";
import { agoraNoNavegador } from "../../compartilhado/agora_no_navegador.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { api, ErroDaApi, mostrarErro } from "../../dom.ts";
import { type Erros, errosDoZod } from "../configuracao/configuracao.ts";
import { mesDe, periodoPadrao } from "../metricas/metricas.ts";
import {
  corpoDaPersona,
  paginaDaPersona,
  paginaDePersonas,
  RASCUNHO_VAZIO,
  rascunhoDaPersona,
  rascunhoDoFormulario,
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
}
