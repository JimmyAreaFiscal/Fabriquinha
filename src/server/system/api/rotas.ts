/**
 * O contrato das rotas da API (F7 §4.2): uma linha por método e caminho. A rota só resolve a entrada, chama o F1/F4 e
 * devolve o que vira JSON; a guarda, a leitura do corpo, a tradução dos erros e a tabela das rotas ficam no servidor.
 * As rotas de cada tela importam daqui; este módulo não importa nenhuma delas.
 */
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

/**
 * Como a ferramenta externa descobre a rota. `corpo` e `consulta` são os schemas que o `tratar` usa; `confirmacao`
 * diz o que será afetado, sem gravar nada, ou `undefined` se o pedido não precisa de confirmação.
 */
type Operacao =
  | {
      nome: string;
      descricao: string;
      corpo?: z.ZodType;
      consulta?: z.ZodType;
      confirmacao?: (pedido: Pedido) => string | undefined;
    }
  | { foraDoCatalogo: string };

interface RotaDaApi {
  metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Padrão do caminho, com `:parametro` por segmento (`casar`). */
  caminho: string;
  operacao: Operacao;
  tratar(pedido: Pedido): unknown;
}

export type Rota = RotaDaApi &
  ({ resposta: z.ZodType; fluxoSse?: undefined } | { fluxoSse: true; resposta?: undefined });

export const SemCorpoEmJson = z.undefined();

export const IdDoCaminho = z.coerce.number().pipe(Id);
