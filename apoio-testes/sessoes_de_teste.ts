/**
 * O apoio de teste de Sessões: o harness pi (que os testes montam com o executor falso), o motor de cada banco, as sessões
 * e as execuções gravadas e lidas direto, o token da execução, o Uso declarado e o catálogo de preços, com que os testes
 * de fora do módulo montam e conferem cenário sem passar pela interface `SessoesDeAgente`.
 */
import type { DatabaseSync } from "node:sqlite";
import { donoDoTicket, type TicketDaSessao } from "../src/modulos/ciclo_de_vida/processo/publico.ts";
import { carregarSessoesDoDono, comSessoesDoDono } from "../src/modulos/sessoes/execucao/aplicacao/sessoes_do_dono.ts";

/** As sessões do ticket, com as execuções e o Uso delas. */
export const carregarSessoesDoTicket = (banco: DatabaseSync, ticket: TicketDaSessao) =>
  carregarSessoesDoDono(banco, donoDoTicket(ticket));

/** Grava as sessões do ticket como a transição as deixa. */
export const comSessoesDoTicket = (
  banco: DatabaseSync,
  ticket: TicketDaSessao,
  transicao: Parameters<typeof comSessoesDoDono>[2],
) => comSessoesDoDono(banco, donoDoTicket(ticket), transicao);

export { carregarSessoesDoDono, donoDoTicket };
export { HarnessPi } from "../src/modulos/sessoes/harness/infra/pi/harness_pi.ts";
export { gravarTokenDaExecucao } from "../src/modulos/sessoes/execucao/armazenamento/sessoes_e_execucoes.ts";
export { criarSessao, iniciarExecucao, retomarSessao } from "../src/modulos/sessoes/execucao/nucleo/sessao.ts";
export { pastasDoProcesso } from "../src/modulos/sessoes/execucao/nucleo/pastas_da_execucao.ts";
export { MotorDasSessoes, type PedidoDeProcesso } from "../src/modulos/sessoes/execucao/aplicacao/motor_das_sessoes.ts";
export { motorDoBanco } from "../src/modulos/sessoes/execucao/aplicacao/montagem_das_sessoes.ts";
export { atividadeDo, PREFIXO_DA_RESPOSTA_AUTOMATICA } from "../src/modulos/sessoes/conversa/publico.ts";
export { gravarUsoDeclarado } from "../src/modulos/sessoes/metricas_de_execucao/armazenamento/uso_declarado.ts";
export { registrarUso } from "../src/modulos/sessoes/metricas_de_execucao/nucleo/uso_da_execucao.ts";
export { gravarCatalogoDePrecos } from "../src/modulos/sessoes/modelos/armazenamento/catalogo_de_precos.ts";
export { skillDoTipo } from "../src/modulos/sessoes/harness/infra/pi/pi.ts";
