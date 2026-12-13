import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { rodandoNoWindows } from "../../../apoio-testes/rodando_no_windows.ts";
import { ErroDeRegra } from "../nucleo/erros.ts";
import { erroDeProgramaQueNaoRodou, executar, executarNoShell, lancarSolto, sinalNoGrupo } from "./processo.ts";

const base = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-processo-")));
after(() => {
  rmSync(base, { recursive: true, force: true });
});

const FICA_VIVO = "setInterval(() => {}, 1000)";
const PAI_QUE_SEGURA_O_STDOUT_COM_UM_FILHO = `require('node:child_process').spawn(process.execPath, ['-e', '${FICA_VIVO}'], { stdio: 'inherit' }); ${FICA_VIVO}`;
const LIMITE_DO_LOG = 1024;

const normalizarQuebras = (texto: string): string => texto.replaceAll("\r\n", "\n");

const ORDEM_ENTRE_STDOUT_E_STDERR_GARANTIDA = !rodandoNoWindows;

const ULTIMOS_DEZ_BYTES_ESPERADOS = rodandoNoWindows ? /^é{3,4}a$/ : /^ééééa$/;

const linhasComOrdemSoOndeGarantida = (texto: string): string[] => {
  const linhas = normalizarQuebras(texto).split("\n");
  return ORDEM_ENTRE_STDOUT_E_STDERR_GARANTIDA ? linhas : linhas.sort();
};

test("executar: o limite de tempo mata a árvore do comando, o filho que segura o stdout inclusive", async () => {
  const inicio = Date.now();
  const saidaDoComando = await executar(process.execPath, ["-e", PAI_QUE_SEGURA_O_STDOUT_COM_UM_FILHO], {
    limiteMs: 300,
  });
  assert.equal(saidaDoComando.limiteEstourado, true);
  assert.equal(saidaDoComando.codigo, null);
  assert.ok(Date.now() - inicio < 10_000);
});

test("executar: sem limite, devolve código, stdout e stderr, e a entrada chega ao stdin", async () => {
  const script =
    "process.stdin.on('data', (d) => process.stdout.write('eco:' + d)); process.stderr.write('erro'); process.exitCode = 3";
  const saidaDoComando = await executar(process.execPath, ["-e", script], { entrada: "oi" });
  assert.deepEqual(saidaDoComando, { codigo: 3, saida: "eco:oi", erro: "erro", limiteEstourado: false });
});

test("executar: programa que não existe rejeita com a orientação de instalar", async () => {
  await assert.rejects(
    executar("programa-que-nao-existe-na-fabriquinha", []),
    (erro: Error) =>
      erro instanceof ErroDeRegra &&
      /^não foi possível rodar programa-que-nao-existe-na-fabriquinha: .*ENOENT.*instale programa-que-nao-existe-na-fabriquinha ou confira o PATH/.test(
        erro.message,
      ),
  );
});

test("erroDeProgramaQueNaoRodou: diz o programa, a causa e a solução", () => {
  assert.equal(
    erroDeProgramaQueNaoRodou("pi", new Error("spawn pi ENOENT")).message,
    "não foi possível rodar pi: spawn pi ENOENT (instale pi ou confira o PATH)",
  );
});

test("executarNoShell: o shell da plataforma junta stderr e stdout, na ordem em que o comando escreve onde ela é garantida", async () => {
  const registroDoShell = await executarNoShell(
    `node -e "console.log('um'); console.error('dois'); console.log('tres'); process.exitCode = 3"`,
    base,
    { limiteLog: LIMITE_DO_LOG },
  );
  assert.equal(registroDoShell.codigo, 3);
  assert.equal(registroDoShell.estourou, false);
  assert.deepEqual(
    linhasComOrdemSoOndeGarantida(registroDoShell.log),
    linhasComOrdemSoOndeGarantida("um\ndois\ntres\n"),
  );
  assert.ok(Number.isInteger(registroDoShell.duracaoMs) && registroDoShell.duracaoMs >= 0);
});

