import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { MetricasPorPersona } from "../../../system/api/contrato/metricas.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";
import { avatarDaPersona, type DadosDaPersona, detalheDaPersona } from "./detalhe-da-persona.ts";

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

test("o cabeçalho traz o avatar, o nome, o papel, o modelo, o esforço, o autor Git e o botão de editar", () => {
  const html = detalheDaPersona(dadosDaPersona, "memoria");
  assert.match(html, /<section class="painel-da-persona superficie" aria-labelledby="titulo-da-persona">/);
  assert.match(
    html,
    /<span class="avatar-persona avatar-no-detalhe avatar-desenvolvimento" aria-hidden="true">De<\/span>/,
  );
  assert.match(
    texto(html),
    /Desenvolvimento Planeja e implementa Editar Modelo claude-sonnet-5-5 Esforço medium Autor Git desenvolvimento@fabriquinha.local Memória/,
  );
  assert.match(html, /<dd title="claude-bridge\/claude-sonnet-5-5">/);
  assert.match(html, /<dd class="mono" title="Desenvolvimento &lt;desenvolvimento@fabriquinha.local&gt;">/);
  assert.match(html, /data-editar="1"/);
});

test("as abas são Memória, Onde atua, Métricas, Prompt base e Histórico, e só a escolhida fica selecionada", () => {
  const html = detalheDaPersona(dadosDaPersona, "atua");
  assert.match(html, /role="tablist" aria-label="Seções da persona"/);
  assert.deepEqual(
    [...html.matchAll(/role="tab"[^>]*>([^<]+)</g)].map(([, rotulo]) => rotulo),
    ["Memória", "Onde atua", "Métricas", "Prompt base", "Histórico"],
  );
  assert.equal(html.match(/aria-selected="true"/g)?.length, 1);
  assert.match(html, /id="aba-da-persona-atua" aria-controls="painel-da-aba-da-persona" aria-selected="true"/);
  assert.match(html, /role="tabpanel" id="painel-da-aba-da-persona" aria-labelledby="aba-da-persona-atua"/);
});

test("a memória lista cada arquivo com a primeira linha, a versão, a origem e o instante", () => {
  const html = detalheDaPersona(dadosDaPersona, "memoria");
  assert.match(html, /Arquivos por tema, entregues em toda execução desta persona/);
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

test("o avatar das personas cadastradas depois das padrão fica neutro", () => {
  assert.equal(
    avatarDaPersona({ id: 4, nome: "Arquiteta" }),
    '<span class="avatar-persona avatar-na-lista" aria-hidden="true">Ar</span>',
  );
});
