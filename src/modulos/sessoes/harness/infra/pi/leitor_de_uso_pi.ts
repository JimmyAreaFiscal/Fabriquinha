import type { LinhaDeUso } from "../../nucleo/uso.ts";

/** O `usage` das mensagens, compactações, resumos de ramo e registros de uso do pi. */
interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost?: { total?: number };
}

/** Os campos de uma linha da sessão do pi que a coleta lê. */
interface Entrada {
  type?: string;
  timestamp?: string;
  provider?: string;
  model?: string;
  usage?: Usage | null;
  message?: {
    role?: string;
    provider?: string;
    model?: string;
    usage?: Usage | null;
  };
}

interface Modelo {
  provedor: string;
  modelo: string;
}

const DESCONHECIDO = "desconhecido";

type Mensagem = NonNullable<Entrada["message"]>;

/** A linha como entrada da sessão, ou `undefined` se não é JSON: a última fica pela metade quando o pi é morto. */
function lerLinha(linha: string): Entrada | undefined {
  try {
    return JSON.parse(linha) as Entrada;
  } catch {
    return undefined;
  }
}

const TIPOS_DE_ENTRADA_COM_USAGE = new Set(["compaction", "branch_summary", "usage"]);

/** O `usage` da entrada, nas que o `getSessionStats` do pi soma; `custom` e as demais não têm. */
function usageDaEntrada(e: Entrada, m: Mensagem | undefined): Usage | null | undefined {
  if (m?.role === "assistant" || m?.role === "toolResult") return m.usage;
  return TIPOS_DE_ENTRADA_COM_USAGE.has(String(e.type)) ? e.usage : undefined;
}

/** O modelo que gastou: a entrada `usage`, como a de um subagente, traz o próprio; as demais ficam com o último assistente. */
const donoDoUsage = (e: Entrada, ultimo: Modelo): Modelo =>
  e.type === "usage" ? { provedor: String(e.provider), modelo: String(e.model) } : ultimo;

/** O nome do modelo como `provedor/modelo`, a chave de `LinhaDeUso.modelo`. */
const nomeDoModelo = ({ provedor, modelo }: Modelo): string => `${provedor}/${modelo}`;

/**
 * Soma por provedor + modelo as entradas que o `/session` do pi soma (`getSessionStats`), com o uso dos subagentes,
 * só as de `timestamp` dentro de `[inicio, fim]` (F6 §3.1, §3.2). O uso sem modelo próprio fica com o último
 * assistente da sessão, mesmo que ele esteja fora da janela. Se alguma parcela do modelo não traz `cost.total`, o custo
 * dele é desconhecido (`null`), não zero.
 */
export function lerUsoDoPi(jsonl: string, inicio: number, fim: number): LinhaDeUso[] {
  const linhas = new Map<string, LinhaDeUso>();
  let ultimo: Modelo = { provedor: DESCONHECIDO, modelo: DESCONHECIDO };
  for (const linha of jsonl.split("\n")) {
    const e = lerLinha(linha);
    if (!e) continue;
    const m = e.type === "message" ? e.message : undefined;
    if (m?.role === "assistant") ultimo = { provedor: String(m.provider), modelo: String(m.model) };
    const t = Date.parse(String(e.timestamp));
    if (!(t >= inicio && t <= fim)) continue;
    const uso = usageDaEntrada(e, m);
    if (!uso) continue;
    const chave = nomeDoModelo(donoDoUsage(e, ultimo));
    const custo = uso.cost?.total;
    const l = linhas.get(chave) ?? {
      modelo: chave,
      tokens_entrada: 0,
      tokens_saida: 0,
      tokens_cache_leitura: 0,
      tokens_cache_escrita: 0,
      custo: 0,
      chamadas: 0,
    };
    linhas.set(chave, {
      ...l,
      tokens_entrada: l.tokens_entrada + uso.input,
      tokens_saida: l.tokens_saida + uso.output,
      tokens_cache_leitura: l.tokens_cache_leitura + uso.cacheRead,
      tokens_cache_escrita: l.tokens_cache_escrita + uso.cacheWrite,
      custo: l.custo === null || custo === undefined ? null : l.custo + custo,
      chamadas: l.chamadas + 1,
    });
  }
  return [...linhas.values()];
}
