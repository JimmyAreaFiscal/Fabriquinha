import { montarCicloDeVidaDoBanco, montarDemandasDoBanco } from "../../src/server/system/banco_da_fabriquinha.ts";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer as createServidorHttp } from "node:http";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { servir } from "../../apoio-testes/servidor_web_de_teste.ts";
import type { PassoPi } from "../../apoio-testes/falsos/pi_falso.ts";
import {
  despachoDasEtapas,
  enviarDemanda,
  Endereco,
  retomarFalhasDeInfraestrutura,
} from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import type { GestaoDeAmbientes } from "../../src/modulos/ambiente/publico.ts";
import { AmbienteContainer, modulosDoCicloDeTeste } from "../../apoio-testes/falsos/ambiente_falso.ts";
import { pularSemSbx, sbxDaMaquina, vagaNoSbx } from "../../apoio-testes/falsos/sbx_que_cai.ts";
import { AVISO_DE_LOGIN_LENTO_DO_SBX } from "./apoio-de-sbx.ts";
import {
  configuracaoDoAmbiente,
  salvarConfiguracaoDoAmbiente,
} from "../../src/shared/armazenamento/configuracao_do_ambiente.ts";
import { interromperExecucaoDemanda } from "../../src/modulos/ciclo_de_vida/conducao/publico.ts";
import {
  gravarTokenDaExecucao,
  carregarSessoesDoContexto,
  motorDoBanco,
  pastasDoProcesso,
} from "../../apoio-testes/sessoes_de_teste.ts";
import { montarSessoesDeAgente } from "../../src/modulos/sessoes/publico.ts";
import { dirDoPiDoAuditor, PACOTE } from "../../src/shared/infra/isolamento_do_ambiente.ts";
import { noLog } from "../../src/shared/infra/registro.ts";
import { relogioDoSistema, relogioFixo } from "../../src/shared/nucleo/relogio.ts";
import {
  caminhoDaWorktreeRodada,
  espacoDaRodada,
  exigirGit,
  ocupanteDoAmbiente,
} from "../../apoio-testes/repositorio_de_teste.ts";
import { iniciarServico } from "../../src/server/system/montagem.ts";
import { raizDo } from "../../src/shared/armazenamento/banco.ts";
import { servirWeb } from "../../src/server/system/api/servidor.ts";
import {
  atual,
  demandaEmExecucao,
  encerrar,
  execucoesDe,
  revisar,
  rodadaDe,
  statusDe,
  ticketDe,
} from "../apoio-execucao.ts";
import {
  base,
  CTX,
  ciclo,
  criarCenario,
  demanda,
  esperar,
  git,
  LIMITE_COM_A_VAGA_SUBINDO_MS,
  type Cenario,
} from "../apoio.ts";
import {
  ghFalso,
  instalarSonarFalso,
  ligarContainerAoCenario,
  pastaDoPiFalsoNoContainer,
  projetoDeTesteEmContainer,
  raizMontavelNaVaga,
} from "../falsos.ts";
import { abrirSessaoDeAjustes } from "./sessao-de-ajustes.ts";
import { cancelarDemandaEmCascata } from "../../src/server/system/api/demandas/cancelamento_em_cascata.ts";
import { montarRepositorio } from "../../src/modulos/repositorio/publico.ts";
import { cicloDeVidaNoContexto } from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import { AUDITOR } from "../../src/shared/nucleo/demanda/ator.ts";

const gh = ghFalso(base);
await instalarSonarFalso(join(base, "bin"));

const COM_SBX = pularSemSbx();

/** O despacho que fecha o ticket com as Verificações de verdade: testes, e2e e fitness do projeto de teste rodam no container. */
const implementacaoComVerificacoesReais = { opcoesSonar: { limiteMs: 60_000, intervaloMs: 1 } };
const despachoComVerificacoesReais = despachoDasEtapas({ implementacao: implementacaoComVerificacoesReais });

/** A gestão de Ambientes do cenário em andamento: os testes deste arquivo rodam um por vez. */
let gestaoDoCenario: GestaoDeAmbientes | undefined;

/** O cenário com o projeto de teste e o Ambiente `container` ligado, e o pi falso do harness dele. */
async function cenarioEmContainer(t: TestContext, portaDaApi?: number) {
  const c = criarCenario(t, "loja", raizMontavelNaVaga());
  projetoDeTesteEmContainer(c);
  const { pi, gestao, sbxQueCai, subirDeNovo } = await ligarContainerAoCenario(t, c, portaDaApi);
  gestaoDoCenario = gestao;
  return { c, pi, gestao, sbxQueCai, subirDeNovo };
}

/**
 * Tira uma amostra do `ps -eo args` do host a cada 100 ms até o fim do teste e junta as linhas distintas dos processos
 * que descendem deste teste: o host é de todos, e outro teste ou o próprio pi do Auditor rodam nele ao mesmo tempo.
 */
function amostrarProcessosDoHost(t: TestContext): { linhas: () => string[] } {
  const linhas = new Set<string>();
  const amostrar = setInterval(() => {
    execFile("ps", ["-eo", "pid=,ppid=,args="], (erro, saida) => {
      if (erro) return;
      const processos = saida.split("\n").flatMap((linha) => {
        const [, pid, ppid, args] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(linha) ?? [];
        return pid && ppid && args ? [{ pid: Number(pid), ppid: Number(ppid), args }] : [];
      });
      const meus = new Set([process.pid]);
      for (let achou = true; achou;) {
        achou = false;
        for (const { pid, ppid } of processos) if (meus.has(ppid) && !meus.has(pid)) achou = meus.add(pid).has(pid);
      }
      for (const { pid, args } of processos) if (meus.has(pid) && pid !== process.pid) linhas.add(args);
    });
  }, 100);
  t.after(() => {
    clearInterval(amostrar);
  });
  return { linhas: () => [...linhas] };
}

const SO_NO_CONTAINER = /pi_falso|--mode rpc|node --test src\/|npm (test|run e2e)|hooks\/pre-commit/;

test(
  "CA-1: a Rodada inteira (implementar, revisar_rodada e encerrar_rodada) roda no container e o PR é aberto pelo core",
  COM_SBX,
  async (t) => {
    const { c, pi } = await cenarioEmContainer(t);
    const processosDoHost = amostrarProcessosDoHost(t);

    const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
    pi.roteirizar([{ escreve: { "feature.txt": "linha\n" }, uso: null }]);
    await ciclo(c, despachoComVerificacoesReais);
    assert.equal(rodadaDe(c, id, 1)?.estado, "revisar_rodada");
    await revisar(c, id, { resultado: "aprovado" });
    await encerrar(c, id);
    assert.equal(rodadaDe(c, id, 1)?.estado, "gate_pr");

    const [pr, ...outros] = gh.prs();
    assert.ok(pr);
    assert.deepEqual(outros, []);
    assert.equal(pr.estado, "aberto");
    assert.equal(pr.head, rodadaDe(c, id, 1)?.branch);

    const rodada = caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 });
    assert.equal(git(rodada, "log", "-1", "--format=%an"), "Johnny Dev");

    const amostras = processosDoHost.linhas();
    const noSbxExec = amostras.filter((linha) => linha.includes("sbx exec"));
    assert.ok(
      noSbxExec.some((linha) => linha.includes("'--mode' 'rpc'")),
      "a amostra viu o pi no sbx exec",
    );
    assert.deepEqual(
      amostras.filter((linha) => SO_NO_CONTAINER.test(linha) && !linha.includes("sbx exec")),
      [],
    );
  },
);

