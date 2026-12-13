/**
 * O reprocessamento da memória no encerramento da demanda (CA-10 a CA-14): a diferença da pasta vira uma versão por
 * arquivo e incorpora as entradas numa transação; a persona sem pendentes não roda; a falha da execução e o nome
 * inválido não gravam versão nem incorporam entrada.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import { entregarMemoriaDaPersona } from "./entrega_da_memoria.ts";
import { criarArquivoDaMemoria, lerHistoricoDoArquivoDaMemoria, listarMemoriaDaPersona } from "./memoria_da_persona.ts";
import { reprocessarMemoriasDaDemanda } from "./reprocessamento.ts";
import {
  listarEntradasDaPersona,
  listarReprocessamentosDaPersona,
  registrarEntradaDaMemoria,
} from "./registro_de_entradas.ts";

type Executar = Parameters<typeof reprocessarMemoriasDaDemanda>[1]["executar"];

const DESENVOLVIMENTO = 1;
const REVISAO = 2;
const ANTES = "2026-10-01T12:00:00.000Z";
const DEPOIS = "2026-10-02T12:00:00.000Z";
const pastas: string[] = [];
after(() => {
  for (const pasta of pastas) rmSync(pasta, { recursive: true, force: true });
});

const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};

const registrarPendente = (banco: DatabaseSync, persona_id: number, demanda_id: string, texto: string) =>
  registrarEntradaDaMemoria(banco, { persona_id, fonte: "reprovacao_gate", texto, demanda_id, em: ANTES });

/** A persona que revisa a pasta como o agente faria: recebe a memória entregue, altera a pasta e a devolve. */
const personaQueAltera =
  (banco: DatabaseSync, alterar: (pastaDaMemoria: string) => void): Executar =>
  (persona) => {
    const pastaDaExecucao = mkdtempSync(join(tmpdir(), "reprocessamento-"));
    pastas.push(pastaDaExecucao);
    entregarMemoriaDaPersona(banco, persona.id, pastaDaExecucao);
    const pastaDaMemoria = join(pastaDaExecucao, "memoria");
    alterar(pastaDaMemoria);
    return Promise.resolve({ execucao_id: `E-${String(persona.id)}`, pastaDaMemoria });
  };

const reprocessar = (banco: DatabaseSync, demanda_id: string, personasQueAtuaram: number[], executar: Executar) =>
  reprocessarMemoriasDaDemanda(banco, { demanda_id, personasQueAtuaram, relogio: relogioFixo(DEPOIS), executar });

const pendentesDa = (banco: DatabaseSync, personaId: number) =>
  listarEntradasDaPersona(banco, personaId).filter((entrada) => entrada.reprocessamento_id === undefined);

const versoesDe = (banco: DatabaseSync, arquivo: string) =>
  lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, arquivo).map(({ versao, conteudo, origem, referencia }) => ({
    versao,
    conteudo,
    origem,
    referencia,
  }));

test("CA-10: grava uma versão por arquivo criado, alterado ou apagado, com a origem e a demanda, e incorpora as entradas", async () => {
  const banco = bancoEmMemoria();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "# Testes", ANTES);
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "estilo.md", "# Estilo", ANTES);
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "obsoleto.md", "# Velho", ANTES);
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "pendentes.md", "# Meu", ANTES);
  for (const texto of ["a", "b", "c"]) registrarPendente(banco, DESENVOLVIMENTO, "I-7", texto);

  await reprocessar(
    banco,
    "I-7",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, (pasta) => {
      writeFileSync(join(pasta, "testes.md"), "# Testes\n- rode a fitness");
      writeFileSync(join(pasta, "commits.md"), "# Commits");
      rmSync(join(pasta, "obsoleto.md"));
    }),
  );

  assert.deepEqual(versoesDe(banco, "testes.md").at(-1), {
    versao: 2,
    conteudo: "# Testes\n- rode a fitness",
    origem: "reprocessamento",
    referencia: "I-7",
  });
  assert.deepEqual(versoesDe(banco, "commits.md"), [
    { versao: 1, conteudo: "# Commits", origem: "reprocessamento", referencia: "I-7" },
  ]);
  assert.deepEqual(versoesDe(banco, "obsoleto.md").at(-1), {
    versao: 2,
    conteudo: undefined,
    origem: "reprocessamento",
    referencia: "I-7",
  });
  assert.equal(versoesDe(banco, "estilo.md").length, 1);
  assert.equal(versoesDe(banco, "pendentes.md").length, 1);
  assert.deepEqual(
    listarMemoriaDaPersona(banco, DESENVOLVIMENTO).map(({ arquivo }) => arquivo),
    ["commits.md", "estilo.md", "pendentes.md", "testes.md"],
  );
  assert.deepEqual(pendentesDa(banco, DESENVOLVIMENTO), []);
  assert.deepEqual(
    listarEntradasDaPersona(banco, DESENVOLVIMENTO).map((entrada) => entrada.reprocessamento_id),
    [1, 1, 1],
  );
  assert.deepEqual(listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO), [
    { id: 1, persona_id: DESENVOLVIMENTO, demanda_id: "I-7", execucao_id: "E-1", resultado: "sucesso", em: DEPOIS },
  ]);
  banco.close();
});

