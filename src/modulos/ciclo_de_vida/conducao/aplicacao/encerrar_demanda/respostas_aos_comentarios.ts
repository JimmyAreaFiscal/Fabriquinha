/**
 * As respostas às threads que a Fabriquinha já tratou, do PR final (pela revisão da demanda) ou do PR da rodada (pelas
 * correções): o modelo propõe (ou reescreve pela indicação do Auditor) e, com o aval, a Fabriquinha posta e resolve.
 */
import type { DatabaseSync } from "node:sqlite";
import { etapaDoPapel } from "../../../etapas/publico.ts";
import {
  type AgregadoDemanda,
  type ComentarioDoPR,
  gravarComentarioDoPR,
  lerComentariosDoPR,
  listarSessoesDosTickets,
} from "../../../processo/publico.ts";
import { ErroDeRegra, existe } from "../../../../../shared/nucleo/erros.ts";
import { passosDaConversa } from "../../../../sessoes/publico.ts";
import { exigirGit, type ProblemasDoPR } from "../../../../repositorio/publico.ts";
import { localDoComentarioAberto } from "../../nucleo/verificacoes/comentario_aberto.ts";
import type { ProjetoConduzido } from "../projetos_cadastrados.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";

const LIMITE_DA_RESPOSTA_MS = 3 * 60_000;
const LIMITE_DE_CARACTERES_DOS_COMMITS = 20_000;
const MARCA_DE_TRECHO_CORTADO = "[trecho cortado]";

type DepsDasRespostas = Pick<ModulosDoCiclo, "banco" | "sessoes" | "repositorio">;

/** O que sustenta a resposta: o parecer de quem tratou o comentário e os commits feitos depois dele. */
export interface FundamentoDaResposta {
  shas: string[];
  parecer: string;
  execucao: { id: string } | undefined;
}

type FundamentoDoComentario = (
  deps: DepsDasRespostas,
  ag: AgregadoDemanda,
  comentario: ComentarioDoPR,
) => FundamentoDaResposta;

export function ultimaFalaDoTicket(
  { sessoes }: Pick<DepsDasRespostas, "sessoes">,
  demanda_id: string,
  ticket_id: number | undefined,
) {
  const sessao = listarSessoesDosTickets(sessoes, { demandas: [demanda_id] })
    .filter((s) => s.ticket_id === ticket_id)
    .at(-1);
  const mensagem =
    sessao &&
    passosDaConversa(sessoes.conversa(sessao.id).entradas)
      .flatMap((p) => (p.tipo === "mensagem" && p.autor === "agente" ? [p.texto] : []))
      .at(-1);
  return { execucao: sessao?.execucoes.at(-1), mensagem };
}

export const commitsDosTickets = (
  { repositorio }: DepsDasRespostas,
  demanda_id: string,
  doTratamento: (ticket_id: number) => boolean,
): string[] =>
  repositorio
    .commitsDaDemanda(demanda_id)
    .filter((c) => doTratamento(c.ticket_id))
    .map((c) => c.sha);

/** O parecer do PR final é o motivo da decisão da revisão que fechou o problema ou, sem ele, a última mensagem dela. */
const fundamentoDoProblema: FundamentoDoComentario = (deps, ag, comentario) => {
  const problema = existe(
    ag.problemas.find((p) => p.numero === comentario.problema),
    `a demanda ${ag.demanda.id} não tem o problema ${String(comentario.problema)}`,
    "confira o banco",
  );
  const revisao = ag.tickets
    .filter((t) => t.etapa === etapaDoPapel("revisa_a_demanda") && t.ticket_id >= problema.ticket_id)
    .at(-1);
  const { execucao, mensagem } = ultimaFalaDoTicket(deps, ag.demanda.id, revisao?.ticket_id);
  const motivo = ag.decisoes.filter((d) => d.ticket_id === revisao?.ticket_id).at(-1)?.motivo;
  return {
    shas: commitsDosTickets(deps, ag.demanda.id, (ticket_id) => ticket_id > problema.ticket_id),
    execucao,
    parecer: motivo ?? mensagem ?? "a revisão aprovou a demanda sem registrar justificativa",
  };
};

/** A maior cota com que as partes cabem no limite: as curtas vão inteiras e as longas dividem a sobra. */
function cotaDeCaracteresPorParte(limite: number, tamanhosDasPartes: readonly number[]): number {
  let sobra = limite;
  const tamanhos = tamanhosDasPartes.toSorted((a, b) => a - b);
  for (const [posicao, tamanho] of tamanhos.entries()) {
    const cota = Math.floor(sobra / (tamanhos.length - posicao));
    if (tamanho > cota) return cota;
    sobra -= tamanho;
  }
  return limite;
}

