/**
 * Ambientes (F7 §4.4) como funções puras: uma caixa por container do conjunto, com o uso de CPU e de memória contra o
 * limite de cada container, o estado, a sessão ativa e a demanda no rodapé. O DOM e a rede ficam em ambientes-montar.ts.
 */
import type { AmbientesEmUso } from "../../../system/api/contrato/ambientes.ts";
import type { SessaoDeDemanda } from "../../../system/api/contrato/sessoes/historico.ts";
import { caminhoDaDemanda, caminhoDaSessao, escapar, ha, plural } from "../../apresentacao/render.ts";
import { rotuloDaEtapa } from "../../apresentacao/etapas.ts";

type ContainerEmUso = AmbientesEmUso["containers"][number];

/** Os limites com que cada container do conjunto nasce, da Configuração do Ambiente. */
export interface LimiteDoContainer {
  cpus: number;
  memoria_mb: number;
}

/** O que a página junta ao conjunto: o limite de cada container, as sessões ativas e o agora do navegador. */
export interface ContextoDosAmbientes {
  limite: LimiteDoContainer;
  sessoesAtivas: readonly SessaoDeDemanda[];
  agora: number;
}

const FORMATO_DAS_CPUS = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const FORMATO_DO_LIMITE = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const FORMATO_DOS_MEGABYTES = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const FORMATO_DOS_GIGABYTES = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MEGABYTES_POR_GIGABYTE = 1024;

/** A memória em MB até 1 GB e em GB a partir dele, separada em valor e unidade para o número sair grande. */
function memoriaLegivel(megabytes: number): [valor: string, unidade: string] {
  return megabytes < MEGABYTES_POR_GIGABYTE
    ? [FORMATO_DOS_MEGABYTES.format(megabytes), "MB"]
    : [FORMATO_DOS_GIGABYTES.format(megabytes / MEGABYTES_POR_GIGABYTE), "GB"];
}

/** O limite de memória por extenso, sem casas que não existem: `4 GB`, `2,5 GB`, `512 MB`. */
const limiteDeMemoriaLegivel = (megabytes: number): string =>
  megabytes < MEGABYTES_POR_GIGABYTE
    ? `${FORMATO_DOS_MEGABYTES.format(megabytes)} MB`
    : `${FORMATO_DO_LIMITE.format(megabytes / MEGABYTES_POR_GIGABYTE)} GB`;

const limiteDeCpusLegivel = (cpus: number): string => `${FORMATO_DO_LIMITE.format(cpus)} CPUs`;

const temAgenteRodando = (container: ContainerEmUso): boolean => container.ticket !== null;

/** O estado que a caixa mostra: rodando enquanto há ticket em execução, parado entre um ticket e outro. */
function chipDoEstado(container: ContainerEmUso): string {
  if (temAgenteRodando(container)) return '<span class="pill pill-rodando">rodando</span>';
  if (container.estado === "alocado") return '<span class="pill pill-neutro">parado</span>';
  const classeDoChip = container.estado === "sujo" ? "pill-aguarda" : "pill-neutro";
  return `<span class="pill ${classeDoChip}">${container.estado}</span>`;
}

const nomeDaCaixa = ({ slot, id }: ContainerEmUso): string =>
  slot === null ? `<span class="mono">${escapar(id)}</span>` : `Slot ${String(slot)}`;

/** Um recurso: o valor grande, a unidade com o limite, a barra grossa e quanto do limite o uso ocupa. */
function recursoContraOLimite(
  rotulo: string,
  usado: number,
  limite: number,
  [valor, unidadeELimite]: [string, string],
) {
  const porcentagem = Math.round((usado / limite) * 100);
  const marcaDeExcesso = porcentagem > 100 ? " acima-do-limite" : "";
  return `<div class="recurso"><span class="recurso-rotulo">${rotulo}</span><span class="recurso-medida"><strong>${valor}</strong><span>${unidadeELimite}</span></span><span class="barra-recurso${marcaDeExcesso}"><span style="width: ${String(Math.min(porcentagem, 100))}%"></span></span><span class="recurso-rotulo">${String(porcentagem)}% do limite</span></div>`;
}

function recursosMedidos({ medido }: ContainerEmUso, limite: LimiteDoContainer): string {
  if (medido === null)
    return '<div class="recursos-do-slot"><p class="muted sem-medida">O docker não respondeu a medida agora.</p></div>';
  const cpu = recursoContraOLimite("CPU", medido.cpus, limite.cpus, [
    FORMATO_DAS_CPUS.format(medido.cpus),
    `de ${limiteDeCpusLegivel(limite.cpus)}`,
  ]);
  const [valorDaMemoria, unidadeDaMemoria] = memoriaLegivel(medido.memoria_mb);
  const memoria = recursoContraOLimite("Memória", medido.memoria_mb, limite.memoria_mb, [
    valorDaMemoria,
    `${unidadeDaMemoria} de ${limiteDeMemoriaLegivel(limite.memoria_mb)}`,
  ]);
  return `<div class="recursos-do-slot">${cpu}${memoria}</div>`;
}

