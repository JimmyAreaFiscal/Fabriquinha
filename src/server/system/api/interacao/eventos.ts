import { gravarEventoDeInteracao } from "../../../../modulos/interacao/publico.ts";
import { NovoEventoDeArtefato } from "../contrato/interacao.ts";
import { type Rota, SemCorpoEmJson } from "../rotas.ts";

/**
 * `POST /api/interacao/eventos`: grava a abertura ou o fim de um artefato. Medir não pode atrapalhar o Auditor, então a
 * falha ao gravar vai só para o log do serviço e a resposta é 204 do mesmo jeito.
 */
export const ROTAS_DA_INTERACAO: Rota[] = [
  {
    metodo: "POST",
    caminho: "/api/interacao/eventos",
    resposta: SemCorpoEmJson,
    tratar: ({ banco, demandas, relogio, corpo }) => {
      const evento = NovoEventoDeArtefato.parse(corpo);
      gravarEventoDeInteracao(banco, {
        ...evento,
        projeto: demandas.pedido(evento.demanda).projeto,
        instante: relogio.agora(),
      });
    },
  },
];
