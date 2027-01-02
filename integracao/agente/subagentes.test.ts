import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { HarnessPi } from "../../apoio-testes/sessoes_de_teste.ts";
import { CATALOGO_DE_ETAPAS } from "../../src/modulos/ciclo_de_vida/etapas/publico.ts";
import { lerUsoDoPi } from "../../src/modulos/sessoes/harness/infra/pi/leitor_de_uso_pi.ts";

delete process.env.FABRIQUINHA_PI;

const PI_SUBAGENTS = join(userInfo().homedir, ".pi", "agent", "npm", "node_modules", "@tintinweb", "pi-subagents");
const SESSAO = "01a29423-d7fa-71c9-92e9-3b9a554db8fa";
const PEDIDO_AO_PAI = "PEDIDO-AO-PAI";
const PEDIDO_AO_FILHO = "PEDIDO-AO-FILHO";
const TOKENS_POR_CHAMADA = { pai: 100, filho: 1000 };
const RECUSA_DA_GUARDA =
  "Somente a Fabriquinha cria e altera PR. Termine o seu ticket; ela publica o PR no encerramento.";
const AVISO_DO_TEMPO_LIMITE = "o comando excedeu o limite de 30 min da Fabriquinha";

const EXTENSOES_POR_TIPO_DE_SUBAGENTE = {
  todas: "extensions: true",
  nenhuma: "extensions: false",
  "só-uma": "extensions: [context]",
};
type TipoDeSubagente = keyof typeof EXTENSOES_POR_TIPO_DE_SUBAGENTE;

interface Mensagem {
  role: string;
  content: unknown;
}

interface ChamadaDeFerramenta {
  name: string;
  arguments: object;
}

const dir = mkdtempSync(join(tmpdir(), "fabriquinha-subagentes-"));
after(() => {
  rmSync(dir, { recursive: true, force: true });
});

function responderComoModelo(
  resposta: ServerResponse,
  tokensDeEntrada: number,
  ferramenta: ChamadaDeFerramenta | undefined,
): void {
  const delta = ferramenta
    ? {
        role: "assistant",
        tool_calls: [
          {
            index: 0,
            id: "chamada",
            type: "function",
            function: { name: ferramenta.name, arguments: JSON.stringify(ferramenta.arguments) },
          },
        ],
      }
    : { role: "assistant", content: "terminei" };
  const partes = [
    { choices: [{ index: 0, delta }] },
    { choices: [{ index: 0, delta: {}, finish_reason: ferramenta ? "tool_calls" : "stop" }] },
    { choices: [], usage: { prompt_tokens: tokensDeEntrada, completion_tokens: 10 } },
  ];
  resposta.writeHead(200, { "content-type": "text/event-stream" });
  for (const parte of partes) resposta.write(`data: ${JSON.stringify({ id: "r", ...parte })}\n\n`);
  resposta.end("data: [DONE]\n\n");
}

