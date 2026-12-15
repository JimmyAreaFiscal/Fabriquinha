/**
 * Mesa de Trabalho no DOM: lê `GET /api/inicio` e `GET /api/demandas`, monta a constelação e a anima no SVG a cada
 * quadro, com as luas girando em volta dos planetas e os planetas das demandas bloqueadas em volta de quem as bloqueia.
 * O clique num planeta aproxima a câmera dele e abre o painel da demanda, com o que `GET /api/demandas/:id` diz dela.
 * O app.ts a chama de novo a cada 5 s: a leitura nova só mira os corpos, sem redesenhar a página, e o que mudou entra
 * na linha "Agora". Os testes de ponta a ponta (e2e/) o exercitam.
 */
import type { BoardDeDemandas, PaginaDaDemanda } from "../../../system/api/contrato/demanda.ts";
import type { DadosDoInicio } from "../../../system/api/contrato/inicio.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { api } from "../../dom.ts";
import { CameraDoCeu, escalaDosRotulos, type PalcoDoCeu, zoomParaEnquadrar } from "./camera/camera.ts";
import {
  aplicarVistaNoCeu,
  type CeuNaPagina,
  CLASSE_DO_PAINEL_ABERTO,
  ligarControlesDaCamera,
  medirPalco,
  zoomDeRepousoNoPalco,
} from "./camera/camera-montar.ts";
import { CenaDaConstelacao } from "./cena.ts";
import { type Constelacao, type EventoDaMesa, eventosDaMudanca, montarConstelacao } from "./constelacao.ts";
import { INTERVALO_DO_PASSO_MS } from "./fisica.ts";
import { eventosRecentes, paginaDaMesa, resumoDaMesa, rotuloDaPausa } from "./mesa.ts";
import { type LeituraDaDemanda, painelDaDemanda } from "./painel/painel.ts";
import { desenharQuadro } from "./quadro/desenhar-quadro.ts";
import { parteDaMesa } from "./quadro/parte-da-mesa.ts";

const PASSOS_MAXIMOS_POR_QUADRO = 5;
const EVENTOS_GUARDADOS = 3;

/** A demanda do planeta selecionado e o que já se leu da página dela. */
interface SelecaoDaMesa {
  demanda: string;
  leitura: LeituraDaDemanda;
}

interface MesaAberta extends CeuNaPagina {
  sinal: AbortSignal;
  cena: CenaDaConstelacao;
  camera: CameraDoCeu;
  constelacao: Constelacao;
  eventos: EventoDaMesa[];
  pausado: boolean;
  /** O relógio do céu, em ms: só anda com o céu em movimento, para a pausa congelar as órbitas onde estão. */
  relogioDoCeu: number;
  palco: PalcoDoCeu;
  /** O zoom com que o sistema do planeta selecionado foi enquadrado: só um enquadramento diferente desfaz o zoom que o Auditor ajustou. */
  zoomDoEnquadramento: number;
  selecao: SelecaoDaMesa | undefined;
  htmlDoPainel: string;
}

let mesaAberta: MesaAberta | undefined;

function desenharTextos(mesa: MesaAberta): void {
  const resumo = resumoDaMesa(mesa.constelacao, Date.now());
  parteDaMesa(mesa.raiz, "[data-resumo]", HTMLElement).innerHTML = resumo;
  parteDaMesa(mesa.raiz, "[data-resumo-da-tela-cheia]", HTMLElement).innerHTML = resumo;
  parteDaMesa(mesa.raiz, "[data-eventos]", HTMLElement).innerHTML = eventosRecentes(mesa.eventos);
  parteDaMesa(mesa.raiz, "[data-vazia]", HTMLElement).hidden = mesa.constelacao.planetas.length > 0;
  const botao = parteDaMesa(mesa.raiz, "[data-pausar]", HTMLButtonElement);
  botao.textContent = rotuloDaPausa(mesa.pausado);
  botao.setAttribute("aria-pressed", String(mesa.pausado));
}

/** Pausado, o céu assenta de uma vez e fica parado; andando, o laço de quadros o move. */
function assentarSePausado(mesa: MesaAberta): void {
  if (mesa.pausado) mesa.cena.assentar(mesa.relogioDoCeu);
}

/** Redesenha o painel da demanda selecionada, só quando o conteúdo mudou, sem perder a rolagem dele. */
function desenharPainel(mesa: MesaAberta): void {
  const planeta = mesa.constelacao.planetas.find((doCeu) => doCeu.demanda === mesa.selecao?.demanda);
  if (!mesa.selecao || !planeta) return;
  const html = painelDaDemanda(planeta, mesa.constelacao, mesa.selecao.leitura, Date.now());
  if (html === mesa.htmlDoPainel) return;
  const rolagem = mesa.painel.scrollTop;
  mesa.painel.innerHTML = html;
  mesa.painel.scrollTop = rolagem;
  mesa.htmlDoPainel = html;
}

