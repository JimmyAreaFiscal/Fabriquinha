/**
 * `memoria lembrar`, `refletir` e `aprender` do agente: a persona da execução lembra os fatos semelhantes à situação,
 * grava um fato e publica o `memoria.md` novo. A regra, inclusive a de que `refletir` e `aprender` só valem na reflexão,
 * é do Ciclo de Vida do agente; a rota só lê o corpo.
 */
import {
  PedidoMemoriaAprender,
  PedidoMemoriaLembrar,
  PedidoMemoriaRefletir,
  RespostaMemoriaAprender,
  RespostaMemoriaLembrar,
  RespostaMemoriaRefletir,
} from "../../api/contrato/agente/agente.ts";
import { PREFIXO_DA_API_DO_AGENTE, type RotaDoAgente } from "./rotas.ts";

export function rotasDeMemoria(): RotaDoAgente[] {
  return [
    {
      metodo: "POST",
      caminho: `${PREFIXO_DA_API_DO_AGENTE}memoria/lembrar`,
      resposta: RespostaMemoriaLembrar,
      tratar: async ({ agente, corpo }) => ({
        fatos: await agente.lembrarFatos(PedidoMemoriaLembrar.parse(corpo).situacao ?? ""),
      }),
    },
    {
      metodo: "POST",
      caminho: `${PREFIXO_DA_API_DO_AGENTE}memoria/refletir`,
      resposta: RespostaMemoriaRefletir,
      tratar: async ({ agente, corpo }) => ({
        fato_id: await agente.refletirFato(PedidoMemoriaRefletir.parse(corpo)),
      }),
    },
    {
      metodo: "POST",
      caminho: `${PREFIXO_DA_API_DO_AGENTE}memoria/aprender`,
      resposta: RespostaMemoriaAprender,
      tratar: ({ agente, corpo }) => ({
        versao: agente.aprenderNaMemoria(PedidoMemoriaAprender.parse(corpo)).versao,
      }),
    },
  ];
}
