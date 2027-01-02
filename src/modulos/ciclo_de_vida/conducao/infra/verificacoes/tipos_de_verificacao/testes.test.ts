import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { setTimeout as esperar } from "node:timers/promises";
import { ComandoRodado } from "../../../../evidencias/publico.ts";
import { Projeto } from "../../../../../demandas/publico.ts";
import { plataformaDoSistema } from "../../../../../../shared/infra/plataforma/plataforma.ts";
import { AmbienteHostLocal } from "../../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import {
  comandoQueEscreveDiretorioAtual,
  comandoQueEscreveTextoNaSaida,
  comandoQueExecutaScriptEmNode,
  comandoQueDormeSegundos,
  comandoQueSaiComCodigo,
} from "../../../../../comandos_de_shell_para_teste.ts";
import { comAVezDoE2E, VezDoE2E } from "../../../../../ambiente/publico.ts";
import { esperarCondicaoOuFalhar } from "../../../../../../../apoio-testes/espera_de_condicao.ts";
import { migrarBancoDaFabriquinha } from "../../../../../../server/system/banco_da_fabriquinha.ts";
import { classificarSaidaDeComando } from "../../../nucleo/verificacoes/verificacao.ts";
import { type EntradaDeTestes, VerificacaoDeTestes } from "./testes.ts";

const ambiente = new AmbienteHostLocal();
const worktree = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-comandos-")));
after(() => {
  rmSync(worktree, { recursive: true, force: true });
});
for (const pasta of ["back", "front"]) mkdirSync(join(worktree, pasta));
const scriptQueSeMata = join(worktree, "se_mata.cjs");
writeFileSync(scriptQueSeMata, 'process.kill(process.pid, "SIGKILL");');
const comandoQueSeMata = comandoQueExecutaScriptEmNode(scriptQueSeMata);
const SAIDA_ZERO = comandoQueSaiComCodigo(0);
const SAIDA_UM = comandoQueSaiComCodigo(1);
const COMANDO_AUSENTE = "comando-que-nao-existe-na-fabriquinha";
const comandoQueNaoAchaFabricado = `${comandoQueEscreveTextoNaSaida(`${COMANDO_AUSENTE}: not found`)}; ${comandoQueSaiComCodigo(127)}`;
function codigoQueOShellDaPlataformaDevolveAoNaoAcharOComando(): number | null {
  const { programa, argumentos } = plataformaDoSistema().comandoDoShell(COMANDO_AUSENTE);
  return spawnSync(programa, [...argumentos], { stdio: "ignore", windowsHide: true }).status;
}
const caminhoReal = (texto: string) => realpathSync(texto.trim());

const projeto = (parcial: Record<string, unknown> = {}) =>
  Projeto.parse({
    nome: "loja",
    branch_base: "main",
    chave_sonarqube: "loja",
    raiz_git: join(worktree, "repositorio-inexistente"),
    hospedagem: "github",
    verificacoes: {
      fitness: [{ nome: "f", comando: SAIDA_ZERO, descricao: "d" }],
      linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: SAIDA_ZERO }],
      ...parcial,
    },
  });
const entrada = (
  parcial: Record<string, unknown> = {},
  resto: Partial<EntradaDeTestes & { limiteMs: number }> = {},
) => ({
  projeto: projeto(parcial),
  e2e: false,
  arquivos: [],
  ocuparVezDoE2E: <T>(trabalho: () => Promise<T>) => trabalho(),
  ...resto,
});
/** Roda a verificação de testes na worktree de teste e devolve o registro completo. */
const verificarTestes = ({ limiteMs, ...resto }: ReturnType<typeof entrada>) =>
  new VerificacaoDeTestes(resto).coletar({ ambiente, worktree, limiteMs });
const comE2E = (build: string, execucao: string) => ({
  e2e: [{ caminho_linguagem: "back", comando_build: build, comando_execucao: execucao, codigo_falha: 7 }],
  globs: [{ caminho_linguagem: "back", glob: "back/**/*.ts" }],
});
const rodada = { e2e: true, arquivos: ["back/a.ts"] };

test("CA-1: teste com saída 0 aprova, com o código de saída e o caminho", async () => {
  const v = await verificarTestes(entrada());
  assert.equal(v.tipo, "execucao_testes");
  assert.equal(v.passou, true);
  assert.deepEqual(v.falhas, []);
  const [c] = (v.dados as { comandos: Record<string, unknown>[] }).comandos;
  assert.equal(c?.codigoSaida, 0);
  assert.equal(c.caminho, "back");
  assert.equal(v.logs[0]?.nome, "teste-back.log");
  assert.equal(ComandoRodado.parse(c).log, v.logs[0].nome);
});