/** Mede o palco como ele está agora e diz à câmera o zoom do céu em repouso nele. */
function medirOPalcoDeNovo(mesa: MesaAberta): void {
  mesa.palco = medirPalco(mesa);
  mesa.camera.repousarEm(zoomDeRepousoNoPalco(mesa.palco));
}

/**
 * Com a câmera seguindo o planeta selecionado, aproxima até o sistema dele caber no que o painel não cobre do palco.
 * Com o mesmo enquadramento de antes, fica o zoom que o Auditor ajustou.
 */
function enquadrarSelecao(mesa: MesaAberta): void {
  medirOPalcoDeNovo(mesa);
  const sistema = mesa.selecao ? mesa.cena.sistemaDoPlaneta(mesa.selecao.demanda) : undefined;
  if (!sistema || !mesa.camera.estaSeguindo()) return;
  const zoomDoEnquadramento = zoomParaEnquadrar(sistema, mesa.palco);
  if (zoomDoEnquadramento === mesa.zoomDoEnquadramento) return;
  mesa.zoomDoEnquadramento = zoomDoEnquadramento;
  mesa.camera.seguirPlaneta(zoomDoEnquadramento);
}

/** A página da demanda; a leitura que falha vira a mensagem do erro, que o painel mostra no lugar da descrição. */
async function lerPaginaDaDemanda(demanda: string, sinal: AbortSignal): Promise<LeituraDaDemanda> {
  try {
    const pagina = await api<PaginaDaDemanda>(`/api/demandas/${encodeURIComponent(demanda)}`, { signal: sinal });
    return { situacao: "lida", pagina };
  } catch (erro) {
    return { erro: erro instanceof Error ? erro.message : String(erro) };
  }
}

/** Lê de novo a página da demanda selecionada; a resposta de uma seleção que já mudou, ou de uma página que saiu, é descartada. */
async function atualizarLeituraDaSelecao(mesa: MesaAberta): Promise<void> {
  const { selecao } = mesa;
  if (!selecao) return;
  const leitura = await lerPaginaDaDemanda(selecao.demanda, mesa.sinal);
  if (mesa.selecao !== selecao || mesa.sinal.aborted) return;
  selecao.leitura = leitura;
  desenharPainel(mesa);
  enquadrarSelecao(mesa);
}

function fecharPainel(mesa: MesaAberta): boolean {
  if (!mesa.selecao) return false;
  mesa.selecao = undefined;
  mesa.cena.selecionar(undefined);
  mesa.painel.classList.remove(CLASSE_DO_PAINEL_ABERTO);
  mesa.painel.inert = true;
  medirOPalcoDeNovo(mesa);
  mesa.camera.voltarAoCeuInteiro();
  return true;
}

/** Seleciona o planeta da demanda: o painel abre com o que o céu já sabe, a câmera o segue e a página dela é lida. */
function selecionarDemanda(mesa: MesaAberta, demanda: string): void {
  if (mesa.selecao?.demanda === demanda) return;
  const sistema = mesa.cena.sistemaDoPlaneta(demanda);
  if (!sistema) return;
  mesa.selecao = { demanda, leitura: { situacao: "carregando" } };
  mesa.cena.selecionar(demanda);
  desenharPainel(mesa);
  mesa.painel.scrollTop = 0;
  mesa.painel.classList.add(CLASSE_DO_PAINEL_ABERTO);
  mesa.painel.inert = false;
  medirOPalcoDeNovo(mesa);
  mesa.zoomDoEnquadramento = zoomParaEnquadrar(sistema, mesa.palco);
  mesa.camera.seguirPlaneta(mesa.zoomDoEnquadramento);
  void atualizarLeituraDaSelecao(mesa);
}

function animar(mesa: MesaAberta): void {
  let ultimoInstante = performance.now();
  let tempoAcumulado = 0;
  const desenharProximoQuadro = (instante: number): void => {
    if (mesa.sinal.aborted) return;
    const intervalo = instante - ultimoInstante;
    ultimoInstante = instante;
    if (!mesa.pausado) {
      mesa.relogioDoCeu += intervalo;
      tempoAcumulado += intervalo;
      for (let passo = 0; tempoAcumulado >= INTERVALO_DO_PASSO_MS && passo < PASSOS_MAXIMOS_POR_QUADRO; passo += 1) {
        mesa.cena.avancar(mesa.relogioDoCeu);
        tempoAcumulado -= INTERVALO_DO_PASSO_MS;
      }
      tempoAcumulado = Math.min(tempoAcumulado, INTERVALO_DO_PASSO_MS);
    }
    const planetaSeguido = mesa.selecao
      ? mesa.cena.posicaoDoPlaneta(mesa.selecao.demanda, mesa.relogioDoCeu)
      : undefined;
    mesa.camera.avancar(intervalo, planetaSeguido, mesa.palco);
    const vista = mesa.camera.vista();
    aplicarVistaNoCeu(mesa, vista, mesa.palco);
    desenharQuadro(mesa.raiz, mesa.cena.quadro(mesa.relogioDoCeu, escalaDosRotulos(vista.zoom, mesa.palco)));
    requestAnimationFrame(desenharProximoQuadro);
  };
  requestAnimationFrame(desenharProximoQuadro);
}

