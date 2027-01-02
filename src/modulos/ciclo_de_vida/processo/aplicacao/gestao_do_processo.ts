import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { type Ator, AUDITOR, Endereco, TIPOS_DA_DEMANDA } from "../../etapas/publico.ts";
import {
  type AgregadoDemanda,
  type ProblemaDaDemanda,
  type TicketDemanda,
} from "../nucleo/agregado/agregado_demanda.ts";
import { type ComentarioDoPR, gravarComentarioDoPR, lerComentariosDoPR } from "../armazenamento/comentarios_do_pr.ts";
import { arquivarDemanda } from "../nucleo/transicoes/cancelamento_demanda.ts";
import { CICLO_DA_DEMANDA } from "../nucleo/ciclos/ciclos.ts";
import { ErroDeRegra, existe } from "../../../../shared/nucleo/erros.ts";
import { CustosRealizados, type Origens } from "../../evidencias/publico.ts";
import { exigirAutoria } from "../../../../shared/nucleo/demanda/ator.ts";
import { type Relogio, relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import {
  type ContextoDemanda,
  enviarDemanda,
  reabrirTicket,
  registrarDemanda,
} from "../nucleo/transicoes/transicoes_demanda.ts";
import { registrarProblemaNoEncerramento } from "../nucleo/transicoes/transicoes_encerramento.ts";
import { reprovarRespostaNaRodada } from "../nucleo/transicoes/transicoes_rodada.ts";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import {
  carregarDemanda,
  comDemanda,
  gravarDemandaNova,
  situacaoDasDemandas,
} from "../armazenamento/agregado_da_demanda.ts";
import { montarSessoesDeAgente } from "../../../sessoes/publico.ts";
import { submeterEvidencia as submeterEvidenciaAvaliada } from "./submissao_de_evidencia.ts";

/** `arquivos` são caminhos: abrir cada um, com a defesa de origem, é de `guardarAnexos`. */
const EntradaEvidencia = z.object({
  tipo: z.enum(TIPOS_DA_DEMANDA),
  dados: z.unknown(),
  rodada_id: z.number().int().positive().optional(),
  arquivos: z.array(z.string()).default([]),
});
/** @testes tipo que o teste usa para montar a entrada */
export type EntradaEvidencia = z.input<typeof EntradaEvidencia>;

const campos = (issues: readonly z.core.$ZodIssue[], prefixo: string[] = []): string =>
  issues.map((i) => `${[...prefixo, ...i.path.map(String)].join(".")}: ${i.message}`).join("; ");

/** O `ZodError` das entradas vira ErroDeRegra com o campo e a correção (CA-18). */
export function comCampoInvalidoComoErroDeRegra<T>(operacaoQueValidaAEntrada: () => T): T {
  try {
    return operacaoQueValidaAEntrada();
  } catch (erro) {
    if (!(erro instanceof z.ZodError)) throw erro;
    throw new ErroDeRegra(campos(erro.issues), "corrija o campo indicado e tente de novo");
  }
}

/** O conteúdo do pedido e quem o registrou, como o processo o recebe de Demandas. */
interface PedidoRecebido {
  readonly id: string;
  readonly projeto: string;
  readonly titulo: string;
  readonly tipo: string;
  readonly descricao: string;
  readonly objetivo?: string;
  readonly criada_por: Ator;
}

/**
 * CA-1: o processo do pedido recém-registrado, no estado da primeira Etapa, com o ticket 1 dela; grava a linha da demanda
 * com o conteúdo do pedido. Roda na unidade de trabalho do fluxo do registro, que alocou o ID do pedido.
 */
export const criarProcessoDoPedido = (
  banco: DatabaseSync,
  pedido: PedidoRecebido,
  ctx: ContextoDemanda,
): AgregadoDemanda => {
  const { id, projeto, titulo, tipo, descricao, objetivo, criada_por } = pedido;
  return gravarDemandaNova(
    banco,
    registrarDemanda({ id, projeto, titulo, tipo, descricao, objetivo }, criada_por, ctx),
  );
};

/** CA-2 e CA-3: sem as obrigatórias recusa listando todas; completa, o processo vai ao Gate da demanda. */
export const levarAoGateDaDemanda = (
  banco: DatabaseSync,
  id: string,
  autor: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda =>
  comCampoInvalidoComoErroDeRegra(() => comDemanda(banco, id, (ag) => enviarDemanda(ag, autor, ctx)));

export const arquivar = (banco: DatabaseSync, id: string, ator: Ator, ctx: ContextoDemanda): AgregadoDemanda =>
  comCampoInvalidoComoErroDeRegra(() => comDemanda(banco, id, (ag) => arquivarDemanda(ag, ator, ctx)));

/**
 * Arquivar concluídas: cada demanda concluída entre as `demandas` do projeto, uma transação por demanda, como o Arquivar
 * da demanda. Quais são as demandas do projeto, e se ele existe, quem chama pergunta a Demandas.
 */
export const arquivarConcluidas = (
  banco: DatabaseSync,
  demandas: readonly string[],
  autor: Ator,
  relogio: Relogio,
): AgregadoDemanda[] =>
  situacaoDasDemandas(banco, demandas)
    .filter((d) => d.estado === "concluida")
    .map(({ id }) => arquivar(banco, id, autor, { agora: relogio.agora() }));

/** Só o Auditor reabre o ticket falho, com a instrução para a sessão que o retomar; devolve o ticket já aberto. */
export const reabrir = (
  banco: DatabaseSync,
  demandaId: string,
  entrada: { ticket_id: number; instrucao: string },
  ator: Ator,
  relogio: Relogio,
): TicketDemanda => {
  const ag = comCampoInvalidoComoErroDeRegra(() =>
    comDemanda(banco, demandaId, (a) => reabrirTicket(a, entrada, ator, { agora: relogio.agora() })),
  );
  return existe(
    ag.tickets.find((t) => t.ticket_id === entrada.ticket_id),
    "ticket não encontrado",
    "confira o endereço",
  );
};

/**
 * CA-1 e CA-6 a CA-10: registra o problema do encerramento e devolve a demanda à revisão; o problema registrado é o
 * último do agregado devolvido. A descrição vazia recusa como regra, e nada é gravado.
 */
export const registrarProblemaDaDemanda = (
  banco: DatabaseSync,
  demandaId: string,
  entrada: Pick<ProblemaDaDemanda, "passo" | "descricao" | "checks_falhos" | "comentarios_abertos">,
  ator: Ator,
  relogio: Relogio,
): AgregadoDemanda =>
  comCampoInvalidoComoErroDeRegra(() =>
    comDemanda(banco, demandaId, (ag) =>
      registrarProblemaNoEncerramento(ag, { demanda_id: demandaId, ...entrada }, ator, { agora: relogio.agora() }),
    ),
  );

/** O comentário da thread do PR da demanda cuja resposta proposta espera o Auditor; fora disso, recusa. */
export const comentarioEsperandoOAuditor = (
  banco: DatabaseSync,
  demandaId: string,
  pr: number,
  thread: string,
): ComentarioDoPR => {
  const comentario = lerComentariosDoPR(banco, demandaId, pr).find((c) => c.thread === thread);
  if (comentario?.estado !== "proposta") {
    throw new ErroDeRegra(
      `o comentário ${thread} da demanda ${demandaId} não tem resposta esperando o Auditor`,
      "recarregue a página",
    );
  }
  return comentario;
};

/** O Auditor aceita a resposta que viu: a que mudou depois de a página abrir é recusada. */
export const concordarComAResposta = (
  banco: DatabaseSync,
  demandaId: string,
  pr: number,
  thread: string,
  respostaVista: string,
): void => {
  escrever(banco, () => {
    const comentario = comentarioEsperandoOAuditor(banco, demandaId, pr, thread);
    if (comentario.resposta !== respostaVista) {
      throw new ErroDeRegra("a resposta mudou depois que a página foi aberta", "recarregue e confira o texto novo");
    }
    gravarComentarioDoPR(banco, { ...comentario, estado: "aceita" });
  });
};

/** Volta o comentário a `aberto` com a indicação, para a resposta ser reescrita; o texto anterior fica até lá. */
export const pedirReescritaDaResposta = (
  banco: DatabaseSync,
  demandaId: string,
  pr: number,
  thread: string,
  indicacao: string,
): void => {
  escrever(banco, () => {
    const comentario = comentarioEsperandoOAuditor(banco, demandaId, pr, thread);
    gravarComentarioDoPR(banco, { ...comentario, estado: "aberto", indicacao });
  });
};

/**
 * O comentário fica sem resposta até a revisão do problema da reprovação terminar, e mantém o problema que o registrou
 * pela primeira vez: os commits desde ele seguem valendo na próxima proposta.
 */
export const descartarRespostaReprovada = (banco: DatabaseSync, comentario: ComentarioDoPR): void => {
  const { resposta: _, desfecho: __, indicacao: ___, ...semResposta } = comentario;
  gravarComentarioDoPR(banco, { ...semResposta, estado: "aberto" });
};

/** A descrição da correção de um comentário do PR da rodada, que pode terminar sem alteração na worktree. */
export const comInstrucaoParaComentarioSemMudanca = (descricao: string): string =>
  `${descricao}\n\nSe o comentário não pede mudança, explique o motivo na sua última mensagem e não altere arquivo.`;

/** A resposta reprovada de um comentário do PR da rodada a volta a `implementar`; a recusa não descarta a resposta. */
export const devolverRodadaPelaRespostaReprovada = (
  banco: DatabaseSync,
  comentario: ComentarioDoPR,
  descricao: string,
  relogio: Relogio = relogioDoSistema,
): void => {
  const { demanda_id, rodada_id } = comentario;
  escrever(banco, () => {
    const { tickets } = comDemanda(banco, demanda_id, (ag) =>
      reprovarRespostaNaRodada(
        ag,
        { demanda_id, rodada_id, descricao: comInstrucaoParaComentarioSemMudanca(descricao) },
        AUDITOR,
        {
          agora: relogio.agora(),
        },
      ),
    );
    const ticket_da_reprovacao_id = Math.max(...tickets.map((t) => t.ticket_id));
    descartarRespostaReprovada(banco, { ...comentario, ticket_da_reprovacao_id });
  });
};

/**
 * CA-8 a CA-12 e CA-15: a submissão segue o caminho único de evidência (Avaliador, guarda dos anexos e gravação);
 * a recusa vira ErroDeRegra. `avisos` segue na resposta do CLI externo e hoje vai sempre vazio.
 */
export const submeterEvidenciaDaEntradaExterna = (
  banco: DatabaseSync,
  id: string,
  entrada: EntradaEvidencia,
  autor: Ator,
  origens: Origens,
): { demanda: AgregadoDemanda; avisos: string[] } =>
  comCampoInvalidoComoErroDeRegra(() => {
    const { tipo, dados, arquivos, rodada_id } = EntradaEvidencia.parse(entrada);
    const dono = rodada_id === undefined ? Endereco.daDemanda(id) : Endereco.daRodada(id, rodada_id);
    const submissao = { tipo, dono, produtor: autor, dados, anexos: arquivos };
    escrever(banco, () => {
      const avaliacao = submeterEvidenciaAvaliada(banco, submissao, { origens });
      if (avaliacao.resultado === "recusada") throw new ErroDeRegra(avaliacao.motivo, "corrija e submeta de novo");
    });
    return { demanda: carregarDemanda(banco, id), avisos: [] };
  });

/**
 * O Uso declarado de sessões da ferramenta externa (D10): vale até a demanda terminar, mesmo depois do envio. A sessão
 * que outra demanda já informou não é contada de novo e vira aviso; informar de novo a da própria demanda troca as linhas.
 */
export const declararUso = (banco: DatabaseSync, id: string, dados: unknown, autor: Ator): { avisos: string[] } => {
  const entrada = CustosRealizados.safeParse(dados);
  if (!entrada.success)
    throw new ErroDeRegra(campos(entrada.error.issues), "corrija o campo indicado e submeta de novo");
  return escrever(banco, () => {
    const { demanda } = carregarDemanda(banco, id);
    if (CICLO_DA_DEMANDA.ehTerminal(demanda.estado)) {
      throw new ErroDeRegra(`a demanda ${id} já terminou (${demanda.estado})`, "o Uso declarado vale até a conclusão");
    }
    if (!demanda.enviada) exigirAutoria(demanda, autor, "declarar o Uso da");
    const avisos: string[] = [];
    for (const { ferramenta, sessao, linhas } of entrada.data.sessoes) {
      const uso = {
        ferramenta,
        sessao,
        demanda_id: id,
        linhas: linhas.map(({ provedor, modelo, ...numeros }) => ({
          modelo: `${provedor}/${modelo}`,
          ...numeros,
          chamadas: 0,
        })),
      };
      const { demandaDona } = montarSessoesDeAgente({ banco }).declararUso(uso);
      if (demandaDona !== id) {
        avisos.push(
          `a sessão ${sessao} de ${ferramenta} já consta na demanda ${demandaDona} e não é contada de novo para ${id}`,
        );
      }
    }
    return { avisos };
  });
};
