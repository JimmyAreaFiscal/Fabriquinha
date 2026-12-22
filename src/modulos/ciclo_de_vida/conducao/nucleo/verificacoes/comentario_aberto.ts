import type { ProblemasDoPR } from "../../../../repositorio/publico.ts";

export type ComentarioAbertoDoPR = ProblemasDoPR["comentariosAbertos"][number];

/** `arquivo:linha`, só `arquivo` quando a plataforma não informa a linha, e vazio para o comentário fora do código. */
export function localDoComentarioAberto({ arquivo, linha }: ComentarioAbertoDoPR): string {
  if (arquivo === undefined) return "";
  return linha === undefined ? arquivo : `${arquivo}:${String(linha)}`;
}

/** O motivo de um comentário aberto no PR: o autor, o local, o texto e o link dele. */
export function motivoDoComentarioAberto(comentario: ComentarioAbertoDoPR): string {
  const local = localDoComentarioAberto(comentario);
  const emLocal = local === "" ? "" : ` em ${local}`;
  return `comentário aberto de ${comentario.autor}${emLocal}: ${comentario.texto} (${comentario.url})`;
}
