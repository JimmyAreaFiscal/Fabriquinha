import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { zstdCompressSync } from "node:zlib";
import { basename, delimiter, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { plataformaDoSistema } from "../../../../../shared/infra/plataforma/plataforma.ts";
import { comandoQueDormeSegundos, comandoQueSaiComCodigo } from "../../../../comandos_de_shell_para_teste.ts";
import { instalarProgramaFalsoEmNode } from "../../../../programa_falso_para_teste.ts";
import {
  abrirBancoTemporario,
  removerSkillsDeMetodoSemeadas,
} from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  instalarPiFalso,
  PULAR_CONSULTA_DO_PI_NO_WINDOWS,
  type PassoPi,
} from "../../../../../../apoio-testes/falsos/pi_falso.ts";
import { setTimeout as dormir } from "node:timers/promises";
import {
  type AgregadoDemanda,
  montarRetornoAoAgente,
  tentativaAnteriorEmMemoria,
  motivoDaFalhaDoTicket,
  carregarDemanda,
} from "../../../processo/publico.ts";
import {
  CATALOGO_DE_ETAPAS,
  type ConfiguracaoAgente,
  Endereco,
  type FalhaDaTentativa,
  falhaInterrompidaPeloAuditor,
  acrescentarAoPadraoGlobalDaEtapa,
} from "../../../etapas/publico.ts";
import { caminhoArquivoComprimido, guardarBytes } from "../../../../../shared/armazenamento/arquivos.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import { ConducaoDeImplementar } from "../implementar/conducao_de_implementar.ts";
import { gravarLogsDaDevolucao } from "../implementar/logs_da_devolucao.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import {
  commitarArquivo,
  gravarCommitDemanda,
  garantirWorktreeDemanda,
  rodarGit,
} from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { comDemanda } from "../../../processo/armazenamento/agregado_da_demanda.ts";
import { gravarAgregadoPronto } from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import {
  editarArquivoDaMemoria,
  instalarSkillDaPasta,
  lerSkillsEmbutidas,
  listarSkillsDaExecucao,
  montarSessoesDeAgente,
} from "../../../../sessoes/publico.ts";
import { criarRepositorioDeTeste } from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { interromperExecucaoDemanda, iniciarExecucaoDemanda } from "./execucao_demanda.ts";
import {
  AmbienteHostLocal,
  gestaoQueSoUsa,
  ligarGestaoDeAmbientesNosModulos,
  modulosDoCicloDeTeste,
  gestaoLigadaNosModulos,
} from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { promptDaEtapa } from "../../../../../../apoio-testes/prompt_da_etapa.ts";
import { instrucoesDeSistemaDoTicket } from "../prompt/instrucoes_de_sistema.ts";
import { reservadoPeloDespacho } from "../../../../../../apoio-testes/reserva_do_despacho.ts";
import { registrarProjeto } from "../../../../../../apoio-testes/demandas_de_teste.ts";
import {
  pastasDoProcesso,
  criarSessao,
  iniciarExecucao,
  comSessoesDoTicket,
  donoDoTicket,
  carregarSessoesDoTicket,
  motorDoBanco,
} from "../../../../../../apoio-testes/sessoes_de_teste.ts";
import { recuperarAposReinicio } from "../../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";

const ambiente = new AmbienteHostLocal();

function processoEstaVivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw erro;
  }
}

/** Onde o PID não sobrevive à saída do serviço (Windows), o órfão de um teste não é alcançado pelo serviço: o teste o encerra. */
function encerrarOrfaQueOServicoNaoAlcanca(pid: number): void {
  const plataforma = plataformaDoSistema();
  if (!plataforma.identificadorSinalizavelDepoisDeSair) plataforma.encerrarArvoreDeProcessos(pid, "SIGKILL");
}

/** A execução aberta que tem o token do agente, pela lista das Sessões. */
const execucaoVivaDoToken = (banco: DatabaseSync, token: string): string | undefined =>
  montarSessoesDeAgente({ banco })
    .listar({ token })[0]
    ?.execucoes.find((e) => e.fim == null)?.id;

const em = "2026-01-01T00:00:00.000Z";
const MODELO_DA_ETAPA = { provedor: "claude-bridge", nome: "claude-sonnet-5-5" };
const temporario = mkdtempSync(join(tmpdir(), "fabriquinha-exec-demanda-"));
process.env.PI_CODING_AGENT_DIR = join(temporario, "pi-agent");
delete process.env.FABRIQUINHA_PORTA;

const PASSO_PI: PassoPi = {
  resposta: "",
  usuario: false,
  modelo: { provedor: "anthropic", modelo: "claude-teste" },
  uso: { cacheRead: 100, cacheWrite: 3, totalTokens: 115 },
};

const abertos: DatabaseSync[] = [];
after(() => {
  for (const b of abertos) b.close();
});

interface Opcoes {
  etapas?: {
    etapa: string;
    persona_id: number;
    effort?: ConfiguracaoAgente["effort"];
    modelo?: typeof MODELO_DA_ETAPA;
  }[];
  modeloDoAuditorAutomatico?: typeof MODELO_DA_ETAPA;
  /** O serviço cria a worktree da demanda (ticket global); senão ela já existe, para os tickets de rodada. */
  semWorktree?: boolean;
  /** Comando de preparação da worktree (padrão: sair com código 0). */
  preparacao?: string;
  harness?: "pi" | "claude-code";
}

/** Projeto `loja` configurado, demanda I-1 em execução (rodadas 1 e 2) e a worktree da demanda criada. */
async function cenario({
  etapas = [],
  semWorktree,
  preparacao = comandoQueSaiComCodigo(0),
  harness,
  modeloDoAuditorAutomatico,
}: Opcoes = {}) {
  const c = criarRepositorioDeTeste();
  const { banco } = abrirBancoTemporario(c.raiz);
  removerSkillsDeMetodoSemeadas(banco);
  abertos.push(banco);
  registrarProjeto(banco, {
    nome: "loja",
    branch_base: "integracao",
    chave_sonarqube: "k",
    raiz_git: c.repo,
    hospedagem: "github",
    ...(harness && { harness }),
    ...(modeloDoAuditorAutomatico && { modelo_auditor_automatico: modeloDoAuditorAutomatico }),
    etapas,
    verificacoes: {
      preparacao: [preparacao],
      fitness: [{ nome: "f", comando: comandoQueSaiComCodigo(0), descricao: "d" }],
      linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: comandoQueSaiComCodigo(0) }],
    },
  });
  const ticket = (ticket_id: number, etapa: string, extra: object = {}) => ({
    demanda_id: "I-1",
    ticket_id,
    etapa,
    estado: "aberto",
    estado_alterado_em: em,
    criado_por: { tipo: "fabriquinha" },
    ...extra,
  });
  const rodada = (rodada_id: number) => ({
    demanda_id: "I-1",
    rodada_id,
    titulo: `r${String(rodada_id)}`,
    estado: "implementar",
    estado_alterado_em: "2026-01-01T00:00:00.000Z",
    e2e: false,
    branch: `fabriquinha/I-1-${String(rodada_id)}`,
  });
  gravarAgregadoPronto(banco, {
    demanda: {
      id: "I-1",
      projeto: "loja",
      titulo: "t",
      tipo: "funcionalidade",
      descricao: "d",
      estado: "em_execucao",
      estado_alterado_em: em,
      criada_por: { tipo: "externo", ferramenta: "claude", sessao: "s1" },
      enviada: true,
      branch: "fabriquinha/I-1",
    },
    rodadas: [rodada(1), rodada(2)],
    dependencias_rodada: [],
    criterios_citados: [],
    tickets: [
      ticket(1, "implementar", { rodada_id: 2 }),
      ticket(2, "implementar", { rodada_id: 2, configuracao_agente: { effort: "high" } }),
      ticket(3, "planejar"),
      ticket(4, "revisar_demanda"),
      ticket(5, "encerrar_demanda"),
      ticket(6, "resolver_conflito"),
      ticket(7, "implementar", { rodada_id: 1 }),
    ],
    tentativas: [],
    dependencias_ticket: [],
    caminhos_ticket: [],
    arquivos_previstos_rodada: [],
    arquivos_previstos_demanda: [],
    versoes_plano: [],
    problemas: [],
    encerramentos_anteriores: [],
    decisoes: [],
    evidencias: [],
  } as unknown as AgregadoDemanda);
  if (!semWorktree) await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, "I-1", c.log);
  const piFalso = instalarPiFalso(c.dir).roteirizar([PASSO_PI]);
  return {
    c,
    banco,
    piFalso,
    /** O que o pi falso anotou, de todas as execuções. */
    registro: () => piFalso.registro(),
    sessoes: (ticket_id: number) => carregarSessoesDoTicket(banco, { demanda_id: "I-1", ticket_id }),
  };
}

const ref = (ticket_id: number) => ({ demanda_id: "I-1", ticket_id });
/** O fechamento do implementar (falhar, devolver, concluir) é da condução; estes testes a usam para ver o ticket. */
/** A condução do `implementar`, que para junto com o motor das Sessões, como na parada do serviço. */
const conduzirImplementar = (banco: DatabaseSync, ticket_id: number) =>
  new ConducaoDeImplementar({
    ...modulosDoCicloDeTeste(banco),
    emParada: () => motorDoBanco(banco).emParada(),
    relogio: relogioFixo("2026-01-01T00:00:00.000Z"),
    registro: anotar,
  }).conduzir(reservadoPeloDespacho(banco, Endereco.doTicket("I-1", ticket_id)));
const valorDe = (argv: string[], nome: string) => argv[argv.indexOf(nome) + 1];

test("sessão nova explícita não retoma a anterior; commits e anexos gravados entram no contexto", async () => {
  const { banco, sessoes, registro } = await cenario();
  gravarCommitDemanda(banco, "I-1", 1, { sha: "a".repeat(40), mensagem: "feat: anterior", em, arquivos: [] });
  banco
    .prepare(
      "INSERT INTO evidencia_demanda (id, demanda_id, tipo, dados, em) VALUES ('manual', 'I-1', 'desenho_solucao', '{}', ?)",
    )
    .run(em);
  banco
    .prepare("INSERT INTO arquivo_evidencia VALUES ('manual', 1, 'manual.txt', ?, 'text/plain', 3)")
    .run("b".repeat(64));
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(3), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(3), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    iniciarEmSessaoNova: true,
  }).fim;
  assert.equal(sessoes(3).sessoes.length, 2);
  assert.notEqual(sessoes(3).execucoes[0]?.trabalho_id, sessoes(3).execucoes[1]?.trabalho_id);
  assert.ok(
    registro()
      .filter((entrada) => entrada.comando?.type === "prompt")
      .every((entrada) => entrada.comando?.message?.includes("manual.txt")),
  );
});