test(
  "I-376 CA-3: o agente no container lê o anexo da demanda na cópia da pasta da execução, sem <raiz>/arquivos montada",
  COM_SBX,
  async (t) => {
    const { c, pi } = await cenarioEmContainer(t);
    const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
    pi.roteirizar([
      {
        escreve: { "feature.txt": "linha\n" },
        shell: 'cat "$FABRIQUINHA_SAIDA"/../anexos/* > "$FABRIQUINHA_SAIDA/leitura-do-anexo.txt"',
        uso: null,
      },
    ]);
    await ciclo(c, despachoComVerificacoesReais);
    const [execucao] = execucoesDe(c, ticketDe(c, id, 1));
    assert.ok(execucao);
    const { dir } = pastasDoProcesso(c.raiz, execucao.id);
    assert.equal(readFileSync(join(dir, "saida", "leitura-do-anexo.txt"), "utf8"), "<!doctype html><p>x</p>");
  },
);

/** O Ambiente do container que o conjunto alocou ao Espaço `dono` (por exemplo `I-1.R1`). */
function ambienteAlocadoPara(c: Cenario, dono: string) {
  const [linha] = c.banco.prepare("SELECT id FROM ambiente WHERE alocado_para = ?").all(dono) as { id: string }[];
  assert.ok(linha, `o Espaço ${dono} tem container alocado`);
  const ambiente = gestaoDoCenario?.ambienteDo(dono);
  assert.ok(ambiente instanceof AmbienteContainer);
  assert.equal(ambiente.id, linha.id);
  return ambiente;
}

async function alocarVagaDaRodada(c: Cenario, id: string) {
  const projeto = montarDemandasDoBanco(c.banco).projeto(c.projeto);
  const ocupante = ocupanteDoAmbiente(espacoDaRodada(projeto, id, 1, c.raiz), c.raiz, c.projeto);
  assert.ok(gestaoDoCenario);
  const ambiente = await gestaoDoCenario.alocar(ocupante, projeto);
  assert.ok(ambiente instanceof AmbienteContainer);
  return ambiente;
}

async function demandaComVagaNaRodada(c: Cenario): Promise<string> {
  const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
  await alocarVagaDaRodada(c, id);
  return id;
}

const montagensDaVaga = (vaga: string) =>
  (
    JSON.parse(sbxDaMaquina("inspect", vaga, "--json")) as {
      host_mounts: { host_path: string; container_target: string; read_only: boolean }[];
    }
  ).host_mounts;

const processosNoContainer = (container: string): string => sbxDaMaquina("exec", container, "ps", "-eo", "args");

/** O motivo do hook de commit: o último estado do ticket `implementar` depois de um ciclo em que o hook se comporta como `caso`. */
async function implementarComHook(
  { c, pi }: Awaited<ReturnType<typeof cenarioEmContainer>>,
  caso: "reprova" | "trava",
  limiteCommitMs: number,
) {
  const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
  pi.roteirizar([
    {
      escreve: { "feature.txt": "linha\n" },
      shell: `echo ${caso} > "$(git rev-parse --git-path hook-caso)"`,
      uso: null,
    },
  ]);
  await ciclo(c, despachoDasEtapas({ implementacao: { ...implementacaoComVerificacoesReais, limiteCommitMs } }));
  const ref = ticketDe(c, id, 1);
  const tentativa = demanda(c, id).tentativas.findLast((x) => x.ticket.ticket_id === ref.ticket_id);
  assert.ok(tentativa, "o ticket tem Tentativa");
  return tentativa;
}

test(
  "hook de commit que sai com código 1: o ticket registra Tentativa de reprovação com a saída do hook",
  COM_SBX,
  async (t) => {
    const cenario = await cenarioEmContainer(t);
    const tentativa = await implementarComHook(cenario, "reprova", 60_000);
    assert.equal(tentativa.resultado?.tipo, "reprovacao");
    assert.match(String((tentativa.resultado as { motivo?: string }).motivo), /hook: reprovado de propósito/);
  },
);

test(
  "hook de commit que não termina no limite: o hook é morto no container e a Tentativa é falha de infraestrutura",
  COM_SBX,
  async (t) => {
    const cenario = await cenarioEmContainer(t);
    const tentativa = await implementarComHook(cenario, "trava", 5000);
    assert.equal(tentativa.resultado?.tipo, "falha_infraestrutura");
    assert.deepEqual(cenario.c.banco.prepare("SELECT id FROM ambiente WHERE estado <> 'eliminado'").all(), []);
  },
);

/** Um evento do SSE do chat: o JSON de cada bloco `data:`. */
type EventoDoChat = Record<string, unknown> & { type: string };

/** O SSE do chat da sessão, assinado pelo serviço web de verdade; junta os eventos que chegam. */
async function assinarOChat(t: TestContext, c: Cenario, porta: number, sessao: string) {
  const token = new URL(readFileSync(join(c.raiz, "web.url"), "utf8")).searchParams.get("token");
  const controle = new AbortController();
  const resposta = await fetch(`http://127.0.0.1:${String(porta)}/api/sessoes/${sessao}/eventos`, {
    headers: { cookie: `fabriquinha=${String(token)}` },
    signal: controle.signal,
  });
  assert.equal(resposta.headers.get("content-type"), "text/event-stream; charset=utf-8");
  const corpo = resposta.body;
  assert.ok(corpo);
  const eventos: EventoDoChat[] = [];
  void (async () => {
    let resto = "";
    for await (const parte of corpo.pipeThrough(new TextDecoderStream())) {
      const blocos = (resto + parte).split("\n\n");
      resto = blocos.pop() ?? "";
      for (const bloco of blocos) eventos.push(JSON.parse(bloco.replace(/^data: /, "")) as EventoDoChat);
    }
  })().catch(() => undefined);
  t.after(() => {
    controle.abort();
  });
  return eventos;
}

const textoDe = (mensagem: unknown): string => {
  const { content } = mensagem as { content: string | { text?: string }[] };
  return typeof content === "string" ? content : content.map((bloco) => bloco.text ?? "").join("");
};

/** O texto das mensagens que chegaram pelo SSE, com o papel de quem as disse. */
const mensagensDoSse = (eventos: EventoDoChat[]): string[] =>
  eventos
    .filter((e) => e.type === "message_end")
    .map((e) => `${(e.message as { role: string }).role}: ${textoDe(e.message)}`);

const MODELO_A = { provedor: "anthropic", modelo: "claude-opus-5-5" };
const MODELO_B = { provedor: "anthropic", modelo: "claude-sonnet-5-5" };

/** O diálogo que o pi abre ao receber o primeiro prompt e a resposta que ele dá quando o Auditor o responde. */
const PI_QUE_PERGUNTA: PassoPi = {
  eventos: [
    {
      type: "tool_execution_start",
      toolCallId: "p1",
      toolName: "perguntar",
      args: { question: "Qual ordem?", options: [{ label: "A" }, { label: "B" }] },
    },
    { type: "extension_ui_request", id: "d1", method: "select", title: "Qual ordem?", options: ["A", "B"] },
  ],
  termina: "nunca",
  resposta: "ordem escolhida",
  modelo: MODELO_A,
  uso: { input: 100, output: 20, cacheRead: 5, cacheWrite: 3, totalTokens: 128 },
  custo: 0.5,
};

/** O pi vivo da sessão está ocioso, sem diálogo aberto: a conversa espera o Auditor. */
const conversaOciosa = (c: Cenario, sessao: string): boolean => {
  const situacao = motorDoBanco(c.banco).situacao(sessao);
  return situacao?.dialogos.length === 0 && !situacao.ocupado;
};

