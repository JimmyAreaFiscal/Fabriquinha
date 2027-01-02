import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test, type TestContext } from "node:test";
import { setTimeout as dormir } from "node:timers/promises";
import {
  Endereco,
  montarPromptDemanda,
  iniciarExecucaoDemanda,
  interromperExecucaoDemanda,
} from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { iniciarServico, type Servico } from "../../montagem.ts";
import { ConversaComPersonaAberta } from "../contrato/personas.ts";
import { DadosDoChat, type DadosDoChatDaPersona, DadosDoChatDemanda } from "../contrato/sessoes/chat.ts";
import { montarSessoesDeAgente } from "../../../../modulos/sessoes/publico.ts";
import { lerEventosDeInteracao } from "../../../../modulos/ciclo_de_vida/publico.ts";
import {
  gravarAgregadoPronto,
  montarAgregadoDemanda,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { instalarPiFalso } from "../../../../../apoio-testes/falsos/pi_falso.ts";
import { registrarProjeto } from "../../../../../apoio-testes/demandas_de_teste.ts";
import { montarDemandasDoBanco } from "../../banco_da_fabriquinha.ts";
import { modulosDoCicloDeTeste } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import {
  carregarSessoesDoTicket,
  comSessoesDoTicket,
  motorDoBanco,
  donoDoTicket,
} from "../../../../../apoio-testes/sessoes_de_teste.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "fabriquinha-chat-")));
const gitconfig = join(base, "gitconfig");
writeFileSync(gitconfig, "[user]\n\tname = Auditor\n\temail = auditor@exemplo.com\n");
process.env.GIT_CONFIG_GLOBAL = gitconfig;
process.env.GIT_CONFIG_NOSYSTEM = "1";
process.env.PI_CODING_AGENT_DIR = join(base, "pi-agent");
instalarPiFalso(base).roteirizar([{ marcas: true }]);

let servico: Servico;
let origem: string;
const raiz = join(base, "raiz");

before(async () => {
  const livre = createServer().listen(0, "127.0.0.1");
  await once(livre, "listening");
  process.env.FABRIQUINHA_PORTA = String((livre.address() as { port: number }).port);
  livre.close();
  await once(livre, "close");
  origem = `http://127.0.0.1:${process.env.FABRIQUINHA_PORTA}`;
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });
  const bare = join(base, "origin.git");
  const repo = join(base, "repo");
  git(base, "init", "-q", "--bare", bare);
  git(base, "clone", "-q", bare, repo);
  git(repo, "checkout", "-q", "-b", "main");
  writeFileSync(join(repo, "LEIAME"), "loja\n");
  git(repo, "add", "LEIAME");
  git(repo, "commit", "-q", "-m", "início");
  git(repo, "push", "-q", "origin", "main");
  delete process.env.SONAR_HOST_URL;
  servico = await iniciarServico(raiz, join(base, "pacote-bin"));
  registrarProjeto(servico.banco, {
    nome: "loja",
    raiz_git: repo,
    branch_base: "main",
    hospedagem: "github",
    chave_sonarqube: "loja",
  });
});
after(async () => {
  await servico.parar();
  rmSync(base, { recursive: true, force: true });
});

const cookie = () =>
  `fabriquinha=${String(new URL(readFileSync(join(raiz, "web.url"), "utf8")).searchParams.get("token"))}`;

async function pedir(caminho: string, corpo?: unknown): Promise<{ status: number; corpo: unknown; texto: string }> {
  const r = await fetch(`${origem}${caminho}`, {
    method: corpo === undefined ? "GET" : "POST",
    headers: { cookie: cookie(), "sec-fetch-site": "same-origin", "content-type": "application/json" },
    ...(corpo !== undefined && { body: JSON.stringify(corpo) }),
  });
  const texto = await r.text();
  return {
    status: r.status,
    texto,
    corpo: r.headers.get("content-type")?.includes("json") ? JSON.parse(texto) : texto,
  };
}

const postar = (caminho: string, corpo: unknown = {}) => pedir(caminho, corpo);