test("CA-2: saída diferente de 0 é reprovação técnica", async () => {
  const v = await verificarTestes(
    entrada({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: SAIDA_UM }] }),
  );
  assert.equal(v.passou, false);
  assert.deepEqual(v.falhas, [
    { classe: "tecnica", motivo: `${SAIDA_UM} saiu com código 1`, comando: SAIDA_UM, log: "teste-back.log" },
  ]);
});

test("CA-3: comando que o shell não acha é classificado pelo código real do shell, com o comando e a mensagem dele", async () => {
  const codigoReal = codigoQueOShellDaPlataformaDevolveAoNaoAcharOComando();
  assert.notEqual(codigoReal, 0);
  if (plataformaDoSistema().processoLideraGrupoProprio) assert.equal(codigoReal, 127);
  const v = await verificarTestes(
    entrada({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: COMANDO_AUSENTE }] }),
  );
  assert.match(v.logs[0]?.texto ?? "", new RegExp(COMANDO_AUSENTE));
  if (classificarSaidaDeComando({ codigo: codigoReal, estourou: false }) === "falha_infraestrutura") {
    assert.equal(v.passou, undefined);
    assert.equal(v.falhas[0]?.classe, "infraestrutura");
    assert.equal(v.falhas[0].causa, "comando_ausente");
    assert.match(v.falhas[0].motivo, new RegExp(`${COMANDO_AUSENTE}: .*(not found|not recognized)`, "i"));
  } else {
    assert.equal(v.passou, false);
    assert.equal(v.falhas[0]?.classe, "tecnica");
  }
});

test("CA-3: saída 127 do shell é infraestrutura, com o comando e a mensagem do shell", async () => {
  const v = await verificarTestes(
    entrada({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: comandoQueNaoAchaFabricado }] }),
  );
  assert.equal(v.passou, undefined);
  assert.equal(v.falhas[0]?.classe, "infraestrutura");
  assert.equal(v.falhas[0].causa, "comando_ausente");
  assert.match(v.falhas[0].motivo, /comando-que-nao-existe-na-fabriquinha: .*not found/);
});

test("CA-4: passar do tempo limite é infraestrutura; morte por sinal é técnica", async () => {
  const dorme = comandoQueDormeSegundos(5);
  const lento = await verificarTestes(
    entrada({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: dorme }] }, { limiteMs: 100 }),
  );
  assert.equal(lento.passou, undefined);
  assert.deepEqual(lento.falhas, [
    { classe: "infraestrutura", causa: "tempo_limite", motivo: `${dorme}: tempo limite`, comando: dorme },
  ]);

  const morto = await verificarTestes(
    entrada({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: comandoQueSeMata }] }),
  );
  assert.equal(morto.passou, false);
});

test("CA-5: todos os comandos rodam, cada um na pasta da sua linguagem", async () => {
  const v = await verificarTestes(
    entrada({
      linguagens: [
        {
          caminho: "back",
          linguagem: "ts",
          comando_teste: `${comandoQueEscreveDiretorioAtual()}; ${SAIDA_UM}`,
        },
        { caminho: "front", linguagem: "ts", comando_teste: comandoQueEscreveDiretorioAtual() },
      ],
    }),
  );
  assert.deepEqual(
    v.logs.map((l) => caminhoReal(l.texto)),
    [realpathSync(join(worktree, "back")), realpathSync(join(worktree, "front"))],
  );
  assert.equal(v.falhas.length, 1);
});

test("CA-6: build do E2E com saída diferente de 0 reprova e a execução não roda", async () => {
  const v = await verificarTestes(
    entrada(comE2E(comandoQueSaiComCodigo(2), comandoQueEscreveTextoNaSaida("rodou")), rodada),
  );
  assert.equal(v.passou, false);
  assert.equal(v.falhas[0]?.classe, "tecnica");
  assert.equal(v.logs.length, 2);
});

test("CA-3: build do E2E com comando que o shell não acha segue o código real do shell", async () => {
  const codigoReal = codigoQueOShellDaPlataformaDevolveAoNaoAcharOComando();
  const v = await verificarTestes(entrada(comE2E(COMANDO_AUSENTE, SAIDA_ZERO), rodada));
  assert.ok(v.logs.some((log) => log.texto.includes(COMANDO_AUSENTE)));
  if (classificarSaidaDeComando({ codigo: codigoReal, estourou: false }) === "falha_infraestrutura") {
    assert.equal(v.passou, undefined);
    assert.equal(v.falhas[0]?.classe, "infraestrutura");
  } else {
    assert.equal(v.passou, false);
    assert.equal(v.falhas[0]?.classe, "tecnica");
  }
});

