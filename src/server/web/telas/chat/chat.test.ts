import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ThreadMessageLike } from "@assistant-ui/react";
import type { TipoPendencia } from "../../../../modulos/ciclo_de_vida/publico.ts";
import {
  type CabecalhoDaDemanda as Cabecalho,
  chaveDa,
  comCursor,
  comResultado,
  corpoDaFerramenta,
  type Dialogo,
  doSistema,
  conversa,
  emFluxo,
  type Entrada,
  type Envio,
  envio,
  erroDaFalha,
  juntarMensagensDoAgente,
  linhaDoDialogo,
  linhasDaExecucao,
  mensagem,
  mensagemDaConversa,
  modeloDe,
  promptDaFabriquinha,
  respostaDoDialogo,
  valorDoSelect,
} from "./chat.ts";
import type { DadosDoChatDaPersona } from "../../../system/api/contrato/sessoes/chat.ts";
import { detalhesDaSessao, etiquetaDoEstado, topoDaSessao } from "./chat-topo.ts";
import { hora } from "../../apresentacao/render.ts";
import { gruposDaMensagem, type ParteDaMensagem, type PassoDaAtividade, resumoDaAtividade } from "./chat-atividade.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));

const T0 = "2026-10-11T10:00:00.000Z";

const pendencia = (tipo: TipoPendencia, motivo = "motivo da Pendência"): Cabecalho["sessao"]["pendencia"] => ({
  tipo,
  item: "I-239",
  motivo,
  acao_esperada: "responder",
  desde: T0,
});

const execucao = (e: Partial<Cabecalho["execucoes"][number]> = {}): Cabecalho["execucoes"][number] => ({
  id: "abcdef12-0000-4000-8000-000000000001",
  trabalho_id: "s",
  inicio: T0,
  falha: false,
  ...e,
});

type TrabalhoGerenciado = Cabecalho["sessao"];

/** A sessão do ticket I-239.T1 (planejar), rodando, com uma execução aberta. */
const cabecalho = (sessao: Partial<TrabalhoGerenciado> = {}, extra: Partial<Cabecalho> = {}): Cabecalho => ({
  origem: "demanda",
  sessao: {
    sessao: "s/1",
    projeto: "loja",
    modo: "interativo",
    execucao: "abcdef12-0000-4000-8000-000000000001",
    estado: "rodando",
    desde: T0,
    dialogos: [],
    ...sessao,
  },
  demanda: "I-239",
  ticket: "I-239.T1",
  etapa: "planejar",
  execucoes: [execucao()],
  pendencias: [],
  ...extra,
});

const dialogo = (d: Record<string, unknown>): Dialogo => ({ type: "extension_ui_request", id: "d1", em: T0, ...d });

test("etiqueta do estado: rodando, aguardando com o tipo da Pendência (bloqueio em vermelho) e terminada", () => {
  const s = cabecalho().sessao;
  assert.equal(etiquetaDoEstado(s), '<span class="pill pill-rodando">rodando</span>');
  assert.equal(etiquetaDoEstado({ ...s, estado: "terminada" }), '<span class="pill pill-neutro">terminada</span>');
  const aguarda = { ...s, estado: "aguardando_humano" as const };
  assert.equal(
    etiquetaDoEstado({ ...aguarda, pendencia: pendencia("gate_humano") }),
    '<span class="pill pill-aguarda">aguarda você · gate</span>',
  );
  assert.equal(
    etiquetaDoEstado({ ...aguarda, pendencia: pendencia("item_bloqueado") }),
    '<span class="pill pill-falha">aguarda você · falha</span>',
  );
  const emDialogo = { ...aguarda, pendencia: pendencia("dialogo_do_agente") };
  assert.equal(etiquetaDoEstado(emDialogo), '<span class="pill pill-aguarda">aguarda você · conversa</span>');
  assert.equal(
    etiquetaDoEstado({ ...emDialogo, dialogos: [dialogo({})] }),
    '<span class="pill pill-aguarda">aguarda você · diálogo</span>',
  );
  assert.equal(etiquetaDoEstado(aguarda), '<span class="pill pill-aguarda">aguarda você · </span>');
});

test("modelo: o fixado na sessão, senão o da última resposta do agente, senão o padrão do pi", () => {
  const resposta = (model?: string): Entrada => ({
    type: "message",
    message: { role: "assistant", provider: "anthropic", ...(model && { model }) },
  });
  assert.equal(
    modeloDe(cabecalho({ modelo: { provedor: "llamacpp", nome: "qwen" } }), [resposta("opus")]),
    "llamacpp / qwen",
  );
  assert.equal(modeloDe(cabecalho(), [resposta("sonnet"), resposta("opus"), { type: "session" }]), "anthropic / opus");
  assert.equal(modeloDe(cabecalho(), [resposta()]), "modelo padrão do pi");
  assert.equal(modeloDe(cabecalho(), []), "modelo padrão do pi");
  assert.equal(modeloDe(cabecalho(), [{ type: "message", message: { role: "user" } }]), "modelo padrão do pi");
  assert.equal(
    modeloDe(cabecalho(), [resposta("sonnet"), resposta("opus"), { type: "message", message: { role: "toolResult" } }]),
    "anthropic / opus",
  );
});