test("CA-11: só roda a persona que atuou na demanda e tem entradas pendentes", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, 3, "I-7", "de quem não atuou");
  const rodadas: number[] = [];

  await reprocessar(banco, "I-7", [REVISAO, REVISAO], (persona) => {
    rodadas.push(persona.id);
    return Promise.resolve({ falha: "não deveria rodar" });
  });

  assert.deepEqual(rodadas, []);
  assert.deepEqual(listarReprocessamentosDaPersona(banco, REVISAO), []);
  assert.equal(pendentesDa(banco, 3).length, 1);
  banco.close();
});

test("CA-12: a falha da execução registra o motivo, a demanda e a execução, e as entradas seguem pendentes", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");

  await reprocessar(banco, "I-7", [DESENVOLVIMENTO], () =>
    Promise.resolve({ execucao_id: "E-9", falha: "o agente passou do tempo" }),
  );

  assert.deepEqual(listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO), [
    {
      id: 1,
      persona_id: DESENVOLVIMENTO,
      demanda_id: "I-7",
      execucao_id: "E-9",
      resultado: "falha",
      motivo: "o agente passou do tempo",
      em: DEPOIS,
    },
  ]);
  assert.equal(pendentesDa(banco, DESENVOLVIMENTO).length, 1);
  banco.close();
});

test("CA-12: a execução que lança erro é falha sem execução, e a falha de uma persona não impede a outra", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");
  registrarPendente(banco, REVISAO, "I-7", "b");
  const revisaAMemoria = personaQueAltera(banco, (pasta) => {
    writeFileSync(join(pasta, "revisao.md"), "# Revisão");
  });

  await reprocessar(banco, "I-7", [DESENVOLVIMENTO, REVISAO], (persona) =>
    persona.id === DESENVOLVIMENTO ? Promise.reject(new Error("o serviço está parando")) : revisaAMemoria(persona),
  );

  const [falha] = listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO);
  assert.deepEqual(
    [falha?.resultado, falha?.motivo, falha?.execucao_id],
    ["falha", "o serviço está parando", undefined],
  );
  assert.equal(pendentesDa(banco, DESENVOLVIMENTO).length, 1);
  assert.equal(listarReprocessamentosDaPersona(banco, REVISAO)[0]?.resultado, "sucesso");
  assert.deepEqual(pendentesDa(banco, REVISAO), []);
  banco.close();
});

test("CA-13: o nome de arquivo inválido falha o reprocessamento inteiro, sem versão e com as entradas pendentes", async () => {
  const banco = bancoEmMemoria();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "# Testes", ANTES);
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");

  await reprocessar(
    banco,
    "I-7",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, (pasta) => {
      writeFileSync(join(pasta, "testes.md"), "# Testes alterado");
      writeFileSync(join(pasta, "Notas Gerais.md"), "# Notas");
    }),
  );

  const [falha] = listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO);
  assert.equal(falha?.resultado, "falha");
  assert.match(falha.motivo ?? "", /"Notas Gerais\.md"/);
  assert.equal(falha.execucao_id, "E-1");
  assert.equal(versoesDe(banco, "testes.md").length, 1);
  assert.equal(pendentesDa(banco, DESENVOLVIMENTO).length, 1);
  banco.close();
});

