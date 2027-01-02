/**
 * O harness pi (F4 §6.1): o binário, a linha de comando e o ambiente de cada modo, o lançamento em modo RPC com o
 * framing do stdout e a parada do grupo de processos, a consulta sem ferramentas, a lista de modelos e o arquivo da sessão.
 */
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as dormir } from "node:timers/promises";
import { z } from "zod";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { executar } from "../../../../../shared/infra/processo.ts";
import {
  comprimirArquivo,
  gravarSincronizado,
  lerTextoTalvezComprimido,
} from "../../../../../shared/infra/texto_comprimido.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import { ambienteSemCredenciais, chavesDeProvedorDoLlm } from "../../../../../shared/infra/isolamento_do_ambiente.ts";
import { type Ambiente } from "../../../../ambiente/publico.ts";
import type { Effort, Modelo, PrecoDoModelo } from "../../../modelos/publico.ts";
import { pastaDaSkillEntregue } from "../../nucleo/entrega.ts";
import type { EventoDoAgente } from "../../nucleo/eventos.ts";
import type {
  ConversaCompactada,
  Harness,
  LancamentoDoAgente,
  ProcessoDoAgente,
  RespostaDaConsulta,
} from "../../nucleo/harness.ts";
import type { LinhaDeUso } from "../../nucleo/uso.ts";
import { type RegistroDoPi, traduzirEventoDoPi } from "./eventos_do_pi.ts";
import { lerUsoDoPi } from "./leitor_de_uso_pi.ts";
import { PACOTE } from "../../../../../shared/infra/isolamento_do_ambiente.ts";
import { confianca } from "./pi.ts";

/** O modelo como o `get_available_models` do RPC do pi o descreve: o `cost` em dólares por milhão de tokens. */
const ModeloDoCatalogoDoPi = z.object({
  provider: z.string(),
  id: z.string(),
  cost: z.object({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number() }).optional(),
});

/** A resposta do RPC do pi ao `get_available_models`. */
const RespostaDoCatalogoDoPi = z.object({
  type: z.literal("response"),
  command: z.literal("get_available_models"),
  success: z.literal(true),
  data: z.object({ models: z.array(ModeloDoCatalogoDoPi) }),
});

/** Quanto o RPC do pi pode levar para listar os modelos com o preço. */
const LIMITE_DO_CATALOGO_MS = 30_000;

/**
 * O preço de cada modelo do catálogo do pi. O pi declara 0 nos modelos cujo preço não sabe (os das extensões sem preço
 * configurado): o preço todo zero fica de fora, para o custo deles seguir desconhecido em vez de virar US$ 0.
 * ponytail: as faixas (`cost.tiers`, por chamada acima de N tokens de entrada) ficam de fora; o Uso da execução soma as
 * chamadas, e a estimativa usa o preço base. Guardar o Uso por chamada se a estimativa precisar das faixas.
 */
function precosDoCatalogoDoPi(modelos: readonly z.infer<typeof ModeloDoCatalogoDoPi>[]): PrecoDoModelo[] {
  return modelos.flatMap(({ provider, id, cost }) =>
    cost && cost.input + cost.output + cost.cacheRead + cost.cacheWrite > 0
      ? [
          {
            modelo: { provedor: provider, nome: id },
            usd_por_milhao: {
              entrada: cost.input,
              saida: cost.output,
              cache_leitura: cost.cacheRead,
              cache_escrita: cost.cacheWrite,
            },
            origem: "pi",
          },
        ]
      : [],
  );
}

/** Entre o SIGTERM e o SIGKILL no grupo (F4 §6.7). */
const GRACA_MS = 10_000;

/**
 * Divide o stdout em registros JSONL só em `\n`, tirando um `\r` final (F4 §6.1.2). O `readline` do Node não serve:
 * ele também quebra em U+2028 e U+2029, que são válidos dentro de strings JSON.
 */
