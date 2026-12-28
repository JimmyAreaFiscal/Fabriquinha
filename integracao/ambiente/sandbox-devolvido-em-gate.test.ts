import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  AUDITOR,
  decidirGate,
  esperarPreparacoesDaAprovacao,
  despachoDasEtapas,
  Endereco,
  enviarDemanda,
} from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { modulosDoCicloDeTeste } from "../../apoio-testes/falsos/ambiente_falso.ts";
import { pularSemSbx } from "../../apoio-testes/falsos/sbx_que_cai.ts";
import { caminhoDaWorktreeDemanda, caminhoDaWorktreeRodada } from "../../apoio-testes/repositorio_de_teste.ts";
import { motorDoBanco } from "../../apoio-testes/sessoes_de_teste.ts";
import { montarSessoesDeAgente } from "../../src/modulos/sessoes/publico.ts";
import {
  configuracaoDoAmbiente,
  salvarConfiguracaoDoAmbiente,
} from "../../src/shared/armazenamento/configuracao_do_ambiente.ts";
import {
  demandaEmExecucao,
  despacharComAgente,
  despacho,
  encerrar,
  execucoesDe,
  revisar,
  rodadaDe,
} from "../apoio-execucao.ts";
import {
  base,
  ciclo,
  criarCenario,
  demanda,
  demandaAprovada,
  esperar,
  git,
  LIMITE_COM_A_VAGA_SUBINDO_MS,
  proporPlanoDoAgente,
} from "../apoio.ts";
import type { Cenario } from "../apoio.ts";
import {
  ghFalso,
  instalarSonarFalso,
  ligarContainerAoCenario,
  projetoDeTesteEmContainer,
  raizMontavelNaVaga,
} from "../falsos.ts";
import { abrirSessaoDeAjustes } from "./sessao-de-ajustes.ts";

const gh = ghFalso(base);
await instalarSonarFalso(join(base, "bin"));

const COM_SBX = pularSemSbx();

const despachoComVerificacoesReais = despachoDasEtapas({
  implementacao: { opcoesSonar: { limiteMs: 60_000, intervaloMs: 1 } },
});

/** O cenário com o projeto de teste no container e o conjunto com capacidade de `capacidade` sandboxes. */
async function cenarioComConjunto(t: TestContext, capacidade: number) {
  const c = criarCenario(t, "loja", raizMontavelNaVaga());
  projetoDeTesteEmContainer(c);
  const { pi, gestao } = await ligarContainerAoCenario(t, c);
  salvarConfiguracaoDoAmbiente(c.banco, {
    ...configuracaoDoAmbiente(c.banco),
    capacidade_do_conjunto: capacidade,
  });
  return { c, pi, gestao };
}

/** Quem segura sandbox agora, ordenado: sem ocupantes, nenhum sandbox está alocado. */
const ocupantesDoConjunto = (c: Cenario): string[] =>
  (
    c.banco.prepare("SELECT alocado_para FROM ambiente WHERE estado = 'alocado' ORDER BY alocado_para").all() as {
      alocado_para: string;
    }[]
  ).map((linha) => linha.alocado_para);

const quantidadeDeContainers = (c: Cenario): number =>
  (c.banco.prepare("SELECT count(*) AS total FROM ambiente WHERE estado <> 'eliminado'").get() as { total: number })
    .total;

/** O pi vivo da sessão está ocioso, sem diálogo aberto: a conversa espera o Auditor. */
const conversaOciosa = (c: Cenario, sessao: string): boolean => {
  const situacao = motorDoBanco(c.banco).situacao(sessao);
  return situacao?.dialogos.length === 0 && !situacao.ocupado;
};

/** Leva a demanda ao `gate_planejamento`: o plano chega com o pi na vaga, ele sai, e o sandbox volta ao conjunto. */
async function planejarAteOGate(c: Cenario): Promise<string> {
  const id = await demandaAprovada(c);
  await despacharComAgente(c, despacho(), () => {
    proporPlanoDoAgente(
      c.banco,
      id,
      {
        demanda_id: id,
        criterios: ["CA-1"],
        decisoes: [],
        rodadas: [{ demanda_id: id, rodada_id: 1, titulo: "Rodada 1", e2e: false, criterios: ["CA-1"], depende: [] }],
        tickets: [{ demanda_id: id, ticket_id: 1, rodada_id: 1, titulo: "Ticket 1.1", descricao: "d" }],
      },
      { tipo: "agente", trabalho_id: "execucao-1" },
    );
  });
  assert.equal(demanda(c, id).demanda.estado, "gate_planejamento");
  return id;
}

