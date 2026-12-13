import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import {
  AUDITOR,
  type Ator,
  Endereco,
  decidirGate,
  esperarPreparacoesDaAprovacao,
  despachoDasEtapas,
  cicloDoDespacho,
  executarAgora,
} from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { Projeto } from "../../src/modulos/demandas/publico.ts";
import {
  comandoQueDormeSegundos,
  comandoQueExecutaScriptEmNode,
} from "../../src/modulos/comandos_de_shell_para_teste.ts";
import { base, type Cenario, criarCenario, demanda, demandaAprovada, esperar, proporPlanoDoAgente } from "../apoio.ts";
import { instalarPiFalso, type PassoPi } from "../../apoio-testes/falsos/pi_falso.ts";
import { montarDemandasDoBanco } from "../../src/server/system/banco_da_fabriquinha.ts";
import { gravarProjeto } from "../../apoio-testes/demandas_de_teste.ts";
import {
  AmbienteComDependencias,
  gestaoQueSoUsa,
  ligarGestaoDeAmbientesNosModulos,
  modulosDoCicloDeTeste,
} from "../../apoio-testes/falsos/ambiente_falso.ts";
import { carregarSessoesDoContexto } from "../../apoio-testes/sessoes_de_teste.ts";
import { liberacaoDasDemandas } from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";

const pi = instalarPiFalso(base);

const decidirPlanejamento = async (banco: DatabaseSync, id: string, entrada: object) => {
  const decidido = await decidirGate(
    modulosDoCicloDeTeste(banco),
    "gate_planejamento",
    Endereco.daDemanda(id),
    entrada,
    AUDITOR,
  );
  await esperarPreparacoesDaAprovacao();
  return decidido;
};

/** O `planejar` da demanda aprovada é o ticket 2 (o 1 é o `demanda`). */
const PLANEJAR = 2;
const agente = (execucao: number): Ator => ({ tipo: "agente", trabalho_id: `execucao-${String(execucao)}` });

/** Plano de `rodadas` rodadas independentes, cada uma com um ticket; o `titulo` distingue as demandas. */
const plano = (id: string, titulo: string, rodadas = 1) => ({
  demanda_id: id,
  criterios: ["CA-1"],
  decisoes: [],
  rodadas: Array.from({ length: rodadas }, (_, i) => ({
    demanda_id: id,
    rodada_id: i + 1,
    titulo: `${titulo} ${String(i + 1)}`,
    e2e: false,
    criterios: ["CA-1"],
    depende: [],
  })),
  tickets: Array.from({ length: rodadas }, (_, i) => ({
    demanda_id: id,
    ticket_id: i + 1,
    rodada_id: i + 1,
    titulo: `${titulo} t${String(i + 1)}`,
    descricao: "d",
  })),
});

const PI_DO_PLANEJAMENTO: PassoPi = { eventos: [{ pausaMs: 300 }] };

/**
 * Um ciclo do agendador inicia (ou retoma) o planejamento autônomo de cada demanda de `ids`; com `planoDe`, o plano é
 * submetido enquanto o pi roda, como o agente o faz, e o pi termina sozinho. Devolve o número da execução de cada uma.
 */
async function ciclaPlanejamentos(c: Cenario, ids: string[], planoDe?: (id: string) => object): Promise<number[]> {
  pi.roteirizar([PI_DO_PLANEJAMENTO]);
  const fins = cicloDoDespacho(
    modulosDoCicloDeTeste(c.banco),
    c.config,
    despachoDasEtapas(),
    liberacaoDasDemandas(c.banco),
  );
  assert.equal(fins.length, ids.length, "o ciclo deveria iniciar só o planejamento de cada demanda");
  await esperar(() => pi.prompts().length === ids.length, "o pi receber o prompt de cada planejamento");
  if (planoDe) for (const id of ids) proporPlanoDoAgente(c.banco, id, planoDe(id), agente(1));
  await Promise.all(fins);
  return ids.map((id) => carregarSessoesDoContexto(c.banco, { demanda_id: id, ticket_id: PLANEJAR }).execucoes.length);
}

const etapasEStatus = (c: Cenario, id: string) => demanda(c, id).tickets.map((t) => [t.etapa, t.estado]);
const semDesenvolvimento = (c: Cenario, id: string) => {
  const ag = demanda(c, id);
  assert.deepEqual(ag.rodadas, []);
  assert.equal(
    ag.tickets.some((t) => t.etapa === "implementar"),
    false,
  );
};