test("CA-3: build do E2E com saída 127 é infraestrutura", async () => {
  const v = await verificarTestes(entrada(comE2E(comandoQueNaoAchaFabricado, SAIDA_ZERO), rodada));
  assert.equal(v.passou, undefined);
  assert.equal(v.falhas[0]?.classe, "infraestrutura");
});

test("CA-7 e CA-8: sem a marca e2e, ou sem arquivo que case com o glob, o E2E não roda", async () => {
  const config = comE2E(comandoQueSaiComCodigo(2), comandoQueSaiComCodigo(2));
  assert.equal((await verificarTestes(entrada(config, { arquivos: ["back/a.ts"] }))).passou, true);
  assert.equal(
    (await verificarTestes(entrada(config, { e2e: true, arquivos: ["front/a.ts", "back/a.md"] }))).passou,
    true,
  );
});

test("CA-9, CA-10 e CA-11: a execução do E2E sai 0, codigo_falha ou outro código", async () => {
  const limpo = await verificarTestes(entrada(comE2E(SAIDA_ZERO, SAIDA_ZERO), rodada));
  assert.equal(limpo.passou, true);
  assert.equal(limpo.logs.length, 3);

  const reprovou = await verificarTestes(entrada(comE2E(SAIDA_ZERO, comandoQueSaiComCodigo(7)), rodada));
  assert.equal(reprovou.passou, false);
  assert.equal(reprovou.falhas[0]?.classe, "tecnica");

  const saidaNove = comandoQueSaiComCodigo(9);
  const inesperado = await verificarTestes(entrada(comE2E(SAIDA_ZERO, saidaNove), rodada));
  assert.equal(inesperado.passou, undefined);
  assert.deepEqual(inesperado.falhas, [
    {
      classe: "infraestrutura",
      causa: "comando_ausente",
      motivo: `${saidaNove} saiu com código inesperado 9`,
      comando: saidaNove,
    },
  ]);

  const morto = await verificarTestes(entrada(comE2E(SAIDA_ZERO, comandoQueSeMata), rodada));
  assert.equal(morto.passou, undefined);
});

test("a conclusão das linguagens é avisada mesmo sem linguagens configuradas", async () => {
  let avisos = 0;
  const resultado = await verificarTestes(
    entrada(
      { linguagens: [] },
      {
        aoTerminarAsLinguagens: () => {
          avisos++;
        },
      },
    ),
  );
  assert.equal(avisos, 1);
  assert.equal(resultado.passou, true);
  assert.deepEqual(resultado.logs, []);
});

test("executar reduz o registro a uma das três classes: passou, reprovacao ou falha_infraestrutura", async () => {
  const executar = (comando: string, limiteMs?: number) =>
    new VerificacaoDeTestes({
      projeto: projeto({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: comando }] }),
      e2e: false,
      arquivos: [],
      ocuparVezDoE2E: (trabalho) => trabalho(),
    }).executar({ ambiente, worktree, limiteMs });

  const passou = await executar(comandoQueEscreveTextoNaSaida("ok"));
  assert.equal(passou.tipo, "passou");
  assert.deepEqual(
    passou.relatorio?.logs.map((l) => ({ nome: l.nome, texto: l.texto.trim() })),
    [{ nome: "teste-back.log", texto: "ok" }],
  );
  const comandoQueReprova = `${comandoQueEscreveTextoNaSaida("falhou")}; ${SAIDA_UM}`;
  const reprovada = await executar(comandoQueReprova);
  assert.equal(reprovada.tipo, "reprovacao");
  assert.deepEqual(
    { ...reprovada, log: reprovada.log.trim() },
    { tipo: "reprovacao", motivo: `${comandoQueReprova} saiu com código 1`, log: "falhou" },
  );
  const dorme = comandoQueDormeSegundos(5);
  assert.deepEqual(await executar(dorme, 100), {
    tipo: "falha_infraestrutura",
    causa: "tempo_limite",
    motivo: `${dorme}: tempo limite`,
  });
});

test("o tipo da verificação é testes", () => {
  assert.equal(new VerificacaoDeTestes(entrada()).tipo, "testes");
});

const TEMPOS_DA_VEZ = { esperaMs: 10, renovacaoMs: 1000 };
const registroDeEventos = join(worktree, "eventos-e2e.log");
let scriptsDeEvento = 0;

const linhaQueRegistra = (evento: string) => `appendFileSync(${JSON.stringify(registroDeEventos)}, "${evento}\\n");`;