test("CA-1: sessão ligada ao ticket e execução aberta com o grupo de processo do pi", async () => {
  const { banco, sessoes, piFalso } = await cenario();
  piFalso.roteirizar([{ ...PASSO_PI, termina: "nunca" }]);
  const { id, fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 0.05,
  });
  let e = sessoes(1).execucoes[0];
  assert.equal(e?.id, id);
  assert.equal(e.fim, null);
  assert.deepEqual(carregarDemanda(banco, "I-1").tentativas, [
    {
      ticket: Endereco.doTicket("I-1", 1),
      numero: 1,
      processo_id: id,
      inicio: e.inicio,
    },
  ]);
  while (e?.grupo_processo === undefined) {
    await dormir(20);
    e = sessoes(1).execucoes[0];
  }
  const [sessao] = sessoes(1).sessoes;
  assert.deepEqual(
    { dono: sessao?.dono, conversa: sessao?.conversa_referencia === sessao?.id },
    { dono: donoDoTicket(ref(1)), conversa: true },
  );
  assert.equal(sessao?.modo, "autonomo");
  assert.equal(e.fim, null);
  assert.equal(processoEstaVivo(e.grupo_processo), true);
  await fim;
});

test("CA-2: retomar o ticket usa a mesma sessão e passa o identificador ao pi", async () => {
  const { banco, sessoes, registro } = await cenario();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    modo: "interativo",
  }).fim;
  const { sessoes: ss, execucoes } = sessoes(1);
  assert.equal(ss.length, 1);
  assert.equal(ss[0]?.modo, "autonomo");
  assert.deepEqual(
    execucoes.map((e) => [e.trabalho_id, e.fim !== null]),
    [
      [ss[0].id, true],
      [ss[0].id, true],
    ],
  );
  const inicios = registro().filter((r) => r.evento === "inicio");
  assert.deepEqual(
    inicios.map((r) => valorDe(r.argv ?? [], "--session-id")),
    [ss[0].id, ss[0].id],
  );
});

test("CA-3: effort do ticket e modelo da etapa, gravados e passados ao pi", async () => {
  const { banco, sessoes, registro } = await cenario({
    etapas: [{ etapa: "implementar", persona_id: 1, effort: "low" }],
  });
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(2), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  assert.deepEqual(sessoes(2).execucoes[0]?.configuracao_agente, { modelo: MODELO_DA_ETAPA, effort: "high" });
  assert.equal(sessoes(2).execucoes[0]?.persona_id, 1);
  const argv = registro()[0]?.argv ?? [];
  assert.deepEqual(
    [valorDe(argv, "--provider"), valorDe(argv, "--model"), valorDe(argv, "--thinking")],
    ["claude-bridge", "claude-sonnet-5-5", "high"],
  );
});

const CLAUDE_FALSO = `
const readline = require("node:readline");
const emitir = (registro) => console.log(JSON.stringify(registro));
emitir({ type: "system", subtype: "init" });
readline.createInterface({ input: process.stdin }).on("line", (linha) => {
  if (JSON.parse(linha).type !== "user") return;
  const message = { id: "m1", model: "claude-teste", content: [{ type: "text", text: "feito no claude" }], usage: { input_tokens: 3, output_tokens: 2 } };
  emitir({ type: "assistant", message });
  emitir({ type: "result", subtype: "success", is_error: false });
}).on("close", () => process.exit(0));
`;

test("I-406 CA-1, CA-2: o projeto com harness claude-code roda o ticket no claude e a conversa fica na sessão; sem o campo, roda o pi", async () => {
  const noClaude = await cenario({ harness: "claude-code" });
  const pastaDoClaude = join(noClaude.c.dir, "claude-falso");
  mkdirSync(pastaDoClaude, { recursive: true });
  instalarProgramaFalsoEmNode(pastaDoClaude, "claude", CLAUDE_FALSO);
  const pathAntes = process.env.PATH;
  process.env.PATH = [pastaDoClaude, pathAntes].join(delimiter);
  try {
    const falha = await iniciarExecucaoDemanda(modulosDoCicloDeTeste(noClaude.banco), ref(1), {
      montarPrompt: promptDaEtapa,
      limiteMin: 1,
    }).fim;
    assert.equal(falha, undefined);
    assert.deepEqual(noClaude.registro(), []);
    const { execucoes, usos } = noClaude.sessoes(1);
    assert.equal(execucoes[0]?.falha, false);
    assert.equal(usos[0]?.modelo_nome, "claude-teste");
    const [sessao] = montarSessoesDeAgente({ banco: noClaude.banco }).listar({ donos: { grupos: ["I-1"] } });
    const conversa = montarSessoesDeAgente({ banco: noClaude.banco }).conversa(sessao?.id ?? "");
    assert.match(JSON.stringify(conversa.entradas), /feito no claude/);
    const noPi = await cenario();
    await iniciarExecucaoDemanda(modulosDoCicloDeTeste(noPi.banco), ref(1), {
      montarPrompt: promptDaEtapa,
      limiteMin: 1,
    }).fim;
    assert.equal(noPi.registro().length > 0, true);
  } finally {
    process.env.PATH = pathAntes;
  }
});

test("I-406 CA-3: o projeto com harness claude-code, sem o claude no PATH, falha a execução com o motivo 'o claude não está no ambiente'", async () => {
  const { banco, sessoes } = await cenario({ harness: "claude-code" });
  const pathAntes = process.env.PATH;
  process.env.PATH = (pathAntes ?? "")
    .split(delimiter)
    .filter((pasta) => !existsSync(join(pasta, "claude")))
    .join(delimiter);
  try {
    const falha = await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
      montarPrompt: promptDaEtapa,
      limiteMin: 1,
    }).fim;
    assert.equal(sessoes(1).execucoes[0]?.falha, true);
    assert.match(falha?.motivo ?? "", /o claude não está no ambiente/);
  } finally {
    process.env.PATH = pathAntes;
  }
});

test("CA-7: o argv do pi do implementar traz as ferramentas da etapa", async () => {
  const { banco, registro } = await cenario({});
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(2), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  assert.equal(
    valorDe(registro()[0]?.argv ?? [], "--tools"),
    CATALOGO_DE_ETAPAS.implementar.capacidades.ferramentas.join(","),
  );
});

