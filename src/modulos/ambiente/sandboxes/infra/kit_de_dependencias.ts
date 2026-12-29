/**
 * O Kit de dependências do `sbx`: um mixin cuja receita em Dockerfile leva à microVM o Node, o `uv` e as dependências do
 * projeto já instaladas em `/dependencias`. O Kit mora numa pasta nomeada pelo hash do que há nela, então o mesmo
 * conteúdo reaproveita a pasta e o cache do `sbx`.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, posix } from "node:path";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { git } from "../../../../shared/infra/processo.ts";

/**
 * O projeto que tem Ambiente isolado: `arquivos_de_dependencias` são caminhos relativos à `raiz_git`, lidos da
 * `origin/<branch_base>` do clone, a mesma ref de onde nascem as worktrees, nunca da branch local nem da cópia de trabalho.
 */
export interface ProjetoComDependencias {
  nome: string;
  raiz_git: string;
  branch_base: string;
  arquivos_de_dependencias: readonly string[];
}

const REQUIREMENTS = "requirements.txt";
const PACKAGE_JSON = "package.json";
const PACKAGE_LOCK = "package-lock.json";
const RECEITA = "dependencias.dockerfile";
const IMAGEM_DO_UV = "ghcr.io/astral-sh/uv:0.13.15";

/**
 * O `PATH` da imagem base `shell` do `sbx`. O `ENV PATH` de um mixin entra no fim do `PATH` da base, e o Python dela
 * venceria o do venv; por isso o `PATH` inteiro vai por `args`, que substitui o da base.
 */
const PATH_DA_BASE_DO_SBX =
  "/home/agent/.local/bin:/opt/python/bin:/go/bin:/usr/local/go/bin:/usr/local/share/npm-global/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

const DESCRITOR_DO_KIT = [
  "# syntax=docker/sandbox-kit:3",
  'schemaVersion: "3"',
  "kind: mixin",
  'version: "0.0.1"',
  "displayName: Dependências do projeto",
  "description: Node, Python e as dependências do projeto instaladas em /dependencias.",
  "args:",
  "  caminhoDosExecutaveis:",
  `    default: "/dependencias/.venv/bin:/dependencias/node_modules/.bin:${PATH_DA_BASE_DO_SBX}"`,
  "    env: PATH",
  `dockerfile: ${RECEITA}`,
  "",
].join("\n");

/**
 * O `--with-deps` do Playwright instala bibliotecas do sistema no estágio `build`, e só o que vai para `/out` chega à
 * microVM: copia os arquivos dos pacotes que ele acrescentou. Em `/bin`, `/sbin` e `/lib*`, que na base são links para
 * `/usr`, o arquivo vai pelo caminho em `/usr`, ou a camada trocaria o link por uma pasta.
 */
const INSTALACAO_DO_CHROMIUM = [
  "RUN if [ -x node_modules/.bin/playwright ]; then \\",
  "      dpkg-query -W -f '${Package}\\n' | sort > /tmp/pacotes-antes \\",
  "      && node_modules/.bin/playwright install --with-deps chromium \\",
  "      && dpkg-query -W -f '${Package}\\n' | sort | comm -13 /tmp/pacotes-antes - | xargs -r dpkg -L \\",
  "         | sed -E 's#^/(bin|sbin|lib|lib64)/#/usr/\\1/#' \\",
  '         | while read -r arquivo; do if [ -L "$arquivo" ] || [ -f "$arquivo" ]; then echo "$arquivo"; fi; done \\',
  "         | xargs -r cp -a --parents -t /out \\",
  "      && cp -a --parents /etc/fonts /out; \\",
  "    fi",
];

/**
 * A receita do mixin: o que o projeto precisa é instalado no estágio `build` e só ele vai para a microVM. O `ENV` fica
 * no estágio final porque só o que o último estágio declara entra na imagem. O Python é o do `uv`, dentro de
 * `/dependencias`, porque o da base `shell` é mais novo que o dos projetos.
 */
function receitaDasDependencias(nomesDosArquivosDeDependencias: readonly string[]): string {
  const comRequirements = nomesDosArquivosDeDependencias.includes(REQUIREMENTS);
  const comPackageJson = nomesDosArquivosDeDependencias.includes(PACKAGE_JSON);
  return [
    "FROM node:22-trixie-slim AS build",
    `COPY --from=${IMAGEM_DO_UV} /uv /uvx /usr/local/bin/`,
    "ENV UV_PYTHON_INSTALL_DIR=/dependencias/python UV_PYTHON_PREFERENCE=only-managed UV_LINK_MODE=copy",
    "RUN mkdir -p /out",
    "WORKDIR /dependencias",

    "RUN uv venv --seed --python 3.11 .venv",
    ...(comRequirements
      ? [`COPY ${REQUIREMENTS} ./`, `RUN uv pip install --python .venv/bin/python -r ${REQUIREMENTS}`]
      : []),
    ...(comPackageJson
      ? [
          `COPY ${PACKAGE_JSON} ${PACKAGE_LOCK} ./`,
          "RUN npm ci",
          "ENV PLAYWRIGHT_BROWSERS_PATH=/dependencias/ms-playwright",
          ...INSTALACAO_DO_CHROMIUM,
        ]
      : []),
    "RUN mkdir -p /out/usr/local/bin /out/usr/local/lib /out/etc /out/fabriquinha/pids \\",
    "    && cp -a /usr/local/bin/node /usr/local/bin/uv /usr/local/bin/uvx /out/usr/local/bin/ \\",
    "    && cp -a /usr/local/lib/node_modules /out/usr/local/lib/ \\",
    "    && ln -s ../lib/node_modules/npm/bin/npm-cli.js /out/usr/local/bin/npm \\",
    "    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /out/usr/local/bin/npx \\",
    "    && cp -a /dependencias /out/dependencias \\",
    "    && printf '[safe]\\n\\tdirectory = *\\n[user]\\n\\tname = Fabriquinha\\n\\temail = fabriquinha@exemplo.com\\n' > /out/etc/gitconfig \\",
    "    && chown 1000:1000 /out/usr/local \\",
    "    && chown -R 1000:1000 /out/dependencias /out/fabriquinha",
    "FROM scratch",
    "COPY --from=build /out /",
    "ENV UV_PYTHON_INSTALL_DIR=/dependencias/python UV_PYTHON_PREFERENCE=only-managed",
    "ENV NODE_PATH=/dependencias/node_modules PLAYWRIGHT_BROWSERS_PATH=/dependencias/ms-playwright",
    "ENV TZ=America/Sao_Paulo",
    "",
  ].join("\n");
}

