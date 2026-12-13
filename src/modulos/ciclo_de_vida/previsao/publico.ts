/**
 * A API de Previsão: quando cada demanda em andamento chega ao próximo gate humano e quando todas chegam, calculado a
 * cada dez minutos com o histórico dos tickets concluídos e a fila do Despacho. Não tem tabela: lê de Planejamento e
 * do Processo.
 */
export {
  INTERVALO_DA_PREVISAO_MS,
  montarPrevisaoDosGates,
  type PrevisaoDosGates,
} from "./aplicacao/previsao_dos_gates.ts";