const demandaDoPlanetaDoEvento = (evento: Event): string | undefined =>
  evento.target instanceof Element ? evento.target.closest<SVGElement>(".planeta")?.dataset.demanda : undefined;

/** O clique no planeta, ou Enter e espaço com o foco nele, seleciona a demanda; o × do painel a solta. */
function ligarSelecao(mesa: MesaAberta): void {
  const camadaDosPlanetas = parteDaMesa(mesa.raiz, "[data-camada='planetas']", SVGGElement);
  camadaDosPlanetas.addEventListener(
    "click",
    (evento) => {
      const demanda = demandaDoPlanetaDoEvento(evento);
      if (demanda !== undefined) selecionarDemanda(mesa, demanda);
    },
    { signal: mesa.sinal },
  );
  camadaDosPlanetas.addEventListener(
    "keydown",
    (evento) => {
      const demanda = demandaDoPlanetaDoEvento(evento);
      if (demanda === undefined || (evento.key !== "Enter" && evento.key !== " ")) return;
      evento.preventDefault();
      selecionarDemanda(mesa, demanda);
    },
    { signal: mesa.sinal },
  );
  mesa.painel.addEventListener(
    "click",
    (evento) => {
      if (evento.target instanceof Element && evento.target.closest("[data-fechar-painel]")) fecharPainel(mesa);
    },
    { signal: mesa.sinal },
  );
}

function abrirMesa(main: HTMLElement, sinal: AbortSignal, constelacao: Constelacao): MesaAberta {
  const pausado = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const agora = Date.now();
  main.innerHTML = paginaDaMesa(constelacao, pausado, agora);
  const raiz = parteDaMesa(main, "[data-mesa]", HTMLElement);
  const ceuNaPagina: CeuNaPagina = {
    raiz,
    ceu: parteDaMesa(raiz, "[data-ceu]", HTMLElement),
    svg: parteDaMesa(raiz, "[data-svg]", SVGSVGElement),
    painel: parteDaMesa(raiz, "[data-painel]", HTMLElement),
  };
  const cena = new CenaDaConstelacao();
  cena.sincronizar(constelacao, agora);
  cena.assentar(agora);
  const mesa: MesaAberta = {
    ...ceuNaPagina,
    sinal,
    cena,
    camera: new CameraDoCeu(),
    constelacao,
    eventos: [],
    pausado,
    relogioDoCeu: agora,
    palco: medirPalco(ceuNaPagina),
    zoomDoEnquadramento: 1,
    selecao: undefined,
    htmlDoPainel: "",
  };
  medirOPalcoDeNovo(mesa);
  aplicarVistaNoCeu(mesa, mesa.camera.vista(), mesa.palco);
  desenharQuadro(raiz, cena.quadro(agora, escalaDosRotulos(mesa.camera.vista().zoom, mesa.palco)));
  ligarSelecao(mesa);
  ligarControlesDaCamera(mesa, {
    camera: mesa.camera,
    sinal,
    aoPedirOCeuInteiro: () => {
      fecharPainel(mesa);
      mesa.camera.voltarAoCeuInteiro();
    },
    aoPedirParaFecharOPainel: () => fecharPainel(mesa),
    aoMudarOTamanhoDoPalco: () => {
      enquadrarSelecao(mesa);
    },
  });
  parteDaMesa(raiz, "[data-pausar]", HTMLButtonElement).addEventListener(
    "click",
    () => {
      mesa.pausado = !mesa.pausado;
      desenharTextos(mesa);
      assentarSePausado(mesa);
    },
    { signal: sinal },
  );
  animar(mesa);
  return mesa;
}

function atualizarMesa(mesa: MesaAberta, constelacao: Constelacao): void {
  mesa.eventos = [...eventosDaMudanca(mesa.constelacao, constelacao).reverse(), ...mesa.eventos].slice(
    0,
    EVENTOS_GUARDADOS,
  );
  mesa.constelacao = constelacao;
  mesa.cena.sincronizar(constelacao, mesa.relogioDoCeu);
  desenharTextos(mesa);
  assentarSePausado(mesa);
  if (mesa.selecao && !mesa.cena.sistemaDoPlaneta(mesa.selecao.demanda)) fecharPainel(mesa);
  desenharPainel(mesa);
  enquadrarSelecao(mesa);
  void atualizarLeituraDaSelecao(mesa);
}

/** A página `/mesa`: a primeira leitura monta o céu; as seguintes, na mesma visita, só atualizam a constelação. */
export async function montarMesa(main: HTMLElement, _params: Parametros, signal: AbortSignal): Promise<void> {
  const [dados, board] = await Promise.all([
    api<DadosDoInicio>("/api/inicio", { signal }),
    api<BoardDeDemandas>("/api/demandas", { signal }),
  ]);
  const constelacao = montarConstelacao(dados, board);
  if (mesaAberta?.sinal === signal && main.contains(mesaAberta.raiz)) atualizarMesa(mesaAberta, constelacao);
  else mesaAberta = abrirMesa(main, signal, constelacao);
}
