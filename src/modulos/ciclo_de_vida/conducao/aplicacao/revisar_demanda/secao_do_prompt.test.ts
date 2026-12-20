import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgregadoDemanda, TicketDemanda } from "../../../processo/publico.ts";
import type { AnexoNoDisco, ContextoDoPrompt } from "../prompt/contexto_do_prompt.ts";
import { secaoRevisoesIntegraisAnteriores } from "./secao_do_prompt.ts";

const COMMIT_A = "a".repeat(40);
const COMMIT_B = "b".repeat(40);
const INICIO = "0".repeat(40);

const arquivo = (caminho: string, extra: object = {}) => ({
  caminho,
  status: "M",
  adicionadas: 3,
  removidas: 1,
  previsto: null,
  ...extra,
});
const arquivosAlterados = (ticket_id: number, base: string, head: string, arquivos: object[]) => ({
  ticket_id,
  tipo: "arquivos_alterados",
  autor: { tipo: "fabriquinha" },
  dados: { base, head, arquivos, previstosNaoTocados: [] },
});
const evidenciaDoAgente = (ticket_id: number, tipo: string, dados: object = {}) => ({
  ticket_id,
  tipo,
  autor: { tipo: "agente" },
  dados,
});

const DEFEITOS = [
  { id: "D-1", descricao: "o parar() deixa o processo", caso_concreto: "src/a.ts:10 devolve 500", criterio: "CA-2" },
  { id: "D-2", descricao: "a fila perde o item", caso_concreto: "fila.enfileirar('x') some" },
];

const reprovada = (ticket_id: number) => ({
  ticket_id,
  gate: "gate_revisao_demanda",
  resultado: "reprovado",
  motivo: "m",
  defeitos: DEFEITOS,
});

interface Cenario {
  anterior?: boolean;
  diff?: object[] | null;
  evidenciasDaAnterior?: object[];
  arquivosAnteriores?: object[];
  anexos?: Partial<AnexoNoDisco>[];
  problemas?: object[];
}

function contexto({
  anterior = true,
  diff = [arquivo("src/a.ts"), arquivo("docs/b.md", { status: "A", adicionadas: null, removidas: null })],
  evidenciasDaAnterior = [evidenciaDoAgente(3, "analise_seguranca", { achados: [{ severidade: "baixa" }] })],
  arquivosAnteriores = [arquivo("src/a.ts"), arquivo("src/b.ts"), arquivo("src/c.ts"), arquivo("src/d.ts")],
  anexos = [],
  problemas = [],
}: Cenario = {}): ContextoDoPrompt {
  const atual = anterior ? 6 : 3;
  const evidencias = [
    ...(anterior ? [arquivosAlterados(3, INICIO, COMMIT_A, arquivosAnteriores), ...evidenciasDaAnterior] : []),
    ...(diff === null ? [] : [arquivosAlterados(atual, anterior ? COMMIT_A : INICIO, COMMIT_B, diff)]),
  ];
  const ag = {
    demanda: { id: "I-1" },
    tickets: [
      { ticket_id: 3, etapa: "revisar_demanda" },
      { ticket_id: 5, etapa: "implementar", rodada_id: 2 },
      { ticket_id: 6, etapa: "revisar_demanda" },
    ],
    decisoes: anterior ? [reprovada(3)] : [],
    evidencias,
    problemas,
  } as unknown as AgregadoDemanda;
  return {
    ag,
    ticket: { ticket_id: atual, etapa: "revisar_demanda" } as TicketDemanda,
    anexos: anexos as AnexoNoDisco[],
  } as unknown as ContextoDoPrompt;
}