test("executarNoShell: roda no cwd pedido e entrega o env ao comando", async () => {
  const registroDoShell = await executarNoShell(
    `node -e "console.log(process.cwd()); console.log(process.env.VARIAVEL_DO_TESTE)"`,
    base,
    {
      env: { ...process.env, VARIAVEL_DO_TESTE: "valor" },
      limiteLog: LIMITE_DO_LOG,
    },
  );
  assert.equal(normalizarQuebras(registroDoShell.log), `${base}\nvalor\n`);
});

test("executarNoShell: o limite de tempo mata a árvore do shell e o código vira null", async () => {
  const registroDoShell = await executarNoShell(`node -e "${PAI_QUE_SEGURA_O_STDOUT_COM_UM_FILHO}"`, base, {
    limiteMs: 1000,
    limiteLog: LIMITE_DO_LOG,
  });
  assert.equal(registroDoShell.estourou, true);
  assert.equal(registroDoShell.codigo, null);
  assert.ok(registroDoShell.duracaoMs >= 1000 && registroDoShell.duracaoMs < 15_000);
});

test("executarNoShell: guarda só o fim do log, sem cortar caractere nem levar byte nulo", async () => {
  const script = "process.stdout.write(Buffer.from([120, 0, 121])); process.stdout.write('\\u00e9'.repeat(6) + 'a')";
  const registroDoShell = await executarNoShell(`node -e "${script}"`, base, { limiteLog: 10 });
  assert.match(normalizarQuebras(registroDoShell.log).trimEnd(), ULTIMOS_DEZ_BYTES_ESPERADOS);
  const inteiro = await executarNoShell(`node -e "process.stdout.write(Buffer.from([120, 0, 121]))"`, base, {
    limiteLog: LIMITE_DO_LOG,
  });
  assert.equal(inteiro.log.trimEnd(), "x\uFFFDy");
});

test("executarNoShell: erro de sintaxe sai com código diferente de zero e a mensagem vai para o log", async () => {
  for (const linha of ["npm test (", 'echo "sem fim', "true &&"]) {
    const registroDoShell = await executarNoShell(linha, base, { limiteLog: LIMITE_DO_LOG });
    assert.notEqual(registroDoShell.codigo, 0, linha);
    if (rodandoNoWindows) {
      assert.match(registroDoShell.log, /\S/, linha);
    } else {
      assert.equal(registroDoShell.codigo, 2, linha);
      assert.match(registroDoShell.log, /syntax error/i, linha);
    }
  }
});

test("executarNoShell: comando que não existe sai com código diferente de zero", async () => {
  const registroDoShell = await executarNoShell("comando-que-nao-existe-na-fabriquinha", base, {
    limiteLog: LIMITE_DO_LOG,
  });
  assert.notEqual(registroDoShell.codigo, 0);
  if (rodandoNoWindows) {
    assert.match(registroDoShell.log, /comando-que-nao-existe-na-fabriquinha/);
  } else {
    assert.equal(registroDoShell.codigo, 127);
    assert.match(registroDoShell.log, /comando-que-nao-existe-na-fabriquinha: (command )?not found/);
  }
});

test(
  "executarNoShell: erro de cmdlet sem código nativo sai com código diferente de zero",
  { skip: !rodandoNoWindows },
  async () => {
    const falha = await executarNoShell("Get-Item /nao/existe", base, { limiteLog: LIMITE_DO_LOG });
    assert.notEqual(falha.codigo, 0);
    const ok = await executarNoShell("Write-Output pronto", base, { limiteLog: LIMITE_DO_LOG });
    assert.equal(ok.codigo, 0);
    const nativoComStderr = await executarNoShell(`node -e "console.error('aviso')"`, base, {
      limiteLog: LIMITE_DO_LOG,
    });
    assert.equal(nativoComStderr.codigo, 0);
  },
);

test("lancarSolto: volta assim que o programa nasce, e programa que não existe rejeita", async () => {
  await assert.doesNotReject(lancarSolto(process.execPath, ["-e", "0"], process.env));
  await assert.rejects(lancarSolto("programa-que-nao-existe-na-fabriquinha", [], process.env), /ENOENT/);
});

test("sinalNoGrupo: grupo que já acabou é ignorado", () => {
  assert.doesNotThrow(() => {
    sinalNoGrupo(2 ** 22 + 1, "SIGTERM");
  });
});
