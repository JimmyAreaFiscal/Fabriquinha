import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Despacho, situacaoDeUmaDemanda } from "../../../despacho/publico.ts";
import { commitDoTicketDemanda } from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { plataformaDoSistema } from "../../../../../shared/infra/plataforma/plataforma.ts";
import { espacoDoTicket } from "../../../../repositorio/publico.ts";
import { encontrado } from "../../../../../shared/nucleo/erros.ts";
import { listarEntradasDaPersona } from "../../../../sessoes/publico.ts";
import {
  type CenarioDeImplementacao,
  cenarioDeImplementacao,
  coletor,
  DEMANDA,
  enderecoDoTicket,
  naoColeta,
  ref,
  ticket,
  TIPOS,
  todas,
  verif,
} from "../../../../../../apoio-testes/cenarios/cenario_de_implementacao.ts";
import { rodarGit } from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { commitarTicketDemanda } from "./commit_do_ticket.ts";
import { ConducaoDeImplementar, type OpcoesDaImplementacao } from "./conducao_de_implementar.ts";
import { reservadoPeloDespacho } from "../../../../../../apoio-testes/reserva_do_despacho.ts";

const conduzir = (c: CenarioDeImplementacao, n: number, opcoes: OpcoesDaImplementacao, emParada?: () => boolean) =>
  new ConducaoDeImplementar(c.deps(emParada), opcoes).conduzir(reservadoPeloDespacho(c.banco, enderecoDoTicket(n)));

test("CA-1 a CA-5: aprovado conclui, commita uma vez, grava as evidências com anexos e leva a rodada à revisão", async () => {
  const c = await cenarioDeImplementacao();
  await conduzir(c, 1, coletor(todas(true)));
  assert.equal(c.status(1)?.estado, "concluido");
  assert.deepEqual(c.commits(), ["feat: Cachear [I-1.T1]"]);
  const registrado = commitDoTicketDemanda(c.banco, DEMANDA, 1);
  assert.deepEqual(
    registrado?.arquivos.map((a) => [a.caminho, a.adicionadas]),
    [["novo.txt", 2]],
  );
  assert.match(rodarGit(c.worktree, "show", "--stat", "--format=", "HEAD"), /novo\.txt\s+\|\s+2 \+\+/);
  assert.deepEqual(c.evidencias(1), ["execucao_testes", "matriz_fitness", "relatorio_sonar"]);
  const anexos = c.banco.prepare("SELECT caminho FROM arquivo_evidencia ORDER BY caminho").all();
  assert.deepEqual(
    anexos.map((a) => a.caminho),
    TIPOS.map((t) => `${t}.log`).sort(),
  );
  const ag = c.ag();
  assert.deepEqual(
    ag.evidencias.map((evidencia) => evidencia.autor),
    TIPOS.map(() => ({ tipo: "fabriquinha" })),
  );
  assert.equal(ag.rodadas[0]?.estado, "revisar_rodada");
  assert.equal(ag.tickets.filter((t) => t.etapa === "revisar_rodada").length, 1);
});

test("CA-4: o Sonar no formato real (logs vazios) grava o relatório como anexo", async () => {
  const c = await cenarioDeImplementacao();
  await conduzir(c, 1, coletor([...todas(true).slice(0, 2), { ...verif("relatorio_sonar", true), logs: [] }]));
  assert.equal(c.status(1)?.estado, "concluido");
  const anexo = c.banco.prepare("SELECT caminho FROM arquivo_evidencia WHERE caminho LIKE 'relatorio_sonar%'").all();
  assert.deepEqual(
    anexo.map((a) => a.caminho),
    ["relatorio_sonar.log"],
  );
});

test("a rodada só avança com a última implementação concluída", async () => {
  const pendente = await cenarioDeImplementacao({
    tickets: [
      ticket(1, "implementar", "aberto", { rodada_id: 1 }),
      ticket(2, "implementar", "aberto", { rodada_id: 1 }),
    ],
  });
  await conduzir(pendente, 1, coletor(todas(true)));
  assert.equal(pendente.status(1)?.estado, "concluido");
  assert.equal(pendente.ag().rodadas[0]?.estado, "implementar");
  assert.deepEqual(pendente.commits(), ["feat: Cache [I-1.T1]"]);

  const ultima = await cenarioDeImplementacao({
    tickets: [
      ticket(1, "implementar", "aberto", { rodada_id: 1 }),
      ticket(2, "implementar", "concluido", { rodada_id: 1 }),
    ],
  });
  await conduzir(ultima, 1, coletor(todas(true)));
  assert.equal(ultima.ag().rodadas[0]?.estado, "revisar_rodada");
});

