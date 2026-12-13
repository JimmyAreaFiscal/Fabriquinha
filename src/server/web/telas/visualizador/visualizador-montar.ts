/**
 * O visualizador no DOM: desenha o vídeo ou o texto e grava o fim do artefato quando a reprodução termina ou a rolagem
 * chega ao fim. A abertura já foi gravada pela página da demanda, no clique que trouxe o Auditor até aqui.
 */
import { medirArtefato } from "../../compartilhado/medicao.ts";
import { elemento } from "../../dom.ts";
import { mensagemDaFalhaDoAnexo, pedidoDoVisualizador, visualizador } from "./visualizador.ts";

const NAO_ENCONTRADO =
  '<div class="cabeca-pagina"><h1>Anexo não encontrado</h1></div><p class="muted">Este endereço não aponta um vídeo ou texto de uma demanda. <a class="link" href="/home">Ir para o Início</a></p>';

/** O texto coube na janela ou a rolagem da página chegou ao fim dele. */
const textoChegouAoFim = (): boolean => {
  const pagina = document.documentElement;
  return Math.ceil(pagina.scrollTop) + pagina.clientHeight >= pagina.scrollHeight - 1;
};

export async function montarVisualizador(
  main: HTMLElement,
  busca: URLSearchParams,
  signal: AbortSignal,
): Promise<void> {
  const pedido = pedidoDoVisualizador(busca);
  if (!pedido) {
    main.innerHTML = NAO_ENCONTRADO;
    return;
  }
  main.innerHTML = visualizador(pedido);
  const { demanda, link, artefato } = pedido;
  const gravarFim = (): void => {
    medirArtefato({ tipo: "fim_de_artefato", demanda, ...artefato });
  };
  if (artefato.classe === "video") {
    elemento("[data-video]", HTMLVideoElement).addEventListener("ended", gravarFim, { once: true, signal });
    return;
  }
  const resposta = await fetch(link, { signal });
  if (!resposta.ok) throw new Error(await mensagemDaFalhaDoAnexo(resposta));
  elemento("[data-texto]", HTMLElement).textContent = await resposta.text();
  let fimGravado = false;
  const conferirFim = (): void => {
    if (fimGravado || !textoChegouAoFim()) return;
    fimGravado = true;
    gravarFim();
  };
  addEventListener("scroll", conferirFim, { passive: true, signal });
  conferirFim();
}
