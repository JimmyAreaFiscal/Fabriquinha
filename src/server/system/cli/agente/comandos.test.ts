import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { setImmediate as proximaVolta } from "node:timers/promises";
import { esperarCondicaoOuFalhar } from "../../../../../apoio-testes/espera_de_condicao.ts";
import { after, test } from "node:test";
import { principal } from "./principal.ts";

const pasta = mkdtempSync(join(tmpdir(), "fabriquinha-e2e-rodar-"));
after(() => {
  rmSync(pasta, { recursive: true, force: true });
});

const aspas = (texto: string): string => JSON.stringify(texto);

function comandoDoNode(nome: string, codigo: string): string {
  const arquivo = join(pasta, `${nome}.cjs`);
  writeFileSync(arquivo, codigo);
  return `${aspas(process.execPath)} ${aspas(arquivo)}`;
}

const LIVRE = { tem_a_vez: true, ocupante: "I-5.T2" };
const OCUPADA_POR_OUTRA_DEMANDA = { tem_a_vez: false, ocupante: "I-9.T1" };
const OCUPADA_POR_OUTRO_TICKET = { tem_a_vez: false, ocupante: "I-9.T2" };

interface Opcoes {
  respostasDaVez: object[];
  chamadasQueFalham?: number;
}

function rodarE2e(comando: string | string[], { respostasDaVez, chamadasQueFalham = Infinity }: Opcoes) {
  const eventos: string[] = [];
  const respostas = [...respostasDaVez];
  let chamadas = 0;
  const execucao = principal(["e2e", "rodar", "--", ...[comando].flat()], {
    env: { FABRIQUINHA_API: "127.0.0.1:1", FABRIQUINHA_TOKEN: "t" },
    stdin: Readable.from([""]),
    stdout: { write: (texto: string) => eventos.push(`saida:${texto}`) },
    stderr: { write: (texto: string) => eventos.push(`erro:${texto}`) },
    fetch: ((url: string) => {
      const caminho = new URL(url).pathname.replace("/api/agente/e2e/", "");
      eventos.push(caminho);
      chamadas += 1;
      if (chamadas > chamadasQueFalham) return Promise.reject(new Error("fora"));
      if (caminho === "vez/liberar") return Promise.resolve(Response.json({ liberada: true }));
      return Promise.resolve(Response.json(respostas.length > 1 ? respostas.shift() : respostas[0]));
    }) as unknown as typeof fetch,
  });
  return { eventos, execucao };
}

async function ate(condicao: () => boolean, oQueSeEspera: string): Promise<void> {
  await esperarCondicaoOuFalhar(condicao, oQueSeEspera).catch((falha: unknown) => {
    process.emit("SIGINT");
    throw falha;
  });
  await proximaVolta();
}

const quantas = (eventos: string[], evento: string): number => eventos.filter((e) => e === evento).length;

test("e2e rodar espera a vez dizendo quem a ocupa, roda o comando e libera a vez ao sair", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { eventos, execucao } = rodarE2e(comandoDoNode("rodou", "console.log('rodou'); console.error('avisou');"), {
    respostasDaVez: [OCUPADA_POR_OUTRA_DEMANDA, OCUPADA_POR_OUTRA_DEMANDA, OCUPADA_POR_OUTRO_TICKET, LIVRE],
  });
  for (const pedidos of [1, 2, 3]) {
    await ate(() => quantas(eventos, "vez") === pedidos, `o pedido ${String(pedidos)} da vez`);
    t.mock.timers.tick(2000);
  }
  assert.equal(await execucao, 0);
  assert.deepEqual(eventos.slice(0, 6), [
    "vez",
    "saida:aguardando e2e de I-9.T1\n",
    "vez",
    "vez",
    "saida:aguardando e2e de I-9.T2\n",
    "vez",
  ]);
  assert.deepEqual(eventos.slice(6, 8).sort(), ["erro:avisou\n", "saida:rodou\n"]);
  assert.deepEqual(eventos.slice(-2), ["vez/liberar", 'saida:{"codigo_de_saida":0}\n']);
});

