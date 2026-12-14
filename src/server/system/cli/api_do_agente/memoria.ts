/**
 * `memoria lembrar` do agente: devolve os fatos da persona da execução parecidos com a situação. A regra é do Ciclo de
 * Vida do agente, que confere a execução aberta e a persona; a rota só lê o corpo.
 */
import { PedidoMemoriaLembrar, RespostaMemoriaLembrar } from "../../api/contrato/agente/agente.ts";
import { PREFIXO_DA_API_DO_AGENTE, type RotaDoAgente } from "./rotas.ts";

export function rotasDeMemoriaLembrar(): RotaDoAgente[] {
  return [
    {
      metodo: "POST",
      caminho: `${PREFIXO_DA_API_DO_AGENTE}memoria/lembrar`,
      resposta: RespostaMemoriaLembrar,
      tratar: ({ agente, corpo }) => ({
        fatos: agente.lembrarFatos(PedidoMemoriaLembrar.parse(corpo).situacao ?? ""),
      }),
    },
  ];
}