test(
  "a execução da persona recebe memoria/ e a seção Sua memória; sem memória, nem pasta nem seção; a triagem leva a memória inteira",
  { skip: PULAR_CONSULTA_DO_PI_NO_WINDOWS },
  async (t) => {
    const cobertura = process.env.NODE_V8_COVERAGE;
    delete process.env.NODE_V8_COVERAGE;
    t.after(() => {
      if (cobertura !== undefined) process.env.NODE_V8_COVERAGE = cobertura;
    });
    const etapas = [{ etapa: "implementar", persona_id: 1 }];
    const sem = await cenario({ etapas });
    const executadaSem = iniciarExecucaoDemanda(modulosDoCicloDeTeste(sem.banco), ref(2), {
      montarPrompt: promptDaEtapa,
      limiteMin: 1,
    });
    await executadaSem.fim;
    const pastaSem = pastasDoProcesso(sem.c.raiz, executadaSem.id).dir;
    assert.equal(existsSync(join(pastaSem, "memoria")), false);
    assert.doesNotMatch(readFileSync(join(pastaSem, "prompt.md"), "utf8"), /Sua memória/);

    const { banco, c, piFalso, registro } = await cenario({ etapas });
    editarArquivoDaMemoria(banco, 1, "memoria.md", "# Testes\n- uma regra", "2026-10-01T12:00:00.000Z");
    piFalso.roteirizar([
      {
        ...PASSO_PI,
        termina: "nunca",
        eventos: [
          {
            type: "tool_execution_start",
            toolCallId: "p1",
            toolName: "perguntar",
            args: { question: "Corrijo o Sonar?", options: [{ label: "Sim" }, { label: "Não" }] },
          },
          {
            type: "extension_ui_request",
            id: "d1",
            method: "select",
            title: "Corrijo o Sonar?",
            options: ["Sim", "Não"],
          },
        ],
      },
      { chamadaUnica: { saida: { decisao: "responder", resposta: "Sim", justificativa: "Sonar se corrige" } } },
    ]);
    const { id, fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(2), {
      montarPrompt: promptDaEtapa,
      limiteMin: 1,
    });
    await fim;
    const { dir } = pastasDoProcesso(c.raiz, id);
    assert.equal(readFileSync(join(dir, "memoria", "memoria.md"), "utf8"), "# Testes\n- uma regra");
    const prompt = readFileSync(join(dir, "prompt.md"), "utf8");
    assert.match(prompt, /## Sua memória\n\n# Testes\n- uma regra\n\n# Contexto/);
    const triagem = registro().find((r) => r.evento === "chamada_unica");
    assert.match(String(triagem?.argv?.at(-1)), /### memoria\.md\n\n# Testes\n- uma regra/);
  },
);

test(
  "a pergunta do agente autônomo passa pelo Auditor automático com o modelo da execução, e a resposta volta ao agente",
  { skip: PULAR_CONSULTA_DO_PI_NO_WINDOWS },
  async (t) => {
    const cobertura = process.env.NODE_V8_COVERAGE;
    delete process.env.NODE_V8_COVERAGE;
    t.after(() => {
      if (cobertura !== undefined) process.env.NODE_V8_COVERAGE = cobertura;
    });
    for (const etapas of [[{ etapa: "implementar", persona_id: 1 }], []]) {
      const { banco, registro, piFalso } = await cenario({ etapas });
      piFalso.roteirizar([
        {
          ...PASSO_PI,
          termina: "nunca",
          eventos: [
            {
              type: "tool_execution_start",
              toolCallId: "p1",
              toolName: "perguntar",
              args: { question: "Corrijo o Sonar?", options: [{ label: "Sim" }, { label: "Não" }] },
            },
            {
              type: "extension_ui_request",
              id: "d1",
              method: "select",
              title: "Corrijo o Sonar?",
              options: ["Sim", "Não"],
            },
          ],
        },
        { chamadaUnica: { saida: { decisao: "responder", resposta: "Sim", justificativa: "Sonar se corrige" } } },
      ]);
      await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(2), { montarPrompt: promptDaEtapa, limiteMin: 1 })
        .fim;
      const triagem = registro().find((r) => r.evento === "chamada_unica");
      const argv = triagem?.argv ?? [];
      assert.equal(argv.includes("--model") ? valorDe(argv, "--model") : undefined, "claude-bridge/claude-sonnet-5-5");
      assert.match(String(triagem?.argv?.at(-1)), /Ticket I-1\.T2, etapa implementar/);
      assert.deepEqual(registro().find((r) => r.comando?.type === "extension_ui_response")?.comando?.value, "Sim");
    }
  },
);

const MODELO_OPUS = { provedor: "claude-bridge", nome: "claude-opus-5-5" };

test("I-437 CA-10: o modelo escolhido para a etapa vale no lugar do da persona", async () => {
  const { banco, sessoes, registro } = await cenario({
    etapas: [{ etapa: "implementar", persona_id: 1, modelo: MODELO_OPUS }],
  });
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  assert.deepEqual(sessoes(1).execucoes[0]?.configuracao_agente?.modelo, MODELO_OPUS);
  const argv = registro()[0]?.argv ?? [];
  assert.deepEqual([valorDe(argv, "--provider"), valorDe(argv, "--model")], ["claude-bridge", "claude-opus-5-5"]);
});

test("I-437 CA-12: a etapa sem modelo escolhido registra o modelo da persona", async () => {
  const { banco, sessoes } = await cenario({ etapas: [{ etapa: "implementar", persona_id: 1, effort: "low" }] });
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  assert.deepEqual(sessoes(1).execucoes[0]?.configuracao_agente?.modelo, MODELO_DA_ETAPA);
});

test(
  "I-437 CA-11: a triagem da pergunta usa o modelo escolhido para o Auditor automático, e sem ele o da persona",
  { skip: PULAR_CONSULTA_DO_PI_NO_WINDOWS },
  async (t) => {
    const cobertura = process.env.NODE_V8_COVERAGE;
    delete process.env.NODE_V8_COVERAGE;
    t.after(() => {
      if (cobertura !== undefined) process.env.NODE_V8_COVERAGE = cobertura;
    });
    for (const [modeloDoAuditorAutomatico, esperado] of [
      [MODELO_OPUS, "claude-bridge/claude-opus-5-5"],
      [undefined, "claude-bridge/claude-sonnet-5-5"],
    ] as const) {
      const { banco, registro, piFalso } = await cenario({
        etapas: [{ etapa: "implementar", persona_id: 1 }],
        ...(modeloDoAuditorAutomatico && { modeloDoAuditorAutomatico }),
      });
      piFalso.roteirizar([
        {
          ...PASSO_PI,
          termina: "nunca",
          eventos: [
            {
              type: "tool_execution_start",
              toolCallId: "p1",
              toolName: "perguntar",
              args: { question: "Corrijo o Sonar?", options: [{ label: "Sim" }, { label: "Não" }] },
            },
            {
              type: "extension_ui_request",
              id: "d1",
              method: "select",
              title: "Corrijo o Sonar?",
              options: ["Sim", "Não"],
            },
          ],
        },
        { chamadaUnica: { saida: { decisao: "responder", resposta: "Sim", justificativa: "Sonar se corrige" } } },
      ]);
      await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(2), { montarPrompt: promptDaEtapa, limiteMin: 1 })
        .fim;
      const triagem = registro().find((r) => r.evento === "chamada_unica");
      assert.equal(valorDe(triagem?.argv ?? [], "--model"), esperado);
    }
  },
);

test("a etapa padrão usa o modelo e o effort da persona alocada", async () => {
  const { banco, sessoes, registro } = await cenario();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  assert.deepEqual(sessoes(1).execucoes[0]?.configuracao_agente, {
    modelo: MODELO_DA_ETAPA,
    effort: "medium",
  });
  assert.equal(sessoes(1).execucoes[0]?.persona_id, 4);
  const argv = registro()[0]?.argv ?? [];
  assert.deepEqual(
    [valorDe(argv, "--provider"), valorDe(argv, "--model"), valorDe(argv, "--thinking")],
    ["claude-bridge", "claude-sonnet-5-5", "medium"],
  );
});

test("CA-5: ticket de rodada roda na worktree da rodada", async () => {
  const { c, banco, registro } = await cenario();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  assert.equal(registro()[0]?.cwd, join(c.raiz, "worktrees", "loja", "I-1", "rodadas", "2"));
});

test("CA-6: ticket global roda na worktree da demanda", async () => {
  const { c, banco, registro } = await cenario({ semWorktree: true });
  for (const ticket of [3, 4, 5, 6])
    await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(ticket), {
      montarPrompt: promptDaEtapa,
      limiteMin: 1,
    }).fim;
  assert.deepEqual(
    registro()
      .filter((r) => r.evento === "inicio")
      .map((r) => r.cwd),
    Array(4).fill(join(c.raiz, "worktrees", "loja", "I-1", "demanda")),
  );
});

/** A I-2 em planejamento, dependente da I-1, cuja branch já tem um commit além da base; a worktree da I-2 ainda não existe. */
async function cenarioDeDependente(...outrasPredecessoras: string[]) {
  const cen = await cenario();
  const { c, banco } = cen;
  const pontaDaPredecessora = commitarArquivo(
    join(c.raiz, "worktrees", "loja", "I-1", "demanda"),
    "predecessora.txt",
    "da I-1\n",
  );
  const { demanda, tickets } = carregarDemanda(banco, "I-1");
  for (const id of ["I-2", ...outrasPredecessoras])
    gravarAgregadoPronto(banco, {
      ...carregarDemanda(banco, "I-1"),
      demanda: { ...demanda, id, estado: "planejar", branch: `fabriquinha/${id}` },
      rodadas: [],
      tickets: [{ ...tickets[2], demanda_id: id, ticket_id: 1 }],
    } as AgregadoDemanda);
  for (const predecessora of ["I-1", ...outrasPredecessoras])
    banco.exec(`INSERT INTO dependencia_demanda VALUES ('I-2', '${predecessora}')`);
  return { ...cen, pontaDaPredecessora };
}
const refDaDependente = { demanda_id: "I-2", ticket_id: 1 };

test("I-364 CA-3, CA-8: a worktree da dependente nasce da ponta da única predecessora não concluída, grava a partida e a leva ao prompt", async () => {
  const { c, banco, registro, pontaDaPredecessora } = await cenarioDeDependente();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), refDaDependente, {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  }).fim;
  assert.equal(rodarGit(c.repo, "merge-base", "fabriquinha/I-1", "fabriquinha/I-2"), pontaDaPredecessora);
  assert.deepEqual(carregarDemanda(banco, "I-2").demanda.partida, {
    branch: "fabriquinha/I-1",
    commit: pontaDaPredecessora,
  });
  const prompt = registro().find((r) => r.comando?.type === "prompt")?.comando?.message;
  assert.match(prompt ?? "", new RegExp(`parte de fabriquinha/I-1 em ${pontaDaPredecessora}`));
});

test("I-364 CA-5: a predecessora concluída não conta; a única não concluída é a partida", async () => {
  const { c, banco, pontaDaPredecessora } = await cenarioDeDependente("I-3");
  banco.exec("UPDATE demanda SET situacao = 'concluido' WHERE id = 'I-3'");
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), refDaDependente, {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  }).fim;
  assert.equal(rodarGit(c.repo, "merge-base", "fabriquinha/I-1", "fabriquinha/I-2"), pontaDaPredecessora);
  assert.equal(carregarDemanda(banco, "I-2").demanda.partida?.branch, "fabriquinha/I-1");
});

test("I-364: a partida gravada vale nas execuções seguintes, e duas predecessoras não concluídas não dão partida", async () => {
  const { banco, pontaDaPredecessora } = await cenarioDeDependente();
  const iniciar = () =>
    iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), refDaDependente, {
      montarPrompt: promptDaEtapa,
      limiteMin: 1,
    }).fim;
  await iniciar();
  await iniciar();
  assert.equal(carregarDemanda(banco, "I-2").demanda.partida?.commit, pontaDaPredecessora);

  const duas = await cenarioDeDependente("I-3");
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(duas.banco), refDaDependente, {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  }).fim;
  assert.equal(carregarDemanda(duas.banco, "I-2").demanda.partida, undefined);
});

test("I-364 CA-10: sem predecessora pendente, a branch parte da base e o prompt não traz partida", async () => {
  const { c, banco, registro } = await cenarioDeDependente();
  banco.exec("UPDATE demanda SET situacao = 'concluido' WHERE id = 'I-1'");
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), refDaDependente, {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  }).fim;
  assert.equal(rodarGit(c.repo, "rev-parse", "fabriquinha/I-2"), rodarGit(c.repo, "rev-parse", "origin/integracao"));
  assert.equal(carregarDemanda(banco, "I-2").demanda.partida, undefined);
  const prompt = registro().find((r) => r.comando?.type === "prompt")?.comando?.message;
  assert.doesNotMatch(prompt ?? "", /parte de fabriquinha\//);
});

