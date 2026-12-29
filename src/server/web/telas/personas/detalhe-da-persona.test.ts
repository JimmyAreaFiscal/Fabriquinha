import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { MetricasPorPersona } from "../../../system/api/contrato/metricas.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";
import type { ListaDeEntradasDaMemoria } from "../../../system/api/contrato/personas.ts";
import { ABAS_DA_PERSONA, confirmacaoDeDeletar, type DadosDaPersona, detalheDaPersona } from "./detalhe-da-persona.ts";

import { MEMORIA_SEM_EDICAO } from "./memoria-da-persona.ts";

before(() => {
  definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));
});

const texto = (html: string) =>
  html
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();

const uso: MetricasPorPersona[number]["uso"] = {
  execucoes: 4,
  falhas: 0,
  duracaoMs: 0,
  tokens: { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0, total: 48_100 },
  custo: { conhecido: 0, trabalhosSemCusto: 0, trabalhosComCustoEstimado: 0 },
  textoDoCusto: "US$ 1,20",
};
const metricas: MetricasPorPersona[number] = {
  persona_id: 1,
  nome: "Desenvolvimento",
  papel: "Planeja e implementa",
  media_das_notas_do_pr: 3,
  prs_reprovados: 0,
  reprovacoes_no_planejamento: 1,
  reprovacoes_tecnicas: 2,
  devolucoes_do_auditor: 1,
  uso,
};

const dadosDaPersona: DadosDaPersona = {
  persona: {
    id: 1,
    nome: "Desenvolvimento",
    papel: "Planeja e implementa",
    autor_git: { nome: "Desenvolvimento", email: "desenvolvimento@fabriquinha.local" },
    prompt_base: "Você <desenvolve>.\nCom testes.",
    modelo: { provedor: "claude-bridge", nome: "claude-sonnet-5-5" },
    effort: "medium",
    historico: [
      { campo: "effort", valor_anterior: "medium", valor_novo: "high", alterada_em: "2026-12-10T12:30:00.000Z" },
    ],
  },
  memoria: [
    {
      persona_id: 1,
      arquivo: "testes.md",
      versao: 2,
      conteudo: "\n# Testes <rápidos>\n\nSempre com teste.",
      origem: "usuario",
      em: "2026-12-10T12:30:00.000Z",
    },
    { persona_id: 1, arquivo: "vazio.md", versao: 3, origem: "reversao", em: "2026-12-10T12:30:00.000Z" },
    { persona_id: 1, arquivo: "commits.md", versao: 4, origem: "reprocessamento", em: "2026-12-11T12:30:00.000Z" },
  ],
  projetos: [
    {
      nome: "loja",
      etapas: [
        { etapa: "implementar", persona_id: 1 },
        { etapa: "planejar", persona_id: 1 },
        { etapa: "revisar_rodada", persona_id: 2 },
      ],
      persona_auditor_automatico: 1,
    },
    { nome: "só revisão", etapas: [{ etapa: "revisar_demanda", persona_id: 2 }], persona_auditor_automatico: 2 },
    { nome: "auditor", etapas: [], persona_auditor_automatico: 1 },
  ],
  metricas,
  periodo: { de: "2026-01", ate: "2026-12" },
};

test("o cabeçalho traz o rosto, o nome, o papel, o modelo, o esforço, o autor Git e os botões de gerar outro rosto, de editar e de conversar (CA-1)", () => {
  const html = detalheDaPersona(dadosDaPersona, "memoria");
  assert.match(html, /<section class="painel-da-persona superficie" aria-labelledby="titulo-da-persona">/);
  assert.match(
    html,
    /<img class="avatar-persona avatar-no-detalhe" src="\/api\/personas\/1\/rosto.svg" alt="Rosto de Desenvolvimento">/,
  );
  assert.match(html, /<button type="button" class="btn" data-gerar-rosto="1">Gerar outro rosto<\/button>/);
  assert.match(
    texto(html),
    /Desenvolvimento Planeja e implementa Deletar Gerar outro rosto Editar Conversar Modelo claude-sonnet-5-5 Esforço medium Autor Git desenvolvimento@fabriquinha.local Memória/,
  );
  assert.match(html, /<dd title="claude-bridge\/claude-sonnet-5-5">/);
  assert.match(html, /<dd class="mono" title="Desenvolvimento &lt;desenvolvimento@fabriquinha.local&gt;">/);
  assert.match(html, /data-editar="1"/);
  assert.match(html, /<button type="button" class="btn btn-primario" data-conversar="1">Conversar<\/button>/);
});

