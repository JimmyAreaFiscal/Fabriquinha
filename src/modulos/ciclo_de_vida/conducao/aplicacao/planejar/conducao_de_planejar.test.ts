import assert from "node:assert/strict";
import { test } from "node:test";
import { AUDITOR, Endereco, falhaPorServicoReiniciado } from "../../../etapas/publico.ts";
import {
  reabrirTicket,
  comReaberturaDoAuditor,
  carregarDemanda,
  falharTicketEmExecucao,
} from "../../../processo/publico.ts";
import { comDemanda } from "../../../processo/armazenamento/agregado_da_demanda.ts";
import {
  aprovarGateDoPlanejamento,
  cenarioDePlanejamento,
  plano,
  planejar,
  proporPlanoDoAgente,
  reprovarGateDoPlanejamento,
} from "../../../../../../apoio-testes/cenarios/cenario_de_planejamento.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { ConducaoDePlanejar } from "./conducao_de_planejar.ts";
import { conferirPromptComFoto } from "../prompt/fotos_retorno/conferir_foto.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { esperarCondicaoOuFalhar } from "../../../../../../apoio-testes/espera_de_condicao.ts";

const PAUSA_DO_PI_MS = 300;

async function planejarSubmetendoOPlano({
  banco,
  piFalso,
  prompts,
}: Pick<ReturnType<typeof cenarioDePlanejamento>, "banco" | "piFalso" | "prompts">): Promise<void> {
  piFalso.roteirizar([{ eventos: [{ pausaMs: PAUSA_DO_PI_MS }] }]);
  const fim = planejar(banco, 0.2);
  await esperarCondicaoOuFalhar(() => prompts().length > 0, "o prompt do planejar chegar ao pi");
  proporPlanoDoAgente(banco, "I-1", plano());
  await fim;
}

test("CA-1: planejamento com predecessoras satisfeitas reserva o planejar e cria a sessão autônoma", async () => {
  for (const predecessora of ["concluida", "arquivada"]) {
    const cenario = cenarioDePlanejamento({ predecessora });
    await planejarSubmetendoOPlano(cenario);
    assert.equal(cenario.status(), "em_execucao");
    assert.equal(carregarDemanda(cenario.banco, "I-1").demanda.estado, "gate_planejamento");
    assert.equal(cenario.sessoes().sessoes.length, 1);
    assert.equal(cenario.sessoes().sessoes[0]?.modo, "autonomo");
  }
});

test("CA-2: predecessora em execução recusa, sem reservar nem criar sessão", async () => {
  const { banco, sessoes, status } = cenarioDePlanejamento({ predecessora: "em_execucao" });
  await assert.rejects(planejar(banco, 0.02), /predecessoras da demanda ainda não foram satisfeitas/);
  assert.equal(status(), "aberto");
  assert.equal(sessoes().sessoes.length, 0);
});

