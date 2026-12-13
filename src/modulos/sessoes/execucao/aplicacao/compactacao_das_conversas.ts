import type { DatabaseSync } from "node:sqlite";
import { guardarBytes } from "../../../../shared/armazenamento/arquivos.ts";
import { raizDo } from "../../../../shared/armazenamento/banco.ts";
import { registrarImagemDaConversa } from "../armazenamento/sessoes_e_execucoes.ts";
import { motorDoBanco } from "./montagem_das_sessoes.ts";

/**
 * Compacta a conversa de cada sessão em `sessoes`: o harness troca cada imagem base64 pela referência ao SHA-256 do
 * binário, que vai para `arquivos/` (o mesmo SHA-256 de uma evidência não duplica o arquivo), e comprime o JSONL. A
 * referência é registrada em `imagem_da_conversa` antes de o JSONL ser reescrito, para que uma interrupção nunca deixe
 * uma imagem tirada da conversa sem registro. Sessão sem conversa, ou já compactada, não conta. Devolve os bytes
 * liberados; a falha propaga.
 */
export function compactarConversasDasSessoes(banco: DatabaseSync, sessoes: readonly string[]): number {
  const raiz = raizDo(banco);
  const { harness } = motorDoBanco(banco);
  let bytesLiberados = 0;
  for (const sessao of sessoes) {
    const conversa = harness.compactarConversa(raiz, sessao, (bytes) => {
      const { sha256 } = guardarBytes(banco, bytes);
      registrarImagemDaConversa(banco, sessao, sha256);
      return sha256;
    });
    bytesLiberados += conversa.bytesLiberados;
  }
  return bytesLiberados;
}