test("CA-SDLC-04: planejamento reprovado e reenviado retoma a mesma sessão, sem desenvolvimento antes da aprovação", async (t) => {
  const c = criarCenario(t);
  pi.roteirizar();
  const id = await demandaAprovada(c);
  const ref = { demanda_id: id, ticket_id: PLANEJAR };
  await ciclaPlanejamentos(c, [id], () => plano(id, "v1"));
  const [sessao] = carregarSessoesDoContexto(c.banco, ref).sessoes;
  assert.equal(carregarSessoesDoContexto(c.banco, ref).sessoes.length, 1);

  assert.equal(demanda(c, id).demanda.estado, "gate_planejamento");
  assert.equal(
    cicloDoDespacho(modulosDoCicloDeTeste(c.banco), c.config, despachoDasEtapas(), liberacaoDasDemandas(c.banco))
      .length,
    0,
  );
  semDesenvolvimento(c, id);

  await decidirPlanejamento(c.banco, id, { resultado: "reprovado", motivo: "faltam critérios na rodada 1" });
  assert.equal(demanda(c, id).demanda.estado, "planejar");
  assert.deepEqual(
    demanda(c, id)
      .decisoes.filter((d) => d.ticket_id === PLANEJAR)
      .map((d) => [d.resultado, d.motivo]),
    [["reprovado", "faltam critérios na rodada 1"]],
  );
  semDesenvolvimento(c, id);
  assert.deepEqual(await ciclaPlanejamentos(c, [id], () => plano(id, "v2")), [2]);

  const estado = carregarSessoesDoContexto(c.banco, ref);
  assert.deepEqual(estado.sessoes, [sessao]);
  assert.deepEqual(
    estado.execucoes.map((e) => e.trabalho_id),
    [sessao?.id, sessao?.id],
  );
  assert.match(pi.prompts().at(-1)?.prompt ?? "", /Motivo: faltam critérios na rodada 1/);
  assert.equal(demanda(c, id).tickets.filter((x) => x.etapa === "planejar").length, 1);
  semDesenvolvimento(c, id);

  await decidirPlanejamento(c.banco, id, { resultado: "aprovado" });
  const ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "em_execucao");
  assert.deepEqual(
    ag.rodadas.map((r) => [r.rodada_id, r.titulo, r.estado]),
    [[1, "v2 1", "implementar"]],
  );
  assert.deepEqual(etapasEStatus(c, id), [
    ["entender_e_desenhar", "concluido"],
    ["planejar", "concluido"],
    ["implementar", "aberto"],
  ]);
});

test("CA-SDLC-05: falha ao preparar a worktree de uma rodada na aprovação do planejamento vai ao log e não desfaz a aprovação", async (t) => {
  const c = criarCenario(t);
  pi.roteirizar();
  const id = await demandaAprovada(c);
  const quebra = join(c.raiz, "quebra");
  const scriptQueFalhaNaRodada2 = join(c.raiz, "falha_na_rodada_2.cjs");
  writeFileSync(
    scriptQueFalhaNaRodada2,
    `const { existsSync } = require("node:fs");\nconst { basename } = require("node:path");\nprocess.exit(existsSync(${JSON.stringify(quebra)}) && basename(process.cwd()) === "2" ? 1 : 0);\n`,
  );
  const { banco, projeto } = c;
  const projetoDoCenario = montarDemandasDoBanco(banco).projeto(projeto);
  gravarProjeto(
    banco,
    Projeto.parse({
      ...projetoDoCenario,
      verificacoes: {
        ...projetoDoCenario.verificacoes,
        preparacao: [comandoQueExecutaScriptEmNode(scriptQueFalhaNaRodada2)],
      },
    }),
  );
  await ciclaPlanejamentos(c, [id], () => plano(id, "r", 2));
  writeFileSync(quebra, "");

  await decidirPlanejamento(banco, id, { resultado: "aprovado", nota: 4 });
  assert.deepEqual(
    demanda(c, id).rodadas.map((r) => [r.rodada_id, r.estado]),
    [
      [1, "implementar"],
      [2, "implementar"],
    ],
  );
  assert.match(
    readFileSync(join(c.raiz, "execucoes", `planejamento-${id}.log`), "utf8"),
    /preparação falhou em .*rodadas[\\/]2/,
  );
});

