/**
 * Ambientes (F7 §4.4) como funções puras: uma caixa por container do conjunto, com o uso de CPU e de memória em
 * destaque, o estado e o que roda nele no rodapé. O DOM e a rede ficam em ambientes-montar.ts.
 */
import type { AmbientesEmUso } from "../../../system/api/contrato/ambientes.ts";
import { caminhoDaDemanda, escapar, plural } from "../../apresentacao/render.ts";

type ContainerEmUso = AmbientesEmUso["containers"][number];

const FORMATO_DAS_CPUS = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const FORMATO_DOS_MEGABYTES = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const FORMATO_DOS_GIGABYTES = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MEGABYTES_POR_GIGABYTE = 1024;

/** A memória em MB até 1 GB e em GB a partir dele, separada em valor e unidade para o número sair grande. */
function memoriaLegivel(megabytes: number): [valor: string, unidade: string] {
  return megabytes < MEGABYTES_POR_GIGABYTE
    ? [FORMATO_DOS_MEGABYTES.format(megabytes), "MB"]
    : [FORMATO_DOS_GIGABYTES.format(megabytes / MEGABYTES_POR_GIGABYTE), "GB"];
}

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

function recurso(rotulo: string, [valor, unidade]: [string, string]): string {
  return `<div class="recurso"><span class="recurso-rotulo">${rotulo}</span><span class="recurso-medida"><strong>${valor}</strong><span>${unidade}</span></span></div>`;
}

function recursosMedidos({ medido }: ContainerEmUso): string {
  if (medido === null)
    return '<div class="recursos-do-slot"><p class="muted sem-medida">O docker não respondeu a medida agora.</p></div>';
  const cpu = recurso("CPU", [FORMATO_DAS_CPUS.format(medido.cpus), "CPUs"]);
  return `<div class="recursos-do-slot">${cpu}${recurso("Memória", memoriaLegivel(medido.memoria_mb))}</div>`;
}

/** O rodapé pequeno: se há agente agora e a demanda que ocupa o container, com a worktree inteira no title. */
function rodapeDoSlot(container: ContainerEmUso): string {
  const { demanda, ticket, worktree, caminho_completo_da_worktree, branch } = container;
  if (demanda === null) return '<div class="rodape-do-slot"><span>Nenhuma demanda</span></div>';
  const linhaDoAgente = temAgenteRodando(container) ? "" : "<span>Nenhum agente agora</span>";
  const tituloDaDemanda = [caminho_completo_da_worktree, branch].filter((parte) => parte !== null).join("\n");
  const endereco = escapar(ticket ?? demanda);
  const ondeRoda = worktree === null ? "" : `<span class="corta">${escapar(worktree)}</span>`;
  return `<div class="rodape-do-slot">${linhaDoAgente}<a class="demanda-do-slot" href="${caminhoDaDemanda(demanda)}" title="${escapar(tituloDaDemanda)}"><span class="id">${endereco}</span>${ondeRoda}</a></div>`;
}

function caixaDoContainer(container: ContainerEmUso): string {
  return `<article class="slot" data-container="${escapar(container.id)}"><div class="cabeca-do-slot"><h2>${nomeDaCaixa(container)}</h2>${chipDoEstado(container)}</div>${recursosMedidos(container)}${rodapeDoSlot(container)}</article>`;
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

function resumoDoConjunto(containers: readonly ContainerEmUso[]): string {
  const comAgente = containers.filter(temAgenteRodando).length;
  return `${plural(containers.length, "slot", "slots")} · ${String(comAgente)} com agente rodando · atualiza a cada 5 s`;
}

/** A página `/ambientes`: no `host_local` diz que não há containers; no `container`, uma caixa por container do conjunto. */
export function paginaDeAmbientes({ tipo, containers }: AmbientesEmUso): string {
  const cabeca = (subtitulo: string, imagens = "") =>
    `<div class="cabeca-pagina cabeca-dos-ambientes"><div class="titulo-e-resumo"><h1>Ambientes</h1>${subtitulo}</div>${imagens}</div>`;
  if (tipo === "host_local") return `${cabeca("")}<p class="muted">O trabalho roda no host: não há containers.</p>`;
  if (containers.length === 0)
    return `${cabeca('<span class="muted">atualiza a cada 5 s</span>')}<p class="muted">Nenhum container no conjunto.</p>`;
  return `${cabeca(`<span class="muted">${resumoDoConjunto(containers)}</span>`, imagemDosContainers(containers))}<div class="slots">${containers.map(caixaDoContainer).join("")}</div>`;
}
