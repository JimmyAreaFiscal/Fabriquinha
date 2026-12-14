/**
 * O reprocessamento da memória no encerramento da demanda: a mudança no `memoria.md` vira uma versão e incorpora as
 * entradas numa transação; toda persona que atuou roda, com ou sem pendentes; a falha da execução e o arquivo alheio
 * não gravam versão nem incorporam entrada.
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
import {
  editarArquivoDaMemoria,
  lerHistoricoDoArquivoDaMemoria,
  listarMemoriaDaPersona,
} from "./memoria_da_persona.ts";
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
    entregarMemoriaDaPersona(banco, persona.id, pastaDaExecucao, true);
    const pastaDaMemoria = join(pastaDaExecucao, "memoria");
    alterar(pastaDaMemoria);
    return Promise.resolve({ execucao_id: `E-${String(persona.id)}`, pastaDaMemoria });
  };

const reprocessar = (banco: DatabaseSync, demanda_id: string, personasQueAtuaram: number[], executar: Executar) =>
  reprocessarMemoriasDaDemanda(banco, { demanda_id, personasQueAtuaram, relogio: relogioFixo(DEPOIS), executar });

const pendentesDa = (banco: DatabaseSync, personaId: number) =>
  listarEntradasDaPersona(banco, personaId).filter((entrada) => entrada.reprocessamento_id === undefined);

const versoesDe = (banco: DatabaseSync, arquivo = "memoria.md") =>
  lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, arquivo).map(({ versao, conteudo, origem, referencia }) => ({
    versao,
    conteudo,
    origem,
    referencia,
  }));

test("grava uma versão do memoria.md com a origem e a demanda, e incorpora as entradas", async () => {
  const banco = bancoEmMemoria();
  for (const texto of ["a", "b", "c"]) registrarPendente(banco, DESENVOLVIMENTO, "I-7", texto);

  await reprocessar(
    banco,
    "I-7",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, (pasta) => {
      writeFileSync(join(pasta, "memoria.md"), "# Memória da Desenvolvimento\n- [E1] rode a fitness");
    }),
  );

  assert.deepEqual(versoesDe(banco), [
    {
      versao: 1,
      conteudo: "# Memória da Desenvolvimento\n- [E1] rode a fitness",
      origem: "reprocessamento",
      referencia: "I-7",
    },
  ]);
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

test("CA-1: o modelo vazio entregue e deixado como está vira a primeira versão do memoria.md, com as três seções", async () => {
  const banco = bancoEmMemoria();

  await reprocessar(
    banco,
    "I-7",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, () => undefined),
  );

  const arquivos = listarMemoriaDaPersona(banco, DESENVOLVIMENTO);
  assert.deepEqual(
    arquivos.map(({ arquivo }) => arquivo),
    ["memoria.md"],
  );
  for (const trecho of [
    "# Memória da Desenvolvimento",
    "## Erros a evitar",
    "## Estratégias que funcionaram",
    "## Atalhos e eficiência",
  ]) {
    assert.ok(arquivos[0]?.conteudo.includes(trecho), trecho);
  }
  banco.close();
});

test("CA-2: a persona que atuou sem nenhuma entrada pendente também é reprocessada", async () => {
  const banco = bancoEmMemoria();
  const rodadas: number[] = [];
  const revisaAMemoria = personaQueAltera(banco, (pasta) => {
    writeFileSync(join(pasta, "memoria.md"), "# Memória da Revisão\n- [S1] regra");
  });

  await reprocessar(banco, "I-7", [REVISAO, REVISAO], (persona) => {
    rodadas.push(persona.id);
    return revisaAMemoria(persona);
  });

  assert.deepEqual(rodadas, [REVISAO]);
  assert.deepEqual(
    listarReprocessamentosDaPersona(banco, REVISAO).map(({ demanda_id, resultado }) => [demanda_id, resultado]),
    [["I-7", "sucesso"]],
  );
  banco.close();
});

test("só roda a persona que atuou na demanda", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, 3, "I-7", "de quem não atuou");
  const rodadas: number[] = [];

  await reprocessar(banco, "I-7", [], (persona) => {
    rodadas.push(persona.id);
    return Promise.resolve({ falha: "não deveria rodar" });
  });

  assert.deepEqual(rodadas, []);
  assert.deepEqual(listarReprocessamentosDaPersona(banco, 3), []);
  assert.equal(pendentesDa(banco, 3).length, 1);
  banco.close();
});

test("sem mudança no memoria.md é sucesso sem versão nova, e as entradas são incorporadas", async () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "# Memória da Desenvolvimento", ANTES);
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");

  await reprocessar(
    banco,
    "I-7",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, () => undefined),
  );

  assert.equal(versoesDe(banco).length, 1);
  assert.equal(listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO)[0]?.resultado, "sucesso");
  assert.deepEqual(pendentesDa(banco, DESENVOLVIMENTO), []);
  banco.close();
});

test("a falha da execução registra o motivo, a demanda e a execução, e as entradas seguem pendentes", async () => {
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

test("a execução que lança erro é falha sem execução, e a falha de uma persona não impede a outra", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");
  registrarPendente(banco, REVISAO, "I-7", "b");
  const revisaAMemoria = personaQueAltera(banco, (pasta) => {
    writeFileSync(join(pasta, "memoria.md"), "# Revisão");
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

test("CA-4: o arquivo a mais na pasta falha o reprocessamento citando-o, sem versão e com as entradas pendentes", async () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "# Memória", ANTES);
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");

  await reprocessar(
    banco,
    "I-7",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, (pasta) => {
      writeFileSync(join(pasta, "memoria.md"), "# Memória alterada");
      writeFileSync(join(pasta, "testes.md"), "# Testes");
    }),
  );

  const [falha] = listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO);
  assert.equal(falha?.resultado, "falha");
  assert.match(falha.motivo ?? "", /"testes\.md"/);
  assert.equal(falha.execucao_id, "E-1");
  assert.equal(versoesDe(banco).length, 1);
  assert.equal(pendentesDa(banco, DESENVOLVIMENTO).length, 1);
  banco.close();
});

test("o memoria.md apagado da pasta falha o reprocessamento, sem versão e com as entradas pendentes", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");

  await reprocessar(
    banco,
    "I-7",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, (pasta) => {
      rmSync(join(pasta, "memoria.md"));
    }),
  );

  const [falha] = listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO);
  assert.equal(falha?.resultado, "falha");
  assert.match(falha.motivo ?? "", /memoria\.md/);
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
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
        rmSync(join(pasta, "memoria.md"));
        symlinkSync(arquivoForaDaPasta, join(pasta, "memoria.md"));
      }),
    );

    const [falha] = listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO);
    assert.equal(falha?.resultado, "falha");
    assert.match(falha.motivo ?? "", /memoria\.md/);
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

test("o memoria.md vazio é recusado: nada é gravado", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");

  await reprocessar(
    banco,
    "I-7",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, (pasta) => {
      writeFileSync(join(pasta, "memoria.md"), "");
    }),
  );

  assert.equal(listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO)[0]?.resultado, "falha");
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  assert.equal(pendentesDa(banco, DESENVOLVIMENTO).length, 1);
  banco.close();
});

test("depois da falha, o reprocessamento da demanda seguinte incorpora as entradas das duas demandas", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "da primeira");
  await reprocessar(banco, "I-7", [DESENVOLVIMENTO], () => Promise.resolve({ falha: "caiu" }));
  registrarPendente(banco, DESENVOLVIMENTO, "I-8", "da segunda");

  await reprocessar(
    banco,
    "I-8",
    [DESENVOLVIMENTO],
    personaQueAltera(banco, (pasta) => {
      writeFileSync(join(pasta, "memoria.md"), "# Geral");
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
  assert.deepEqual(versoesDe(banco), [
    { versao: 1, conteudo: "# Geral", origem: "reprocessamento", referencia: "I-8" },
  ]);
  banco.close();
});