test("CA-SDLC-06: duas demandas com rodada_id 1 e ticket_id 1 não cruzam leitura, escrita, decisão e evidência; FKs rejeitam referências inválidas", async (t) => {
  const c = criarCenario(t);
  pi.roteirizar();
  const a = await demandaAprovada(c);
  const b = await demandaAprovada(c);
  const tituloDoPlano = new Map([
    [a, "A-v1"],
    [b, "B"],
  ]);
  assert.deepEqual(await ciclaPlanejamentos(c, [a, b], (id) => plano(id, tituloDoPlano.get(id) ?? "")), [1, 1]);

  await decidirPlanejamento(c.banco, a, { resultado: "reprovado", motivo: "refaça" });
  assert.deepEqual(await ciclaPlanejamentos(c, [a], () => plano(a, "A")), [2]);
  await decidirPlanejamento(c.banco, b, { resultado: "aprovado" });
  await decidirPlanejamento(c.banco, a, { resultado: "aprovado" });

  const dono = (id: string) => {
    const ag = demanda(c, id);
    for (const x of [...ag.rodadas, ...ag.tickets, ...ag.decisoes, ...ag.evidencias]) assert.equal(x.demanda_id, id);
    return ag;
  };
  for (const [id, titulo] of [
    [a, "A 1"],
    [b, "B 1"],
  ] as const) {
    const ag = dono(id);
    assert.deepEqual(
      ag.rodadas.map((r) => [r.rodada_id, r.titulo]),
      [[1, titulo]],
    );
    assert.equal(ag.tickets[0]?.ticket_id, 1);
    assert.equal(ag.tickets.find((x) => x.etapa === "implementar")?.titulo, `${titulo.slice(0, -2)} t1`);
  }
  const reprovacoes = (id: string) => dono(id).decisoes.filter((d) => d.resultado === "reprovado").length;
  assert.deepEqual([reprovacoes(a), reprovacoes(b)], [1, 0]);
  assert.deepEqual(
    [a, b].map((id) => Math.min(...dono(id).decisoes.map((d) => d.decisao_id))),
    [1, 1],
  );
  const planos = (id: string) =>
    dono(id)
      .evidencias.filter((e) => e.tipo === "plano")
      .map((e) => (e.dados as { rodadas: { titulo: string }[] }).rodadas[0]?.titulo);
  assert.deepEqual([planos(a), planos(b)], [["A 1"], ["B 1"]]);

  const antesB = demanda(c, b);
  const tA = dono(a).tickets.find((x) => x.etapa === "implementar");
  pi.roteirizar([{ sai: { codigo: 1, stderr: "falha do pi falso" } }]);
  await executarAgora(
    modulosDoCicloDeTeste(c.banco),
    { demanda_id: a, ticket_id: tA?.ticket_id ?? 0 },
    c.config,
    despachoDasEtapas(),
    liberacaoDasDemandas(c.banco),
  );
  assert.equal(dono(a).tickets.find((x) => x.ticket_id === tA?.ticket_id)?.estado, "falhou");
  assert.deepEqual(demanda(c, b), antesB);
  assert.equal(dono(b).tickets.find((x) => x.etapa === "implementar")?.estado, "aberto");

  const agora = "2026-01-01T00:00:00.000Z";
  const recusa = (sql: string, ...args: (string | number)[]) => {
    assert.throws(() => c.banco.prepare(sql).run(...args), /FOREIGN KEY/);
  };
  recusa(
    "INSERT INTO rodada (demanda_id, rodada_id, titulo, estado, estado_alterado_em, e2e, branch) VALUES (?, 1, 'x', 'implementar', '2026-01-01T00:00:00.000Z', 0, 'b')",
    "I-999",
  );
  recusa(
    "INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em, rodada_id) VALUES (?, 99, 'implementar', 'aberto', ?, 7)",
    a,
    agora,
  );
  recusa(
    "INSERT INTO decisao_ticket (demanda_id, ticket_id, decisao_id, gate, resultado, por_tipo, em) VALUES (?, 99, 1, 'gate_demanda', 'aprovado', 'auditor', ?)",
    b,
    agora,
  );
  recusa(
    "INSERT INTO evidencia_demanda (id, demanda_id, ticket_id, tipo, dados, em) VALUES ('x', ?, 99, 'plano', '{}', ?)",
    a,
    agora,
  );
  recusa(
    "INSERT INTO evidencia_demanda (id, demanda_id, rodada_id, tipo, dados, em) VALUES ('y', ?, 5, 'plano', '{}', ?)",
    b,
    agora,
  );
});