export function divisorJsonl(): (parte: string) => string[] {
  let resto = "";
  return (parte) => {
    const tudo = resto + parte;
    const fim = tudo.lastIndexOf("\n") + 1;
    resto = tudo.slice(fim);
    return tudo
      .slice(0, fim)
      .split("\n")
      .map((linha) => linha.replace(/\r$/, ""))
      .filter((linha) => linha !== "");
  };
}

/**
 * O objeto JSON da linha, ou `undefined` se ela não é JSON ou não é objeto (`null`, número): um neto que herda o
 * stdout pode escrever qualquer coisa nele, e o ouvinte do `data` não pode lançar.
 */
export function objetoJson(linha: string): RegistroDoPi | undefined {
  try {
    const valor: unknown = JSON.parse(linha);
    return typeof valor === "object" && valor !== null ? (valor as RegistroDoPi) : undefined;
  } catch {
    return undefined;
  }
}

/** O Uso de todos os arquivos do diretório de sessão (o pi só grava os `.jsonl` dela), sem janela: a consulta é um Trabalho só. */
function usoDaSessaoEm(dir: string): LinhaDeUso[] {
  return arquivosJsonlEm(dir).flatMap((nome) => {
    const texto = lerTextoTalvezComprimido(join(dir, nome));
    return texto === undefined ? [] : lerUsoDoPi(texto, 0, Infinity);
  });
}

/** Os arquivos `<instante>_<sessaoPi>.jsonl[.zst]` de `dir`; `dir` sem a pasta não tem nenhum. */
const arquivosJsonlEm = (dir: string): string[] =>
  existsSync(dir)
    ? [...new Set(readdirSync(dir).map((nome) => nome.replace(/\.zst$/, "")))].filter((nome) => nome.endsWith(".jsonl"))
    : [];

const arquivosDaSessaoEm = (dir: string, sessaoPi: string): string[] =>
  arquivosJsonlEm(dir).filter((nome) => nome.endsWith(`_${sessaoPi}.jsonl`));

const PREFIXO_DA_IMAGEM_GUARDADA = "fabriquinha-arquivo:";

/**
 * Troca, em `valor` e em tudo o que ele contém, o base64 de cada bloco `type: "image"` pela referência ao SHA-256 que
 * `guardarImagem` devolve, e põe cada SHA-256 citado em `referencias`. Devolve se trocou alguma.
 */
function trocarImagensPorReferencias(
  valor: unknown,
  guardarImagem: (bytes: Buffer, mimeType: string) => string,
  referencias: Set<string>,
): boolean {
  if (typeof valor !== "object" || valor === null) return false;
  const bloco = valor as Record<string, unknown>;
  if (bloco.type === "image" && typeof bloco.data === "string") {
    if (bloco.data.startsWith(PREFIXO_DA_IMAGEM_GUARDADA)) {
      referencias.add(bloco.data.slice(PREFIXO_DA_IMAGEM_GUARDADA.length));
      return false;
    }
    const sha256 = guardarImagem(
      Buffer.from(bloco.data, "base64"),
      typeof bloco.mimeType === "string" ? bloco.mimeType : "",
    );
    referencias.add(sha256);
    bloco.data = `${PREFIXO_DA_IMAGEM_GUARDADA}${sha256}`;
    return true;
  }
  return Object.values(bloco).reduce<boolean>(
    (trocou, filho) => trocarImagensPorReferencias(filho, guardarImagem, referencias) || trocou,
    false,
  );
}

/** O texto de sistema vai por arquivo: o `pi.cmd` do Windows não aceita argumento com quebra de linha. */
export const arquivoDeInstrucoesDeSistemaDoLancamento = (dir: string): string => join(dir, "instrucoes_de_sistema.md");

/** Como a consulta roda o pi: `executar` do host; os testes trocam. */
type RodarComando = typeof executar;

/** A linha de comando do agente, com os caminhos das skills entregues e a confiança do `trust.json` já resolvidos. */
interface LinhaDeComandoDoAgente extends Pick<
  LancamentoDoAgente,
  "raiz" | "sessao" | "modelo" | "effort" | "modo" | "ferramentas"