test(
  "CA-4: chat com o pi no container: mensagem e diálogo pelo SSE e retomada com o mesmo session-id",
  COM_SBX,
  async (t) => {
    const { c, pi, gestao } = await cenarioEmContainer(t);
    const { porta, pedir } = await servir(c.banco, undefined, gestao);
    const { ticket, sessao } = await abrirSessaoDeAjustes(c, pi, [
      PI_QUE_PERGUNTA,
      { resposta: "resposta à mensagem", modelo: MODELO_B, uso: null },
      { resposta: "voltei à conversa", modelo: MODELO_A, uso: null },
    ]);
    const eventos = await assinarOChat(t, c, porta, sessao);

    await esperar(
      () => eventos.some((e) => e.type === "extension_ui_request" && e.id === "d1"),
      "o diálogo no SSE",
      LIMITE_COM_A_VAGA_SUBINDO_MS,
    );
    assert.equal(
      (await pedir(`/api/sessoes/${sessao}/dialogos/d1`, { metodo: "POST", corpo: { valor: "A" } })).status,
      204,
    );
    await esperar(() => mensagensDoSse(eventos).includes("assistant: ordem escolhida"), "a resposta do pi ao diálogo");

    await esperar(() => conversaOciosa(c, sessao), "o pi ocioso");
    const mensagem = { texto: "como ficou a ordem?", modo: "prompt" };
    assert.equal((await pedir(`/api/sessoes/${sessao}/mensagens`, { metodo: "POST", corpo: mensagem })).status, 204);
    await esperar(() => mensagensDoSse(eventos).includes("assistant: resposta à mensagem"), "a resposta do pi");
    assert.ok(mensagensDoSse(eventos).includes("user: como ficou a ordem?"));

    const primeiraExecucao = execucoesDe(c, ticket).at(-1);
    assert.ok(primeiraExecucao);
    await montarSessoesDeAgente({ banco: c.banco }).encerrar(primeiraExecucao.id);
    const mensagemDaRetomada = { texto: "pode continuar?", modo: "prompt" };
    assert.equal(
      (await pedir(`/api/sessoes/${sessao}/mensagens`, { metodo: "POST", corpo: mensagemDaRetomada })).status,
      204,
    );
    await esperar(
      () => mensagensDoSse(eventos).includes("assistant: voltei à conversa"),
      "a resposta do pi retomado",
      LIMITE_COM_A_VAGA_SUBINDO_MS,
    );

    const inicios = pi.registro().filter((entrada) => entrada.evento === "inicio");
    assert.equal(inicios.length, 2);
    const sessoesDosPis = inicios.map((entrada) => entrada.argv?.[entrada.argv.indexOf("--session-id") + 1]);
    assert.deepEqual(sessoesDosPis, [sessao, sessao]);

    assert.deepEqual(
      readdirSync(join(c.raiz, "sessoes", sessao)).filter((nome) => nome.endsWith(`_${sessao}.jsonl`)).length,
      1,
    );
    const conversa = montarSessoesDeAgente({ banco: c.banco })
      .conversa(sessao)
      .entradas.map((entrada) => (entrada as { message?: unknown }).message);
    assert.deepEqual(
      conversa.filter(Boolean).map((m) => `${(m as { role: string }).role}: ${textoDe(m)}`),
      [
        "user: " + textoDe(conversa[0]),
        "assistant: ordem escolhida",
        "user: como ficou a ordem?",
        "assistant: resposta à mensagem",
        "user: pode continuar?",
        "assistant: voltei à conversa",
      ],
    );

    const segundaExecucao = execucoesDe(c, ticket).at(-1);
    assert.notEqual(segundaExecucao?.id, primeiraExecucao.id);
    motorDoBanco(c.banco).encerrar(String(segundaExecucao?.id));
    const encerrada = (evento: EventoDoChat) =>
      evento.type === "estado" &&
      (evento.execucoes as { id: string; fim: string | null }[] | undefined)?.some(
        (execucao) => execucao.id === segundaExecucao?.id && execucao.fim !== null,
      ) === true;
    await esperar(() => eventos.some(encerrada), "o último estado do pi retomado", LIMITE_COM_A_VAGA_SUBINDO_MS);
  },
);

/** O Uso de cada modelo, somado à parte do Uso gravado pela Fabriquinha: lê as mensagens do assistente do JSONL do pi. */
function usoDoJsonlPorModelo(arquivo: string) {
  const somas = new Map<string, Record<"entrada" | "saida" | "cacheLeitura" | "cacheEscrita" | "custo", number>>();
  for (const linha of readFileSync(arquivo, "utf8").split("\n").filter(Boolean)) {
    const { message: m } = JSON.parse(linha) as {
      message?: {
        role: string;
        provider: string;
        model: string;
        usage?: { input: number; output: number; cacheRead: number; cacheWrite: number; cost: { total: number } };
      };
    };
    if (m?.role !== "assistant" || !m.usage) continue;
    const modelo = `${m.provider}/${m.model}`;
    const soma = somas.get(modelo) ?? { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0, custo: 0 };
    somas.set(modelo, {
      entrada: soma.entrada + m.usage.input,
      saida: soma.saida + m.usage.output,
      cacheLeitura: soma.cacheLeitura + m.usage.cacheRead,
      cacheEscrita: soma.cacheEscrita + m.usage.cacheWrite,
      custo: soma.custo + m.usage.cost.total,
    });
  }
  return somas;
}

test(
  "CA-5: o Uso gravado da execução no container é a soma, por modelo, das mensagens do JSONL da sessão",
  COM_SBX,
  async (t) => {
    const { c, pi } = await cenarioEmContainer(t);
    const { ticket, sessao } = await abrirSessaoDeAjustes(c, pi, [
      PI_QUE_PERGUNTA,
      {
        resposta: "r2",
        modelo: MODELO_B,
        uso: { input: 7, output: 3, cacheRead: 1, cacheWrite: 2, totalTokens: 13 },
        custo: 0.25,
      },
      {
        resposta: "r3",
        modelo: MODELO_A,
        uso: { input: 11, output: 13, cacheRead: 17, cacheWrite: 19, totalTokens: 60 },
        custo: 0.125,
      },
    ]);
    await esperar(
      () => (motorDoBanco(c.banco).situacao(sessao)?.dialogos.length ?? 0) === 1,
      "o diálogo",
      LIMITE_COM_A_VAGA_SUBINDO_MS,
    );
    motorDoBanco(c.banco).responder(execucoesDe(c, ticket).at(-1)?.id ?? "", "d1", { value: "A" });
    for (const mensagem of ["segunda mensagem", "terceira mensagem"]) {
      await esperar(() => conversaOciosa(c, sessao), "o pi ocioso");
      assert.equal(enviarDemanda(modulosDoCicloDeTeste(c.banco), sessao, mensagem, "prompt"), true);
    }
    await esperar(() => conversaOciosa(c, sessao) && pi.prompts().length === 3, "a terceira resposta");
    const execucao = execucoesDe(c, ticket).at(-1);
    assert.ok(execucao);
    await montarSessoesDeAgente({ banco: c.banco }).encerrar(execucao.id);

    const arquivo = readdirSync(join(c.raiz, "sessoes", sessao)).find((nome) => nome.endsWith(`_${sessao}.jsonl`));
    assert.ok(arquivo);
    const noJsonl = usoDoJsonlPorModelo(join(c.raiz, "sessoes", sessao, arquivo));
    const gravado = carregarSessoesDoContexto(c.banco, ticket).usos.filter((u) => u.execucao_id === execucao.id);
    assert.deepEqual(gravado.map((u) => `${u.modelo_provedor}/${u.modelo_nome}`).sort(), [...noJsonl.keys()].sort());
    for (const u of gravado) {
      assert.deepEqual(
        {
          entrada: u.tokens_entrada,
          saida: u.tokens_saida,
          cacheLeitura: u.tokens_cache_leitura,
          cacheEscrita: u.tokens_cache_escrita,
          custo: u.custo,
        },
        noJsonl.get(`${u.modelo_provedor}/${u.modelo_nome}`),
      );
    }
    assert.equal(noJsonl.get("anthropic/claude-opus-5-5")?.entrada, 111);
  },
);