test("topo: a Etapa, a demanda e o ticket, o estado, Abrir a demanda e o botão dos detalhes, sem log nem prompt", () => {
  const html = topoDaSessao(
    cabecalho({ estado: "aguardando_humano", pendencia: pendencia("gate_humano") }, { demanda: "I-<9>" }),
    false,
  );
  assert.match(
    html,
    /^<div class="identificacao-da-sessao"><h1>Planejamento<\/h1><a class="enderecos-da-sessao" href="\/demandas\/I-%3C9%3E">I-&#60;9&#62; · I-239.T1<\/a><span class="pill pill-aguarda">aguarda você · gate<\/span><\/div>/,
  );
  assert.match(html, /<a class="btn btn-fantasma" href="\/demandas\/I-%3C9%3E">Abrir a demanda<\/a>/);
  assert.match(
    html,
    /<button type="button" class="btn btn-icone botao-dos-detalhes" data-alternar-detalhes aria-controls="detalhes-da-sessao" aria-expanded="false" aria-label="Detalhes da sessão"/,
  );
  assert.match(topoDaSessao(cabecalho(), true), /aria-expanded="true"/);
  assert.doesNotMatch(html, /log|prompt|Conversar sobre/);
});

test("detalhes: modo, modelo, esforço, rodada, execução com o tempo e Exportar a conversa", () => {
  const html = detalhesDaSessao(
    cabecalho(
      {},
      {
        rodada: "I-239.R1",
        execucoes: [execucao({ configuracao_agente: { effort: "medium" } })],
      },
    ),
    "anthropic / <opus>",
  );
  assert.match(html, /^<dl class="dados-da-sessao"><dt>Modo<\/dt><dd>interativa · 11\/10, 07:00<\/dd>/);
  assert.match(
    html,
    /<dt>Modelo<\/dt><dd><span class="modelo" title="anthropic \/ &#60;opus&#62;">anthropic \/ &#60;opus&#62;<\/span><\/dd>/,
  );
  assert.match(html, /<dt>Esforço<\/dt><dd>medium<\/dd><dt>Rodada<\/dt><dd><span class="id">I-239.R1<\/span><\/dd>/);
  assert.match(
    html,
    /<dt>Execução<\/dt><dd><span class="id">E-abcdef12<\/span><span class="muted">desde 07:00<\/span><\/dd><\/dl>/,
  );
  assert.match(
    html,
    /<a class="link exportar-a-conversa" href="\/api\/sessoes\/s%2F1\/historico.md" download>Exportar a conversa<\/a>$/,
  );
  const encerrada = detalhesDaSessao(
    cabecalho({}, { execucoes: [execucao({ fim: "2026-10-11T10:05:00.000Z" })] }),
    "m",
  );
  assert.match(encerrada, /<span class="muted">07:00 a 07:05 · 5 min<\/span>/);
  assert.doesNotMatch(encerrada, /Esforço|Rodada|Aguarda você/);
  const semExecucao = detalhesDaSessao(cabecalho({ modo: "autonomo" }, { execucoes: [] }), "m");
  assert.match(semExecucao, /<dd>autônoma<\/dd>/);
  assert.match(semExecucao, /<dd><span class="id">E-abcdef12<\/span><\/dd>/);
});

test("detalhes: as Pendências do cabeçalho com rótulo do tipo, item e motivo escapado, sem lista vazia", () => {
  const pendencias = [
    { ...pendencia("gate_humano"), item: "I-239" },
    { ...pendencia("despacho_parado", "<sem> agendador"), item: "I-239.T2" },
  ] as Cabecalho["pendencias"];
  const html = detalhesDaSessao(cabecalho({}, { pendencias }), "m");
  assert.match(
    html,
    /<section class="pendencias-da-sessao"><h2>Aguarda você<\/h2><ul><li class="pendencia-do-chat" data-tipo="gate_humano" data-item="I-239"><span class="tag">Gate<\/span> <span class="id">I-239<\/span> <span class="muted">motivo da Pendência<\/span><\/li>/,
  );
  assert.match(
    html,
    /data-tipo="despacho_parado" data-item="I-239.T2"><span class="tag">Despacho parado<\/span> <span class="id">I-239.T2<\/span> <span class="muted">&#60;sem&#62; agendador/,
  );
});

test("ticket que volta sozinho: o topo e os detalhes dizem quando, e a falha segue igual à do bloqueado", () => {
  const retomada = { ...pendencia("retomada_automatica", "serviço fora"), volta_em: T0 } as NonNullable<
    Cabecalho["sessao"]["pendencia"]
  >;
  const falha = cabecalho({ estado: "aguardando_humano", pendencia: retomada }, { erro: "serviço fora" });
  assert.equal(
    etiquetaDoEstado(falha.sessao),
    `<span class="pill pill-aguarda">aguarda você · volta sozinho às ${hora(T0)}</span>`,
  );
  assert.match(
    detalhesDaSessao(cabecalho({}, { pendencias: [retomada] as Cabecalho["pendencias"] }), "m"),
    new RegExp(`<span class="muted">Volta sozinho às ${hora(T0)} · serviço fora</span>`),
  );
  assert.equal(erroDaFalha(falha).length, 1);
  assert.match(htmlDe(envio(falha, "steer")), /O ticket falhou; reabra-o na página da demanda/);
});

