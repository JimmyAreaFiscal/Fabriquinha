/**
 * Quadro e página da demanda no DOM: leem a API e desenham com `quadro` e `pagina`. O app.ts redesenha só o quadro a
 * cada 5 s; a página decide os gates e abre os artefatos na janela. Os testes de ponta a ponta (e2e/) os exercitam.
 */
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { medirArtefato } from "../../compartilhado/medicao.ts";
import type { BoardDeDemandas, PaginaDaDemanda } from "../../../system/api/contrato/demanda.ts";
import type { MotivoDeRecusaEmJson } from "../../../system/api/contrato/despacho.ts";
import { abrirCaixa, api, avisar, elemento, ErroDaApi, irPara, mostrarErro } from "../../dom.ts";
import { escapar } from "../../apresentacao/render.ts";
import { pagina, quadro } from "./demandas.ts";
import { textoDoMotivoDeRecusa } from "../inicio/inicio.ts";
import type { ArtefatoMedido } from "../visualizador/visualizador.ts";

export async function montarDemandas(main: HTMLElement, params: Parametros, signal: AbortSignal): Promise<void> {
  const dados = await api<BoardDeDemandas>("/api/demandas", { signal });
  const demandas =
    params.projeto === undefined ? dados.demandas : dados.demandas.filter((d) => d.projeto === params.projeto);
  main.innerHTML = quadro({ demandas, trabalho: dados.trabalho });
}

const NAO_ENCONTRADA =
  '<div class="cabeca-pagina"><h1>Demanda não encontrada</h1></div><p class="muted">Esta demanda não existe. <a class="link" href="/home">Ir para o Início</a></p>';

/** Desenha a página; o "ler tudo" só fica onde o texto recolhido não cabe. */
function desenharPagina(main: HTMLElement, dados: PaginaDaDemanda): void {
  main.innerHTML = pagina(dados);
  for (const botao of main.querySelectorAll<HTMLButtonElement>("button[data-expandir]")) {
    const texto = botao.previousElementSibling;
    botao.hidden = texto === null || texto.scrollHeight <= texto.clientHeight;
  }
}

/** Lê a demanda e redesenha a página com o que a API devolve; o 404 vira a página de não encontrada. */
async function carregar(main: HTMLElement, params: Parametros, signal: AbortSignal): Promise<boolean> {
  let dados: PaginaDaDemanda;
  try {
    dados = await api<PaginaDaDemanda>(`/api/demandas/${encodeURIComponent(params.demanda ?? "")}`, { signal });
  } catch (erro) {
    if (!(erro instanceof ErroDaApi && erro.status === 404)) throw erro;
    main.innerHTML = NAO_ENCONTRADA;
    return false;
  }
  desenharPagina(main, dados);
  return true;
}

/**
 * Grava a abertura do artefato (o JSON do `data-artefato`) e devolve quem grava o fim dele. Medir não impede o artefato
 * de abrir: o `medirArtefato` não espera nem lança.
 */
function registrarAbertura(artefatoEmJson: string | undefined, demanda: string): () => void {
  const artefato = JSON.parse(artefatoEmJson ?? "{}") as ArtefatoMedido;
  medirArtefato({ tipo: "abertura_de_artefato", demanda, ...artefato });
  return () => {
    medirArtefato({ tipo: "fim_de_artefato", demanda, ...artefato });
  };
}

type Visao = "documento" | "dados";

const SELETOR_DE_VISAO = "[data-seletor-de-visao]";

/**
 * O seletor Documento | Dados no cabeçalho da janela, antes do "Abrir em nova aba": só para a evidência com HTML. Sai
 * quando a janela fecha ou abre outro conteúdo.
 */
function mostrarSeletorDeVisao(visao?: Visao): void {
  const direita = elemento("[data-caixa] .caixa-cabeca .direita", HTMLElement);
  direita.querySelector(SELETOR_DE_VISAO)?.remove();
  if (visao === undefined) return;
  const botao = (opcao: Visao, rotulo: string) =>
    `<button type="button" data-visao="${opcao}" aria-pressed="${String(opcao === visao)}">${rotulo}</button>`;
  direita.insertAdjacentHTML(
    "afterbegin",
    `<div class="segmentado dm-visoes" role="group" aria-label="Visão" data-seletor-de-visao>${botao("documento", "Documento")}${botao("dados", "Dados")}</div>`,
  );
}

