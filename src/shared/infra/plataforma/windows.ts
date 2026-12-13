import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from "node:child_process";
import {
  type BigIntStats,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { userInfo } from "node:os";
import { win32 } from "node:path";
import { ErroDeRegra } from "../../nucleo/erros.ts";
import type { ComandoDoSistema, Plataforma } from "./plataforma.ts";

const EXTENSOES_PADRAO_DO_PATHEXT = ".COM;.EXE;.BAT;.CMD";
const METACARACTERES_DO_CMD = /([()\][!^"`<>&|;, *?])/g;
const QUEBRA_DE_LINHA = /[\r\n]/;
const ARQUIVO_DE_LOTE = /\.(cmd|bat)$/i;
const LIMITE_DO_TASKKILL_MS = 10_000;
const LIMITE_DO_ICACLS_MS = 30_000;

/**
 * O comando segue em Base64 e vira bloco em tempo de execução: o erro de sintaxe lança uma exceção que o roteiro manda
 * para a saída. Se o comando fosse parte do roteiro, o PowerShell recusaria o roteiro inteiro e não escreveria nada.
 */
const roteiroDoPowershell = (comando: string): string =>
  [
    "[Console]::OutputEncoding = $OutputEncoding = [Text.UTF8Encoding]::new($false)",
    `try { $bloco = [scriptblock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(comando).toString("base64")}'))) } catch { $_.Exception.GetBaseException().Message; exit 1 }`,
    "$teveErroNoBloco = $false",
    "& $bloco 2>&1 | ForEach-Object { if ($_ -is [Management.Automation.ErrorRecord]) { if ($_.FullyQualifiedErrorId -notlike 'NativeCommandError*') { $teveErroNoBloco = $true }; $_.ToString() } else { $_ } } | Out-String -Stream",
    "if ($LASTEXITCODE) { exit $LASTEXITCODE }",
    "if ($teveErroNoBloco) { exit 1 }",
  ].join("\n");

/** `-EncodedCommand` (UTF-16LE em Base64) não deixa a linha de comando do Windows cortar o roteiro nas quebras de linha nem nas aspas. */
const roteiroEmBase64 = (comando: string): string =>
  Buffer.from(roteiroDoPowershell(comando), "utf16le").toString("base64");

const CONTEUDO_DO_LANCADOR_DO_CLI_DO_AGENTE = '@node "%~dp0fabriquinha" %*\r\n';

type ExecutorSincrono = (programa: string, argumentos: string[], opcoes: SpawnSyncOptions) => unknown;

interface AcessosAoSistemaDoWindows {
  existeNoDisco?: (caminho: string) => boolean;
  executarSincrono?: ExecutorSincrono;
}

function valorDaVariavel(env: NodeJS.ProcessEnv, nome: string): string | undefined {
  return Object.entries(env).find(([chave]) => chave.toUpperCase() === nome)?.[1];
}

const escaparCaracteresDoCmd = (texto: string): string => texto.replace(METACARACTERES_DO_CMD, "^$1");

/**
 * O cmd expande `%VAR%` antes de tratar o `^`, então o acento circunflexo não segura o `%`. `%cd:~,%` expande para vazio,
 * e `%%cd:~,%` entrega um `%` literal (técnica do BatBadBut). Vem depois do escape, que não pode tocar nesses caracteres.
 */
const neutralizarPercentDoCmd = (texto: string): string => texto.replaceAll("%", "%%cd:~,%");

const escaparParaCmd = (texto: string): string => neutralizarPercentDoCmd(escaparCaracteresDoCmd(texto));

function entreAspasParaCreateProcess(argumento: string): string {
  let escapado = "";
  let barrasPendentes = 0;
  for (const caractere of argumento) {
    if (caractere === "\\") {
      barrasPendentes++;
    } else {
      const barrasDeEscape = caractere === '"' ? barrasPendentes * 2 + 1 : barrasPendentes;
      escapado += "\\".repeat(barrasDeEscape) + caractere;
      barrasPendentes = 0;
    }
  }
  return `"${escapado}${"\\".repeat(barrasPendentes * 2)}"`;
}

function comandoNoCmd(linha: string): ComandoDoSistema {
  return {
    programa: "cmd.exe",
    argumentos: ["/d", "/v:off", "/s", "/c", `"${linha}"`],
    windowsVerbatimArguments: true,
  };
}

function acharExecutavelNoPath(
  nome: string,
  env: NodeJS.ProcessEnv,
  existeNoDisco: (caminho: string) => boolean,
): string | undefined {
  const extensoes = (valorDaVariavel(env, "PATHEXT") ?? EXTENSOES_PADRAO_DO_PATHEXT).split(";").filter(Boolean);
  const jaTemExtensao = extensoes.some((extensao) => nome.toUpperCase().endsWith(extensao.toUpperCase()));
  const nomesPossiveis = jaTemExtensao ? [nome] : extensoes.map((extensao) => nome + extensao);
  const temDiretorio = /[\\/]/.test(nome);
  const diretoriosDeBusca = temDiretorio
    ? [""]
    : (valorDaVariavel(env, "PATH") ?? "")
        .split(win32.delimiter)
        .map((diretorio) => diretorio.replaceAll('"', ""))
        .filter(Boolean);
  return diretoriosDeBusca
    .flatMap((diretorio) => nomesPossiveis.map((possivel) => win32.join(diretorio, possivel)))
    .find(existeNoDisco);
}

/** @testes os testes injetam o disco e o taskkill; a produção usa só o `windows` pronto */
export function criarWindows({
  existeNoDisco = existsSync,
  executarSincrono = spawnSync,
}: AcessosAoSistemaDoWindows = {}): Plataforma {
  return {
    processoLideraGrupoProprio: false,
    identificadorSinalizavelDepoisDeSair: false,
    comandoDoShell(comando, env = process.env) {
      const shell = acharExecutavelNoPath("pwsh", env, existeNoDisco) ?? "powershell.exe";
      return {
        programa: shell,
        argumentos: ["-NoProfile", "-NonInteractive", "-EncodedCommand", roteiroEmBase64(comando)],
      };
    },
    encerrarArvoreDeProcessos(pid) {
      executarSincrono("taskkill", ["/T", "/F", "/PID", String(pid)], {
        stdio: "ignore",
        windowsHide: true,
        timeout: LIMITE_DO_TASKKILL_MS,
      });
    },
    resolverExecutavel(nome, argumentos, env) {
      const caminho = acharExecutavelNoPath(nome, env, existeNoDisco);
      if (caminho === undefined) return { programa: nome, argumentos };
      if (!ARQUIVO_DE_LOTE.test(caminho)) return { programa: caminho, argumentos };
      if (argumentos.some((argumento) => QUEBRA_DE_LINHA.test(argumento))) {
        throw new ErroDeRegra(
          `o argumento de ${caminho} tem quebra de linha, que o cmd.exe não aceita`,
          "passe o texto por arquivo",
        );
      }
      const argumentosEscapados = argumentos.map((argumento) =>
        neutralizarPercentDoCmd(escaparCaracteresDoCmd(escaparCaracteresDoCmd(entreAspasParaCreateProcess(argumento)))),
      );
      return comandoNoCmd([escaparParaCmd(caminho), ...argumentosEscapados].join(" "));
    },
    comandoQueAbreUrl: (url) => comandoNoCmd(`start "" ${escaparParaCmd(url)}`),
    gravarLancadoresDoCliDoAgente: (destino) => {
      writeFileSync(`${destino}.cmd`, CONTEUDO_DO_LANCADOR_DO_CLI_DO_AGENTE);
    },
    restringirAoUsuario(caminho) {
      const heranca = statSync(caminho).isDirectory() ? "(OI)(CI)F" : "F";
      const resultado = executarSincrono(
        "icacls",
        [caminho, "/inheritance:r", "/grant:r", `${userInfo().username}:${heranca}`],
        { stdio: "ignore", windowsHide: true, timeout: LIMITE_DO_ICACLS_MS },
      ) as Pick<SpawnSyncReturns<string>, "status">;
      if (resultado.status !== 0) {
        throw new ErroDeRegra(
          `não foi possível restringir as permissões de ${caminho}`,
          "confira se o usuário do serviço pode alterar as permissões da pasta (icacls) e tente de novo",
        );
      }
    },
    sincronizarDiretorio: () => undefined,
    abrirArquivoSemSeguirLink(caminho) {
      if (lstatSync(caminho).isSymbolicLink()) {
        throw Object.assign(new Error(`ELOOP: link simbólico, open '${caminho}'`), { code: "ELOOP" });
      }
      return openSync(caminho, "r");
    },
    caminhoDoArquivoAberto(descritor, caminho) {
      const aberto = fstatSync(descritor, { bigint: true });
      const caminhoReal = caminhoRealDoMesmoArquivo(caminho, aberto);
      if (caminhoReal === undefined) throw arquivoTrocadoDuranteAAbertura(caminho);
      return caminhoReal;
    },
    criarArquivoEspecialSemEscritor: (caminho) => win32.join(win32.dirname(caminho), "NUL"),
  };
}

/** O Node não dá o caminho de um descritor no Windows: o nome só vale se ainda apontar para o mesmo arquivo (volume e índice) que o descritor abriu. */
function caminhoRealDoMesmoArquivo(caminho: string, aberto: BigIntStats): string | undefined {
  try {
    const caminhoReal = realpathSync.native(caminho);
    const nomeAgora = statSync(caminhoReal, { bigint: true });
    return nomeAgora.dev === aberto.dev && nomeAgora.ino === aberto.ino ? caminhoReal : undefined;
  } catch {
    return undefined;
  }
}

const arquivoTrocadoDuranteAAbertura = (caminho: string): ErroDeRegra =>
  new ErroDeRegra(`${caminho} mudou durante a abertura`, "não troque o arquivo enquanto ele é anexado e tente de novo");

export const windows = criarWindows();
