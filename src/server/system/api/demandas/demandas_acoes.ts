import {
  comentarioEsperandoOAuditor,
  concordarComAResposta,
  descricaoDosComentariosAbertos,
  Endereco,
  descartarRespostaReprovada,
  devolverRodadaPelaRespostaReprovada,
  EntradaDoGate,
  pedirReescritaDaResposta,
  type RefRodada,
} from "../../../../modulos/ciclo_de_vida/publico.ts";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { Ator, AUDITOR } from "../../../../shared/nucleo/demanda/ator.ts";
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

export function auditorDoPedido({ cabecalhos }: Pedido): Ator {
  if (!cabecalhos.authorization?.startsWith("Bearer")) return AUDITOR;
  const via = { ferramenta: cabecalhos["x-fabriquinha-ferramenta"], sessao: cabecalhos["x-fabriquinha-sessao"] };
  return Ator.parse({ tipo: "auditor", via });
}

/** O corpo é a entrada do gate (`resultado`, `nota` e `motivo`): quem valida é o gate. */
const decisaoDaDemanda = (pedido: Pedido) =>
  decidirGateDaDemanda(
    pedido.cicloDeVida,
    pedido.demandas,
    String(pedido.params.id),
    pedido.corpo,
    auditorDoPedido(pedido),
  );

async function decisaoDoPlanejamento(pedido: Pedido) {
  const decidida = await pedido.cicloDeVida.decidir(
    { gate: "gate_planejamento", demanda: String(pedido.params.id), entrada: pedido.corpo },
    auditorDoPedido(pedido),
  );
  return decidida.demanda;
}

const decisaoDoPR = async (pedido: Pedido) => {
  const decidida = await pedido.cicloDeVida.decidir(
    { gate: "gate_pr", rodada: refDaRodada(pedido), entrada: pedido.corpo },
    auditorDoPedido(pedido),
  );
  return decidida.sessao === undefined ? decidida.demanda : { sessao: decidida.sessao };
};

const concluir = async (pedido: Pedido) => {
  const decidida = await pedido.cicloDeVida.decidir(
    { gate: "ajustes_concluidos", rodada: refDaRodada(pedido) },
    auditorDoPedido(pedido),
  );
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
  return { ticket: pedido.cicloDeVida.reabrir(refDoTicket(pedido), instrucao, auditorDoPedido(pedido)) };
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

function textoDoCancelamento({ demandas, params }: Pedido): string {
  const id = String(params.id);
  const dependentes = demandas.pedido(id).dependentesPendentes.join(", ") || "nenhuma";
  return `a demanda ${id} será cancelada, junto com estas dependentes: ${dependentes}`;
}

const confirmacaoDaDecisao = (pedido: Pedido): string | undefined =>
  (pedido.corpo as { resultado?: unknown } | null | undefined)?.resultado === "reprovado"
    ? textoDoCancelamento(pedido)
    : undefined;

const cancelamento = (pedido: Pedido) =>
  cancelarDemandaEmCascata(pedido.cicloDeVida, pedido.demandas, String(pedido.params.id), auditorDoPedido(pedido));
const arquivamento = (pedido: Pedido) => ({
  demanda: pedido.cicloDeVida.arquivar([String(pedido.params.id)], auditorDoPedido(pedido))[0],
});

export const ROTAS_DAS_ACOES_DE_DEMANDA: Rota[] = [
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/decisao",
    operacao: {
      nome: "demanda decidir",
      descricao: "Aprova ou reprova a demanda; reprovar a cancela",
      corpo: EntradaDoGate,
      confirmacao: confirmacaoDaDecisao,
    },
    tratar: decisaoDaDemanda,
    resposta: DemandaComCanceladas,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/planejamento/decisao",
    operacao: {
      nome: "demanda decidir-planejamento",
      descricao: "Aprova ou reprova o plano da demanda",
      corpo: EntradaDoGate,
    },
    tratar: decisaoDoPlanejamento,
    resposta: DemandaEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/rodadas/:ref/pr",
    operacao: { nome: "rodada decidir-pr", descricao: "Decide o PR da rodada", corpo: EntradaDoGate },
    tratar: decisaoDoPR,
    resposta: DecisaoDoPR,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/rodadas/:ref/ajustes/concluir",
    operacao: { nome: "rodada concluir-ajustes", descricao: "Conclui os ajustes da rodada" },
    tratar: concluir,
    resposta: DemandaEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/tickets/:ref/reabrir",
    operacao: { nome: "ticket reabrir", descricao: "Reabre um ticket que falhou", corpo: ReaberturaDoTicket },
    tratar: reabertura,
    resposta: TicketReaberto,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/tickets/:ref/executar",
    operacao: { nome: "ticket executar", descricao: "Executa o ticket agora ou diz por que não pode" },
    tratar: executar,
    resposta: MotivoDeRecusaEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/problemas",
    operacao: {
      nome: "demanda registrar-problema",
      descricao: "Registra um problema no encerramento da demanda",
      corpo: RegistroDoProblema,
    },
    tratar: registroDoProblema,
    resposta: ProblemaRegistrado,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/comentarios/:pr/:thread/concordar",
    operacao: {
      nome: "comentario concordar",
      descricao: "Concorda com a resposta proposta a um comentário do PR",
      corpo: ConcordanciaComAResposta,
    },
    tratar: concordancia,
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/comentarios/:pr/:thread/reescrever",
    operacao: {
      nome: "comentario reescrever",
      descricao: "Pede outra redação da resposta a um comentário do PR",
      corpo: ReescritaDaResposta,
    },
    tratar: reescrita,
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/comentarios/:pr/:thread/reprovar",
    operacao: {
      nome: "comentario reprovar",
      descricao: "Reprova a resposta proposta a um comentário do PR",
      corpo: ReprovacaoDaResposta,
    },
    tratar: reprovacao,
    resposta: ProblemaRegistrado.optional(),
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/cancelar",
    operacao: {
      nome: "demanda cancelar",
      descricao: "Cancela a demanda e as dependentes",
      confirmacao: textoDoCancelamento,
    },
    tratar: cancelamento,
    resposta: DemandaComCanceladas,
  },
  {
    metodo: "POST",
    caminho: "/api/demandas/:id/arquivar",
    operacao: {
      nome: "demanda arquivar",
      descricao: "Arquiva a demanda",
      confirmacao: ({ params }) => `a demanda ${String(params.id)} será arquivada`,
    },
    tratar: arquivamento,
    resposta: DemandaArquivada,
  },
];
