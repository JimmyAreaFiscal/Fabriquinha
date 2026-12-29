/**
 * A aba Memória de uma persona como funções puras: o `memoria.md`, o editor com o histórico, as entradas e os
 * reprocessamentos. O DOM e a rede ficam em personas-montar.ts.
 */
import type {
  HistoricoDoArquivoDaMemoria,
  ListaDaMemoriaDaPersona,
  ListaDeEntradasDaMemoria,
  ListaDeReprocessamentosDaMemoria,
  VersaoDoArquivoDaMemoria,
} from "../../../system/api/contrato/personas.ts";
import { caminhoDaDemanda, diaMes, escapar, hora } from "../../apresentacao/render.ts";
import { type Erros, idDe, marca } from "../configuracao/configuracao.ts";

interface ArquivoAbertoDaMemoria {
  arquivo: string;
  historico: HistoricoDoArquivoDaMemoria;
  conteudo: string;
  erro?: string;
  erroDaReversao?: string;
}

/** O que a aba Memória mostra além da lista de arquivos: entradas, reprocessamentos e o estado dos formulários. */
export interface EdicaoDaMemoria {
  entradas: ListaDeEntradasDaMemoria;
  reprocessamentos: ListaDeReprocessamentosDaMemoria;
  aberto?: ArquivoAbertoDaMemoria;
}

export type ModoDaAba = "edicao" | "somente-leitura";

export const MEMORIA_SEM_EDICAO: EdicaoDaMemoria = {
  entradas: [],
  reprocessamentos: [],
};

const ARQUIVO_DA_MEMORIA = "memoria.md";
const MEMORIA_AINDA_SEM_VERSAO: ArquivoAbertoDaMemoria = { arquivo: ARQUIVO_DA_MEMORIA, historico: [], conteudo: "" };

const RESULTADO_DO_REPROCESSAMENTO = {
  sucesso: ["Sucesso", "pill-ok"],
  falha: ["Falhou", "pill-falha"],
} as const;

const errosDoCampo = (campo: string, mensagem: string | undefined): Erros =>
  new Map(mensagem === undefined ? [] : [[campo, [mensagem]]]);

const instanteDaMemoria = (em: string): string => `<time datetime="${escapar(em)}">${diaMes(em)} ${hora(em)}</time>`;

const linkParaDemanda = (demanda: string, referencia = demanda): string =>
  `<a href="${caminhoDaDemanda(demanda)}${referencia === demanda ? "" : `#${escapar(referencia)}`}">${escapar(referencia)}</a>`;

function origemDaVersao({ origem, referencia }: VersaoDoArquivoDaMemoria): string {
  if (referencia === undefined) return origem;
  if (origem === "reprocessamento") return `${origem} ${linkParaDemanda(referencia)}`;
  return `${origem} (versão ${escapar(referencia)})`;
}

function linhaDoArquivoDaMemoria(versao: VersaoDoArquivoDaMemoria): string {
  const primeiraLinha = (versao.conteudo ?? "").split("\n", 1).join("");
  return `<tr><td><button type="button" class="btn mono" data-abrir="${escapar(versao.arquivo)}">${escapar(versao.arquivo)}</button></td><td class="corta" title="${escapar(primeiraLinha)}">${escapar(primeiraLinha)}</td><td>${String(versao.versao)}</td><td>${origemDaVersao(versao)}</td><td>${instanteDaMemoria(versao.em)}</td></tr>`;
}

function listaDeArquivosDaMemoria(arquivos: ListaDaMemoriaDaPersona): string {
  if (arquivos.length === 0) return '<p class="muted">Nenhum arquivo na memória.</p>';
  return `<div class="rola"><table class="tabela tabela-memoria"><thead><tr><th>Arquivo</th><th>Primeira linha</th><th>Versão</th><th>Origem</th><th>Última mudança</th></tr></thead><tbody>${arquivos.map(linhaDoArquivoDaMemoria).join("")}</tbody></table></div>`;
}

function versaoDoHistoricoDaMemoria(versao: VersaoDoArquivoDaMemoria, atual: number, modo: ModoDaAba): string {
  const reverter =
    versao.versao === atual || modo === "somente-leitura"
      ? ""
      : `<button type="button" class="btn" data-reverter="${String(versao.versao)}">Reverter</button>`;
  const conteudo = versao.conteudo === undefined ? "apagado" : escapar(versao.conteudo);
  return `<li><div class="versao-da-memoria"><strong>versão ${String(versao.versao)}</strong><span>${origemDaVersao(versao)}</span>${instanteDaMemoria(versao.em)}${reverter}</div><details><summary>Conteúdo</summary><pre>${conteudo}</pre></details></li>`;
}

function formularioDoArquivoDaMemoria({ arquivo, conteudo, erro }: ArquivoAbertoDaMemoria): string {
  const campo = marca(errosDoCampo("conteudo", erro), "conteudo", "memoria-editar");
  return `<form class="form" data-memoria-editar="${escapar(arquivo)}" novalidate>
    <h3 class="mono">${escapar(arquivo)}</h3>
    <div class="campo largo${campo.classe}"><label for="${idDe("conteudo", "memoria-editar")}">Conteúdo de ${escapar(arquivo)}</label><textarea id="${idDe("conteudo", "memoria-editar")}" name="conteudo" rows="10"${campo.aria}>${escapar(conteudo)}</textarea>${campo.msg}</div>
    <div class="rodape-form"><button type="submit" class="btn btn-primario">Salvar</button></div>
  </form>`;
}

