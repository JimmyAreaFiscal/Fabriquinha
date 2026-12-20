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

function opcoesDeProvedor(modelos: readonly Modelo[], escolhido: ModeloEscolhido): string {
  const provedores = new Set(modelos.map(({ provedor }) => provedor));
  if (escolhido.provedor !== "") provedores.add(escolhido.provedor);
  return [
    opcao("", "Escolha o provedor", escolhido.provedor === ""),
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
}

/** Os dois campos, provedor e modelo (`modelo_provedor` e `modelo_nome`); sem provedor, ou sem a lista, o modelo fica desabilitado. */
export function seletorDeModelo({ modelos, escolhido, mensagem }: OpcoesDoSeletorDeModelo): string {
  const aviso = modelos === undefined ? MENSAGEM_DE_LISTA_COM_FALHA : mensagem;
  const marcaDoAviso = aviso === undefined ? "" : ` aria-invalid="true" aria-describedby="${ID_DO_ERRO}"`;
  const textoDoAviso = aviso === undefined ? "" : `<span class="msg-erro" id="${ID_DO_ERRO}">${escapar(aviso)}</span>`;
  const lista = modelos ?? [];
  const modeloDesabilitado = modelos === undefined || escolhido.provedor === "";
  return `<div class="campo"><label for="${ID_DO_PROVEDOR}">Provedor</label><select id="${ID_DO_PROVEDOR}" name="modelo_provedor" data-provedor-do-modelo${modelos === undefined ? " disabled" : ""}>${opcoesDeProvedor(lista, escolhido)}</select></div>
        <div class="campo${aviso === undefined ? "" : " erro"}"><label for="${ID_DO_MODELO}">Modelo</label><select id="${ID_DO_MODELO}" name="modelo_nome"${modeloDesabilitado ? " disabled" : ""}${marcaDoAviso}>${opcoesDeModelo(lista, escolhido)}</select>${textoDoAviso}</div>`;
}
