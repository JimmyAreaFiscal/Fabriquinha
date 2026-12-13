// Seção 12 de comparacao-sdlc-implementacao.md, CA-SDLC-13: aprovação do PR da rodada solicitada e integração que falha
// na hospedagem (D06). Cenário pelos serviços e pelo agendador, com banco e git reais numa raiz temporária e o `gh` falso.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { AUDITOR, Endereco, decidirGate } from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { caminhoDaWorktreeDemanda, caminhoDaWorktreeRodada } from "../../apoio-testes/repositorio_de_teste.ts";
import {
  abrirPortao,
  agente,
  agenteDaExecucaoAberta,
  aprovarRodada,
  atual,
  comoAgente,
  demandaEmExecucao,
  despacharComAgente,
  despacho,
  despachoComEsperaCurta,
  encerrar,
  pi,
  revisaoIntegral,
  revisar,
  rodadaDe,
  rodadaEmEncerramento,
  statusDe,
  ticketDe,
} from "../apoio-execucao.ts";
import { base, ciclo, criarCenario, demanda, git } from "../apoio.ts";
import { ghFalso } from "../falsos.ts";
import { modulosDoCicloDeTeste } from "../../apoio-testes/falsos/ambiente_falso.ts";

const gh = ghFalso(base);

test("CA-SDLC-13: integração que falha não conclui a rodada, não grava a aprovação e mantém o gate aberto", async (t) => {
  gh.zerar();
  const c = criarCenario(t);
  const id = await rodadaEmEncerramento(c);
  await encerrar(c, id);
  assert.equal(rodadaDe(c, id, 1)?.estado, "gate_pr");
  const gate = atual(c, id, "encerrar_rodada").ticket_id;
  const antes = demanda(c, id);

  gh.mergeFalha();
  await assert.rejects(
    decidirGate(
      modulosDoCicloDeTeste(c.banco),
      "gate_pr",
      Endereco.daRodada(id, 1),
      { resultado: "aprovado", nota: 5 },
      AUDITOR,
    ),
    /merge rejeitado pela hospedagem/,
  );

  const depois = demanda(c, id);
  assert.equal(rodadaDe(c, id, 1)?.estado, "gate_pr");
  assert.equal(
    depois.tickets.find((x) => x.ticket_id === gate)?.estado,
    antes.tickets.find((x) => x.ticket_id === gate)?.estado,
  );
  assert.deepEqual(depois.decisoes, antes.decisoes, "nenhuma aprovação efetiva gravada");
  assert.equal(gh.prs()[0]?.estado, "aberto");

  assert.equal(atual(c, id, "encerrar_rodada").ticket_id, gate, "o gate segue aberto, sem ticket novo");
});

test("D04: a rodada dependente nasce da ponta da demanda quando começa, já com a predecessora integrada", async (t) => {
  gh.zerar();
  const c = criarCenario(t);
  const id = await demandaEmExecucao(c, [{ tickets: 1 }, { depende: [1], tickets: 1 }]);
  const branchR2 = rodadaDe(c, id, 2)?.branch ?? "";
  // Na aprovação do plano só a independente ganha worktree; a dependente ainda não tem nem branch.
  assert.ok(existsSync(caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 })));
  assert.equal(existsSync(caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 2 })), false);
  assert.equal(git(c.repo, "branch", "--list", branchR2), "");

  abrirPortao();
  pi.roteirizar([{ agente }]);
  await ciclo(c, despacho());
  await revisar(c, id, { resultado: "aprovado" });
  await encerrar(c, id);
  await decidirGate(
    modulosDoCicloDeTeste(c.banco),
    "gate_pr",
    Endereco.daRodada(id, 1),
    { resultado: "aprovado", nota: 5 },
    AUDITOR,
  );
  assert.equal(rodadaDe(c, id, 1)?.estado, "concluida");
  const pontaComR1 = git(c.repo, "rev-parse", `refs/heads/${demanda(c, id).demanda.branch}`);

  abrirPortao();
  pi.roteirizar([{ agente }]);
  await ciclo(c, despacho());
  assert.equal(statusDe(c, ticketDe(c, id, 2)), "concluido");
  // A R2 parte da ponta com a R1: o merge do PR da R1 é ancestral da branch dela (o git falha se não for).
  git(c.repo, "merge-base", "--is-ancestor", pontaComR1, `refs/heads/${branchR2}`);
});

