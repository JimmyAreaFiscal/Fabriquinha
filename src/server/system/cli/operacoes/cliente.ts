import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";

const COMO_SUBIR_O_SERVICO = "suba-o com fabriquinha servidor";

/** A URL de entrada, com a origem e o token, que o serviço no ar grava em `web.url`. */
export function urlDoServico(raiz: string): string {
  const arquivo = join(raiz, "web.url");
  if (!existsSync(arquivo)) {
    throw new ErroDeRegra(`o serviço não está rodando: falta ${arquivo}`, COMO_SUBIR_O_SERVICO);
  }
  return readFileSync(arquivo, "utf8").trim();
}

interface PedidoAoServico {
  readonly metodo?: string;
  readonly cabecalhos?: Record<string, string>;
  readonly corpo?: unknown;
  readonly orientacaoDoConflito?: string | undefined;
}

export interface RespostaDoServico {
  readonly status: number;
  readonly tipo: string;
  readonly bytes: Buffer;
}

/** Pede à API do serviço no ar com o Bearer do `web.url`; a recusa dela vira ErroDeRegra com o texto que veio. */
export async function pedirAoServico(
  raiz: string,
  caminho: string,
  { metodo = "GET", cabecalhos, corpo, orientacaoDoConflito }: PedidoAoServico = {},
): Promise<RespostaDoServico> {
  const { origin, searchParams } = new URL(urlDoServico(raiz));
  const headers = new Headers({ ...cabecalhos, Authorization: `Bearer ${String(searchParams.get("token"))}` });
  const opcoes: RequestInit = { method: metodo, headers };
  if (corpo !== undefined) {
    headers.set("Content-Type", "application/json");
    opcoes.body = JSON.stringify(corpo);
  }
  let resposta: Response;
  let bytes: Buffer;
  try {
    resposta = await fetch(`${origin}${caminho}`, opcoes);
    bytes = Buffer.from(await resposta.arrayBuffer());
  } catch {
    throw new ErroDeRegra(`o serviço não respondeu em ${origin}`, COMO_SUBIR_O_SERVICO);
  }
  if (!resposta.ok) {
    const { erro } = JSON.parse(bytes.toString("utf8")) as { erro: string };
    throw new ErroDeRegra(erro, resposta.status === 409 ? orientacaoDoConflito : undefined);
  }
  return { status: resposta.status, tipo: String(resposta.headers.get("content-type")), bytes };
}