test("linhas da execução: o início e, terminada, o fim com a duração ou a falha, sem link de log nem de prompt", () => {
  const aberta = linhasDaExecucao(execucao());
  assert.deepEqual(aberta, [
    {
      chave: "inicio-E-abcdef12",
      em: T0,
      html: '<div class="sistema"><span>Execução E-abcdef12 iniciada</span></div>',
    },
  ]);
  const fim = "2026-10-11T10:05:00.000Z";
  assert.deepEqual(linhasDaExecucao(execucao({ fim }))[1], {
    chave: "fim-E-abcdef12",
    em: fim,
    html: '<div class="sistema"><span>Execução E-abcdef12 encerrada · 5 min</span></div>',
  });
  assert.equal(
    linhasDaExecucao(execucao({ fim, falha: true, motivo: "<pi> caiu" }))[1]?.html,
    '<div class="sistema"><span>Execução E-abcdef12 falhou: &#60;pi&#62; caiu</span></div>',
  );
  assert.equal(
    linhasDaExecucao(execucao({ fim, falha: true }))[1]?.html,
    '<div class="sistema"><span>Execução E-abcdef12 falhou</span></div>',
  );
});

test("pergunta do agente no texto: o título e, se houver, a explicação em Markdown", () => {
  assert.deepEqual(linhaDoDialogo(dialogo({ title: "Qual `<ordem>`?" })), {
    chave: "dialogo-d1",
    html: '<div class="pergunta-do-agente"><p class="pergunta-do-agente-titulo">Qual <code>&lt;ordem&gt;</code>?</p></div>',
  });
  assert.match(
    linhaDoDialogo(dialogo({ title: "t", message: "Fica <lento>." })).html,
    /<\/p><div class="md"><p>Fica &lt;lento&gt;.<\/p>\n<\/div><\/div>$/,
  );
});