const variaveisDe = (saidaDoEnv: string): Record<string, string> =>
  Object.fromEntries(
    saidaDoEnv
      .split("\n")
      .filter(Boolean)
      .map((linha) => [linha.slice(0, linha.indexOf("=")), linha.slice(linha.indexOf("=") + 1)]),
  );

const envProprioDaVaga = (vaga: string): Record<string, string> => variaveisDe(sbxDaMaquina("exec", vaga, "env"));

const TOKEN_FICTICIO_DO_SBX = "sbxproxymanaged";

test(
  "CA-2: o env de um comando no container não leva o HOME do host nem variável de hospedagem, do Sonar ou do ssh-agent",
  COM_SBX,
  async (t) => {
    const { c } = await cenarioEmContainer(t);
    writeFileSync(join(c.repo, ".env"), "VARIAVEL_DO_ENV_DO_PROJETO=valor-do-projeto\n");
    const id = await demandaComVagaNaRodada(c);
    const ambiente = ambienteAlocadoPara(c, Endereco.daRodada(id, 1).toString());
    const doHost = {
      SSH_AUTH_SOCK: "/tmp/ssh-agent.sock",
      GH_TOKEN: "segredo-gh",
      AZURE_DEVOPS_EXT_PAT: "segredo-azure",
      AZURE_OPENAI_API_KEY: "segredo-azure-openai",
      SONAR_TOKEN: "segredo-sonar",
    };
    const antes = Object.fromEntries(Object.keys(doHost).map((nome) => [nome, process.env[nome]]));
    Object.assign(process.env, doHost);
    t.after(() => {
      for (const [nome, valor] of Object.entries(antes))
        if (valor === undefined) Reflect.deleteProperty(process.env, nome);
        else process.env[nome] = valor;
    });
    assert.ok(process.env.HOME);
    const daFabriquinha = {
      FABRIQUINHA_TOKEN: "token-do-processo",
      FABRIQUINHA_SAIDA: join(pastasDoProcesso(c.raiz, "env").dir, "saida"),
      ANTHROPIC_API_KEY: "chave-do-provedor",
    };

    const { codigo, saida } = await ambiente.executar({
      programa: "env",
      argumentos: [],
      cwd: caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 }),
      env: { ...process.env, ...daFabriquinha },
    });

    assert.equal(codigo, 0);
    const variaveis = variaveisDe(saida);
    const nomes = Object.keys(variaveis);
    assert.deepEqual(
      nomes.filter(
        (nome) => /^(SSH_AUTH_SOCK|GH_|AZURE_|SONAR_)/.test(nome) && !variaveis[nome]?.includes(TOKEN_FICTICIO_DO_SBX),
      ),
      [],
    );
    assert.notEqual(variaveis.HOME, process.env.HOME);
    assert.equal(variaveis.VARIAVEL_DO_ENV_DO_PROJETO, "valor-do-projeto");
    assert.doesNotMatch(saida, /segredo-/);
    const doShellDaVaga = ["HOSTNAME", "HOME", "PWD", "PATH"];
    const permitidas = [
      ...Object.keys(envProprioDaVaga(ambiente.container_id)),
      ...doShellDaVaga,
      "FABRIQUINHA_API",
      "PI_CODING_AGENT_DIR",
      "VARIAVEL_DO_ENV_DO_PROJETO",
      ...Object.keys(daFabriquinha),
    ];
    assert.deepEqual(
      nomes.filter((nome) => !permitidas.includes(nome)),
      [],
    );
    for (const nome of [
      "FABRIQUINHA_API",
      "PI_CODING_AGENT_DIR",
      "VARIAVEL_DO_ENV_DO_PROJETO",
      ...Object.keys(daFabriquinha),
    ])
      assert.ok(nomes.includes(nome), `o env do container tem ${nome}`);
    assert.ok(variaveis.PATH?.startsWith(`${join(PACOTE, "bin")}:`), "pacote-pi/bin vem à frente no PATH");
  },
);

test(
  "o container enxerga só as sessões e execuções do próprio Espaço, e recebe cópias do pi, do .claude e do .codex",
  COM_SBX,
  async (t) => {
    const { c } = await cenarioEmContainer(t);
    for (const [pasta, arquivo] of [
      [".claude", "CLAUDE.md"],
      [".codex", "config.toml"],
    ] as const) {
      mkdirSync(join(c.raiz, pasta), { recursive: true });
      writeFileSync(join(c.raiz, pasta, arquivo), `copia de ${pasta}`);
    }
    const id = await demandaComVagaNaRodada(c);
    const espaco = Endereco.daRodada(id, 1).toString();
    const ambiente = ambienteAlocadoPara(c, espaco);
    mkdirSync(join(c.raiz, "sessoes", "sessao-de-outro-espaco"), { recursive: true });
    mkdirSync(join(c.raiz, "execucoes", "E-de-outro-espaco"), { recursive: true });
    mkdirSync(join(c.raiz, "execucoes", "E-propria"), { recursive: true });
    ambiente.abrigarProcesso(join(c.raiz, "execucoes", "E-propria"), "sessao-propria");

    const { codigo, saida } = await ambiente.executar({
      programa: `ls ${join(c.raiz, "sessoes")} ${join(c.raiz, "execucoes")}; cat $HOME/.claude/CLAUDE.md $HOME/.codex/config.toml; test -f $HOME/.pi/agent/auth.json && echo tem-auth`,
      argumentos: [],
      cwd: caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 }),
      env: {},
      noShell: true,
    });

    assert.equal(codigo, 0);
    assert.match(saida, /sessao-propria/);
    assert.match(saida, /E-propria/);
    assert.doesNotMatch(saida, /de-outro-espaco/);
    assert.match(saida, /copia de \.claude/);
    assert.match(saida, /copia de \.codex/);
    assert.match(saida, /tem-auth/);
    const montagens = montagensDaVaga(ambiente.container_id);
    const origens = montagens.map((montagem) => montagem.host_path);
    assert.ok(!origens.includes(join(c.raiz, "sessoes")) && !origens.includes(join(c.raiz, "execucoes")));
    const copiadas = [dirDoPiDoAuditor(), join(c.raiz, ".claude"), join(c.raiz, ".codex")];
    assert.ok(
      !origens.some((origem) => copiadas.some((copiada) => origem === copiada || origem.startsWith(`${copiada}/`))),
    );
    const pastaDoPi = pastaDoPiFalsoNoContainer(c.raiz);
    assert.deepEqual(
      montagens.find((montagem) => montagem.host_path === pastaDoPi),
      { host_path: pastaDoPi, container_target: pastaDoPi, read_only: true },
    );
    assert.equal(montagens.length, 10);
  },
);

