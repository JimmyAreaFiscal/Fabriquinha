/**
 * O harness Claude Code: roda o `claude` no Ambiente em modo `stream-json`, traduz o stdout para o contrato de eventos e
 * grava a conversa no mesmo formato e lugar da sessão do pi, de modo que o chat, o Uso e a compactação leem a sessão sem
 * saber qual harness a escreveu. A consulta roda o `claude` no host, sem ferramentas.
 */
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as dormir } from "node:timers/promises";
import { z } from "zod";
import { relogioDoSistema } from "../../../../../shared/nucleo/relogio.ts";
import { executar } from "../../../../../shared/infra/processo.ts";
import { ambienteSemCredenciais } from "../../../../../shared/infra/isolamento_do_ambiente.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import type { Ambiente } from "../../../../ambiente/publico.ts";
import type { Effort, Modelo, PrecoDoModelo } from "../../../modelos/publico.ts";
import type { EventoDoAgente } from "../../nucleo/eventos.ts";
import type {
  ConversaCompactada,
  Harness,
  LancamentoDoAgente,
  ProcessoDoAgente,
  RespostaDaConsulta,
} from "../../nucleo/harness.ts";
import type { LinhaDeUso } from "../../nucleo/uso.ts";
import { arquivoDeInstrucoesDeSistemaDoLancamento, divisorJsonl, HarnessPi, objetoJson } from "../pi/harness_pi.ts";
import { TradutorDoClaude } from "./eventos_do_claude.ts";

const BINARIO_DO_CLAUDE = "claude";

const GRACA_ATE_O_SIGKILL_MS = 10_000;

const CODIGOS_DE_PROGRAMA_AUSENTE_NA_VAGA = [126, 127];

const FERRAMENTAS_DO_CLAUDE: Readonly<Record<string, string>> = {
  read: "Read",
  bash: "Bash",
  edit: "Edit",
  write: "Write",
};

const FERRAMENTAS_DE_ESCRITA = new Set(["bash", "edit", "write"]);

const MODELOS_DO_CLAUDE: readonly Modelo[] = ["opus", "sonnet", "haiku"].map((nome) => ({
  provedor: "anthropic",
  nome,
}));

const SaidaDaConsulta = z.object({
  result: z.string(),
  modelUsage: z
    .record(
      z.string(),
      z.object({
        inputTokens: z.number(),
        outputTokens: z.number(),
        cacheReadInputTokens: z.number(),
        cacheCreationInputTokens: z.number(),
        costUSD: z.number(),
      }),
    )
    .default({}),
});

const RECUSA_DO_CLAUDE_AUSENTE: EventoDoAgente = {
  type: "response",
  command: "prompt",
  success: false,
  error: "o claude não está no ambiente; instale o claude no sandbox do projeto",
};

type RodarComando = typeof executar;

const argumentosDoEffort = (effort: Effort | undefined): string[] =>
  effort && effort !== "off" && effort !== "minimal" ? ["--effort", effort] : [];

export class HarnessClaudeCode implements Harness {
  readonly #conversaGuardada: HarnessPi;
  readonly #rodarComando: RodarComando;
  readonly #gracaAteOSigkillMs: number;

  constructor(
    conversaGuardada = new HarnessPi(),
    rodarComando: RodarComando = executar,
    gracaAteOSigkillMs = GRACA_ATE_O_SIGKILL_MS,
  ) {
    this.#conversaGuardada = conversaGuardada;
    this.#rodarComando = rodarComando;
    this.#gracaAteOSigkillMs = gracaAteOSigkillMs;
  }