/** A sessão ativa do ticket que roda no container; o container pode listar mais de um ticket, separados por vírgula. */
function sessaoAtivaDoContainer(
  { ticket }: ContainerEmUso,
  sessoesAtivas: readonly SessaoDeDemanda[],
): SessaoDeDemanda | undefined {
  const ticketsDoContainer = new Set(ticket?.split(", "));
  return sessoesAtivas.find((sessao) => ticketsDoContainer.has(sessao.ticket));
}

/** A etapa e há quanto tempo a sessão ativa começou, com o link para ela; sem ticket rodando, nenhum agente agora. */
function linhaDaSessao(container: ContainerEmUso, sessao: SessaoDeDemanda | undefined, agora: number): string {
  if (sessao === undefined) return temAgenteRodando(container) ? "" : "<span>Nenhum agente agora</span>";
  return `<span class="sessao-do-slot"><span class="etapa-do-slot">${escapar(rotuloDaEtapa(sessao.etapa))}</span><a href="${caminhoDaSessao(sessao.sessao)}">${ha(sessao.inicio, agora)} →</a></span>`;
}

/** O rodapé pequeno: a sessão ativa e a demanda numa linha, com o título inteiro e a worktree no title. */
function rodapeDoSlot(container: ContainerEmUso, { sessoesAtivas, agora }: ContextoDosAmbientes): string {
  const { demanda, ticket, worktree, caminho_completo_da_worktree, branch } = container;
  if (demanda === null) return '<div class="rodape-do-slot"><span>Nenhuma demanda</span></div>';
  const sessao = sessaoAtivaDoContainer(container, sessoesAtivas);
  const textoCortado = sessao?.titulo ?? worktree;
  const tituloInteiro = [sessao?.titulo ?? null, caminho_completo_da_worktree, branch]
    .filter((parte) => parte !== null)
    .join("\n");
  const textoDaDemanda = textoCortado === null ? "" : `<span class="corta">${escapar(textoCortado)}</span>`;
  return `<div class="rodape-do-slot">${linhaDaSessao(container, sessao, agora)}<a class="demanda-do-slot" href="${caminhoDaDemanda(demanda)}" title="${escapar(tituloInteiro)}"><span class="id">${escapar(ticket ?? demanda)}</span>${textoDaDemanda}</a></div>`;
}

function caixaDoContainer(container: ContainerEmUso, contexto: ContextoDosAmbientes): string {
  return `<article class="slot" data-container="${escapar(container.id)}"><div class="cabeca-do-slot"><h2>${nomeDaCaixa(container)}</h2>${chipDoEstado(container)}</div>${recursosMedidos(container, contexto.limite)}${rodapeDoSlot(container, contexto)}</article>`;
}

/** A imagem dos containers, uma vez no topo: a tag de hash longo sai encurtada, inteira no title. */
function imagemDosContainers(containers: readonly ContainerEmUso[]): string {
  const imagens = [...new Set(containers.map(({ imagem }) => imagem))];
  return imagens
    .map((imagem) => {
      const tag = imagem.slice(imagem.lastIndexOf(":") + 1);
      const nomeCurto = imagem.includes(":") && tag.length > 12 ? tag.slice(0, 8) : imagem;
      return `<span class="imagem-dos-slots" title="${escapar(imagem)}">imagem ${escapar(nomeCurto)}</span>`;
    })
    .join("");
}

function resumoDoConjunto(containers: readonly ContainerEmUso[], limite: LimiteDoContainer): string {
  const comAgente = containers.filter(temAgenteRodando).length;
  const limites = `cada slot tem ${limiteDeCpusLegivel(limite.cpus)} e ${limiteDeMemoriaLegivel(limite.memoria_mb)}`;
  return `${plural(containers.length, "slot", "slots")} · ${String(comAgente)} com agente rodando · ${limites} · atualiza a cada 5 s`;
}

/** A página `/ambientes`: no `host_local` diz que não há containers; no `container`, uma caixa por container do conjunto. */
export function paginaDeAmbientes({ tipo, containers }: AmbientesEmUso, contexto: ContextoDosAmbientes): string {
  const cabeca = (subtitulo: string, imagens = "") =>
    `<div class="cabeca-pagina cabeca-dos-ambientes"><div class="titulo-e-resumo"><h1>Ambientes</h1>${subtitulo}</div>${imagens}</div>`;
  if (tipo === "host_local") return `${cabeca("")}<p class="muted">O trabalho roda no host: não há containers.</p>`;
  if (containers.length === 0)
    return `${cabeca('<span class="muted">atualiza a cada 5 s</span>')}<p class="muted">Nenhum container no conjunto.</p>`;
  const caixas = containers.map((container) => caixaDoContainer(container, contexto)).join("");
  return `${cabeca(`<span class="muted">${resumoDoConjunto(containers, contexto.limite)}</span>`, imagemDosContainers(containers))}<div class="slots">${caixas}</div>`;
}