test("predecessora de outro projeto: a branch dela não existe neste repositório, e a demanda parte da base do próprio projeto", async () => {
  const { c, banco, registro } = await cenarioDeDependente();
  const repoDaVitrine = join(c.raiz, "..", "vitrine");
  rodarGit(c.repo, "clone", "-q", "--branch", "integracao", c.bare, repoDaVitrine);
  registrarProjeto(banco, {
    nome: "vitrine",
    branch_base: "integracao",
    chave_sonarqube: "k",
    raiz_git: repoDaVitrine,
    hospedagem: "github",
    etapas: [],
    verificacoes: {
      preparacao: [],
      fitness: [{ nome: "f", comando: comandoQueSaiComCodigo(0), descricao: "d" }],
      linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: comandoQueSaiComCodigo(0) }],
    },
  });
  banco.exec("UPDATE demanda SET projeto = 'vitrine' WHERE id = 'I-2'");

  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), refDaDependente, {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  }).fim;

  assert.equal(
    rodarGit(repoDaVitrine, "rev-parse", "fabriquinha/I-2"),
    rodarGit(repoDaVitrine, "rev-parse", "origin/integracao"),
  );
  assert.equal(carregarDemanda(banco, "I-2").demanda.partida, undefined);
  const prompt = registro().find((r) => r.comando?.type === "prompt")?.comando?.message;
  assert.ok(prompt);
  assert.doesNotMatch(prompt, /parte de fabriquinha\//);
});

test("CA-7: devolução e reabertura levam o motivo ao prompt", async () => {
  const { banco, registro } = await cenario();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    retomada: montarRetornoAoAgente(
      tentativaAnteriorEmMemoria(Endereco.doTicket("I-1", 1), { motivoDaReprovacao: "testes falharam" }),
    ),
  }).fim;
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    retomada: montarRetornoAoAgente(tentativaAnteriorEmMemoria(Endereco.doTicket("I-1", 1), { instrucao: "faltou X" })),
  }).fim;
  const [primeiro, devolucao, reabertura] = registro()
    .filter((r) => r.comando?.type === "prompt")
    .map((r) => r.comando?.message);
  assert.doesNotMatch(primeiro ?? "", /Motivo:/);
  assert.match(devolucao ?? "", /## Devolução[\s\S]*Motivo: testes falharam/);
  assert.match(reabertura ?? "", /## Reabertura[\s\S]*Motivo: faltou X/);
});

test("CA-8: a devolução copia os logs completos para <execução>/devolucao/ antes do pi e o prompt lista os caminhos", async () => {
  const { c, banco, registro } = await cenario();
  const logCompleto = "linha do log\n".repeat(5000);
  gravarLogsDaDevolucao(c.raiz, { demanda_id: "I-1", ticket_id: 1 }, [
    { nome: "npm-run-check.log", texto: logCompleto },
  ]);
  const retomada = montarRetornoAoAgente(
    tentativaAnteriorEmMemoria(Endereco.doTicket("I-1", 1), { motivoDaReprovacao: "testes falharam" }),
  );
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    retomada,
  }).fim;
  const [, devolucao] = registro()
    .filter((r) => r.comando?.type === "prompt")
    .map((r) => r.comando?.message ?? "");
  const [, caminhoNoPrompt] = /## Devolução[\s\S]*?\n- `(.*npm-run-check\.log)`/.exec(devolucao ?? "") ?? [];
  assert.match(caminhoNoPrompt ?? "", /[\\/]execucoes[\\/]E-[^\\/]+[\\/]devolucao[\\/]npm-run-check\.log$/);
  assert.equal(readFileSync(caminhoNoPrompt ?? "", "utf8"), logCompleto);
});

test("I-383 CA-3: a primeira execução copia os logs da devolução e o prompt lista o caminho", async () => {
  const { c, banco, registro } = await cenario();
  gravarLogsDaDevolucao(c.raiz, { demanda_id: "I-1", ticket_id: 1 }, [
    { nome: "ci-windows.log", texto: "erro real\n" },
  ]);
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  const prompt = registro().find((r) => r.comando?.type === "prompt")?.comando?.message ?? "";
  const [, caminho] = /## Logs do que falhou[\s\S]*?\n- `(.*ci-windows\.log)`/.exec(prompt) ?? [];
  assert.match(caminho ?? "", /[\\/]execucoes[\\/]E-[^\\/]+[\\/]devolucao[\\/]ci-windows\.log$/);
  assert.equal(readFileSync(caminho ?? "", "utf8"), "erro real\n");
});

test("CA-8: a devolução sem logs na pasta do ticket não lista nenhum log", async () => {
  const { banco, registro } = await cenario();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    retomada: montarRetornoAoAgente(
      tentativaAnteriorEmMemoria(Endereco.doTicket("I-1", 1), { motivoDaReprovacao: "testes falharam" }),
    ),
  }).fim;
  const prompt = registro().find((r) => r.comando?.type === "prompt")?.comando?.message ?? "";
  assert.doesNotMatch(prompt, /Log completo de cada comando/);
});

test("CA-4: as instruções de sistema vão no --append-system-prompt do pi e fora do prompt, também na retomada pela mensagem do Auditor", async () => {
  const { banco, registro } = await cenario();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    instrucoesDeSistema: instrucoesDeSistemaDoTicket,
    limiteMin: 1,
  }).fim;
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { limiteMin: 1, mensagem: "segue assim" }).fim;
  const [primeiro, retomada] = registro().filter((r) => r.evento === "inicio");
  const instrucoesDe = (argv: string[] = []) => readFileSync(valorDe(argv, "--append-system-prompt") ?? "", "utf8");
  assert.match(instrucoesDe(primeiro?.argv), /## Leitura e edição[\s\S]*## Encerrar processos/);
  assert.match(instrucoesDe(retomada?.argv), /## Encerrar processos/);
  for (const { comando } of registro().filter((r) => r.comando?.type === "prompt"))
    assert.doesNotMatch(String(comando?.message), /## Leitura e edição|## Encerrar processos/);
});

test("a opção mensagem é o prompt da retomada, sem remontar o contexto", async () => {
  const { banco, sessoes, registro } = await cenario();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { limiteMin: 1, mensagem: "segue assim" }).fim;
  const prompts = registro()
    .filter((r) => r.comando?.type === "prompt")
    .map((r) => r.comando?.message);
  assert.equal(prompts[1], "segue assim");
  assert.equal(sessoes(1).sessoes.length, 1);
  assert.equal(sessoes(1).execucoes.length, 2);
});

const skillMd = (nome: string, corpo: string) =>
  `---\nname: ${nome}\ndescription: Use para ${nome}.\n---\n\n${corpo}\n`;

async function instalarSkillDePastaNaEtapaImplementar(banco: DatabaseSync, nome: string, corpo: string) {
  const pasta = mkdtempSync(join(temporario, `skill-${nome}-`));
  writeFileSync(join(pasta, "SKILL.md"), skillMd(nome, corpo));
  instalarSkillDaPasta(banco, { nome, origem: { tipo: "pasta", caminho: pasta } }, await lerSkillsEmbutidas());
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", nome);
  return pasta;
}

const caminhosDeSkillDoPi = (argv: string[] = []) => argv.filter((_argumento, i) => argv[i - 1] === "--skill");

test("CA-12, CA-21: o pi recebe --no-skills e só as skills da execução, e o prompt as lista", async () => {
  const { banco, sessoes, registro } = await cenario();
  await instalarSkillDePastaNaEtapaImplementar(banco, "estilo-da-casa", "v1");
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  const execucao = sessoes(1).execucoes[0];
  const inicio = registro().find((r) => r.evento === "inicio");
  assert.ok(inicio?.argv?.includes("--no-skills"));
  assert.deepEqual(
    caminhosDeSkillDoPi(inicio?.argv).map((caminho) => caminho.split(/[\\/]/).slice(-3)),
    [[`E-${String(execucao?.id)}`, "skills", "estilo-da-casa"]],
  );
  const [skillRegistrada] = listarSkillsDaExecucao(banco, execucao?.id ?? "");
  assert.deepEqual([skillRegistrada?.nome, skillRegistrada?.origem], ["estilo-da-casa", "pasta"]);
  assert.match(skillRegistrada?.versao ?? "", /^[0-9a-f]{64}$/);
  assert.match(readFileSync(join(caminhosDeSkillDoPi(inicio?.argv)[0] ?? "", "SKILL.md"), "utf8"), /v1/);
  const prompt = registro().find((r) => r.comando?.type === "prompt")?.comando?.message;
  assert.match(prompt ?? "", /## Skills\n[\s\S]*- `estilo-da-casa`: Use para estilo-da-casa\./);
});

test("CA-16, CA-18: cada execução, inclusive a retomada, resolve a origem de novo e a anterior mantém a versão", async () => {
  const { banco, sessoes } = await cenario();
  const pasta = await instalarSkillDePastaNaEtapaImplementar(banco, "estilo-da-casa", "v1");
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  writeFileSync(join(pasta, "SKILL.md"), skillMd("estilo-da-casa", "v2"));
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  const [primeira, segunda] = sessoes(1).execucoes.map((e) => e.id);
  const versaoDaPrimeira = listarSkillsDaExecucao(banco, primeira ?? "")[0]?.versao;
  assert.ok(versaoDaPrimeira);
  assert.notEqual(listarSkillsDaExecucao(banco, segunda ?? "")[0]?.versao, versaoDaPrimeira);
  assert.match(readFileSync(join(pasta, "SKILL.md"), "utf8"), /v2/);
});

test("a opção mensagem também entrega as skills da execução ao pi", async () => {
  const { banco, registro } = await cenario();
  await instalarSkillDePastaNaEtapaImplementar(banco, "estilo-da-casa", "v1");
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { limiteMin: 1, mensagem: "segue" }).fim;
  assert.equal(caminhosDeSkillDoPi(registro().find((r) => r.evento === "inicio")?.argv).length, 1);
});

test("a etapa recebe as skills embutidas que o catálogo declara (planejar: artefato-plano)", async () => {
  const { banco, sessoes, registro } = await cenario();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(3), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  const [execucao] = sessoes(3).execucoes;
  assert.deepEqual(
    listarSkillsDaExecucao(banco, execucao?.id ?? "").map((skill) => [skill.nome, skill.origem]),
    [["artefato-plano", "embutida"]],
  );
  assert.equal(caminhosDeSkillDoPi(registro().find((r) => r.evento === "inicio")?.argv).length, 1);
});

test("CA-20: origem inacessível falha a execução como infraestrutura, nomeia a skill e não lança o pi", async () => {
  const { banco, sessoes, registro } = await cenario();
  const pasta = await instalarSkillDePastaNaEtapaImplementar(banco, "estilo-da-casa", "v1");
  rmSync(pasta, { recursive: true, force: true });
  const falha = await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  }).fim;
  const [execucao] = sessoes(1).execucoes;
  assert.equal(falha?.tipo, "falha_infraestrutura");
  assert.equal(falha.causa, "skill_inacessivel");
  assert.match(falha.motivo, /skill estilo-da-casa inacessível \(.*\)/);
  assert.equal(execucao?.falha, true);
  assert.deepEqual(listarSkillsDaExecucao(banco, execucao.id), []);
  assert.equal(registro().length, 0);
});