  /**
   * A linha de comando do agente: conversa por `stream-json` nos dois sentidos, a sessão da Fabriquinha como sessão do
   * Claude Code (`--resume` se a conversa já existe) e só as ferramentas da etapa que o Claude Code tem, liberadas sem
   * pedir permissão. A consulta (`modo` consulta) tira as de escrita. As skills entregues ficam em `dir/skills` e o prompt
   * as cita pelo caminho.
   * ponytail: a `perguntar` e as demais ferramentas só do pi ficam de fora; o Auditor não é consultado no Claude Code.
   */
  argumentos(
    lancamento: LancamentoDoAgente,
    conversaExistente: boolean,
    arquivoDeInstrucoesDeSistema?: string,
  ): string[] {
    const ferramentas = lancamento.ferramentas
      .filter((nome) => lancamento.modo !== "consulta" || !FERRAMENTAS_DE_ESCRITA.has(nome))
      .flatMap((nome) => FERRAMENTAS_DO_CLAUDE[nome] ?? [])
      .join(",");
    return [
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
      conversaExistente ? "--resume" : "--session-id",
      lancamento.sessao,
      ...(lancamento.modelo ? ["--model", lancamento.modelo.nome] : []),
      ...argumentosDoEffort(lancamento.effort),
      ...(arquivoDeInstrucoesDeSistema ? ["--append-system-prompt-file", arquivoDeInstrucoesDeSistema] : []),
      "--tools",
      ferramentas,
      "--allowedTools",
      ferramentas,
      ...(lancamento.mcp === false ? ["--strict-mcp-config"] : []),
    ];
  }