> {
  skills: readonly string[];
  arquivoDeInstrucoesDeSistema?: string;
  confianca: boolean | undefined;
}

export class HarnessPi implements Harness {
  readonly #rodarComando: RodarComando;
  readonly #gracaAteOSigkillMs: number;

  constructor(rodarComando: RodarComando = executar, gracaAteOSigkillMs = GRACA_MS) {
    this.#rodarComando = rodarComando;
    this.#gracaAteOSigkillMs = gracaAteOSigkillMs;
  }

  /** O binário do pi: `$FABRIQUINHA_PI` ou `pi` do PATH (F4 §10). */
  binarioPi(): string {
    return process.env.FABRIQUINHA_PI || "pi";
  }

  /**
   * F4 §6.1: a configuração do Auditor vale inteira, menos a descoberta de skills (`--no-skills`); a Fabriquinha só soma as skills entregues, a guarda, o `tempo_limite` do `bash`,
   * as proteções e o Uso dos subagentes, e a `perguntar`, que toma o lugar da `ask_user_question` (quebrada no modo RPC;
   * o pi não inicia com duas ferramentas de mesmo nome).
   * A consulta (F4 §6.5) copia a sessão principal para a sessão nova `sessaoPi` e tira só as ferramentas embutidas de
   * escrita; além das três da spec, o `powershell`, que o pi 0.84.4 também embute e que altera arquivos se houver `pwsh`.
   */
  argumentos(l: LinhaDeComandoDoAgente): string[] {
    return [
      "--mode",
      "rpc",
      "--session-dir",
      this.pastaDaSessao(l.raiz, l.sessao),
      "--session-id",
      l.sessao,
      ...(l.modelo ? ["--provider", l.modelo.provedor, "--model", l.modelo.nome] : []),
      ...(l.effort ? ["--thinking", l.effort] : []),
      ...(l.arquivoDeInstrucoesDeSistema ? ["--append-system-prompt", l.arquivoDeInstrucoesDeSistema] : []),
      "--no-skills",
      ...l.skills.flatMap((caminho) => ["--skill", caminho]),
      "--tools",
      l.ferramentas.join(","),
      "-e",
      join(PACOTE, "extensions", "guarda.ts"),
      "-e",
      join(PACOTE, "extensions", "pergunta.ts"),
      "-e",
      join(PACOTE, "extensions", "tempo_limite.ts"),
      "-e",
      join(PACOTE, "extensions", "protecoes_dos_subagentes.ts"),
      "-e",
      join(PACOTE, "extensions", "uso_dos_subagentes.ts"),
      ...(l.confianca === undefined ? [] : [l.confianca ? "--approve" : "--no-approve"]),
      "--exclude-tools",
      l.modo === "consulta" ? "ask_user_question,edit,write,bash,powershell" : "ask_user_question",
    ];
  }

  /** A linha de comando do `lancamento`, com a pasta de cada skill entregue no `ambiente` e a confiança do Auditor no repositório. */
  argumentosDoLancamento(lancamento: LancamentoDoAgente, ambiente: Pick<Ambiente, "caminhoNoAmbiente">): string[] {
    return this.argumentos({
      ...lancamento,
      skills: lancamento.skills.map((nome) => ambiente.caminhoNoAmbiente(pastaDaSkillEntregue(lancamento.dir, nome))),
      arquivoDeInstrucoesDeSistema: lancamento.instrucoesDeSistema
        ? ambiente.caminhoNoAmbiente(arquivoDeInstrucoesDeSistemaDoLancamento(lancamento.dir))
        : undefined,
      confianca: confianca(lancamento.repositorio),
    });
  }