/** Espera `condicao` ficar verdadeira, até 10 s. */
async function ate(condicao: () => boolean | Promise<boolean>, oQue: string): Promise<void> {
  for (let espera = 0; !(await condicao()); espera += 20) {
    assert.ok(espera < 10_000, `${oQue} não aconteceu em 10 s`);
    await dormir(20);
  }
}

type Evento = Record<string, unknown> & { type: string };

/** Assina o SSE da sessão e junta os eventos que chegam. */
async function assinar(sessao: string) {
  const controle = new AbortController();
  const r = await fetch(`${origem}/api/sessoes/${sessao}/eventos`, {
    headers: { cookie: cookie() },
    signal: controle.signal,
  });
  assert.equal(r.headers.get("content-type"), "text/event-stream; charset=utf-8");
  const eventos: Evento[] = [];
  const corpo = r.body;
  assert.ok(corpo);
  void (async () => {
    let resto = "";
    for await (const parte of corpo.pipeThrough(new TextDecoderStream())) {
      const blocos = (resto + parte).split("\n\n");
      resto = blocos.pop() ?? "";
      for (const bloco of blocos) eventos.push(JSON.parse(bloco.replace(/^data: /, "")) as Evento);
    }
  })().catch(() => undefined);
  return {
    eventos,
    fechar: () => {
      controle.abort();
    },
  };
}

const textos = (conversa: Record<string, unknown>[]) =>
  conversa.map((e) => {
    const m = e.message as { role: string; content: string | { text?: string }[] };
    return `${m.role}: ${typeof m.content === "string" ? m.content : m.content.map((b) => b.text).join("")}`;
  });