/** Um modelo de mentira: o pai delega ao subagente, que roda o `comando`; guarda o que o subagente viu como resultado. */
async function subirModeloFalso(tipo: TipoDeSubagente, comando: object) {
  const resultadosDoFilho: string[] = [];
  const servidor = createServer((requisicao, resposta) => {
    let corpo = "";
    requisicao.on("data", (parte) => (corpo += String(parte)));
    requisicao.on("end", () => {
      const { messages } = JSON.parse(corpo) as { messages: Mensagem[] };
      const ehOFilho = !corpo.includes(PEDIDO_AO_PAI);
      const resultado = messages.findLast(({ role }) => role === "tool");
      if (ehOFilho && resultado) resultadosDoFilho.push(JSON.stringify(resultado.content));
      const chamada = ehOFilho
        ? { name: "bash", arguments: comando }
        : {
            name: "Agent",
            arguments: { subagent_type: tipo, description: "d", prompt: PEDIDO_AO_FILHO, run_in_background: false },
          };
      responderComoModelo(resposta, TOKENS_POR_CHAMADA[ehOFilho ? "filho" : "pai"], resultado ? undefined : chamada);
    });
  });
  await new Promise<void>((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  return { servidor, porta: (servidor.address() as AddressInfo).port, resultadosDoFilho };
}

function configurarOPi(raiz: string, porta: number): string {
  const dirDoPi = join(raiz, "agent");
  mkdirSync(join(dirDoPi, "agents"), { recursive: true });
  const modelos = ["pai", "filho"].map((id) => ({
    id,
    name: id,
    reasoning: false,
    input: ["text"],
    cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 4096,
  }));
  const falso = {
    baseUrl: `http://127.0.0.1:${String(porta)}/v1`,
    apiKey: "x",
    api: "openai-completions",
    models: modelos,
  };
  writeFileSync(join(dirDoPi, "models.json"), JSON.stringify({ providers: { falso } }));
  writeFileSync(join(dirDoPi, "auth.json"), "{}");
  writeFileSync(join(dirDoPi, "settings.json"), JSON.stringify({ packages: [PI_SUBAGENTS] }));
  for (const [tipo, extensoes] of Object.entries(EXTENSOES_POR_TIPO_DE_SUBAGENTE))
    writeFileSync(
      join(dirDoPi, "agents", `${tipo}.md`),
      `---\nname: ${tipo}\ndescription: ${tipo}\nmodel: falso/filho\ntools: bash\n${extensoes}\n---\nFaça o pedido.\n`,
    );
  return dirDoPi;
}

/** Lança o pi de verdade como a Fabriquinha o lança e o encerra quando ele assenta. */
async function delegarAoSubagente(tipo: TipoDeSubagente, comando: object) {
  const raiz = mkdtempSync(join(dir, "execucao-"));
  const { servidor, porta, resultadosDoFilho } = await subirModeloFalso(tipo, comando);
  const harness = new HarnessPi();
  const args = harness.argumentos({
    raiz,
    sessao: SESSAO,
    skills: [],
    ferramentas: CATALOGO_DE_ETAPAS.implementar.capacidades.ferramentas,
    extensoes: CATALOGO_DE_ETAPAS.implementar.capacidades.extensoes,
    modelo: { provedor: "falso", nome: "pai" },
    confianca: undefined,
    modo: "autonomo",
  });
  const pi = spawn(harness.binarioPi(), args, {
    cwd: raiz,
    env: {
      ...harness.variaveisDeAmbiente(raiz),
      PI_CODING_AGENT_DIR: configurarOPi(raiz, porta),
      PI_OFFLINE: "1",
    },
    timeout: 60_000,
  });
  let saida = "";
  pi.stdout.on("data", (parte) => {
    saida += String(parte);
    if (saida.includes('"type":"agent_settled"')) pi.stdin.end();
  });
  const saiu = new Promise((resolver) => pi.on("exit", resolver));
  pi.stdin.write(`${JSON.stringify({ type: "prompt", message: PEDIDO_AO_PAI })}\n`);
  await saiu;
  servidor.closeAllConnections();
  servidor.close();
  const pastaDaSessao = harness.pastaDaSessao(raiz, SESSAO);
  const [arquivo = ""] = readdirSync(pastaDaSessao).filter((nome) => nome.endsWith(".jsonl"));
  const uso = lerUsoDoPi(readFileSync(join(pastaDaSessao, arquivo), "utf8"), 0, Infinity);
  return { resultadosDoFilho, uso, saida };
}

for (const tipo of Object.keys(EXTENSOES_POR_TIPO_DE_SUBAGENTE) as TipoDeSubagente[])
  test(`o subagente com "${EXTENSOES_POR_TIPO_DE_SUBAGENTE[tipo]}" não mexe em PR, e o gasto dele entra no Uso com o modelo dele`, async () => {
    const { resultadosDoFilho, uso, saida } = await delegarAoSubagente(tipo, { command: "gh pr create --title x" });
    assert.equal(resultadosDoFilho.length, 1, saida);
    assert.ok(resultadosDoFilho[0]?.includes(RECUSA_DA_GUARDA), resultadosDoFilho[0]);
    assert.deepEqual(
      uso.map(({ modelo, chamadas, tokens_entrada, tokens_saida }) => ({
        modelo,
        chamadas,
        tokens_entrada,
        tokens_saida,
      })),
      [
        { modelo: "falso/pai", chamadas: 2, tokens_entrada: 200, tokens_saida: 20 },
        { modelo: "falso/filho", chamadas: 2, tokens_entrada: 2000, tokens_saida: 20 },
      ],
    );
    assert.ok(Math.abs(Number(uso[1]?.custo) - 0.00202) < 1e-9, String(uso[1]?.custo));
  });

test("o comando do subagente que estoura o tempo recebe o aviso da Fabriquinha", async () => {
  const { resultadosDoFilho, saida } = await delegarAoSubagente("todas", { command: "sleep 20", timeout: 1 });
  assert.ok(resultadosDoFilho[0]?.includes(AVISO_DO_TEMPO_LIMITE), resultadosDoFilho[0] ?? saida);
});