function conteudoDoArquivoDaMemoria({ arquivo, conteudo }: ArquivoAbertoDaMemoria): string {
  return `<h3 class="mono">${escapar(arquivo)}</h3><pre class="prompt-da-persona">${escapar(conteudo)}</pre>`;
}

function arquivoAbertoDaMemoria(aberto: ArquivoAbertoDaMemoria | undefined, modo: ModoDaAba): string {
  if (aberto === undefined) return "";
  const { arquivo, historico, erroDaReversao } = aberto;
  const atual = Math.max(...historico.map((versao) => versao.versao));
  const versoes = [...historico].reverse().map((versao) => versaoDoHistoricoDaMemoria(versao, atual, modo));
  const falhaDaReversao = marca(errosDoCampo("reversao", erroDaReversao), "reversao", "memoria-editar");
  const conteudoAberto =
    modo === "somente-leitura" ? conteudoDoArquivoDaMemoria(aberto) : formularioDoArquivoDaMemoria(aberto);
  return `${conteudoAberto}
  <h3>Histórico de ${escapar(arquivo)}</h3>${falhaDaReversao.msg}<ol class="historico-da-memoria">${versoes.join("")}</ol>`;
}

function origemDaEntradaDaMemoria({ demanda_id, rodada_id, ticket_id }: ListaDeEntradasDaMemoria[number]): string {
  if (ticket_id !== undefined) return linkParaDemanda(demanda_id, `${demanda_id}.T${String(ticket_id)}`);
  if (rodada_id !== undefined) return linkParaDemanda(demanda_id, `${demanda_id}.R${String(rodada_id)}`);
  return linkParaDemanda(demanda_id);
}

function itemDaEntradaDaMemoria(entrada: ListaDeEntradasDaMemoria[number]): string {
  return `<li><code>${entrada.fonte}</code> ${instanteDaMemoria(entrada.em)} ${origemDaEntradaDaMemoria(entrada)}<pre>${escapar(entrada.texto)}</pre></li>`;
}

function entradasDaMemoria(entradas: ListaDeEntradasDaMemoria): string {
  const pendentes = entradas.filter((entrada) => entrada.reprocessamento_id === undefined);
  const incorporadas = entradas.filter((entrada) => entrada.reprocessamento_id !== undefined);
  const listaDePendentes =
    pendentes.length === 0
      ? '<p class="muted">Nenhuma entrada pendente.</p>'
      : `<ul class="entradas-da-memoria">${pendentes.map(itemDaEntradaDaMemoria).join("")}</ul>`;
  return `${listaDePendentes}<details class="entradas-incorporadas"><summary>Incorporadas (${String(incorporadas.length)})</summary><ul class="entradas-da-memoria">${incorporadas.map(itemDaEntradaDaMemoria).join("")}</ul></details>`;
}

function linhaDoReprocessamentoDaMemoria(
  persona: string,
  { demanda_id, resultado, motivo, em }: ListaDeReprocessamentosDaMemoria[number],
): string {
  const [rotulo, classe] = RESULTADO_DO_REPROCESSAMENTO[resultado];
  return `<tr><td>${instanteDaMemoria(em)}</td><td>${escapar(persona)}</td><td><span class="pill ${classe}">${rotulo}</span></td><td>${linkParaDemanda(demanda_id)}</td><td>${escapar(motivo ?? "")}</td></tr>`;
}

function reprocessamentosDaMemoria(persona: string, reprocessamentos: ListaDeReprocessamentosDaMemoria): string {
  if (reprocessamentos.length === 0) return '<p class="muted">Nenhum reprocessamento.</p>';
  return `<div class="rola"><table class="tabela tabela-reprocessamentos"><thead><tr><th>Quando</th><th>Persona</th><th>Resultado</th><th>Demanda</th><th>Motivo da falha</th></tr></thead><tbody>${reprocessamentos.map((reprocessamento) => linhaDoReprocessamentoDaMemoria(persona, reprocessamento)).join("")}</tbody></table></div>`;
}

/** A aba Memória: o `memoria.md` com o editor e o histórico, as entradas e os reprocessamentos. */
export function abaDaMemoria(
  persona: string,
  arquivos: ListaDaMemoriaDaPersona,
  edicao: EdicaoDaMemoria,
  modo: ModoDaAba = "edicao",
): string {
  const explicacao =
    '<p class="explicacao-da-aba">Arquivo único, atualizado no fim de cada demanda e entregue em toda execução desta persona, em qualquer projeto</p>';
  const memoriaNova = arquivos.length === 0 && modo === "edicao" ? MEMORIA_AINDA_SEM_VERSAO : undefined;
  const aberto = edicao.aberto ?? memoriaNova;
  return `${explicacao}${listaDeArquivosDaMemoria(arquivos)}${arquivoAbertoDaMemoria(aberto, modo)}
  <h3>Entradas pendentes</h3>${entradasDaMemoria(edicao.entradas)}
  <h3>Reprocessamentos</h3>${reprocessamentosDaMemoria(persona, edicao.reprocessamentos)}`;
}
