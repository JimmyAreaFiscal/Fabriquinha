/**
 * A tradução dos registros do stdout do Claude Code (`--output-format stream-json`) para o contrato de eventos da
 * Fabriquinha (`nucleo/eventos.ts`). A mensagem que fecha vai no formato da conversa guardada (a do pi), que o chat, o
 * Uso e a compactação já leem. Só aqui se lê o formato do Claude Code.
 */
import type { EventoDoAgente } from "../../nucleo/eventos.ts";

type RegistroDoClaude = Record<string, unknown>;

interface BlocoDoClaude {
  type?: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

interface MensagemDoClaude {
  id?: string;
  model?: string;
  usage?: Record<string, number>;
}

const ehObjeto = (valor: unknown): valor is Record<string, unknown> => typeof valor === "object" && valor !== null;

const blocosDe = (mensagem: unknown): BlocoDoClaude[] =>
  ehObjeto(mensagem) && Array.isArray(mensagem.content) ? (mensagem.content as BlocoDoClaude[]) : [];

function textoDoResultado(conteudo: unknown): string {
  if (typeof conteudo === "string") return conteudo;
  return Array.isArray(conteudo)
    ? (conteudo as BlocoDoClaude[])
        .filter((bloco) => bloco.type === "text")
        .map((bloco) => String(bloco.text))
        .join("\n")
    : "";
}

const blocoNoFormatoDaConversa = (bloco: BlocoDoClaude): object =>
  bloco.type === "tool_use" ? { type: "toolCall", id: bloco.id, name: bloco.name, arguments: bloco.input } : bloco;

const mensagemDeEncerramento = (stopReason: string, errorMessage?: string): EventoDoAgente => ({
  type: "message_end",
  message: { role: "assistant", content: [], stopReason, ...(errorMessage !== undefined && { errorMessage }) },
});

const deltaDeTexto = (tipo: string, delta: string): EventoDoAgente => ({
  type: "message_update",
  assistantMessageEvent: { type: tipo, delta },
});

export class TradutorDoClaude {
  #emTurno = false;
  #abortado = false;
  #emEscrita: (MensagemDoClaude & { content: BlocoDoClaude[] }) | undefined;
  readonly #nomesDasFerramentas = new Map<string, string>();

  /** O próximo `result` encerra o turno como abortado. */
  abortar(): void {
    this.#abortado = true;
  }

  /** Os eventos do contrato para o registro do Claude Code; o que a Fabriquinha não lê vira `sinal_de_vida`. */
  traduzir(registro: RegistroDoClaude): EventoDoAgente[] {
    switch (registro.type) {
      case "stream_event":
        return this.#deStreamEvent(ehObjeto(registro.event) ? registro.event : {});
      case "assistant":
        return this.#deAssistente(ehObjeto(registro.message) ? registro.message : {});
      case "user":
        return this.#deUsuario(registro.message);
      case "result":
        return this.#deResultado(registro);
      default:
        return [{ type: "sinal_de_vida" }];
    }
  }

  #comecarTurno(): EventoDoAgente[] {
    if (this.#emTurno) return [];
    this.#emTurno = true;
    return [{ type: "agent_start" }];
  }

  #deStreamEvent(evento: Record<string, unknown>): EventoDoAgente[] {
    const delta = ehObjeto(evento.delta) ? evento.delta : {};
    if (evento.type === "message_start") {
      return [...this.#comecarTurno(), { type: "message_start", message: { role: "assistant" } }];
    }
    if (evento.type !== "content_block_delta") return [{ type: "sinal_de_vida" }];
    if (delta.type === "text_delta") return [deltaDeTexto("text_delta", String(delta.text))];
    if (delta.type === "thinking_delta") return [deltaDeTexto("thinking_delta", String(delta.thinking))];
    return [{ type: "sinal_de_vida" }];
  }

  #deAssistente(mensagem: MensagemDoClaude): EventoDoAgente[] {
    const eventos = this.#comecarTurno();
    if (this.#emEscrita && this.#emEscrita.id !== mensagem.id) eventos.push(...this.#fecharMensagem());
    const blocos = blocosDe(mensagem);
    this.#emEscrita = { ...this.#emEscrita, ...mensagem, content: [...(this.#emEscrita?.content ?? []), ...blocos] };
    for (const bloco of blocos.filter((b) => b.type === "tool_use")) {
      this.#nomesDasFerramentas.set(String(bloco.id), String(bloco.name));
      eventos.push({
        type: "tool_execution_start",
        toolCallId: String(bloco.id),
        toolName: String(bloco.name),
        args: ehObjeto(bloco.input) ? bloco.input : {},
      });
    }
    return eventos;
  }

  #deUsuario(mensagem: unknown): EventoDoAgente[] {
    const eventos = this.#fecharMensagem();
    for (const bloco of blocosDe(mensagem).filter((b) => b.type === "tool_result")) {
      const toolCallId = String(bloco.tool_use_id);
      const resultado = {
        role: "toolResult",
        toolCallId,
        toolName: this.#nomesDasFerramentas.get(toolCallId),
        content: [{ type: "text", text: textoDoResultado(bloco.content) }],
        isError: bloco.is_error === true,
      };
      eventos.push({ type: "tool_execution_end", toolCallId }, { type: "message_end", message: resultado });
    }
    return eventos;
  }

  #deResultado(registro: RegistroDoClaude): EventoDoAgente[] {
    const eventos = this.#fecharMensagem();
    if (this.#abortado) eventos.push(mensagemDeEncerramento("aborted"));
    else if (registro.is_error === true) {
      eventos.push(mensagemDeEncerramento("error", String(registro.result ?? registro.subtype)));
    }
    this.#emTurno = false;
    this.#abortado = false;
    return [...eventos, { type: "agent_settled" }];
  }

  #fecharMensagem(): EventoDoAgente[] {
    const mensagem = this.#emEscrita;
    this.#emEscrita = undefined;
    if (!mensagem) return [];
    const blocos = mensagem.content;
    const uso = {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      ...mensagem.usage,
    };
    const fechada = {
      role: "assistant",
      content: blocos.map(blocoNoFormatoDaConversa),
      provider: "anthropic",
      model: mensagem.model,
      usage: {
        input: uso.input_tokens,
        output: uso.output_tokens,
        cacheRead: uso.cache_read_input_tokens,
        cacheWrite: uso.cache_creation_input_tokens,
      },
      stopReason: blocos.some((bloco) => bloco.type === "tool_use") ? "toolUse" : "stop",
    };
    return [{ type: "message_end", message: fechada }];
  }
}
