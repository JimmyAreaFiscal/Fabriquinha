import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import { type ComentarioAbertoDoPR, localDoComentarioAberto } from "../../nucleo/verificacoes/comentario_aberto.ts";
import { LIMITE_DE_PALAVRAS_DA_DESCRICAO } from "./descricao_do_check_falho.ts";

const LIMITE_DE_PALAVRAS_DOS_COMENTARIOS = LIMITE_DE_PALAVRAS_DA_DESCRICAO / 2;
const MAXIMO_DE_COMENTARIOS_NA_DESCRICAO = 30;
const PALAVRAS_RESERVADAS_AO_AVISO_E_AO_CORTE = 40;

const avisoDosComentariosOmitidos = (omitidos: number): string =>
  `(${String(omitidos)} comentários omitidos: veja o PR)`;

function cabecalhoDoComentario(comentario: ComentarioAbertoDoPR): string {
  const local = localDoComentarioAberto(comentario);
  const emLocal = local === "" ? "" : ` em ${local}`;
  return `- ${comentario.autor}${emLocal} (${comentario.url})`;
}

const comoCitacao = (texto: string): string =>
  texto
    .split("\n")
    .map((linha) => `  > ${linha}`)
    .join("\n");

function citacaoAtePalavras(texto: string, maximoDePalavras: number): string {
  const citacao = comoCitacao(texto);
  if (palavras(citacao) <= maximoDePalavras) return citacao;
  const palavrasDoTexto = texto.trim().split(/\s+/);
  const maximoDoTexto = Math.max(maximoDePalavras - 1, 0);
  const marcaDeCorte = palavrasDoTexto.length > maximoDoTexto ? " …" : "";
  return comoCitacao(`${palavrasDoTexto.slice(0, maximoDoTexto).join(" ")}${marcaDeCorte}`);
}

/**
 * A descrição do problema dos comentários abertos do PR: o autor, o `arquivo:linha`, o link e o texto de cada um.
 * Ocupa até a metade do limite de palavras da descrição, para o que sobra ir aos checks falhos: o autor, o local e o
 * link sempre entram (até 30 comentários, com o aviso dos demais) e o espaço restante é dividido entre os textos
 * citados, contando o `>` de cada linha: o que passa da sua parte vai numa linha só e, se ainda não couber, é cortado.
 */
export function descricaoDosComentariosAbertos(urlDoPR: string, comentarios: readonly ComentarioAbertoDoPR[]): string {
  const mantidos = comentarios.slice(0, MAXIMO_DE_COMENTARIOS_NA_DESCRICAO);
  const omitidos = comentarios.length - mantidos.length;
  const titulo = `Comentários abertos no PR ${urlDoPR}:`;
  const cabecalhos = mantidos.map(cabecalhoDoComentario);
  let palavrasDisponiveis =
    LIMITE_DE_PALAVRAS_DOS_COMENTARIOS -
    PALAVRAS_RESERVADAS_AO_AVISO_E_AO_CORTE -
    palavras(titulo) -
    cabecalhos.reduce((soma, cabecalho) => soma + palavras(cabecalho), 0);
  const itens = mantidos.map((comentario, i) => {
    const parteDoComentario = Math.max(Math.floor(palavrasDisponiveis / (mantidos.length - i)), 0);
    const citacao = citacaoAtePalavras(comentario.texto, parteDoComentario);
    palavrasDisponiveis -= palavras(citacao);
    return `${cabecalhoDoComentario(comentario)}\n${citacao}`;
  });
  const aviso = omitidos > 0 ? [avisoDosComentariosOmitidos(omitidos)] : [];
  return [titulo, itens.join("\n"), ...aviso].join("\n\n");
}
