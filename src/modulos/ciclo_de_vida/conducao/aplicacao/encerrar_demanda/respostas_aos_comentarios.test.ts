import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { abrirBancoTemporario } from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import { commitarArquivo, criarRepositorioDeTeste } from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { gravarAgregadoPronto } from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { registrarProjeto } from "../../../../../../apoio-testes/demandas_de_teste.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { FABRIQUINHA } from "../../../etapas/publico.ts";
import {
  type AgregadoDemanda,
  carregarDemanda,
  type ComentarioDoPR,
  lerComentariosDoPR,
} from "../../../processo/publico.ts";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { postarRespostas, proporRespostas } from "./respostas_aos_comentarios.ts";

const D = "I-206";
const em = "2026-01-01T00:00:00.000Z";
const temporario = mkdtempSync(join(tmpdir(), "fabriquinha-respostas-"));
const bancos: { close: () => void }[] = [];
after(() => {
  for (const banco of bancos) banco.close();
  rmSync(temporario, { recursive: true, force: true });
});

interface Opcoes {
  motivoDaRevisao?: string;
  falaDaRevisao?: string;
  saida?: string | undefined;
}

/** A demanda com o problema do ticket 3, a revisão dele no ticket 4 e um commit que mudou `app.py` no ticket 5. */
function cenario({ motivoDaRevisao, falaDaRevisao, saida = "mudei a validação" }: Opcoes = {}) {
  const c = criarRepositorioDeTeste([], "develop");
  const { banco } = abrirBancoTemporario(c.raiz);
  bancos.push(banco);
  registrarProjeto(banco, {
    nome: "loja",
    branch_base: "develop",
    chave_sonarqube: "k",
    raiz_git: c.repo,
    hospedagem: "github",
    etapas: [],
    verificacoes: {
      fitness: [{ nome: "f", comando: "exit 0", descricao: "d" }],
      linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "exit 0" }],
    },
  });
  const ticket = (ticket_id: number, etapa: string) => ({
    demanda_id: D,
    ticket_id,
    etapa,
    estado: "concluido",
    estado_alterado_em: em,
    criado_por: FABRIQUINHA,
  });
  gravarAgregadoPronto(banco, {
    demanda: {
      id: D,
      projeto: "loja",
      titulo: "Demanda",
      tipo: "funcionalidade",
      descricao: "d",
      estado: "encerrar_demanda",
      estado_alterado_em: em,
      criada_por: { tipo: "externo", ferramenta: "claude", sessao: "s1" },
      enviada: true,
      branch: "fabriquinha/I-206",
    },
    rodadas: [],
    dependencias_rodada: [],
    criterios_citados: [],
    tickets: [ticket(3, "revisar_demanda")],
    tentativas: [],
    dependencias_ticket: [],
    caminhos_ticket: [],
    arquivos_previstos_rodada: [],
    arquivos_previstos_demanda: [],
    versoes_plano: [],
    problemas: [
      {
        demanda_id: D,
        numero: 1,
        origem: "fabriquinha",
        passo: "check_final",
        descricao: "comentário",
        registrado_em: em,
        ticket_id: 3,
      },
    ],
    decisoes: [],
    evidencias: [],
    pull_requests: [],
  } as unknown as AgregadoDemanda);
  const gravado = carregarDemanda(banco, D);
  const ag = {
    ...gravado,
    decisoes:
      motivoDaRevisao === undefined ? [] : [{ ticket_id: 3, resultado: "aprovado", motivo: motivoDaRevisao } as never],
  };
  const sha = commitarArquivo(c.repo, "app.py", "corrigido\n");
  commitarArquivo(c.repo, "outro.py", "outro\n");
  const prompts: string[] = [];
  const execucoesCobradas: (string | undefined)[] = [];
  const postadas: unknown[][] = [];
  const modulos = modulosDoCicloDeTeste(banco);
  const deps = {
    banco,
    repositorio: {
      ...modulos.repositorio,
      commitsDaDemanda: () => [{ sha, ticket_id: 5, em, persona_id: null }],
      responderEResolverThread: (_projeto: unknown, ...argumentos: unknown[]) => {
        postadas.push(argumentos);
        return Promise.resolve();
      },
    },
    sessoes: {
      ...modulos.sessoes,
      listar: () =>
        falaDaRevisao === undefined ? [] : [{ id: "s1", ticket_id: 3, execucoes: [{ id: "e1" }] } as never],
      conversa: () =>
        ({
          entradas: [
            { type: "message", message: { role: "assistant", content: [{ type: "text", text: falaDaRevisao }] } },
            { type: "message", message: { role: "user", content: [{ type: "text", text: "fala do Auditor" }] } },
          ],
        }) as never,
      consultar: ({ prompt, execucao }: { prompt: string; execucao?: string }) => {
        prompts.push(prompt);
        execucoesCobradas.push(execucao);
        return Promise.resolve(saida);
      },
    },
  };
  const comentario: ComentarioDoPR = {
    demanda_id: D,
    pr: 1,
    thread: "T1",
    autor: "ana",
    texto: "troque isto",
    arquivo: "app.py",
    linha: 12,
    url: "https://exemplo.com/1",
    problema: 1,
    estado: "aberto",
  };
  const projeto = { nome: "loja", raiz_git: c.repo, branch_base: "develop", hospedagem: "github" } as never;
  return { banco, deps, ag, projeto, comentario, sha, prompts, execucoesCobradas, postadas };
}

