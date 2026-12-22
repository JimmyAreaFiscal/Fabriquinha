/**
 * As respostas às threads do PR final que a revisão da demanda já tratou: o modelo propõe (ou reescreve pela indicação
 * do Auditor) e, com o aval, a Fabriquinha posta e resolve.
 */
import { etapaDoPapel } from "../../../etapas/publico.ts";
import { type AgregadoDemanda, type ComentarioDoPR, gravarComentarioDoPR } from "../../../processo/publico.ts";
import { existe } from "../../../../../shared/nucleo/erros.ts";
import { passosDaConversa } from "../../../../sessoes/publico.ts";
import { exigirGit } from "../../../../repositorio/publico.ts";
import { localDoComentarioAberto } from "../../nucleo/verificacoes/comentario_aberto.ts";
import type { ProjetoConduzido } from "../projetos_cadastrados.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";

const LIMITE_DA_RESPOSTA_MS = 3 * 60_000;
const LIMITE_DE_CARACTERES_DOS_COMMITS = 8000;

type DepsDasRespostas = Pick<ModulosDoCiclo, "banco" | "sessoes" | "repositorio">;

/** O que a revisão que fechou o problema disse: o motivo da decisão ou, sem ele, a última mensagem do agente. */
function revisaoDoProblema({ sessoes }: DepsDasRespostas, ag: AgregadoDemanda, ticketDoProblema: number) {
  const ticket = ag.tickets
    .filter((t) => t.etapa === etapaDoPapel("revisa_a_demanda") && t.ticket_id >= ticketDoProblema)
    .at(-1);
  const sessao = sessoes
    .listar({ demandas: [ag.demanda.id] })
    .filter((s) => s.ticket_id === ticket?.ticket_id)
    .at(-1);
  const motivo = ag.decisoes.filter((d) => d.ticket_id === ticket?.ticket_id).at(-1)?.motivo;
  const ultimaMensagem =
    sessao &&
    passosDaConversa(sessoes.conversa(sessao.id).entradas)
      .flatMap((p) => (p.tipo === "mensagem" && p.autor === "agente" ? [p.texto] : []))
      .at(-1);
  return {
    execucao: sessao?.execucoes.at(-1),
    parecer: motivo ?? ultimaMensagem ?? "a revisão aprovou a demanda sem registrar justificativa",
  };
}

/** Os commits de ticket feitos depois do problema que mudaram o arquivo comentado (todos, se o comentário é geral). */
async function commitsDaCorrecao(
  { repositorio }: DepsDasRespostas,
  ag: AgregadoDemanda,
  projeto: ProjetoConduzido,
  ticketDoProblema: number,
  arquivo: string | undefined,
): Promise<string[]> {
  const shas = repositorio
    .commitsDaDemanda(ag.demanda.id)
    .filter((c) => c.ticket_id > ticketDoProblema)
    .map((c) => c.sha);
  if (shas.length === 0 || arquivo === undefined) return shas;
  // ponytail: corrigido é o arquivo mudado, não a linha; com várias threads no mesmo arquivo, o Auditor confere cada uma
  const tocaram = await exigirGit(projeto.raiz_git, "log", "--no-walk=unsorted", "--format=%H", ...shas, "--", arquivo);
  return tocaram.split("\n").filter(Boolean);
}

async function proporResposta(
  deps: DepsDasRespostas,
  ag: AgregadoDemanda,
  projeto: ProjetoConduzido,
  comentario: ComentarioDoPR,
): Promise<ComentarioDoPR> {
  const problema = existe(
    ag.problemas.find((p) => p.numero === comentario.problema),
    `a demanda ${ag.demanda.id} não tem o problema ${String(comentario.problema)}`,
    "confira o banco",
  );
  const commits = await commitsDaCorrecao(deps, ag, projeto, problema.ticket_id, comentario.arquivo);
  const ultimoCommit = commits.at(-1);
  const prefixo = ultimoCommit === undefined ? "" : `Corrigido no commit ${ultimoCommit.slice(0, 7)}`;
  const { execucao, parecer } = revisaoDoProblema(deps, ag, problema.ticket_id);
  const mudancas =
    ultimoCommit === undefined
      ? undefined
      : await exigirGit(projeto.raiz_git, "show", "--stat", "--patch", "--format=commit %h%n%B", ...commits);
  const { indicacao, resposta: anterior, ...semIndicacao } = comentario;
  const local = localDoComentarioAberto({ ...comentario, id: comentario.thread });
  const prompt = [
    "Escreva, em português, a resposta a um comentário de revisão de um pull request. Responda só com o texto da resposta, em até 100 palavras, sem títulos.",
    prefixo === ""
      ? "Nenhum commit corrigiu o comentário: justifique, pelo parecer da revisão, por que ele não foi corrigido."
      : `O comentário foi corrigido e a resposta já começa com "${prefixo}.": escreva só o que vem depois.`,
    `Comentário de ${comentario.autor}${local === "" ? "" : ` em ${local}`}:\n${comentario.texto}`,
    `Parecer da revisão:\n${parecer}`,
    ...(mudancas === undefined ? [] : [`Commits da correção:\n${mudancas.slice(0, LIMITE_DE_CARACTERES_DOS_COMMITS)}`]),
    ...(indicacao === undefined
      ? []
      : [`Resposta anterior:\n${String(anterior)}`, `O Auditor pediu para reescrevê-la: ${indicacao}`]),
  ].join("\n\n");
  const saida = await deps.sessoes.consultar({
    prompt,
    limiteMs: LIMITE_DA_RESPOSTA_MS,
    ...(execucao && { execucao: execucao.id }),
  });
  const texto = existe(
    saida?.trim() || undefined,
    `o modelo não escreveu a resposta ao comentário de ${comentario.autor} (${comentario.url})`,
    "reabra o ticket para pedir de novo",
  );
  return {
    ...semIndicacao,
    resposta: prefixo === "" || texto.startsWith(prefixo) ? texto : `${prefixo}. ${texto}`,
    desfecho: prefixo === "" ? "nao_corrigido" : "corrigido",
    estado: "proposta",
  };
}

/** Grava a proposta de cada comentário ainda `aberto` e devolve todos como ficaram. */
export async function proporRespostas(
  deps: DepsDasRespostas,
  ag: AgregadoDemanda,
  projeto: ProjetoConduzido,
  comentarios: readonly ComentarioDoPR[],
): Promise<ComentarioDoPR[]> {
  const comProposta: ComentarioDoPR[] = [];
  for (const comentario of comentarios) {
    if (comentario.estado !== "aberto") {
      comProposta.push(comentario);
      continue;
    }
    const proposto = await proporResposta(deps, ag, projeto, comentario);
    gravarComentarioDoPR(deps.banco, proposto);
    comProposta.push(proposto);
  }
  return comProposta;
}

/** Posta e resolve cada thread aceita, marcando uma a uma: a falha no meio não reposta as que já foram. */
export async function postarRespostas(
  { banco, repositorio }: DepsDasRespostas,
  projeto: ProjetoConduzido,
  aceitos: readonly ComentarioDoPR[],
): Promise<void> {
  for (const comentario of aceitos) {
    await repositorio.responderEResolverThread(
      projeto,
      String(comentario.pr),
      comentario.thread,
      String(comentario.resposta),
      existe(comentario.desfecho, `o comentário ${comentario.thread} não tem desfecho`, "confira o banco"),
    );
    gravarComentarioDoPR(banco, { ...comentario, estado: "postada" });
  }
}
