/**
 * A aba Memória de uma persona como funções puras: os arquivos, o editor com o histórico, o arquivo novo, as entradas
 * e os reprocessamentos. O DOM e a rede ficam em personas-montar.ts.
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
  novo: { arquivo: string; conteudo: string; erro?: string };
  aberto?: ArquivoAbertoDaMemoria;
}

export const MEMORIA_SEM_EDICAO: EdicaoDaMemoria = {
  entradas: [],
  reprocessamentos: [],
  novo: { arquivo: "", conteudo: "" },
};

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

function versaoDoHistoricoDaMemoria(versao: VersaoDoArquivoDaMemoria, atual: number): string {
  const reverter =
    versao.versao === atual
      ? ""
      : `<button type="button" class="btn" data-reverter="${String(versao.versao)}">Reverter</button>`;
  const conteudo = versao.conteudo === undefined ? "apagado" : escapar(versao.conteudo);
  return `<li><div class="versao-da-memoria"><strong>versão ${String(versao.versao)}</strong><span>${origemDaVersao(versao)}</span>${instanteDaMemoria(versao.em)}${reverter}</div><details><summary>Conteúdo</summary><pre>${conteudo}</pre></details></li>`;
}

function editorDoArquivoDaMemoria(aberto: ArquivoAbertoDaMemoria | undefined): string {
  if (aberto === undefined) return "";
  const { arquivo, historico, conteudo, erro, erroDaReversao } = aberto;
  const campo = marca(errosDoCampo("conteudo", erro), "conteudo", "memoria-editar");
  const atual = Math.max(...historico.map((versao) => versao.versao));
  const versoes = [...historico].reverse().map((versao) => versaoDoHistoricoDaMemoria(versao, atual));
  const falhaDaReversao = marca(errosDoCampo("reversao", erroDaReversao), "reversao", "memoria-editar");
  return `<form class="form" data-memoria-editar="${escapar(arquivo)}" novalidate>
    <h3 class="mono">${escapar(arquivo)}</h3>
    <div class="campo largo${campo.classe}"><label for="${idDe("conteudo", "memoria-editar")}">Conteúdo de ${escapar(arquivo)}</label><textarea id="${idDe("conteudo", "memoria-editar")}" name="conteudo" rows="10"${campo.aria}>${escapar(conteudo)}</textarea>${campo.msg}</div>
    <div class="rodape-form"><button type="button" class="btn" data-apagar="${escapar(arquivo)}">Apagar</button><button type="submit" class="btn btn-primario">Salvar</button></div>
  </form>
  <h3>Histórico de ${escapar(arquivo)}</h3>${falhaDaReversao.msg}<ol class="historico-da-memoria">${versoes.join("")}</ol>`;
}

function formularioDeNovoArquivoDaMemoria({ arquivo, conteudo, erro }: EdicaoDaMemoria["novo"]): string {
  const nome = marca(errosDoCampo("arquivo", erro), "arquivo", "memoria-novo");
  return `<form class="form" data-memoria-novo novalidate>
    <div class="campo${nome.classe}"><label for="${idDe("arquivo", "memoria-novo")}">Nome do arquivo novo</label><input type="text" id="${idDe("arquivo", "memoria-novo")}" name="arquivo" value="${escapar(arquivo)}" placeholder="testes.md"${nome.aria}>${nome.msg}</div>
    <div class="campo largo"><label for="${idDe("conteudo", "memoria-novo")}">Conteúdo do arquivo novo</label><textarea id="${idDe("conteudo", "memoria-novo")}" name="conteudo" rows="4">${escapar(conteudo)}</textarea></div>
    <div class="rodape-form"><button type="submit" class="btn btn-primario">Criar arquivo</button></div>
  </form>`;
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

/** A aba Memória: arquivos, editor com histórico, arquivo novo, entradas e reprocessamentos. */
export function abaDaMemoria(persona: string, arquivos: ListaDaMemoriaDaPersona, edicao: EdicaoDaMemoria): string {
  const explicacao =
    '<p class="explicacao-da-aba">Arquivos por tema, entregues em toda execução desta persona, em qualquer projeto</p>';
  return `${explicacao}${listaDeArquivosDaMemoria(arquivos)}${editorDoArquivoDaMemoria(edicao.aberto)}
  <h3>Novo arquivo</h3>${formularioDeNovoArquivoDaMemoria(edicao.novo)}
  <h3>Entradas pendentes</h3>${entradasDaMemoria(edicao.entradas)}
  <h3>Reprocessamentos</h3>${reprocessamentosDaMemoria(persona, edicao.reprocessamentos)}`;
}
