/** A rota das Etapas do SDLC: o catálogo como a web o lê, com a ordem do SDLC e os estados de cada ciclo. */
import { descreverEtapasDoSdlc } from "./consulta_etapas.ts";
import { EtapasDoSdlc } from "../contrato/etapas.ts";
import type { Rota } from "../rotas.ts";

export const ROTAS_DAS_ETAPAS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/etapas",
    operacao: { nome: "etapa listar", descricao: "Etapas do SDLC, a ordem delas e os estados de cada ciclo" },
    tratar: ({ cicloDeVida }) => descreverEtapasDoSdlc(cicloDeVida.etapas()),
    resposta: EtapasDoSdlc,
  },
];