/** A parte inteira, se cabe na cota, ou o começo dela com a marca de corte no fim, que conta na cota. */
function cortarComMarca(parte: string, cota: number): string {
  if (parte.length <= cota) return parte;
  const fim = `\n${MARCA_DE_TRECHO_CORTADO}`;
  return `${parte.slice(0, Math.max(0, cota - fim.length))}${fim}`;
}

/**
 * O que cada commit mudou, na ordem recebida: os patches do arquivo comentado e, depois, as mensagens e os outros
 * patches. Cada um dos dois grupos tem metade do limite, mais o que o outro não usar, e a divide entre as suas partes.
 */
async function mudancasDosCommits(
  projeto: ProjetoConduzido,
  shas: readonly string[],
  arquivo: string | undefined,
): Promise<string> {
  const mostrarCadaCommit = (formato: string, ...recorte: string[]) =>
    Promise.all(
      shas.map((sha) => exigirGit(projeto.raiz_git, "show", `--format=commit %h${formato}`, sha, ...recorte)),
    );
  const patchesDoArquivoComentado = arquivo === undefined ? [] : await mostrarCadaCommit("", "--patch", "--", arquivo);
  const mensagensDosCommits = await mostrarCadaCommit("%n%B", "--stat");
  const patchesDosOutrosArquivos = await mostrarCadaCommit(
    "",
    "--patch",
    ...(arquivo === undefined ? [] : ["--", ".", `:(exclude)${arquivo}`]),
  );
  const grupos = [patchesDoArquivoComentado, [...mensagensDosCommits, ...patchesDosOutrosArquivos]];
  const cotaPorGrupo = cotaDeCaracteresPorParte(
    LIMITE_DE_CARACTERES_DOS_COMMITS,
    grupos.map((partes) => partes.join("").length),
  );
  return grupos
    .flatMap((partes) => {
      const cotaPorParte = cotaDeCaracteresPorParte(
        cotaPorGrupo,
        partes.map((parte) => parte.length),
      );
      return partes.map((parte) => cortarComMarca(parte, cotaPorParte));
    })
    .join("\n\n");
}

/** A primeira linha da saída do modelo diz se o comentário foi corrigido e em qual commit; o resto é a resposta. */
function lerDecisaoDoModelo(saida: string | undefined, shas: readonly string[], comentario: ComentarioDoPR) {
  const [primeiraLinha = "", ...resto] = (saida ?? "").trim().split("\n");
  const decisao = /^(?:NAO_CORRIGIDO|CORRIGIDO ([0-9a-f]{7,40}))$/.exec(primeiraLinha.trim());
  const hashCitado = decisao?.[1];
  const commit = hashCitado === undefined ? undefined : shas.find((sha) => sha.startsWith(hashCitado));
  const texto = resto.join("\n").trim();
  const commitDesconhecido = hashCitado !== undefined && commit === undefined;
  const recusaDizendoQueCorrigiu = commit === undefined && texto.startsWith("Corrigido no commit");
  if (decisao === null || commitDesconhecido || recusaDizendoQueCorrigiu || texto === "") {
    throw new ErroDeRegra(
      `o modelo não decidiu e respondeu o comentário de ${comentario.autor} (${comentario.url})`,
      "reabra o ticket para pedir de novo",
    );
  }
  return { commit, texto };
}

async function proporResposta(
  deps: DepsDasRespostas,
  ag: AgregadoDemanda,
  projeto: ProjetoConduzido,
  comentario: ComentarioDoPR,
  fundamentoDe: FundamentoDoComentario,
): Promise<ComentarioDoPR> {
  const { shas, parecer, execucao } = fundamentoDe(deps, ag, comentario);
  const { indicacao, resposta: anterior, ...semIndicacao } = comentario;
  const local = localDoComentarioAberto({ ...comentario, id: comentario.thread });
  const prompt = [
    "Escreva, em português, a resposta a um comentário de revisão de um pull request. Decida se este comentário, e só ele, foi corrigido, pelo parecer da revisão e pelo que os commits mudaram: mudar o arquivo comentado não basta, e a correção pode estar em outro arquivo.",
    'A primeira linha da sua saída é "CORRIGIDO <hash do commit que corrigiu>" ou "NAO_CORRIGIDO"; da segunda em diante, só o texto da resposta, em até 100 palavras, sem títulos.',
    'Se foi corrigido, a resposta já começa com "Corrigido no commit <hash>.": escreva só o que vem depois. Se não foi, justifique, pelo parecer da revisão, por que não foi corrigido.',
    `Comentário de ${comentario.autor}${local === "" ? "" : ` em ${local}`}:\n${comentario.texto}`,
    `Parecer da revisão:\n${parecer}`,
    ...(shas.length === 0
      ? []
      : [
          `Um trecho dos commits que termina em "${MARCA_DE_TRECHO_CORTADO}" está incompleto: não conclua NAO_CORRIGIDO só porque a linha da correção não aparece nele; decida pelo parecer da revisão, pelas mensagens dos commits e pelos outros trechos.`,
          `Commits feitos depois do comentário:\n${await mudancasDosCommits(projeto, shas.toReversed(), comentario.arquivo)}`,
        ]),
    ...(indicacao === undefined
      ? []
      : [
          `Resposta anterior:\n${String(anterior)}`,
          `O Auditor pediu para reescrevê-la: ${indicacao}\nA indicação pode mudar a decisão.`,
        ]),
  ].join("\n\n");
  const saida = await deps.sessoes.consultar({
    prompt,
    limiteMs: LIMITE_DA_RESPOSTA_MS,
    ...(execucao && { execucao: execucao.id }),
  });
  const { commit, texto } = lerDecisaoDoModelo(saida, shas, comentario);
  if (commit === undefined) {
    return { ...semIndicacao, resposta: texto, desfecho: "nao_corrigido", estado: "proposta" };
  }
  const prefixo = `Corrigido no commit ${commit.slice(0, 7)}`;
  return {
    ...semIndicacao,
    resposta: texto.startsWith(prefixo) ? texto : `${prefixo}. ${texto}`,
    desfecho: "corrigido",
    estado: "proposta",
  };
}

