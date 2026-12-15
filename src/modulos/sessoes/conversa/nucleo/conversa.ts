/** As mensagens de uma conversa guardada (F4 §6.1.2). Puro: recebe as entradas já lidas (`lerConversaDoArquivo`). */

/** Sem espaço no fim: a seleção múltipla vem como "User selected:\n- 1. ...\n- 2. ..." (pacote-pi/extensions/pergunta.ts). */
const PREFIXOS_DE_RESPOSTA = ["User answered:", "User selected:"];
const LIMITE_DOS_ARGUMENTOS = 200;

type MensagemDaConversa = Mensagem & { toolCallId?: string };

/** Linha fora da forma esperada (null, sem message, message sem content) e bloco que não é objeto não são conversa. */
const mensagensDaConversa = (conversa: readonly unknown[]): MensagemDaConversa[] =>
  conversa.flatMap((entrada) => {
    const message = (entrada as { message?: MensagemDaConversa } | null)?.message;
    if (typeof message?.content === "string") return [message];
    if (!Array.isArray(message?.content)) return [];
    return [
      {
        ...message,
        content: (message.content as unknown[]).filter((b) => typeof b === "object" && b !== null),
      },
    ];
  });

/**
 * As perguntas que o agente fez com `perguntar` e que o Auditor respondeu: casa a chamada com o resultado pelo
 * `toolCallId`. Cancelamento e resposta vazia ficam de fora.
 */
export function perguntasRespondidasNaConversa(conversa: readonly unknown[]): { pergunta: string; resposta: string }[] {
  const mensagens = mensagensDaConversa(conversa);
  const perguntaPorChamada = new Map<string, string>();
  for (const m of mensagens.filter((m) => m.role === "assistant")) {
    for (const b of blocos(m)) {
      const { id, arguments: args } = b as Bloco & { id?: string };
      if (b.type === "toolCall" && b.name === "perguntar" && id) {
        perguntaPorChamada.set(id, (args as { question?: string } | undefined)?.question ?? "");
      }
    }
  }
  return mensagens.flatMap((m) => {
    const pergunta = m.role === "toolResult" && perguntaPorChamada.get(String(m.toolCallId));
    const prefixo = PREFIXOS_DE_RESPOSTA.find((p) => texto(m).startsWith(p));
    const resposta = prefixo ? texto(m).slice(prefixo.length).trim() : "";
    return pergunta && resposta ? [{ pergunta, resposta }] : [];
  });
}

interface Bloco {
  type?: string;
  text?: string;
  name?: string;
  arguments?: unknown;
}

/** A parte de uma mensagem do pi que o histórico mostra (formato da sessão do pi). */
export interface Mensagem {
  role?: string;
  content: string | Bloco[];
  toolName?: string;
  isError?: boolean;
  provider?: string;
  model?: string;
}

const blocos = (m: Mensagem): Bloco[] =>
  typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;

/** O texto da mensagem; imagens e raciocínio ficam de fora. */
export const texto = (m: Mensagem): string =>
  blocos(m)
    .filter((b) => b.type === "text")
    .map((b) => String(b.text))
    .join("\n");

/** Um passo da conversa: o que o usuário ou o agente escreveu, ou uma chamada de ferramenta sem a saída. */
export type PassoDaConversa =
  | { tipo: "mensagem"; autor: "usuario" | "agente"; texto: string }
  | { tipo: "chamada"; nome: string; argumentos: string; resultado: "funcionou" | "falhou" | "sem resultado" };

const resultadoDaChamada = (falhou: boolean | undefined): "funcionou" | "falhou" | "sem resultado" => {
  if (falhou === undefined) return "sem resultado";
  return falhou ? "falhou" : "funcionou";
};

const argumentosCortados = (argumentos: unknown): string => {
  const json = JSON.stringify(argumentos ?? {});
  return json.length > LIMITE_DOS_ARGUMENTOS ? `${json.slice(0, LIMITE_DOS_ARGUMENTOS)}…` : json;
};

/**
 * Os passos da conversa na ordem em que aconteceram: mensagens do usuário, textos do agente e chamadas de ferramenta com
 * os argumentos cortados em 200 caracteres e o resultado (`isError` do `toolResult`). Raciocínio e saída ficam de fora.
 */
export function passosDaConversa(conversa: readonly unknown[]): PassoDaConversa[] {
  const mensagens = mensagensDaConversa(conversa);
  const falhouPorChamada = new Map(
    mensagens.filter((m) => m.role === "toolResult").map((m) => [String(m.toolCallId), m.isError === true]),
  );
  return mensagens.flatMap((m): PassoDaConversa[] => {
    if (m.role === "user") return [{ tipo: "mensagem", autor: "usuario", texto: texto(m) }];
    if (m.role !== "assistant") return [];
    return blocos(m).flatMap((b): PassoDaConversa[] => {
      if (b.type === "text") return [{ tipo: "mensagem", autor: "agente", texto: String(b.text) }];
      if (b.type !== "toolCall") return [];
      const resultado = resultadoDaChamada(falhouPorChamada.get(String((b as Bloco & { id?: string }).id)));
      return [{ tipo: "chamada", nome: String(b.name), argumentos: argumentosCortados(b.arguments), resultado }];
    });
  });
}
