/** Cenário do encerramento da demanda: banco real, git real e hospedagem falsa. */
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { after, beforeEach } from "node:test";
import { abrirBancoTemporario } from "../banco/banco_temporario.ts";
import { hospedagemFalsa } from "../falsos/hospedagem_falsa.ts";
import { AmbienteHostLocal, modulosDoCicloDeTeste } from "../falsos/ambiente_falso.ts";
import {
  criarRepositorioDeTeste,
  commitarArquivo,
  rodarGit,
  gravarCommitDemanda,
  garantirWorktreeDemanda,
  garantirWorktreeRodada,
} from "../repositorio_de_teste.ts";
import { registrarProjeto } from "../demandas_de_teste.ts";
import { reservadoPeloDespacho } from "../reserva_do_despacho.ts";
import { gravarAgregadoPronto } from "./cenarios_de_demanda.ts";
import {
  type AgregadoDemanda,
  motivoDaFalhaDoTicket,
  carregarDemanda,
} from "../../src/modulos/ciclo_de_vida/processo/publico.ts";
import { comDemanda } from "../../src/modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import { registrarProblemaNoEncerramento } from "../../src/modulos/ciclo_de_vida/processo/nucleo/transicoes/transicoes_encerramento.ts";
import { AUDITOR, FABRIQUINHA, Endereco } from "../../src/modulos/ciclo_de_vida/etapas/publico.ts";
import {
  ConducaoDeEncerrarDemanda,
  type OpcoesDoEncerramentoDaDemanda,
} from "../../src/modulos/ciclo_de_vida/conducao/aplicacao/encerrar_demanda/conducao_de_encerrar_demanda.ts";
import type { DepsDaConducao } from "../../src/modulos/ciclo_de_vida/conducao/aplicacao/conducao_de_etapa/conducao_de_etapa.ts";
import { anotar } from "../../src/shared/infra/registro.ts";
import { relogioFixo } from "../../src/shared/nucleo/relogio.ts";
import { comandoQueSaiComCodigo } from "../../src/modulos/comandos_de_shell_para_teste.ts";

export const ambiente = new AmbienteHostLocal();

export const em = "2026-01-01T00:00:00.000Z";
export const temporario = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-encerramento-demanda-")));
process.env.GH_TOKEN = "token-do-servico";

export const hospedagem = hospedagemFalsa(temporario);
beforeEach(() => {
  hospedagem.zerar();
});

const abertos: DatabaseSync[] = [];
after(() => {
  for (const b of abertos) b.close();
  rmSync(temporario, { recursive: true, force: true });
});

export const D = "I-206";
export const BRANCH_DEMANDA = "fabriquinha/I-206";
export const BRANCH_RODADA = "fabriquinha/I-206-1";
export const REF = { demanda_id: D, rodada_id: 1 };
export const URL_PR = "https://github.com/org/loja/pull/1";
export const URL_PR_AZURE = "https://dev.azure.com/org/loja/_git/loja/pullrequest/1";
export const URL_DO_CHECK_SEM_LOG = "https://ci.exemplo.com/ci/lint";

export interface OpcoesDoCenario {
  estadoDoTicket?: "aberto" | "em_execucao";
  estado?: "encerrar_demanda" | "em_execucao";
  semTicket?: boolean;
  encerramento?: object;
  pullRequests?: object[];
  problemas?: object[];
  hospedagemDoProjeto?: "github" | "azure-devops";
}

