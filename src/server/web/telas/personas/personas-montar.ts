/**
 * Personas no DOM: lê `/api/personas` e, da persona escolhida, a memória, os projetos com a alocação e as métricas do
 * período; desenha com as funções puras de personas.ts e mostra o erro da API ao lado do campo. Os testes de ponta a
 * ponta (e2e/) o exercitam no navegador.
 */
import type { Persona } from "../../../../modulos/sessoes/publico.ts";
import type { ProjetoCadastrado } from "../../../system/api/contrato/configuracao.ts";
import type { MetricasPorPersona } from "../../../system/api/contrato/metricas.ts";
import type { ListaDaMemoriaDaPersona, PersonaComHistorico } from "../../../system/api/contrato/personas.ts";
import { agoraNoNavegador } from "../../compartilhado/agora_no_navegador.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { api, ErroDaApi, irPara, mostrarErro } from "../../dom.ts";
import { type Erros, errosDoZod } from "../configuracao/configuracao.ts";
import { mesDe, periodoPadrao } from "../metricas/metricas.ts";
import { ABAS_DA_PERSONA, type AbaDaPersona, type DadosDaPersona } from "./detalhe-da-persona.ts";
import {
  corpoDaPersona,
  type PainelDePersonas,
  paginaDePersonas,
  RASCUNHO_VAZIO,
  rascunhoDaPersona,
  rascunhoDoFormulario,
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
  const [persona, memoria, projetos, metricas] = await Promise.all([
    api<PersonaComHistorico>(caminhoDaPersona, { signal }),
    api<ListaDaMemoriaDaPersona>(`${caminhoDaPersona}/memoria`, { signal }),
    api<ProjetoCadastrado[]>("/api/projetos", { signal }),
    api<MetricasPorPersona>(`/api/metricas/personas?${new URLSearchParams({ de, ate }).toString()}`, { signal }),
  ]);
  return {
    persona,
    memoria,
    projetos,
    metricas: metricas.find((linha) => linha.persona_id === persona.id),
    periodo: { de, ate },
  };
}

const formularioVazio = (): FormularioDePersonas => ({
  modo: "formulario",
  rascunho: RASCUNHO_VAZIO,
  erros: new Map(),
});

const ehAbaDaPersona = (aba: string | undefined): aba is AbaDaPersona => ABAS_DA_PERSONA.some((cada) => cada === aba);

/**
 * A tela das personas: a lista e, à direita, a persona do caminho (ou a primeira) com as abas, ou o formulário de
 * cadastrar e editar. Os ouvintes saem com `signal`, quando o Auditor sai dela.
 */
async function montarTelaDePersonas(main: HTMLElement, idDoCaminho: string | undefined, signal: AbortSignal) {
  const listarPersonas = () => api<Persona[]>("/api/personas", { signal });
  let [personas, dadosDaPersona] = await Promise.all([
    listarPersonas(),
    idDoCaminho === undefined ? undefined : carregarDadosDaPersona(idDoCaminho, signal),
  ]);
  const primeira = personas[0];
  if (dadosDaPersona === undefined && primeira)
    dadosDaPersona = await carregarDadosDaPersona(String(primeira.id), signal);
  let aba: AbaDaPersona = "memoria";
  let formulario: FormularioDePersonas | undefined = dadosDaPersona ? undefined : formularioVazio();

  function desenhar(): void {
    const detalhe: PainelDePersonas | undefined = dadosDaPersona && { modo: "detalhe", dados: dadosDaPersona, aba };
    const painelExibido = formulario ?? detalhe ?? formularioVazio();
    main.innerHTML = paginaDePersonas(personas, painelExibido);
  }

  function abrirFormulario(novoFormulario: FormularioDePersonas, campoComFoco: string): void {
    formulario = novoFormulario;
    desenhar();
    main.querySelector<HTMLElement>(`[name="${campoComFoco}"]`)?.focus();
  }

  async function salvar(form: HTMLFormElement, editando: Persona | undefined): Promise<void> {
    const digitado = rascunhoDoFormulario(new FormData(form));
    const { nome, ...semNome } = corpoDaPersona(digitado);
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
      if (ehAbaDaPersona(abaEscolhida)) {
        aba = abaEscolhida;
        desenhar();
        main.querySelector<HTMLElement>(`[data-aba="${abaEscolhida}"]`)?.focus();
      } else if (alvo?.closest("[data-nova-persona]")) abrirFormulario(formularioVazio(), "nome");
      else if (alvo?.closest("[data-editar]") && dadosDaPersona) {
        const { persona } = dadosDaPersona;
        abrirFormulario(
          { modo: "formulario", rascunho: rascunhoDaPersona(persona), erros: new Map(), editando: persona },
          "papel",
        );
      } else if (alvo?.closest("[data-cancelar]")) {
        formulario = dadosDaPersona ? undefined : formularioVazio();
        desenhar();
      }
    },
    { signal },
  );
  main.addEventListener(
    "submit",
    (evento) => {
      if (!(evento.target instanceof HTMLFormElement) || !evento.target.hasAttribute("data-persona")) return;
      evento.preventDefault();
      salvar(evento.target, formulario?.editando).catch(mostrarErro);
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
