import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import {
  AmbienteFalso,
  espiarProcessosForaDoAmbiente,
  gestaoQueSoUsa,
  ligarGestaoDeAmbientesNosModulos,
} from "../../apoio-testes/falsos/ambiente_falso.ts";
import { despachoDasEtapas } from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { Projeto } from "../../src/modulos/demandas/publico.ts";
import { abrirPortao, agente, demandaEmExecucao, encerrar, pi, rodadaDe, revisar } from "../apoio-execucao.ts";
import { caminhoDaWorktreeRodada } from "../../apoio-testes/repositorio_de_teste.ts";
import { base, ciclo, criarCenario, demanda } from "../apoio.ts";
import { ghFalso, instalarSonarFalso } from "../falsos.ts";
import { gravarProjeto } from "../../apoio-testes/demandas_de_teste.ts";
import { montarDemandasDoBanco } from "../../src/server/system/banco_da_fabriquinha.ts";
import { plataformaDoSistema } from "../../src/shared/infra/plataforma/plataforma.ts";

ghFalso(base);
await instalarSonarFalso(join(base, "bin"));

/** O despacho que fecha o ticket com as Verificações de verdade, e não com as injetadas dos outros testes. */
const despachoComVerificacoesReais = despachoDasEtapas({
  implementacao: { opcoesSonar: { limiteMs: 60_000, intervaloMs: 1 } },
});

test("CA-4: git da worktree, Preparação, Verificações e pi de cada ticket da rodada passam pelo Ambiente", async (t) => {
  const ambiente = new AmbienteFalso();
  ligarGestaoDeAmbientesNosModulos(gestaoQueSoUsa(ambiente));
  const espiao = espiarProcessosForaDoAmbiente();
  t.after(() => {
    espiao.parar();
    ligarGestaoDeAmbientesNosModulos();
  });

  const c = criarCenario(t);
  const projetoDoCenario = montarDemandasDoBanco(c.banco).projeto(c.projeto);
  gravarProjeto(
    c.banco,
    Projeto.parse({
      ...projetoDoCenario,
      verificacoes: {
        preparacao: ["echo marca-preparacao"],
        fitness: [{ nome: "f", comando: "echo marca-fitness", descricao: "d" }],
        linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "echo marca-teste" }],
      },
    }),
  );
  const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
  abrirPortao();
  pi.roteirizar([{ agente, uso: null }]);
  await ciclo(c, despachoComVerificacoesReais);
  assert.equal(rodadaDe(c, id, 1)?.estado, "revisar_rodada");
  await revisar(c, id, { resultado: "aprovado" });
  await encerrar(c, id);

  const rodada = caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 });
  const comandosNaRodada = ambiente.registro.filter((r) => r.comando.cwd === rodada);
  const gitNaRodada = (subcomando: string) =>
    ambiente.registro.some(
      ({ comando: { programa, argumentos } }) =>
        programa === "git" && argumentos[argumentos.indexOf("-C") + 1] === rodada && argumentos.includes(subcomando),
    );
  const shellNaRodada = (linhaDeComando: string) =>
    comandosNaRodada.some(
      ({ via, comando }) => via === "executar" && comando.noShell && comando.programa === linhaDeComando,
    );

  for (const subcomando of ["commit", "status", "merge", "ls-files"]) assert.ok(gitNaRodada(subcomando), subcomando);
  assert.ok(shellNaRodada("echo marca-preparacao"), "preparação");
  assert.ok(shellNaRodada("echo marca-teste"), "execucao_testes");
  assert.ok(shellNaRodada("echo marca-fitness"), "matriz_fitness");
  const ticketsDaRodada = demanda(c, id).tickets.filter((x) => x.rodada_id === 1);
  assert.deepEqual(
    ticketsDaRodada.map((x) => x.etapa),
    ["implementar", "revisar_rodada", "encerrar_rodada"],
  );
  assert.equal(comandosNaRodada.filter((r) => r.via === "lancar").length, ticketsDaRodada.length);

  assert.ok(
    espiao.chamadas.some((x) => x.programa === "sonar-scanner"),
    "o espião vê o sonar-scanner",
  );
  const pastaDasWorktrees = join(c.raiz, "worktrees");
  const diretasDoEspaco = espiao.chamadas.filter(
    ({ programa, argumentos, cwd }) =>
      programa !== "sonar-scanner" &&
      (programa === plataformaDoSistema().comandoDoShell("").programa ||
        argumentos.includes("rpc") ||
        [cwd, ...argumentos].some((valor) => valor?.startsWith(pastaDasWorktrees))),
  );
  assert.deepEqual(diretasDoEspaco, []);
});
