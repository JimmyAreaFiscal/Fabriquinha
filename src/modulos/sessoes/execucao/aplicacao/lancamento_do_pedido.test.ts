/** O lançamento grava a sessão com o dono de quem a pediu, e retoma ou abre outra como o pedido diz. */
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
import type { DonoDaSessao } from "../nucleo/sessao.ts";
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

const TICKET: DonoDaSessao = { tipo: "ticket", id: "I-1.T1", grupo: "I-1" };
const PERSONA: DonoDaSessao = { tipo: "persona", id: "2" };

function pedirNoBanco(dono: DonoDaSessao, conversa: PedidoDeSessao["conversa"]) {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const lancamentos: string[] = [];
  const sessoes = montarSessoesDeAgente({ banco, harness: harnessQueViveAteSerParado(lancamentos) });
  const pedir = (persona_id?: number) =>
    sessoes.lancar({
      dono,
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

test("CA-8: a sessão é gravada com o dono do pedido, e o pedido seguinte dele a retoma", async () => {
  const { banco, fechar, pedir, encerrar } = pedirNoBanco(TICKET, "retomar_a_mais_recente");
  const primeira = pedir();
  await encerrar(primeira);
  const segunda = pedir();
  await encerrar(segunda);

  assert.equal(segunda.sessao.id, primeira.sessao.id);
  assert.partialDeepStrictEqual(primeira.sessao, { dono: TICKET, id: primeira.sessao.id, modo: "interativo" });
  assert.deepEqual(
    {
      ...banco
        .prepare("SELECT dono_tipo, dono_id, dono_grupo FROM trabalho_agentico WHERE id = ?")
        .get(primeira.sessao.id),
    },
    { dono_tipo: "ticket", dono_id: "I-1.T1", dono_grupo: "I-1" },
  );
  assert.equal(lerSessoesEExecucoes(banco, TICKET).execucoes.length, 2);
  fechar();
});

test("o pedido de conversa nova abre outra sessão do mesmo dono, sem grupo, com a persona da execução", async () => {
  const { banco, fechar, pedir, encerrar } = pedirNoBanco(PERSONA, "nova");
  const primeira = pedir(2);
  await encerrar(primeira);
  const segunda = pedir(2);
  await encerrar(segunda);

  assert.notEqual(segunda.sessao.id, primeira.sessao.id);
  assert.deepEqual(primeira.sessao, {
    dono: PERSONA,
    id: primeira.sessao.id,
    modo: "interativo",
    conversa_referencia: primeira.sessao.id,
  });
  assert.deepEqual(
    banco
      .prepare("SELECT id, dono_tipo, dono_id, dono_grupo FROM trabalho_agentico ORDER BY rowid")
      .all()
      .map((linha) => ({ ...linha })),
    [primeira, segunda].map(({ sessao }) => ({
      id: sessao.id,
      dono_tipo: "persona",
      dono_id: "2",
      dono_grupo: null,
    })),
  );
  assert.deepEqual(
    lerSessoesEExecucoes(banco, PERSONA).execucoes.map((e) => [e.trabalho_id, e.persona_id, e.fim !== undefined]),
    [
      [primeira.sessao.id, 2, true],
      [segunda.sessao.id, 2, true],
    ],
  );
  assert.deepEqual(lerSessoesEExecucoes(banco, TICKET).sessoes, []);
  fechar();
});

test("retomar ou abrir sessão nova é de quem pede, seja qual for o dono", async () => {
  for (const dono of [TICKET, PERSONA]) {
    for (const conversa of ["nova", "retomar_a_mais_recente"] as const) {
      const { fechar, pedir, encerrar } = pedirNoBanco(dono, conversa);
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
    dono: PERSONA,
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
    dono: PERSONA,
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
    dono: PERSONA,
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