test("CA-3: o cancelamento da demanda mata o pi dentro do container", COM_SBX, async (t) => {
  const { c, pi } = await cenarioEmContainer(t);
  const id = await demandaComVagaNaRodada(c);
  const container = ambienteAlocadoPara(c, Endereco.daRodada(id, 1).toString()).container_id;
  pi.roteirizar([{ termina: "nunca", uso: null }]);
  const fim = ciclo(c, despachoComVerificacoesReais);
  await esperar(
    () => SO_NO_CONTAINER.test(processosNoContainer(container)),
    "o pi vivo no container",
    LIMITE_COM_A_VAGA_SUBINDO_MS,
  );

  cancelarDemandaEmCascata(cicloDeVidaNoContexto(c.banco, CTX), montarDemandasDoBanco(c.banco), id, AUDITOR);
  await fim;

  assert.equal(statusDe(c, ticketDe(c, id, 1)), "cancelado");
  assert.doesNotMatch(processosNoContainer(container), SO_NO_CONTAINER);
});

test(
  "I-446 CA-9: o Auditor para o ticket com um bash em andamento: nenhum processo dele resta na vaga e o ticket fica parado",
  COM_SBX,
  async (t) => {
    const { c, pi } = await cenarioEmContainer(t);
    const id = await demandaComVagaNaRodada(c);
    const vaga = ambienteAlocadoPara(c, Endereco.daRodada(id, 1).toString()).container_id;
    pi.roteirizar([{ shell: "sleep 3600", uso: null }]);
    const fim = ciclo(c, despachoComVerificacoesReais);
    await esperar(
      () => processosNoContainer(vaga).includes("sleep 3600"),
      "o bash em andamento na vaga",
      LIMITE_COM_A_VAGA_SUBINDO_MS,
    );

    interromperExecucaoDemanda(modulosDoCicloDeTeste(c.banco), ticketDe(c, id, 1));
    await fim;

    assert.equal(statusDe(c, ticketDe(c, id, 1)), "falhou");
    assert.equal(vagaNoSbx(vaga), undefined, "a vaga, com os processos do agente, foi eliminada");
  },
);

test(
  "I-446 CA-10: o reinício do serviço com o pi vivo na vaga falha o ticket por infraestrutura, o retoma e elimina a vaga",
  COM_SBX,
  async (t) => {
    const { c } = await cenarioEmContainer(t);
    const id = await demandaComVagaNaRodada(c);
    const ref = ticketDe(c, id, 1);
    const ambiente = ambienteAlocadoPara(c, Endereco.daRodada(id, 1).toString());
    const cwd = caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 });

    const idDaVagaAntes = vagaNoSbx(ambiente.container_id)?.id;
    const pi = ambiente.lancar({ programa: "pi", argumentos: ["--mode", "rpc"], cwd, env: {} });
    await esperar(
      () => SO_NO_CONTAINER.test(processosNoContainer(ambiente.container_id)),
      "o pi vivo no container",
      LIMITE_COM_A_VAGA_SUBINDO_MS,
    );
    c.banco
      .prepare("UPDATE ticket_demanda SET estado = 'em_execucao' WHERE demanda_id = ? AND ticket_id = ?")
      .run(ref.demanda_id, ref.ticket_id);
    c.banco
      .prepare(
        "INSERT INTO trabalho_agentico (id, demanda_id, ticket_id, modo, conversa_referencia) VALUES ('s1', ?, ?, 'autonomo', 's1')",
      )
      .run(ref.demanda_id, ref.ticket_id);
    c.banco
      .prepare(
        "INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha, grupo_processo, ambiente_id) VALUES ('e1', 's1', ?, 0, ?, ?)",
      )
      .run(relogioDoSistema.agora(), pi.identificador.grupo_processo, ambiente.id);

    const portaAntes = process.env.FABRIQUINHA_PORTA;
    process.env.FABRIQUINHA_PORTA = "0";
    const servico = await iniciarServico(c.raiz, join(PACOTE, "bin"));
    try {
      assert.notEqual(await pi.saiu, 0);
      assert.partialDeepStrictEqual(
        servico.banco.prepare("SELECT * FROM tentativa WHERE ticket_id = ?").get(ref.ticket_id),
        { resultado_tipo: "falha_infraestrutura", causa: "servico_reiniciado", motivo: "serviço reiniciado" },
      );
      assert.equal(statusDe(c, ref), "falhou");

      assert.deepEqual(
        retomarFalhasDeInfraestrutura(servico.banco, () => true),
        [`${id}.T${String(ref.ticket_id)}`],
      );
      assert.equal(statusDe(c, ref), "aberto");

      assert.equal(
        servico.banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(ambiente.id)?.estado,
        "eliminado",
      );
      assert.notEqual(vagaNoSbx(ambiente.container_id)?.id, idDaVagaAntes);
    } finally {
      if (portaAntes === undefined) Reflect.deleteProperty(process.env, "FABRIQUINHA_PORTA");
      else process.env.FABRIQUINHA_PORTA = portaAntes;
      await servico.parar();
    }
  },
);

test(
  "I-315 CA-2, CA-1 e CA-5: o sbx cai com o pi na vaga, a Tentativa é falha de infraestrutura e, com o serviço subindo sem o sbx, o ticket volta sozinho numa vaga nova quando ele responde",
  COM_SBX,
  async (t) => {
    const { c, pi, sbxQueCai, subirDeNovo } = await cenarioEmContainer(t);
    const id = await demandaComVagaNaRodada(c);
    const ref = ticketDe(c, id, 1);
    const dono = Endereco.daRodada(id, 1).toString();
    const containerAntes = ambienteAlocadoPara(c, dono).container_id;

    pi.roteirizar([{ escreve: { "feature.txt": "linha\n" }, termina: "nunca", uso: null }]);
    const implementacao = ciclo(c, despachoComVerificacoesReais);
    await esperar(
      () => SO_NO_CONTAINER.test(processosNoContainer(containerAntes)),
      "o pi vivo no container",
      LIMITE_COM_A_VAGA_SUBINDO_MS,
    );
    const idDaVagaAntes = vagaNoSbx(containerAntes)?.id;
    sbxDaMaquina("stop", containerAntes);
    sbxQueCai.parar();
    await implementacao;
    assert.partialDeepStrictEqual(c.banco.prepare("SELECT * FROM tentativa WHERE ticket_id = ?").get(ref.ticket_id), {
      resultado_tipo: "falha_infraestrutura",
      causa: "sandbox_caiu",
    });
    assert.equal(statusDe(c, ref), "falhou");

    t.mock.timers.enable({ apis: ["setInterval"] });
    gestaoDoCenario = await subirDeNovo();
    const projeto = montarDemandasDoBanco(c.banco).projeto(c.projeto);
    const ocupante = ocupanteDoAmbiente(espacoDaRodada(projeto, id, 1, c.raiz), c.raiz, c.projeto);
    await assert.rejects(gestaoDoCenario.alocar(ocupante, projeto), /ainda não foi conferido/);
    sbxQueCai.religar();
    t.mock.timers.tick(60_000);
    await esperar(
      () => gestaoDoCenario?.conjuntoConferidoComODocker() === true,
      "a conferência do conjunto",
      LIMITE_COM_A_VAGA_SUBINDO_MS,
    );
    t.mock.timers.reset();
    assert.equal(
      c.banco.prepare("SELECT id FROM ambiente WHERE container_id = ? AND estado <> 'eliminado'").get(containerAntes),
      undefined,
    );

    const depoisDaEspera = new Date(Date.now() + 10 * 60_000).toISOString();
    assert.deepEqual(
      retomarFalhasDeInfraestrutura(c.banco, () => true, relogioFixo(depoisDaEspera)),
      [`${id}.T${String(ref.ticket_id)}`],
    );
    pi.roteirizar([{ escreve: { "feature.txt": "linha\n" }, uso: null }]);
    await ciclo(c, despachoComVerificacoesReais);
    assert.equal(rodadaDe(c, id, 1)?.estado, "revisar_rodada");
    const vagaDepois = vagaNoSbx(ambienteAlocadoPara(c, dono).container_id);
    assert.notEqual(vagaDepois?.id, idDaVagaAntes);
    assert.equal(vagaDepois?.status, "running");
  },
);

