/**
 * Um cliente que Sessões não conhece, com dono, ferramentas, extensão, MCP e retomada próprios, só pela interface pública:
 * se atender um cliente novo exigir mudar Sessões, é aqui que aparece.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as dormir } from "node:timers/promises";
import { fabricaDeBancosTemporarios } from "../../../apoio-testes/banco/banco_temporario.ts";
import { AmbienteHostLocal, gestaoQueSoUsa } from "../../../apoio-testes/falsos/ambiente_falso.ts";
import { instalarPiFalso } from "../../../apoio-testes/falsos/pi_falso.ts";
import { relogioDoSistema } from "../../shared/nucleo/relogio.ts";
import { type DonoDaSessao, montarSessoesDeAgente, type PedidoDeSessao } from "./publico.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const VIGIA: DonoDaSessao = { tipo: "vigia", id: "portao-norte", grupo: "predio-1" };
const VIGIA_DO_OUTRO_PREDIO: DonoDaSessao = { tipo: "vigia", id: "portao-norte-2", grupo: "predio-2" };

const pedidoDoVigia = (dono: DonoDaSessao, conversa: PedidoDeSessao["conversa"]): PedidoDeSessao => ({
  dono,
  conversa,
  modo: "interativo",
  limiteMin: 30,
  relogio: relogioDoSistema,
  aoAbrir: () => undefined,
  preparar: ({ dir }) =>
    Promise.resolve({
      agente: {
        skills: [],
        extensoes: ["pergunta.ts"],
        ferramentas: ["read", "perguntar"],
        repositorio: dir,
        instrucoesDeSistema: "Você vigia o portão.",
        mcp: false,
      },
      cwd: dir,
      ambiente: new AmbienteHostLocal(),
      prompt: "quem passou?",
    }),
  aoEncerrar: () => Promise.resolve(),
});

function montarCenario() {
  const { banco, raiz } = abrirBancoTemporario();
  const pi = instalarPiFalso(raiz);
  const sessoes = montarSessoesDeAgente({ banco });
  const conversar = async (dono: DonoDaSessao, conversa: PedidoDeSessao["conversa"]) => {
    const promptsAntes = pi.prompts().length;
    const lancada = sessoes.lancar(pedidoDoVigia(dono, conversa));
    while (
      pi.prompts().length === promptsAntes ||
      sessoes.listar({ sessoes: [lancada.sessao.id] })[0]?.situacao?.ocupado
    )
      await dormir(20);
    await sessoes.encerrar(lancada.execucao.id);
    assert.equal(await lancada.fim, undefined);
    return lancada;
  };
  return { banco, pi, sessoes, conversar };
}

const valorDaOpcao = (argv: readonly string[], opcao: string) => argv[argv.indexOf(opcao) + 1];

test("o agente do cliente novo sobe com as ferramentas, a extensão e o MCP que ele declarou, e retoma a conversa dele", async () => {
  const { pi, sessoes, conversar } = montarCenario();
  const primeira = await conversar(VIGIA, "nova");
  const retomada = await conversar(VIGIA, "retomar_a_mais_recente");
  const outra = await conversar(VIGIA, "nova");

  assert.equal(retomada.sessao.id, primeira.sessao.id);
  assert.notEqual(outra.sessao.id, primeira.sessao.id);
  const inicios = pi.registro().flatMap(({ evento, argv }) => (evento === "inicio" && argv ? [argv] : []));
  assert.deepEqual(
    inicios.map((argv) => valorDaOpcao(argv, "--session-id")),
    [primeira, retomada, outra].map(({ sessao }) => sessao.id),
  );
  for (const argv of inicios) {
    assert.equal(valorDaOpcao(argv, "--tools"), "read,perguntar");
    assert.ok(argv.includes("--no-mcp"));
    assert.ok(argv.some((argumento) => argumento.endsWith("pergunta.ts")));
  }
  assert.deepEqual(
    sessoes
      .listar({ donos: { tipo: VIGIA.tipo, ids: [VIGIA.id] } })
      .map(({ id, dono, execucoes }) => [id, dono, execucoes.length]),
    [
      [primeira.sessao.id, VIGIA, 2],
      [outra.sessao.id, VIGIA, 1],
    ],
  );
});

test("o Uso do cliente novo se lê pelo dono, separado do dos outros tipos, e esquecer o grupo apaga só o dele", async () => {
  const { sessoes, conversar } = montarCenario();
  const doPredio1 = await conversar(VIGIA, "nova");
  const doPredio2 = await conversar(VIGIA_DO_OUTRO_PREDIO, "nova");
  const medir = (tipo: string) => sessoes.metricas({ tipo, grupos: ["predio-1"], periodo: {} });

  const { execucoes, usoPorExecucao } = medir("vigia");
  assert.deepEqual(
    execucoes.map(({ id, dono }) => [id, dono]),
    [[doPredio1.execucao.id, VIGIA]],
  );
  assert.deepEqual([...usoPorExecucao.keys()], [doPredio1.execucao.id]);
  assert.deepEqual(medir("ticket").execucoes, []);

  assert.deepEqual(sessoes.esquecer(["predio-1"]).execucoes, [doPredio1.execucao.id]);
  assert.deepEqual(
    sessoes.listar().map(({ id }) => id),
    [doPredio2.sessao.id],
  );
});

test("a execução que o serviço anterior deixou aberta é encerrada na subida, e o cliente novo é avisado pelo dono dele", async () => {
  const { banco, sessoes, conversar } = montarCenario();
  const { execucao } = await conversar(VIGIA, "nova");
  banco.prepare("UPDATE processo_do_trabalho SET fim = NULL, grupo_processo = NULL WHERE id = ?").run(execucao.id);
  const avisados: DonoDaSessao[] = [];
  await montarSessoesDeAgente({
    banco,
    ambientes: gestaoQueSoUsa(new AmbienteHostLocal()),
    subida: {
      aoEncerrarExecucaoOrfa: (dono) => {
        avisados.push(dono);
      },
    },
  });
  assert.deepEqual(avisados, [VIGIA]);
  assert.deepEqual(sessoes.listar({ abertas: true }), []);
});