function comandoDeScriptDeEvento(codigo: string): string {
  const script = join(worktree, `evento-${String(++scriptsDeEvento)}.cjs`);
  writeFileSync(script, `const { appendFileSync, existsSync } = require("node:fs");\n${codigo}`);
  return comandoQueExecutaScriptEmNode(script);
}

const comandoQueRegistraEvento = (rotulo: string, duracaoMs: number, codigoDeSaida = 0) =>
  comandoDeScriptDeEvento(
    `${linhaQueRegistra(`${rotulo}:inicio`)}\nsetTimeout(() => {\n${linhaQueRegistra(`${rotulo}:fim`)}\nprocess.exit(${String(codigoDeSaida)});\n}, ${String(duracaoMs)});`,
  );

const comandoQueEsperaSerLiberado = (rotulo: string, arquivoDeLiberacao: string) =>
  comandoDeScriptDeEvento(
    `${linhaQueRegistra(`${rotulo}:inicio`)}\nconst consulta = setInterval(() => {\nif (!existsSync(${JSON.stringify(arquivoDeLiberacao)})) return;\nclearInterval(consulta);\n${linhaQueRegistra(`${rotulo}:fim`)}\n}, 10);`,
  );

const eventosRegistrados = () => readFileSync(registroDeEventos, "utf8").split("\n").filter(Boolean);
const aconteceu = (evento: string) => eventosRegistrados().includes(evento);

const esperarEvento = (evento: string, oQueSeEspera = evento) =>
  esperarCondicaoOuFalhar(() => aconteceu(evento), oQueSeEspera);

function bancoComAVezDoE2E(): VezDoE2E {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return new VezDoE2E(banco);
}

const PRAZO_PELA_VEZ_MS = 14_000;

function vezQueDesisteNoPrazo(vez: VezDoE2E): VezDoE2E {
  const prazo = performance.now() + PRAZO_PELA_VEZ_MS;
  let concedida = false;
  const pedir: VezDoE2E["pedir"] = (nomeDoProjeto, quem) => {
    const resposta = vez.pedir(nomeDoProjeto, quem);
    concedida ||= resposta.temAVez;
    if (!concedida && performance.now() >= prazo)
      throw new Error(`tempo esgotado esperando: a vez do e2e de ${nomeDoProjeto} para ${quem.ocupante}`);
    return resposta;
  };
  return { pedir, liberar: vez.liberar.bind(vez) } as unknown as VezDoE2E;
}

const esperandoAVez =
  (vez: VezDoE2E, nomeDoProjeto: string, ocupante: string) =>
  <T>(trabalho: () => Promise<T>) =>
    comAVezDoE2E(
      vezQueDesisteNoPrazo(vez),
      nomeDoProjeto,
      { ocupante, origem: "verificacao" },
      trabalho,
      TEMPOS_DA_VEZ,
    );

const verificarE2EComAVez = (
  vez: VezDoE2E,
  nomeDoProjeto: string,
  ocupante: string,
  config: ReturnType<typeof comE2E>,
  resto: Partial<EntradaDeTestes & { limiteMs: number }> = {},
) =>
  verificarTestes(
    entrada(config, { ...rodada, ocuparVezDoE2E: esperandoAVez(vez, nomeDoProjeto, ocupante), ...resto }),
  );

async function verificarASegundaComAPrimeiraPresa(
  vez: VezDoE2E,
  projetoDaSegunda: string,
  conferirComAPrimeiraPresa: () => Promise<void>,
): Promise<string[]> {
  const arquivoDeLiberacao = join(worktree, `liberar-a-primeira-com-a-segunda-em-${projetoDaSegunda}`);
  writeFileSync(registroDeEventos, "");
  const verificacoes = [
    verificarE2EComAVez(
      vez,
      "loja",
      "I-1.T1",
      comE2E(comandoQueRegistraEvento("A-build", 0), comandoQueEsperaSerLiberado("A-execucao", arquivoDeLiberacao)),
    ),
  ];
  try {
    await esperarEvento("A-execucao:inicio");
    const e2eDaSegunda = comE2E(comandoQueRegistraEvento("B-build", 0), comandoQueRegistraEvento("B-execucao", 0));
    verificacoes.push(verificarE2EComAVez(vez, projetoDaSegunda, "I-2.T1", e2eDaSegunda));
    await conferirComAPrimeiraPresa();
  } finally {
    writeFileSync(arquivoDeLiberacao, "");
    await Promise.all(verificacoes);
  }
  return eventosRegistrados();
}