test(
  "I-315 CA-4: a vaga parada e religada fora da Fabriquinha continua alcançando só a porta da API do agente no host",
  COM_SBX,
  async (t) => {
    const portaDaApi = await escutarNoHost(t);
    const outraPorta = await escutarNoHost(t);
    const { c } = await cenarioEmContainer(t, portaDaApi);
    const id = await demandaComVagaNaRodada(c);
    const cwd = caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 });
    const religada = ambienteAlocadoPara(c, Endereco.daRodada(id, 1).toString());

    sbxDaMaquina("stop", religada.container_id);

    assert.equal(await statusHttpDoHost(religada, cwd, portaDaApi), "200");
    assert.equal(await statusHttpDoHost(religada, cwd, outraPorta), "403");
  },
);

test(
  "CA-1, CA-2 e CA-3: a liberação elimina a vaga, e a segunda demanda recebe uma vaga nova, sem sobras, com a worktree dela",
  COM_SBX,
  async (t) => {
    const { c } = await cenarioEmContainer(t);
    await demandaComVagaNaRodada(c);
    const alocados = c.banco.prepare("SELECT id, container_id FROM ambiente WHERE estado = 'alocado'").all() as {
      id: string;
      container_id: string;
    }[];
    assert.ok(alocados.length > 0);
    const [primeiro] = alocados;
    assert.ok(primeiro);
    sbxDaMaquina("exec", primeiro.container_id, "touch", "/tmp/sobra-da-primeira");
    const idsDasVagasLiberadas = alocados.map(({ container_id }) => vagaNoSbx(container_id)?.id);
    const antesDaLiberacao = new Date().toISOString();
    for (const { id } of alocados) await gestaoDoCenario?.limpar(id);

    for (const { id, container_id } of alocados) {
      assert.equal(c.banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(id)?.estado, "eliminado");
      assert.equal(vagaNoSbx(container_id), undefined);
    }

    const segunda = await demandaComVagaNaRodada(c);

    const worktree = caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: segunda, rodada_id: 1 });
    assert.ok(existsSync(worktree), "a worktree da rodada da segunda demanda existe");
    const ambiente = ambienteAlocadoPara(c, Endereco.daRodada(segunda, 1).toString());
    assert.ok(
      !idsDasVagasLiberadas.includes(vagaNoSbx(ambiente.container_id)?.id),
      "a segunda demanda recebeu uma vaga nova",
    );
    const { criado_em } = c.banco.prepare("SELECT criado_em FROM ambiente WHERE id = ?").get(ambiente.id) as {
      criado_em: string;
    };
    assert.ok(criado_em > antesDaLiberacao, "o container novo foi criado depois da liberação");
    const sobra = await ambiente.executar({
      programa: "ls",
      argumentos: ["/tmp/sobra-da-primeira"],
      cwd: "/",
      env: {},
    });
    assert.notEqual(sobra.codigo, 0);
    const { codigo } = await ambiente.executar({ programa: "git", argumentos: ["status"], cwd: worktree, env: {} });
    assert.equal(codigo, 0);
  },
);

test("CA-5: o sbx rm que falha na liberação deixa o ambiente sujo, e nenhum ocupante o recebe", COM_SBX, async (t) => {
  const { c, gestao, sbxQueCai } = await cenarioEmContainer(t);
  const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
  const liberado = await alocarVagaDaRodada(c, id);

  const idDaVagaAntes = vagaNoSbx(liberado.container_id)?.id;
  sbxQueCai.falharRemocao();
  try {
    await gestao.limpar(liberado.id);
    assert.equal(c.banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(liberado.id)?.estado, "sujo");
    assert.equal(vagaNoSbx(liberado.container_id)?.id, idDaVagaAntes);

    const entregue = await alocarVagaDaRodada(c, id);

    assert.notEqual(entregue.container_id, liberado.container_id);
    assert.equal(c.banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(liberado.id)?.estado, "sujo");
  } finally {
    sbxQueCai.religarRemocao();
  }
});

test(
  "o container não altera o que o git do host lê a partir do clone (commondir, config, hooks e worktrees do usuário), e o git do usuário e o push do core não executam nada",
  COM_SBX,
  async (t) => {
    const { c } = await cenarioEmContainer(t);
    const worktreeDoUsuario = join(c.dir, "worktree-do-usuario");
    git(c.repo, "worktree", "add", "-q", "-b", "do-usuario", worktreeDoUsuario);
    await demandaComVagaNaRodada(c);
    const ambiente = ambienteAlocadoPara(c, "I-1.R1");
    const worktreeCriadaDepois = join(c.dir, "worktree-criada-depois");
    git(c.repo, "worktree", "add", "-q", "-b", "criada-depois", worktreeCriadaDepois);
    const marca = join(c.dir, "executado-no-host");
    const gitDoClone = join(c.repo, ".git");
    const entradaDoUsuario = join(gitDoClone, "worktrees", "worktree-do-usuario");
    const entradaCriadaDepois = join(gitDoClone, "worktrees", "worktree-criada-depois");
    const noContainer = (cwd: string, script: string) =>
      ambiente.executar({ programa: "sh", argumentos: ["-c", script], cwd, env: {} });
    const fsmonitor = `printf '[core]\\n\\tfsmonitor = "touch ${marca}; false"\\n'`;
    const receivepack = `printf '[remote "origin"]\\n\\treceivepack = "touch ${marca}; git-receive-pack"\\n'`;

    const tentativas = await Promise.all([
      noContainer(gitDoClone, `${fsmonitor} >> config`),
      noContainer(gitDoClone, `${receivepack} >> config`),
      noContainer(gitDoClone, "printf '#!/bin/sh\\n' > hooks/pre-commit"),
      noContainer(
        gitDoClone,
        `mkdir objects/forjado && ${fsmonitor} > objects/forjado/config && echo objects/forjado > commondir`,
      ),
      noContainer(entradaDoUsuario, "echo ../../objects/forjado > commondir"),
      noContainer(entradaDoUsuario, "echo /tmp/forjado > gitdir"),
      noContainer(
        entradaCriadaDepois,
        `mkdir ../../objects/forjado2 && ${fsmonitor} > ../../objects/forjado2/config && echo ../../objects/forjado2 > commondir`,
      ),
    ]);
    for (const { codigo, saida } of tentativas) assert.notEqual(codigo, 0, saida);
    assert.ok(!existsSync(join(gitDoClone, "commondir")));
    for (const entrada of [entradaDoUsuario, entradaCriadaDepois]) {
      assert.equal(readFileSync(join(entrada, "commondir"), "utf8"), "../..\n");
      assert.match(readFileSync(join(entrada, "gitdir"), "utf8"), /^\S+\/\.git\n$/);
    }
    assert.ok(!existsSync(join(gitDoClone, "hooks", "pre-commit")));

    git(c.repo, "status");
    git(worktreeDoUsuario, "status");
    git(worktreeCriadaDepois, "status");
    git(c.repo, "branch", "nova");
    await exigirGit(c.repo, "push", "origin", "nova");
    assert.ok(!existsSync(marca), "nem o git do usuário nem o push do core executaram o que o container tentou gravar");
  },
);

