import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { criarWindows, windows } from "./windows.ts";

const raiz = mkdtempSync(join(tmpdir(), "fabriquinha-windows-"));
after(() => {
  rmSync(raiz, { recursive: true, force: true });
});

const plataformaComArquivos = (...arquivos: string[]) =>
  criarWindows({ existeNoDisco: (caminho) => arquivos.includes(caminho) });

const roteiroDecodificado = (argumentos: readonly string[]): string =>
  Buffer.from(argumentos[3] ?? "", "base64").toString("utf16le");

const comandoDecodificado = (argumentos: readonly string[]): string => {
  const [, emBase64 = ""] = /FromBase64String\('([A-Za-z0-9+/]+=*)'\)/.exec(roteiroDecodificado(argumentos)) ?? [];
  return Buffer.from(emBase64, "base64").toString("utf8");
};

test("comandoDoShell: usa o pwsh quando está no PATH, ignorando a caixa do nome da variável", () => {
  const { programa, argumentos } = plataformaComArquivos("C:\\ps\\pwsh.EXE").comandoDoShell("Write-Output pronto", {
    Path: "C:\\a;C:\\ps",
  });
  assert.equal(programa, "C:\\ps\\pwsh.EXE");
  assert.deepEqual(argumentos.slice(0, 3), ["-NoProfile", "-NonInteractive", "-EncodedCommand"]);
  assert.equal(argumentos.length, 4);
});

test("comandoDoShell: o roteiro e o comando vão em Base64, sem quebra de linha nem aspas na linha de comando, e voltam iguais ao decodificar", () => {
  const comando = "node -e \"console.log('a b é')\"\nexit 3";
  const { argumentos } = plataformaComArquivos().comandoDoShell(comando, {});
  assert.match(argumentos[3] ?? "", /^[A-Za-z0-9+/]+=*$/);
  assert.equal(comandoDecodificado(argumentos), comando);
  assert.doesNotMatch(roteiroDecodificado(argumentos), /node -e/);
});

test("o processo não lidera grupo próprio: sem `detached` ele nasce com um console escondido, que o PowerShell e os netos usam", () => {
  assert.equal(windows.processoLideraGrupoProprio, false);
});

test("comandoDoShell: sem pwsh, cai no powershell.exe", () => {
  const { programa } = plataformaComArquivos().comandoDoShell("exit 3", { PATH: "C:\\a" });
  assert.equal(programa, "powershell.exe");
});

test("comandoDoShell: sem env usa o do processo, e o roteiro cria o bloco do comando, manda o erro de sintaxe para a saída, junta stderr e propaga o código do último nativo", () => {
  const { argumentos } = plataformaComArquivos().comandoDoShell("Write-Output pronto # fim");
  const roteiro = roteiroDecodificado(argumentos);
  assert.equal(comandoDecodificado(argumentos), "Write-Output pronto # fim");
  assert.match(roteiro, /\$bloco = \[scriptblock\]::Create\(/);
  assert.match(roteiro, /catch \{ \$_\.Exception\.GetBaseException\(\)\.Message; exit 1 \}/);
  assert.match(roteiro, /\n& \$bloco 2>&1 \|/);
  assert.match(roteiro, /ErrorRecord/);
  assert.match(roteiro, /UTF8Encoding/);
  assert.match(roteiro, /\$teveErroNoBloco = \$false\n& \$bloco/);
  assert.match(roteiro, /notlike 'NativeCommandError\*'\) \{ \$teveErroNoBloco = \$true \}/);
  assert.match(roteiro, /if \(\$LASTEXITCODE\) \{ exit \$LASTEXITCODE \}\nif \(\$teveErroNoBloco\) \{ exit 1 \}$/);
});

test("encerrarArvoreDeProcessos: taskkill /T /F /PID para qualquer sinal, sem janela e sem prender", () => {
  const chamadas: unknown[][] = [];
  const plataforma = criarWindows({ executarSincrono: (...chamada) => chamadas.push(chamada) });
  plataforma.encerrarArvoreDeProcessos(123, "SIGTERM");
  plataforma.encerrarArvoreDeProcessos(456, "SIGKILL");
  const opcoes = { stdio: "ignore", windowsHide: true, timeout: 10_000 };
  assert.deepEqual(chamadas, [
    ["taskkill", ["/T", "/F", "/PID", "123"], opcoes],
    ["taskkill", ["/T", "/F", "/PID", "456"], opcoes],
  ]);
});