test("as abas são Memória, Aprendizados, Feedbacks, Onde atua, Métricas, Prompt base e Histórico, e só a escolhida fica selecionada", () => {
  const html = detalheDaPersona(dadosDaPersona, "atua");
  assert.match(html, /role="tablist" aria-label="Seções da persona"/);
  assert.deepEqual(
    [...html.matchAll(/role="tab"[^>]*>([^<]+)</g)].map(([, rotulo]) => rotulo),
    ["Memória", "Aprendizados", "Feedbacks", "Onde atua", "Métricas", "Prompt base", "Histórico"],
  );
  assert.equal(html.match(/aria-selected="true"/g)?.length, 1);
  assert.match(html, /id="aba-da-persona-atua" aria-controls="painel-da-aba-da-persona" aria-selected="true"/);
  assert.match(html, /role="tabpanel" id="painel-da-aba-da-persona" aria-labelledby="aba-da-persona-atua"/);
});

test("a memória lista cada arquivo com a primeira linha, a versão, a origem e o instante", () => {
  const html = detalheDaPersona(dadosDaPersona, "memoria");
  assert.match(html, /Arquivo único, atualizado no fim de cada demanda e entregue em toda execução desta persona/);
  assert.match(html, /data-abrir="testes.md"/);
  assert.match(html, /<td>2<\/td><td>usuario<\/td><td><time datetime="2026-12-10T12:30:00.000Z">/);
  assert.match(html, /<td>3<\/td><td>reversao<\/td>/);
  assert.match(html, /<td>4<\/td><td>reprocessamento<\/td>/);
});

test("sem arquivo na memória, a aba diz que não há", () => {
  assert.match(detalheDaPersona({ ...dadosDaPersona, memoria: [] }, "memoria"), /Nenhum arquivo na memória\./);
});

test("onde atua: as etapas de cada projeto na ordem do SDLC, o Auditor automático e o link para a alocação", () => {
  const html = detalheDaPersona(dadosDaPersona, "atua");
  assert.match(texto(html), /loja Planejar, Implementar, Auditor automático auditor Auditor automático$/);
  assert.match(html, /href="\/config\?projeto=loja"/);
  assert.doesNotMatch(html, /só revisão/);
});

test("onde atua: sem alocação em nenhum projeto, a aba diz que não há", () => {
  const html = detalheDaPersona({ ...dadosDaPersona, projetos: [] }, "atua");
  assert.match(html, /Não está alocada a nenhuma etapa dos projetos cadastrados\./);
});

test("as métricas do período em cartões, com a nota de uma casa, os tokens compactos e o custo", () => {
  const html = detalheDaPersona(dadosDaPersona, "metricas");
  assert.match(texto(html), /De jan\/26 a dez\/26/);
  assert.match(
    texto(html),
    /Nota média do PR 3,0 PRs reprovados 0 Reprovações no planejamento 1 Reprovações técnicas 2 Devoluções do Auditor 1 Execuções 4 Tokens 48,1 mil Custo US\$ 1,20/,
  );
  assert.doesNotMatch(html, /Sem execuções/);
});

test("sem nota nem execução no período, a nota vira travessão e a aba avisa", () => {
  const semExecucoes = { ...metricas, media_das_notas_do_pr: null, uso: { ...uso, execucoes: 0 } };
  const html = detalheDaPersona({ ...dadosDaPersona, metricas: semExecucoes }, "metricas");
  assert.match(texto(html), /Nota média do PR — /);
  assert.match(html, /Sem execuções registradas com esta persona no período\./);
  assert.match(detalheDaPersona({ ...dadosDaPersona, metricas: undefined }, "metricas"), /Sem métricas no período\./);
});