const PULAR_SYMLINK_DE_ARQUIVO_NO_WINDOWS =
  process.platform === "win32" && "links simbólicos de arquivo exigem Modo de Desenvolvedor ou privilégio no Windows";

test(
  "o symlink na pasta da memória falha o reprocessamento inteiro, sem versão e com as entradas pendentes",
  { skip: PULAR_SYMLINK_DE_ARQUIVO_NO_WINDOWS },
  async () => {
    const banco = bancoEmMemoria();
    registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");
    const pastaDoAlvo = mkdtempSync(join(tmpdir(), "alvo-"));
    pastas.push(pastaDoAlvo);
    const arquivoForaDaPasta = join(pastaDoAlvo, "segredo.md");
    writeFileSync(arquivoForaDaPasta, "# conteúdo do host");

    await reprocessar(
      banco,
      "I-7",
      [DESENVOLVIMENTO],
      personaQueAltera(banco, (pasta) => {
        symlinkSync(arquivoForaDaPasta, join(pasta, "vazado.md"));
      }),
    );

    const [falha] = listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO);
    assert.equal(falha?.resultado, "falha");
    assert.match(falha.motivo ?? "", /"vazado\.md"/);
    assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
    assert.equal(pendentesDa(banco, DESENVOLVIMENTO).length, 1);
    banco.close();
  },
);

test("a pasta da memória trocada por symlink para um diretório falha o reprocessamento, sem versão e com a entrada pendente", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");
  const pastaDoAlvo = mkdtempSync(join(tmpdir(), "alvo-"));
  pastas.push(pastaDoAlvo);
  writeFileSync(join(pastaDoAlvo, "notas.md"), "# conteúdo do host");

  await reprocessar(
    banco,
    "I-7",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, (pasta) => {
      rmSync(pasta, { recursive: true });
      symlinkSync(pastaDoAlvo, pasta, "junction");
    }),
  );

  const [falha] = listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO);
  assert.equal(falha?.resultado, "falha");
  assert.match(falha.motivo ?? "", /pasta da memória .*memoria/);
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  assert.equal(pendentesDa(banco, DESENVOLVIMENTO).length, 1);
  banco.close();
});

test("o arquivo vazio é recusado como o nome inválido: nada é gravado", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");

  await reprocessar(
    banco,
    "I-7",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, (pasta) => {
      writeFileSync(join(pasta, "vazio.md"), "");
    }),
  );

  assert.equal(listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO)[0]?.resultado, "falha");
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  assert.equal(pendentesDa(banco, DESENVOLVIMENTO).length, 1);
  banco.close();
});

test("CA-14: depois da falha, o reprocessamento da demanda seguinte incorpora as entradas das duas demandas", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "da primeira");
  await reprocessar(banco, "I-7", [DESENVOLVIMENTO], () => Promise.resolve({ falha: "caiu" }));
  registrarPendente(banco, DESENVOLVIMENTO, "I-8", "da segunda");

  await reprocessar(
    banco,
    "I-8",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, (pasta) => {
      writeFileSync(join(pasta, "geral.md"), "# Geral");
    }),
  );

  assert.deepEqual(pendentesDa(banco, DESENVOLVIMENTO), []);
  assert.deepEqual(
    listarEntradasDaPersona(banco, DESENVOLVIMENTO).map((entrada) => [entrada.demanda_id, entrada.reprocessamento_id]),
    [
      ["I-7", 2],
      ["I-8", 2],
    ],
  );
  assert.deepEqual(
    listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO).map(({ demanda_id, resultado }) => [demanda_id, resultado]),
    [
      ["I-7", "falha"],
      ["I-8", "sucesso"],
    ],
  );
  assert.deepEqual(versoesDe(banco, "geral.md"), [
    { versao: 1, conteudo: "# Geral", origem: "reprocessamento", referencia: "I-8" },
  ]);
  banco.close();
});