test("prompt da Fabriquinha: recolhido, com a primeira linha sem a marca de título, e o texto em Markdown", () => {
  const { chave, html } = promptDaFabriquinha("user-1", "\n# Contexto <da> demanda\n\nTexto **forte**");
  assert.equal(chave, "prompt-user-1");
  assert.match(html, /^<details class="prompt-da-fabriquinha"><summary><svg/);
  assert.match(
    html,
    /<span class="prompt-da-fabriquinha-titulo">Prompt da Fabriquinha<\/span><span class="prompt-da-fabriquinha-resumo">Contexto &#60;da&#62; demanda<\/span><\/span><\/summary>/,
  );
  assert.match(
    html,
    /<div class="md"><h1>Contexto &lt;da&gt; demanda<\/h1>\n<p>Texto <strong>forte<\/strong><\/p>\n<\/div><\/details>$/,
  );
  assert.match(promptDaFabriquinha("k", "  \n").html, /prompt-da-fabriquinha-resumo"><\/span>/);
});

test("ferramenta: argumentos em uma linha, resumo do resultado e a saída com ver tudo quando é longa", () => {
  const bash = { id: "t1", name: "bash", arguments: { command: "npm test" } };
  assert.equal(
    corpoDaFerramenta(bash),
    '<summary><span class="nome-f">bash</span><span class="args">npm test</span><span class="res neutro">sem resultado ainda</span></summary>',
  );
  const longa = Array.from({ length: 11 }, (_, i) => `<l${String(i)}>`).join("\n");
  const falhou = corpoDaFerramenta(bash, {
    role: "toolResult",
    isError: true,
    content: [{ type: "text", text: longa }],
  });
  assert.match(falhou, /<span class="res nok">✗ 11 linhas<\/span>/);
  assert.match(falhou, /<pre>&#60;l0&#62;\n/);
  assert.match(falhou, /<button type="button" class="link ver" data-ver-tudo>ver tudo<\/button>$/);
  const read = { id: "t2", name: "read", arguments: { path: "src/a.ts" } };
  assert.match(
    corpoDaFerramenta(read, { role: "toolResult", content: "uma" }),
    /<span class="args">src\/a.ts<\/span><span class="res ok">✓ 1 linha<\/span><\/summary><pre>uma<\/pre>$/,
  );
  assert.match(corpoDaFerramenta(read, { role: "toolResult", content: "a\nb" }), /✓ 2 linhas/);
  const vazia = corpoDaFerramenta(
    { id: "t3", name: "edit", arguments: { trocas: 2 } },
    { role: "toolResult", content: [] },
  );
  assert.match(
    vazia,
    /<span class="args">\{&#34;trocas&#34;:2\}<\/span><span class="res ok">✓ sem saída<\/span><\/summary>$/,
  );
  assert.match(corpoDaFerramenta({ id: "t4", name: "ls" }), /<span class="args">\{\}<\/span>/);
});

test("linha do sistema: o HTML vai em metadata.custom.html e o id é a chave", () => {
  assert.deepEqual(doSistema({ chave: "inicio-E-7", html: '<div class="sistema">x</div>' }), {
    id: "inicio-E-7",
    role: "system",
    content: [{ type: "text", text: "" }],
    metadata: { custom: { html: '<div class="sistema">x</div>' } },
  });
});

test("mensagem: a do Auditor e a do agente com raciocínio, texto e chamadas na ordem, e a parada como linha do sistema", () => {
  assert.deepEqual(mensagem({ role: "user", content: "<b>oi</b> **já**", timestamp: 4 }), [
    { id: "user-4", role: "user", content: [{ type: "text", text: "<b>oi</b> **já**" }] },
  ]);
  const bash = { type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } };
  const resultado = { role: "toolResult", content: "ok" };
  const [agente, parou] = mensagem(
    {
      role: "assistant",
      timestamp: 5,
      content: [
        { type: "thinking", thinking: "penso <x>" },
        { type: "text", text: "Vou [rodar](javascript:alert(1))" },
        { type: "text", text: "  " },
        bash,
        { type: "image" },
      ],
      stopReason: "error",
      errorMessage: "sem <crédito>",
    },
    new Map([["t1", resultado]]),
  );
  assert.deepEqual(agente, {
    id: "assistant-5",
    role: "assistant",
    content: [
      { type: "reasoning", text: "penso <x>" },
      { type: "text", text: "Vou [rodar](javascript:alert(1))" },
      { type: "tool-call", toolCallId: "t1", toolName: "bash", artifact: { chamada: bash, resultado } },
    ],
  });
  assert.deepEqual(
    parou,
    doSistema({
      chave: "assistant-5-parou",
      html: '<div class="sistema"><span>o agente parou com erro: sem &#60;crédito&#62;</span></div>',
    }),
  );
  assert.deepEqual(mensagem({ role: "assistant", content: [], stopReason: "aborted", timestamp: 6 }), [
    doSistema({
      chave: "assistant-6-parou",
      html: '<div class="sistema"><span>o agente foi interrompido</span></div>',
    }),
  ]);
  assert.deepEqual(mensagem({ role: "assistant" }), []);
  assert.deepEqual(mensagem({ role: "toolResult", content: "x" }), [], "o resultado completa a chamada");
});

interface ParteDeTeste {
  type: string;
  artifact?: { resultado?: unknown };
}
const partesDe = (m?: ThreadMessageLike) => m?.content as readonly ParteDeTeste[];

test("comResultado: completa só a chamada do id; o resto da conversa fica como está", () => {
  const chamada = { type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } };
  const [agente = assert.fail("sem mensagem")] = mensagem({
    role: "assistant",
    timestamp: 1,
    content: [{ type: "text", text: "oi" }, chamada, { type: "toolCall", id: "t2", name: "ls" }],
  });
  const resultado = { role: "toolResult", toolCallId: "t1", content: "a" };
  const partes = partesDe(comResultado(agente, resultado));
  assert.equal(partes[0]?.type, "text");
  assert.deepEqual(partes[1]?.artifact, { chamada, resultado });
  assert.equal(partes[2]?.artifact?.resultado, undefined);
  const sistema = doSistema({ chave: "k", html: "" });
  assert.deepEqual(comResultado(sistema, resultado), sistema);
  const texto: ThreadMessageLike = { role: "user", content: "só texto" };
  assert.equal(comResultado(texto, resultado), texto);
});

test("conversa: o prompt recolhido, as mensagens e as linhas das execuções por instante, e os diálogos no fim", () => {
  const c = cabecalho(
    { dialogos: [dialogo({ title: "Seguir?" })] },
    { execucoes: [execucao({ inicio: "2026-10-11T10:00:00.000Z", fim: "2026-10-11T10:09:00.000Z" })] },
  );
  const entrada = (em: string, message: Record<string, unknown>, fabriquinha = false): Entrada => ({
    type: "message",
    timestamp: em,
    message,
    ...(fabriquinha && { fabriquinha: true }),
  });
  const itens = conversa(c, [
    { type: "session", id: "s" },
    entrada("2026-10-11T10:01:00.000Z", { role: "user", content: "# Contexto", timestamp: 1 }, true),
    entrada("2026-10-11T10:02:00.000Z", {
      role: "assistant",
      timestamp: 2,
      content: [{ type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } }],
    }),
    entrada("2026-10-11T10:03:00.000Z", { role: "toolResult", toolCallId: "t1", content: "a", timestamp: 3 }),
    entrada("2026-10-11T10:03:30.000Z", {
      role: "assistant",
      timestamp: 5,
      content: [{ type: "text", text: "Listei." }],
    }),
    entrada("2026-10-11T10:04:00.000Z", { role: "user", content: "oi", timestamp: 4 }),
  ]);
  assert.deepEqual(
    itens.map((i) => i.id),
    ["inicio-E-abcdef12", "prompt-user-1", "assistant-2", "user-4", "fim-E-abcdef12", "dialogo-d1"],
  );
  const [, prompt, agente] = itens;
  assert.deepEqual(prompt, doSistema(promptDaFabriquinha("user-1", "# Contexto")));
  assert.deepEqual(
    partesDe(agente).map((parte) => parte.type),
    ["tool-call", "text"],
  );
  assert.deepEqual(partesDe(agente)[0]?.artifact?.resultado, {
    role: "toolResult",
    toolCallId: "t1",
    content: "a",
    timestamp: 3,
  });
  assert.equal(chaveDa({ role: "assistant", timestamp: 9 }), "assistant-9");
});