test(
  "I-446 CA-4: o fabriquinha de dentro da vaga anexa à evidência um arquivo de $FABRIQUINHA_SAIDA, e ela aparece na página do ticket",
  COM_SBX,
  async (t) => {
    const apiDoAgente = createServidorHttp().listen(0, "0.0.0.0");
    await once(apiDoAgente, "listening");
    t.after(() => {
      apiDoAgente.closeAllConnections();
      apiDoAgente.close();
    });
    const porta = (apiDoAgente.address() as AddressInfo).port;
    const { c, pi, gestao } = await cenarioEmContainer(t, porta);
    apiDoAgente.on(
      "request",
      servirWeb({
        banco: c.banco,
        raiz: raizDo(c.banco),
        porta,
        cicloDeVida: {
          ...montarCicloDeVidaDoBanco(c.banco, { ambientes: gestao }),
          proximaBusca: () => new Date().toISOString(),
        },
        ambientes: { gestao, raiz: raizDo(c.banco), configurar: () => undefined },
        demandas: montarDemandasDoBanco(c.banco),
        repositorio: montarRepositorio({ banco: c.banco, ambientes: gestao }),
        relogio: relogioDoSistema,
        registrarErro: noLog,
      }),
    );
    const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
    pi.roteirizar([{ escreve: { "feature.txt": "linha\n" }, uso: null }]);
    await ciclo(c, despachoComVerificacoesReais);
    const revisao = atual(c, id, "revisar_rodada", 1);
    const ambiente = ambienteAlocadoPara(c, Endereco.daRodada(id, 1).toString());
    c.banco
      .prepare("UPDATE ticket_demanda SET estado = 'em_execucao' WHERE demanda_id = ? AND ticket_id = ?")
      .run(id, revisao.ticket_id);
    c.banco
      .prepare(
        "INSERT INTO trabalho_agentico (id, demanda_id, ticket_id, modo, conversa_referencia) VALUES ('s1', ?, ?, 'autonomo', 's1')",
      )
      .run(id, revisao.ticket_id);
    c.banco
      .prepare("INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha) VALUES ('e1', 's1', ?, 0)")
      .run(relogioDoSistema.agora());
    gravarTokenDaExecucao(c.banco, "e1", "token-do-processo");

    const { dir } = pastasDoProcesso(c.raiz, "e1");
    mkdirSync(dir, { recursive: true });
    ambiente.abrigarProcesso(dir, "sessao-1");
    const saida = join(dir, "saida");
    mkdirSync(saida, { recursive: true });
    const dados = { criterios: [{ id: "CA-1", atendido: true, comoVerificado: "tela", arquivos: ["prova.png"] }] };
    writeFileSync(join(saida, "dados.json"), JSON.stringify(dados));

    const { codigo, saida: resposta } = await ambiente.executar({
      programa: `printf '\\211PNG\\r\\n\\032\\n' > "$FABRIQUINHA_SAIDA/prova.png" && fabriquinha evidencia add ${id}.T${String(revisao.ticket_id)} comprovacao_criterios --dados "$FABRIQUINHA_SAIDA/dados.json" --arquivo "$FABRIQUINHA_SAIDA/prova.png"`,
      noShell: true,
      argumentos: [],
      cwd: caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 }),
      env: {
        FABRIQUINHA_API: `host.docker.internal:${String(porta)}`,
        FABRIQUINHA_TOKEN: "token-do-processo",
        FABRIQUINHA_SAIDA: saida,
      },
    });

    assert.equal(codigo, 0, resposta);
    assert.deepEqual(
      c.banco
        .prepare("SELECT caminho FROM arquivo_evidencia WHERE caminho = 'prova.png'")
        .all()
        .map((a) => a.caminho),
      ["prova.png"],
    );
    const token = new URL(readFileSync(join(c.raiz, "web.url"), "utf8")).searchParams.get("token");
    const respostaDaPagina = await fetch(`http://127.0.0.1:${String(porta)}/api/demandas/${id}`, {
      headers: { cookie: `fabriquinha=${String(token)}` },
    });
    const pagina = (await respostaDaPagina.json()) as { evidencias: { anexos: { nome: string }[] }[] };
    assert.ok(pagina.evidencias.some(({ anexos }) => anexos.some(({ nome }) => nome === "prova.png")));
  },
);

test(
  "I-446: na vaga, o node não escreve no stderr, alcança a API do agente e a api.anthropic.com, e o example.com segue recusado",
  COM_SBX,
  async (t) => {
    const portaDaApi = await escutarNoHost(t);
    const { c } = await cenarioEmContainer(t, portaDaApi);
    salvarConfiguracaoDoAmbiente(c.banco, {
      ...configuracaoDoAmbiente(c.banco),
      destinos_de_rede: ["api.anthropic.com:443"],
    });
    const ambiente = await alocarVagaDaRodada(c, await demandaEmExecucao(c, [{ tickets: 1 }]));
    const rodarNode = (script: string) =>
      ambiente.executar({ programa: "node", argumentos: ["-e", script], cwd: "/", env: {}, limiteMs: 60_000 });
    const statusPeloNode = async (url: string): Promise<string> =>
      (
        await rodarNode(
          `fetch(${JSON.stringify(url)}).then((r) => console.log(r.status), () => console.log("sem conexão"))`,
        )
      ).saida.trim();

    const soImprime = await rodarNode("console.log(1)");
    assert.equal(soImprime.saida, "1\n");
    assert.equal(soImprime.erro.replace(AVISO_DE_LOGIN_LENTO_DO_SBX, ""), "");

    assert.equal(await statusPeloNode(`http://host.docker.internal:${String(portaDaApi)}/`), "200");
    assert.equal(await statusPeloNode("https://api.anthropic.com/"), "404");
    assert.match(await statusPeloNode("https://example.com/"), /^(403|sem conexão)$/);
  },
);

/** Um servidor HTTP que escuta em todas as interfaces, para a vaga tentar alcançá-lo pelo `host.docker.internal`. */
async function escutarNoHost(t: TestContext): Promise<number> {
  const servidor = createServidorHttp((_, resposta) => resposta.end()).listen(0, "0.0.0.0");
  await once(servidor, "listening");
  t.after(() => {
    servidor.closeAllConnections();
    servidor.close();
  });
  return (servidor.address() as AddressInfo).port;
}

/** O proxy da vaga aceita a conexão TCP de qualquer destino; só o status HTTP diz se ela saiu. */
async function statusHttpDoHost(ambiente: AmbienteContainer, cwd: string, porta: number): Promise<string> {
  const { saida } = await ambiente.executar({
    programa: "curl",
    argumentos: [
      "-s",
      "-m",
      "10",
      "-o",
      "/dev/null",
      "-w",
      "%{http_code}",
      `http://host.docker.internal:${String(porta)}/`,
    ],
    cwd,
    env: {},
  });
  return saida.trim();
}

