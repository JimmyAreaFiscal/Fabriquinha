import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { donoDoTicket } from "../../../processo/publico.ts";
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
function cenario({ motivoDaRevisao, falaDaRevisao, saida }: Opcoes = {}) {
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
    encerramentos_anteriores: [],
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
  const corrigidoEm = (texto: string) => `CORRIGIDO ${sha.slice(0, 7)}\n${texto}`;
  const prompts: string[] = [];
  const execucoesCobradas: (string | undefined)[] = [];
  const postadas: unknown[][] = [];
  const modulos = modulosDoCicloDeTeste(banco);
  const deps = {
    banco,
    repositorio: {
      ...modulos.repositorio,
      commitsDaDemanda: () => [{ sha, ticket_id: 5, em, persona_id: null }],
      responderThreadDoPR: (_projeto: unknown, ...argumentos: unknown[]) => {
        postadas.push(["responder", ...argumentos]);
        return Promise.resolve();
      },
      resolverThreadDoPR: (_projeto: unknown, ...argumentos: unknown[]) => {
        postadas.push(["resolver", ...argumentos]);
        return Promise.resolve();
      },
    },
    sessoes: {
      ...modulos.sessoes,
      listar: () =>
        falaDaRevisao === undefined
          ? []
          : [
              {
                id: "s1",
                dono: donoDoTicket({ demanda_id: "I-1", ticket_id: 3 }),
                execucoes: [{ id: "e1" }],
              } as never,
            ],
      conversa: () =>
        ({
          entradas: [
            { type: "message", message: { role: "assistant", content: [{ type: "text", text: falaDaRevisao }] } },
            { type: "message", message: { role: "user", content: [{ type: "text", text: "fala do Auditor" }] } },
          ],
        }) as never,
      consultar: ({ prompt, execucao }: { prompt: string; execucao?: string }): Promise<string | undefined> => {
        prompts.push(prompt);
        execucoesCobradas.push(execucao);
        return Promise.resolve(saida ?? corrigidoEm("mudei a validação"));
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
  return { repo: c.repo, banco, deps, ag, projeto, comentario, sha, corrigidoEm, prompts, execucoesCobradas, postadas };
}

test("CA-1: o comentário corrigido recebe a resposta com o commit, sem o commit que não é da demanda", async () => {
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

test("CA-2: sem commit depois do problema, a resposta é a justificativa da revisão, marcada como não corrigido", async () => {
  const c = cenario({
    falaDaRevisao: "o caso já é tratado",
    saida: "  NAO_CORRIGIDO\nNão muda: o caso já é tratado.\n",
  });
  c.deps.repositorio.commitsDaDemanda = () => [];

  const [proposto] = await proporRespostas(c.deps, c.ag, c.projeto, [c.comentario]);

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

test("D-1: duas threads no mesmo arquivo e uma sem arquivo, só a primeira corrigida", async () => {
  const c = cenario();
  c.deps.sessoes.consultar = ({ prompt }) =>
    Promise.resolve(prompt.includes("troque isto") ? c.corrigidoEm("troquei") : "NAO_CORRIGIDO\nfica como está");

  const propostos = await proporRespostas(c.deps, c.ag, c.projeto, [
    c.comentario,
    { ...c.comentario, thread: "T2", texto: "renomeie", linha: 40 },
    { ...c.comentario, thread: "T3", texto: "falta teste", arquivo: undefined, linha: undefined },
  ]);

  assert.deepEqual(
    propostos.map((p) => [p.desfecho, p.resposta]),
    [
      ["corrigido", `Corrigido no commit ${c.sha.slice(0, 7)}. troquei`],
      ["nao_corrigido", "fica como está"],
      ["nao_corrigido", "fica como está"],
    ],
  );
});

test("D-1: a correção feita em outro arquivo conta, e o começo que o modelo já escreveu não se repete", async () => {
  const c = cenario();
  const emOutroArquivo = { ...c.comentario, arquivo: "nunca.py" };
  const jaComPrefixo = `Corrigido no commit ${c.sha.slice(0, 7)}: ajustado`;
  c.deps.sessoes.consultar = () => Promise.resolve(c.corrigidoEm(jaComPrefixo));

  const [proposto] = await proporRespostas(c.deps, c.ag, c.projeto, [emOutroArquivo]);

  assert.equal(proposto?.resposta, jaComPrefixo);
  assert.equal(proposto.desfecho, "corrigido");
});

const novecentasLinhas = Array.from({ length: 900 }, (_, i) => `linha da correção grande ${String(i)}\n`).join("");

type ArquivoCommitado = [arquivo: string, conteudo: string];

async function promptComCorrecoesDepoisDe(conteudoComentado: string, ...correcoes: ArquivoCommitado[]) {
  const c = cenario({ saida: "NAO_CORRIGIDO\nfica como está" });
  commitarArquivo(c.repo, "app.py", conteudoComentado);
  const commits = correcoes.map(([arquivo, conteudo]) => ({
    sha: commitarArquivo(c.repo, arquivo, conteudo),
    ticket_id: 5,
    em,
    persona_id: null,
  }));
  c.deps.repositorio.commitsDaDemanda = () => commits;
  await proporRespostas(c.deps, c.ag, c.projeto, [c.comentario]);
  return c.prompts[0] ?? "";
}

const promptComCorrecoes = (...correcoes: ArquivoCommitado[]) => promptComCorrecoesDepoisDe("original\n", ...correcoes);

test("D-1: a correção mais nova chega ao modelo mesmo quando a antiga sozinha estoura o corte", async () => {
  const prompt = await promptComCorrecoes(
    ["app.py", novecentasLinhas],
    ["app.py", `${novecentasLinhas}lista vazia tratada\n`],
  );

  assert.match(prompt, /\+lista vazia tratada/);
});

test("D-2: a correção antiga grande no arquivo comentado não esconde a nova em outro arquivo", async () => {
  const prompt = await promptComCorrecoes(["app.py", novecentasLinhas], ["validacao.py", "lista vazia tratada\n"]);

  assert.match(prompt, /\+lista vazia tratada/);
});

test("D-2: um commit novo grande e alheio não esconde a correção antiga no arquivo comentado", async () => {
  const prompt = await promptComCorrecoes(["app.py", "lista vazia tratada\n"], ["alheio.py", novecentasLinhas]);

  assert.match(prompt, /\+lista vazia tratada/);
  assert.match(prompt, /\+linha da correção grande 0\n/);
});

const setecentasLinhasEmSeteCommitsAlheios = Array.from({ length: 7 }, (_, commit): ArquivoCommitado => [
  `relatorio_alheio_ao_comentario_${String(commit)}.py`,
  Array.from({ length: 100 }, (_linha, i) => `linha alheia ${String(i)}\n`).join(""),
]);

const importsEFuncaoNoTopo = [
  "from decimal import Decimal, ROUND_HALF_EVEN, localcontext",
  "from collections.abc import Iterable, Mapping, Sequence",
  "def total_da_lista_de_itens(itens: Sequence[Mapping[str, Decimal]]) -> Decimal:",
  "    with localcontext() as contexto_de_arredondamento:",
  "        contexto_de_arredondamento.rounding = ROUND_HALF_EVEN",
  '        valores = (item["preco"] * item["quantidade"] for item in itens)',
  '        total_sem_arredondar = sum(valores, start=Decimal("0"))',
  '        return total_sem_arredondar.quantize(Decimal("0.01"))',
];
const duzentasLinhasNoTopo = Array.from(
  { length: 200 },
  (_, i) => `topo_${String(i)} = "valor novo no topo do arquivo"`,
);

for (const [descricao, linhasNovasNoTopo] of [
  ["dois imports e uma função", importsEFuncaoNoTopo],
  ["duzentas linhas", duzentasLinhasNoTopo],
] as const) {
  test(`D-3: sete commits alheios não cortam a linha 120 corrigida depois de ${descricao} no topo do arquivo comentado`, async () => {
    const linhasOriginais = Array.from(
      { length: 150 },
      (_, i) => `linha_${String(i + 1)} = valor_original_da_linha_${String(i + 1)}`,
    );
    const linhasCorrigidas = linhasOriginais.with(119, "linha_120 = total_da_lista_de_itens(itens)");

    const prompt = await promptComCorrecoesDepoisDe(
      `${linhasOriginais.join("\n")}\n`,
      ["app.py", `${[...linhasNovasNoTopo, ...linhasCorrigidas].join("\n")}\n`],
      ...setecentasLinhasEmSeteCommitsAlheios,
    );

    assert.match(prompt, /\+linha_120 = total_da_lista_de_itens\(itens\)/);
  });
}

test("D-3: com correções grandes no arquivo comentado e fora dele, a pequena chega e o prompt cabe na linha de comando do Windows", async () => {
  const prompt = await promptComCorrecoes(
    ["app.py", novecentasLinhas],
    ["validacao.py", "lista vazia tratada\n"],
    ...setecentasLinhasEmSeteCommitsAlheios,
  );

  assert.match(prompt, /\+lista vazia tratada/);
  assert.ok(prompt.length < 24_000, `o prompt tem ${String(prompt.length)} caracteres`);
});

test("o patch cortado termina com a marca, dentro do limite, e o prompt diz que a falta da linha ali não prova nada", async () => {
  const prompt = await promptComCorrecoes(["app.py", novecentasLinhas], ["validacao.py", "lista vazia tratada\n"]);

  const [instrucoes = "", commits = ""] = prompt.split("Commits feitos depois do comentário:\n");
  const separadoresDasSeisPartes = 5 * "\n\n".length;
  assert.match(instrucoes, /termina em "\[trecho cortado\]" está incompleto: não conclua NAO_CORRIGIDO só porque/);
  assert.match(commits, /\n\[trecho cortado\]\n\ncommit [0-9a-f]+\n/);
  assert.equal(commits.split("[trecho cortado]").length, 2);
  assert.ok(commits.length <= 20_000 + separadoresDasSeisPartes, `os commits têm ${String(commits.length)} caracteres`);
});

test("sem corte, nenhum trecho leva a marca", async () => {
  const prompt = await promptComCorrecoes(["app.py", "lista vazia tratada\n"]);

  const [, commits = ""] = prompt.split("Commits feitos depois do comentário:\n");
  assert.match(commits, /\+lista vazia tratada\n/);
  assert.doesNotMatch(commits, /\[trecho cortado\]/);
});

test("D-1: a reescrita pedida pelo Auditor troca o desfecho", async () => {
  const c = cenario({ saida: "NAO_CORRIGIDO\nesse caso não foi tratado" });
  const pedido = {
    ...c.comentario,
    resposta: `Corrigido no commit ${c.sha.slice(0, 7)}. ok`,
    desfecho: "corrigido" as const,
    indicacao: "isto não foi corrigido",
  };

  const [proposto] = await proporRespostas(c.deps, c.ag, c.projeto, [pedido]);

  assert.equal(proposto?.resposta, "esse caso não foi tratado");
  assert.equal(proposto.desfecho, "nao_corrigido");
});

test("resposta sem decisão, sem texto ou com commit que não é da correção é recusada", async () => {
  const contraditoria = "NAO_CORRIGIDO\nCorrigido no commit abc1234. mudei";
  for (const saida of [undefined, " ", "mudei", "NAO_CORRIGIDO", "CORRIGIDO 0000000\nmudei", contraditoria]) {
    const c = cenario();
    c.deps.sessoes.consultar = () => Promise.resolve(saida);

    await assert.rejects(proporRespostas(c.deps, c.ag, c.projeto, [c.comentario]), ErroDeRegra);
    assert.deepEqual(lerComentariosDoPR(c.banco, D, 1), []);
  }
});

test("CA-6: a reescrita leva a resposta anterior e a indicação, e volta a esperar o Auditor sem a indicação", async () => {
  const c = cenario();
  c.deps.sessoes.consultar = ({ prompt }) => {
    c.prompts.push(prompt);
    return Promise.resolve(c.corrigidoEm("agora cito o teste_cobre"));
  };
  const pedido = { ...c.comentario, resposta: "Corrigido.", indicacao: "cite o teste que cobre a correção" };

  const [proposto] = await proporRespostas(c.deps, c.ag, c.projeto, [pedido]);

  assert.match(c.prompts[0] ?? "", /Resposta anterior:\nCorrigido\./);
  assert.match(c.prompts[0] ?? "", /reescrevê-la: cite o teste que cobre a correção/);
  assert.match(proposto?.resposta ?? "", /agora cito o teste_cobre$/);
  assert.equal(proposto?.estado, "proposta");
  assert.equal(proposto.indicacao, undefined);
  assert.equal(c.postadas.length, 0);
});

test("a proposta que já existe não consulta o modelo de novo", async () => {
  const c = cenario();
  const jaProposto = { ...c.comentario, estado: "proposta" as const, resposta: "r", desfecho: "corrigido" as const };

  assert.deepEqual(await proporRespostas(c.deps, c.ag, c.projeto, [jaProposto]), [jaProposto]);
  assert.equal(c.prompts.length, 0);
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
  const responder = c.deps.repositorio.responderThreadDoPR;
  c.deps.repositorio.responderThreadDoPR = (projeto, ...argumentos) =>
    argumentos[1] === "T2" ? Promise.reject(new Error("az: login")) : responder(projeto, ...argumentos);

  await assert.rejects(postarRespostas(c.deps, c.projeto, [aceito("T1"), aceito("T2")]), /az: login/);

  assert.deepEqual(c.postadas, [
    ["responder", "1", "T1", "r"],
    ["resolver", "1", "T1", "corrigido"],
  ]);
  assert.deepEqual(
    lerComentariosDoPR(c.banco, D, 1).map((x) => [x.thread, x.estado]),
    [["T1", "postada"]],
  );
});

test("D-2: com a resolução recusada a resposta fica respondida, e a nova tentativa só resolve", async () => {
  const c = cenario();
  const aceito = {
    ...c.comentario,
    resposta: "r",
    desfecho: "nao_corrigido" as const,
    estado: "aceita" as const,
  };
  const resolver = c.deps.repositorio.resolverThreadDoPR;
  c.deps.repositorio.resolverThreadDoPR = () => Promise.reject(new Error("recusado"));

  await assert.rejects(postarRespostas(c.deps, c.projeto, [aceito]), /recusado/);
  const respondidos = lerComentariosDoPR(c.banco, D, 1);
  assert.equal(respondidos[0]?.estado, "respondida");

  c.deps.repositorio.resolverThreadDoPR = resolver;
  await postarRespostas(c.deps, c.projeto, respondidos);

  assert.deepEqual(c.postadas, [
    ["responder", "1", "T1", "r"],
    ["resolver", "1", "T1", "nao_corrigido"],
  ]);
  assert.equal(lerComentariosDoPR(c.banco, D, 1)[0]?.estado, "postada");
});
