/**
 * A página que abre o vídeo e o texto anexados numa nova aba, para a Fabriquinha medir se o Auditor chegou ao fim: função
 * pura que devolve HTML. O endereço leva o arquivo e o artefato que ele é; o texto que vem dele passa por `escapar`.
 */
import { escapar } from "../../apresentacao/render.ts";
import type { EventoDeArtefatoMedido } from "../../compartilhado/medicao.ts";

/** Qual artefato é: o evento de medição, sem o tipo (abertura ou fim) e sem a demanda, que a página já sabe. */
export type ArtefatoMedido = Omit<EventoDeArtefatoMedido, "tipo" | "demanda">;

const CLASSES_DO_VISUALIZADOR = ["video", "texto"] as const;
type ClasseDoVisualizador = (typeof CLASSES_DO_VISUALIZADOR)[number];

export const CAMINHO_DO_VISUALIZADOR = "/visualizador";

/** O que o visualizador mostra: o anexo, o artefato que ele é e a demanda dele. */
interface PedidoDeVisualizacao {
  demanda: string;
  nome: string;
  link: string;
  artefato: ArtefatoMedido & { classe: ClasseDoVisualizador };
}

/** A demanda e o SHA-256 do anexo, tirados do link `/api/demandas/:id/anexos/:sha256?...`; `undefined` se não for um. */
export function anexoDoLink(link: string): { demanda: string; anexo: string } | undefined {
  const casou = /^\/api\/demandas\/([^/?]+)\/anexos\/([^/?]+)\?/.exec(link);
  return casou?.[1] === undefined || casou[2] === undefined ? undefined : { demanda: casou[1], anexo: casou[2] };
}

/** O endereço do visualizador para o anexo, na nova aba. */
export function enderecoDoVisualizador(
  { tipoDeArtefato, ticket, rodada, classe }: ArtefatoMedido,
  nome: string,
  link: string,
): string {
  const busca = new URLSearchParams({ arquivo: link, nome, tipo: tipoDeArtefato, classe });
  if (ticket !== undefined) busca.set("ticket", ticket);
  if (rodada !== undefined) busca.set("rodada", rodada);
  return `${CAMINHO_DO_VISUALIZADOR}?${busca.toString()}`;
}

const ehClasseDoVisualizador = (classe: string | null): classe is ClasseDoVisualizador =>
  CLASSES_DO_VISUALIZADOR.some((valida) => valida === classe);

/** O pedido que o endereço faz, ou `undefined` se ele não aponta um vídeo ou texto de uma demanda. */
export function pedidoDoVisualizador(busca: URLSearchParams): PedidoDeVisualizacao | undefined {
  const link = busca.get("arquivo") ?? "";
  const classe = busca.get("classe");
  const tipoDeArtefato = busca.get("tipo");
  const dono = anexoDoLink(link);
  if (!dono || !ehClasseDoVisualizador(classe) || !tipoDeArtefato) return undefined;
  const ticket = busca.get("ticket");
  const rodada = busca.get("rodada");
  return {
    demanda: dono.demanda,
    nome: busca.get("nome") || "anexo",
    link,
    artefato: {
      tipoDeArtefato,
      ...(ticket && { ticket }),
      ...(rodada && { rodada }),
      anexo: dono.anexo,
      classe,
    },
  };
}

/** O título, o botão que baixa o original e o conteúdo: o `<video>` com controles, ou o `<pre>` que o cliente preenche. */
export function visualizador({ nome, link, artefato }: PedidoDeVisualizacao): string {
  const conteudo =
    artefato.classe === "video"
      ? `<video controls src="${escapar(link)}" data-video></video>`
      : '<pre class="dm-dados" data-texto></pre>';
  return `<div class="cabeca-pagina"><h1>${escapar(nome)}</h1><div class="acoes"><a class="btn" href="${escapar(`${link}&baixar`)}" download>Baixar original</a></div></div>${conteudo}`;
}

/** A mensagem do campo `erro` do corpo JSON da resposta que falhou; sem ele, a genérica com o status. */
export async function mensagemDaFalhaDoAnexo(resposta: Response): Promise<string> {
  const corpo: unknown = await resposta.json().catch(() => undefined);
  const erro = typeof corpo === "object" && corpo !== null ? (corpo as { erro?: unknown }).erro : undefined;
  return typeof erro === "string" && erro !== "" ? erro : `Não foi possível abrir o anexo (${String(resposta.status)})`;
}
