/**
 * Os Kits locais da vaga. O da imagem base é o `workload` com a shell do `sbx` fixada por digest, no lugar do agente
 * `shell`, que consulta o registro de imagens a cada `create`. O da vaga é o mixin que a mantém viva sem sessão
 * (`long-running@1`) e com a saída de rede bloqueada, menos a API do agente e os destinos da Configuração do Ambiente
 * (`network-policy@1`), com o Docker interno num volume (`volume@1`) que sobrevive ao `sbx rm` da vaga de mesmo nome.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gravarKitNaPastaDoHash } from "./kit_de_dependencias.ts";

const RECEITA_DA_IMAGEM_BASE = "imagem.dockerfile";

const DESCRITOR_DO_KIT_DA_IMAGEM_BASE = [
  "# syntax=docker/sandbox-kit:3",
  'schemaVersion: "3"',
  "kind: workload",
  'version: "0.0.1"',
  "displayName: Imagem da vaga",
  "description: A imagem shell do sbx fixada por digest.",
  `dockerfile: ${RECEITA_DA_IMAGEM_BASE}`,
  "",
].join("\n");

/**
 * O aviso de versão nova do npm consulta o registro de pacotes, que a vaga não acessa. O armazenamento de imagens do
 * containerd consulta o registro a cada build, pelo `FROM` e pelo `cache_from`, mesmo com as imagens no volume da vaga;
 * o clássico usa as que já estão lá.
 */
const RECEITA_DO_KIT_DA_IMAGEM_BASE = [
  "FROM docker.io/sbx/shell@sha256:8c717c549fb6290283d8544d972d7ebe0b846293a44a9beb33028703a9bc8f0e",
  "ENV NPM_CONFIG_UPDATE_NOTIFIER=false",
  "USER root",
  `RUN mkdir -p /etc/docker && echo '{"features":{"containerd-snapshotter":false}}' > /etc/docker/daemon.json`,
  "USER agent",
  "",
].join("\n");

/** O `sbx` toma o nome da pasta do `workload` como o do agente e recusa o que começa com dígito. */
export function garantirKitDaImagemBase(pastaDosKits: string): Promise<string> {
  return gravarKitNaPastaDoHash(
    pastaDosKits,
    (pasta) => {
      writeFileSync(join(pasta, "kit.yaml"), DESCRITOR_DO_KIT_DA_IMAGEM_BASE);
      writeFileSync(join(pasta, RECEITA_DA_IMAGEM_BASE), RECEITA_DO_KIT_DA_IMAGEM_BASE);
    },
    "imagem-da-vaga-",
  );
}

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
    "  - type: com.docker.sandbox/volume@1",
    "    config:",
    "      path: /var/lib/docker",
    "      size: 40g",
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