  lancar(
    ambiente: Ambiente,
    lancamento: LancamentoDoAgente,
    { cwd, log, variaveisDoServico }: { cwd: string; log: string; variaveisDoServico?: Record<string, string> },
    aoEvento: (evento: EventoDoAgente) => void,
  ): ProcessoDoAgente {
    const conversaExistente = this.arquivoDaSessao(lancamento.raiz, lancamento.sessao);
    const arquivo =
      conversaExistente ??
      join(
        this.#conversaGuardada.pastaDaSessao(lancamento.raiz, lancamento.sessao),
        `${relogioDoSistema.agora().replaceAll(/[:.]/g, "-")}_${lancamento.sessao}.jsonl`,
      );
    mkdirSync(dirname(arquivo), { recursive: true });
    const arquivoDeInstrucoesDeSistema = arquivoDeInstrucoesDeSistemaDoLancamento(lancamento.dir);
    const { instrucoesDeSistema } = lancamento;
    if (instrucoesDeSistema) {
      mkdirSync(lancamento.dir, { recursive: true });
      writeFileSync(arquivoDeInstrucoesDeSistema, instrucoesDeSistema);
    }
    const args = this.argumentos(
      lancamento,
      conversaExistente !== undefined,
      instrucoesDeSistema ? ambiente.caminhoNoAmbiente(arquivoDeInstrucoesDeSistema) : undefined,
    );
    anotar(log, `${BINARIO_DO_CLAUDE} ${args.join(" ")}`);
    const env = { ...this.#conversaGuardada.variaveisDeAmbiente(lancamento.dir, ambiente), ...variaveisDoServico };
    const processo = ambiente.lancar({
      programa: BINARIO_DO_CLAUDE,
      argumentos: args,
      cwd: ambiente.caminhoNoAmbiente(cwd),
      env: Object.fromEntries(
        Object.entries(env).filter((variavel): variavel is [string, string] => variavel[1] !== undefined),
      ),
    });
    const { identificador } = processo;
    const tradutor = new TradutorDoClaude();
    const emitir = (evento: EventoDoAgente) => {
      if (evento.type === "message_end" && evento.message) {
        const entrada = { type: "message", timestamp: relogioDoSistema.agora(), message: evento.message };
        appendFileSync(arquivo, `${JSON.stringify(entrada)}\n`);
      }
      aoEvento(evento);
    };
    processo.aoFalhar((erro) => {
      anotar(log, `${BINARIO_DO_CLAUDE}: ${erro.message}`);
      const falhaOriginal = erro.cause instanceof Error ? erro.cause : erro;
      if ((falhaOriginal as NodeJS.ErrnoException).code === "ENOENT") emitir(RECUSA_DO_CLAUDE_AUSENTE);
    });
    processo.stderr.on("data", (parte: Buffer) => {
      appendFileSync(log, parte);
    });
    const dividir = divisorJsonl();
    processo.stdout.setEncoding("utf8").on("data", (parte: string) => {
      for (const linha of dividir(parte)) {
        const registro = objetoJson(linha);
        if (registro) for (const evento of tradutor.traduzir(registro)) emitir(evento);
        else anotar(log, `${BINARIO_DO_CLAUDE}, fora do protocolo: ${linha}`);
      }
    });
    const saiu = processo.saiu.then((codigo) => {
      if (codigo !== null && CODIGOS_DE_PROGRAMA_AUSENTE_NA_VAGA.includes(codigo)) emitir(RECUSA_DO_CLAUDE_AUSENTE);
      return codigo;
    });
    const gracaAteOSigkillMs = this.#gracaAteOSigkillMs;
    return {
      identificador,
      saiu,
      enviar: (comando) => {
        const { type, message } = comando as { type: string; message: string };
        if (type === "abort") {
          tradutor.abortar();
          processo.stdin.write(
            `${JSON.stringify({ type: "control_request", request_id: randomUUID(), request: { subtype: "interrupt" } })}\n`,
          );
        } else if (type !== "extension_ui_response") {
          const conteudo = [{ type: "text", text: message }];
          emitir({ type: "message_end", message: { role: "user", content: conteudo } });
          processo.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: conteudo } })}\n`);
        }
      },
      async parar() {
        await ambiente.sinalizar(identificador, "SIGTERM");
        await Promise.race([saiu, dormir(gracaAteOSigkillMs, undefined, { ref: false })]);
        await ambiente.sinalizar(identificador, "SIGKILL");
      },
    };
  }

  /**
   * A consulta: uma chamada única do `claude -p` no host, sem ferramentas nem sessão guardada, com o prompt no stdin.
   * O Uso e o custo vêm do `modelUsage` da resposta JSON. `undefined` se o claude falhou, passou de `limiteMs` ou
   * respondeu fora do formato.
   */
  async perguntar(
    prompt: string,
    modelo: Modelo | undefined,
    limiteMs: number,
    effort?: Effort,
  ): Promise<RespostaDaConsulta | undefined> {
    const args = [
      "-p",
      "--output-format",
      "json",
      "--no-session-persistence",
      ...(modelo ? ["--model", modelo.nome] : []),
      ...argumentosDoEffort(effort),
      "--tools",
      "",
    ];
    try {
      const env = ambienteSemCredenciais(process.env, join(tmpdir(), "fabriquinha-vazio"));
      const r = await this.#rodarComando(BINARIO_DO_CLAUDE, args, { env, limiteMs, entrada: prompt });
      if (r.codigo !== 0) return undefined;
      const { result, modelUsage } = SaidaDaConsulta.parse(JSON.parse(r.saida));
      const uso: LinhaDeUso[] = Object.entries(modelUsage).map(([nome, u]) => ({
        modelo: `anthropic/${nome}`,
        tokens_entrada: u.inputTokens,
        tokens_saida: u.outputTokens,
        tokens_cache_leitura: u.cacheReadInputTokens,
        tokens_cache_escrita: u.cacheCreationInputTokens,
        custo: u.costUSD,
        chamadas: 1,
      }));
      return { saida: result, uso };
    } catch {
      return undefined;
    }
  }

  /**
   * ponytail: o Claude Code não lista modelos; valem os apelidos que ele aceita em `--model`. Listar os nomes completos
   * se o catálogo de personas precisar deles.
   */
  listarModelos(): Promise<Modelo[]> {
    return Promise.resolve([...MODELOS_DO_CLAUDE]);
  }

  /**
   * ponytail: o Claude Code não publica preços; o custo da execução fica desconhecido e a Fabriquinha o estima pelo
   * catálogo do pi. Informar o custo da `result` se a estimativa não bastar.
   */
  precosDosModelos(): Promise<PrecoDoModelo[]> {
    return Promise.resolve([]);
  }

  arquivoDaSessao(raiz: string, sessao: string): string | undefined {
    return this.#conversaGuardada.arquivoDaSessao(raiz, sessao);
  }

  lerUsoDaSessao(raiz: string, sessao: string, inicio: number, fim: number): LinhaDeUso[] {
    return this.#conversaGuardada.lerUsoDaSessao(raiz, sessao, inicio, fim);
  }

  compactarConversa(
    raiz: string,
    sessao: string,
    guardarImagem: (bytes: Buffer, mimeType: string) => string,
  ): ConversaCompactada {
    return this.#conversaGuardada.compactarConversa(raiz, sessao, guardarImagem);
  }
}