test("e2e rodar renova a vez enquanto o comando roda, e a falha da Fabriquinha não derruba o comando", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { eventos, execucao } = rodarE2e(comandoDoNode("curto", "setTimeout(() => console.log('fim'), 300);"), {
    respostasDaVez: [LIVRE],
    chamadasQueFalham: 1,
  });
  await ate(() => quantas(eventos, "vez") === 1, "o pedido 1 da vez");
  t.mock.timers.tick(30_000);
  assert.equal(await execucao, 0);
  assert.deepEqual(
    eventos.filter((e) => e.startsWith("vez")),
    ["vez", "vez", "vez/liberar"],
  );
  assert.ok(eventos.includes("saida:fim\n"));
});

test("e2e rodar libera a vez e falha com o código do comando quando ele falha", async () => {
  const { eventos, execucao } = rodarE2e(comandoDoNode("falha", "process.exit(3);"), { respostasDaVez: [LIVRE] });
  assert.equal(await execucao, 1);
  assert.deepEqual(eventos, ["vez", "vez/liberar", "erro:o comando terminou com código 3 (veja a saída acima)\n"]);
});

test("e2e rodar encerra o comando e libera a vez quando um sinal chega", async () => {
  const ouvintesAntes = process.listenerCount("SIGTERM") + process.listenerCount("SIGINT");
  const { eventos, execucao } = rodarE2e(
    comandoDoNode("longo", "console.log('iniciou'); setTimeout(() => {}, 3000);"),
    { respostasDaVez: [LIVRE] },
  );
  await ate(() => eventos.includes("saida:iniciou\n"), 'a saída "iniciou" do comando');
  process.emit("SIGTERM");
  assert.equal(await execucao, 1);
  assert.deepEqual(eventos.slice(-2), [
    "vez/liberar",
    "erro:e2e rodar foi interrompido por sinal (rode de novo para pedir a vez)\n",
  ]);
  assert.equal(process.listenerCount("SIGTERM") + process.listenerCount("SIGINT"), ouvintesAntes);
});

test("e2e rodar sai da fila quando um sinal chega enquanto espera a vez", async () => {
  const { eventos, execucao } = rodarE2e("nao deve rodar", { respostasDaVez: [OCUPADA_POR_OUTRA_DEMANDA] });
  await ate(() => eventos.includes("saida:aguardando e2e de I-9.T1\n"), "o aviso de espera pela vez de I-9.T1");
  process.emit("SIGINT");
  assert.equal(await execucao, 1);
  assert.deepEqual(eventos, [
    "vez",
    "saida:aguardando e2e de I-9.T1\n",
    "vez/liberar",
    "erro:e2e rodar foi interrompido por sinal (rode de novo para pedir a vez)\n",
  ]);
});

test("e2e rodar não aceita rodar sem o comando", async () => {
  const saida: string[] = [];
  const codigo = await principal(["e2e", "rodar"], {
    env: {},
    stdin: Readable.from([""]),
    stdout: { write: (texto: string) => saida.push(texto) },
    stderr: { write: (texto: string) => saida.push(texto) },
    fetch,
  });
  assert.equal(codigo, 2);
  assert.match(saida.join(""), /falta -- <comando>/);
});

test("e2e rodar junta com espaço o comando em várias palavras depois do --", async () => {
  const arquivo = join(pasta, "palavras.cjs");
  writeFileSync(arquivo, "console.log(process.argv.length);");
  const { eventos, execucao } = rodarE2e([process.execPath, arquivo], { respostasDaVez: [LIVRE] });
  assert.equal(await execucao, 0);
  assert.ok(eventos.includes("saida:2\n"));
  assert.equal(quantas(eventos, "vez/liberar"), 1);
});