/**
 * Grava a proposta de cada comentário ainda `aberto` e devolve todos como ficaram.
 *
 * @testes a proposta de um comentário se testa sem as threads da plataforma
 */
export async function proporRespostas(
  deps: DepsDasRespostas,
  ag: AgregadoDemanda,
  projeto: ProjetoConduzido,
  comentarios: readonly ComentarioDoPR[],
  fundamentoDe: FundamentoDoComentario = fundamentoDoProblema,
): Promise<ComentarioDoPR[]> {
  const comProposta: ComentarioDoPR[] = [];
  for (const comentario of comentarios) {
    if (comentario.estado !== "aberto") {
      comProposta.push(comentario);
      continue;
    }
    const proposto = await proporResposta(deps, ag, projeto, comentario, fundamentoDe);
    gravarComentarioDoPR(deps.banco, proposto);
    comProposta.push(proposto);
  }
  return comProposta;
}

/** A thread resolvida fora da Fabriquinha deixa de esperar resposta; reaberta, é tratada outra vez. */
function encerrarRespostasDasThreadsResolvidas(
  banco: DatabaseSync,
  gravados: readonly ComentarioDoPR[],
  abertas: ProblemasDoPR["comentariosAbertos"],
): void {
  for (const comentario of gravados) {
    if (comentario.estado === "postada" || abertas.some(({ id }) => id === comentario.thread)) continue;
    const { resposta: _, desfecho: __, indicacao: ___, ...semResposta } = comentario;
    gravarComentarioDoPR(
      banco,
      comentario.estado === "respondida" ? { ...comentario, estado: "postada" } : { ...semResposta, estado: "aberto" },
    );
  }
}

/** Separa as threads abertas do PR nas novas e nas já tratadas, que ganham resposta proposta. */
export async function separarThreadsEProporRespostas(
  deps: DepsDasRespostas,
  ag: AgregadoDemanda,
  projeto: ProjetoConduzido,
  pr: number,
  abertas: ProblemasDoPR["comentariosAbertos"],
  fundamentoDe?: FundamentoDoComentario,
) {
  const gravados = lerComentariosDoPR(deps.banco, ag.demanda.id, pr);
  encerrarRespostasDasThreadsResolvidas(deps.banco, gravados, abertas);
  const tratadas = abertas.flatMap(({ id }) => gravados.find((g) => g.thread === id && g.estado !== "postada") ?? []);
  return {
    novas: abertas.filter(({ id }) => tratadas.every((t) => t.thread !== id)),
    respostas: await proporRespostas(deps, ag, projeto, tratadas, fundamentoDe),
  };
}

/** Posta e resolve cada thread aceita, gravando depois de cada passo: a nova tentativa não reposta a resposta. */
export async function postarRespostas(
  { banco, repositorio }: DepsDasRespostas,
  projeto: ProjetoConduzido,
  aceitos: readonly ComentarioDoPR[],
): Promise<void> {
  for (const comentario of aceitos) {
    const pr = String(comentario.pr);
    if (comentario.estado === "aceita") {
      await repositorio.responderThreadDoPR(projeto, pr, comentario.thread, String(comentario.resposta));
      gravarComentarioDoPR(banco, { ...comentario, estado: "respondida" });
    }
    await repositorio.resolverThreadDoPR(
      projeto,
      pr,
      comentario.thread,
      existe(comentario.desfecho, `o comentário ${comentario.thread} não tem desfecho`, "confira o banco"),
    );
    gravarComentarioDoPR(banco, { ...comentario, estado: "postada" });
  }
}
