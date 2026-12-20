/**
 * O seletor de modelo como funções puras: o provedor e, depois dele, um modelo daquele provedor, a partir dos pares que
 * `pi --list-models` lista. O par gravado fora da lista aparece marcado "indisponível". O DOM e a rede ficam em quem o usa.
 */
import type { Modelo } from "../../../modulos/sessoes/publico.ts";
import { escapar } from "./render.ts";

export const MENSAGEM_DE_MODELO_INDISPONIVEL = "escolha um modelo disponível";
const MENSAGEM_DE_LISTA_COM_FALHA = "não foi possível listar os modelos do pi";

const ID_DO_PROVEDOR = "campo-modelo-provedor";
const ID_DO_MODELO = "campo-modelo";
const ID_DO_ERRO = "campo-modelo-erro";

/** O par escolhido nos dois drop downs; vazio onde nada foi escolhido. */
interface ModeloEscolhido {
  provedor: string;
  nome: string;
}

export const modeloDisponivel = (modelos: readonly Modelo[], escolhido: ModeloEscolhido): boolean =>
  modelos.some(({ provedor, nome }) => provedor === escolhido.provedor && nome === escolhido.nome);

function opcao(valor: string, rotulo: string, selecionada: boolean): string {
  return `<option value="${escapar(valor)}"${selecionada ? " selected" : ""}>${escapar(rotulo)}</option>`;
}

function opcoesDeProvedor(modelos: readonly Modelo[], escolhido: ModeloEscolhido, opcaoVazia: string): string {
  const provedores = new Set(modelos.map(({ provedor }) => provedor));
  if (escolhido.provedor !== "") provedores.add(escolhido.provedor);
  return [
    opcao("", opcaoVazia, escolhido.provedor === ""),
    ...[...provedores].map((provedor) => opcao(provedor, provedor, provedor === escolhido.provedor)),
  ].join("");
}

/** As opções do modelo: só os do provedor escolhido; o nome escolhido que o pi não lista vira a opção "indisponível". */
export function opcoesDeModelo(modelos: readonly Modelo[], escolhido: ModeloEscolhido): string {
  const nomes = modelos.filter(({ provedor }) => provedor === escolhido.provedor).map(({ nome }) => nome);
  const indisponivel = escolhido.nome !== "" && !nomes.includes(escolhido.nome);
  return [
    opcao("", "Escolha o modelo", escolhido.nome === ""),
    ...nomes.map((nome) => opcao(nome, nome, nome === escolhido.nome)),
    ...(indisponivel ? [opcao(escolhido.nome, `${escolhido.nome} (indisponível)`, true)] : []),
  ].join("");
}

interface OpcoesDoSeletorDeModelo {
  /** Os pares de `pi --list-models`; ausente quando a lista não pôde ser lida. */
  modelos: readonly Modelo[] | undefined;
  escolhido: ModeloEscolhido;
  /** O erro do campo; a lista com falha mostra a própria mensagem no lugar dele. */
  mensagem?: string;
  /** Numa linha de grade, os dois drop downs viram células com `<caminho>.provedor` e `<caminho>.nome`, sem rótulo visível, e o provedor vazio vale "modelo da persona". */
  emGrade?: { caminho: string; rotulo: string };
}

/** Os dois campos, provedor e modelo (`modelo_provedor` e `modelo_nome`); sem provedor, ou sem a lista, o modelo fica desabilitado. */
export function seletorDeModelo({ modelos, escolhido, mensagem, emGrade }: OpcoesDoSeletorDeModelo): string {
  const caminho = emGrade?.caminho;
  const idDoProvedor = caminho ? `campo-${caminho}.provedor` : ID_DO_PROVEDOR;
  const idDoModelo = caminho ? `campo-${caminho}.nome` : ID_DO_MODELO;
  const idDoErro = caminho ? `${idDoModelo}-erro` : ID_DO_ERRO;
  const aviso = modelos === undefined ? MENSAGEM_DE_LISTA_COM_FALHA : mensagem;
  const marcaDoAviso = aviso === undefined ? "" : ` aria-invalid="true" aria-describedby="${idDoErro}"`;
  const textoDoAviso = aviso === undefined ? "" : `<span class="msg-erro" id="${idDoErro}">${escapar(aviso)}</span>`;
  const lista = modelos ?? [];
  const modeloDesabilitado = modelos === undefined || escolhido.provedor === "";
  const rotuloDoProvedor = emGrade ? ` aria-label="Provedor de ${emGrade.rotulo}"` : "";
  const rotuloDoModelo = emGrade ? ` aria-label="Modelo de ${emGrade.rotulo}"` : "";
  const classeDoProvedor = emGrade && escolhido.provedor === "" ? ' class="padrao"' : "";
  const classeDoModelo = emGrade && escolhido.nome === "" ? ' class="padrao"' : "";
  const provedor = `<select id="${idDoProvedor}" name="${caminho ? `${caminho}.provedor` : "modelo_provedor"}" data-provedor-do-modelo${rotuloDoProvedor}${classeDoProvedor}${modelos === undefined ? " disabled" : ""}>${opcoesDeProvedor(lista, escolhido, emGrade ? "modelo da persona" : "Escolha o provedor")}</select>`;
  const modelo = `<select id="${idDoModelo}" name="${caminho ? `${caminho}.nome` : "modelo_nome"}"${rotuloDoModelo}${classeDoModelo}${modeloDesabilitado ? " disabled" : ""}${marcaDoAviso}>${opcoesDeModelo(lista, escolhido)}</select>${textoDoAviso}`;
  const classeDeErro = aviso === undefined ? "" : " erro";
  if (emGrade)
    return `<div class="celula celula-provedor">${provedor}</div><div class="celula celula-modelo${classeDeErro}">${modelo}</div>`;
  return `<div class="campo"><label for="${idDoProvedor}">Provedor</label>${provedor}</div>
        <div class="campo${classeDeErro}"><label for="${idDoModelo}">Modelo</label>${modelo}</div>`;
}