test("sessão de ticket da demanda: o chat, o SSE e o histórico saem do serviço da demanda", async () => {
  const em = "2026-01-01T00:00:00.000Z";
  gravarAgregadoPronto(
    servico.banco,
    montarAgregadoDemanda("I-310", "planejar", {
      tentativas: [
        {
          ticket: Endereco.doTicket("I-310", 1),
          numero: 1,
          processo_id: "ed-falhou",
          inicio: em,
          fim: em,
          resultado: { tipo: "interrompida", por: { tipo: "fabriquinha" }, motivo: "a execução anterior falhou" },
        },
      ],
      tickets: [
        {
          demanda_id: "I-310",
          ticket_id: 1,
          etapa: "planejar",
          estado: "em_execucao",
          estado_alterado_em: em,
          criado_por: { tipo: "fabriquinha" },
        },
      ],
    }),
  );
  comSessoesDoTicket(servico.banco, { demanda_id: "I-310", ticket_id: 1 }, (e) => ({
    ...e,
    sessoes: [
      {
        dono: donoDoTicket({ demanda_id: "I-310", ticket_id: 1 }),
        id: "sd-310",
        modo: "interativo",
        conversa_referencia: "sd-310",
      },
    ],
    execucoes: [
      { id: "ed-falhou", trabalho_id: "sd-310", inicio: em, fim: em, falha: true },
      { id: "ed-310", trabalho_id: "sd-310", inicio: em, fim: em, falha: false },
    ],
  }));
  mkdirSync(join(raiz, "sessoes"), { recursive: true });
  const mensagem = (role: string, text: string) => ({
    type: "message",
    message: { role, content: [{ type: "text", text }] },
  });
  writeFileSync(
    join(raiz, "sessoes", "2026-01-01T00-00-00-000Z_sd-310.jsonl"),
    [mensagem("user", "planeje"), mensagem("assistant", "Qual a prioridade?")]
      .map((l) => JSON.stringify(l))
      .join("\n") + "\n",
  );

  const chat = DadosDoChatDemanda.parse((await pedir("/api/sessoes/sd-310")).corpo);
  assert.deepEqual(
    [chat.origem, chat.demanda, chat.rodada, chat.ticket, chat.etapa, chat.sessao.estado, chat.sessao.pendencia?.tipo],
    ["demanda", "I-310", undefined, "I-310.T1", "planejar", "aguardando_humano", "dialogo_do_agente"],
  );
  assert.deepEqual(
    chat.pendencias.map((p) => [p.tipo, p.item, p.acao_esperada]),
    [["dialogo_do_agente", "I-310.T1", "responder"]],
  );
  assert.deepEqual(textos(chat.conversa), ["user: planeje", "assistant: Qual a prioridade?"]);
  assert.deepEqual(
    chat.execucoes.map((execucao) => [execucao.id, execucao.motivo]),
    [
      ["ed-falhou", "a execução anterior falhou"],
      ["ed-310", undefined],
    ],
  );

  const sse = await assinar("sd-310");
  await ate(() => sse.eventos.length > 0, "o retrato");
  const [retrato] = sse.eventos as [Evento & DadosDoChatDemanda];
  assert.deepEqual([retrato.type, retrato.origem, retrato.conversa.length], ["chat", "demanda", 2]);
  motorDoBanco(servico.banco).avisar("sd-310", join(raiz, "log"));
  await ate(() => sse.eventos.length > 1, "o estado novo");
  assert.deepEqual([sse.eventos[1]?.type, sse.eventos[1]?.origem], ["estado", "demanda"]);
  sse.fechar();

  const baixado = await fetch(`${origem}/api/sessoes/sd-310/historico.md`, { headers: { cookie: cookie() } });
  assert.equal(baixado.status, 200);
  assert.equal(baixado.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.equal(baixado.headers.get("content-disposition"), 'attachment; filename="historico-I-310.T1.md"');
  assert.match(
    await baixado.text(),
    /^# Histórico da sessão I-310.T1 \(planejar\)[\s\S]*## Auditor\n\nplaneje[\s\S]*## Agente\n\nQual a prioridade\?/,
  );

  const vazio = await postar("/api/sessoes/sd-310/mensagens", { texto: "   ", modo: "prompt" });
  assert.equal(vazio.status, 422);
  assert.equal((await postar("/api/sessoes/sd-310/mensagens", { texto: "x", modo: "steer" })).status, 409);
  for (const resposta of [{ valor: "x" }, { confirmado: true }, { cancelado: true }]) {
    assert.equal((await postar("/api/sessoes/sd-310/dialogos/d1", resposta)).status, 404);
  }
  assert.equal((await postar("/api/sessoes/sd-310/dialogos/d1", { valor: "x", cancelado: true })).status, 422);
  assert.equal((await postar("/api/sessoes/sd-310/abortar")).status, 409);
});

test("CA-3: a sessão que não é de uma demanda não existe em nenhuma rota do chat (404)", async () => {
  const nada = await pedir("/api/sessoes/sd-nada");
  assert.equal(nada.status, 404);
  assert.match(JSON.stringify(nada.corpo), /a sessão sd-nada não existe[\s\S]*confira o endereço do chat/);
  for (const [caminho, corpo] of [
    ["/api/sessoes/sd-nada/eventos", undefined],
    ["/api/sessoes/sd-nada/historico.md", undefined],
    ["/api/sessoes/sd-nada/mensagens", { texto: "oi", modo: "prompt" }],
    ["/api/sessoes/sd-nada/dialogos/d1", { valor: "x" }],
    ["/api/sessoes/sd-nada/abortar", {}],
    ["/api/sessoes/sd-nada/encerrar", {}],
  ] as const) {
    const r = await pedir(caminho, corpo);
    assert.equal(r.status, 404, caminho);
    assert.match(r.texto, /a sessão sd-nada não existe/);
  }
});

function configurarProjetoLoja(): void {
  montarDemandasDoBanco(servico.banco).configurarSdlc({
    nome: "loja",
    harness: "pi",
    branch_base: "main",
    chave_sonarqube: "loja",
    persona_auditor_automatico: 1,
    raiz_git: join(base, "repo"),
    hospedagem: "github",
    etapas: [],
    verificacoes: {
      preparacao: [],
      instalacao: [],
      fitness: [{ nome: "f", comando: "true", descricao: "d" }],
      linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "true" }],
      e2e: [],
      globs: [],
    },
  });
}

