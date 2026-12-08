import type { IncomingHttpHeaders, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { GestaoDeAmbientes } from "../../../modulos/ambiente/publico.ts";
import type { CicloDeVida } from "../../../modulos/ciclo_de_vida/publico.ts";
import type { GestaoDeDemandas } from "../../../modulos/demandas/publico.ts";
import type { RepositorioDoProjeto } from "../../../modulos/repositorio/publico.ts";
import type { ConfiguracaoDoAmbiente } from "../../../shared/nucleo/configuracao_do_ambiente.ts";
import { Id } from "../../../shared/nucleo/primitivos.ts";
import type { Relogio } from "../../../shared/nucleo/relogio.ts";
import type { Parametros } from "../../web/compartilhado/caminhos.ts";

export interface AmbientesDoServico {
  gestao: GestaoDeAmbientes;
  raiz: string;
  configurar(configuracao: ConfiguracaoDoAmbiente): void;
}
export interface Pedido {
  banco: DatabaseSync;
  cicloDeVida: CicloDeVida;
  ambientes: AmbientesDoServico;
  demandas: GestaoDeDemandas;
  repositorio: RepositorioDoProjeto;
  relogio: Relogio;
  params: Parametros;
  query: URLSearchParams;
  corpo: unknown;
  cabecalhos: IncomingHttpHeaders;
  resposta: ServerResponse;
}

interface RotaDaApi {
  metodo: "GET" | "POST" | "PUT" | "DELETE";
  caminho: string;
  tratar(pedido: Pedido): unknown;
}

export type Rota = RotaDaApi &
  ({ resposta: z.ZodType; fluxoSse?: undefined } | { fluxoSse: true; resposta?: undefined });

export const SemCorpoEmJson = z.undefined();

export const IdDoCaminho = z.coerce.number().pipe(Id);