/**
 * Abre a evidência na janela. Com HTML anexado, a visão Documento mostra o HTML num iframe sandbox, que avisa a janela
 * quando a rolagem chega ao fim (o `medir` pede ao servidor o script); a visão Dados mostra os anexos e a visualização do
 * tipo, guardados no `<template>` ao lado do botão. Cada visão grava a abertura e o fim do artefato dela.
 */
function abrirEvidencia(botao: HTMLButtonElement, visao: Visao, demanda: string): void {
  const { titulo = "", origem, origemDocumento, html, artefato, artefatoHtml } = botao.dataset;
  const arquivo = html === undefined ? {} : { aba: html, baixar: `${html}&baixar` };
  if (html !== undefined && visao === "documento") {
    abrirCaixa({
      titulo,
      meta: origemDocumento,
      corpo: `<div class="evidencia"><iframe sandbox="allow-scripts" src="${escapar(`${html}&medir`)}" title="${escapar(titulo)}"></iframe></div>`,
      ...arquivo,
      aoChegarAoFim: registrarAbertura(artefatoHtml, demanda),
    });
  } else {
    const conteudo = botao.nextElementSibling;
    abrirCaixa({
      titulo,
      meta: origem,
      corpo: conteudo instanceof HTMLTemplateElement ? conteudo.innerHTML : "",
      ...arquivo,
      aoChegarAoFim: registrarAbertura(artefato, demanda),
    });
  }
  mostrarSeletorDeVisao(html === undefined ? undefined : visao);
}

/** Abre na janela o que fica no `<template>` logo depois do botão, sem medir: a situação dos critérios. */
function abrirConteudoDoBotao(botao: HTMLElement, titulo: string, meta: string): void {
  const conteudo = botao.nextElementSibling;
  abrirCaixa({ titulo, meta, corpo: conteudo instanceof HTMLTemplateElement ? conteudo.innerHTML : "" });
  mostrarSeletorDeVisao();
}

/** O clique com o botão principal e sem tecla de nova aba: os demais seguem o link, que abre a imagem em outra aba. */
const cliqueSimples = (evento: MouseEvent): boolean =>
  evento.button === 0 && !evento.ctrlKey && !evento.metaKey && !evento.shiftKey;

/** A imagem anexada na janela, com o nome, a origem e o "Abrir em nova aba"; grava a abertura e o fim dela. */
function abrirImagem(link: HTMLAnchorElement, demanda: string): void {
  const nome = link.dataset.imagem ?? "";
  abrirCaixa({
    titulo: nome,
    meta: link.dataset.origem,
    corpo: `<img src="${escapar(link.href)}" alt="${escapar(nome)}" />`,
    aba: link.href,
    aoChegarAoFim: registrarAbertura(link.dataset.artefato, demanda),
  });
  mostrarSeletorDeVisao();
}

/** Mostra a descrição inteira no lugar do resumo, ou volta ao resumo. */
function alternarSobre(botao: HTMLButtonElement): void {
  const secao = botao.closest(".dm-sobre");
  const aberta = botao.getAttribute("aria-expanded") !== "true";
  secao?.querySelector<HTMLElement>(".dm-sobre-resumo")?.toggleAttribute("hidden", aberta);
  secao?.querySelector<HTMLElement>(".dm-sobre-completa")?.toggleAttribute("hidden", !aberta);
  botao.setAttribute("aria-expanded", String(aberta));
  botao.textContent = aberta ? "Mostrar menos" : "Ler a descrição completa";
}

/** O link para um lugar da página abre as linhas recolhidas em volta do destino, para ele aparecer. */
function abrirOndeOLinkLeva(ancora: HTMLAnchorElement): void {
  const destino = document.getElementById(decodeURIComponent(ancora.hash.slice(1)));
  for (let linha = destino?.closest("details"); linha; linha = linha.parentElement?.closest("details")) {
    linha.open = true;
  }
}

/**
 * O ouvinte sai com a página. A imagem do anexo, o HTML e os dados de cada evidência abrem na janela; o vídeo e o texto
 * abrem no visualizador, em nova aba, e o PR na hospedagem. Todos gravam a abertura; os da janela gravam o fim quando
 * ela avisa, e o visualizador grava o dele.
 */
