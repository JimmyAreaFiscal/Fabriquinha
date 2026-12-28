import { registrarEventoDeInteracao } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { NovoEventoDeInteracao } from "../contrato/interacao.ts";
import { ORIENTACAO_PROJETO_INEXISTENTE } from "../projeto/consulta_projeto.ts";
import { type Rota, SemCorpoEmJson } from "../rotas.ts";

/**
 * `POST /api/interacao/eventos`: grava a abertura ou o fim de um artefato e a visita, o clique e o fim da visita à página.
 * O projeto é o da demanda quando há demanda, ou o projeto informado, que precisa existir; a página global não tem projeto.
 * Medir não pode atrapalhar o Auditor, então a falha ao gravar vai só para o log do serviço e a resposta é 204 do mesmo jeito.
 */
export const ROTAS_DA_INTERACAO: Rota[] = [
  {
    metodo: "POST",
    caminho: "/api/interacao/eventos",
    operacao: { foraDoCatalogo: "telemetria de uso que só o navegador envia" },
    resposta: SemCorpoEmJson,
    tratar: ({ banco, demandas, relogio, corpo }) => {
      const evento = NovoEventoDeInteracao.parse(corpo);
      const instante = relogio.agora();
      if (!("visita" in evento)) {
        registrarEventoDeInteracao(banco, { ...evento, projeto: demandas.pedido(evento.demanda).projeto, instante });
        return;
      }
      const projeto =
        evento.demanda !== undefined
          ? demandas.pedido(evento.demanda).projeto
          : evento.projeto && demandas.projeto(evento.projeto, ORIENTACAO_PROJETO_INEXISTENTE).nome;
      registrarEventoDeInteracao(banco, { ...evento, projeto, instante });
    },
  },
];