function abrirSessaoVivaDaDemanda(demandaId: string, descricao: string) {
  configurarProjetoLoja();
  const ref = { demanda_id: demandaId, ticket_id: 1 };
  gravarAgregadoPronto(
    servico.banco,
    montarAgregadoDemanda(demandaId, "planejar", {
      demanda: { ...montarAgregadoDemanda(demandaId, "planejar").demanda, descricao },
      tickets: [
        {
          ...ref,
          etapa: "planejar",
          estado: "em_execucao",
          estado_alterado_em: "2026-01-01T00:00:00.000Z",
          criado_por: { tipo: "fabriquinha" },
        },
      ],
    }),
  );
  const { fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(servico.banco), ref, {
    montarPrompt: montarPromptDemanda,
    limiteMin: 5,
    modo: "interativo",
    fechar: () => Promise.resolve(),
  });
  const sessao = String(carregarSessoesDoTicket(servico.banco, ref).sessoes[0]?.id);
  const dialogos = () => motorDoBanco(servico.banco).situacao(sessao)?.dialogos ?? [];
  const ocioso = () => motorDoBanco(servico.banco).situacao(sessao)?.ocupado === false;
  const encerrar = async () => {
    interromperExecucaoDemanda(modulosDoCicloDeTeste(servico.banco), ref);
    await fim;
  };
  return { sessao, dialogos, ocioso, encerrar };
}

const eventosMedidosDaSessao = (sessao: string) =>
  lerEventosDeInteracao(servico.banco, { de: "2020-01-01T00:00:00.000Z", ate: "2030-01-01T00:00:00.000Z" }).filter(
    (evento) => evento.sessao === sessao,
  );

const respostasAPerguntaMedidas = (sessao: string) =>
  eventosMedidosDaSessao(sessao).filter((evento) => evento.tipo === "resposta_a_pergunta");

function quebrarLeituraDaMedicao(t: TestContext) {
  const situacaoOriginal = motorDoBanco(servico.banco).situacao.bind(motorDoBanco(servico.banco));
  return t.mock.method(motorDoBanco(servico.banco), "situacao", (id: string) => {
    if (new Error().stack?.includes("lerSessaoParaMedicao")) throw new Error("leitura quebrou");
    return situacaoOriginal(id);
  });
}

test("diálogo que não está pendente dá 404 sem evento; a escolha da recomendada chega ao agente sem montar a conversa", async (t) => {
  const { sessao, dialogos, encerrar } = abrirSessaoVivaDaDemanda("I-355", "pergunte perguntar");
  await ate(() => dialogos().length === 1, "o diálogo");
  const leituraDaConversa = t.mock.method(motorDoBanco(servico.banco).harness, "arquivoDaSessao");

  const semDialogo = await postar(`/api/sessoes/${sessao}/dialogos/d-404`, { valor: "x" });
  assert.equal(semDialogo.status, 404);
  assert.match(semDialogo.texto, /o diálogo d-404 não está pendente na sessão/);
  assert.deepEqual(respostasAPerguntaMedidas(sessao), []);

  const pendente = dialogos()[0];
  assert.ok(pendente);
  pendente.recommendedOption = 1;
  const caminho = `/api/sessoes/${sessao}/dialogos/${pendente.id}`;
  assert.equal((await postar(caminho, { valor: "Validade mais próxima" })).status, 204);
  assert.deepEqual(
    respostasAPerguntaMedidas(sessao).map(({ recomendada, tipoDeResposta }) => ({ recomendada, tipoDeResposta })),
    [{ recomendada: "Validade mais próxima", tipoDeResposta: "recomendada" }],
  );
  assert.equal(leituraDaConversa.mock.callCount(), 0);

  const repetida = await postar(caminho, { valor: "Validade mais próxima" });
  assert.equal(repetida.status, 404);
  assert.match(repetida.texto, /não está pendente/);
  assert.equal(respostasAPerguntaMedidas(sessao).length, 1);
  await encerrar();
});