  /**
   * F4 §6.1.2: o ambiente do serviço sem credenciais, com `gh` e `az` apontando para um diretório vazio de `dir` (a
   * pasta do processo) e as variáveis da Fabriquinha. O agente de um ticket fala com a API pelo cliente
   * empacotado, que vai à frente no PATH, e não recebe `FABRIQUINHA_ROOT` nem `FABRIQUINHA_EXECUCAO`: o condutor soma
   * `FABRIQUINHA_API` e `FABRIQUINHA_TOKEN`.
   * No Ambiente que isola as variáveis do serviço o env começa vazio, sem `process.env`: só as chaves de provedor do
   * LLM e as variáveis da Fabriquinha; o `PATH` (com `pacote-pi/bin` à frente) e o `PI_CODING_AGENT_DIR` vêm do próprio
   * Ambiente.
   */
  variaveisDeAmbiente(dir: string, ambiente?: Pick<Ambiente, "isolaAsVariaveisDoServico">): NodeJS.ProcessEnv {
    if (ambiente?.isolaAsVariaveisDoServico) {
      return { ...chavesDeProvedorDoLlm(process.env), FABRIQUINHA_SAIDA: join(dir, "saida") };
    }
    const {
      FABRIQUINHA_EXECUCAO: _execucaoHerdada,
      FABRIQUINHA_ROOT: _raizHerdada,
      ...semCredenciais
    } = ambienteSemCredenciais(process.env, join(dir, "vazio"));
    const chavesDoPath = Object.keys(semCredenciais).filter((chave) => chave.toUpperCase() === "PATH");
    const chaveDoPath = chavesDoPath[0] ?? "PATH";
    const semChavesDoPath = Object.fromEntries(
      Object.entries(semCredenciais).filter(([chave]) => !chavesDoPath.includes(chave)),
    );
    return {
      ...semChavesDoPath,
      [chaveDoPath]: [join(PACOTE, "bin"), semCredenciais[chaveDoPath]].filter(Boolean).join(delimiter),
      FABRIQUINHA_SAIDA: join(dir, "saida"),
    };
  }

  /** Lança o agente do `lancamento`, com a linha de comando no `log`. */
  lancar(
    ambiente: Ambiente,
    lancamento: LancamentoDoAgente,
    { cwd, log, variaveisDoServico }: { cwd: string; log: string; variaveisDoServico?: Record<string, string> },
    aoEvento: (evento: EventoDoAgente) => void,
  ): ProcessoDoAgente {
    if (lancamento.instrucoesDeSistema)
      writeFileSync(arquivoDeInstrucoesDeSistemaDoLancamento(lancamento.dir), lancamento.instrucoesDeSistema);
    const args = this.argumentosDoLancamento(lancamento, ambiente);
    anotar(log, `pi ${args.join(" ")}`);
    const env = { ...this.variaveisDeAmbiente(lancamento.dir, ambiente), ...variaveisDoServico };
    return this.lancarProcesso(ambiente, args, { cwd, env, log }, aoEvento);
  }

  /**
   * Lança o pi, pelo `ambiente`, num grupo próprio, com o stderr no `log`. Cada linha JSON do stdout vai para `aoEvento`,
   * traduzida para o contrato de eventos; linha fora do protocolo vai para o log. O stdin fica aberto: o modo RPC fala por ele.
   */
  lancarProcesso(
    ambiente: Ambiente,
    args: readonly string[],
    { cwd, env, log }: { cwd: string; env: NodeJS.ProcessEnv; log: string },
    aoEvento: (evento: EventoDoAgente) => void,
  ): ProcessoDoAgente {
    const processo = ambiente.lancar({
      programa: this.binarioPi(),
      argumentos: [...args],
      cwd: ambiente.caminhoNoAmbiente(cwd),
      env: Object.fromEntries(
        Object.entries(env).flatMap(([nome, valor]) => (valor === undefined ? [] : [[nome, valor]])),
      ),
    });
    const { identificador } = processo;
    processo.aoFalhar((erro) => {
      anotar(log, `pi: ${erro.message}`);
    });
    processo.stderr.on("data", (parte: Buffer) => {
      appendFileSync(log, parte);
    });
    const dividir = divisorJsonl();
    processo.stdout.setEncoding("utf8").on("data", (parte: string) => {
      for (const linha of dividir(parte)) {
        const registro = objetoJson(linha);
        if (registro) aoEvento(traduzirEventoDoPi(registro));
        else anotar(log, `pi, fora do protocolo: ${linha}`);
      }
    });
    const { saiu } = processo;
    const gracaAteOSigkillMs = this.#gracaAteOSigkillMs;
    return {
      identificador,
      saiu,
      enviar(comando) {
        processo.stdin.write(JSON.stringify(comando) + "\n");
      },
      async parar() {
        await ambiente.sinalizar(identificador, "SIGTERM");
        await Promise.race([saiu, dormir(gracaAteOSigkillMs, undefined, { ref: false })]);
        await ambiente.sinalizar(identificador, "SIGKILL");
      },
    };
  }