test("encerrarArvoreDeProcessos: pid que não existe, ou sem taskkill, não lança", () => {
  assert.doesNotThrow(() => {
    windows.encerrarArvoreDeProcessos(0x7ffffff0, "SIGKILL");
  });
});

test("resolverExecutavel: .exe achado pelo PATHEXT roda direto, com os argumentos intactos", () => {
  const plataforma = plataformaComArquivos("C:\\git\\git.EXE");
  assert.deepEqual(plataforma.resolverExecutavel("git", ["status", "a b"], { PATH: "C:\\x;C:\\git" }), {
    programa: "C:\\git\\git.EXE",
    argumentos: ["status", "a b"],
  });
});

test("resolverExecutavel: respeita a ordem do PATHEXT e aceita nome com extensão, com diretório e PATH entre aspas", () => {
  const plataforma = plataformaComArquivos(
    "C:\\p q\\az.bat",
    "C:\\p q\\az.BAT",
    "C:\\p q\\az.CMD",
    "D:\\bin\\tool.exe",
  );
  const env = { PATH: '"C:\\p q"', PATHEXT: ".CMD;.BAT" };
  assert.equal(plataforma.resolverExecutavel("az", [], env).argumentos.at(-1), '"C:\\p^ q\\az.CMD"');
  assert.equal(plataforma.resolverExecutavel("az.bat", [], env).argumentos.at(-1), '"C:\\p^ q\\az.bat"');
  assert.equal(
    plataforma.resolverExecutavel("D:\\bin\\tool.exe", ["x"], { PATHEXT: ".EXE" }).programa,
    "D:\\bin\\tool.exe",
  );
});

test("resolverExecutavel: usa o PATHEXT padrão quando a variável não existe", () => {
  const plataforma = plataformaComArquivos("C:\\bin\\tool.COM");
  assert.equal(plataforma.resolverExecutavel("tool", [], { PATH: "C:\\bin" }).programa, "C:\\bin\\tool.COM");
});

test("resolverExecutavel: não achado volta como veio, para o spawn falhar com ENOENT", () => {
  assert.deepEqual(plataformaComArquivos().resolverExecutavel("pi", ["--mode", "rpc"], {}), {
    programa: "pi",
    argumentos: ["--mode", "rpc"],
  });
});

test("resolverExecutavel: .cmd roda no cmd.exe /d /s /c com os argumentos escapados e sem requote", () => {
  const plataforma = plataformaComArquivos("C:\\npm\\pi.cmd");
  const comando = plataforma.resolverExecutavel("pi", ["--mode", "a b", 'x"y', "c:\\dir\\", "a&b"], {
    Path: "C:\\npm",
    PATHEXT: ".cmd",
  });
  assert.equal(comando.programa, "cmd.exe");
  assert.equal(comando.windowsVerbatimArguments, true);
  assert.deepEqual(comando.argumentos, [
    "/d",
    "/s",
    "/c",
    '"C:\\npm\\pi.cmd ^^^"--mode^^^" ^^^"a^^^ b^^^" ^^^"x\\^^^"y^^^" ^^^"c:\\dir\\\\^^^" ^^^"a^^^&b^^^""',
  ]);
});

test("resolverExecutavel: .cmd sem argumentos não deixa espaço sobrando", () => {
  const comando = plataformaComArquivos("C:\\npm\\az.cmd").resolverExecutavel("az", [], {
    PATH: "C:\\npm",
    PATHEXT: ".cmd",
  });
  assert.deepEqual(comando.argumentos, ["/d", "/s", "/c", '"C:\\npm\\az.cmd"']);
});

test("comandoQueAbreUrl: cmd.exe /d /s /c start com a URL escapada", () => {
  assert.deepEqual(windows.comandoQueAbreUrl("http://localhost:3000/?a=1&b=2"), {
    programa: "cmd.exe",
    argumentos: ["/d", "/s", "/c", '"start "" http://localhost:3000/^?a=1^&b=2"'],
    windowsVerbatimArguments: true,
  });
});

test("gravarLancadoresDoCliDoAgente: grava fabriquinha.cmd ao lado do CLI, chamando o node nele com os argumentos", () => {
  const destino = join(raiz, "fabriquinha");
  windows.gravarLancadoresDoCliDoAgente(destino);
  assert.equal(readFileSync(`${destino}.cmd`, "utf8"), '@node "%~dp0fabriquinha" %*\r\n');
});