export async function montarDemanda(main: HTMLElement, params: Parametros, signal: AbortSignal): Promise<void> {
  if (!(await carregar(main, params, signal))) return;
  const demandaDaPagina = params.demanda ?? "";
  const caixa = elemento("[data-caixa]", HTMLDialogElement);
  let evidenciaAberta: HTMLButtonElement | undefined;
  caixa.addEventListener(
    "close",
    () => {
      mostrarSeletorDeVisao();
    },
    { signal },
  );
  caixa.addEventListener(
    "click",
    (evento) => {
      const alvo = evento.target instanceof Element ? evento.target : null;
      const visao = alvo?.closest<HTMLButtonElement>("button[data-visao]");
      if (visao && evidenciaAberta && visao.getAttribute("aria-pressed") !== "true") {
        abrirEvidencia(evidenciaAberta, visao.dataset.visao === "dados" ? "dados" : "documento", demandaDaPagina);
        return;
      }
      const imagem = alvo?.closest<HTMLAnchorElement>("a[data-imagem]");
      if (imagem && cliqueSimples(evento)) {
        evento.preventDefault();
        abrirImagem(imagem, demandaDaPagina);
        return;
      }
      const anexo = alvo?.closest<HTMLAnchorElement>("a[data-artefato]");
      if (anexo) registrarAbertura(anexo.dataset.artefato, demandaDaPagina);
    },
    { signal },
  );
  main.addEventListener(
    "click",
    (evento) => {
      const alvo = evento.target instanceof Element ? evento.target : null;
      const demanda = alvo?.closest<HTMLButtonElement>("button[data-demanda]");
      if (demanda) {
        void agirNaDemanda(demanda, main);
        return;
      }
      const botao = alvo?.closest<HTMLButtonElement>("button[data-gate]");
      if (botao) {
        void decidir(botao, main, params, signal);
        return;
      }
      const acao = alvo?.closest<HTMLButtonElement>("button[data-acao]");
      if (acao) {
        void agirNoTicket(acao, main, params, signal);
        return;
      }
      const expandir = alvo?.closest<HTMLButtonElement>("button[data-expandir]");
      if (expandir) {
        const aberto = expandir.previousElementSibling?.classList.toggle("aberto");
        expandir.textContent = aberto ? "recolher" : "ler tudo";
        return;
      }
      const sobre = alvo?.closest<HTMLButtonElement>("button[data-sobre]");
      if (sobre) {
        alternarSobre(sobre);
        return;
      }
      const criterios = alvo?.closest<HTMLButtonElement>("button[data-criterios]");
      if (criterios) {
        abrirConteudoDoBotao(criterios, "Critérios de aceite", "Situação na última comprovação");
        return;
      }
      const evidencia = alvo?.closest<HTMLButtonElement>("button[data-evidencia]");
      if (evidencia) {
        evidenciaAberta = evidencia;
        abrirEvidencia(evidencia, evidencia.dataset.html === undefined ? "dados" : "documento", demandaDaPagina);
        return;
      }
      const ancora = alvo?.closest<HTMLAnchorElement>('a[href^="#"]');
      if (ancora) {
        abrirOndeOLinkLeva(ancora);
        return;
      }
      const abrirPR = alvo?.closest<HTMLAnchorElement>("a[data-artefato]:not([data-imagem])");
      if (abrirPR) {
        registrarAbertura(abrirPR.dataset.artefato, demandaDaPagina);
        return;
      }
      const imagem = alvo?.closest<HTMLAnchorElement>("a[data-imagem]");
      if (!imagem || !cliqueSimples(evento)) return;
      evento.preventDefault();
      abrirImagem(imagem, demandaDaPagina);
    },
    { signal },
  );
}

/**
 * Envia a decisão do gate. Reprovar sem motivo não vai ao servidor: a mensagem fica junto ao campo. Com ou sem erro do
 * servidor, a página se redesenha com o estado atual; o erro fica no aviso, com a orientação que ele devolveu.
 */
