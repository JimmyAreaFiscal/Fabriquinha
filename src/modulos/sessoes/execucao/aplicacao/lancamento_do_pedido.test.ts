/** O lançamento grava a sessão do ticket com a demanda e o ticket, e a conversa com a persona sem eles, sempre nova. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { raizDo } from "../../../../shared/armazenamento/banco.ts";
import { relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import type { Ambiente } from "../../../ambiente/publico.ts";
import type { Harness, LancamentoDoAgente } from "../../harness/publico.ts";
import { lerSessoesEExecucoes } from "../armazenamento/sessoes_e_execucoes.ts";
import type { ContextoDeTicketOuDeConversa } from "../nucleo/sessao.ts";
import type { PedidoDeSessao } from "./lancamento_do_pedido.ts";
import { montarSessoesDeAgente } from "./montagem_das_sessoes.ts";

const harnessQueViveAteSerParado = (lancamentos: string[]) =>
  ({
    lancar(ambiente: Ambiente, lancamento: { sessao: string }) {
      lancamentos.push(lancamento.sessao);
      let sair!: (codigo: number) => void;
      const saiu = new Promise<number>((resolve) => (sair = resolve));
      return {
        identificador: { ambiente_id: ambiente.id, grupo_processo: 1 },
        enviar: () => undefined,
        saiu,
        parar: () => {
          sair(0);
          return saiu.then(() => undefined);
        },
      };
    },
    arquivoDaSessao: () => undefined,
    lerUsoDaSessao: () => [],
  }) as unknown as Harness;

function pedirNoBanco(contexto: ContextoDeTicketOuDeConversa, conversa: PedidoDeSessao["conversa"]) {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const lancamentos: string[] = [];
  const sessoes = montarSessoesDeAgente({ banco, harness: harnessQueViveAteSerParado(lancamentos) });
  const pedir = (persona_id?: number) =>
    sessoes.lancar({
      contexto,
      conversa,
      modo: "interativo",
      ...(persona_id !== undefined && { persona_id }),
      limiteMin: 30,
      relogio: relogioDoSistema,
      aoAbrir: () => undefined,
      preparar: ({ dir }) =>
        Promise.resolve({
          agente: { skills: [], extensoes: [], ferramentas: [], repositorio: dir },
          cwd: dir,
          ambiente: {
            id: "amb",
            processosMorremComOServico: false,
            abrigarProcesso: () => undefined,
          } as unknown as Ambiente,
          prompt: undefined,
        }),
      aoEncerrar: () => Promise.resolve(),
    });
  let encerradas = 0;
  const encerrar = async (lancada: ReturnType<typeof pedir>) => {
    while (lancamentos.length <= encerradas) await new Promise((r) => setTimeout(r, 10));
    encerradas++;
    await sessoes.encerrar(lancada.execucao.id);
    await lancada.fim;
  };
  return { banco, fechar, pedir, encerrar };
}

test("CA-8: a sessão do ticket é gravada com a demanda e o ticket, e o pedido seguinte a retoma", async () => {
  const contexto = { demanda_id: "I-1", ticket_id: 1 };
  const { banco, fechar, pedir, encerrar } = pedirNoBanco(contexto, "retomar_a_mais_recente");
  const primeira = pedir();
  await encerrar(primeira);
  const segunda = pedir();
  await encerrar(segunda);

  assert.equal(segunda.sessao.id, primeira.sessao.id);
  assert.partialDeepStrictEqual(primeira.sessao, { ...contexto, id: primeira.sessao.id, modo: "interativo" });
  assert.deepEqual(
    { ...banco.prepare("SELECT demanda_id, ticket_id FROM trabalho_agentico WHERE id = ?").get(primeira.sessao.id) },
    { demanda_id: "I-1", ticket_id: 1 },
  );
  assert.equal(banco.prepare("SELECT count(*) AS n FROM conversa_com_persona").get()?.n, 0);
  assert.equal(lerSessoesEExecucoes(banco, contexto).execucoes.length, 2);
  fechar();
});

test("a conversa com a persona abre sessão nova a cada pedido, sem demanda nem ticket, com a persona da execução", async () => {
  const { banco, fechar, pedir, encerrar } = pedirNoBanco({ persona_id: 2 }, "nova");
  const primeira = pedir(2);
  await encerrar(primeira);
  const segunda = pedir(2);
  await encerrar(segunda);

  assert.notEqual(segunda.sessao.id, primeira.sessao.id);
  assert.deepEqual(primeira.sessao, {
    persona_id: 2,
    id: primeira.sessao.id,
    modo: "interativo",
    conversa_referencia: primeira.sessao.id,
  });
  assert.deepEqual(
    banco
      .prepare(
        "SELECT t.id, t.demanda_id, t.ticket_id, c.persona_id FROM trabalho_agentico t JOIN conversa_com_persona c ON c.trabalho_id = t.id ORDER BY t.rowid",
      )
      .all()
      .map((linha) => ({ ...linha })),
    [primeira, segunda].map(({ sessao }) => ({ id: sessao.id, demanda_id: null, ticket_id: null, persona_id: 2 })),
  );
  assert.deepEqual(
    lerSessoesEExecucoes(banco, { persona_id: 2 }).execucoes.map((e) => [
      e.trabalho_id,
      e.persona_id,
      e.fim !== undefined,
    ]),
    [
      [primeira.sessao.id, 2, true],
      [segunda.sessao.id, 2, true],
    ],
  );
  assert.deepEqual(lerSessoesEExecucoes(banco, { demanda_id: "I-1", ticket_id: null }).sessoes, []);
  fechar();
});

test("retomar ou abrir sessão nova é de quem pede, seja qual for o contexto dele", async () => {
  for (const contexto of [{ demanda_id: "I-1", ticket_id: 1 }, { persona_id: 2 }]) {
    for (const conversa of ["nova", "retomar_a_mais_recente"] as const) {
      const { fechar, pedir, encerrar } = pedirNoBanco(contexto, conversa);
      const primeira = pedir();
      await encerrar(primeira);
      const segunda = pedir();
      await encerrar(segunda);
      assert.equal(segunda.sessao.id === primeira.sessao.id, conversa === "retomar_a_mais_recente");
      fechar();
    }
  }
});

test("o agente declarado chega ao harness com a sessão, a pasta e o modelo da execução, já abrigada no Ambiente", async () => {
  const { banco, fechar } = abrirBancoTemporario();
  const lancamentos: LancamentoDoAgente[] = [];
  const abrigadas: string[][] = [];
  const pastasVistasPorQuemPrepara: string[][] = [];
  const configuracao_agente = { modelo: { provedor: "p", nome: "m" }, effort: "high" as const };
  const harness = {
    lancar: (_ambiente: Ambiente, lancamento: LancamentoDoAgente) => {
      lancamentos.push(lancamento);
      throw new Error("basta o lançamento");
    },
    lerUsoDaSessao: () => [],
  } as unknown as Harness;
  const agente = { skills: ["s"], extensoes: ["pergunta.ts"], ferramentas: ["read"], repositorio: "/repo" };
  const lancada = montarSessoesDeAgente({ banco, harness }).lancar({
    contexto: { persona_id: 2 },
    conversa: "nova",
    modo: "interativo",
    configuracao_agente,
    limiteMin: 30,
    relogio: relogioDoSistema,
    aoAbrir: () => undefined,
    preparar: ({ dir }) => {
      pastasVistasPorQuemPrepara.push(readdirSync(dir));
      const ambiente = {
        id: "amb",
        abrigarProcesso: (...pastaESessao: string[]) => abrigadas.push(pastaESessao),
      } as unknown as Ambiente;
      return Promise.resolve({ agente, cwd: dir, ambiente, prompt: undefined });
    },
    aoEncerrar: () => Promise.resolve(),
  });
  await lancada.fim;

  const { sessao, dir } = lancada;
  assert.deepEqual(pastasVistasPorQuemPrepara, [["saida", "vazio"]]);
  assert.deepEqual(abrigadas, [[dir, sessao.id]]);
  assert.deepEqual(lancamentos, [{ ...agente, ...configuracao_agente, raiz: raizDo(banco), sessao: sessao.id, dir }]);
  fechar();
});

test("o erro de quem prepara vira a falha da execução, com o motivo no log dela", async () => {
  const { banco, fechar } = abrirBancoTemporario();
  const erro = new Error("sem memória da persona");
  const harness = { lerUsoDaSessao: () => [] } as unknown as Harness;
  const lancada = montarSessoesDeAgente({ banco, harness }).lancar({
    contexto: { persona_id: 2 },
    conversa: "nova",
    modo: "interativo",
    limiteMin: 30,
    relogio: relogioDoSistema,
    aoAbrir: () => undefined,
    preparar: () => Promise.reject(erro),
    aoEncerrar: () => Promise.resolve(),
  });
  assert.deepEqual(await lancada.fim, { tipo: "preparacao_falhou", erro });
  assert.match(readFileSync(lancada.log, "utf8"), /preparação falhou: sem memória da persona/);
  fechar();
});

test("a extensão que não existe no pacote do pi falha a preparação, e o agente não sobe sem ela", async () => {
  const { banco, fechar } = abrirBancoTemporario();
  const harness = {
    lancar: () => assert.fail("não deveria subir o agente"),
    lerUsoDaSessao: () => [],
  } as unknown as Harness;
  const lancada = montarSessoesDeAgente({ banco, harness }).lancar({
    contexto: { persona_id: 2 },
    conversa: "nova",
    modo: "interativo",
    limiteMin: 30,
    relogio: relogioDoSistema,
    aoAbrir: () => undefined,
    preparar: ({ dir }) =>
      Promise.resolve({
        agente: { skills: [], extensoes: ["plantao.ts"], ferramentas: [], repositorio: dir },
        cwd: dir,
        ambiente: { id: "amb" } as unknown as Ambiente,
        prompt: undefined,
      }),
    aoEncerrar: () => Promise.resolve(),
  });
  const fim = await lancada.fim;
  assert.equal(fim?.tipo, "preparacao_falhou");
  assert.match(readFileSync(lancada.log, "utf8"), /a extensão "plantao.ts" não existe no pacote do pi/);
  fechar();
});