/** Projeto `loja` com base `develop`; demanda I-206 em encerramento, com a rodada 1 e um commit de ticket na demanda. */
export async function cenario({
  estadoDoTicket = "aberto",
  estado = "encerrar_demanda",
  semTicket = false,
  encerramento,
  pullRequests = [],
  problemas = [],
  hospedagemDoProjeto = "github",
}: OpcoesDoCenario = {}) {
  const c = criarRepositorioDeTeste([], "develop");
  const { banco } = abrirBancoTemporario(c.raiz);
  abertos.push(banco);
  registrarProjeto(banco, {
    nome: "loja",
    branch_base: "develop",
    chave_sonarqube: "k",
    raiz_git: c.repo,
    hospedagem: hospedagemDoProjeto,
    etapas: [],
    verificacoes: {
      fitness: [{ nome: "f", comando: comandoQueSaiComCodigo(0), descricao: "d" }],
      linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: comandoQueSaiComCodigo(0) }],
    },
  });
  const ticket = (ticket_id: number, etapa: string, st: string, extra: object = {}) => ({
    demanda_id: D,
    ticket_id,
    etapa,
    estado: st,
    estado_alterado_em: em,
    criado_por: FABRIQUINHA,
    ...extra,
  });
  gravarAgregadoPronto(banco, {
    demanda: {
      id: D,
      projeto: "loja",
      titulo: "Demanda",
      tipo: "funcionalidade",
      descricao: "d",
      estado,
      estado_alterado_em: em,
      criada_por: { tipo: "externo", ferramenta: "claude", sessao: "s1" },
      enviada: true,
      branch: BRANCH_DEMANDA,
    },
    rodadas: [
      {
        ...REF,
        titulo: "r1",
        estado: "concluida",
        estado_alterado_em: "2026-01-01T00:00:00.000Z",
        e2e: false,
        branch: BRANCH_RODADA,
      },
    ],
    dependencias_rodada: [],
    criterios_citados: [],
    tickets: [
      ticket(3, "implementar", "concluido", { titulo: "Primeiro", rodada_id: 1 }),
      ...(semTicket ? [] : [ticket(8, "encerrar_demanda", estadoDoTicket)]),
    ],
    tentativas: [],
    dependencias_ticket: [],
    caminhos_ticket: [],
    arquivos_previstos_rodada: [],
    arquivos_previstos_demanda: [],
    versoes_plano: [],
    problemas,
    encerramentos_anteriores: [],
    decisoes: [],
    evidencias: [],
    pull_requests: pullRequests,
    ...(encerramento && { encerramento }),
  } as unknown as AgregadoDemanda);
  const demanda = await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, D, c.log);
  const rodada = await garantirWorktreeRodada(ambiente, c.raiz, c.projeto, REF, c.log);
  /** Commita na demanda e, com `ticket`, registra o commit como desse ticket. */
  const commitar = (arquivo: string, ticketId?: number) => {
    const sha = commitarArquivo(demanda, arquivo, `${arquivo}\n`);
    if (ticketId !== undefined) {
      gravarCommitDemanda(banco, D, ticketId, {
        sha,
        mensagem: `feat: ${arquivo} [I-206/T-${String(ticketId)}]`,
        em,
        arquivos: [],
      });
    }
    return sha;
  };
  commitar("a.txt", 3);
  rodarGit(c.repo, "push", "-q", "origin", BRANCH_RODADA);
  rodarGit(c.repo, "branch", "alheia", "develop");
  rodarGit(c.repo, "push", "-q", "origin", "alheia");
  return {
    ...c,
    banco,
    demanda,
    rodada,
    commitar,
    ag: () => carregarDemanda(banco, D),
    ticket: () => carregarDemanda(banco, D).tickets.find((t) => t.ticket_id === 8),
    motivo: () => {
      const ag = carregarDemanda(banco, D);
      const ticket = ag.tickets.find((t) => t.ticket_id === 8);
      assert.ok(ticket);
      return motivoDaFalhaDoTicket(ag.tentativas, ticket);
    },
    noRemoto: (branch: string) => rodarGit(c.bare, "for-each-ref", "--format=%(refname:short)", `refs/heads/${branch}`),
    /** O Auditor ou a retomada reabrem o `encerrar_demanda` falho; a condução o reserva. */
    reabrir: () =>
      comDemanda(banco, D, (a) => ({
        ...a,
        tickets: a.tickets.map((t) => (t.ticket_id === 8 ? { ...t, estado: "aberto" as const } : t)),
      })),
  };
}

/** Conduz o `encerrar_demanda` aberto, como o agendador, e devolve a demanda no fim do que deu para fazer. */
export async function conduzir(
  banco: DatabaseSync,
  opcoes: OpcoesDoEncerramentoDaDemanda = {},
  deps: Partial<DepsDaConducao> = {},
  ticketId = 8,
) {
  await new ConducaoDeEncerrarDemanda(
    { ...modulosDoCicloDeTeste(banco), relogio: relogioFixo("2026-01-01T00:00:00.000Z"), registro: anotar, ...deps },
    opcoes,
  ).conduzir(reservadoPeloDespacho(banco, Endereco.doTicket(D, ticketId)));
  return carregarDemanda(banco, D);
}

export const merges = () => hospedagem.chamadas().filter((x) => x.args.slice(0, 2).join(" ") === "pr merge");

export function reabrirAprovadaNaRevisao(banco: DatabaseSync) {
  comDemanda(banco, D, (ag) => {
    const reaberta = registrarProblemaNoEncerramento(
      ag,
      { demanda_id: D, passo: "manual", descricao: "quebra em produção" },
      AUDITOR,
      { agora: em },
    );
    return {
      ...reaberta,
      demanda: { ...reaberta.demanda, estado: "encerrar_demanda" as const },
      tickets: [
        ...reaberta.tickets.map((t) => (t.etapa === "revisar_demanda" ? { ...t, estado: "concluido" as const } : t)),
        {
          demanda_id: D,
          ticket_id: 10,
          etapa: "encerrar_demanda" as const,
          estado: "aberto" as const,
          estado_alterado_em: em,
          criado_por: FABRIQUINHA,
        },
      ],
    };
  });
}

export const abrirPRFinalComChecks = (
  checks: Parameters<typeof hospedagem.abrirPr>[0]["checks"],
  comentarios?: Parameters<typeof hospedagem.abrirPr>[0]["comentarios"],
) => {
  hospedagem.abrirPr({
    head: BRANCH_DEMANDA,
    base: "develop",
    titulo: "x",
    corpo: "<!-- fabriquinha I-206 -->",
    estado: "aberto",
    checks,
    comentarios,
  });
};

export const problemaAutomatico = (numero: number) => ({
  demanda_id: D,
  numero,
  origem: "fabriquinha",
  passo: "check_final",
  descricao: "o check ci falhou",
  registrado_em: em,
  ticket_id: 3,
});
