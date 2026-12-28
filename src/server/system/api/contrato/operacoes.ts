import { z } from "zod";

const JsonSchema = z.record(z.string(), z.unknown());

/** Uma operação da API como a ferramenta externa a descobre: o nome, o que faz, como chamar e o que enviar. */
const OperacaoDoCatalogo = z.strictObject({
  nome: z.string(),
  descricao: z.string(),
  metodo: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  caminho: z.string(),
  corpo: JsonSchema.optional(),
  consulta: JsonSchema.optional(),
  exige_confirmacao: z.boolean(),
});

/** `GET /api/operacoes`. */
export const CatalogoDeOperacoes = z.array(OperacaoDoCatalogo);
export type CatalogoDeOperacoes = z.infer<typeof CatalogoDeOperacoes>;