test("falha na leitura do diálogo para a medição não impede a resposta: 204, sem evento e só no log", async (t) => {
  const { sessao, dialogos, encerrar } = abrirSessaoVivaDaDemanda("I-356", "pergunte perguntar");
  await ate(() => dialogos().length === 1, "o diálogo");
  const idDoDialogo = String(dialogos()[0]?.id);
  const log = t.mock.method(console, "error", () => undefined);
  const leitura = quebrarLeituraDaMedicao(t);
  const resposta = await postar(`/api/sessoes/${sessao}/dialogos/${idDoDialogo}`, { valor: "Validade mais próxima" });
  leitura.mock.restore();
  assert.equal(resposta.status, 204);
  assert.equal(dialogos().length, 0);
  assert.deepEqual(respostasAPerguntaMedidas(sessao), []);
  assert.ok(log.mock.callCount() >= 1);
  await encerrar();
});

test("falha na leitura do cabeçalho depois da entrega não quebra a mensagem: 204 e só no log", async (t) => {
  const { sessao, ocioso, encerrar } = abrirSessaoVivaDaDemanda("I-357", "eco: oi");
  await ate(ocioso, "o pi ocioso");
  const log = t.mock.method(console, "error", () => undefined);
  const leitura = quebrarLeituraDaMedicao(t);
  const resposta = await postar(`/api/sessoes/${sessao}/mensagens`, { texto: "eco: depois", modo: "prompt" });
  leitura.mock.restore();
  assert.equal(resposta.status, 204);
  assert.ok(log.mock.callCount() >= 1);
  await ate(ocioso, "o pi ocioso depois da mensagem");
  const chat = DadosDoChatDemanda.parse((await pedir(`/api/sessoes/${sessao}`)).corpo);
  assert.ok(textos(chat.conversa).includes("assistant: depois"));
  await encerrar();
});

test("sessão de ticket da demanda com o pi vivo: responder o diálogo, enviar a mensagem e abortar", async (t) => {
  configurarProjetoLoja();
  const ref = { demanda_id: "I-311", ticket_id: 1 };
  gravarAgregadoPronto(
    servico.banco,
    montarAgregadoDemanda("I-311", "planejar", {
      demanda: { ...montarAgregadoDemanda("I-311", "planejar").demanda, descricao: "pergunte multipla" },
      tickets: [
        {
          ...ref,
          etapa: "planejar",
          estado: "em_execucao",
          estado_alterado_em: "2026-01-01T00:00:00.000Z",
          criado_por: { tipo: "fabriquinha" },
        },
      ],
    }),
  );
  const { fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(servico.banco), ref, {
    montarPrompt: montarPromptDemanda,
    limiteMin: 5,
    modo: "interativo",
    fechar: () => Promise.resolve(),
  });
  const sessao = String(carregarSessoesDoTicket(servico.banco, ref).sessoes[0]?.id);
  const dialogos = () => motorDoBanco(servico.banco).situacao(sessao)?.dialogos ?? [];
  await ate(() => dialogos().length === 1, "o diálogo");
  const resposta = await postar(`/api/sessoes/${sessao}/dialogos/${String(dialogos()[0]?.id)}`, {
    valor: JSON.stringify(["Maior desconto primeiro"]),
  });
  assert.equal(resposta.status, 204);
  assert.deepEqual(
    respostasAPerguntaMedidas(sessao).map(({ pergunta, recomendada, tipoDeResposta }) => ({
      pergunta,
      recomendada,
      tipoDeResposta,
    })),
    [{ pergunta: "Qual ordem os cupons devem ter?", recomendada: null, tipoDeResposta: "sem_recomendacao" }],
  );
  await ate(() => motorDoBanco(servico.banco).situacao(sessao)?.ocupado === false, "o pi ocioso");

  const sse = await assinar(sessao);
  assert.equal((await postar(`/api/sessoes/${sessao}/mensagens`, { texto: "[ao vivo]", modo: "prompt" })).status, 204);
  assert.deepEqual(
    eventosMedidosDaSessao(sessao).map(({ tipo, sessao: id, etapa }) => ({ tipo, sessao: id, etapa })),
    [
      { tipo: "resposta_a_pergunta", sessao, etapa: "planejar" },
      { tipo: "mensagem_livre", sessao, etapa: "planejar" },
    ],
  );
  await ate(() => sse.eventos.some((e) => JSON.stringify(e).includes('"delta":"esperam a "')), "o texto em fluxo");
  sse.fechar();
  const tarde = await assinar(sessao);
  await ate(() => tarde.eventos.length >= 5, "o retrato e a mensagem em andamento");
  assert.deepEqual(
    tarde.eventos
      .slice(1)
      .filter((e) => e.type === "message_start" || e.type === "message_update")
      .map((e) => (e.assistantMessageEvent as { delta?: string } | undefined)?.delta)
      .slice(0, 4),
    [undefined, undefined, "Os testes ", "esperam a "],
  );
  tarde.fechar();
  assert.equal((await postar(`/api/sessoes/${sessao}/abortar`)).status, 204);
  assert.equal((await postar(`/api/sessoes/${sessao}/encerrar`)).status, 404);
  await ate(() => motorDoBanco(servico.banco).situacao(sessao)?.ocupado === false, "o pi ocioso depois do aborto");

  servico.banco.exec("DROP TABLE eventos_de_interacao");
  t.mock.method(console, "error", () => undefined);
  assert.equal(
    (await postar(`/api/sessoes/${sessao}/mensagens`, { texto: "pergunte multipla", modo: "prompt" })).status,
    204,
  );
  await ate(() => dialogos().length === 1, "o diálogo após falha de medição");
  const dialogoAposFalhaDeMedicao = dialogos()[0];
  assert.ok(dialogoAposFalhaDeMedicao);
  dialogoAposFalhaDeMedicao.options = undefined;
  dialogoAposFalhaDeMedicao.recommendedOption = 0;
  dialogoAposFalhaDeMedicao.title = undefined;
  assert.equal(
    (await postar(`/api/sessoes/${sessao}/dialogos/${String(dialogos()[0]?.id)}`, { valor: "resposta inválida" }))
      .status,
    204,
  );
  await ate(() => motorDoBanco(servico.banco).situacao(sessao)?.ocupado === false, "o pi ocioso após falha de medição");
  interromperExecucaoDemanda(modulosDoCicloDeTeste(servico.banco), ref);
  await fim;
});