test("mensagem da conversa: o prompt da Fabriquinha recolhido; o resto, como o assistant-ui o desenha", () => {
  const doUsuario = { role: "user", content: "# Contexto", timestamp: 1 };
  assert.deepEqual(mensagemDaConversa(doUsuario, true), [doSistema(promptDaFabriquinha("user-1", "# Contexto"))]);
  assert.deepEqual(mensagemDaConversa(doUsuario, undefined), mensagem(doUsuario));
});

test("juntar as do agente: as seguidas numa só, com o id da primeira e a marca de fluxo da última", () => {
  const doAgente = (id: string, texto: string): ThreadMessageLike => ({
    id,
    role: "assistant",
    content: [{ type: "text", text: texto }],
  });
  const linha = doSistema({ chave: "k", html: "" });
  const juntas = juntarMensagensDoAgente([
    doAgente("a1", "um"),
    { id: "a2", role: "assistant", content: "dois" },
    linha,
    doAgente("a3", "três"),
    emFluxo("quatro", ""),
  ]);
  assert.deepEqual(juntas, [
    {
      id: "a1",
      role: "assistant",
      content: [
        { type: "text", text: "um" },
        { type: "text", text: "dois" },
      ],
    },
    linha,
    {
      id: "a3",
      role: "assistant",
      content: [
        { type: "text", text: "três" },
        { type: "text", text: "quatro" },
      ],
      metadata: { custom: { emFluxo: true } },
    },
  ]);
  assert.deepEqual(juntarMensagensDoAgente([{ id: "u", role: "user", content: "oi" }, doAgente("a", "x")]).length, 2);
});

test("em fluxo: o id é fluxo, marcado, o raciocínio só quando há; o cursor no fim do último parágrafo, ou depois do bloco", () => {
  assert.deepEqual(emFluxo("Os **testes**", ""), {
    id: "fluxo",
    role: "assistant",
    content: [{ type: "text", text: "Os **testes**" }],
    metadata: { custom: { emFluxo: true } },
  });
  assert.deepEqual(emFluxo("", "pensando").content, [
    { type: "reasoning", text: "pensando" },
    { type: "text", text: "" },
  ]);
  assert.equal(
    comCursor("<p>Os <strong>testes</strong></p>\n"),
    '<p>Os <strong>testes</strong><span class="cursor"></span></p>',
  );
  assert.equal(comCursor("<ul>\n<li>item</li>\n</ul>\n"), '<ul>\n<li>item</li>\n</ul>\n<span class="cursor"></span>');
  assert.equal(comCursor(""), '<span class="cursor"></span>');
});

/** O envio que é HTML pronto (diálogo, retomada, avisos), sem compositor. */
const htmlDe = (e: Envio): string => {
  assert.ok("html" in e);
  return e.html;
};
/** O envio que é o compositor do assistant-ui: o placeholder e a linha de botões. */
const compositorDe = (e: Envio) => {
  assert.ok("linha" in e);
  return e;
};

