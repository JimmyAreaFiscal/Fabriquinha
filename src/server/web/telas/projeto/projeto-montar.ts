/**
 * Página do projeto (F7 §4.4) no DOM: escolhe o projeto, lê as demandas do filtro e o mês corrente dele, desenha com as
 * funções puras de projeto.ts e arquiva as concluídas. O app.ts a redesenha a cada 5 s. Os testes de ponta a ponta
 * (e2e/) a exercitam.
 */
import type { MetricasDoMes } from "../../../system/api/contrato/metricas.ts";
import type { ListaDoProjeto } from "../../../system/api/contrato/projeto.ts";
import { agoraNoNavegador } from "../../compartilhado/agora_no_navegador.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { api, mostrarErro } from "../../dom.ts";
import type { ProjetoListado } from "../configuracao/configuracao.ts";
import { mesDe } from "../metricas/metricas.ts";
import {
  caminhoDoProjeto,
  consultaDoFiltro,
  escolherProjeto,
  FILTROS_DAS_DEMANDAS,
  type FiltroDasDemandas,
  paginaDoProjeto,
  projetoNaoEncontrado,
  SEM_PROJETOS,
} from "./projeto.ts";

const CHAVE_DO_ULTIMO_PROJETO = "fabriquinha.projeto";
const CHAVE_DO_FILTRO = "fabriquinha.projeto.filtro";

/** Lê do armazenamento do navegador, que pode faltar (bloqueado, modo privado): sem ele, a página segue sem lembrar. */
function lerDoArmazenamento(chave: string): string | undefined {
  try {
    return localStorage.getItem(chave) ?? undefined;
  } catch {
    return undefined;
  }
}

function gravarNoArmazenamento(chave: string, valorGuardado: string): void {
  try {
    localStorage.setItem(chave, valorGuardado);
  } catch {
    return;
  }
}

/** O filtro lembrado neste navegador; sem ele, as em andamento. */
function filtroLembrado(): FiltroDasDemandas {
  const lembrado = lerDoArmazenamento(CHAVE_DO_FILTRO);
  return FILTROS_DAS_DEMANDAS.find((filtro) => filtro === lembrado) ?? "andamento";
}

/**
 * O mês corrente do projeto, que o topo de toda aba resume numa linha. Se as métricas falham, a aba segue com o topo
 * sem o resumo; só a saída da página (`signal`) interrompe.
 */
export async function lerMesCorrenteDoProjeto(nome: string, signal: AbortSignal): Promise<MetricasDoMes | undefined> {
  const atual = mesDe(agoraNoNavegador());
  try {
    const [mes] = await api<[MetricasDoMes]>(
      `/api/metricas?projeto=${encodeURIComponent(nome)}&de=${atual}&ate=${atual}`,
      { signal },
    );
    return mes;
  } catch (erroDasMetricas) {
    if (signal.aborted) throw erroDasMetricas;
    return undefined;
  }
}

/** Liga o Arquivar concluídas à confirmação; ao arquivar, a página se redesenha. */
function ligarArquivamento(main: HTMLElement, nome: string, redesenhar: () => void): void {
  const dialogo = main.querySelector<HTMLDialogElement>("[data-dialogo]");
  if (!dialogo) return;
  main.querySelector("[data-arquivar]")?.addEventListener("click", () => {
    dialogo.showModal();
  });
  dialogo.querySelector("[data-confirmar]")?.addEventListener("click", (evento) => {
    (evento.currentTarget as HTMLButtonElement).disabled = true;
    api(`/api/projetos/${encodeURIComponent(nome)}/arquivar`, { method: "POST" })
      .then(() => {
        dialogo.close();
        redesenhar();
      })
      .catch((falha: unknown) => {
        dialogo.close();
        mostrarErro(falha);
      });
  });
}

/** A página `/projects` e `/projects/:projeto`. O redesenho de 5 s espera a confirmação aberta e devolve o foco ao filtro. */
export async function montarProjeto(main: HTMLElement, params: Parametros, signal: AbortSignal): Promise<void> {
  const projetos = await api<ProjetoListado[]>("/api/projetos", { signal });
  const nome = params.projeto ?? escolherProjeto(projetos, lerDoArmazenamento(CHAVE_DO_ULTIMO_PROJETO));
  if (nome === undefined) {
    main.innerHTML = SEM_PROJETOS;
    return;
  }
  if (params.projeto === undefined) history.replaceState(null, "", caminhoDoProjeto(nome));
  if (!projetos.some((p) => p.nome === nome)) {
    main.innerHTML = projetoNaoEncontrado(nome);
    return;
  }
  gravarNoArmazenamento(CHAVE_DO_ULTIMO_PROJETO, nome);
  const filtro = filtroLembrado();
  const [listaDoProjeto, mes] = await Promise.all([
    api<ListaDoProjeto>(`/api/projetos/${encodeURIComponent(nome)}/demandas?${consultaDoFiltro(filtro)}`, { signal }),
    lerMesCorrenteDoProjeto(nome, signal),
  ]);
  if (filtroLembrado() !== filtro || main.querySelector("dialog[open]")) return;

  const filtroComFoco = document.activeElement?.closest<HTMLElement>("main [data-filtro]")?.dataset.filtro;
  main.innerHTML = paginaDoProjeto(nome, listaDoProjeto, mes, filtro, agoraNoNavegador());
  if (filtroComFoco) main.querySelector<HTMLElement>(`.segmentado [data-filtro="${filtroComFoco}"]`)?.focus();

  const redesenhar = (): void => {
    montarProjeto(main, params, signal).catch(mostrarErro);
  };
  for (const botao of main.querySelectorAll<HTMLElement>("[data-filtro]")) {
    botao.addEventListener("click", () => {
      gravarNoArmazenamento(CHAVE_DO_FILTRO, botao.dataset.filtro ?? "andamento");
      redesenhar();
    });
  }
  ligarArquivamento(main, nome, redesenhar);
}