test("CA-1, CA-3: estado errado e ticket inesperado recusam com orientação", async () => {
  await assert.rejects(
    planejar(cenarioDePlanejamento({ estado: "em_execucao" }).banco, 0.02),
    /a etapa planejar não é a do trabalho do estado em_execucao/,
  );
  await assert.rejects(
    planejar(cenarioDePlanejamento({ estado: "em_execucao", estadoDoTicket: "em_execucao" }).banco, 0.02),
    /só no estado planejar/,
  );
  await assert.rejects(
    planejar(cenarioDePlanejamento({ estadoDoTicket: "concluido" }).banco, 0.02),
    /está concluido e não pode ser iniciado \(só se inicia ou retoma/,
  );
});

test("CA-2: o pi que termina sem submeter o plano devolve o ticket ao agente como nova Tentativa", async () => {
  const { banco, status } = cenarioDePlanejamento();
  await planejar(banco, 0.02);
  const ag = carregarDemanda(banco, "I-1");
  assert.equal(status(), "aberto");
  assert.equal(ag.demanda.estado, "planejar");
  assert.deepEqual(
    ag.tentativas.map((t) => t.resultado?.tipo),
    ["reprovacao"],
  );
  assert.match(String(ag.tickets[0]?.instrucao), /decisoes/);
});

test("CA-2: esgotadas as Tentativas sem plano, o ticket fica bloqueado", async () => {
  const { banco, status, sessoes } = cenarioDePlanejamento();
  for (let tentativa = 1; tentativa <= 3; tentativa++) await planejar(banco, 0.02);
  assert.equal(status(), "falhou");
  assert.equal(carregarDemanda(banco, "I-1").demanda.estado, "planejar");
  assert.equal(sessoes().execucoes.length, 3);
});

test("CA-3: a nova Tentativa do planejar recebe a instrução da devolução no prompt", async () => {
  const { banco, prompts } = cenarioDePlanejamento();
  await planejar(banco, 0.02);
  await planejar(banco, 0.02);
  assert.match(prompts().at(-1) ?? "", /decisoes/);
});

test("CA-6, CA-7: reprovação registra o motivo e a nova execução recebe o motivo no prompt", async () => {
  const cenario = cenarioDePlanejamento({ estadoDoTicket: "em_execucao" });
  const { banco, sessoes, prompts, status } = cenario;
  await planejarSubmetendoOPlano(cenario);
  await reprovarGateDoPlanejamento(banco, "faltam critérios na rodada 2");
  const ag = carregarDemanda(banco, "I-1");
  assert.equal(ag.demanda.estado, "planejar");
  assert.deepEqual(
    ag.decisoes.map((d) => [d.resultado, d.motivo]),
    [["reprovado", "faltam critérios na rodada 2"]],
  );
  assert.equal(status(), "em_execucao");
  await planejarSubmetendoOPlano(cenario);
  assert.equal(carregarDemanda(banco, "I-1").demanda.estado, "gate_planejamento");
  assert.equal(sessoes().execucoes.length, 2);
  assert.match(prompts().at(-1) ?? "", /Motivo: faltam critérios na rodada 2/);
});

test("CA-3: reprovar com o planejar Falhou o reabre com o motivo e o despacho o retoma", async () => {
  const cenario = cenarioDePlanejamento({ estadoDoTicket: "em_execucao" });
  const { banco, sessoes, prompts } = cenario;
  await planejarSubmetendoOPlano(cenario);
  falharTicketEmExecucao(banco, { demanda_id: "I-1", ticket_id: 1 }, falhaPorServicoReiniciado);
  await reprovarGateDoPlanejamento(banco, "faltam critérios na rodada 2");
  const ticket = carregarDemanda(banco, "I-1").tickets[0] as { estado: string; instrucao?: string };
  assert.equal(ticket.estado, "aberto");
  assert.equal(ticket.instrucao, "faltam critérios na rodada 2");
  const antes = sessoes().execucoes.length;
  await planejar(banco, 0.02);
  assert.equal(sessoes().execucoes.length, antes + 1);
  assert.match(prompts().at(-1) ?? "", /Motivo: faltam critérios na rodada 2/);
});

test("plano aprovado e reaberto com instrução replaneja em sessão nova com a instrução", async () => {
  const cenario = cenarioDePlanejamento({ estadoDoTicket: "em_execucao" });
  const { banco, sessoes, prompts } = cenario;
  await planejarSubmetendoOPlano(cenario);
  await aprovarGateDoPlanejamento(banco);
  const [descartada] = sessoes().sessoes;
  banco.exec("UPDATE processo_demanda SET estado = 'planejar' WHERE demanda_id = 'I-1'");
  comDemanda(banco, "I-1", (ag) => {
    const ticketPlanejar = ag.tickets[0];
    assert.ok(ticketPlanejar);
    return {
      ...ag,
      tickets: ag.tickets.map((ticket) => ({
        ...ticket,
        estado: "aberto" as const,
        instrucao: "Refaça o plano com até 30 arquivos por rodada",
      })),
      tentativas: comReaberturaDoAuditor(
        ag.tentativas,
        ticketPlanejar,
        "Refaça o plano com até 30 arquivos por rodada",
        new Date().toISOString(),
      ),
    };
  });
  await planejar(banco, 0.02);
  const replanejamento = sessoes().sessoes.at(-1);
  assert.equal(sessoes().sessoes.length, 2);
  assert.notEqual(replanejamento?.id, descartada?.id);
  assert.match(prompts().at(-1) ?? "", /## Reabertura[\s\S]*Motivo: Refaça o plano com até 30 arquivos por rodada/);
});

test("CA-4: aprovar grava o fim da execução do planejamento", async () => {
  const cenario = cenarioDePlanejamento({ estadoDoTicket: "em_execucao" });
  await planejarSubmetendoOPlano(cenario);
  await aprovarGateDoPlanejamento(cenario.banco);
  const { n } = cenario.banco.prepare("SELECT COUNT(*) AS n FROM processo_do_trabalho WHERE fim IS NULL").get() as {
    n: number;
  };
  assert.equal(n, 0);
});

test("foto do retorno ao agente no planejamento: devolução pela reprovação", async () => {
  const cenario = cenarioDePlanejamento({ estadoDoTicket: "em_execucao" });
  await planejarSubmetendoOPlano(cenario);
  await reprovarGateDoPlanejamento(cenario.banco, "faltam critérios na rodada 2");
  await planejar(cenario.banco, 0.02);
  conferirPromptComFoto(cenario.prompts().at(-1) ?? "", cenario.c.raiz, "planejamento_devolucao");
});

test("foto do retorno ao agente no planejamento: reabertura pela instrução do Auditor", async () => {
  const { c, banco, piFalso, prompts } = cenarioDePlanejamento({ estadoDoTicket: "em_execucao" });
  piFalso.roteirizar([{ sai: { codigo: 1, stderr: "limite de uso" } }]);
  await planejar(banco, 0.02);
  comDemanda(banco, "I-1", (ag) =>
    reabrirTicket(ag, { ticket_id: 1, instrucao: "Refaça o plano com até 30 arquivos" }, AUDITOR, {
      agora: new Date().toISOString(),
    }),
  );
  piFalso.roteirizar();
  await planejar(banco, 0.02);
  conferirPromptComFoto(prompts().at(-1) ?? "", c.raiz, "planejamento_reabertura");
});

test("CA-2: o pi que falha falha o ticket, sem devolução nem diálogo", async () => {
  const { banco, piFalso, status, sessoes } = cenarioDePlanejamento();
  piFalso.roteirizar([{ sai: { codigo: 1, stderr: "limite de uso" } }]);
  await planejar(banco, 0.02);
  assert.equal(status(), "falhou");
  assert.deepEqual(
    sessoes().execucoes.map((e) => e.falha),
    [true],
  );
});

test("ConducaoDePlanejar instanciada com as dependências recusa o ticket concluído sem criar sessão", async () => {
  const { banco, sessoes } = cenarioDePlanejamento({ estadoDoTicket: "concluido" });
  const conducao = new ConducaoDePlanejar({
    ...modulosDoCicloDeTeste(banco),
    relogio: relogioFixo("2026-01-01T00:00:00.000Z"),
    registro: anotar,
  });
  await assert.rejects(conducao.conduzir(Endereco.doTicket("I-1", 1)), /está concluido e não pode ser iniciado/);
  assert.equal(sessoes().sessoes.length, 0);
});
