/**
 * Os onze comandos do agente, cada um mapeado para um endpoint de /api/agente/*. O comando lê os argumentos, os arquivos
 * e o stdin (que só o cliente alcança) e manda o pedido; a regra e a conferência do escopo são do serviço.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type {
  PedidoEvidenciaAdd,
  PedidoMemoriaAprender,
  PedidoMemoriaLembrar,
  PedidoMemoriaRefletir,
  PedidoRevisaoDecidir,
  PedidoTicketCriar,
  RespostaAnexoEnviado,
  RespostaVezDoE2E,
} from "../../api/contrato/agente/agente.ts";
import {
  type ApiDoAgente,
  type Comando,
  type DepsDoCliente,
  ErroDeUso,
  ErroDoComando,
  frase,
  lerJsonDoArquivo,
  mensagem,
} from "./comando.ts";

const ESPERA_PELA_VEZ_DO_E2E_MS = 2000;
const RENOVACAO_DA_VEZ_DO_E2E_MS = 30_000;
const SINAIS_QUE_ENCERRAM_O_E2E = ["SIGINT", "SIGTERM"] as const;

const caminhoDaApi = (...partes: string[]): string => `/api/agente/${partes.map(encodeURIComponent).join("/")}`;

/** O anexo a enviar: o caminho absoluto no Ambiente do agente e o SHA-256 do arquivo, lido em blocos. */
async function lerAnexo(arquivo: string): Promise<RespostaAnexoEnviado> {
  const hash = createHash("sha256");
  try {
    for await (const bloco of createReadStream(arquivo)) hash.update(bloco as Buffer);
  } catch (error_) {
    throw new ErroDoComando(frase(`não consegui ler ${arquivo}: ${mensagem(error_)}`, "confira o caminho do arquivo"));
  }
  return { caminho: resolve(arquivo), sha256: hash.digest("hex") };
}

function opcaoObrigatoria(
  opcoes: Record<string, string | string[] | undefined>,
  nome: string,
  descricao: string,
): string {
  if (opcoes[nome] === undefined) throw new ErroDeUso(`falta --${nome} <${descricao}>`);
  return String(opcoes[nome]);
}

function idsDaOpcao(opcoes: Record<string, string | string[] | undefined>, nome: string): number[] | undefined {
  if (opcoes[nome] === undefined) return undefined;
  const texto = String(opcoes[nome]);
  if (!/^\s*[1-9]\d*(\s*,\s*[1-9]\d*)*\s*$/.test(texto))
    throw new ErroDeUso(`--${nome} espera os ids dos fatos separados por vírgula, como 12,15`);
  return texto.split(",").map(Number);
}

const ignorarFalhaDaVezDoE2E = (): undefined => undefined;

function esperarAteOuInterromper(milissegundos: number, interrupcao: AbortSignal): Promise<void> {
  return new Promise((resolver) => {
    const pararDeEsperar = () => {
      clearTimeout(temporizador);
      resolver();
    };
    const temporizador = setTimeout(() => {
      interrupcao.removeEventListener("abort", pararDeEsperar);
      resolver();
    }, milissegundos);
    interrupcao.addEventListener("abort", pararDeEsperar, { once: true });
  });
}

/**
 * Roda o comando pelo shell, repassa a saída dele e devolve o código de saída (`null` se um sinal o matou); `interrupcao`
 * encerra o shell e volta sem esperar o que ele lançou, que pode segurar a saída aberta.
 */