test("CA-6: a primeira reprovação técnica devolve ao agente com o relatório e o fim do log", async () => {
  const c = await cenarioDeImplementacao();
  await conduzir(
    c,
    1,
    coletor([verif("execucao_testes", false, "npm test saiu com código 1"), ...todas(true).slice(1)]),
  );
  const t = c.status(1);
  assert.deepEqual([t?.estado, c.reprovacoes(1)], ["aberto", 1]);
  assert.match(t?.instrucao ?? "", /^- execucao_testes: npm test saiu com código 1\n\na+FIM$/);
  assert.equal(t?.instrucao?.split("\n\n")[1]?.length, 2000);
  assert.deepEqual(c.commits(), []);
  assert.deepEqual(c.evidencias(1), ["matriz_fitness", "relatorio_sonar"]);
  const [reprovacao] = c.ag().tentativas.filter((x) => x.resultado?.tipo === "reprovacao");
  assert.match(
    reprovacao?.resultado?.tipo === "reprovacao" ? reprovacao.resultado.motivo : "",
    /^- execucao_testes: .*FIM$/s,
  );
});

test("CA-4: a reprovação técnica deixa o relatório, até 2.000 caracteres, na persona da execução", async () => {
  const c = await cenarioDeImplementacao();
  await conduzir(
    c,
    1,
    coletor([verif("execucao_testes", false, "npm test saiu com código 1"), ...todas(true).slice(1)]),
  );
  const entradas = listarEntradasDaPersona(c.banco, 1);
  assert.equal(entradas.length, 1);
  const entrada = encontrado(entradas[0], "a persona não recebeu a entrada", "confira o banco");
  assert.deepEqual(
    [entrada.fonte, entrada.demanda_id, entrada.rodada_id, entrada.ticket_id, entrada.reprocessamento_id],
    ["reprovacao_tecnica", DEMANDA, 1, 1, undefined],
  );
  assert.equal(entrada.texto.length, 2000);
  assert.ok(entrada.texto.startsWith("- execucao_testes: npm test saiu com código 1\n\n"));
  assert.equal(
    entrada.execucao_id,
    c.banco.prepare("SELECT id FROM processo_do_trabalho WHERE persona_id = 1").get()?.id,
  );
});

test("a reprovação técnica da execução anterior às personas não vira entrada de persona nenhuma", async () => {
  const c = await cenarioDeImplementacao();
  const semPersona = {
    coletarVerificacoes: () => {
      c.banco.exec("UPDATE processo_do_trabalho SET persona_id = NULL");
      return Promise.resolve([verif("execucao_testes", false, "npm test saiu com código 1"), ...todas(true).slice(1)]);
    },
  };
  await conduzir(c, 1, semPersona);
  assert.deepEqual([c.status(1)?.estado, c.reprovacoes(1)], ["aberto", 1]);
  assert.equal(c.banco.prepare("SELECT COUNT(*) AS n FROM entrada_memoria_persona").get()?.n, 0);
});

test("CA-7 e CA-8: na terceira reprovação o ticket falha e bloqueia a rodada até a reabertura", async () => {
  const c = await cenarioDeImplementacao({
    reprovacoesAnteriores: 2,
    tickets: [
      ticket(1, "implementar", "aberto", { rodada_id: 1 }),
      ticket(2, "implementar", "aberto", { rodada_id: 1 }),
    ],
  });
  await conduzir(c, 1, coletor([verif("matriz_fitness", false, "f reprovou"), ...todas(true).slice(0, 1)]));
  assert.equal(c.status(1)?.estado, "falhou");
  assert.match(c.motivo(1) ?? "", /^- matriz_fitness: f reprovou/);
  assert.deepEqual(new Despacho().selecionar(situacaoDeUmaDemanda(c.ag(), true)).prontos, []);
});

const MOTIVO_SEM_ALTERACAO = "o ticket I-1.T1 terminou sem alteração na worktree e não gera commit vazio";
const marcaDoTicket = (c: CenarioDeImplementacao) =>
  rodarGit(c.worktree, "log", "--fixed-strings", "--grep", "[I-1.T1]", "--format=%H");