test("CA-11: sucesso grava fim, falha falsa e o uso por modelo com tokens e custo", async () => {
  const { banco, sessoes, c } = await cenario();
  const { id, fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  });
  await fim;
  const { execucoes, usos } = sessoes(1);
  assert.equal(execucoes[0]?.falha, false);
  assert.equal(typeof execucoes[0].fim, "string");
  assert.equal("erro" in execucoes[0], false);
  assert.deepEqual(usos, [
    {
      execucao_id: id,
      modelo_provedor: "anthropic",
      modelo_nome: "claude-teste",
      tokens_entrada: 10,
      tokens_saida: 2,
      tokens_cache_leitura: 100,
      tokens_cache_escrita: 3,
      custo: 0.01,
    },
  ]);
  assert.ok(existsSync(join(c.raiz, "execucoes", `E-${id}`, "prompt.md")));
});

test("o início e o fim da execução vêm do relógio", async () => {
  const { banco, sessoes } = await cenario();
  const instante = "2031-05-06T07:08:09.000Z";
  await iniciarExecucaoDemanda(
    modulosDoCicloDeTeste(banco),
    ref(1),
    { montarPrompt: promptDaEtapa, limiteMin: 1 },
    relogioFixo(instante),
  ).fim;
  const [execucao] = sessoes(1).execucoes;
  assert.deepEqual([execucao?.inicio, execucao?.fim], [instante, instante]);
});

test("CA-13: o pi que não informa o custo grava custo nulo, não zero", async () => {
  const { banco, sessoes, piFalso } = await cenario();
  piFalso.roteirizar([{ ...PASSO_PI, custo: null }]);
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  const [uso] = sessoes(1).usos;
  assert.equal(uso?.tokens_entrada, 10);
  assert.equal("custo" in uso, false);
  const linha = banco.prepare("SELECT custo FROM uso_modelo_execucao").get();
  assert.equal(linha?.custo, null);
});

test("CA-12, CA-14: pi que falha encerra com falha e erro, sem tocar a demanda", async () => {
  const { banco, sessoes, piFalso } = await cenario();
  piFalso.roteirizar([{ ...PASSO_PI, parada: "error", erro: "limite de uso" }]);
  const execucao = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  });
  const antes = carregarDemanda(banco, "I-1");
  const falha = await execucao.fim;
  const e = sessoes(1).execucoes[0];
  assert.equal(e?.falha, true);
  assert.equal(typeof e.fim, "string");
  assert.deepEqual(falha, {
    tipo: "interrompida",
    por: { tipo: "fabriquinha" },
    motivo: "o agente parou com stopReason error: limite de uso",
  });
  assert.equal("erro" in e, false);
  assert.deepEqual(carregarDemanda(banco, "I-1"), antes);
});

test("CA-12, CA-14: tempo limite estourado encerra com falha e erro, sem tocar a demanda", async () => {
  const { banco, sessoes, piFalso } = await cenario();
  piFalso.roteirizar([{ ...PASSO_PI, termina: "nunca" }]);
  const execucao = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 0.01,
  });
  const antes = carregarDemanda(banco, "I-1");
  const falha = await execucao.fim;
  const e = sessoes(1).execucoes[0];
  assert.equal(e?.falha, true);
  assert.deepEqual(falha, { tipo: "falha_infraestrutura", causa: "tempo_limite", motivo: "tempo limite de 0.01 min" });
  assert.deepEqual(carregarDemanda(banco, "I-1"), antes);
});

test("CA-12, CA-14: pi que não sobe encerra com falha e erro, sem grupo de processo", async () => {
  const { banco, sessoes } = await cenario();
  process.env.FABRIQUINHA_PI = join(temporario, "nao-existe");
  const execucao = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  });
  const antes = carregarDemanda(banco, "I-1");
  const falha = await execucao.fim;
  const e = sessoes(1).execucoes[0];
  assert.equal(e?.falha, true);
  assert.equal(e.grupo_processo, undefined);
  assert.match(falha?.motivo ?? "", /o pi saiu antes de terminar/);
  assert.equal(sessoes(1).usos.length, 0);
  assert.deepEqual(carregarDemanda(banco, "I-1"), antes);
});

test("falha antes do pi (worktree da rodada ocupada) encerra com o erro e sem lançar o pi", async () => {
  const { c, banco, sessoes, registro } = await cenario();
  mkdirSync(join(c.raiz, "worktrees", "loja", "I-1", "rodadas", "1"), { recursive: true });
  const falha = await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(7), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  }).fim;
  const e = sessoes(7).execucoes[0];
  assert.equal(e?.falha, true);
  assert.match(falha?.motivo ?? "", /destino ocupado/);
  assert.equal(registro().length, 0);
});

test("a coleta de uso que falha vai para o log e não impede o encerramento", async () => {
  const { c, banco, sessoes, piFalso } = await cenario();
  piFalso.roteirizar([{ ...PASSO_PI, termina: "nunca" }]);
  const { id, fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 0.02,
  });
  const sessao = sessoes(1).sessoes[0]?.id ?? "";
  const dir = join(c.raiz, "sessoes");
  mkdirSync(dir, { recursive: true });
  for (const n of ["a", "b"]) writeFileSync(join(dir, `${n}_${sessao}.jsonl`), "");
  await fim;
  const e = sessoes(1).execucoes[0];
  assert.equal(typeof e?.fim, "string");
  assert.equal(sessoes(1).usos.length, 0);
  assert.match(readFileSync(join(c.raiz, "execucoes", `E-${id}`, "log"), "utf8"), /coleta de uso falhou/);
});

test("a recusa é síncrona: ticket inexistente", async () => {
  const { banco } = await cenario();
  assert.throws(
    () => iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(99), { montarPrompt: promptDaEtapa, limiteMin: 1 }),
    ErroDeInexistente,
  );
});

test("CA-8: interromper manda SIGTERM ao grupo do pi e a execução falha como interrompida", async () => {
  const { banco, sessoes, piFalso } = await cenario();
  piFalso.roteirizar([{ ...PASSO_PI, termina: "nunca" }]);
  const { fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  });
  while (sessoes(1).execucoes[0]?.grupo_processo === undefined) await dormir(20);
  interromperExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1));
  assert.deepEqual(await fim, falhaInterrompidaPeloAuditor);
  const [e] = sessoes(1).execucoes;
  assert.notEqual(e?.fim, null);
  assert.equal(e?.falha, true);
  assert.equal("erro" in e, false);
});

test("o ouvinte da sessão recebe `estado` depois do fim gravado, no fim normal e na interrupção órfã", async () => {
  const { banco, sessoes } = await cenario();
  const { fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  });
  const sessao = sessoes(1).sessoes[0]?.id ?? "";
  let fimNoUltimoEstado: string | null | undefined = undefined;
  const parar = motorDoBanco(banco).assinar(sessao, (e) => {
    if (e.type === "estado") fimNoUltimoEstado = sessoes(1).execucoes[0]?.fim;
  });
  await fim;
  assert.ok(fimNoUltimoEstado);
  parar();
  const orfa = await cenario();
  comSessoesDoTicket(orfa.banco, ref(2), (estado) => {
    const s = { dono: donoDoTicket(ref(2)), id: "s-aviso", modo: "autonomo" as const, conversa_referencia: "s-aviso" };
    const sessoesNovas = criarSessao(estado.sessoes, s);
    const execucao = { id: "e-aviso", trabalho_id: "s-aviso", inicio: em, falha: false };
    return { ...estado, sessoes: sessoesNovas, execucoes: iniciarExecucao(sessoesNovas, estado.execucoes, execucao) };
  });
  let aberta: boolean | undefined;
  motorDoBanco(orfa.banco).assinar("s-aviso", (e) => {
    if (e.type === "estado") aberta = orfa.sessoes(2).execucoes[0]?.fim == null;
  });
  interromperExecucaoDemanda(modulosDoCicloDeTeste(orfa.banco), ref(2));
  assert.equal(aberta, false);
});

test("CA-8: interromper durante a preparação da worktree encerra interrompida e o pi recebe o término ao subir", async () => {
  const { banco, sessoes } = await cenario({ semWorktree: true, preparacao: comandoQueDormeSegundos(1) });
  const { fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(3), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  });
  await dormir(300);
  interromperExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(3));
  assert.deepEqual(await fim, falhaInterrompidaPeloAuditor);
  const [e] = sessoes(3).execucoes;
  assert.deepEqual([e?.falha, Object.hasOwn(e ?? {}, "erro"), e?.fim !== null], [true, false, true]);
});

test("CA-8: execução órfã (sem condutor) leva SIGKILL no grupo e é encerrada direto", async () => {
  const { banco, sessoes } = await cenario();
  emExecucao(banco, 1);
  const filho = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
    detached: plataformaDoSistema().processoLideraGrupoProprio,
    stdio: "ignore",
  });
  const pgid = filho.pid ?? 0;
  const morreu = new Promise((r) => filho.on("exit", r));
  comSessoesDoTicket(banco, ref(1), (estado) => {
    const sessao = {
      dono: donoDoTicket(ref(1)),
      id: "s-orfa",
      modo: "autonomo" as const,
      conversa_referencia: "s-orfa",
    };
    const sessoesNovas = criarSessao(estado.sessoes, sessao);
    const execucao = { id: "e-orfa", trabalho_id: "s-orfa", inicio: em, falha: false, grupo_processo: pgid };
    return { ...estado, sessoes: sessoesNovas, execucoes: iniciarExecucao(sessoesNovas, estado.execucoes, execucao) };
  });
  interromperExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1));
  encerrarOrfaQueOServicoNaoAlcanca(pgid);
  await morreu;
  const [e] = sessoes(1).execucoes;
  assert.deepEqual([e?.falha, motivoDe(banco, 1), e?.fim !== null], [true, "interrompida pelo Auditor", true]);
});

