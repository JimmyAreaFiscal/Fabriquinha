import { z } from "zod";
import { CatalogoDeOperacoes } from "../contrato/operacoes.ts";
import type { Rota } from "../rotas.ts";

const paraJsonSchema = (schema: z.ZodType) => z.toJSONSchema(schema, { io: "input" });

const catalogarOperacoes = (rotas: readonly Rota[]): CatalogoDeOperacoes =>
  rotas.flatMap(({ metodo, caminho, operacao }) => {
    if ("foraDoCatalogo" in operacao) return [];
    const { nome, descricao, corpo, consulta, confirmacao } = operacao;
    return [
      {
        nome,
        descricao,
        metodo,
        caminho,
        ...(corpo && { corpo: paraJsonSchema(corpo) }),
        ...(consulta && { consulta: paraJsonSchema(consulta) }),
        exige_confirmacao: confirmacao !== undefined,
      },
    ];
  });

export const rotaDoCatalogo = (rotas: readonly Rota[]): Rota => ({
  metodo: "GET",
  caminho: "/api/operacoes",
  operacao: { foraDoCatalogo: "é o próprio catálogo" },
  tratar: () => catalogarOperacoes(rotas),
  resposta: CatalogoDeOperacoes,
});