test("implementar sem alteração na worktree é devolvido, sem commit", async () => {
  const c = await cenarioDeImplementacao();
  c.piFalso.roteirizar([{}]);
  await conduzir(c, 1, coletor(todas(true)));
  const t = c.status(1);
  assert.deepEqual([t?.estado, c.reprovacoes(1)], ["aberto", 1]);
  assert.ok(t?.instrucao?.startsWith(MOTIVO_SEM_ALTERACAO));
  assert.equal(marcaDoTicket(c), "");
});

test("implementar sem alteração já devolvido duas vezes falha, e a rodada segue em desenvolvimento", async () => {
  const c = await cenarioDeImplementacao();
  c.reprovarDuasVezes(1);
  c.piFalso.roteirizar([{}]);
  await conduzir(c, 1, coletor(todas(true)));
  assert.equal(c.status(1)?.estado, "falhou");
  assert.ok(c.motivo(1)?.startsWith(MOTIVO_SEM_ALTERACAO));
  assert.equal(marcaDoTicket(c), "");
  const ag = c.ag();
  assert.equal(ag.rodadas[0]?.estado, "implementar");
  assert.equal(ag.tickets.filter((x) => x.etapa === "revisar_rodada").length, 0);
});

test("CA-9 e CA-10: falha do agente falha o ticket sem coletar nem gravar evidência", async () => {
  const c = await cenarioDeImplementacao();
  c.piFalso.roteirizar([{ parada: "error", erro: "timeout" }]);
  await conduzir(c, 1, naoColeta);
  assert.deepEqual(
    [c.status(1)?.estado, c.motivo(1) ?? "", c.reprovacoes(1)],
    ["falhou", "o agente parou com stopReason error: timeout", 0],
  );
  assert.deepEqual(c.evidencias(1), []);
});

test("CA-11: infraestrutura falha o ticket com o motivo, sem devolução nem evidência", async () => {
  const c = await cenarioDeImplementacao();
  await conduzir(
    c,
    1,
    coletor([...todas(true).slice(0, 2), verif("relatorio_sonar", undefined, "SonarQube fora do ar")]),
  );
  assert.deepEqual([c.status(1)?.estado, c.reprovacoes(1)], ["falhou", 0]);
  assert.match(c.motivo(1) ?? "", /infraestrutura:\n- SonarQube fora do ar/);
  assert.deepEqual(c.evidencias(1), []);
});

test("CA-15 e CA-16: repetido depois do commit, não coleta, não duplica commit nem evidência", async () => {
  const c = await cenarioDeImplementacao({
    tickets: [
      ticket(1, "implementar", "aberto", { rodada_id: 1 }),
      ticket(2, "implementar", "aberto", { rodada_id: 1 }),
    ],
  });
  await conduzir(c, 1, coletor(todas(true)));
  c.banco.exec("DELETE FROM arquivo_commit_demanda; DELETE FROM commit_ticket_demanda");
  c.banco.exec("UPDATE ticket_demanda SET estado = 'aberto' WHERE ticket_id = 1");
  c.banco.exec("UPDATE ticket_demanda SET estado = 'concluido' WHERE ticket_id = 2");
  await conduzir(c, 1, naoColeta);
  assert.equal(c.status(1)?.estado, "concluido");
  assert.equal(c.ag().rodadas[0]?.estado, "revisar_rodada");
  assert.equal(commitDoTicketDemanda(c.banco, DEMANDA, 1)?.arquivos.length, 1);
  assert.equal(c.commits().length, 1);
  assert.deepEqual(c.evidencias(1), ["execucao_testes", "matriz_fitness", "relatorio_sonar"]);
});

test("CA-16: commit sem as evidências devolve o ticket citando o que falta", async () => {
  const c = await cenarioDeImplementacao();
  writeFileSync(join(c.worktree, "novo.txt"), "x\ny\n");
  await commitarTicketDemanda(modulosDoCicloDeTeste(c.banco).repositorio, ref(1), {
    projeto: c.c.projeto,
    espaco: espacoDoTicket(c.ag(), { rodada_id: 1 }, c.c.projeto, c.c.raiz),
    tipo: "feat",
    titulo: "Cachear",
    etapa: "implementar",
  });
  await conduzir(c, 1, naoColeta);
  const t = c.status(1);
  assert.deepEqual([t?.estado, c.reprovacoes(1)], ["aberto", 1]);
  assert.match(t?.instrucao ?? "", /faltam as evidências: execucao_testes, matriz_fitness, relatorio_sonar/);
});