test("envio rodando: redirecionar ou enfileirar com a dica do modo, abortar e enviar", () => {
  const { placeholder, linha } = compositorDe(envio(cabecalho(), "follow_up"));
  assert.equal(placeholder, "Mensagem para o agente enquanto ele trabalha");
  assert.match(
    linha,
    /^<div class="segmentado" role="group" aria-label="Como enviar"><button type="button" data-modo="steer" aria-pressed="false" title="Interrompe e redireciona agora">Redirecionar<\/button>/,
  );
  assert.match(linha, /data-modo="follow_up" aria-pressed="true"[^>]*>Enfileirar<\/button><\/div>/);
  assert.match(linha, /<span class="dica-tecla">Entrega quando o agente terminar o passo<\/span>/);
  assert.match(compositorDe(envio(cabecalho(), "steer")).linha, /dica-tecla">Interrompe e redireciona agora/);
  assert.match(
    linha,
    /data-abortar aria-label="Abortar o agente" title="Abortar o agente">.*<button class="botao-redondo botao-de-enviar" aria-label="Enviar" title="Enviar \(Enter\)"><svg/,
  );
  assert.doesNotMatch(linha, /Anexar|Concluir/);
});

test("envio em conversa: só enviar, sem anexar histórico nem concluir", () => {
  const conversa = compositorDe(
    envio(cabecalho({ estado: "aguardando_humano", pendencia: pendencia("dialogo_do_agente") }), "steer"),
  );
  assert.equal(conversa.placeholder, "Responda ao agente");
  assert.match(
    conversa.linha,
    /^<span class="dica-tecla">Enter envia · Shift\+Enter quebra linha<\/span><button class="botao-redondo botao-de-enviar" aria-label="Enviar"/,
  );
  assert.doesNotMatch(conversa.linha, /segmentado|abortar/);
});

test("envio em diálogo: as opções numeradas acima da caixa, o campo do método, Cancelar e Responder", () => {
  const com = (d: Record<string, unknown>) =>
    htmlDe(
      envio(
        cabecalho({ estado: "aguardando_humano", pendencia: pendencia("dialogo_do_agente"), dialogos: [dialogo(d)] }),
        "steer",
      ),
    );
  const select = com({ method: "select", title: "Qual `<ordem>`?", options: ["A <1>", "B"] });
  assert.match(select, /^<form class="dialogo-ext" data-dialogo="d1" data-metodo="select"><div class="opcoes"/);
  assert.doesNotMatch(select, /Qual/);
  assert.match(
    select,
    /<div class="opcoes" role="group" aria-label="Opções"><button type="button" class="opcao" data-opcao="A &#60;1&#62;"><span class="opcao-numero">1<\/span><span class="opcao-texto"><span class="opcao-rotulo">A &#60;1&#62;<\/span><\/span><\/button><button type="button" class="opcao" data-opcao="B"><span class="opcao-numero">2<\/span>/,
  );
  assert.doesNotMatch(select, /checked|textarea|Responder|data-multipla/);
  assert.match(
    select,
    /<div class="caixa-de-mensagem"><div class="linha-1"><span class="dica-tecla">Escolha uma das opções<\/span><button type="button" class="btn btn-fantasma btn-pequeno" data-cancelar>Cancelar<\/button><\/div><\/div><\/form>$/,
  );
  assert.match(com({ method: "select", title: "t" }), /<div class="opcoes" role="group" aria-label="Opções"><\/div>/);
  const unica = com({
    method: "select",
    title: "t",
    options: ["A", "B"],
    pergunta: true,
    descricoes: ["porque <sim>", undefined],
  });
  assert.match(
    unica,
    /<span class="opcao-rotulo">A<\/span><span class="opcao-descricao">porque &#60;sim&#62;<\/span><\/span><\/button>/,
  );
  assert.equal(unica.match(/opcao-descricao/g)?.length, 1);
  assert.match(
    unica,
    /<div class="caixa-de-mensagem"><textarea name="outro" rows="2" aria-label="Outros" placeholder="Ou escreva outra resposta…" required><\/textarea>/,
  );
  assert.match(
    unica,
    /Escolha uma opção ou escreva outra resposta<\/span><button[^>]*data-cancelar>Cancelar<\/button><button class="botao-redondo botao-de-enviar" aria-label="Responder" title="Responder">/,
  );
  const recomendada = com({ method: "select", title: "t", options: ["A", "B"], pergunta: true, recommendedOption: 1 });
  assert.match(
    recomendada,
    /<span class="opcao-rotulo">B<\/span><\/span><span class="opcao-recomendada">Recomendada<\/span><\/button>/,
  );
  assert.doesNotMatch(/data-opcao="A"[^]+?<\/button>/.exec(recomendada)?.[0] ?? "", /opcao-recomendada/);
  const multipla = com({ method: "select", title: "t", options: ["A", "B"], pergunta: true, multiSelect: true });
  assert.match(multipla, /data-metodo="select" data-multipla>/);
  assert.match(
    multipla,
    /<label class="opcao"><input type="checkbox" name="opcao" value="A"><span class="opcao-numero">1<\/span><span class="opcao-texto"><span class="opcao-rotulo">A<\/span><\/span><\/label>/,
  );
  assert.match(
    multipla,
    /<textarea name="outro" rows="2" aria-label="Outros" placeholder="Ou escreva outra resposta…"><\/textarea>/,
  );
  assert.match(multipla, /aria-label="Responder"/);
  assert.match(com({ method: "select", title: "t", options: ["A"], multiSelect: true }), /aria-label="Responder"/);
  const confirm = com({ method: "confirm", title: "Apagar?", message: "Fica <lento>." });
  assert.doesNotMatch(confirm, /Apagar|lento/);
  assert.match(
    confirm,
    /<div class="opcoes" role="radiogroup" aria-label="Opções"><label class="opcao"><input type="radio" name="valor" value="sim" checked><span class="opcao-numero">1<\/span><span class="opcao-texto"><span class="opcao-rotulo">Sim<\/span><\/span><\/label><label class="opcao"><input type="radio" name="valor" value="nao"><span class="opcao-numero">2<\/span>/,
  );
  assert.match(
    confirm,
    /<div class="caixa-de-mensagem"><div class="linha-1"><button[^>]*data-cancelar>Cancelar<\/button><button[^>]*aria-label="Responder"/,
  );
  assert.match(
    com({ method: "input", title: "t", placeholder: "em <s>" }),
    /<div class="caixa-de-mensagem"><input name="valor" aria-label="Resposta" placeholder="em &#60;s&#62;" autocomplete="off">/,
  );
  assert.match(com({ method: "input", title: "t" }), /placeholder=""/);
  assert.match(
    com({ method: "editor", title: "t", prefill: "l1\nl2" }),
    /<textarea name="valor" rows="6" aria-label="Resposta">l1\nl2<\/textarea>/,
  );
  assert.match(com({ method: "editor", title: "t" }), /aria-label="Resposta"><\/textarea>/);
  const outro = com({ method: "notify", title: "t" });
  assert.doesNotMatch(outro, /undefined|Responder|opcoes/);
  assert.match(
    outro,
    /<div class="caixa-de-mensagem"><p class="muted">A Fabriquinha não sabe responder a este pedido \(notify\); cancele para o agente seguir.<\/p><div class="linha-1"><button type="button" class="btn btn-fantasma btn-pequeno" data-cancelar>Cancelar<\/button><\/div><\/div><\/form>$/,
  );
  assert.deepEqual(respostaDoDialogo("confirm", "sim"), { confirmado: true });
  assert.deepEqual(respostaDoDialogo("confirm", "nao"), { confirmado: false });
  assert.deepEqual(respostaDoDialogo("editor", "x"), { valor: "x" });
});

test("valorDoSelect: a outra resposta na única, o JSON da lista na múltipla, nada sem escolha", () => {
  assert.equal(valorDoSelect(false, [], "  por data  "), "por data");
  assert.equal(valorDoSelect(false, [], "  "), undefined);
  assert.equal(valorDoSelect(true, ["A", "B"], ""), '["A","B"]');
  assert.equal(valorDoSelect(true, ["A"], " e mais "), '["A","e mais"]');
  assert.equal(valorDoSelect(true, [], "só outro"), '["só outro"]');
  assert.equal(valorDoSelect(true, [], " "), undefined);
});

test("envio na falha e no gate: o aviso de decidir na página da demanda; terminada: só leitura", () => {
  const aviso = (sessao: Partial<TrabalhoGerenciado>) =>
    htmlDe(envio(cabecalho({ estado: "aguardando_humano", ...sessao }), "steer"));
  assert.equal(
    aviso({ pendencia: pendencia("item_bloqueado") }),
    '<p class="aviso-da-sessao">O ticket falhou; reabra-o na página da demanda, com a instrução para a próxima tentativa.</p>',
  );
  assert.equal(
    aviso({ pendencia: pendencia("gate_humano", "Aprovação do <planejamento> aguarda decisão") }),
    '<p class="aviso-da-sessao">Aprovação do &#60;planejamento&#62; aguarda decisão; decida na página da demanda.</p>',
  );
  assert.equal(
    aviso({ estado: "terminada" }),
    '<p class="aviso-da-sessao">Sessão terminada. A conversa fica só para leitura.</p>',
  );
});

const chamada = (id: string, name: string, args: Record<string, unknown> = {}) => ({
  type: "tool-call",
  artifact: { chamada: { id, name, arguments: args } },
});

test("grupos da mensagem: cada texto sozinho e os raciocínios e as chamadas seguidos numa atividade", () => {
  const resultadoDaFerramenta = { role: "toolResult", content: "ok" };
  const grupos = gruposDaMensagem([
    { type: "reasoning", text: "penso" },
    chamada("t1", "read", { path: "a.ts" }),
    { type: "text", text: "Li." },
    { type: "tool-call", artifact: { chamada: { id: "t2", name: "bash" }, resultado: resultadoDaFerramenta } },
    { type: "image" },
    { type: "text", text: "Pronto." },
  ]);
  assert.deepEqual(grupos, [
    {
      tipo: "atividade",
      chave: "atividade-0",
      passos: [
        { tipo: "raciocinio", texto: "penso" },
        { tipo: "ferramenta", chamada: { id: "t1", name: "read", arguments: { path: "a.ts" } } },
      ],
    },
    { tipo: "texto", chave: "texto-2", texto: "Li." },
    {
      tipo: "atividade",
      chave: "atividade-3",
      passos: [{ tipo: "ferramenta", chamada: { id: "t2", name: "bash" }, resultado: resultadoDaFerramenta }],
    },
    { tipo: "texto", chave: "texto-5", texto: "Pronto." },
  ]);
});

test("resumo da atividade: o que o agente fez, por verbo, na ordem, com as skills à parte e as chamadas com erro", () => {
  const passos = (partes: ParteDaMensagem[]): PassoDaAtividade[] =>
    gruposDaMensagem(partes).flatMap((grupoDaMensagem) =>
      grupoDaMensagem.tipo === "atividade" ? grupoDaMensagem.passos : [],
    );
  const leituraDeSkill = chamada("s", "read", { path: "pacote-pi/skills/plano/SKILL.md" });
  const varios = passos([
    leituraDeSkill,
    { type: "reasoning", text: "x" },
    chamada("b1", "bash", { command: "ls" }),
    chamada("r1", "read", { path: "a.ts" }),
    chamada("r2", "read", { path: "b.ts" }),
    { type: "tool-call", artifact: { chamada: { id: "b2", name: "bash" }, resultado: { isError: true } } },
    chamada("w", "write"),
    chamada("e", "edit"),
    chamada("g", "grep"),
    chamada("f", "find"),
    chamada("l", "ls"),
    chamada("p", "perguntar"),
  ]);
  assert.deepEqual(resumoDaAtividade(varios, false), {
    texto:
      "Leu 1 skill e 2 arquivos, rodou 2 comandos, escreveu 1 arquivo, editou 1 arquivo, fez 2 buscas, listou 1 pasta e usou 1 ferramenta",
    comErro: 1,
  });
  assert.deepEqual(resumoDaAtividade(passos([leituraDeSkill, chamada("s2", "read", { path: "x/SKILL.md" })]), false), {
    texto: "Leu 2 skills",
    comErro: 0,
  });
  assert.deepEqual(
    resumoDaAtividade(passos([chamada("b", "bash"), chamada("w", "write")]), true).texto,
    "Rodou 1 comando e escreveu 1 arquivo",
  );
  assert.equal(resumoDaAtividade(passos([chamada("r", "read")]), false).texto, "Leu 1 arquivo");
  assert.equal(resumoDaAtividade([{ tipo: "raciocinio", texto: "x" }], false).texto, "Pensou");
  assert.equal(resumoDaAtividade([{ tipo: "raciocinio", texto: "x" }], true).texto, "Pensando…");
});

test("erro da falha: a última execução, o motivo do ticket escapado e o que ficou; nada fora da falha", () => {
  const falha = cabecalho(
    { estado: "aguardando_humano", pendencia: pendencia("item_bloqueado") },
    { erro: "tempo limite de 30 min <atingido>." },
  );
  assert.deepEqual(erroDaFalha(falha), [
    {
      chave: "falha-E-abcdef12",
      html: '<div class="erro-bloco" role="alert"><strong>Execução E-abcdef12 falhou:</strong> tempo limite de 30 min &#60;atingido&#62;. O ticket I-239.T1 ficou <strong>falhou</strong>; o trabalho na worktree foi mantido.</div>',
    },
  ]);
  assert.deepEqual(erroDaFalha(cabecalho()), []);
  const itens = conversa({ ...falha, sessao: { ...falha.sessao, dialogos: [dialogo({ title: "t" })] } }, []);
  assert.deepEqual(
    itens.map((i) => i.id),
    ["inicio-E-abcdef12", "falha-E-abcdef12", "dialogo-d1"],
  );
});

type CabecalhoDaPersona = Omit<DadosDoChatDaPersona, "conversa">;

const cabecalhoDaPersona = (estado: CabecalhoDaPersona["sessao"]["estado"]): CabecalhoDaPersona => ({
  origem: "persona",
  persona: { id: 7, nome: "Johnny <Dev>" },
  sessao: {
    sessao: "s/2",
    modo: "interativo",
    execucao: "abcdef12-0000-4000-8000-000000000002",
    estado,
    desde: T0,
    dialogos: [],
  },
  execucoes: [{ ...execucao(), id: "abcdef12-0000-4000-8000-000000000002" }],
});

test("topo da conversa com a persona: o nome dela, o estado, Abrir a persona e os detalhes, sem demanda nem ticket (CA-1)", () => {
  const html = topoDaSessao(cabecalhoDaPersona("aguardando_humano"), false);
  assert.match(
    html,
    /^<div class="identificacao-da-sessao"><h1>Johnny &#60;Dev&#62;<\/h1><span class="pill pill-aguarda">aguarda você · conversa<\/span><\/div>/,
  );
  assert.match(html, /<a class="btn btn-fantasma" href="\/personas\/7">Abrir a persona<\/a>/);
  assert.match(html, /data-alternar-detalhes aria-controls="detalhes-da-sessao" aria-expanded="false"/);
  assert.doesNotMatch(html, /Abrir a demanda|\/demandas\//);
  assert.match(topoDaSessao(cabecalhoDaPersona("rodando"), true), /pill-rodando">rodando<[\s\S]*aria-expanded="true"/);
  assert.match(topoDaSessao(cabecalhoDaPersona("terminada"), false), /pill-neutro">terminada</);
});

test("detalhes da conversa com a persona: modo, execução e Exportar a conversa, sem rodada nem Pendências", () => {
  const html = detalhesDaSessao(cabecalhoDaPersona("rodando"), "m");
  assert.match(html, /<dt>Modo<\/dt><dd>interativa/);
  assert.match(html, /<dt>Execução<\/dt>/);
  assert.match(html, /Exportar a conversa/);
  assert.doesNotMatch(html, /Rodada|Aguarda você/);
  assert.deepEqual(erroDaFalha(cabecalhoDaPersona("rodando")), []);
});

test("topo da conversa com a persona: Encerrar a conversa aparece com o agente ocioso ou rodando e some na terminada (CA-9)", () => {
  for (const estado of ["aguardando_humano", "rodando"] as const)
    assert.match(
      topoDaSessao(cabecalhoDaPersona(estado), false),
      /<button [^>]*data-encerrar>Encerrar a conversa<\/button>/,
    );
  assert.doesNotMatch(topoDaSessao(cabecalhoDaPersona("terminada"), false), /Encerrar a conversa/);
});
