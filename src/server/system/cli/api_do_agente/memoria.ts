/**
 * `memoria registrar` do agente: grava o aprendizado na memória da persona da execução. A regra é do Ciclo de Vida do
 * agente, que confere a execução aberta e a persona; a rota só lê o corpo.
 */
import { PedidoMemoriaRegistrar, RespostaMemoriaRegistrar } from "../../api/contrato/agente/agente.ts";
import { PREFIXO_DA_API_DO_AGENTE, type RotaDoAgente } from "./rotas.ts";

export function rotasDeMemoriaRegistrar(): RotaDoAgente[] {
  return [
    {
      metodo: "POST",
      caminho: `${PREFIXO_DA_API_DO_AGENTE}memoria`,
      resposta: RespostaMemoriaRegistrar,
      tratar: ({ agente, corpo }) => {
        agente.registrarAprendizado(PedidoMemoriaRegistrar.parse(corpo).texto ?? "");
        return { registrado: true };
      },
    },
  ];
}