test("CA-1: sem revisão anterior a seção informa o modo completo e o commit revisado", () => {
  const texto = secaoRevisoesIntegraisAnteriores(contexto({ anterior: false, diff: [arquivo("src/a.ts")] }));
  assert.match(texto, /^## Revisões integrais anteriores/);
  assert.match(texto, /Modo desta revisão: \*\*completo\*\* \(primeira revisão integral da demanda\)/);
  assert.match(texto, new RegExp(`Commit revisado agora: \`${COMMIT_B}\``));
  assert.match(texto, /Não há revisão integral anterior/);
  assert.doesNotMatch(texto, /D-1/);
});

const problema = (m: object = {}) => ({
  demanda_id: "I-1",
  numero: 1,
  origem: "fabriquinha",
  passo: "check_final",
  descricao: "O check windows falhou no PR https://h/pr/7.",
  registrado_em: "2026-01-01T00:00:00.000Z",
  ticket_id: 3,
  ...m,
});

test("o problema do encerramento que abriu este ticket aparece antes das revisões, com a origem, o passo e a descrição", () => {
  const texto = secaoRevisoesIntegraisAnteriores(
    contexto({ anterior: false, diff: [arquivo("src/a.ts")], problemas: [problema()] }),
  );
  assert.match(
    texto,
    /^## Problema registrado no encerramento\n\nOrigem: Fabriquinha\. Passo do encerramento: check final\./,
  );
  assert.match(texto, /Registrado em 2026-01-01T00:00:00\.000Z\.\n\nO check windows falhou no PR https:\/\/h\/pr\/7\./);
  assert.match(
    texto,
    /reprove com um plano corretivo \(`--plano`\); se não é \(pipeline instável, por exemplo\), aprove/,
  );
  assert.ok(texto.indexOf("## Problema registrado") < texto.indexOf("## Revisões integrais anteriores"));
});

test("origem e passo de cada problema saem com o nome que o Auditor lê, e o problema de outro ticket não entra", () => {
  const doAuditor = secaoRevisoesIntegraisAnteriores(
    contexto({ anterior: false, problemas: [problema({ origem: "auditor", passo: "manual" })] }),
  );
  assert.match(doAuditor, /Origem: Auditor\. Passo do encerramento: registrado à mão\./);
  const externo = secaoRevisoesIntegraisAnteriores(
    contexto({ anterior: false, problemas: [problema({ origem: "externo", passo: "integracao" })] }),
  );
  assert.match(externo, /Origem: ferramenta externa\. Passo do encerramento: integração\./);
  const limpeza = secaoRevisoesIntegraisAnteriores(
    contexto({ anterior: false, problemas: [problema({ passo: "limpeza" })] }),
  );
  assert.match(limpeza, /Passo do encerramento: limpeza\./);
  const deOutroTicket = secaoRevisoesIntegraisAnteriores(
    contexto({ anterior: false, problemas: [problema({ ticket_id: 9 })] }),
  );
  assert.doesNotMatch(deOutroTicket, /Problema registrado no encerramento/);
});

test("CA-2: a seção incremental traz defeitos, commit A, diff de A a B e evidências aceitas com os anexos", () => {
  const texto = secaoRevisoesIntegraisAnteriores(
    contexto({
      evidenciasDaAnterior: [
        evidenciaDoAgente(3, "comprovacao_criterios"),
        evidenciaDoAgente(3, "testes_estresse"),
        evidenciaDoAgente(3, "analise_seguranca", { achados: [{ severidade: "media" }] }),
        { ticket_id: 3, tipo: "matriz_fitness", autor: { tipo: "fabriquinha" }, dados: {} },
      ],
      anexos: [
        { ticket_id: 3, tipo: "comprovacao_criterios", caminho: "/anexos/prova.txt" },
        { ticket_id: 3, tipo: "comprovacao_criterios", caminho: "/anexos/prova2.txt" },
        { ticket_id: 3, tipo: "matriz_fitness", caminho: "/anexos/matriz.log" },
        { ticket_id: 6, tipo: "comprovacao_criterios", caminho: "/anexos/outro.txt" },
      ],
    }),
  );
  assert.match(texto, /Modo desta revisão: \*\*incremental\*\*\. A Fabriquinha decidiu/);
  assert.match(texto, new RegExp(`Revisão anterior: I-1\\.T3, reprovada; commit que ela revisou: \`${COMMIT_A}\``));
  assert.match(texto, new RegExp(`Commit revisado agora: \`${COMMIT_B}\``));
  assert.match(texto, /- D-1 \(CA-2\): o parar\(\) deixa o processo\n {2}- Caso concreto: src\/a\.ts:10 devolve 500/);
  assert.match(texto, /- D-2: a fila perde o item\n {2}- Caso concreto: fila\.enfileirar\('x'\) some/);
  assert.match(texto, /--conferencia <json\|->/);
  assert.match(texto, /- `src\/a\.ts` \(M, \+3 −1\)\n- `docs\/b\.md` \(A, binário\)/);
  assert.match(texto, /- `comprovacao_criterios`: `\/anexos\/prova\.txt`, `\/anexos\/prova2\.txt`/);
  assert.match(texto, /- `testes_estresse`: \(sem anexos\)/);
  assert.match(texto, /- `analise_seguranca`: \(sem anexos\)/);
  assert.doesNotMatch(texto, /matriz\.log|outro\.txt|`matriz_fitness`/);
  assert.match(texto, /Revisão incremental\. Faça só isto:/);
  assert.match(texto, /Revise a fundo o diff .* incluindo quem chama o que mudou/);
});

test("CA-8: o diff que não toca os caminhos do estresse manda reaproveitar a evidência, citando ticket e commit A", () => {
  const texto = secaoRevisoesIntegraisAnteriores(contexto());
  assert.match(texto, /não rode o estresse\. Reaproveite a evidência `testes_estresse` de I-1\.T3/);
  assert.match(texto, new RegExp(`cite o ticket I-1\\.T3 e o commit \`${COMMIT_A}\``));
  assert.match(texto, new RegExp(`citando em \`comoVerificado\` o ticket I-1\\.T3 e o commit \`${COMMIT_A}\``));
});

test("CA-8: o diff que toca os caminhos do estresse manda rodar o estresse", () => {
  const texto = secaoRevisoesIntegraisAnteriores(contexto({ diff: [arquivo("src/server/system/montagem.ts")] }));
  assert.match(texto, /toca caminhos que disparam o estresse no modo da etapa: rode o estresse/);
  assert.doesNotMatch(texto, /Reaproveite a evidência `testes_estresse`/);
});

test("CA-3: correção que toca mais da metade dos arquivos da demanda traz o modo completo e os defeitos", () => {
  const texto = secaoRevisoesIntegraisAnteriores(
    contexto({ diff: [arquivo("src/a.ts"), arquivo("src/b.ts"), arquivo("src/c.ts")] }),
  );
  assert.match(texto, /Modo desta revisão: \*\*completo\*\* \(correção grande\)/);
  assert.match(texto, /Faça a revisão completa do modo da etapa e, além dela, confira cada defeito/);
  assert.match(texto, /- D-1 \(CA-2\)/);
  assert.doesNotMatch(texto, /Revisão incremental/);
});

for (const severidade of ["alta", "critica"]) {
  test(`CA-4: análise de segurança com achado ${severidade} na revisão anterior traz o modo completo`, () => {
    const texto = secaoRevisoesIntegraisAnteriores(
      contexto({
        evidenciasDaAnterior: [evidenciaDoAgente(3, "analise_seguranca", { achados: [{ severidade }] })],
      }),
    );
    assert.match(
      texto,
      /Modo desta revisão: \*\*completo\*\* \(achado de segurança alto ou crítico na revisão anterior\)/,
    );
  });
}

test("o modo incremental sem análise de segurança na revisão anterior segue a regra da metade", () => {
  const texto = secaoRevisoesIntegraisAnteriores(contexto({ evidenciasDaAnterior: [] }));
  assert.match(texto, /\*\*incremental\*\*/);
  assert.match(
    texto,
    /Evidências que a revisão anterior \(I-1\.T3\) teve aceitas, com o caminho dos anexos:\n\n\(nenhuma\)/,
  );
});

test("a união dos diffs de todas as revisões é o conjunto de arquivos da demanda", () => {
  const ctx = contexto({ arquivosAnteriores: [arquivo("src/a.ts")], diff: [arquivo("src/a.ts"), arquivo("src/b.ts")] });
  assert.match(secaoRevisoesIntegraisAnteriores(ctx), /\(correção grande\)/);
  const ctxMaior = contexto({
    arquivosAnteriores: [arquivo("src/a.ts"), arquivo("src/c.ts")],
    diff: [arquivo("src/b.ts")],
  });
  assert.match(secaoRevisoesIntegraisAnteriores(ctxMaior), /\*\*incremental\*\*/);
});

test("revisão anterior sem commit registrado traz o modo completo e o commit como não registrado", () => {
  const ctx = contexto();
  ctx.ag.evidencias = ctx.ag.evidencias.filter((e) => e.ticket_id !== 3 || e.tipo !== "arquivos_alterados");
  const texto = secaoRevisoesIntegraisAnteriores(ctx);
  assert.match(texto, /\*\*completo\*\* \(a revisão anterior não registrou o commit revisado\)/);
  assert.match(texto, /commit que ela revisou: `\(não registrado\)`/);
});

test("sem o diff registrado a seção diz que não há arquivos nem commit", () => {
  const texto = secaoRevisoesIntegraisAnteriores(contexto({ diff: null, arquivosAnteriores: [arquivo("src/a.ts")] }));
  assert.match(texto, /Commit revisado agora: `\(não registrado\)`/);
  assert.match(texto, /Arquivos alterados do commit revisado anterior até este:\n\n\(nenhum\)/);
});

test("reprovação sem defeitos gravados lista nenhum defeito", () => {
  const ctx = contexto();
  ctx.ag.decisoes = [{ ...reprovada(3), defeitos: undefined }] as unknown as typeof ctx.ag.decisoes;
  assert.match(secaoRevisoesIntegraisAnteriores(ctx), /para você conferir um a um:\n\n\(nenhum\)/);
});
