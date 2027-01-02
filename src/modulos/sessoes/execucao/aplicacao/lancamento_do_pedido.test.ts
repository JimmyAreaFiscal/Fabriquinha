/** O lançamento grava a sessão do ticket com a demanda e o ticket, e a conversa com a persona sem eles, sempre nova. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { esperarCondicaoOuFalhar } from "../../../../../apoio-testes/espera_de_condicao.ts";
import {
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import type { Ambiente } from "../../../ambiente/publico.ts";
import type { Harness } from "../../harness/publico.ts";
import { lerSessoesEExecucoes } from "../armazenamento/sessoes_e_execucoes.ts";
import type { ContextoDeTicketOuDeConversa } from "../nucleo/sessao.ts";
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

function pedirNoBanco(contexto: ContextoDeTicketOuDeConversa) {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const lancamentos: string[] = [];
  const sessoes = montarSessoesDeAgente({ banco, harness: harnessQueViveAteSerParado(lancamentos) });
  const pedir = (persona_id?: number) =>
    sessoes.lancar({
      contexto,
      modo: "interativo",
      ...(persona_id !== undefined && { persona_id }),
      limiteMin: 30,
      relogio: relogioDoSistema,
      aoAbrir: () => undefined,
      preparar: ({ sessao, dir }) =>
        Promise.resolve({
          lancamento: {
            tipo: "ticket",
            raiz: dir,
            sessao: sessao.id,
            dir,
            skills: [],
            ferramentas: [],
            modelo: undefined,
            modo: "interativo",
            repositorio: dir,
          },
          cwd: dir,
          ambiente: { id: "amb", processosMorremComOServico: false } as unknown as Ambiente,
          prompt: undefined,
        }),
      aoEncerrar: () => Promise.resolve(),
    });
  let encerradas = 0;
  const encerrar = async (lancada: ReturnType<typeof pedir>) => {
    await esperarCondicaoOuFalhar(
      () => lancamentos.length > encerradas,
      `o lançamento ${String(encerradas + 1)} do pi`,
    ).catch((falha: unknown) => {
      void sessoes.encerrar(lancada.execucao.id);
      throw falha;
    });
    encerradas++;
    await sessoes.encerrar(lancada.execucao.id);
    await lancada.fim;
  };
  return { banco, fechar, pedir, encerrar };
}

test("CA-8: a sessão do ticket é gravada com a demanda e o ticket, e o pedido seguinte a retoma", async () => {
  const contexto = { demanda_id: "I-1", ticket_id: 1 };
  const { banco, fechar, pedir, encerrar } = pedirNoBanco(contexto);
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
  const { banco, fechar, pedir, encerrar } = pedirNoBanco({ persona_id: 2 });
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