function rodarComandoNoAmbiente(
  comando: string,
  saida: Pick<DepsDoCliente, "stdout" | "stderr">,
  interrupcao: AbortSignal,
): Promise<number | null> {
  return new Promise((resolver, rejeitar) => {
    const filho = spawn(comando, { shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    filho.stdout.setEncoding("utf8").on("data", (texto: string) => saida.stdout.write(texto));
    filho.stderr.setEncoding("utf8").on("data", (texto: string) => saida.stderr.write(texto));
    const matarOComando = () => {
      filho.once("exit", () => {
        resolver(null);
      });
      filho.kill("SIGTERM");
    };
    interrupcao.addEventListener("abort", matarOComando, { once: true });
    filho.once("error", rejeitar);
    filho.once("close", (codigo) => {
      interrupcao.removeEventListener("abort", matarOComando);
      resolver(codigo);
    });
  });
}

/**
 * Espera a vez do e2e do projeto (dizendo quem a ocupa), roda o comando no Ambiente do agente renovando a vez e a libera
 * ao sair, inclusive quando um sinal encerra o comando.
 */
async function rodarComAVezDoE2E(
  comando: string,
  api: ApiDoAgente,
  saida: Pick<DepsDoCliente, "stdout" | "stderr">,
): Promise<unknown> {
  const interrupcao = new AbortController();
  const interromper = () => {
    interrupcao.abort(
      new ErroDoComando(frase("e2e rodar foi interrompido por sinal", "rode de novo para pedir a vez")),
    );
  };
  for (const sinal of SINAIS_QUE_ENCERRAM_O_E2E) process.on(sinal, interromper);
  const pedirOuRenovarAVez = async () => (await api.post(caminhoDaApi("e2e", "vez"), {})) as RespostaVezDoE2E;
  let renovador: NodeJS.Timeout | undefined;
  try {
    let ocupanteAnunciado: string | undefined;
    for (let vez = await pedirOuRenovarAVez(); !vez.tem_a_vez; vez = await pedirOuRenovarAVez()) {
      if (vez.ocupante !== ocupanteAnunciado) saida.stdout.write(`aguardando e2e de ${vez.ocupante}\n`);
      ocupanteAnunciado = vez.ocupante;
      await esperarAteOuInterromper(ESPERA_PELA_VEZ_DO_E2E_MS, interrupcao.signal);
      interrupcao.signal.throwIfAborted();
    }
    interrupcao.signal.throwIfAborted();
    renovador = setInterval(() => {
      pedirOuRenovarAVez().catch(ignorarFalhaDaVezDoE2E);
    }, RENOVACAO_DA_VEZ_DO_E2E_MS);
    const codigo = await rodarComandoNoAmbiente(comando, saida, interrupcao.signal);
    interrupcao.signal.throwIfAborted();
    if (codigo !== 0) {
      throw new ErroDoComando(frase(`o comando terminou com código ${String(codigo)}`, "veja a saída acima"));
    }
    return { codigo_de_saida: codigo };
  } finally {
    clearInterval(renovador);
    await api.post(caminhoDaApi("e2e", "vez", "liberar"), {}).catch(ignorarFalhaDaVezDoE2E);
    for (const sinal of SINAIS_QUE_ENCERRAM_O_E2E) process.off(sinal, interromper);
  }
}

function lerTextoDoArquivo(caminho: string): string {
  try {
    return readFileSync(caminho, "utf8");
  } catch (error_) {
    throw new ErroDoComando(frase(`não consegui ler ${caminho}: ${mensagem(error_)}`, "confira o caminho do arquivo"));
  }
}

export const COMANDOS_DO_AGENTE: readonly Comando[] = [
  {
    nome: "projeto ver",
    posicionais: [],
    argumentos: {},
    executar: (_, api) => api.get(caminhoDaApi("projeto")),
  },
  {
    nome: "demanda ver",
    posicionais: ["I-<n>"],
    argumentos: {},
    executar: ({ posicionais }, api) => api.get(caminhoDaApi("demandas", String(posicionais[0]))),
  },
  {
    nome: "ticket ver",
    posicionais: ["I-<n>.T<m>"],
    argumentos: {},
    executar: ({ posicionais }, api) => api.get(caminhoDaApi("tickets", String(posicionais[0]))),
  },
  {
    nome: "ticket criar",
    posicionais: ["I-<n>.R<m>"],
    opcoesDeUso: "--titulo <texto>",
    argumentos: { options: { titulo: { type: "string" } } },
    executar: ({ posicionais, opcoes }, api) => {
      const pedido: PedidoTicketCriar = { rodada: String(posicionais[0]), titulo: opcoes.titulo as string | undefined };
      return api.post(caminhoDaApi("tickets"), pedido);
    },
  },
  {
    nome: "revisao decidir",
    posicionais: ["I-<n>.T<m>", "aprovar|reprovar"],
    opcoesDeUso:
      "[--motivo <texto>] [--correcoes <json|->] [--plano <json|->] [--defeitos <json|->] [--conferencia <json|->]",
    argumentos: {
      options: {
        motivo: { type: "string" },
        correcoes: { type: "string" },
        plano: { type: "string" },
        defeitos: { type: "string" },
        conferencia: { type: "string" },
      },
    },
    executar: async ({ posicionais, opcoes }, api, stdin) => {
      const lerOpcao = async (opcao: "correcoes" | "plano" | "defeitos" | "conferencia") =>
        opcoes[opcao] === undefined ? undefined : lerJsonDoArquivo(String(opcoes[opcao]), stdin, `--${opcao}`);
      const pedido: PedidoRevisaoDecidir = {
        ticket: String(posicionais[0]),
        veredito: String(posicionais[1]),
        motivo: opcoes.motivo as string | undefined,
        correcoes: await lerOpcao("correcoes"),
        plano: await lerOpcao("plano"),
        defeitos: await lerOpcao("defeitos"),
        conferencia: await lerOpcao("conferencia"),
      };
      return api.post(caminhoDaApi("revisoes"), pedido);
    },
  },
  {
    nome: "memoria lembrar",
    posicionais: [],
    opcoesDeUso: "--situacao <a situação em que você está>",
    argumentos: { options: { situacao: { type: "string" } } },
    executar: ({ opcoes }, api) => {
      if (opcoes.situacao === undefined) throw new ErroDeUso("falta --situacao <a situação em que você está>");
      const pedido: PedidoMemoriaLembrar = { situacao: String(opcoes.situacao) };
      return api.post(caminhoDaApi("memoria", "lembrar"), pedido);
    },
  },
  {
    nome: "memoria refletir",
    posicionais: [],
    opcoesDeUso:
      "--fato <o que aconteceu> --resultado <o que resultou> --conclusao <o que concluiu> --justificativa <por que guardar> [--substitui <ids>] [--distinto-de <ids>]",
    argumentos: {
      options: {
        fato: { type: "string" },
        resultado: { type: "string" },
        conclusao: { type: "string" },
        justificativa: { type: "string" },
        substitui: { type: "string" },
        "distinto-de": { type: "string" },
      },
    },
    executar: ({ opcoes }, api) => {
      const pedido: PedidoMemoriaRefletir = {
        fato: opcaoObrigatoria(opcoes, "fato", "o que aconteceu"),
        resultado: opcaoObrigatoria(opcoes, "resultado", "o que resultou"),
        conclusao: opcaoObrigatoria(opcoes, "conclusao", "o que você concluiu"),
        justificativa: opcaoObrigatoria(opcoes, "justificativa", "por que guardar"),
        substitui: idsDaOpcao(opcoes, "substitui"),
        distinto_de: idsDaOpcao(opcoes, "distinto-de"),
      };
      return api.post(caminhoDaApi("memoria", "refletir"), pedido);
    },
  },
  {
    nome: "memoria aprender",
    posicionais: [],
    opcoesDeUso:
      "--aprendizado <o que aprendeu> --justificativa <por que entra> --texto <caminho do memoria.md editado>",
    argumentos: {
      options: { aprendizado: { type: "string" }, justificativa: { type: "string" }, texto: { type: "string" } },
    },
    executar: ({ opcoes }, api) => {
      const pedido: PedidoMemoriaAprender = {
        aprendizado: opcaoObrigatoria(opcoes, "aprendizado", "o que você aprendeu"),
        justificativa: opcaoObrigatoria(opcoes, "justificativa", "por que entra"),
        texto: lerTextoDoArquivo(opcaoObrigatoria(opcoes, "texto", "caminho do memoria.md editado")),
      };
      return api.post(caminhoDaApi("memoria", "aprender"), pedido);
    },
  },
  {
    nome: "e2e rodar",
    posicionais: ["-- <comando>"],
    ultimoPosicionalEmVariasPalavras: true,
    argumentos: {},
    executar: ({ posicionais }, api, _, saida) => rodarComAVezDoE2E(String(posicionais[0]), api, saida),
  },
  {
    nome: "evidencia schema",
    posicionais: ["<tipo>"],
    argumentos: {},
    executar: ({ posicionais }, api) => api.get(caminhoDaApi("evidencias", String(posicionais[0]), "schema")),
  },
  {
    nome: "evidencia add",
    posicionais: ["I-<n>.T<m>", "<tipo>"],
    opcoesDeUso: "--dados <arquivo.json|-> [--arquivo <caminho>]...",
    argumentos: { options: { dados: { type: "string" }, arquivo: { type: "string", multiple: true } } },
    executar: async ({ posicionais, opcoes }, api, stdin) => {
      const arquivos = (opcoes.arquivo ?? []) as string[];
      const dados = opcoes.dados === undefined ? undefined : await lerJsonDoArquivo(String(opcoes.dados), stdin);
      const lidos: { arquivo: string; anexo: RespostaAnexoEnviado }[] = [];
      for (const arquivo of arquivos) lidos.push({ arquivo, anexo: await lerAnexo(arquivo) });
      for (const { arquivo, anexo } of lidos) {
        await api.postArquivo(`${caminhoDaApi("anexos")}?${new URLSearchParams(anexo).toString()}`, arquivo);
      }
      const pedido: PedidoEvidenciaAdd = {
        ticket: String(posicionais[0]),
        tipo: String(posicionais[1]),
        dados,
        anexos: lidos.map(({ anexo }) => anexo),
      };
      return api.post(caminhoDaApi("evidencias"), pedido);
    },
  },
];
