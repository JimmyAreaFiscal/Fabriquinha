import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { plataformaDoSistema } from "../shared/infra/plataforma/plataforma.ts";
import {
  comandoQueAcrescentaAoArquivo,
  comandoQueCriaPasta,
  comandoQueDormeSegundos,
  comandoQueEscreveDiretorioAtual,
  comandoQueEscreveArquivo,
  comandoQueEscreveTextoNaSaida,
  comandoQueExecutaScriptEmNode,
  comandoQueFalha,
  comandoQueImprimeVariavelDeAmbiente,
  comandoQueLeArquivo,
  comandoQueSaiComCodigo,
} from "./comandos_de_shell_para_teste.ts";

const raiz = mkdtempSync(join(tmpdir(), "fabriquinha-comandos-de-shell-"));
after(() => {
  rmSync(raiz, { recursive: true, force: true });
});

const posix = plataformaDoSistema("linux");
const windows = plataformaDoSistema("win32");

function executarNoShellDaPlataforma(comando: string, env: NodeJS.ProcessEnv = process.env) {
  const { programa, argumentos } = plataformaDoSistema().comandoDoShell(comando, env);
  const resultado = spawnSync(programa, [...argumentos], { env, encoding: "utf8", windowsHide: true });
  return { codigo: resultado.status, saida: resultado.stdout.replaceAll("\r\n", "\n") };
}

test("a sintaxe do POSIX usa sh e a do Windows usa PowerShell", () => {
  assert.equal(comandoQueDormeSegundos(2, posix), "sleep 2");
  assert.equal(comandoQueDormeSegundos(2, windows), "Start-Sleep -Seconds 2");
  assert.equal(comandoQueEscreveTextoNaSaida("it's", posix), `printf '%s\\n' 'it'\\''s'`);
  assert.equal(comandoQueEscreveTextoNaSaida("it's", windows), "Write-Output 'it''s'");
  assert.equal(comandoQueEscreveArquivo("a b", "x", posix), "printf '%s' 'x' > 'a b'");
  assert.equal(comandoQueEscreveArquivo("a b", "x", windows), "Set-Content -LiteralPath 'a b' -Value 'x' -NoNewline");
  assert.equal(comandoQueLeArquivo("a b", posix), "cat 'a b'");
  assert.equal(comandoQueLeArquivo("a b", windows), "Get-Content -LiteralPath 'a b'");
  assert.equal(comandoQueFalha(posix), "echo falhou >&2; exit 1");
  assert.equal(comandoQueFalha(windows), "[Console]::Error.WriteLine('falhou'); exit 1");
  assert.equal(comandoQueImprimeVariavelDeAmbiente("VAR", posix), `printf '%s\\n' "$VAR"`);
  assert.equal(comandoQueImprimeVariavelDeAmbiente("VAR", windows), "Write-Output $env:VAR");
});

test("comandoQueEscreveDiretorioAtual: escreve o diretório em que o shell roda", () => {
  assert.equal(comandoQueEscreveDiretorioAtual(posix), "pwd");
  assert.equal(comandoQueEscreveDiretorioAtual(windows), "(Get-Location).Path");
  const { programa, argumentos } = plataformaDoSistema().comandoDoShell(comandoQueEscreveDiretorioAtual());
  const resultado = spawnSync(programa, [...argumentos], { cwd: raiz, encoding: "utf8", windowsHide: true });
  assert.equal(realpathSync.native(resultado.stdout.trim()), realpathSync.native(raiz));
});

test("comandoQueImprimeVariavelDeAmbiente: recusa nome que não é de variável", () => {
  assert.throws(() => comandoQueImprimeVariavelDeAmbiente("A; rm -rf /"), /nome de variável de ambiente inválido/);
});

test("comandoQueDormeSegundos: roda no shell do sistema e termina com código 0", () => {
  assert.equal(executarNoShellDaPlataforma(comandoQueDormeSegundos(0)).codigo, 0);
});

test("comandoQueEscreveTextoNaSaida: devolve o texto, com aspas e espaços, na saída", () => {
  assert.equal(executarNoShellDaPlataforma(comandoQueEscreveTextoNaSaida("olá 'mundo' $x")).saida, "olá 'mundo' $x\n");
});

test("comandoQueSaiComCodigo: o shell sai com o código pedido", () => {
  assert.equal(executarNoShellDaPlataforma(comandoQueSaiComCodigo(7)).codigo, 7);
});

test("comandoQueEscreveArquivo e comandoQueLeArquivo: gravam e leem o conteúdo exato", () => {
  const caminho = join(raiz, "arquivo com espaço.txt");
  assert.equal(executarNoShellDaPlataforma(comandoQueEscreveArquivo(caminho, "conteúdo 'x'")).codigo, 0);
  assert.equal(readFileSync(caminho, "utf8"), "conteúdo 'x'");
  writeFileSync(caminho, "lido\n");
  assert.equal(executarNoShellDaPlataforma(comandoQueLeArquivo(caminho)).saida, "lido\n");
});

test("comandoQueExecutaScriptEmNode: roda o script com o node dos testes, mesmo com espaço e aspas no caminho", () => {
  const script = join(raiz, "script d'o teste.cjs");
  writeFileSync(script, "console.log('rodou'); process.exitCode = 4;");
  assert.equal(
    comandoQueExecutaScriptEmNode(script, windows),
    `& '${process.execPath.replaceAll("'", "''")}' '${script.replaceAll("'", "''")}'`,
  );
  assert.equal(
    comandoQueExecutaScriptEmNode(script, posix),
    `'${process.execPath.replaceAll("'", `'\\''`)}' '${script.replaceAll("'", `'\\''`)}'`,
  );
  assert.deepEqual(executarNoShellDaPlataforma(comandoQueExecutaScriptEmNode(script)), { codigo: 4, saida: "rodou\n" });
});

test("comandoQueFalha: sai com código diferente de zero", () => {
  assert.equal(executarNoShellDaPlataforma(comandoQueFalha()).codigo, 1);
});

test("comandoQueImprimeVariavelDeAmbiente: escreve o valor da variável do ambiente do processo", () => {
  const env = { ...process.env, VARIAVEL_DO_TESTE: "valor 123" };
  assert.equal(
    executarNoShellDaPlataforma(comandoQueImprimeVariavelDeAmbiente("VARIAVEL_DO_TESTE"), env).saida,
    "valor 123\n",
  );
});

test("comandoQueAcrescentaAoArquivo e comandoQueCriaPasta: acrescentam ao arquivo e criam a pasta com as que faltam", () => {
  assert.equal(comandoQueAcrescentaAoArquivo("a b", "x", posix), "printf '%s' 'x' >> 'a b'");
  assert.equal(
    comandoQueAcrescentaAoArquivo("a b", "x", windows),
    "Add-Content -LiteralPath 'a b' -Value 'x' -NoNewline",
  );
  assert.equal(comandoQueCriaPasta("a b", posix), "mkdir -p 'a b'");
  assert.equal(comandoQueCriaPasta("a b", windows), "New-Item -ItemType Directory -Force -Path 'a b' | Out-Null");
  const pasta = join(raiz, "uma", "outra pasta");
  assert.equal(executarNoShellDaPlataforma(comandoQueCriaPasta(pasta)).codigo, 0);
  const arquivo = join(pasta, "log.txt");
  executarNoShellDaPlataforma(comandoQueAcrescentaAoArquivo(arquivo, "um"));
  executarNoShellDaPlataforma(comandoQueAcrescentaAoArquivo(arquivo, "dois"));
  assert.equal(readFileSync(arquivo, "utf8"), "umdois");
});
