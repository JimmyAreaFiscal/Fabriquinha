/**
 * O Kit da vaga: a microVM não para sozinha sem sessão (`long-running@1`) e nasce com a saída de rede bloqueada, menos a
 * API do agente e os destinos da Configuração do Ambiente (`network-policy@1`).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gravarKitNaPastaDoHash } from "./kit_de_dependencias.ts";

/** O `localhost:<porta>` liberado é o `host.docker.internal:<porta>` que a microVM usa para chegar à API do host. */
function descritorDoKitDaVaga(portaDaApi: number, destinosDeRede: readonly string[]): string {
  return [
    'schemaVersion: "3"',
    "kind: mixin",
    'version: "0.0.1"',
    "displayName: Vaga da Fabriquinha",
    "description: Sandbox vivo sem sessão e saída só para a API do agente e os destinos da Configuração.",
    "capabilities:",
    "  - type: com.docker.sandbox/long-running@1",
    "  - type: com.docker.sandbox/network-policy@1",
    "    config:",
    "      runtime:",
    "        allow:",
    ...[`localhost:${String(portaDaApi)}`, ...destinosDeRede].map(
      (destino) => `          - ${JSON.stringify(destino)}`,
    ),
    "",
  ].join("\n");
}

export function garantirKitDaVaga(
  pastaDosKits: string,
  portaDaApi: number,
  destinosDeRede: readonly string[],
): Promise<string> {
  return gravarKitNaPastaDoHash(pastaDosKits, (pasta) => {
    writeFileSync(join(pasta, "kit.yaml"), descritorDoKitDaVaga(portaDaApi, destinosDeRede));
  });
}