test("CA-1: o comentário cujo arquivo mudou depois do problema recebe a resposta com o commit, sem o outro commit", async () => {
  const c = cenario();

  const [proposto] = await proporRespostas(c.deps, c.ag, c.projeto, [c.comentario]);

  assert.equal(proposto?.resposta, `Corrigido no commit ${c.sha.slice(0, 7)}. mudei a validação`);
  assert.equal(proposto.desfecho, "corrigido");
  assert.equal(proposto.estado, "proposta");
  assert.deepEqual(lerComentariosDoPR(c.banco, D, 1), [proposto]);
  assert.match(c.prompts[0] ?? "", /em app\.py:12:\ntroque isto/);
  assert.match(c.prompts[0] ?? "", /\+corrigido/);
  assert.doesNotMatch(c.prompts[0] ?? "", /outro\.py/);
});

test("CA-2: sem commit no arquivo, a resposta é a justificativa da revisão, marcada como não corrigido", async () => {
  const semMudanca = { arquivo: "nunca.py", linha: undefined };
  const c = cenario({ falaDaRevisao: "o caso já é tratado", saida: "  Não muda: o caso já é tratado.\n" });

  const [proposto] = await proporRespostas(c.deps, c.ag, c.projeto, [{ ...c.comentario, ...semMudanca }]);

  assert.equal(proposto?.resposta, "Não muda: o caso já é tratado.");
  assert.equal(proposto.desfecho, "nao_corrigido");
  assert.match(c.prompts[0] ?? "", /Parecer da revisão:\no caso já é tratado/);
  assert.doesNotMatch(c.prompts[0] ?? "", /fala do Auditor/);
  assert.deepEqual(c.execucoesCobradas, ["e1"]);
  assert.doesNotMatch(c.prompts[0] ?? "", /Commits da correção/);
});

test("o parecer é o motivo da decisão; sem motivo nem conversa, o prompt diz que não há justificativa", async () => {
  const comMotivo = cenario({ motivoDaRevisao: "pipeline instável", falaDaRevisao: "ignorada" });
  await proporRespostas(comMotivo.deps, comMotivo.ag, comMotivo.projeto, [comMotivo.comentario]);
  assert.match(comMotivo.prompts[0] ?? "", /Parecer da revisão:\npipeline instável/);

  const semNada = cenario();
  await proporRespostas(semNada.deps, semNada.ag, semNada.projeto, [semNada.comentario]);
  assert.match(semNada.prompts[0] ?? "", /sem registrar justificativa/);
});

test("o comentário geral conta todos os commits posteriores e não repete o começo que o modelo já escreveu", async () => {
  const c = cenario();
  const geral = { ...c.comentario, arquivo: undefined, linha: undefined };
  const jaComPrefixo = `Corrigido no commit ${c.sha.slice(0, 7)}: ajustado`;
  c.deps.sessoes.consultar = () => Promise.resolve(jaComPrefixo);

  const [proposto] = await proporRespostas(c.deps, c.ag, c.projeto, [geral]);

  assert.equal(proposto?.resposta, jaComPrefixo);
});

test("CA-6: a reescrita leva a resposta anterior e a indicação, e volta a esperar o Auditor sem a indicação", async () => {
  const c = cenario({ saida: "agora cito o teste_cobre" });
  const pedido = { ...c.comentario, resposta: "Corrigido.", indicacao: "cite o teste que cobre a correção" };

  const [proposto] = await proporRespostas(c.deps, c.ag, c.projeto, [pedido]);

  assert.match(c.prompts[0] ?? "", /Resposta anterior:\nCorrigido\./);
  assert.match(c.prompts[0] ?? "", /reescrevê-la: cite o teste que cobre a correção/);
  assert.match(proposto?.resposta ?? "", /agora cito o teste_cobre$/);
  assert.equal(proposto?.estado, "proposta");
  assert.equal(proposto.indicacao, undefined);
  assert.equal(c.postadas.length, 0);
});

test("a proposta que já existe não consulta o modelo de novo, e o modelo sem resposta recusa sem gravar", async () => {
  const c = cenario({ saida: " " });
  const jaProposto = { ...c.comentario, estado: "proposta" as const, resposta: "r", desfecho: "corrigido" as const };

  assert.deepEqual(await proporRespostas(c.deps, c.ag, c.projeto, [jaProposto]), [jaProposto]);
  assert.equal(c.prompts.length, 0);

  await assert.rejects(proporRespostas(c.deps, c.ag, c.projeto, [c.comentario]), ErroDeRegra);
  assert.deepEqual(lerComentariosDoPR(c.banco, D, 1), []);
});

test("CA-9: postar marca uma a uma, e a falha no meio deixa o resto aceito", async () => {
  const c = cenario();
  const aceito = (thread: string) => ({
    ...c.comentario,
    thread,
    resposta: "r",
    desfecho: "corrigido" as const,
    estado: "aceita" as const,
  });
  const responder = c.deps.repositorio.responderEResolverThread;
  c.deps.repositorio.responderEResolverThread = (projeto, ...argumentos) =>
    argumentos[1] === "T2" ? Promise.reject(new Error("az: login")) : responder(projeto, ...argumentos);

  await assert.rejects(postarRespostas(c.deps, c.projeto, [aceito("T1"), aceito("T2")]), /az: login/);

  assert.deepEqual(c.postadas, [["1", "T1", "r", "corrigido"]]);
  assert.deepEqual(
    lerComentariosDoPR(c.banco, D, 1).map((x) => [x.thread, x.estado]),
    [["T1", "postada"]],
  );
});