  /**
   * O modo consulta: uma chamada única do pi (`-p`) sem ferramentas, skills nem contexto do projeto: o modelo só lê o
   * `prompt`. A sessão do pi vai para um diretório temporário, apagado ao fim, só para o Uso ser lido por `lerUsoDoPi`. As extensões ficam, porque provedores como o claude-bridge são extensões do pi. Sem `modelo`,
   * vale o padrão do pi. O ambiente é o dos outros modos, sem credenciais de hospedagem nem do Sonar.
   * Devolve o stdout e o Uso, ou `undefined` se o pi falhou, saiu com código diferente de 0 ou passou de `limiteMs`.
   */
  async perguntar(
    prompt: string,
    modelo: Modelo | undefined,
    limiteMs: number,
    effort?: Effort,
  ): Promise<RespostaDaConsulta | undefined> {
    const dirDaSessao = mkdtempSync(join(tmpdir(), "fabriquinha-consulta-"));
    const args = [
      "-p",
      "--session-dir",
      dirDaSessao,
      "--no-tools",
      "--no-skills",
      "--no-context-files",
      "--no-prompt-templates",
      "--no-mcp",
      ...(modelo ? ["--model", `${modelo.provedor}/${modelo.nome}`] : []),
      ...(effort ? ["--thinking", effort] : []),
      prompt,
    ];
    let resposta: RespostaDaConsulta | undefined;
    try {
      const env = ambienteSemCredenciais(process.env, join(tmpdir(), "fabriquinha-vazio"));
      const r = await this.#rodarComando(this.binarioPi(), args, { env, limiteMs });
      if (r.codigo === 0) resposta = { saida: r.saida, uso: usoDaSessaoEm(dirDaSessao) };
    } catch {
      resposta = undefined;
    }
    rmSync(dirDaSessao, { recursive: true, force: true });
    return resposta;
  }

  /** Os pares da tabela de `pi --list-models`. */
  private async modelosDoPi(): Promise<Modelo[]> {
    const lista = await executar(this.binarioPi(), ["--list-models"]);
    if (lista.codigo !== 0) {
      throw new ErroDeRegra(
        `o pi falhou ao listar os modelos: ${lista.erro.trim()}`,
        "confira o pi rodando pi --list-models",
      );
    }
    // ponytail: um nome de modelo com dois espaços seguidos não casaria; nenhum provedor usa isso.
    return lista.saida
      .split("\n")
      .slice(1)
      .flatMap((linha) => {
        const [provedor, nome] = linha.trim().split(/\s{2,}/);
        return provedor && nome ? [{ provedor, nome }] : [];
      });
  }

  /** Todos os pares que o pi conhece (F4 §9, F7 §4.2). */
  listarModelos(): Promise<Modelo[]> {
    return this.modelosDoPi();
  }