test("CA-9: sem execução aberta a interrupção é reprovada e nada muda", async () => {
  const { banco, sessoes } = await cenario();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  const antes = sessoes(1);
  assert.throws(() => {
    interromperExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1));
  }, ErroDeRegra);
  assert.deepEqual(sessoes(1), antes);
});

test("CA-10, CA-14: reinício mata o grupo gravado e falha as abertas (com ou sem grupo) com Tentativas", async () => {
  const { banco, sessoes } = await cenario();
  emExecucao(banco, 1);
  emExecucao(banco, 2);
  const filho = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
    detached: plataformaDoSistema().processoLideraGrupoProprio,
    stdio: "ignore",
  });
  const morreu = new Promise((r) => filho.on("exit", r));
  const abrirOrfa = (ticket: number, id: string, grupo_processo?: number) =>
    comSessoesDoTicket(banco, ref(ticket), (estado) => {
      const sessao = {
        dono: donoDoTicket(ref(ticket)),
        id: `s-${id}`,
        modo: "autonomo" as const,
        conversa_referencia: id,
      };
      const sessoesNovas = criarSessao(estado.sessoes, sessao);
      const execucao = {
        id,
        trabalho_id: sessao.id,
        inicio: em,
        falha: false,
        ...(grupo_processo && { grupo_processo }),
      };
      return { ...estado, sessoes: sessoesNovas, execucoes: iniciarExecucao(sessoesNovas, estado.execucoes, execucao) };
    });
  abrirOrfa(1, "e-com-grupo", filho.pid);
  abrirOrfa(2, "e-sem-grupo");
  const antes = carregarDemanda(banco, "I-1");
  await recuperarAposReinicio(banco, { ambientes: gestaoLigadaNosModulos() });
  encerrarOrfaQueOServicoNaoAlcanca(filho.pid ?? 0);
  await morreu;
  for (const t of [1, 2]) {
    const [e] = sessoes(t).execucoes;
    assert.deepEqual([e?.falha, motivoDe(banco, t), e?.fim !== null], [true, "serviço reiniciado", true]);
  }
  const depois = carregarDemanda(banco, "I-1");
  assert.deepEqual({ ...depois, tickets: antes.tickets, tentativas: antes.tentativas }, antes);
  assert.deepEqual(
    depois.tickets.slice(0, 2).map((ticket) => ticket.estado),
    ["falhou", "falhou"],
  );
  assert.deepEqual(
    depois.tentativas.map((tentativa) => tentativa.resultado),
    [
      { tipo: "falha_infraestrutura", causa: "servico_reiniciado", motivo: "serviço reiniciado" },
      { tipo: "falha_infraestrutura", causa: "servico_reiniciado", motivo: "serviço reiniciado" },
    ],
  );
});

const emExecucao = (banco: DatabaseSync, ticket_id: number) =>
  comDemanda(banco, "I-1", (ag) => ({
    ...ag,
    tickets: ag.tickets.map((t) => (t.ticket_id === ticket_id ? { ...t, estado: "em_execucao" as const } : t)),
  }));
const statusDe = (banco: DatabaseSync, ticket_id: number) =>
  carregarDemanda(banco, "I-1").tickets.find((t) => t.ticket_id === ticket_id);
const motivoDe = (banco: DatabaseSync, ticket_id: number) =>
  motivoDaFalhaDoTicket(carregarDemanda(banco, "I-1").tentativas, assertTicket(banco, ticket_id));
const assertTicket = (banco: DatabaseSync, ticket_id: number) => {
  const ticket = statusDe(banco, ticket_id);
  assert.ok(ticket);
  return ticket;
};

test("CA-9, CA-10: pi com falha falha o ticket implementar, sem evidência nem devolução", async () => {
  const { banco, piFalso } = await cenario();
  piFalso.roteirizar([{ ...PASSO_PI, parada: "error", erro: "limite de uso" }]);
  await conduzirImplementar(banco, 1);
  const ag = carregarDemanda(banco, "I-1");
  const t = ag.tickets.find((x) => x.ticket_id === 1);
  assert.equal(t?.estado, "falhou");
  assert.match(motivoDaFalhaDoTicket(ag.tentativas, t) ?? "", /limite de uso/);
  assert.equal(ag.tentativas.filter((tentativa) => tentativa.resultado?.tipo === "reprovacao").length, 0);
  assert.equal(ag.evidencias.length, 0);
});

test("o fechamento recebe a falha e o fim só resolve depois dele", async () => {
  const { banco, piFalso } = await cenario();
  piFalso.roteirizar([{ ...PASSO_PI, parada: "error", erro: "limite de uso" }]);
  const chamadas: unknown[] = [];
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    fechar: async (_b, r, o) => {
      await dormir(20);
      chamadas.push([r, o.falha]);
    },
  }).fim;
  assert.equal(chamadas.length, 1);
  assert.match((chamadas[0] as [unknown, FalhaDaTentativa])[1].motivo, /limite de uso/);
});

test("erro do fechamento vai ao log e falha o ticket com o motivo", async () => {
  const { banco, c } = await cenario();
  emExecucao(banco, 1);
  const { id, fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    fechar: () => Promise.reject(new Error("boom")),
  });
  await fim;
  assert.match(readFileSync(join(c.raiz, "execucoes", `E-${id}`, "log"), "utf8"), /fechamento falhou: boom/);
  assert.equal(statusDe(banco, 1)?.estado, "falhou");
  assert.match(motivoDe(banco, 1) ?? "", /boom/);
});

test("erro do fechamento com falhar também falhando só é anotado", async () => {
  const { banco, c } = await cenario();
  const { id, fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    fechar: () => {
      banco.exec("PRAGMA query_only = ON");
      return Promise.reject(new Error("boom"));
    },
  });
  await fim;
  assert.match(readFileSync(join(c.raiz, "execucoes", `E-${id}`, "log"), "utf8"), /também falhou/);
});

test("interrupção do Auditor e reinício falham o ticket em execução", async () => {
  const { banco } = await cenario();
  for (const t of [1, 2]) emExecucao(banco, t);
  const abrirOrfa = (ticket: number, id: string) =>
    comSessoesDoTicket(banco, ref(ticket), (estado) => {
      const sessao = {
        dono: donoDoTicket(ref(ticket)),
        id: `s-${id}`,
        modo: "autonomo" as const,
        conversa_referencia: id,
      };
      const sessoesNovas = criarSessao(estado.sessoes, sessao);
      const execucao = { id, trabalho_id: sessao.id, inicio: em, falha: false };
      return { ...estado, sessoes: sessoesNovas, execucoes: iniciarExecucao(sessoesNovas, estado.execucoes, execucao) };
    });
  abrirOrfa(1, "e1");
  abrirOrfa(2, "e2");
  interromperExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1));
  await recuperarAposReinicio(banco, { ambientes: gestaoLigadaNosModulos() });
  assert.equal(motivoDe(banco, 1), "interrompida pelo Auditor");
  assert.equal(motivoDe(banco, 2), "serviço reiniciado");
});

test("reinício falha o ticket em execução cuja execução já foi encerrada (fechamento interrompido)", async () => {
  const { banco } = await cenario();
  emExecucao(banco, 1);
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    fechar: () => Promise.resolve(),
  }).fim;
  assert.equal(statusDe(banco, 1)?.estado, "em_execucao");
  await recuperarAposReinicio(banco, { ambientes: gestaoLigadaNosModulos() });
  assert.equal(statusDe(banco, 1)?.estado, "falhou");
  assert.equal(motivoDe(banco, 1), "serviço reiniciado");
});

test("CA-12: reinício falha as revisões e o encerrar_rodada em encerramento; o gate do PR e o planejar ficam", async () => {
  const { banco } = await cenario();
  banco.exec(`UPDATE rodada SET estado = 'encerrar_rodada' WHERE rodada_id = 1;
    UPDATE rodada SET estado = 'gate_pr' WHERE rodada_id = 2;
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em, rodada_id) VALUES
      ('I-1', 8, 'revisar_rodada', 'em_execucao', '${em}', 1),
      ('I-1', 9, 'encerrar_rodada', 'em_execucao', '${em}', 1),
      ('I-1', 10, 'encerrar_rodada', 'em_execucao', '${em}', 2)`);
  for (const t of [3, 4]) emExecucao(banco, t);
  await recuperarAposReinicio(banco, { ambientes: gestaoLigadaNosModulos() });
  assert.deepEqual(
    [3, 4, 8, 9, 10].map((t) => statusDe(banco, t)?.estado),
    ["em_execucao", "falhou", "falhou", "falhou", "em_execucao"],
  );
});

test("CA-12: reinício falha o planejar com execução aberta, com a demanda em planejamento", async () => {
  const { banco } = await cenario();
  banco.exec("UPDATE processo_demanda SET estado = 'planejar' WHERE demanda_id = 'I-1'");
  emExecucao(banco, 3);
  comSessoesDoTicket(banco, ref(3), (estado) => {
    const sessao = { dono: donoDoTicket(ref(3)), id: "s-p", modo: "autonomo" as const, conversa_referencia: "p" };
    const sessoesNovas = criarSessao(estado.sessoes, sessao);
    const execucao = { id: "p", trabalho_id: sessao.id, inicio: em, falha: false };
    return { ...estado, sessoes: sessoesNovas, execucoes: iniciarExecucao(sessoesNovas, estado.execucoes, execucao) };
  });
  await recuperarAposReinicio(banco, { ambientes: gestaoLigadaNosModulos() });
  assert.equal(statusDe(banco, 3)?.estado, "falhou");
});

test("a varredura da base roda só quando a worktree da demanda busca a base, e a falha dela só vai ao log", async () => {
  const logDaExecucao = (raiz: string) =>
    readFileSync(join(raiz, "execucoes", String(readdirSync(join(raiz, "execucoes"))[0]), "log"), "utf8");
  const nova = await cenario({ semWorktree: true });
  nova.banco.exec("DROP TABLE varredura_base");
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(nova.banco), ref(3), { montarPrompt: promptDaEtapa, limiteMin: 1 })
    .fim;
  assert.match(logDaExecucao(nova.c.raiz), /varrerCommitsHumanos falhou: .*varredura_base/);
  assert.equal(nova.registro()[0]?.evento, "inicio");
  const existente = await cenario();
  existente.banco.exec("DROP TABLE varredura_base");
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(existente.banco), ref(3), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  }).fim;
  assert.doesNotMatch(logDaExecucao(existente.c.raiz), /varrerCommitsHumanos falhou/);
});

