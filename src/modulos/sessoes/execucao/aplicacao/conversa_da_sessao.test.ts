/**
 * A conversa da sessão marca o prompt do pedido e a resposta do Auditor automático da mesma forma com `prompt.md` e `log`
 * soltos ou comprimidos (CA-2), cada marca uma vez quando sobram os dois (CA-7), e acusa o arquivo `.zst` corrompido
 * (CA-6).
 */
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { comprimirArquivo } from "../../../../shared/armazenamento/texto_comprimido.ts";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { PREFIXO_DA_RESPOSTA_AUTOMATICA } from "../../chat/publico.ts";
import { conversaDaSessao } from "./conversa_da_sessao.ts";

const raiz = mkdtempSync(join(tmpdir(), "fabriquinha-conversa-"));
after(() => {
  rmSync(raiz, { recursive: true, force: true });
});

const ATOR = { tipo: "agente", trabalho_id: "E-1" } as const;
const REGISTRO = JSON.stringify({ chamada: "c1", ator: ATOR, pergunta: "p", resposta: "r" });
const PROMPT = "faça a tarefa";
const resposta = { role: "toolResult", toolName: "perguntar", toolCallId: "c1" };
const pedido = { role: "user", content: PROMPT };

function execucao(nome: string): { dir: string; log: string } {
  const dir = join(raiz, nome);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "prompt.md"), PROMPT);
  writeFileSync(
    join(dir, "log"),
    `2026-01-01T00:00:00Z texto livre\n2026-01-01T00:00:01Z ${PREFIXO_DA_RESPOSTA_AUTOMATICA}${REGISTRO}\n`,
  );
  return { dir, log: join(dir, "log") };
}

function marcas(pasta: { dir: string; log: string }) {
  const conversa = conversaDaSessao({ modo: "autonomo", arquivo: undefined, pastas: [pasta] });
  return {
    pedido: conversa.marcaDa(pedido),
    resposta: conversa.marcaDa(resposta),
    prompts: [...conversa.promptsDoPedido],
  };
}

test("prompt.md e log comprimidos dão as mesmas marcas de antes da compressão", () => {
  const pasta = execucao("comprimida");
  const antes = marcas(pasta);
  assert.deepEqual(antes.pedido, { promptDoPedido: true });
  assert.deepEqual(antes.resposta, { respostaDaPergunta: { respondidaPor: ATOR } });
  comprimirArquivo(pasta.log);
  comprimirArquivo(join(pasta.dir, "prompt.md"));
  assert.equal(existsSync(pasta.log), false);
  assert.deepEqual(marcas(pasta), antes);
});

test("compressão interrompida, com o original e o .zst, lê uma vez só", () => {
  const pasta = execucao("interrompida");
  const antes = marcas(pasta);
  const gravado = execucao("gravado");
  comprimirArquivo(gravado.log);
  copyFileSync(`${gravado.log}.zst`, `${pasta.log}.zst`);
  assert.deepEqual(marcas(pasta), antes);
  assert.deepEqual(antes.prompts, [PROMPT]);
});

test("a execução sem prompt.md nem log não marca nada", () => {
  const dir = join(raiz, "vazia");
  mkdirSync(dir);
  const conversa = conversaDaSessao({ modo: "autonomo", arquivo: undefined, pastas: [{ dir, log: join(dir, "log") }] });
  assert.equal(conversa.marcaDa(pedido), undefined);
  assert.deepEqual(conversa.marcaDa(resposta), { respostaDaPergunta: {} });
});

test("log.zst corrompido vira erro com o caminho do arquivo", () => {
  const pasta = execucao("corrompida");
  rmSync(pasta.log);
  writeFileSync(`${pasta.log}.zst`, "isto não é zstd");
  const conversa = conversaDaSessao({ modo: "autonomo", arquivo: undefined, pastas: [pasta] });
  assert.throws(
    () => conversa.marcaDa(resposta),
    (erro: unknown) => erro instanceof ErroDeRegra && erro.message.includes(`${pasta.log}.zst`),
  );
});