  /**
   * O preço de cada modelo do catálogo do pi, pelo comando `get_available_models` do RPC, num pi sem sessão que sai ao
   * fim do stdin; `--offline` lê o catálogo que o pi já tem, sem esperar a rede.
   */
  async precosDosModelos(): Promise<PrecoDoModelo[]> {
    const rpc = await executar(this.binarioPi(), ["--mode", "rpc", "--no-session", "--offline"], {
      entrada: `${JSON.stringify({ type: "get_available_models" })}\n`,
      limiteMs: LIMITE_DO_CATALOGO_MS,
    });
    const resposta = rpc.saida
      .split("\n")
      .map((linha) => RespostaDoCatalogoDoPi.safeParse(objetoJson(linha)).data)
      .find((lida) => lida !== undefined);
    if (!resposta) {
      throw new ErroDeRegra(
        `o pi não informou os preços dos modelos: ${rpc.erro.trim()}`,
        "confira o pi rodando pi --mode rpc e o comando get_available_models",
      );
    }
    return precosDoCatalogoDoPi(resposta.data.models);
  }

  /**
   * A pasta onde o pi grava a sessão: `<raiz>/sessoes/<sessaoPi>`, uma por sessão, porque o container do Espaço monta
   * só a da sessão dele. A sessão que nasceu antes disso, solta em `<raiz>/sessoes`, continua lá.
   */
  pastaDaSessao(raiz: string, sessaoPi: string): string {
    const dirPlano = join(raiz, "sessoes");
    return arquivosDaSessaoEm(dirPlano, sessaoPi).length > 0 ? dirPlano : join(dirPlano, sessaoPi);
  }

  /**
   * O arquivo JSONL que o pi grava em `<raiz>/sessoes/<sessaoPi>/<instante>_<sessaoPi>.jsonl` (ou, nas sessões antigas,
   * direto em `<raiz>/sessoes`), ou `undefined` se ainda não existe. Mais de um arquivo para o mesmo ID é erro (F6 §3.1):
   * não há como saber qual é a sessão.
   */
  arquivoDaSessao(raiz: string, sessaoPi: string): string | undefined {
    const achados = [join(raiz, "sessoes"), join(raiz, "sessoes", sessaoPi)].flatMap((dir) =>
      arquivosDaSessaoEm(dir, sessaoPi).map((nome) => join(dir, nome)),
    );
    if (achados.length > 1) {
      throw new ErroDeRegra(
        `a sessão ${sessaoPi} tem ${String(achados.length)} arquivos: ${achados.join(", ")}`,
        "deixe só o arquivo da sessão e apague as cópias",
      );
    }
    return achados[0]?.replace(/\.zst$/, "");
  }

  /** F6 §3: o Uso do JSONL da sessão na janela `[inicio, fim]`. */
  lerUsoDaSessao(raiz: string, sessao: string, inicio: number, fim: number): LinhaDeUso[] {
    const arquivo = this.arquivoDaSessao(raiz, sessao);
    const texto = arquivo ? lerTextoTalvezComprimido(arquivo) : undefined;
    return texto === undefined ? [] : lerUsoDoPi(texto, inicio, fim);
  }

  /**
   * Reescreve o JSONL com as imagens trocadas por referência, trocando o arquivo por rename (as imagens já estão
   * guardadas antes), e só então o comprime: uma interrupção deixa um JSONL válido, com base64 ou com referências.
   */
  compactarConversa(
    raiz: string,
    sessao: string,
    guardarImagem: (bytes: Buffer, mimeType: string) => string,
  ): ConversaCompactada {
    const arquivo = this.arquivoDaSessao(raiz, sessao);
    if (!arquivo || !existsSync(arquivo)) return { referencias: [], bytesLiberados: 0 };
    const bytesDoOriginal = statSync(arquivo).size;
    const referencias = new Set<string>();
    const linhas = readFileSync(arquivo, "utf8")
      .split("\n")
      .map((linha) => {
        const registro = objetoJson(linha);
        if (!registro || !trocarImagensPorReferencias(registro, guardarImagem, referencias)) return linha;
        return JSON.stringify(registro);
      });
    const temporario = `${arquivo}.compactando`;
    gravarSincronizado(temporario, Buffer.from(linhas.join("\n")));
    renameSync(temporario, arquivo);
    comprimirArquivo(arquivo);
    return { referencias: [...referencias], bytesLiberados: bytesDoOriginal - statSync(`${arquivo}.zst`).size };
  }
}
