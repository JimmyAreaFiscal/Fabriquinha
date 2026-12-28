/**
 * A entrega da memória da persona: a pasta `memoria/` com a versão atual de cada arquivo, o índice, a pasta que não
 * existe sem memória, o `pendentes.md` com as entradas pendentes, a restrição à persona da execução e o descarte do que o agente alterou.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { entregarMemoriaDaPersona } from "./entrega_da_memoria.ts";
import { registrarEntradaDaMemoria } from "./registro_de_entradas.ts";
import { inserirVersaoDaMemoria } from "../armazenamento/memoria.ts";
import { editarArquivoDaMemoria, reverterArquivoDaMemoria } from "./memoria_da_persona.ts";

const DESENVOLVIMENTO = 1;
const REVISAO = 2;
const T = "2026-10-01T12:00:00.000Z";
const pastas: string[] = [];
after(() => {
  for (const pasta of pastas) rmSync(pasta, { recursive: true, force: true });
});
const gravarArquivoDeTemaAntigo = (
  banco: DatabaseSync,
  persona_id: number,
  arquivo: string,
  conteudo?: string,
): void => {
  inserirVersaoDaMemoria(banco, {
    persona_id,
    arquivo,
    ...(conteudo === undefined ? {} : { conteudo }),
    origem: "usuario",
    em: T,
  });
};
const novaPastaDaExecucao = (): string => {
  const pasta = mkdtempSync(join(tmpdir(), "entrega-memoria-"));
  pastas.push(pasta);
  return pasta;
};
const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};

test("entrega a versão atual de cada arquivo e devolve o nome e o conteúdo inteiro de cada um", () => {
  const banco = bancoEmMemoria();
  const pasta = novaPastaDaExecucao();
  gravarArquivoDeTemaAntigo(banco, DESENVOLVIMENTO, "testes.md", "\n  \n# Testes\n- uma regra");
  gravarArquivoDeTemaAntigo(banco, DESENVOLVIMENTO, "estilo.md", "# Estilo");
  gravarArquivoDeTemaAntigo(banco, DESENVOLVIMENTO, "branco.md", " \n ");
  gravarArquivoDeTemaAntigo(banco, DESENVOLVIMENTO, "estilo.md", "# Estilo v2");
  const indice = entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, pasta);
  assert.deepEqual(
    indice.toSorted((a, b) => a.nome.localeCompare(b.nome)),
    [
      { nome: "branco.md", conteudo: " \n " },
      { nome: "estilo.md", conteudo: "# Estilo v2" },
      { nome: "testes.md", conteudo: "\n  \n# Testes\n- uma regra" },
    ],
  );
  assert.equal(readFileSync(join(pasta, "memoria", "testes.md"), "utf8"), "\n  \n# Testes\n- uma regra");
  assert.equal(readFileSync(join(pasta, "memoria", "estilo.md"), "utf8"), "# Estilo v2");
});

test("CA-12: o memoria.md atual com uma seção acima de 2.000 caracteres vai inteiro na entrega", () => {
  const banco = bancoEmMemoria();
  const acimaDoLimite = `## Erros a evitar\n${"a".repeat(3000)}`;
  gravarArquivoDeTemaAntigo(banco, DESENVOLVIMENTO, "memoria.md", acimaDoLimite);
  const indice = entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, novaPastaDaExecucao());
  assert.deepEqual(indice, [{ nome: "memoria.md", conteudo: acimaDoLimite }]);
});

test("sem arquivos, sem pasta memoria e sem índice; a persona sem memória não recebe a de outra", () => {
  const banco = bancoEmMemoria();
  gravarArquivoDeTemaAntigo(banco, DESENVOLVIMENTO, "testes.md", "# Testes");
  const pasta = novaPastaDaExecucao();
  assert.deepEqual(entregarMemoriaDaPersona(banco, REVISAO, pasta), []);
  assert.deepEqual(readdirSync(pasta), []);
});

test("o arquivo apagado some da entrega e a pasta que sobrou da execução anterior é removida", () => {
  const banco = bancoEmMemoria();
  const pasta = novaPastaDaExecucao();
  gravarArquivoDeTemaAntigo(banco, DESENVOLVIMENTO, "testes.md", "# Testes");
  entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, pasta);
  gravarArquivoDeTemaAntigo(banco, DESENVOLVIMENTO, "testes.md");
  assert.deepEqual(entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, pasta), []);
  assert.equal(existsSync(join(pasta, "memoria")), false);
});

test("o que o agente alterou na pasta é descartado, e a reversão chega na entrega seguinte", () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "# Testes", T);
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "# Testes v2", T);
  const primeira = novaPastaDaExecucao();
  entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, primeira);
  writeFileSync(join(primeira, "memoria", "memoria.md"), "adulterado pelo agente");
  writeFileSync(join(primeira, "memoria", "novo.md"), "criado pelo agente");
  entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, primeira);
  assert.equal(readFileSync(join(primeira, "memoria", "memoria.md"), "utf8"), "# Testes v2");
  assert.deepEqual(readdirSync(join(primeira, "memoria")), ["memoria.md"]);
  reverterArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", 1, T);
  entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, primeira);
  assert.equal(readFileSync(join(primeira, "memoria", "memoria.md"), "utf8"), "# Testes");
});

test("CA-8: as entradas pendentes vão em pendentes.md, listado no índice; as incorporadas e as de outra persona ficam de fora", () => {
  const banco = bancoEmMemoria();
  gravarArquivoDeTemaAntigo(banco, DESENVOLVIMENTO, "testes.md", "# Testes");
  const nova = { fonte: "reprovacao_gate", demanda_id: "I-7", em: T } as const;
  registrarEntradaDaMemoria(banco, {
    ...nova,
    persona_id: DESENVOLVIMENTO,
    texto: "faltou teste de borda",
    rodada_id: 1,
  });
  registrarEntradaDaMemoria(banco, {
    persona_id: DESENVOLVIMENTO,
    fonte: "reprovacao_tecnica",
    demanda_id: "I-7",
    rodada_id: 1,
    ticket_id: 3,
    texto: "testes falharam",
    em: T,
  });
  registrarEntradaDaMemoria(banco, { ...nova, persona_id: DESENVOLVIMENTO, texto: "já incorporada" });
  registrarEntradaDaMemoria(banco, { ...nova, persona_id: REVISAO, texto: "da Revisão" });
  banco.exec(
    `INSERT INTO reprocessamento_memoria (persona_id, demanda_id, resultado, em) VALUES (1, 'I-6', 'sucesso', '${T}')`,
  );
  banco.exec("UPDATE entrada_memoria_persona SET reprocessamento_id = 1 WHERE texto = 'já incorporada'");
  const pasta = novaPastaDaExecucao();
  const indice = entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, pasta);
  assert.deepEqual(
    indice.map(({ nome }) => nome),
    ["testes.md", "pendentes.md"],
  );
  assert.equal(
    readFileSync(join(pasta, "memoria", "pendentes.md"), "utf8"),
    "# Entradas pendentes de reprocessamento\n\n- reprovacao_gate em I-7.R1: faltou teste de borda\n- reprovacao_tecnica em I-7.T3: testes falharam\n",
  );
  assert.match(indice[1]?.conteudo ?? "", /^# Entradas pendentes de reprocessamento/);
  assert.deepEqual(
    entregarMemoriaDaPersona(banco, REVISAO, novaPastaDaExecucao()).map(({ nome }) => nome),
    ["pendentes.md"],
  );
});

test("CA-6: com modelo vazio, a memória sem arquivos recebe o memoria.md modelo; a memória com arquivos e a entrega normal não", () => {
  const banco = bancoEmMemoria();
  const pasta = novaPastaDaExecucao();
  assert.deepEqual(entregarMemoriaDaPersona(banco, REVISAO, pasta), []);
  const indice = entregarMemoriaDaPersona(banco, REVISAO, pasta, true);
  const conteudo = readFileSync(join(pasta, "memoria", "memoria.md"), "utf8");
  assert.deepEqual(indice, [{ nome: "memoria.md", conteudo }]);
  assert.match(conteudo, /^# Memória da Revisão/);
  for (const secao of ["## Erros a evitar", "## Estratégias que funcionaram", "## Atalhos e eficiência"]) {
    assert.ok(conteudo.includes(secao), secao);
  }
  editarArquivoDaMemoria(banco, REVISAO, "memoria.md", "# Memória da Revisão\n- [E1] regra", T);
  entregarMemoriaDaPersona(banco, REVISAO, pasta, true);
  assert.equal(readFileSync(join(pasta, "memoria", "memoria.md"), "utf8"), "# Memória da Revisão\n- [E1] regra");
});