test("verificações reprovadas não viram evidência: o ticket é devolvido só com a Tentativa de reprovação", async () => {
  const c = await cenarioDeImplementacao();
  await conduzir(c, 1, coletor(todas(false)));
  assert.deepEqual([c.status(1)?.estado, c.reprovacoes(1)], ["aberto", 1]);
  assert.deepEqual(c.evidencias(1), []);
});

test("verificação que passou com dados que o schema recusa é devolvida com o motivo do Avaliador, sem evidência", async () => {
  const c = await cenarioDeImplementacao();
  const semComandos = { ...verif("execucao_testes", true), dados: { comandos: [] } };
  await conduzir(c, 1, coletor([semComandos, ...todas(true).slice(1)]));
  const t = c.status(1);
  assert.deepEqual([t?.estado, c.reprovacoes(1)], ["aberto", 1]);
  assert.match(t?.instrucao ?? "", /^- execucao_testes: .*comandos/s);
  assert.deepEqual(c.evidencias(1), ["matriz_fitness", "relatorio_sonar"]);
});

const HOOK_QUE_REPROVA_O_COMMIT = `console.log("lint quebrou"); process.exit(1);`;
const HOOK_QUE_NAO_TERMINA = "setTimeout(() => {}, 5000);";

function hook(c: CenarioDeImplementacao, scriptEmNode: string) {
  const hooks = join(c.worktree, "..", "hooks");
  mkdirSync(hooks, { recursive: true });
  const caminhoDoHook = join(hooks, "pre-commit");
  writeFileSync(caminhoDoHook, `#!/usr/bin/env node\n${scriptEmNode}\n`);
  plataformaDoSistema().gravarLancadoresDoCliDoAgente(caminhoDoHook);
  rodarGit(c.worktree, "config", "core.hooksPath", hooks);
}

test("o hook que reprova o commit devolve o ticket com a saída, sem commit; na 3ª falha", async () => {
  const c = await cenarioDeImplementacao();
  hook(c, HOOK_QUE_REPROVA_O_COMMIT);
  await conduzir(c, 1, coletor(todas(true)));
  const t = c.status(1);
  assert.deepEqual([t?.estado, c.reprovacoes(1)], ["aberto", 1]);
  assert.match(t?.instrucao ?? "", /lint quebrou/);
  assert.deepEqual(c.commits(), []);

  const e = await cenarioDeImplementacao();
  hook(e, HOOK_QUE_REPROVA_O_COMMIT);
  e.reprovarDuasVezes(1);
  await conduzir(e, 1, coletor(todas(true)));
  assert.equal(e.status(1)?.estado, "falhou");
  assert.match(e.motivo(1) ?? "", /lint quebrou/);
});

test("o erro que não é reprovação do commit falha o ticket e vai ao log, sem deixá-lo em execução", async () => {
  const c = await cenarioDeImplementacao({ tickets: [ticket(1, "implementar", "aberto", { rodada_id: 1 })] });
  c.banco.exec(`INSERT INTO commit_ticket_demanda (sha, demanda_id, ticket_id, mensagem, em)
    VALUES ('${"a".repeat(40)}', 'I-1', 1, 'outro', '2026-01-01T00:00:00.000Z')`);
  await conduzir(c, 1, coletor(todas(true)));
  assert.equal(c.status(1)?.estado, "falhou");
  assert.match(c.motivo(1) ?? "", /^fechamento falhou: .*já tem commit/);
});

test("o commit que passa do limite falha por infraestrutura, sem devolução", async () => {
  const c = await cenarioDeImplementacao();
  hook(c, HOOK_QUE_NAO_TERMINA);
  await conduzir(c, 1, { ...coletor(todas(true)), limiteCommitMs: 300 });
  assert.deepEqual([c.status(1)?.estado, c.reprovacoes(1)], ["falhou", 0]);
  assert.match(c.motivo(1) ?? "", /^falha de infraestrutura/);
});