test("CA-7: o motivo da falha de preparação vai ao log da execução", async () => {
  const { c, banco } = await cenario({ semWorktree: true });
  banco.prepare("UPDATE projeto SET raiz_git = '/nao/existe' WHERE nome = 'loja'").run();
  await iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(7), { montarPrompt: promptDaEtapa, limiteMin: 1 }).fim;
  const [dir] = readdirSync(join(c.raiz, "execucoes"));
  assert.match(readFileSync(join(c.raiz, "execucoes", String(dir), "log"), "utf8"), /preparação falhou: /);
});

test("CA-13 e CA-14: reinício falha o encerrar_demanda e o resolver_conflito em execução; a demanda segue em encerramento", async () => {
  const { banco } = await cenario();
  banco.exec(`UPDATE processo_demanda SET estado = 'encerrar_demanda' WHERE demanda_id = 'I-1';
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em) VALUES
      ('I-1', 11, 'encerrar_demanda', 'em_execucao', '${em}'),
      ('I-1', 12, 'resolver_conflito', 'em_execucao', '${em}')`);
  await recuperarAposReinicio(banco, { ambientes: gestaoLigadaNosModulos() });
  assert.deepEqual(
    [11, 12].map((t) => statusDe(banco, t)?.estado),
    ["falhou", "falhou"],
  );
  assert.equal(
    banco.prepare("SELECT estado FROM processo_demanda WHERE demanda_id = 'I-1'").get()?.estado,
    "encerrar_demanda",
  );
});

/** Espera o pi da execução subir e devolve o grupo dele. */
async function grupoDoPi(sessoes: (t: number) => ReturnType<typeof carregarSessoesDoTicket>, ticket: number) {
  let grupo = sessoes(ticket).execucoes[0]?.grupo_processo;
  while (grupo == null) {
    await dormir(20);
    grupo = sessoes(ticket).execucoes[0]?.grupo_processo;
  }
  return grupo;
}

test("I-246 CA-1: aguardarTodos espera o condutor gravar o fim, e o ticket falha com 'serviço reiniciado'", async () => {
  const { banco, sessoes, piFalso } = await cenario();
  piFalso.roteirizar([{ ...PASSO_PI, termina: "nunca" }]);
  const fim = conduzirImplementar(banco, 1);
  const grupo = await grupoDoPi(sessoes, 1);
  const espera = motorDoBanco(banco).aguardarTodos(10_000);
  plataformaDoSistema().encerrarArvoreDeProcessos(grupo, "SIGTERM");
  await espera;
  const [execucao] = sessoes(1).execucoes;
  assert.notEqual(execucao?.fim, null);
  assert.equal(execucao?.falha, true);
  assert.equal("erro" in execucao, false);
  await fim;
  assert.equal(statusDe(banco, 1)?.estado, "falhou");
  assert.equal(motivoDe(banco, 1), "serviço reiniciado");
});

const PULAR_MORTE_POR_SINAL_NO_WINDOWS =
  !plataformaDoSistema().processoLideraGrupoProprio && "morte por sinal só existe no POSIX";

test(
  "I-246: pi morto por sinal antes do SIGTERM do serviço também grava 'serviço reiniciado'",
  { skip: PULAR_MORTE_POR_SINAL_NO_WINDOWS },
  async () => {
    const { banco, sessoes, piFalso } = await cenario();
    piFalso.roteirizar([{ ...PASSO_PI, termina: "nunca" }]);
    const fim = conduzirImplementar(banco, 1);
    plataformaDoSistema().encerrarArvoreDeProcessos(await grupoDoPi(sessoes, 1), "SIGTERM");
    await fim;
    assert.equal(Object.hasOwn(sessoes(1).execucoes[0] ?? {}, "erro"), false);
    assert.equal(motivoDe(banco, 1), "serviço reiniciado");
  },
);

test("I-246 CA-4: condutor que não termina no limite é morto, grava 'serviço reiniciado' e nada fica vivo", async () => {
  const { banco, sessoes, piFalso } = await cenario();
  piFalso.roteirizar([{ ...PASSO_PI, termina: "nunca" }]);
  const fim = conduzirImplementar(banco, 1);
  const grupo = await grupoDoPi(sessoes, 1);
  await motorDoBanco(banco).aguardarTodos(50);
  await fim;
  const [execucao] = sessoes(1).execucoes;
  assert.notEqual(execucao?.fim, null);
  assert.equal(motivoDe(banco, 1), "serviço reiniciado");
  assert.equal(processoEstaVivo(grupo), false);
});

test("I-246 CA-4: condutor fora do pi que não acorda nem depois do SIGKILL: aguardarTodos volta no limite", async () => {
  const { banco } = await cenario({ preparacao: comandoQueDormeSegundos(1) });
  emExecucao(banco, 1);
  const { fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  });
  await new Promise((r) => setTimeout(r, 300));
  const inicio = Date.now();
  await motorDoBanco(banco).aguardarTodos(50, 100);
  assert.ok(Date.now() - inicio < 600);
  await fim;
});

test("I-246 CA-4: parada durante a preparação: o pi não é lançado e o ticket falha com 'serviço reiniciado'", async () => {
  const { banco, sessoes, registro } = await cenario({ preparacao: comandoQueDormeSegundos(1) });
  const fim = conduzirImplementar(banco, 1);
  await new Promise((r) => setTimeout(r, 300));
  motorDoBanco(banco).marcarParada();
  await fim;
  assert.equal(Object.hasOwn(sessoes(1).execucoes[0] ?? {}, "erro"), false);
  assert.equal(motivoDe(banco, 1), "serviço reiniciado");
  assert.deepEqual(registro(), []);
  await motorDoBanco(banco).aguardarTodos(1000);
});

test("I-246.T15: parada e SIGTERM no comando de testes durante a coleta: falha 'serviço reiniciado', sem devolução nem evidência", async () => {
  const { banco, sessoes } = await cenario();
  const diretorioDaColeta = mkdtempSync(join(tmpdir(), "coleta-"));
  const arquivoComPidDaColeta = join(diretorioDaColeta, "coleta.pid");
  const scriptDaColeta = join(diretorioDaColeta, "coleta.cjs");
  writeFileSync(
    scriptDaColeta,
    `require("node:fs").writeFileSync(${JSON.stringify(arquivoComPidDaColeta)}, String(process.pid));
setTimeout(() => {}, 31000);`,
  );
  const shellEhPowerShell = /pwsh|powershell/i.test(plataformaDoSistema().comandoDoShell("").programa);
  const comandoDaColeta = shellEhPowerShell
    ? `& '${process.execPath.replaceAll("'", "''")}' '${scriptDaColeta.replaceAll("'", "''")}'`
    : `'${process.execPath.replaceAll("'", `'\\''`)}' '${scriptDaColeta.replaceAll("'", `'\\''`)}'`;
  banco.prepare("UPDATE linguagem_projeto SET comando_teste = ? WHERE projeto = 'loja'").run(comandoDaColeta);
  const fim = conduzirImplementar(banco, 1);
  while (!existsSync(arquivoComPidDaColeta) || readFileSync(arquivoComPidDaColeta, "utf8").trim() === "")
    await dormir(50);
  motorDoBanco(banco).marcarParada();
  process.kill(Number(readFileSync(arquivoComPidDaColeta, "utf8")), "SIGTERM");
  await fim;
  const ticket = carregarDemanda(banco, "I-1").tickets.find((t) => t.ticket_id === 1);
  assert.equal(ticket?.estado, "falhou");
  assert.equal(motivoDe(banco, 1), "serviço reiniciado");
  assert.equal(
    carregarDemanda(banco, "I-1").tentativas.filter((tentativa) => tentativa.resultado?.tipo === "reprovacao").length,
    0,
  );
  assert.equal(carregarDemanda(banco, "I-1").evidencias.length, 0);
  assert.equal(sessoes(1).execucoes[0]?.fim == null, false);
  await motorDoBanco(banco).aguardarTodos(1000);
});

test("CA-3, CA-6: o prompt da revisão traz as perguntas respondidas das revisões anteriores reprovadas da rodada", async () => {
  const { banco, c } = await cenario();
  banco.exec(`INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em, rodada_id) VALUES
      ('I-1', 8, 'revisar_rodada', 'concluido', '${em}', 1),
      ('I-1', 9, 'revisar_rodada', 'concluido', '${em}', 1),
      ('I-1', 10, 'revisar_rodada', 'aberto', '${em}', 1);
    INSERT INTO decisao_ticket (demanda_id, ticket_id, decisao_id, gate, resultado, motivo, por_tipo, em) VALUES
      ('I-1', 8, 1, 'gate_revisao_rodada', 'reprovado', 'falta teste de X', 'agente', '${em}'),
      ('I-1', 9, 1, 'gate_revisao_rodada', 'reprovado', 'o teste de X quebrou Y', 'agente', '${em}');
    INSERT INTO trabalho_agentico VALUES ('s-8', 'ticket', 'I-1.T8', 'I-1', 'autonomo', 'c8'), ('s-9', 'ticket', 'I-1.T9', 'I-1', 'autonomo', 'c9')`);
  const chamada = (id: string, pergunta: string) => ({
    message: {
      role: "assistant",
      content: [{ type: "toolCall", id, name: "perguntar", arguments: { question: pergunta } }],
    },
  });
  const resultado = (id: string, texto: string) => ({
    message: { role: "toolResult", toolCallId: id, content: [{ type: "text", text: texto }] },
  });
  mkdirSync(join(c.raiz, "sessoes"), { recursive: true });
  writeFileSync(
    join(c.raiz, "sessoes", "2026-01-01T00-00-00-000Z_s-8.jsonl"),
    [
      chamada("a", "Como confiro o Sonar?"),
      resultado("a", "User answered: fica com o Auditor no gate do PR"),
      chamada("b", "Cancelada?"),
      resultado("b", "User cancelled the question"),
    ]
      .map((l) => JSON.stringify(l))
      .join("\n"),
  );
  const { id, fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(10), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
  });
  await fim;
  const prompt = readFileSync(join(c.raiz, "execucoes", `E-${id}`, "prompt.md"), "utf8");
  assert.match(prompt, /I-1\.T8 \(revisar_rodada\), reprovado: falta teste de X/);
  assert.match(prompt, /I-1\.T9 \(revisar_rodada\), reprovado: o teste de X quebrou Y/);
  assert.match(prompt, /Pergunta: Como confiro o Sonar\?\n\s+Resposta: fica com o Auditor no gate do PR/);
  assert.equal(prompt.match(/Pergunta:/g)?.length, 1);
});