test("I-371 CA-2, CA-6, CA-7: a revisão integral depois da correção é incremental, traz os defeitos e só aprova com a conferência completa", async (t) => {
  gh.zerar();
  const c = criarCenario(t);
  const id = await rodadaEmEncerramento(c);
  await encerrar(c, id);
  await aprovarRodada(c, id, 1);
  const worktreeDaDemanda = caminhoDaWorktreeDemanda(c.raiz, c.projeto, id);
  writeFileSync(join(worktreeDaDemanda, "outro.txt"), "outro\n");
  git(worktreeDaDemanda, "add", "outro.txt");
  git(worktreeDaDemanda, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "outro arquivo da demanda");
  const primeira = await revisaoIntegral(c, id, { motivo: "falta tratar a integração entre as partes" });
  const commitA = demanda(c, id).evidencias.find((e) => e.tipo === "arquivos_alterados" && e.ticket_id === primeira)
    ?.dados as { head: string } | undefined;
  assert.ok(commitA?.head, "a Fabriquinha grava o commit que a primeira revisão revisou");

  pi.roteirizar([{ agente }]);
  await ciclo(c, despacho());
  await revisar(c, id, { resultado: "aprovado" }, 2);
  await encerrar(c, id, 2);
  await aprovarRodada(c, id, 2);

  const decisoesDaRevisaoIntegral = () => demanda(c, id).decisoes.filter((d) => d.gate === "gate_revisao_demanda");
  await despacharComAgente(c, despachoComEsperaCurta(), async () => {
    const prompt = pi.prompts().at(-1)?.prompt ?? "";
    assert.match(prompt, /Modo desta revisão: \*\*incremental\*\*/);
    assert.match(prompt, /- D-1: a integração falha\n {2}- Caso concreto: src\/a\.ts:1 devolve vazio/);
    assert.ok(prompt.includes(`\`${commitA.head}\``), "o prompt cita o commit que a revisão anterior revisou");
    assert.match(prompt, /--conferencia/);

    const revisor =
      demanda(c, id)
        .tickets.filter((x) => x.etapa === "revisar_demanda")
        .at(-1)?.ticket_id ?? 0;
    assert.ok(revisor > primeira);
    comoAgente(c, id, revisor, [
      ["comprovacao_criterios", { criterios: [{ id: "CA-1", atendido: true, arquivos: [] }] }],
      ["testes_estresse", { aplicavel: false, cenarios: [], justificativa: "sem carga" }],
      ["analise_seguranca", { aplicavel: false, ameacas: [], achados: [], justificativa: "sem superfície" }],
    ]);
    const decidir = (decisao: object) =>
      decidirGate(
        modulosDoCicloDeTeste(c.banco),
        "gate_revisao_demanda",
        Endereco.daDemanda(id),
        decisao,
        agenteDaExecucaoAberta(c, { demanda_id: id, ticket_id: revisor }),
      );
    const conferenciaDeD1 = (situacao: "corrigido" | "persiste") => [
      { id: "D-1", situacao, como_conferido: "reexecutei o caso concreto" },
    ];

    await assert.rejects(decidir({ resultado: "aprovado" }), /a conferência não cita D-1/);
    await assert.rejects(
      decidir({ resultado: "aprovado", conferencia: conferenciaDeD1("persiste") }),
      /não aprova com D-1 que persiste/,
    );
    assert.equal(decisoesDaRevisaoIntegral().length, 1, "as recusas não gravam decisão");

    await decidir({ resultado: "aprovado", conferencia: conferenciaDeD1("corrigido") });
  });

  const aprovada = decisoesDaRevisaoIntegral().at(-1);
  assert.equal(aprovada?.resultado, "aprovado");
  assert.deepEqual(aprovada.conferencia, [
    { id: "D-1", situacao: "corrigido", como_conferido: "reexecutei o caso concreto" },
  ]);
  assert.equal(demanda(c, id).demanda.estado, "encerrar_demanda");
});