test(
  "CA-1, CA-2 e CA-3: com o conjunto de 2, duas demandas em gate_planejamento não ocupam vaga e a rodada da terceira recebe sandbox na worktree que o aprovar preparou",
  COM_SBX,
  async (t) => {
    const { c, pi } = await cenarioComConjunto(t, 2);

    const primeira = await planejarAteOGate(c);
    assert.equal(demanda(c, primeira).demanda.estado, "gate_planejamento");
    assert.deepEqual(ocupantesDoConjunto(c), [], "o sandbox da demanda em gate foi eliminado, sem ocupante");
    assert.ok(existsSync(caminhoDaWorktreeDemanda(c.raiz, c.projeto, primeira)), "a worktree ficou no host");
    const segunda = await planejarAteOGate(c);
    assert.deepEqual(ocupantesDoConjunto(c), []);

    const terceira = await planejarAteOGate(c);
    await decidirGate(
      modulosDoCicloDeTeste(c.banco),
      "gate_planejamento",
      Endereco.daDemanda(terceira),
      { resultado: "aprovado" },
      AUDITOR,
    );
    await esperarPreparacoesDaAprovacao();
    assert.equal(demanda(c, terceira).demanda.estado, "em_execucao");
    assert.deepEqual(ocupantesDoConjunto(c), []);
    const worktreeDaRodada = caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: terceira, rodada_id: 1 });
    assert.ok(existsSync(worktreeDaRodada), "o aprovar preparou a worktree da rodada");

    pi.roteirizar([{ escreve: { "feature.txt": "linha\n" }, uso: null }]);
    await ciclo(c, despachoComVerificacoesReais);
    assert.equal(rodadaDe(c, terceira, 1)?.estado, "revisar_rodada");
    assert.deepEqual(ocupantesDoConjunto(c), [Endereco.daRodada(terceira, 1).toString()]);
    assert.ok(quantidadeDeContainers(c) <= 2);
    assert.equal(git(worktreeDaRodada, "log", "-1", "--format=%an"), "Johnny Dev");
    assert.equal(demanda(c, primeira).demanda.estado, "gate_planejamento");
    assert.equal(demanda(c, segunda).demanda.estado, "gate_planejamento");
  },
);

test(
  "CA-4: a mensagem do Auditor depois da devolução do sandbox aloca outro, retoma o pi com o mesmo session-id na mesma worktree e a resposta chega à conversa",
  COM_SBX,
  async (t) => {
    const { c, pi, gestao } = await cenarioComConjunto(t, 2);
    const { id, ticket, sessao } = await abrirSessaoDeAjustes(c, pi, [
      { resposta: "ajuste em conversa", uso: null },
      { resposta: "voltei depois da devolução", uso: null },
    ]);
    await esperar(
      () => pi.prompts().length === 1 && conversaOciosa(c, sessao),
      "o pi da sessão de ajustes ocioso",
      LIMITE_COM_A_VAGA_SUBINDO_MS,
    );
    const sessoes = montarSessoesDeAgente({ banco: c.banco });
    const primeiraExecucao = execucoesDe(c, ticket).at(-1);
    assert.ok(primeiraExecucao);

    await sessoes.encerrar(primeiraExecucao.id);
    for (const { id: ambienteId } of c.banco.prepare("SELECT id FROM ambiente WHERE estado = 'alocado'").all() as {
      id: string;
    }[])
      await gestao.limpar(ambienteId);
    assert.deepEqual(ocupantesDoConjunto(c), []);

    assert.equal(enviarDemanda(modulosDoCicloDeTeste(c.banco), sessao, "o plano ficou claro?", "prompt"), true);
    await esperar(
      () => pi.prompts().length === 2 && conversaOciosa(c, sessao),
      "a resposta do pi retomado",
      LIMITE_COM_A_VAGA_SUBINDO_MS,
    );
    assert.deepEqual(ocupantesDoConjunto(c), [Endereco.daRodada(id, 1).toString()]);

    const inicios = pi.registro().filter((entrada) => entrada.evento === "inicio");
    assert.equal(inicios.length, 2);
    assert.deepEqual(
      inicios.map((entrada) => entrada.argv?.[entrada.argv.indexOf("--session-id") + 1]),
      [sessao, sessao],
    );
    const [antes, depois] = pi.prompts();
    assert.equal(depois?.cwd, antes?.cwd, "o pi retomado roda na mesma worktree");
    const respostas = sessoes
      .conversa(sessao)
      .entradas.map((entrada) => (entrada as { message?: { role: string; content: unknown } }).message)
      .filter((mensagem) => mensagem?.role === "assistant")
      .map((mensagem) => JSON.stringify(mensagem?.content));
    assert.ok(respostas.some((resposta) => resposta.includes("voltei depois da devolução")));

    const segundaExecucao = execucoesDe(c, ticket).at(-1);
    assert.notEqual(segundaExecucao?.id, primeiraExecucao.id);
    await sessoes.encerrar(String(segundaExecucao?.id));
  },
);

test(
  "e2e da rodada: com o conjunto de 1, o Espaço da demanda não segura vaga enquanto a rodada trabalha, e o encerramento e a integração realocam",
  COM_SBX,
  async (t) => {
    gh.zerar();
    const { c, pi } = await cenarioComConjunto(t, 1);
    const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
    assert.deepEqual(ocupantesDoConjunto(c), []);

    pi.roteirizar([{ escreve: { "feature.txt": "linha\n" }, uso: null }]);
    await ciclo(c, despachoComVerificacoesReais);
    assert.equal(rodadaDe(c, id, 1)?.estado, "revisar_rodada");
    assert.deepEqual(ocupantesDoConjunto(c), [Endereco.daRodada(id, 1).toString()]);

    await revisar(c, id, { resultado: "aprovado" });
    await encerrar(c, id);
    assert.equal(rodadaDe(c, id, 1)?.estado, "gate_pr");
    assert.deepEqual(ocupantesDoConjunto(c), []);

    await decidirGate(
      modulosDoCicloDeTeste(c.banco),
      "gate_pr",
      Endereco.daRodada(id, 1),
      { resultado: "aprovado", nota: 5 },
      AUDITOR,
    );
    assert.equal(rodadaDe(c, id, 1)?.estado, "concluida");
    assert.deepEqual(ocupantesDoConjunto(c), []);
    assert.equal(quantidadeDeContainers(c), 0);
  },
);