test("problema commita como fix; sem coletor injetado o real roda e o Sonar sem ambiente é infraestrutura", async () => {
  const c = await cenarioDeImplementacao({ tipo: "problema" });
  await conduzir(c, 1, coletor(todas(true)));
  assert.deepEqual(c.commits(), ["fix: Cachear [I-1.T1]"]);
  const d = await cenarioDeImplementacao({ tipo: "problema" });
  delete process.env.SONAR_HOST_URL;
  await conduzir(d, 1, {});
  assert.match(d.motivo(1) ?? "", /^falha de infraestrutura:\n- SONAR_HOST_URL/);
});

test("I-246.T15: parada marcada depois da coleta, com o hook reprovando o commit ou depois do commit: falha 'serviço reiniciado', sem devolução", async () => {
  for (const [chamada, hookCorpo] of [
    [1, undefined],
    [2, HOOK_QUE_REPROVA_O_COMMIT],
    [2, undefined],
  ] as const) {
    const c = await cenarioDeImplementacao();
    if (hookCorpo) hook(c, hookCorpo);
    let consultas = 0;
    await conduzir(c, 1, coletor(todas(true)), () => ++consultas === chamada);
    const t = c.status(1);
    assert.deepEqual([t?.estado, c.reprovacoes(1), c.motivo(1)], ["falhou", 0, "serviço reiniciado"]);
    if (chamada === 1) assert.deepEqual(c.evidencias(1), []);
  }
});

const coletorQueConfiguraAExecucao = (
  c: CenarioDeImplementacao,
  configuracao: { provedor: string; modelo: string; effort: string } | undefined,
) => ({
  coletarVerificacoes: () => {
    c.banco
      .prepare(
        "UPDATE processo_do_trabalho SET modelo_provedor = ?, modelo_nome = ?, effort = ? WHERE persona_id IS NOT NULL",
      )
      .run(configuracao?.provedor ?? null, configuracao?.modelo ?? null, configuracao?.effort ?? null);
    return Promise.resolve(todas(true));
  },
});

test("CA-2, CA-3 e CA-4: o commit sai com a persona de autor e os trailers do modelo e do effort da execução", async () => {
  const c = await cenarioDeImplementacao();
  await conduzir(
    c,
    1,
    coletorQueConfiguraAExecucao(c, { provedor: "claude-bridge", modelo: "claude-sonnet-5-5", effort: "high" }),
  );
  assert.equal(c.status(1)?.estado, "concluido");
  assert.equal(
    rodarGit(c.worktree, "log", "-1", "--format=%an <%ae>").trim(),
    "Desenvolvimento <desenvolvimento@fabriquinha.local>",
  );
  assert.equal(
    rodarGit(c.worktree, "log", "-1", "--format=%(trailers:only,unfold)").trim(),
    "Persona: Desenvolvimento\nModelo: claude-bridge/claude-sonnet-5-5\nEffort: high",
  );
  assert.equal(commitDoTicketDemanda(c.banco, DEMANDA, 1)?.persona_id, 1);
});

test("sem modelo nem effort resolvidos na execução, os trailers dizem padrão do harness", async () => {
  const c = await cenarioDeImplementacao();
  await conduzir(c, 1, coletorQueConfiguraAExecucao(c, undefined));
  assert.equal(
    rodarGit(c.worktree, "log", "-1", "--format=%(trailers:only,unfold)").trim(),
    "Persona: Desenvolvimento\nModelo: padrão do harness\nEffort: padrão do harness",
  );
});

test("CA-11: o hook que rejeita o commit da persona devolve o ticket sem gravar o commit", async () => {
  const c = await cenarioDeImplementacao();
  hook(c, "echo recusado >&2\nexit 1");
  await conduzir(c, 1, coletor(todas(true)));
  assert.deepEqual([c.status(1)?.estado, c.reprovacoes(1)], ["aberto", 1]);
  assert.equal(commitDoTicketDemanda(c.banco, DEMANDA, 1), undefined);
});

test("a execução anterior às personas commita como a Fabriquinha, sem trailers nem persona no commit", async () => {
  const c = await cenarioDeImplementacao();
  const semPersona = {
    coletarVerificacoes: () => {
      c.banco.exec("UPDATE processo_do_trabalho SET persona_id = NULL");
      return Promise.resolve(todas(true));
    },
  };
  await conduzir(c, 1, semPersona);
  assert.equal(c.status(1)?.estado, "concluido");
  assert.equal(rodarGit(c.worktree, "log", "-1", "--format=%(trailers)").trim(), "");
  assert.equal(commitDoTicketDemanda(c.banco, DEMANDA, 1)?.persona_id, undefined);
});
