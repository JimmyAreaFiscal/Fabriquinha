import {
  comentarioEsperandoOAuditor,
  concordarComAResposta,
  descricaoDosComentariosAbertos,
  Endereco,
  descartarRespostaReprovada,
  devolverRodadaPelaRespostaReprovada,
  pedirReescritaDaResposta,
  type RefRodada,
} from "../../../../modulos/ciclo_de_vida/publico.ts";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { AUDITOR } from "../../../../shared/nucleo/demanda/ator.ts";
import { cancelarDemandaEmCascata, decidirGateDaDemanda } from "./cancelamento_em_cascata.ts";
import {
  ConcordanciaComAResposta,
  DecisaoDoPR,
  DemandaArquivada,
  DemandaComCanceladas,
  DemandaEmJson,
  ProblemaRegistrado,
  ReaberturaDoTicket,
  RegistroDoProblema,
  ReescritaDaResposta,
  ReprovacaoDaResposta,
  TicketReaberto,
} from "../contrato/demanda.ts";
import { MotivoDeRecusaEmJson } from "../contrato/despacho.ts";
import { type Pedido, type Rota, SemCorpoEmJson } from "../rotas.ts";
import { recusaEmJson } from "../inicio/inicio.ts";

/** O `:ref` do caminho como rodada (`I-206.R2`). */
function refDaRodada({ params }: Pedido): RefRodada {
  const { demanda_id, rodada_id } = Endereco.ler(String(params.ref));
  if (rodada_id === undefined)
    throw new ErroDeRegra(`${String(params.ref)} não é uma rodada`, "use o endereço da rodada, como I-206.R2");
  return { demanda_id, rodada_id };
}

/** O corpo é a entrada do gate (`resultado`, `nota` e `motivo`): quem valida é o gate. */
const decisaoDaDemanda = ({ cicloDeVida, demandas, params, corpo }: Pedido) =>
  decidirGateDaDemanda(cicloDeVida, demandas, String(params.id), corpo);

async function decisaoDoPlanejamento({ cicloDeVida, params, corpo }: Pedido) {
  const decidida = await cicloDeVida.decidir({ gate: "gate_planejamento", demanda: String(params.id), entrada: corpo });
  return decidida.demanda;
}

const decisaoDoPR = async (pedido: Pedido) => {
  const decidida = await pedido.cicloDeVida.decidir({
    gate: "gate_pr",
    rodada: refDaRodada(pedido),
    entrada: pedido.corpo,
  });
  return decidida.sessao === undefined ? decidida.demanda : { sessao: decidida.sessao };
};

const concluir = async (pedido: Pedido) => {
  const decidida = await pedido.cicloDeVida.decidir({ gate: "ajustes_concluidos", rodada: refDaRodada(pedido) });
  return decidida.demanda;
};

/** O `:ref` do caminho como ticket (`I-206.T3`). */
function refDoTicket({ params }: Pedido) {
  const { demanda_id, ticket_id } = Endereco.ler(String(params.ref));
  if (ticket_id === undefined)
    throw new ErroDeRegra(`${String(params.ref)} não é um ticket`, "use o endereço do ticket, como I-206.T3");
  return { demanda_id, ticket_id };
}

function reabertura(pedido: Pedido) {
  const { instrucao } = ReaberturaDoTicket.parse(pedido.corpo);
  return { ticket: pedido.cicloDeVida.reabrir(refDoTicket(pedido), instrucao) };
}

async function registroDoProblema({ cicloDeVida, params, corpo }: Pedido) {
  const { descricao } = RegistroDoProblema.parse(corpo);
  return { problema: await cicloDeVida.registrarProblema(String(params.id), descricao, AUDITOR) };
}

function concordancia({ banco, params, corpo }: Pedido) {
  const { resposta } = ConcordanciaComAResposta.parse(corpo);
  concordarComAResposta(banco, String(params.id), Number(params.pr), String(params.thread), resposta);
}

function reescrita({ banco, params, corpo }: Pedido) {
  const { indicacao } = ReescritaDaResposta.parse(corpo);
  pedirReescritaDaResposta(banco, String(params.id), Number(params.pr), String(params.thread), indicacao);
}

async function reprovacao({ banco, cicloDeVida, params, corpo, relogio }: Pedido) {
  const { motivo } = ReprovacaoDaResposta.parse(corpo);
  const id = String(params.id);
  const comentario = comentarioEsperandoOAuditor(banco, id, Number(params.pr), String(params.thread));
  const descricao = [
    `O Auditor reprovou a resposta proposta a um comentário do PR: ${motivo}`,
    descricaoDosComentariosAbertos(`#${String(comentario.pr)}`, [{ ...comentario, id: comentario.thread }]),
  ].join("\n\n");
  if (comentario.rodada_id !== undefined) {
    devolverRodadaPelaRespostaReprovada(banco, comentario, descricao, relogio);
    return undefined;
  }
  const problema = await cicloDeVida.registrarProblema(id, descricao, AUDITOR);
  descartarRespostaReprovada(banco, comentario);
  return { problema };
}

/**
 * Aceito, responde 204; recusado pelo Despacho, responde o `MotivoDeRecusa`. No ticket do encerramento à espera do merge
 * ("Atualizar"), responde depois da conferência do PR final e, se a hospedagem falhar, com o erro dela.
 */
async function executar(pedido: Pedido): Promise<unknown> {
  const recusa = await pedido.cicloDeVida.executarAgora(refDoTicket(pedido));
  return recusa && recusaEmJson(recusa);
}

const cancelamento = ({ cicloDeVida, demandas, params }: Pedido) =>
  cancelarDemandaEmCascata(cicloDeVida, demandas, String(params.id));
const arquivamento = ({ cicloDeVida, params }: Pedido) => ({ demanda: cicloDeVida.arquivar([String(params.id)])[0] });

export const ROTAS_DAS_ACOES_DE_DEMANDA: Rota[] = [
  { metodo: "POST", caminho: "/api/demandas/:id/decisao", tratar: decisaoDaDemanda, resposta: DemandaComCanceladas },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/planejamento/decisao",
    tratar: decisaoDoPlanejamento,
    resposta: DemandaEmJson,
  },
  { metodo: "POST", caminho: "/api/demandas/rodadas/:ref/pr", tratar: decisaoDoPR, resposta: DecisaoDoPR },
  {
    metodo: "POST",
    caminho: "/api/demandas/rodadas/:ref/ajustes/concluir",
    tratar: concluir,
    resposta: DemandaEmJson,
  },
  { metodo: "POST", caminho: "/api/demandas/tickets/:ref/reabrir", tratar: reabertura, resposta: TicketReaberto },
  { metodo: "POST", caminho: "/api/demandas/tickets/:ref/executar", tratar: executar, resposta: MotivoDeRecusaEmJson },
  { metodo: "POST", caminho: "/api/demandas/:id/problemas", tratar: registroDoProblema, resposta: ProblemaRegistrado },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/comentarios/:pr/:thread/concordar",
    tratar: concordancia,
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/comentarios/:pr/:thread/reescrever",
    tratar: reescrita,
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/comentarios/:pr/:thread/reprovar",
    tratar: reprovacao,
    resposta: ProblemaRegistrado.optional(),
  },
  { metodo: "POST", caminho: "/api/demandas/:id/cancelar", tratar: cancelamento, resposta: DemandaComCanceladas },
  { metodo: "POST", caminho: "/api/demandas/:id/arquivar", tratar: arquivamento, resposta: DemandaArquivada },
];