test("CA-1 e CA-2: no mesmo projeto o build da segunda espera a execução da primeira; em projetos diferentes rodam juntos", async (t) => {
  const vez = bancoComAVezDoE2E();
  const pedidosDaVez = t.mock.method(vez, "pedir");
  const aVezFoiRecusadaASegunda = () =>
    pedidosDaVez.mock.calls.some(
      ({ arguments: [, quem], result }) => quem.ocupante === "I-2.T1" && result?.temAVez === false,
    );

  const mesmoProjeto = await verificarASegundaComAPrimeiraPresa(vez, "loja", async () => {
    await esperarCondicaoOuFalhar(
      () => aVezFoiRecusadaASegunda() || aconteceu("B-build:inicio"),
      "a segunda verificação do mesmo projeto esperar a vez",
    );
    assert.equal(aconteceu("B-build:inicio"), false, "o build da segunda começou com a primeira em execução");
  });
  assert.ok(mesmoProjeto.indexOf("A-execucao:fim") < mesmoProjeto.indexOf("B-build:inicio"));

  await verificarASegundaComAPrimeiraPresa(vez, "outra", () =>
    esperarEvento("B-build:inicio", "o build do outro projeto começar (B-build:inicio)"),
  );
});

test("CA-1: os comandos registrados mostram o fim da execução da primeira antes do início do build da segunda", async () => {
  const vez = bancoComAVezDoE2E();
  const e2eDe = (rotulo: string) =>
    comE2E(comandoQueRegistraEvento(`${rotulo}-build`, 0), comandoQueRegistraEvento(`${rotulo}-execucao`, 500));
  const comandosDe = (v: Awaited<ReturnType<typeof verificarE2EComAVez>>) =>
    (v.dados as { comandos: Record<string, unknown>[] }).comandos.map((c) => ComandoRodado.parse(c));

  writeFileSync(registroDeEventos, "");
  const primeira = verificarE2EComAVez(vez, "loja", "I-1.T1", e2eDe("A"));
  await esperarEvento("A-execucao:inicio");
  const segunda = verificarE2EComAVez(vez, "loja", "I-2.T1", e2eDe("B"));
  const [verificacaoDaPrimeira, verificacaoDaSegunda] = await Promise.all([primeira, segunda]);
  const fimDaExecucaoDaPrimeira = comandosDe(verificacaoDaPrimeira).at(-1)?.fim ?? "";
  const inicioDoBuildDaSegunda = comandosDe(verificacaoDaSegunda)[1]?.inicio ?? "";
  assert.ok(fimDaExecucaoDaPrimeira);
  assert.ok(fimDaExecucaoDaPrimeira <= inicioDoBuildDaSegunda);
});

test("CA-4: a espera pela vez não conta no limite de tempo dos comandos nem gera falha", async () => {
  const vez = bancoComAVezDoE2E();
  const dono = { ocupante: "I-9.T1", origem: "agente" } as const;
  vez.pedir("loja", dono);
  const esperando = verificarE2EComAVez(vez, "loja", "I-1.T1", comE2E(SAIDA_ZERO, SAIDA_ZERO), { limiteMs: 2500 });
  await esperar(3000);
  vez.liberar("loja", dono);
  const v = await esperando;
  assert.equal(v.passou, true);
  assert.deepEqual(v.falhas, []);
  assert.equal((v.dados as { comandos: unknown[] }).comandos.length, 3);
});

test("CA-7: o e2e que falha ou estoura o tempo libera a vez para quem esperava", async () => {
  const vez = bancoComAVezDoE2E();
  const esperaOutraDemanda = async (e2eDaPrimeira: ReturnType<typeof comE2E>, limiteMs?: number) => {
    writeFileSync(registroDeEventos, "");
    const primeira = verificarE2EComAVez(vez, "loja", "I-1.T1", e2eDaPrimeira, { limiteMs });
    await esperarEvento("A-build:inicio");
    const segunda = verificarE2EComAVez(vez, "loja", "I-2.T1", comE2E(SAIDA_ZERO, SAIDA_ZERO));
    return Promise.all([primeira, segunda]);
  };

  const [reprovada, esperouAReprovada] = await esperaOutraDemanda(
    comE2E(comandoQueRegistraEvento("A-build", 300), comandoQueSaiComCodigo(7)),
  );
  assert.equal(reprovada.passou, false);
  assert.equal(esperouAReprovada.passou, true);

  const [estourada, esperouAEstourada] = await esperaOutraDemanda(
    comE2E(comandoQueRegistraEvento("A-build", 300), comandoQueDormeSegundos(5)),
    1500,
  );
  assert.equal(estourada.passou, undefined);
  assert.equal(esperouAEstourada.passou, true);

  assert.equal(vez.pedir("loja", { ocupante: "I-3.T1", origem: "agente" }).temAVez, true);
});