async function decidir(
  botao: HTMLButtonElement,
  main: HTMLElement,
  params: Parametros,
  signal: AbortSignal,
): Promise<void> {
  const aprovando = botao.dataset.gate === "aprovado";
  const doCampo = (id?: string) =>
    id === undefined ? null : main.querySelector<HTMLInputElement>(`#${CSS.escape(id)}`);
  const campo = doCampo(botao.dataset.campo);
  const motivo = campo?.value.trim() ?? "";
  const nota = doCampo(botao.dataset.nota)?.value;
  const pendencia =
    !aprovando && motivo === ""
      ? { onde: campo?.nextElementSibling, texto: "O motivo é obrigatório para reprovar." }
      : aprovando && nota === ""
        ? { onde: doCampo(`${botao.dataset.nota ?? ""}-erro`), texto: "Escolha a nota de 1 a 5." }
        : undefined;
  if (pendencia) {
    if (pendencia.onde) {
      pendencia.onde.textContent = pendencia.texto;
      (pendencia.onde as HTMLElement).hidden = false;
    }
    return;
  }
  avisar();
  for (const b of main.querySelectorAll<HTMLButtonElement>("button[data-gate]")) b.disabled = true;
  try {
    await api(botao.dataset.caminho ?? "", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        aprovando ? { resultado: "aprovado", ...(nota && { nota: Number(nota) }) } : { resultado: "reprovado", motivo },
      ),
      signal,
    });
  } catch (falha) {
    mostrarErro(falha);
  }
  if (!signal.aborted) await carregar(main, params, signal);
}

/**
 * Reabrir (com instrução) ou executar agora um ticket, ou concluir a sessão de ajustes. Instrução vazia não vai ao
 * servidor; com ou sem erro dele, a página se redesenha com o status atual. O motivo da recusa do Despacho fica no aviso.
 */
async function agirNoTicket(
  botao: HTMLButtonElement,
  main: HTMLElement,
  params: Parametros,
  signal: AbortSignal,
): Promise<void> {
  const reabrir = botao.dataset.acao === "reabrir";
  const campo = reabrir ? main.querySelector<HTMLTextAreaElement>(`#${CSS.escape(botao.dataset.campo ?? "")}`) : null;
  const instrucao = campo?.value.trim() ?? "";
  if (reabrir && instrucao === "") {
    const erro = campo?.nextElementSibling as HTMLElement | null;
    if (erro) {
      erro.textContent = "A instrução é obrigatória para reabrir.";
      erro.hidden = false;
    }
    return;
  }
  avisar();
  for (const b of main.querySelectorAll<HTMLButtonElement>("button[data-acao]")) b.disabled = true;
  let recusa: MotivoDeRecusaEmJson | undefined;
  try {
    recusa = await api<MotivoDeRecusaEmJson | undefined>(botao.dataset.caminho ?? "", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reabrir ? { instrucao } : {}),
      signal,
    });
  } catch (falha) {
    mostrarErro(falha);
  }
  if (signal.aborted) return;
  await carregar(main, params, signal);
  if (recusa) avisar(textoDoMotivoDeRecusa(recusa));
}

/**
 * Cancelar abre e fecha a confirmação sem pedido algum; confirmar ou arquivar envia e leva ao quadro, onde a demanda
 * (e as dependentes) aparece com o estado devolvido ou some. Com erro do servidor, o aviso traz a orientação dele e a
 * página se redesenha com o estado atual.
 */
async function agirNaDemanda(botao: HTMLButtonElement, main: HTMLElement): Promise<void> {
  const acao = botao.dataset.demanda;
  if (acao === "abrir-cancelar" || acao === "voltar") {
    const confirmacao = main.querySelector<HTMLElement>("[data-confirmar-cancelar]");
    if (confirmacao) confirmacao.hidden = acao === "voltar";
    return;
  }
  avisar();
  for (const b of main.querySelectorAll<HTMLButtonElement>("button[data-demanda]")) b.disabled = true;
  try {
    await api(botao.dataset.caminho ?? "", { method: "POST" });
    irPara("/home");
  } catch (falha) {
    mostrarErro(falha);
    const id = main.querySelector(".dm-cabeca .id")?.textContent ?? "";
    desenharPagina(main, await api<PaginaDaDemanda>(`/api/demandas/${encodeURIComponent(id)}`));
  }
}
