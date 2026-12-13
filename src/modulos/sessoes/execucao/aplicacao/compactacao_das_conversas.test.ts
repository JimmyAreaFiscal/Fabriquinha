/**
 * A compactação das conversas das sessões: a imagem base64 vira referência ao SHA-256 do binário em `arquivos/`, que
 * deduplica com o que já está lá (CA-4, CA-5), a referência fica registrada em `imagem_da_conversa` e o transcript vira
 * `.jsonl.zst` (CA-1), e a sessão sem conversa ou já compactada não conta.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { guardarBytes } from "../../../../shared/armazenamento/arquivos.ts";
import { lerTextoTalvezComprimido } from "../../../../shared/infra/texto_comprimido.ts";
import { compactarConversasDasSessoes } from "./compactacao_das_conversas.ts";

const abrirBanco = fabricaDeBancosTemporarios();
const sha256DoBinario = (binario: Buffer) => createHash("sha256").update(binario).digest("hex");

function gravarTranscript(raiz: string, sessao: string, imagens: Buffer[]): string {
  const pasta = join(raiz, "sessoes", sessao);
  mkdirSync(pasta, { recursive: true });
  const arquivo = join(pasta, `2026-10-11T00-00-00-000Z_${sessao}.jsonl`);
  const resultado = {
    type: "message",
    message: {
      role: "toolResult",
      content: imagens.map((imagem) => ({ type: "image", data: imagem.toString("base64"), mimeType: "image/png" })),
    },
  };
  writeFileSync(arquivo, `${JSON.stringify(resultado)}\n{"type":"message","message":{"role":"assi`);
  return arquivo;
}

test("guarda cada imagem em arquivos/ sem duplicar a que já está lá, registra as referências e comprime o transcript", () => {
  const { banco, raiz } = abrirBanco();
  const screenshot = Buffer.from("screenshot-ja-anexado");
  const outra = Buffer.from("outra-imagem");
  const { sha256: shaDoScreenshot } = guardarBytes(banco, screenshot);
  const arquivo = gravarTranscript(raiz, "s-1", [screenshot, outra, screenshot]);
  const bytesAntes = readFileSync(arquivo).length;

  const bytesLiberados = compactarConversasDasSessoes(banco, ["s-1", "s-sem-conversa"]);

  assert.deepEqual(readdirSync(join(raiz, "sessoes", "s-1")), [`2026-10-11T00-00-00-000Z_s-1.jsonl.zst`]);
  assert.equal(bytesLiberados, bytesAntes - readFileSync(`${arquivo}.zst`).length);
  const texto = lerTextoTalvezComprimido(arquivo) ?? "";
  assert.doesNotMatch(texto, new RegExp(screenshot.toString("base64")));
  assert.match(texto, new RegExp(`"data":"fabriquinha-arquivo:${shaDoScreenshot}"`));
  assert.ok(texto.endsWith('{"type":"message","message":{"role":"assi'));
  for (const binario of [screenshot, outra]) {
    const sha256 = sha256DoBinario(binario);
    assert.deepEqual(readFileSync(join(raiz, "arquivos", sha256.slice(0, 2), sha256)), binario);
    assert.equal(existsSync(join(raiz, "arquivos", sha256.slice(0, 2), `${sha256}.zst`)), false);
  }
  assert.deepEqual(
    banco
      .prepare("SELECT sessao, sha256 FROM imagem_da_conversa ORDER BY sha256")
      .all()
      .map((linha) => ({ ...linha })),
    [screenshot, outra]
      .map((binario) => ({ sessao: "s-1", sha256: sha256DoBinario(binario) }))
      .sort((a, b) => a.sha256.localeCompare(b.sha256)),
  );
  assert.equal(compactarConversasDasSessoes(banco, ["s-1"]), 0);
});