/**
 * Grava em `destino` o `caminho` como ele está em `refs/remotes/origin/<branch_base>`, a ref de onde as worktrees nascem:
 * o Kit nunca diverge da worktree, com a branch local atrás ou à frente. Ausente lá, explica.
 */
async function copiarDaBranchBase(projeto: ProjetoComDependencias, caminho: string, destino: string): Promise<void> {
  const refDaBranchBase = `refs/remotes/origin/${projeto.branch_base}`;
  const { codigo, saida, erro } = await git(projeto.raiz_git, "show", `${refDaBranchBase}:${caminho}`);
  if (codigo !== 0)
    throw new ErroDeRegra(
      `o arquivo de dependências ${caminho} não existe em origin/${projeto.branch_base} (${erro.trim()})`,
      `confira o caminho na Configuração do projeto e se ele está publicado na ${projeto.branch_base} do origin`,
    );
  writeFileSync(destino, saida);
}

/** Copia da `branch_base` para `pasta` os arquivos de dependências (e o `package-lock.json`, que o `npm ci` exige). */
async function copiarDependencias(projeto: ProjetoComDependencias, pasta: string): Promise<string[]> {
  const nomesDosArquivosDeDependencias = projeto.arquivos_de_dependencias.map((caminho) => posix.basename(caminho));
  const nomeNaoSuportado = nomesDosArquivosDeDependencias.find(
    (nome) => nome !== REQUIREMENTS && nome !== PACKAGE_JSON,
  );
  if (
    nomeNaoSuportado !== undefined ||
    new Set(nomesDosArquivosDeDependencias).size !== nomesDosArquivosDeDependencias.length
  )
    throw new ErroDeRegra(
      `arquivos de dependências não suportados: ${nomesDosArquivosDeDependencias.join(", ")}`,
      `aponte no máximo um ${REQUIREMENTS} e um ${PACKAGE_JSON}`,
    );
  for (const caminho of projeto.arquivos_de_dependencias) {
    const nomeDoArquivo = posix.basename(caminho);
    await copiarDaBranchBase(projeto, caminho, join(pasta, nomeDoArquivo));
    if (nomeDoArquivo !== PACKAGE_JSON) continue;
    const caminhoDoLockfile = posix.join(posix.dirname(caminho), PACKAGE_LOCK);
    await copiarDaBranchBase(projeto, caminhoDoLockfile, join(pasta, PACKAGE_LOCK)).catch(() => {
      throw new ErroDeRegra(
        `o ${PACKAGE_JSON} ${caminho} não tem ${PACKAGE_LOCK} ao lado em origin/${projeto.branch_base}, e o npm ci precisa dele`,
        `gere o ${PACKAGE_LOCK} com npm install e o versione`,
      );
    });
  }
  return nomesDosArquivosDeDependencias;
}

/**
 * Monta um Kit numa pasta temporária de `pastaDosKits` e a renomeia para o hash do conteúdo; o Kit igual a um já gravado
 * devolve o gravado. A conferência e o rename não têm `await` entre si, então dois pedidos simultâneos não se atropelam.
 */
export async function gravarKitNaPastaDoHash(
  pastaDosKits: string,
  montar: (pasta: string) => Promise<void> | void,
  prefixoDaPasta = "",
): Promise<string> {
  mkdirSync(pastaDosKits, { recursive: true });
  const rascunho = mkdtempSync(join(pastaDosKits, "rascunho-"));
  try {
    await montar(rascunho);
    const hash = createHash("sha256");
    for (const arquivo of readdirSync(rascunho).sort((a, b) => a.localeCompare(b)))
      hash.update(`${arquivo}\0`).update(readFileSync(join(rascunho, arquivo)));
    const pastaDoKit = join(pastaDosKits, `${prefixoDaPasta}${hash.digest("hex")}`);
    if (!existsSync(pastaDoKit)) renameSync(rascunho, pastaDoKit);
    return pastaDoKit;
  } finally {
    rmSync(rascunho, { recursive: true, force: true });
  }
}

/** O Kit com as dependências do projeto: outra pasta só quando a receita, um arquivo de dependências ou o lockfile muda. */
export function garantirKitDeDependencias(pastaDosKits: string, projeto: ProjetoComDependencias): Promise<string> {
  return gravarKitNaPastaDoHash(pastaDosKits, async (pasta) => {
    const nomesDosArquivosDeDependencias = await copiarDependencias(projeto, pasta);
    writeFileSync(join(pasta, "kit.yaml"), DESCRITOR_DO_KIT);
    writeFileSync(join(pasta, RECEITA), receitaDasDependencias(nomesDosArquivosDeDependencias));
  });
}
