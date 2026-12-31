import { z } from "zod";

z.config(z.locales.ptBR());

/** F3 §6 e F5 §3.2: limite de cada comando configurado pelo Auditor, no host e no Ambiente do Espaço. */
export const LIMITE_COMANDO_MS = 30 * 60_000;

/** Ordena como o `sort()` sem argumento, pela unidade de código UTF-16, mas com a comparação explícita. */
export const porUnidadeDeCodigo = (a: string, b: string): number => Number(a > b) - Number(a < b);

export const palavras = (texto: string): number => texto.match(/\S+/g)?.length ?? 0;

/** Para `.refine` de listas: o campo `campo` não se repete entre os itens. */
export const unicoPor =
  <C extends string>(campo: C) =>
  (itens: readonly Record<C, unknown>[]): boolean =>
    new Set(itens.map((item) => item[campo])).size === itens.length;

export const Id = z.number().int().positive();
export const Instante = z.iso.datetime({ offset: true });
export const Titulo = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\n]*$/, "título ocupa uma linha só");
export const Markdown = z.string().refine((t) => palavras(t) <= 1000, "texto excede 1.000 palavras");
export const Motivo = z.string().trim().min(1).max(2000);
/**
 * Um erro qualquer como `Motivo`, cortado em 2.000 caracteres: C6 e C8 nunca recusam a falha, e a execução nunca
 * fica `em_andamento` para sempre.
 */
export const motivo = (texto: string): string => Motivo.catch("falha sem mensagem").parse(texto.slice(0, 2000));
export const Slug = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "use letras minúsculas, números e hífen, começando por letra ou número (até 64)");

const ItemDoBoardsDoPedido = z.strictObject({
  numero: Id,
  tipo: z.string().min(1),
  titulo: z.string().min(1),
  link: z.url({ protocol: /^https$/ }),
});
export const ItensDoBoardsDoPedido = z.array(ItemDoBoardsDoPedido).min(1);

export type Id = z.infer<typeof Id>;
export type Instante = z.infer<typeof Instante>;
