import { plural } from "../../apresentacao/render.ts";
import type { Bloco, MensagemPi } from "./chat.ts";

/** Uma parte da mensagem do agente como o assistant-ui a guarda: texto, raciocínio ou chamada de ferramenta. */
export interface ParteDaMensagem {
  type: string;
  text?: string;
  artifact?: unknown;
}

/** Um passo da atividade do agente: um raciocínio ou uma chamada de ferramenta com o resultado, se já chegou. */
export type PassoDaAtividade =
  { tipo: "raciocinio"; texto: string } | { tipo: "ferramenta"; chamada: Bloco; resultado?: MensagemPi };

/** O que a mensagem do agente mostra: o texto corrido ou a atividade, os raciocínios e as chamadas em sequência. */
type GrupoDaMensagem =
  { tipo: "texto"; chave: string; texto: string } | { tipo: "atividade"; chave: string; passos: PassoDaAtividade[] };

function passoDaParte(parte: ParteDaMensagem): PassoDaAtividade | undefined {
  if (parte.type === "reasoning") return { tipo: "raciocinio", texto: String(parte.text) };
  if (parte.type !== "tool-call") return undefined;
  const { chamada, resultado: resultadoDaFerramenta } = parte.artifact as { chamada: Bloco; resultado?: MensagemPi };
  return resultadoDaFerramenta
    ? { tipo: "ferramenta", chamada, resultado: resultadoDaFerramenta }
    : { tipo: "ferramenta", chamada };
}

/**
 * As partes da mensagem em grupos: cada texto sozinho, e os raciocínios e as chamadas seguidos numa atividade só. A chave
 * é a posição da primeira parte do grupo, que não muda quando o agente acrescenta partes no fim.
 */
export function gruposDaMensagem(partes: readonly ParteDaMensagem[]): GrupoDaMensagem[] {
  const grupos: GrupoDaMensagem[] = [];
  partes.forEach((parte, posicao) => {
    if (parte.type === "text") {
      grupos.push({ tipo: "texto", chave: `texto-${String(posicao)}`, texto: String(parte.text) });
      return;
    }
    const passo = passoDaParte(parte);
    if (!passo) return;
    const ultimo = grupos.at(-1);
    if (ultimo?.tipo === "atividade") ultimo.passos.push(passo);
    else grupos.push({ tipo: "atividade", chave: `atividade-${String(posicao)}`, passos: [passo] });
  });
  return grupos;
}

interface AcaoDaFerramenta {
  verbo: string;
  um: string;
  varios: string;
}

const BUSCA: AcaoDaFerramenta = { verbo: "fez", um: "busca", varios: "buscas" };

const ACAO_DA_FERRAMENTA: Record<string, AcaoDaFerramenta> = {
  read: { verbo: "leu", um: "arquivo", varios: "arquivos" },
  bash: { verbo: "rodou", um: "comando", varios: "comandos" },
  write: { verbo: "escreveu", um: "arquivo", varios: "arquivos" },
  edit: { verbo: "editou", um: "arquivo", varios: "arquivos" },
  grep: BUSCA,
  find: BUSCA,
  ls: { verbo: "listou", um: "pasta", varios: "pastas" },
};

const LEITURA_DE_SKILL: AcaoDaFerramenta = { verbo: "leu", um: "skill", varios: "skills" };
const OUTRA_FERRAMENTA: AcaoDaFerramenta = { verbo: "usou", um: "ferramenta", varios: "ferramentas" };

function acaoDaChamada(chamada: Bloco): AcaoDaFerramenta {
  const caminho = (chamada.arguments as { path?: unknown } | undefined)?.path;
  if (chamada.name === "read" && typeof caminho === "string" && caminho.endsWith("SKILL.md")) return LEITURA_DE_SKILL;
  return ACAO_DA_FERRAMENTA[String(chamada.name)] ?? OUTRA_FERRAMENTA;
}

/** `a`, `a e b`, `a, b e c`. */
function emLista(itens: readonly string[]): string {
  return itens.length < 2 ? itens.join("") : `${itens.slice(0, -1).join(", ")} e ${String(itens.at(-1))}`;
}

/** A linha que resume a atividade e quantas chamadas deram erro: "Leu 1 skill e rodou 5 comandos". */
export function resumoDaAtividade(
  passos: readonly PassoDaAtividade[],
  emFluxo: boolean,
): { texto: string; comErro: number } {
  const contagemPorVerbo = new Map<string, Map<AcaoDaFerramenta, number>>();
  let comErro = 0;
  for (const passo of passos) {
    if (passo.tipo === "raciocinio") continue;
    if (passo.resultado?.isError) comErro++;
    const acao = acaoDaChamada(passo.chamada);
    const contagem = contagemPorVerbo.get(acao.verbo) ?? new Map<AcaoDaFerramenta, number>();
    contagem.set(acao, (contagem.get(acao) ?? 0) + 1);
    contagemPorVerbo.set(acao.verbo, contagem);
  }
  const frases = [...contagemPorVerbo].map(
    ([verbo, contagem]) =>
      `${verbo} ${[...contagem].map(([acao, quantas]) => plural(quantas, acao.um, acao.varios)).join(" e ")}`,
  );
  if (frases.length === 0) return { texto: emFluxo ? "Pensando…" : "Pensou", comErro };
  const texto = emLista(frases);
  return { texto: texto.charAt(0).toUpperCase() + texto.slice(1), comErro };
}