test("CA-1: a conversa com a persona abre o chat sem demanda, recebe mensagens ao vivo e, terminada, só se lê", async () => {
  const nomeDaPersona = String(servico.banco.prepare("SELECT nome FROM persona WHERE id = 1").get()?.nome);
  const aberta = await postar("/api/personas/1/conversas");
  const { sessao_id: sessao } = ConversaComPersonaAberta.parse(aberta.corpo);
  await ate(() => motorDoBanco(servico.banco).situacao(sessao)?.ocupado === false, "o pi ocioso");

  const chat = DadosDoChat.parse((await pedir(`/api/sessoes/${sessao}`)).corpo);
  assert.equal(chat.origem, "persona");
  assert.deepEqual(
    [chat.persona.nome, chat.sessao.estado, chat.sessao.modo, chat.execucoes.length],
    [nomeDaPersona, "aguardando_humano", "interativo", 1],
  );
  assert.ok(textos(chat.conversa).some((linha) => linha.startsWith("assistant: ")));

  const sse = await assinar(sessao);
  assert.equal((await postar(`/api/sessoes/${sessao}/mensagens`, { texto: "[ao vivo]", modo: "prompt" })).status, 204);
  await ate(() => sse.eventos.some((evento) => evento.type === "message_end"), "a resposta ao vivo");
  const [retrato] = sse.eventos as [Evento & DadosDoChatDaPersona];
  assert.deepEqual([retrato.type, retrato.origem, retrato.persona.nome], ["chat", "persona", nomeDaPersona]);
  assert.ok(sse.eventos.some((evento) => evento.type === "estado" && evento.origem === "persona"));
  sse.fechar();

  const execucao = String(
    servico.banco.prepare("SELECT id FROM processo_do_trabalho WHERE trabalho_id = ?").get(sessao)?.id,
  );
  await montarSessoesDeAgente({ banco: servico.banco }).encerrar(execucao);
  const terminada = DadosDoChat.parse((await pedir(`/api/sessoes/${sessao}`)).corpo);
  assert.deepEqual([terminada.origem, terminada.sessao.estado], ["persona", "terminada"]);
  const depois = await postar(`/api/sessoes/${sessao}/mensagens`, { texto: "oi", modo: "prompt" });
  assert.equal(depois.status, 409);
  assert.match(depois.texto, /a conversa terminou/);
});