test("o planejador recebe o desenho aprovado da demanda, com o HTML anexo num arquivo que ele consegue ler", async (t) => {
  const c = criarCenario(t);
  pi.roteirizar();
  const id = await demandaAprovada(c);
  await ciclaPlanejamentos(c, [id]);
  const prompt = pi.prompts()[0]?.prompt ?? "";
  assert.match(prompt, /## Desenho aprovado[\s\S]*\nr\n[\s\S]*- `src\/a\.ts` \(criar\): porque/);
  const [, html] = /- `d\.html`: `([^`]+)`/.exec(prompt) ?? [];
  assert.equal(readFileSync(html ?? "", "utf8"), "<!doctype html><p>x</p>");
});

/** A instalação que, se rodasse na aprovação, a atrasaria por minutos e a faria falhar. */
const INSTALACAO_DEMORADA_QUE_FALHA = `${comandoQueDormeSegundos(120)}; exit 1`;
const LIMITE_DA_APROVACAO_MS = 10_000;

test("I-313 CA-4: aprovar o planejamento de duas rodadas com o Ambiente pronto não roda a instalação e termina em segundos", async (t) => {
  const c = criarCenario(t);
  pi.roteirizar();
  const { banco, projeto, repo } = c;
  const dependenciasDaImagem = join(c.raiz, "dependencias");
  mkdirSync(join(dependenciasDaImagem, "node_modules"), { recursive: true });
  const arquivosDeDependenciasDaBase = { "package.json": "{}", "package-lock.json": "lock-da-base" };
  for (const [arquivo, conteudo] of Object.entries(arquivosDeDependenciasDaBase)) {
    writeFileSync(join(repo, arquivo), conteudo);
    writeFileSync(join(dependenciasDaImagem, arquivo), conteudo);
  }
  execFileSync("git", ["add", "package.json", "package-lock.json"], { cwd: repo });
  execFileSync("git", ["commit", "-q", "-m", "dependências"], { cwd: repo });
  execFileSync("git", ["push", "-q", "origin", "main"], { cwd: repo });
  ligarGestaoDeAmbientesNosModulos(gestaoQueSoUsa(new AmbienteComDependencias(dependenciasDaImagem)));
  t.after(() => {
    ligarGestaoDeAmbientesNosModulos();
  });
  const projetoDoCenario = montarDemandasDoBanco(banco).projeto(projeto);
  gravarProjeto(
    banco,
    Projeto.parse({
      ...projetoDoCenario,
      verificacoes: { ...projetoDoCenario.verificacoes, instalacao: [INSTALACAO_DEMORADA_QUE_FALHA] },
    }),
  );
  const id = await demandaAprovada(c);
  await ciclaPlanejamentos(c, [id], () => plano(id, "r", 2));

  const inicio = performance.now();
  await decidirPlanejamento(banco, id, { resultado: "aprovado", nota: 4 });
  const duracaoMs = performance.now() - inicio;

  assert.ok(duracaoMs < LIMITE_DA_APROVACAO_MS, `a aprovação levou ${String(Math.round(duracaoMs))} ms`);
  assert.deepEqual(
    demanda(c, id).rodadas.map((r) => [r.rodada_id, r.estado]),
    [
      [1, "implementar"],
      [2, "implementar"],
    ],
  );
  const logDoPlanejamento = readFileSync(join(c.raiz, "execucoes", `planejamento-${id}.log`), "utf8");
  assert.ok(!logDoPlanejamento.includes(INSTALACAO_DEMORADA_QUE_FALHA));
  for (const rodada of ["1", "2"])
    assert.equal(
      readlinkSync(join(c.raiz, "worktrees", projeto, id, "rodadas", rodada, "node_modules")),
      join(dependenciasDaImagem, "node_modules"),
    );
});