test("o prompt base sai inteiro e escapado", () => {
  const html = detalheDaPersona(dadosDaPersona, "prompt");
  assert.match(html, /<pre class="prompt-da-persona">Você &#60;desenvolve&#62;\.\nCom testes\.<\/pre>/);
});

test("o histórico mostra o campo antigo → novo com o instante (CA-3)", () => {
  const html = detalheDaPersona(dadosDaPersona, "historico");
  assert.match(html, /<time datetime="2026-12-10T12:30:00.000Z">/);
  assert.match(texto(html), /effort medium → high/);
  const semTrocas = detalheDaPersona(
    { ...dadosDaPersona, persona: { ...dadosDaPersona.persona, historico: [] } },
    "historico",
  );
  assert.match(semTrocas, /Nenhuma alteração desde o cadastro\./);
});

const feedbackPendente: ListaDeEntradasDaMemoria[number] = {
  id: 7,
  persona_id: 1,
  fonte: "feedback",
  texto: "mensagens de commit no <imperativo>",
  demanda_id: "I-349",
  ticket_id: 3,
  artefato_tipo: "commit",
  artefato_id: "abc1234def",
  em: "2026-12-10T12:30:00.000Z",
};
const feedbackIncorporado: ListaDeEntradasDaMemoria[number] = {
  ...feedbackPendente,
  id: 8,
  artefato_tipo: "resposta",
  artefato_id: "E-1@2026-12-10T12:30:00.000Z",
  reprocessamento_id: 2,
};
const comEntradas = (entradas: ListaDeEntradasDaMemoria): DadosDaPersona => ({
  ...dadosDaPersona,
  edicaoDaMemoria: { ...MEMORIA_SEM_EDICAO, entradas },
});

test("o feedback pendente lista o status, o link para a âncora do artefato e as ações de editar e apagar (CA-1, CA-7)", () => {
  const html = detalheDaPersona(
    comEntradas([{ ...feedbackPendente, fonte: "aprendizado", id: 1 }, feedbackPendente]),
    "feedbacks",
  );
  assert.equal(html.match(/data-entrada=/g)?.length, 1);
  assert.match(html, /<li data-entrada="7"><span class="pill pill-neutro">Pendente<\/span>/);
  assert.match(html, /<a href="\/demandas\/I-349#artefato-commit-abc1234def">Commit de I-349<\/a>/);
  assert.match(html, /<pre>mensagens de commit no &#60;imperativo&#62;<\/pre>/);
  assert.match(html, /data-feedback="editar"/);
  assert.match(html, /data-feedback="apagar"/);
  assert.match(
    html,
    /<textarea id="feedback-da-persona-7"[^>]*>mensagens de commit no &#60;imperativo&#62;<\/textarea>/,
  );
  assert.match(html, /data-feedback="salvar"/);
});

test("o feedback incorporado é só leitura e orienta a editar o arquivo da memória (CA-10)", () => {
  const html = detalheDaPersona(comEntradas([feedbackIncorporado]), "feedbacks");
  assert.match(html, /<span class="pill pill-ok">Incorporado<\/span>/);
  assert.match(html, /href="\/demandas\/I-349#artefato-resposta-E-1-2026-12-10T12-30-00-000Z"/);
  assert.match(texto(html), /Já entrou na memória: para mudar, edite o arquivo da memória na aba Memória/);
  assert.doesNotMatch(html, /<textarea|data-feedback=/);
});

test("o feedback sem referência do artefato linka para a página da demanda", () => {
  const semArtefato = { ...feedbackPendente, artefato_tipo: undefined, artefato_id: undefined };
  assert.match(detalheDaPersona(comEntradas([semArtefato]), "feedbacks"), /<a href="\/demandas\/I-349">I-349<\/a>/);
});

test("sem feedback, a aba diz que não há", () => {
  assert.match(detalheDaPersona(dadosDaPersona, "feedbacks"), /Nenhum feedback recebido\./);
});

test("a aba Aprendizados usa a versão atual do memoria.md e, sem carga, diz que não há aprendizado", () => {
  assert.match(detalheDaPersona(dadosDaPersona, "aprendizados"), /Nenhum aprendizado ainda\./);
  const html = detalheDaPersona(
    {
      ...dadosDaPersona,
      aprendizados: {
        itens: [
          {
            tipo: "aprender",
            id: 4,
            versao: 4,
            aprendizado: "rodar só os afetados",
            justificativa: "mais rápido",
            demanda_id: "I-10",
            em: "2026-12-14T10:00:00.000Z",
            conteudo: "x",
            conteudo_anterior: "w",
          },
        ],
        pagina: 0,
        tem_mais: false,
      },
      memoria: [
        {
          persona_id: 1,
          arquivo: "memoria.md",
          versao: 4,
          conteudo: "x",
          origem: "usuario",
          em: "2026-12-14T10:00:00.000Z",
        },
      ],
    },
    "aprendizados",
  );
  assert.match(html, /data-aprendizado="desfazer-aprendizado" data-id="4"/);
});

const deletada: DadosDaPersona = {
  ...comEntradas([feedbackPendente, { ...feedbackIncorporado, id: 8 }]),
  persona: { ...dadosDaPersona.persona, deletada_em: "2026-12-29T12:00:00.000Z" },
  aprendizados: {
    itens: [
      {
        tipo: "refletir",
        id: 7,
        fato: "o teste travou",
        resultado: "falhou",
        conclusao: "rodar isolado",
        justificativa: "evita repetir",
        demanda_id: "I-10",
        lembrancas: 0,
        em: "2026-12-14T10:00:00.000Z",
      },
    ],
    pagina: 0,
    tem_mais: true,
  },
};

test("a persona deletada leva o selo com a data e só o botão Restaurar (CA-12, CA-14)", () => {
  const html = detalheDaPersona(deletada, "memoria");
  assert.match(html, /<span class="pill pill-neutro">Deletada em 29\/12<\/span>/);
  assert.match(html, /<button type="button" class="btn btn-primario" data-restaurar="1">Restaurar<\/button>/);
  assert.doesNotMatch(html, /data-gerar-rosto|data-editar|data-conversar|data-deletar/);
});

test("a persona ativa tem o botão Deletar (CA-1)", () => {
  assert.match(
    detalheDaPersona(dadosDaPersona, "memoria"),
    /<button type="button" class="btn btn-perigo" data-deletar="1">Deletar<\/button>/,
  );
});

const ativas = [
  { id: 1, nome: "Desenvolvimento" },
  { id: 2, nome: "Revisão" },
  { id: 9, nome: "Zé <1>" },
];

test("a confirmação diz o nome e, sem alocação, não pede substituta (CA-1, CA-3)", () => {
  const html = confirmacaoDeDeletar({ id: 9, nome: "Zé <1>" }, dadosDaPersona.projetos, ativas);
  assert.match(
    texto(html),
    /Deletar Zé &#60;1&#62;\? Ela sai da equipe\. O que fez nas demandas continua no histórico, e você pode restaurá-la\. Cancelar Deletar persona/,
  );
  assert.doesNotMatch(html, /<select|disabled/);
});

test("a confirmação da persona alocada lista cada projeto com as etapas e pede a substituta entre as outras ativas (CA-4)", () => {
  const vitrine = {
    nome: "vitrine",
    etapas: [{ etapa: "implementar" as const, persona_id: 1 }],
    persona_auditor_automatico: 2,
  };
  const html = confirmacaoDeDeletar({ id: 1, nome: "Desenvolvimento" }, [...dadosDaPersona.projetos, vitrine], ativas);
  assert.match(
    texto(html),
    /loja Planejar, Implementar, Auditor automático auditor Auditor automático vitrine Implementar Quem/,
  );
  assert.match(html, /<label for="campo-substituta">Quem assume essas etapas<\/label>/);
  assert.match(
    html,
    /<option value="">escolha uma persona<\/option><option value="2">Revisão<\/option><option value="9">Zé &#60;1&#62;<\/option><\/select>/,
  );
  assert.doesNotMatch(html, /disabled/);
});

test("sem outra persona ativa, a confirmação manda cadastrar outra e desabilita o confirmar (CA-7)", () => {
  const html = confirmacaoDeDeletar({ id: 1, nome: "Desenvolvimento" }, dadosDaPersona.projetos, ativas.slice(0, 1));
  assert.match(texto(html), /É preciso cadastrar outra persona antes de deletar esta\./);
  assert.doesNotMatch(html, /<select/);
  assert.match(html, /data-confirmar-delecao disabled>Deletar persona<\/button>/);
});

test("a persona ativa não tem selo nem Restaurar", () => {
  assert.doesNotMatch(detalheDaPersona(dadosDaPersona, "memoria"), /Deletada em|data-restaurar/);
});

test("nenhuma aba da persona deletada tem ação (CA-12)", () => {
  for (const aba of ABAS_DA_PERSONA) {
    assert.doesNotMatch(
      detalheDaPersona(deletada, aba),
      /data-feedback|data-reverter|data-memoria-editar|data-aprendizado="desfazer|<textarea|data-aba="memoria">Memória<\/button><\/p>/,
      aba,
    );
  }
  assert.doesNotMatch(detalheDaPersona(deletada, "feedbacks"), /para mudar|ainda se edita/);
  assert.match(detalheDaPersona(deletada, "feedbacks"), /mensagens de commit[\s\S]*Incorporado/);
  assert.match(detalheDaPersona(deletada, "aprendizados"), /o teste travou[\s\S]*data-aprendizado="mais"/);
});