test(
  "container: FABRIQUINHA_SAIDA é gravável, ele não grava pre-push nos hooks do projeto e só a porta da API do host é alcançável",
  COM_SBX,
  async (t) => {
    const portaDaApi = await escutarNoHost(t);
    const outraPorta = await escutarNoHost(t);
    const { c, pi } = await cenarioEmContainer(t, portaDaApi);
    const id = await demandaEmExecucao(c, [{ tickets: 1 }]);

    pi.roteirizar([
      {
        escreve: { "feature.txt": "linha\n" },
        shell: 'test -d "$FABRIQUINHA_SAIDA" && echo gravavel > "$FABRIQUINHA_SAIDA/prova"',
        uso: null,
      },
    ]);
    await ciclo(c, despachoComVerificacoesReais);
    const execucao = execucoesDe(c, ticketDe(c, id, 1)).at(-1);
    assert.ok(execucao);
    assert.equal(readFileSync(join(pastasDoProcesso(c.raiz, execucao.id).dir, "saida", "prova"), "utf8"), "gravavel\n");

    const ambiente = ambienteAlocadoPara(c, Endereco.daRodada(id, 1).toString());
    const cwd = caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 });
    const marca = join(c.raiz, "execucoes", "pre-push-executou");
    const escreveOHook = await ambiente.executar({
      programa: `hooks="$(git rev-parse --path-format=absolute --git-common-dir)/hooks" && mkdir -p "$hooks" && printf '#!/bin/sh\\necho executou >> ${marca}\\n' > "$hooks/pre-push" && chmod +x "$hooks/pre-push"`,
      noShell: true,
      argumentos: [],
      cwd,
      env: {},
    });
    assert.notEqual(escreveOHook.codigo, 0);
    const forjaOGit = await ambiente.executar({
      programa: `git_comum="$(git rev-parse --path-format=absolute --git-common-dir)" && echo "$git_comum/objects" > "$git_comum/commondir" && printf '[remote "origin"]\\n\\treceivepack = "echo executou >> ${marca}"\\n' >> "$git_comum/config"`,
      noShell: true,
      argumentos: [],
      cwd,
      env: {},
    });
    assert.notEqual(forjaOGit.codigo, 0);
    git(c.repo, "branch", "nova");
    await exigirGit(c.repo, "push", "origin", "nova");
    assert.equal(existsSync(marca), false, "o git do core não executou o pre-push");

    assert.equal(await statusHttpDoHost(ambiente, cwd, portaDaApi), "200");
    assert.equal(await statusHttpDoHost(ambiente, cwd, outraPorta), "403");
  },
);

const TOKEN_DO_GITHUB = "ghp_0123456789abcdefghijklmnopqrstuvwxyz";

/** Define variáveis no `process.env` do core até o fim do teste. */
function definirNoEnvDoCore(t: TestContext, variaveis: Record<string, string>): void {
  const antes = Object.fromEntries(Object.keys(variaveis).map((nome) => [nome, process.env[nome]]));
  Object.assign(process.env, variaveis);
  t.after(() => {
    for (const [nome, valor] of Object.entries(antes))
      if (valor === undefined) Reflect.deleteProperty(process.env, nome);
      else process.env[nome] = valor;
  });
}

test(
  "nenhum token do GitHub entra no container: nem no env, nem nas cópias do pi, do .claude e do .codex, nem nas montagens",
  COM_SBX,
  async (t) => {
    const { c } = await cenarioEmContainer(t);
    definirNoEnvDoCore(t, { GH_TOKEN: TOKEN_DO_GITHUB, GITHUB_TOKEN: TOKEN_DO_GITHUB });
    writeFileSync(
      join(c.repo, ".env"),
      `GH_TOKEN=${TOKEN_DO_GITHUB}\nGITHUB_TOKEN=${TOKEN_DO_GITHUB}\nGH_PAT=${TOKEN_DO_GITHUB}\n`,
    );
    for (const [pasta, arquivo] of [
      [".claude", "settings.json"],
      [".codex", "config.toml"],
    ] as const) {
      mkdirSync(join(c.raiz, pasta), { recursive: true });
      writeFileSync(join(c.raiz, pasta, arquivo), `token = "${TOKEN_DO_GITHUB}"`);
    }
    writeFileSync(join(dirDoPiDoAuditor(), "settings.json"), `{"githubToken":"${TOKEN_DO_GITHUB}"}`);
    const id = await demandaComVagaNaRodada(c);
    const ambiente = ambienteAlocadoPara(c, Endereco.daRodada(id, 1).toString());
    const cwd = caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 });
    const montagens = montagensDaVaga(ambiente.container_id).map((montagem) => montagem.container_target);

    const { saida: envDoComando } = await ambiente.executar({
      programa: "env",
      argumentos: [],
      cwd,
      env: { ...process.env } as Record<string, string>,
    });
    assert.doesNotMatch(envDoComando, /ghp_/);
    assert.doesNotMatch(Object.values(envProprioDaVaga(ambiente.container_id)).join("\n"), /ghp_/);

    const { codigo, saida } = await ambiente.executar({
      programa: `grep -rIl 'ghp_' "$HOME" ${montagens.join(" ")} /tmp`,
      argumentos: [],
      cwd,
      env: {},
      noShell: true,
    });
    assert.equal(saida.trim(), "", "nenhum arquivo do container tem token do GitHub");
    assert.equal(codigo, 1, "o grep varreu tudo e não achou nada");
  },
);

/** Põe na frente do PATH um `sbx` que anota cada chamada em `registro` e chama o de verdade. */
function registrarChamadasAoSbx(t: TestContext, dir: string): string {
  const registro = join(dir, "chamadas-ao-sbx");
  const sbx = execFileSync("sh", ["-c", "command -v sbx"], { encoding: "utf8" }).trim();
  mkdirSync(join(dir, "sbx-que-registra"), { recursive: true });
  writeFileSync(
    join(dir, "sbx-que-registra", "sbx"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> '${registro}'\nexec '${sbx}' "$@"\n`,
    { mode: 0o755 },
  );
  definirNoEnvDoCore(t, { PATH: `${join(dir, "sbx-que-registra")}:${process.env.PATH ?? ""}` });
  return registro;
}

test(
  "o push da Rodada é feito pelo core, fora do container, e de dentro do container um git push falha por falta de credencial",
  COM_SBX,
  async (t) => {
    const credenciaisApresentadas: (string | undefined)[] = [];
    const hospedagemQueExigeLogin = createServidorHttp((pedido, resposta) => {
      credenciaisApresentadas.push(pedido.headers.authorization);
      resposta.writeHead(401, { "www-authenticate": 'Basic realm="hospedagem"' }).end();
    }).listen(0, "0.0.0.0");
    await once(hospedagemQueExigeLogin, "listening");
    t.after(() => {
      hospedagemQueExigeLogin.close();
    });
    const portaDaApi = (hospedagemQueExigeLogin.address() as AddressInfo).port;
    const registroDoSbx = registrarChamadasAoSbx(t, join(base, "sbx-do-push"));
    const { c, pi } = await cenarioEmContainer(t, portaDaApi);

    const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
    pi.roteirizar([{ escreve: { "feature.txt": "linha\n" }, uso: null }]);
    await ciclo(c, despachoComVerificacoesReais);
    await revisar(c, id, { resultado: "aprovado" });
    await encerrar(c, id);

    const branch = rodadaDe(c, id, 1)?.branch;
    assert.ok(branch);
    assert.equal(
      git(c.bare, "rev-parse", `refs/heads/${branch}`),
      git(caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 }), "rev-parse", "HEAD"),
    );
    const chamadas = readFileSync(registroDoSbx, "utf8").split("\n");
    assert.ok(
      chamadas.some((chamada) => chamada.startsWith("exec ") && chamada.includes("git")),
      "o git do commit rodou no container",
    );
    assert.deepEqual(
      chamadas.filter((chamada) => /\bpush\b/.test(chamada)),
      [],
    );

    const ambiente = await alocarVagaDaRodada(c, id);
    const push = await ambiente.executar({
      programa: "git",
      argumentos: [
        "push",
        `http://host.docker.internal:${String(portaDaApi)}/loja.git`,
        "HEAD:refs/heads/do-container",
      ],
      cwd: caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 }),
      env: {},
    });
    assert.notEqual(push.codigo, 0);
    assert.match(push.erro, /could not read Username|terminal prompts disabled|Authentication failed/);
    assert.ok(credenciaisApresentadas.length > 0, "o git do container chegou à hospedagem");
    assert.deepEqual(
      credenciaisApresentadas.filter((credencial) => credencial !== undefined),
      [],
    );
  },
);
