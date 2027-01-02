import { z } from "zod";
import type { Ambiente, IdentificadorDoProcesso } from "../../../ambiente/publico.ts";
import type { Effort, Modelo, PrecoDoModelo } from "../../modelos/publico.ts";
import type { EntregaDaSessao } from "./entrega.ts";
import type { EventoDoAgente } from "./eventos.ts";
import type { LinhaDeUso } from "./uso.ts";

/** Como o agente trabalha: sozinho até o fim, conversando com o Auditor, ou só lendo (sem ferramentas de escrita). */
export const ModoTrabalho = z.enum(["autonomo", "interativo", "consulta"]);
export type ModoTrabalho = z.infer<typeof ModoTrabalho>;

/** O que a consulta devolve: o stdout do agente e o Uso que ela gastou. */
export interface RespostaDaConsulta {
  saida: string;
  uso: LinhaDeUso[];
}

/** O que quem pede a sessão declara do agente: o que ele pode usar, o que sabe e qual harness o roda. */
export interface AgenteDeclarado extends EntregaDaSessao {
  /** O texto que o agente recebe no prompt de sistema, além do prompt da execução. */
  instrucoesDeSistema?: string;
  /** A pasta de onde vem a confiança herdada do Auditor: a raiz git do projeto, ou a da execução sem projeto. */
  repositorio: string;
  /** `false` sobe o agente sem nenhum servidor MCP; ausente, valem os configurados pelo Auditor. */
  mcp?: boolean;
  /** O harness que roda o agente; ausente, o pi. */
  harness?: "pi" | "claude-code";
}

/**
 * O agente declarado com o que Sessões sabe da execução aberta: o adapter monta a linha de comando, com só as skills
 * entregues, e resolve a confiança do Auditor no `repositorio`.
 */
export interface LancamentoDoAgente extends AgenteDeclarado {
  raiz: string;
  sessao: string;
  /** A pasta do processo (`saida/`, `vazio/`), sob a raiz. */
  dir: string;
  modelo?: Modelo;
  effort?: Effort;
  modo: ModoTrabalho;
}

/** O processo do agente lançado num Ambiente. */
export interface ProcessoDoAgente {
  /** O grupo de processos do agente no Ambiente (F4 §7). */
  readonly identificador: IdentificadorDoProcesso;
  /** Um comando do protocolo, como uma linha JSON no stdin. */
  enviar(comando: object): void;
  /** Resolve com o código de saída quando o agente termina e o stdout fecha, inclusive se ele nem chegou a rodar. */
  readonly saiu: Promise<number | null>;
  /** SIGTERM no grupo, um tempo de graça, e SIGKILL no grupo, para não sobrar o que o agente abriu, mesmo que ele já tenha saído; no Windows o Ambiente ignora o sinal ao PID que já saiu. */
  parar(): Promise<void>;
}

/** O que a compactação da conversa de uma sessão deixou: os SHA-256 das imagens que o JSONL cita e os bytes liberados. */
export interface ConversaCompactada {
  referencias: string[];
  bytesLiberados: number;
}

/**
 * O Harness (F4 §6.1): a ferramenta que roda o agente de código num Ambiente, hoje o pi (`harness/infra/pi/`). O resto
 * do serviço só conhece esta interface; a única instância concreta nasce na composição e chega pelas `SessoesDeAgente`.
 * O adapter traduz os eventos e o Uso do harness para os contratos da Fabriquinha (`eventos.ts`, `uso.ts`).
 */
export interface Harness {
  /**
   * Lança o agente do `lancamento` no `ambiente`, em `cwd`, com o stderr no `log`; cada evento do stdout vai para
   * `aoEvento`. O adapter monta a linha de comando e as variáveis de ambiente sem credenciais; `variaveisDoServico` (o
   * token e o endereço da API do agente) entram por cima delas.
   */
  lancar(
    ambiente: Ambiente,
    lancamento: LancamentoDoAgente,
    opcoes: { cwd: string; log: string; variaveisDoServico?: Record<string, string> },
    aoEvento: (evento: EventoDoAgente) => void,
  ): ProcessoDoAgente;
  /**
   * A consulta (F4 §6.5): uma chamada única, sem ferramentas, que só lê o `prompt`. Devolve a resposta e o Uso, ou
   * `undefined` se o agente falhou ou passou de `limiteMs`.
   */
  perguntar(
    prompt: string,
    modelo: Modelo | undefined,
    limiteMs: number,
    effort?: Effort,
  ): Promise<RespostaDaConsulta | undefined>;
  /** Todos os pares provedor/modelo que o harness conhece (F4 §9). */
  listarModelos(): Promise<Modelo[]>;
  /**
   * O preço de cada modelo que o harness conhece e sabe o preço, com a origem: a fonte do catálogo de preços com que o
   * custo não informado é estimado. Recusa (ErroDeRegra) se o harness não responde.
   */
  precosDosModelos(): Promise<PrecoDoModelo[]>;
  /** O arquivo da conversa da sessão `sessao` sob `raiz`, ou `undefined` se ainda não existe. */
  arquivoDaSessao(raiz: string, sessao: string): string | undefined;
  /** O Uso da sessão por provedor e modelo, só o de `[inicio, fim]` (ms); nenhum se a sessão ainda não tem arquivo. */
  lerUsoDaSessao(raiz: string, sessao: string, inicio: number, fim: number): LinhaDeUso[];
  /**
   * Troca cada imagem base64 da conversa por `fabriquinha-arquivo:<sha256>`, guardando o binário por `guardarImagem`
   * (que devolve o SHA-256), e comprime o JSONL em `.jsonl.zst`. Sem `.jsonl` (ainda sem conversa, ou já compactada)
   * não há o que fazer. A linha que não é JSON passa sem mudança.
   */
  compactarConversa(
    raiz: string,
    sessao: string,
    guardarImagem: (bytes: Buffer, mimeType: string) => string,
  ): ConversaCompactada;
}
