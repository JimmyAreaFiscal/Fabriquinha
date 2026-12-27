/**
 * A consolidação da memória: entre 21h00 e 23h59 em Brasília, arquiva os fatos que não foram lembrados no trabalho nas
 * últimas 14 demandas da persona. Arquivar não apaga; repetir dentro da janela não muda o resultado.
 */
import type { DatabaseSync } from "node:sqlite";
import { estaNaJanelaDaConsolidacao, type Relogio } from "../../../../shared/nucleo/relogio.ts";
import { arquivarFatosEsquecidosPelaConsolidacao } from "../armazenamento/fatos.ts";

const DEMANDAS_SEM_LEMBRAR_PARA_ARQUIVAR = 14;

/**
 * Arquiva os fatos esquecidos se o relógio está na janela da consolidação; fora dela, não faz nada.
 */
export function consolidarFatosDaMemoria(banco: DatabaseSync, relogio: Relogio): void {
  const agora = relogio.agora();
  if (!estaNaJanelaDaConsolidacao(agora)) return;
  arquivarFatosEsquecidosPelaConsolidacao(banco, DEMANDAS_SEM_LEMBRAR_PARA_ARQUIVAR, agora);
}