test("I-287: o pi recebe o token do processo e a URL da API; o token vale até o fim e nunca vai a log, prompt, evidência ou saída", async () => {
  const { c, banco, piFalso, sessoes } = await cenario();
  motorDoBanco(banco).urlDaApi = "http://127.0.0.1:9";
  const scriptDoAmbiente = join(c.dir, "gravar-ambiente.mjs");
  writeFileSync(
    scriptDoAmbiente,
    `import { writeFileSync, renameSync } from "node:fs";
export default async function gravarAmbiente() {
  writeFileSync("ambiente-do-pi.tmp", JSON.stringify(process.env));
  renameSync("ambiente-do-pi.tmp", "ambiente-do-pi.txt");
}`,
  );
  piFalso.roteirizar([
    {
      ...PASSO_PI,
      agente: pathToFileURL(scriptDoAmbiente).href,
      termina: "nunca",
    },
  ]);
  const { id, fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(1), {
    montarPrompt: promptDaEtapa,
    limiteMin: 0.05,
  });
  const arquivoDoAmbiente = join(c.raiz, "worktrees", "loja", "I-1", "rodadas", "2", "ambiente-do-pi.txt");
  while (!existsSync(arquivoDoAmbiente)) await dormir(20);
  const variaveis = new Map(
    Object.entries(JSON.parse(readFileSync(arquivoDoAmbiente, "utf8")) as Record<string, string>),
  );
  const token = variaveis.get("FABRIQUINHA_TOKEN") ?? "";
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(variaveis.get("FABRIQUINHA_API"), "http://127.0.0.1:9");
  assert.equal(variaveis.get("FABRIQUINHA_EXECUCAO"), undefined);
  assert.equal(variaveis.get("FABRIQUINHA_ROOT"), undefined);
  assert.equal(execucaoVivaDoToken(banco, token), id);
  assert.equal(
    (banco.prepare("SELECT hash_do_token FROM processo_do_trabalho WHERE id = ?").get(id) as { hash_do_token: string })
      .hash_do_token,
    createHash("sha256").update(token).digest("hex"),
  );

  await fim;
  assert.equal(execucaoVivaDoToken(banco, token), undefined);
  assert.notEqual(sessoes(1).execucoes[0]?.fim, null);

  const { dir } = pastasDoProcesso(c.raiz, id);
  const arquivosGravados = readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((nome) => join(dir, nome))
    .filter((caminho) => statSync(caminho).isFile());
  assert.ok(arquivosGravados.some((caminho) => basename(caminho) === "prompt.md"));
  assert.ok(arquivosGravados.some((caminho) => basename(caminho) === "log"));
  for (const caminho of arquivosGravados) assert.ok(!readFileSync(caminho, "utf8").includes(token), caminho);
  const gravadoNoBanco = JSON.stringify([
    banco.prepare("SELECT * FROM evidencia_demanda").all(),
    banco.prepare("SELECT * FROM processo_do_trabalho").all(),
  ]);
  assert.ok(!gravadoNoBanco.includes(token));
  motorDoBanco(banco).urlDaApi = undefined;
});

test("I-287: o prompt leva worktree, saída e anexos pelo caminho que o Ambiente dá, e não o caminho do banco", async () => {
  const { c, banco } = await cenario();
  banco
    .prepare(
      "INSERT INTO evidencia_demanda (id, demanda_id, tipo, dados, em) VALUES ('manual', 'I-1', 'desenho_solucao', ?, ?)",
    )
    .run(JSON.stringify({ resumo: "r", arquivosPrevistos: [], foraDeEscopo: [] }), em);
  const { sha256: sha } = guardarBytes(banco, Buffer.from("abc"));
  banco.prepare("INSERT INTO arquivo_evidencia VALUES ('manual', 1, 'manual.txt', ?, 'text/plain', 3)").run(sha);
  const noAmbiente = (caminhoNoHost: string): string =>
    caminhoNoHost.replace(c.raiz, join(c.raiz, "..", basename(c.raiz)));
  ligarGestaoDeAmbientesNosModulos(
    gestaoQueSoUsa(Object.assign(new AmbienteHostLocal(), { caminhoNoAmbiente: noAmbiente })),
  );
  try {
    const { id, fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(3), {
      montarPrompt: promptDaEtapa,
      limiteMin: 1,
    });
    await fim;
    const prompt = readFileSync(join(pastasDoProcesso(c.raiz, id).dir, "prompt.md"), "utf8");
    const worktree = join(c.raiz, "worktrees", "loja", "I-1", "demanda");
    assert.ok(prompt.includes(`Worktree (diretório de trabalho): ${noAmbiente(worktree)}`));
    assert.ok(prompt.includes(`: ${noAmbiente(join(pastasDoProcesso(c.raiz, id).dir, "saida"))}`));
    const copia = join(pastasDoProcesso(c.raiz, id).dir, "anexos", sha);
    assert.ok(prompt.includes(`\`${noAmbiente(copia)}\``));
    assert.ok(!prompt.includes(join(c.raiz, "arquivos")));
    assert.equal(readFileSync(copia, "utf8"), "abc");
    assert.ok(!prompt.includes("fabriquinha.db"));
  } finally {
    ligarGestaoDeAmbientesNosModulos();
  }
});

function gravarAnexoDoDesenho(banco: DatabaseSync, ordem: number, nome: string, sha256: string): void {
  banco.prepare("INSERT INTO arquivo_evidencia VALUES ('manual', ?, ?, ?, 'text/plain', 3)").run(ordem, nome, sha256);
}

async function executarEPromptDoTicket3(banco: DatabaseSync, raiz: string) {
  const { id, fim } = iniciarExecucaoDemanda(modulosDoCicloDeTeste(banco), ref(3), {
    montarPrompt: promptDaEtapa,
    limiteMin: 1,
    iniciarEmSessaoNova: true,
  });
  await fim;
  const { dir } = pastasDoProcesso(raiz, id);
  return { dir, prompt: readFileSync(join(dir, "prompt.md"), "utf8") };
}

function gravarDesenhoDaDemanda(banco: DatabaseSync): void {
  banco
    .prepare(
      "INSERT INTO evidencia_demanda (id, demanda_id, tipo, dados, em) VALUES ('manual', 'I-1', 'desenho_solucao', ?, ?)",
    )
    .run(JSON.stringify({ resumo: "r", arquivosPrevistos: [], foraDeEscopo: [] }), em);
}

test("I-376 CA-2, CA-4, CA-6: anexos iguais viram uma cópia só na pasta da execução e o prompt aponta para ela", async () => {
  const { c, banco } = await cenario();
  gravarDesenhoDaDemanda(banco);
  const { sha256 } = guardarBytes(banco, Buffer.from("abc"));
  gravarAnexoDoDesenho(banco, 1, "um.html", sha256);
  gravarAnexoDoDesenho(banco, 2, "dois.html", sha256);
  const { dir, prompt } = await executarEPromptDoTicket3(banco, c.raiz);
  const copia = join(dir, "anexos", sha256);
  assert.deepEqual(readdirSync(join(dir, "anexos")), [sha256]);
  assert.equal(readFileSync(copia, "utf8"), "abc");
  assert.ok(prompt.includes(`- \`um.html\`: \`${copia}\``));
  assert.ok(prompt.includes(`- \`dois.html\`: \`${copia}\``));
  assert.ok(!prompt.includes(join(c.raiz, "arquivos")));
});

test("I-376 CA-5: a nova execução do ticket leva também os anexos gravados depois da anterior", async () => {
  const { c, banco } = await cenario();
  gravarDesenhoDaDemanda(banco);
  const primeiro = guardarBytes(banco, Buffer.from("um"));
  gravarAnexoDoDesenho(banco, 1, "um.html", primeiro.sha256);
  await executarEPromptDoTicket3(banco, c.raiz);
  const segundo = guardarBytes(banco, Buffer.from("dois"));
  gravarAnexoDoDesenho(banco, 2, "dois.html", segundo.sha256);
  const { dir } = await executarEPromptDoTicket3(banco, c.raiz);
  assert.deepEqual(readdirSync(join(dir, "anexos")).sort(), [primeiro.sha256, segundo.sha256].sort());
});

test("I-376 CA-7: anexo ausente do armazenamento não derruba a execução e o prompt o marca como ausente", async () => {
  const { c, banco } = await cenario();
  gravarDesenhoDaDemanda(banco);
  const sha256 = "cc".repeat(32);
  gravarAnexoDoDesenho(banco, 1, "sumiu.html", sha256);
  const { dir, prompt } = await executarEPromptDoTicket3(banco, c.raiz);
  assert.ok(prompt.includes("- `sumiu.html`: (arquivo ausente do armazenamento)"));
  assert.ok(!prompt.includes(sha256));
  assert.equal(existsSync(join(dir, "anexos", sha256)), false);
});

test("anexo comprimido: o prompt aponta para a cópia descomprimida em anexos/<sha256>", async () => {
  const { c, banco } = await cenario();
  gravarDesenhoDaDemanda(banco);
  const conteudo = "<html>um</html>";
  const sha256 = createHash("sha256").update(conteudo).digest("hex");
  mkdirSync(join(caminhoArquivoComprimido(banco, sha256), ".."), { recursive: true });
  writeFileSync(caminhoArquivoComprimido(banco, sha256), zstdCompressSync(conteudo));
  gravarAnexoDoDesenho(banco, 1, "d.html", sha256);
  const { dir, prompt } = await executarEPromptDoTicket3(banco, c.raiz);
  const copia = join(dir, "anexos", sha256);
  assert.equal(readFileSync(copia, "utf8"), conteudo);
  assert.ok(prompt.includes(`- \`d.html\`: \`${copia}\``));
});