test("a conversa com a persona viva responde o diálogo, aborta e exporta o histórico, e terminada recusa a ação", async () => {
  const nomeDaPersona = String(servico.banco.prepare("SELECT nome FROM persona WHERE id = 1").get()?.nome);
  const { sessao_id: sessao } = ConversaComPersonaAberta.parse((await postar("/api/personas/1/conversas")).corpo);
  const situacao = () => motorDoBanco(servico.banco).situacao(sessao);
  await ate(() => situacao()?.ocupado === false, "o pi ocioso");

  assert.equal(
    (await postar(`/api/sessoes/${sessao}/mensagens`, { texto: "pergunte confirm", modo: "prompt" })).status,
    204,
  );
  await ate(() => situacao()?.dialogos.length === 1, "o diálogo");
  assert.equal((await postar(`/api/sessoes/${sessao}/dialogos/d-404`, { valor: "x" })).status, 404);
  const idDoDialogo = String(situacao()?.dialogos[0]?.id);
  assert.equal((await postar(`/api/sessoes/${sessao}/dialogos/${idDoDialogo}`, { confirmado: true })).status, 204);
  await ate(() => situacao()?.dialogos.length === 0 && situacao()?.ocupado === false, "o pi ocioso após o diálogo");

  assert.equal((await postar(`/api/sessoes/${sessao}/mensagens`, { texto: "[ao vivo]", modo: "prompt" })).status, 204);
  assert.equal((await postar(`/api/sessoes/${sessao}/abortar`)).status, 204);
  await ate(() => situacao()?.ocupado === false, "o pi ocioso depois do aborto");

  const historico = await pedir(`/api/sessoes/${sessao}/historico.md`);
  assert.equal(historico.status, 200);
  assert.match(historico.texto, new RegExp(`^# Histórico da conversa com a persona ${nomeDaPersona}`));
  assert.match(historico.texto, /- Fim: em andamento/);
  assert.match(historico.texto, new RegExp(`- Sessão: ${sessao}`));
  assert.doesNotMatch(historico.texto, /Demanda:/);

  const execucao = String(
    servico.banco.prepare("SELECT id FROM processo_do_trabalho WHERE trabalho_id = ?").get(sessao)?.id,
  );
  await montarSessoesDeAgente({ banco: servico.banco }).encerrar(execucao);
  assert.doesNotMatch((await pedir(`/api/sessoes/${sessao}/historico.md`)).texto, /em andamento/);
  assert.equal((await postar(`/api/sessoes/${sessao}/abortar`)).status, 409);
  assert.equal((await postar(`/api/sessoes/${sessao}/dialogos/${idDoDialogo}`, { confirmado: true })).status, 409);
});

test("CA-9: encerrar a conversa com a persona viva grava o fim da execução; terminada responde 409", async () => {
  const { sessao_id: sessao } = ConversaComPersonaAberta.parse((await postar("/api/personas/1/conversas")).corpo);
  await ate(() => motorDoBanco(servico.banco).situacao(sessao)?.ocupado === false, "o pi ocioso");
  const fimDaExecucao = () =>
    servico.banco.prepare("SELECT fim FROM processo_do_trabalho WHERE trabalho_id = ?").get(sessao)?.fim;
  assert.equal(fimDaExecucao(), null);

  assert.equal((await postar(`/api/sessoes/${sessao}/encerrar`)).status, 204);
  await ate(() => fimDaExecucao() !== null, "o fim da execução gravado");
  assert.equal((await postar(`/api/sessoes/${sessao}/encerrar`)).status, 409);
});
