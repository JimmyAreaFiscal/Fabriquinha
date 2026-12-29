import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  EstadoDaConfiguracao,
  EstadoDoAmbiente,
  ProjetoCadastrado,
} from "../../../system/api/contrato/configuracao.ts";
import {
  agendador,
  ambiente,
  confirmacaoDeEliminar,
  confirmacaoDeRemover,
  conteudoDasPastas,
  dialogoDePastas,
  errosDasLinhasSemPersona,
  errosDoZod,
  formularioDeProjeto,
  menu,
  NOVO,
  pagina,
  projetoInexistente,
  rascunhoDe,
  selecao,
} from "./configuracao.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));

process.env.TZ = "America/Sao_Paulo";

const LOJA: ProjetoCadastrado = {
  nome: "loja",
  harness: "pi",
  raiz_git: "/code/loja",
  branch_base: "main",
  hospedagem: "github",
  arquivos_de_dependencias: ["requirements.txt", "package.json"],
  etapas: [],
  persona_auditor_automatico: 1,
  verificacoes: {
    preparacao: ["npm run build"],
    instalacao: ["npm ci"],
    fitness: [],
    linguagens: [],
    e2e: [],
    globs: [],
  },
  chave_sonarqube: "loja",
  configuracoes: {},
};

test("rascunhoDe mantém os campos editáveis e solta apenas a preparação e a instalação das verificações", () => {
  assert.deepEqual(rascunhoDe(LOJA), {
    nome: "loja",
    raiz_git: "/code/loja",
    branch_base: "main",
    harness: "pi",
    arquivos_de_dependencias: ["requirements.txt", "package.json"],
    hospedagem: "github",
    preparacao: ["npm run build"],
    instalacao: ["npm ci"],
    configuracoes: {},
    auditor_automatico: { persona_id: 1 },
  });
  assert.deepEqual(rascunhoDe({ ...LOJA, effort_auditor_automatico: "high" }).auditor_automatico, {
    persona_id: 1,
    effort: "high",
  });
  assert.deepEqual(
    rascunhoDe({ ...LOJA, modelo_auditor_automatico: { provedor: "claude-bridge", nome: "claude-opus-5-5" } })
      .auditor_automatico,
    { persona_id: 1, modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" } },
  );
  assert.equal("arquivos_de_dependencias" in rascunhoDe({ ...LOJA, arquivos_de_dependencias: undefined }), false);
});

test("selecao: o item do menu pelo endereço", () => {
  assert.deepEqual(selecao(""), { tipo: "agendador" });
  assert.deepEqual(selecao("?projeto=loja%20x"), { tipo: "projeto", nome: "loja x" });
  assert.deepEqual(selecao("?projeto="), { tipo: "agendador" });
  assert.deepEqual(selecao("?novo"), { tipo: "novo" });
  assert.deepEqual(selecao("?avaliacoes"), { tipo: "agendador" });
  assert.deepEqual(selecao("?ambiente"), { tipo: "ambiente" });
});

test("errosDoZod: as mensagens por caminho do prettifyError; sem caminho, na raiz", () => {
  const erros = errosDoZod(
    "✖ Pequeno demais\n  → at fitness[0].nome\n✖ nome repetido\n  → at fitness\n✖ outro\n  → at fitness\n✖ Entrada inválida",
  );
  assert.deepEqual(
    [...erros],
    [
      ["fitness[0].nome", ["Pequeno demais"]],
      ["fitness", ["nome repetido", "outro"]],
      ["", ["Entrada inválida"]],
    ],
  );
  assert.equal(errosDoZod("o corpo não é JSON válido").size, 0);
});

test("menu: Agendador com a marca, um link por projeto com a hospedagem e o novo; o escolhido marcado", () => {
  const ligado = { agendadorAtivo: true, intervaloMin: 5, timeoutMin: 120, ociosidadeMin: 30 };
  const azure = { ...LOJA, nome: "site<x>", hospedagem: "azure-devops" as const };
  const html = menu(ligado, [LOJA, azure], { tipo: "projeto", nome: "loja" });
  assert.match(html, /<a href="\/config">Agendador <span class="pill pill-ok">ligado<\/span><\/a>/);
  assert.match(html, /<a href="\/config\?projeto=loja" aria-current="page">loja<span class="muted hospedagem">GitHub</);
  assert.match(
    html,
    /<a href="\/config\?projeto=site%3Cx%3E">site&#60;x&#62;<span class="muted hospedagem">Azure DevOps</,
  );
  assert.match(html, /<a class="novo" href="\/config\?novo">\+ Novo projeto<\/a>/);

  const desligado = menu({ ...ligado, agendadorAtivo: false }, [], { tipo: "agendador" });
  assert.match(desligado, /<a href="\/config" aria-current="page">Agendador <span class="pill pill-neutro">desligado/);
  assert.doesNotMatch(html, /Auditoria|Avaliaç/);
  assert.match(html, /<a href="\/config\?ambiente">Ambiente<\/a>/);
  assert.match(
    menu(ligado, [], { tipo: "ambiente" }),
    /<a href="\/config\?ambiente" aria-current="page">Ambiente<\/a>/,
  );
  assert.match(menu(ligado, [], { tipo: "novo" }), /<a class="novo" href="\/config\?novo" aria-current="page">/);
});

const ESTADO: EstadoDaConfiguracao = {
  agendadorAtivo: true,
  intervaloMin: 5,
  timeoutMin: 120,
  ociosidadeMin: 30,
  proximaBusca: "2026-10-12T17:35:00.000Z",
};

test("agendador: interruptor, os três tempos e a próxima busca no fuso local; sem painel de execuções autônomas (CA-13)", () => {
  const html = agendador(ESTADO, new Map());
  assert.match(html, /<input type="checkbox" name="agendadorAtivo" checked>/);
  assert.match(
    html,
    /<label for="campo-intervaloMin">Procurar a cada<\/label><span class="com-unidade"><input type="number" id="campo-intervaloMin" name="intervaloMin" value="5" min="1" max="1440"> min/,
  );
  assert.match(html, /name="timeoutMin" value="120" min="10"/);
  assert.match(html, /name="ociosidadeMin" value="30" min="5"/);
  assert.match(html, /<div class="status-ag"><span>Próxima busca às <b>14:35<\/b><\/span><\/div>/);
  assert.doesNotMatch(html, /Executando|execução autônoma|I-\d|T-\d/);

  const parado = agendador(
    { ...ESTADO, agendadorAtivo: false, proximaBusca: null },
    errosDoZod("✖ Pequeno demais: esperava que o número fosse >= 1\n  → at intervaloMin"),
  );
  assert.match(parado, /<input type="checkbox" name="agendadorAtivo">/);
  assert.match(parado, /Desligado: <b>não procura tickets<\/b>/);
  assert.match(
    parado,
    /<div class="num-campo erro">.*aria-invalid="true" aria-describedby="campo-intervaloMin-erro"> min<\/span><span class="msg-erro" id="campo-intervaloMin-erro">Pequeno demais: esperava que o número fosse &#62;= 1<\/span><\/div>/,
  );
});

test("projeto salvo: nome só leitura, hospedagem, preparação e etapas; sem testes, SonarQube e fitness (CA-13)", () => {
  const html = formularioDeProjeto(rascunhoDe(LOJA), { novo: false, erros: new Map() });
  assert.match(html, /^<h2>loja<button [^>]*data-remover-projeto/);
  assert.match(html, /aria-label="Remover o projeto loja">Remover<\/button><\/h2>/);
  assert.match(html, /<input id="campo-nome" name="nome" value="loja" readonly>/);
  assert.match(html, /<input id="campo-hospedagem" value="GitHub" readonly>/);
  assert.match(
    html,
    /<h3>Instalação<\/h3>.*<input class="mono" value="npm ci" placeholder="npm ci" aria-label="Instalação das dependências: comando 1">/,
  );
  assert.match(
    html,
    /<h3>Preparação<\/h3>.*<input class="mono" value="npm run build" placeholder="npm run build" aria-label="Preparação da worktree: comando 1">/,
  );
  assert.match(
    html,
    /<label for="campo-arquivos_de_dependencias">Arquivos de dependências<\/label><textarea id="campo-arquivos_de_dependencias" name="arquivos_de_dependencias" rows="2" placeholder="requirements.txt">requirements.txt\npackage.json<\/textarea>/,
  );
  assert.doesNotMatch(html, /[Ii]magem|[Tt]estes|SonarQube|sonar|[Ff]itness|[i]ssue/);
  assert.match(
    html,
    /<span class="ajuda">Ao salvar, a Fabriquinha confere o repositório, a branch, o remoto.<\/span><button/,
  );
  assert.match(html, /<button type="submit" class="btn btn-primario">Salvar projeto<\/button>/);
});

test("harness: o seletor traz pi e Claude Code com o do projeto marcado, e o erro do campo ao lado (CA-4)", () => {
  const opcoes = (harness: "pi" | "claude-code", erros = new Map<string, string[]>()) =>
    formularioDeProjeto(rascunhoDe({ ...LOJA, harness }), { novo: false, erros });
  assert.match(
    opcoes("pi"),
    /<label for="campo-harness">Harness<\/label><select id="campo-harness" name="harness"><option value="pi" selected>pi<\/option><option value="claude-code">Claude Code<\/option><\/select>/,
  );
  assert.match(opcoes("claude-code"), /<option value="claude-code" selected>Claude Code<\/option>/);
  assert.match(
    opcoes("pi", new Map([["harness", ["valor inválido"]]])),
    /<select id="campo-harness" name="harness"[^>]*aria-invalid="true"[^>]*>.*valor inválido/,
  );
  assert.equal(NOVO.harness, "pi");
});

const PERSONAS = [
  { id: 1, nome: "Desenvolvimento", padrao_de: ["auditor_automatico"] },
  { id: 2, nome: "Revisão", padrao_de: ["revisar_rodada"] },
  { id: 3, nome: "Encerramento", padrao_de: ["planejar"] },
];

const MODELOS = [
  { provedor: "claude-bridge", nome: "claude-opus-5-5" },
  { provedor: "claude-bridge", nome: "claude-sonnet-5-5" },
  { provedor: "github-copilot", nome: "gpt-5" },
];

test("persona e effort por etapa: uma linha por etapa com agente e uma do Auditor automático", () => {
  const html = formularioDeProjeto(
    {
      ...rascunhoDe(LOJA),
      configuracoes: { planejar: { persona_id: 1, effort: "high" }, revisar_rodada: { persona_id: 2 } },
      auditor_automatico: { persona_id: 3, effort: "low" },
    },
    { novo: false, erros: new Map(), personas: PERSONAS },
  );
  assert.match(
    html,
    /<h3>Persona, effort e modelo por etapa <span class="nota">[^<]*<\/span><\/h3><div class="modelos-grade"><span class="modelos-cab" aria-hidden="true">Etapa<\/span><span class="modelos-cab" aria-hidden="true">Persona<\/span><span class="modelos-cab" aria-hidden="true">Effort<\/span><span class="modelos-cab" aria-hidden="true">Provedor<\/span><span class="modelos-cab" aria-hidden="true">Modelo<\/span><label for="campo-configuracoes.planejar.persona_id">Planejar<\/label>/,
  );
  assert.deepEqual(
    [...html.matchAll(/<label for="campo-[a-z_.]+\.persona_id">([^<]+)<\/label>/g)].map((m) => m[1]),
    [
      "Planejar",
      "Implementar",
      "Revisar rodada",
      "Encerrar rodada",
      "Sessão em aberto",
      "Revisar demanda",
      "Resolver conflito",
      "Auditor automático",
    ],
  );
  assert.doesNotMatch(html, /entender_e_desenhar|encerrar_demanda/);
  assert.match(
    html,
    /<select id="campo-configuracoes.planejar.persona_id" name="configuracoes.planejar.persona_id" aria-label="Persona de Planejar"><option value="">persona padrão<\/option><option value="1" selected>Desenvolvimento<\/option><option value="2">Revisão<\/option><option value="3">Encerramento<\/option><\/select>/,
  );
  assert.match(
    html,
    /<select id="campo-configuracoes.revisar_rodada.persona_id"[^>]*><option value="">persona padrão<\/option><option value="1">Desenvolvimento<\/option><option value="2" selected>Revisão<\/option>/,
  );
  assert.match(
    html,
    /<select id="campo-auditor_automatico.persona_id" name="auditor_automatico.persona_id" aria-label="Persona de Auditor automático">.*<option value="3" selected>Encerramento<\/option>/,
  );
  assert.match(
    html,
    /<div class="celula celula-effort"><select id="campo-configuracoes.planejar.effort" name="configuracoes.planejar.effort" aria-label="Effort de Planejar"><option value="">efetivo da persona<\/option><option value="off">off<\/option>.*<option value="high" selected>high<\/option>/,
  );
  assert.match(html, /<select id="campo-auditor_automatico.effort"[^>]*>.*<option value="low" selected>low<\/option>/);
  assert.match(
    html,
    /<select id="campo-configuracoes.implementar.effort" name="configuracoes.implementar.effort" aria-label="Effort de Implementar" class="padrao">/,
  );
  assert.match(
    html,
    /<select id="campo-configuracoes.implementar.persona_id" name="configuracoes.implementar.persona_id" aria-label="Persona de Implementar" class="padrao">/,
  );

  const erro = formularioDeProjeto(rascunhoDe(LOJA), {
    novo: false,
    erros: errosDoZod(
      "✖ inválido\n  → at configuracoes.planejar.effort\n✖ não existe\n  → at auditor_automatico.persona_id",
    ),
    personas: PERSONAS,
  });
  assert.match(
    erro,
    /<div class="celula celula-effort erro"><select id="campo-configuracoes.planejar.effort" [^>]*aria-invalid="true"[^>]*>.*?<\/select><span class="msg-erro" id="campo-configuracoes.planejar.effort-erro">inválido<\/span>/,
  );
  assert.match(
    erro,
    /<div class="celula erro"><select id="campo-auditor_automatico.persona_id" [^>]*aria-invalid="true"[^>]*>.*?<\/select><span class="msg-erro" id="campo-auditor_automatico.persona_id-erro">não existe<\/span>/,
  );
  assert.match(erro, /2 campos com erro/);
});

test('a opção vazia é "persona padrão" só na linha com padrão ativa; nas outras, "escolha uma persona" (CA-15)', () => {
  const html = formularioDeProjeto(NOVO, { novo: true, erros: new Map(), personas: PERSONAS });
  const opcaoVazia = Object.fromEntries(
    [...html.matchAll(/<select id="campo-([a-z_.]+)\.persona_id"[^>]*><option value="">([^<]+)</g)].map(
      ([, linha = "", texto]) => [linha, texto] as const,
    ),
  );
  assert.deepEqual(opcaoVazia, {
    "configuracoes.planejar": "persona padrão",
    "configuracoes.implementar": "escolha uma persona",
    "configuracoes.revisar_rodada": "persona padrão",
    "configuracoes.encerrar_rodada": "escolha uma persona",
    "configuracoes.ajustar_resultado": "escolha uma persona",
    "configuracoes.revisar_demanda": "escolha uma persona",
    "configuracoes.resolver_conflito": "escolha uma persona",
    auditor_automatico: "persona padrão",
  });
});

test("linha sem persona e sem padrão ativa é erro no campo da persona, etapa ou Auditor, mesmo com effort (CA-16)", () => {
  const erros = errosDasLinhasSemPersona(
    {
      ...NOVO,
      configuracoes: {
        implementar: { effort: "high" },
        encerrar_rodada: { persona_id: 2 },
        ajustar_resultado: { persona_id: 2 },
        revisar_demanda: { persona_id: 2 },
        resolver_conflito: { persona_id: 2 },
      },
    },
    [
      { id: 2, nome: "Revisão", padrao_de: ["revisar_rodada"] },
      { id: 3, nome: "Encerramento", padrao_de: [] },
    ],
  );
  assert.deepEqual(Object.fromEntries(erros), {
    "configuracoes.planejar.persona_id": ["escolha uma persona"],
    "configuracoes.implementar.persona_id": ["escolha uma persona"],
    "auditor_automatico.persona_id": ["escolha uma persona"],
  });
});

test('cada linha da grade tem os drop downs de provedor e de modelo, começando em "modelo da persona" (CA-8, CA-9)', () => {
  const html = formularioDeProjeto(
    {
      ...rascunhoDe(LOJA),
      configuracoes: { implementar: { modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" } } },
      auditor_automatico: { persona_id: 1, modelo: { provedor: "github-copilot", nome: "gpt-5" } },
    },
    { novo: false, erros: new Map(), personas: PERSONAS, modelos: MODELOS },
  );
  assert.equal(html.match(/data-provedor-do-modelo/g)?.length, 8);
  assert.match(
    html,
    /<select id="campo-configuracoes.planejar.modelo.provedor" name="configuracoes.planejar.modelo.provedor" data-provedor-do-modelo aria-label="Provedor de Planejar" class="padrao"><option value="" selected>modelo da persona<\/option><option value="claude-bridge">claude-bridge<\/option><option value="github-copilot">github-copilot<\/option><\/select>/,
  );
  assert.match(
    html,
    /<select id="campo-configuracoes.planejar.modelo.nome" name="configuracoes.planejar.modelo.nome" aria-label="Modelo de Planejar" class="padrao" disabled>/,
  );
  assert.match(
    html,
    /<select id="campo-configuracoes.implementar.modelo.provedor"[^>]*><option value="">modelo da persona<\/option><option value="claude-bridge" selected>claude-bridge<\/option>/,
  );
  assert.match(
    html,
    /<select id="campo-configuracoes.implementar.modelo.nome" name="configuracoes.implementar.modelo.nome" aria-label="Modelo de Implementar"><option value="">Escolha o modelo<\/option><option value="claude-opus-5-5" selected>claude-opus-5-5<\/option><option value="claude-sonnet-5-5">claude-sonnet-5-5<\/option><\/select>/,
  );
  assert.match(
    html,
    /<select id="campo-auditor_automatico.modelo.nome"[^>]*><option value="">Escolha o modelo<\/option><option value="gpt-5" selected>gpt-5<\/option><\/select>/,
  );
});

test("com a lista de modelos em falha, a grade desabilita os modelos e mostra a mensagem", () => {
  const html = formularioDeProjeto(rascunhoDe(LOJA), { novo: false, erros: new Map(), personas: PERSONAS });
  assert.match(html, /name="configuracoes.planejar.modelo.provedor"[^>]*disabled>/);
  assert.match(html, /id="campo-configuracoes.planejar.modelo.nome-erro">não foi possível listar os modelos do pi</);
});

test("o formulário do projeto não tem o link do produto nem os usuários simulados, que eram da Simulação (ticket 02)", () => {
  for (const html of [
    formularioDeProjeto(rascunhoDe(LOJA), { novo: false, erros: new Map() }),
    formularioDeProjeto(NOVO, { novo: true, erros: new Map() }),
  ]) {
    assert.doesNotMatch(html, /link_produto|Link do produto|usuarios-simulados|Simulação/);
    assert.match(html, /<\/form>$/);
  }
});

test("o botão Remover só existe no projeto salvo", () => {
  assert.doesNotMatch(formularioDeProjeto(NOVO, { novo: true, erros: new Map() }), /data-remover-projeto/);
});

test("formularioDeProjeto liga à configuração SDLC fora do h2, só no projeto salvo", () => {
  const salvo = formularioDeProjeto(rascunhoDe(LOJA), { novo: false, erros: new Map() });
  assert.match(
    salvo,
    /<\/h2><p class="link-sdlc"><a class="link" href="\/projects\/loja\/sdlc">Configuração SDLC do projeto<\/a>/,
  );
  assert.doesNotMatch(formularioDeProjeto(NOVO, { novo: true, erros: new Map() }), /sdlc/);
});

test("confirmacaoDeRemover: o nome escapado, o que sai junto, Cancelar e Remover projeto", () => {
  const html = confirmacaoDeRemover("<demo>");
  assert.match(html, /<h2 id="titulo-remover">Remover o projeto &#60;demo&#62;<\/h2>/);
  assert.match(html, /O projeto <strong>&#60;demo&#62;<\/strong> será apagado com as demandas, em qualquer estado,/);
  assert.match(html, /<button class="btn">Cancelar<\/button>/);
  assert.match(html, /data-confirmar-remover>Remover projeto<\/button>/);
});

test("novo projeto: o nome editável com a ajuda; os erros ao lado de cada campo e quantos no rodapé", () => {
  const erros = errosDoZod(
    [
      "✖ use letras minúsculas\n  → at nome",
      "✖ caminho absoluto\n  → at raiz_git",
      "✖ Pequeno demais\n  → at preparacao[0]",
      "✖ use caminho relativo à raiz git\n  → at arquivos_de_dependencias[1]",
    ].join("\n"),
  );
  const html = formularioDeProjeto({ ...NOVO, preparacao: [""] }, { novo: true, erros });
  assert.match(html, /^<h2>Novo projeto<\/h2>/);
  assert.match(
    html,
    /<div class="campo erro"><label for="campo-nome">Nome<\/label><input id="campo-nome" name="nome" value="" placeholder="loja-api" aria-invalid="true" aria-describedby="campo-nome-erro"><span class="msg-erro" id="campo-nome-erro">use letras minúsculas<\/span><span class="ajuda">letras minúsculas, números e hífen; não muda depois<\/span><\/div>/,
  );
  assert.match(html, /<div class="campo largo erro"><label for="campo-raiz_git">/);
  assert.match(html, /<input id="campo-hospedagem" value="deduzida do remoto ao salvar" readonly>/);
  assert.match(
    html,
    /<div class="item-lista erro"><input class="mono" value="" placeholder="npm run build" aria-label="Preparação da worktree: comando 1" aria-invalid="true" aria-describedby="campo-preparacao\[0\]-erro">/,
  );
  assert.match(
    html,
    /<textarea id="campo-arquivos_de_dependencias"[^>]* aria-invalid="true" aria-describedby="campo-arquivos_de_dependencias-erro"><\/textarea><span class="msg-erro" id="campo-arquivos_de_dependencias-erro">use caminho relativo à raiz git<\/span>/,
  );
  assert.match(
    html,
    /<span class="msg-erro">4 campos com erro<\/span><button type="button" class="btn" data-cancelar>Cancelar<\/button><button type="submit" class="btn btn-primario">Cadastrar projeto/,
  );
  assert.match(
    formularioDeProjeto(NOVO, {
      novo: true,
      erros: errosDoZod("✖ caminho absoluto\n  → at raiz_git"),
    }),
    /<span class="msg-erro">1 campo com erro<\/span>/,
  );
});

test("a falha que não é de campo (F5, C19) fica no rodapé, junto da nota e da contagem, que ficam", () => {
  const html = formularioDeProjeto(NOVO, {
    novo: true,
    erros: new Map([["nome", ["obrigatório"]]]),
    falha: "o gh não está autenticado <x>",
  });
  assert.match(
    html,
    /<div class="rodape-form"><span class="msg-erro falha" role="alert">o gh não está autenticado &#60;x&#62;<\/span><span class="ajuda">Ao salvar, a Fabriquinha confere o repositório, a branch, o remoto.<\/span><span class="msg-erro">1 campo com erro<\/span><button/,
  );
});

test("página: cabeçalho, menu e painel; projeto do endereço que não existe", () => {
  assert.equal(
    pagina("<nav></nav>", "<h2>x</h2>"),
    '<div class="cabeca-pagina"><h1>Configuração</h1></div><div class="config"><nav></nav><section class="painel-config superficie"><h2>x</h2></section></div>',
  );
  assert.match(
    projetoInexistente("a<b"),
    /O projeto a&#60;b não está cadastrado\. <a class="link" href="\/config\?novo">/,
  );
});

const AMBIENTE: EstadoDoAmbiente = {
  configuracao: {
    tipo: "microvm",
    memoria_maxima_mb: 1024,
    cpus: 1.5,
    capacidade_do_conjunto: 4,
    destinos_de_rede: ["api.anthropic.com:443", "pypi.org:443"],
  },
  conjunto: [
    {
      id: "a-sujo",
      nome_da_vaga: "c1",
      slot: 1,
      instalacao_do_harness: "/pi:1:1",
      imagem: "fabriquinha/loja:abc",
      estado: "sujo",
      alocado_para: null,
      criado_em: "2026-11-09T10:00:00.000Z",
      liberado_em: "2026-11-09T11:30:00.000Z",
      medido: { cpus: 0, memoria_mb: 2.25 },
    },
    {
      id: "a-sem-slot",
      nome_da_vaga: "c2",
      slot: null,
      instalacao_do_harness: null,
      imagem: "alpine",
      estado: "sujo",
      alocado_para: null,
      criado_em: "2026-11-09T10:00:00.000Z",
      liberado_em: null,
    },
    {
      id: "a-<x>",
      nome_da_vaga: "c3",
      slot: 3,
      instalacao_do_harness: "/pi:2:2",
      imagem: "alpine",
      estado: "alocado",
      alocado_para: "I-1",
      criado_em: "2026-11-09T12:00:00.000Z",
      liberado_em: "2026-11-09T11:00:00.000Z",
      medido: { cpus: 1.375, memoria_mb: 1536.4 },
    },
  ],
};

test("CA-3: o tipo de Ambiente oferece só host_local e microvm", () => {
  const html = ambiente(AMBIENTE, new Map());
  const seletor = /<select id="campo-tipo"[^>]*>(.*?)<\/select>/.exec(html)?.[1] ?? "";
  assert.deepEqual(
    [...seletor.matchAll(/<option value="([^"]+)"/g)].map((opcao) => opcao[1]),
    ["host_local", "microvm"],
  );
});

test("ambiente: tipo, limites e uma linha por vaga, com a CPU e a memória medidas; Eliminar só ativo para a suja", () => {
  const html = ambiente(AMBIENTE, new Map());
  assert.match(html, /<h2>Ambiente<\/h2><form class="form" data-ambiente novalidate>/);
  assert.match(html, /<option value="host_local">Host local<\/option><option value="microvm" selected>microvm</);
  assert.match(html, /name="memoria_maxima_mb" value="1024" min="512" step="1"> MB/);
  assert.match(html, /name="cpus" value="1.5" min="0.1" step="any"> CPUs/);
  assert.match(
    html,
    /<label for="campo-destinos_de_rede">Destinos de rede<\/label><textarea id="campo-destinos_de_rede" name="destinos_de_rede" rows="3" placeholder="pypi.org:443">api.anthropic.com:443\npypi.org:443<\/textarea>/,
  );
  assert.doesNotMatch(
    html,
    /name="conjunto"|minimo_do_conjunto|ociosidade_para_eliminar_min|Manter ao menos|Eliminar container livre|Fixo|Variável/,
  );
  assert.match(
    html,
    /<label for="campo-capacidade_do_conjunto">Capacidade do conjunto<\/label><span class="com-unidade"><input type="number" id="campo-capacidade_do_conjunto" name="capacidade_do_conjunto" value="4" min="1" step="1" placeholder="sem limite"> vagas/,
  );
  assert.match(
    html,
    /<thead><tr><th>Id<\/th><th>Vaga<\/th><th>Imagem<\/th><th>Estado<\/th><th>Alocado para<\/th><th>Desde<\/th><th class="num">CPU<\/th><th class="num">Memória<\/th><th><\/th><\/tr><\/thead>/,
  );
  assert.match(
    html,
    /<tr data-ambiente="a-sujo"><td class="mono">a-sujo<\/td><td>Fabriquinha - Slot 1<\/td><td class="mono corta" title="fabriquinha\/loja:abc">fabriquinha\/loja:abc<\/td><td>sujo<\/td><td>—<\/td><td>09\/11\/2026,? 08:30<\/td><td class="num">0,00 CPUs<\/td><td class="num">2 MB<\/td><td><button type="button" class="btn btn-perigo" data-eliminar="a-sujo" aria-label="Eliminar a vaga a-sujo">Eliminar<\/button>/,
  );
  assert.match(
    html,
    /<tr data-ambiente="a-sem-slot"><td class="mono">a-sem-slot<\/td><td>—<\/td>.*<td>sujo<\/td><td>—<\/td><td>09\/11\/2026,? 07:00<\/td><td class="num">—<\/td><td class="num">—<\/td><td><button[^>]*>Eliminar</,
  );
  assert.match(
    html,
    /<tr data-ambiente="a-&#60;x&#62;">.*<td>Fabriquinha - Slot 3<\/td>.*<td>alocado<\/td><td>I-1<\/td><td>09\/11\/2026,? 09:00<\/td><td class="num">1,38 CPUs<\/td><td class="num">1.536 MB<\/td><td><button[^>]*aria-label="Eliminar a vaga a-&#60;x&#62;" disabled>Eliminar</,
  );
  assert.equal(html.match(/ disabled>/g)?.length, 1);
});

test("ambiente: a capacidade vazia fica sem limite", () => {
  const semLimite = ambiente(
    { ...AMBIENTE, configuracao: { ...AMBIENTE.configuracao, capacidade_do_conjunto: null } },
    new Map(),
  );
  assert.match(semLimite, /name="capacidade_do_conjunto" value="" min="1" step="1" placeholder="sem limite">/);
});

test("ambiente: conjunto vazio e o erro de um limite ao lado do campo", () => {
  const html = ambiente(
    { ...AMBIENTE, conjunto: [] },
    errosDoZod(
      "✖ Pequeno demais: esperava que o número fosse >= 512\n  → at memoria_maxima_mb\n✖ inválido\n  → at tipo",
    ),
  );
  assert.match(html, /<p class="muted">Nenhuma vaga no conjunto.<\/p>/);
  assert.doesNotMatch(html, /<table/);
  assert.match(
    html,
    /aria-invalid="true" aria-describedby="campo-memoria_maxima_mb-erro"> MB<\/span><span class="msg-erro"/,
  );
  assert.match(html, /<select id="campo-tipo" name="tipo" aria-invalid="true" aria-describedby="campo-tipo-erro">/);
});

test("ambiente: o erro de uma linha dos destinos de rede e o das CPUs saem ao lado do campo", () => {
  const html = ambiente(
    AMBIENTE,
    errosDoZod(
      "✖ não é host:porta\n  → at destinos_de_rede[1]\n✖ no tipo microvm o número de CPUs é inteiro\n  → at cpus",
    ),
  );
  assert.match(
    html,
    /aria-invalid="true" aria-describedby="campo-destinos_de_rede-erro">[^<]*<\/textarea><span class="msg-erro" id="campo-destinos_de_rede-erro">não é host:porta<\/span>/,
  );
  assert.match(html, /<span class="msg-erro" id="campo-cpus-erro">no tipo microvm o número de CPUs é inteiro<\/span>/);
});

test("ambiente: duas linhas inválidas dos destinos de rede saem as duas no erro do campo", () => {
  const html = ambiente(
    AMBIENTE,
    errosDoZod("✖ não é host:porta\n  → at destinos_de_rede[0]\n✖ porta fora do intervalo\n  → at destinos_de_rede[2]"),
  );
  assert.match(
    html,
    /<span class="msg-erro" id="campo-destinos_de_rede-erro">não é host:porta; porta fora do intervalo<\/span>/,
  );
});

test("projeto: o erro da lista e os das linhas dos arquivos de dependências saem juntos", () => {
  const html = formularioDeProjeto(NOVO, {
    novo: true,
    erros: errosDoZod(
      "✖ lista repetida\n  → at arquivos_de_dependencias\n✖ use caminho relativo à raiz git\n  → at arquivos_de_dependencias[0]\n✖ arquivo não existe\n  → at arquivos_de_dependencias[1]",
    ),
  });
  assert.match(
    html,
    /<span class="msg-erro" id="campo-arquivos_de_dependencias-erro">lista repetida; use caminho relativo à raiz git; arquivo não existe<\/span>/,
  );
});

test("confirmação de eliminar: o id escapado e o botão que confirma", () => {
  const html = confirmacaoDeEliminar("a<b");
  assert.match(html, /<h2 id="titulo-eliminar">Eliminar a vaga a&#60;b<\/h2>/);
  assert.match(
    html,
    /<button type="button" class="btn btn-perigo-cheio" data-confirmar-eliminar>Eliminar vaga<\/button>/,
  );
});

test("a raiz Git tem o botão de escolher pasta ao lado do campo, que segue editável", () => {
  const html = formularioDeProjeto(NOVO, { novo: true, erros: new Map() });
  assert.match(
    html,
    /<label for="campo-raiz_git">Caminho do repositório<\/label><div class="campo-com-botao"><input class="mono" id="campo-raiz_git" name="raiz_git" value="" placeholder="\/home\/…\/meu-projeto"><button type="button" class="btn" data-abrir-pastas>Escolher pasta…<\/button><\/div>/,
  );
  assert.equal(html.match(/data-abrir-pastas/g)?.length, 1);
});

test("conteudoDasPastas: caminho atual, pasta pai, subpastas com a marca de Git e de inacessível", () => {
  const html = conteudoDasPastas({
    caminho: "/code",
    pai: "/",
    acessivel: true,
    pastas: [
      { nome: "loja", caminho: "/code/loja", repositorioGit: true, acessivel: true },
      { nome: 'a"b', caminho: '/code/a"b', repositorioGit: false, acessivel: false },
    ],
  });
  assert.match(
    html,
    /<code class="mono" data-caminho-atual>\/code<\/code><button type="button" class="btn" data-pasta="\/">↑ Pasta pai<\/button>/,
  );
  assert.match(html, /data-pasta="\/code\/loja">loja<span class="pill pill-ok">git<\/span><\/button>/);
  assert.match(html, /data-pasta="\/code\/a&#34;b">a&#34;b<span class="pill pill-neutro">inacessível<\/span>/);
});

test("conteudoDasPastas: a raiz não tem pasta pai; pasta inacessível avisa e mantém a pasta pai; vazia avisa", () => {
  const raiz = conteudoDasPastas({ caminho: "/", pai: null, acessivel: true, pastas: [] });
  assert.doesNotMatch(raiz, /Pasta pai/);
  assert.match(raiz, /Nenhuma subpasta/);
  const bloqueada = conteudoDasPastas({ caminho: "/root", pai: "/", acessivel: false, pastas: [] });
  assert.match(bloqueada, /role="alert">Pasta inacessível/);
  assert.match(bloqueada, /data-pasta="\/">↑ Pasta pai/);
  assert.doesNotMatch(bloqueada, /lista-pastas/);
});

test("dialogoDePastas: a caixa com o conteúdo, o erro e o Escolher", () => {
  const html = dialogoDePastas();
  assert.match(html, /^<dialog class="dialogo dialogo-pastas" data-dialogo-pastas/);
  assert.match(html, /data-conteudo-pastas><\/div>.*data-erro-pastas hidden.*data-escolher-pasta>Escolher esta pasta/);
});

test("o aviso de que o projeto roda no host só aparece quando a tela manda rodaNoHost", () => {
  const opcoes = { novo: false, erros: new Map() };
  assert.doesNotMatch(formularioDeProjeto(rascunhoDe(LOJA), opcoes), /data-aviso-host/);
  assert.match(
    formularioDeProjeto(rascunhoDe(LOJA), { ...opcoes, rodaNoHost: true }),
    /<p class="msg-erro" role="status" data-aviso-host>[^<]*roda no host\.<\/p>/,
  );
});
