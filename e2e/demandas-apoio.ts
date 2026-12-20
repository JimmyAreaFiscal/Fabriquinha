import {
  Endereco,
  type AgregadoDemanda,
  carregarDemanda,
  gravarAnexos,
} from "../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import type { Page } from "@playwright/test";
import { abrirBancoDaFabriquinha } from "../src/server/system/banco_da_fabriquinha.ts";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Projeto } from "../src/modulos/demandas/publico.ts";
import { guardarBytes } from "../src/shared/armazenamento/arquivos.ts";
import { registrarCorrecoesSessao } from "../src/modulos/ciclo_de_vida/processo/nucleo/transicoes/transicoes_rodada.ts";
import { comDemanda } from "../src/modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import { gravarAgregadoPronto } from "../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { gravarAmostraDoHistorico } from "../apoio-testes/cenarios/cenario_de_previsao.ts";
import { expect, type Fabriquinha } from "./apoio.ts";
import { gravarProjeto } from "../apoio-testes/demandas_de_teste.ts";

const em = "2026-10-11T12:00:00.000Z";

const ticket = (demanda_id: string, ticket_id: number, etapa: string, rodada_id: number, status: string) => ({
  demanda_id,
  ticket_id,
  etapa,
  estado: status,
  estado_alterado_em: em,
  criado_por: { tipo: "fabriquinha" },
  rodada_id,
});

const rodada = (demanda_id: string, rodada_id: number, estado: string) => ({
  demanda_id,
  rodada_id,
  titulo: `rodada ${String(rodada_id)}`,
  estado,
  estado_alterado_em: "2026-01-01T00:00:00.000Z",
  e2e: false,
  branch: `fabriquinha/${demanda_id}-${String(rodada_id)}`,
});

const demanda = (id: string, estado: string, resto: object = {}): AgregadoDemanda =>
  ({
    demanda: {
      id,
      projeto: "loja",
      titulo: `Demanda ${id}`,
      tipo: "funcionalidade",
      descricao: "d",
      estado,
      estado_alterado_em: em,
      criada_por: { tipo: "externo", ferramenta: "claude", sessao: id },
      enviada: true,
      branch: `fabriquinha/${id}`,
    },
    tickets: [],
    decisoes: [],
    evidencias: [],
    rodadas: [],
    dependencias_rodada: [],
    criterios_citados: [],
    dependencias_ticket: [],
    caminhos_ticket: [],
    arquivos_previstos_rodada: [],
    arquivos_previstos_demanda: [],
    versoes_plano: [],
    problemas: [],
    encerramentos_anteriores: [],
    tentativas: [],
    ...resto,
  }) as unknown as AgregadoDemanda;

/** A demanda no gate de aprovação: o ticket `demanda` em execução, que a decisão conclui. */
const comTicketDeDemanda = (id: string): AgregadoDemanda =>
  demanda(id, "gate_demanda", {
    tickets: [{ ...ticket(id, 1, "entender_e_desenhar", 1, "em_execucao"), rodada_id: undefined }],
  });

/** Uma evidência da própria demanda I-214. */
const daDemanda = (tipo: string, dados: object) => ({
  demanda_id: "I-214",
  tipo,
  dados,
  autor: { tipo: "externo", ferramenta: "claude", sessao: "I-214" },
  em,
});

/**
 * A I-214 aguardando a aprovação da demanda, com o ticket `demanda` em execução que a decisão conclui, e o que o
 * Auditor lê para decidir: descrição, comportamento, critérios, o desenho com o HTML e o relatório de impactos.
 */
export function semearGateDaDemanda(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  const ag = comTicketDeDemanda("I-214");
  gravarAgregadoPronto(banco, {
    ...ag,
    demanda: { ...ag.demanda, descricao: "O carrinho **perde** os cupons ao recarregar." },
    evidencias: [
      daDemanda("comportamento", { descricao: "Hoje o cupom some no F5.", comoReproduzir: ["recarregue"] }),
      daDemanda("criterios_aceite", {
        criterios: [
          { id: "CA-1", dado: "um cupom aplicado", quando: "o cliente recarrega", entao: "o cupom continua" },
        ],
      }),
      daDemanda("desenho_solucao", {
        resumo: "Guardar o cupom na `sessao`.",
        arquivosPrevistos: [{ caminho: "src/carrinho.ts", acao: "alterar", motivo: "ler o cupom da sessão" }],
        foraDeEscopo: ["cupons expirados"],
      }),
      daDemanda("relatorio_impactos_arquitetura", {
        impacto: "medio",
        novasDependencias: [],
        novosAcoplamentos: [{ de: "carrinho", para: "sessao", motivo: "ler o cupom" }],
        riscos: [],
      }),
    ],
  } as unknown as AgregadoDemanda);
  const html = guardarBytes(banco, Buffer.from("<h1>Desenho do cupom</h1>"));
  gravarAnexos(banco, { demanda_id: "I-214", tipo: "desenho_solucao" }, [
    { caminho: "desenho.html", mime: "text/html; charset=utf-8", ...html },
  ]);
  banco.close();
}

/**
 * I-206 em execução: R1 aguardando o PR 7 (aberto) e R2 sem PR, com o T3 em execução. I-207 em execução, com o T1 da R1
 * falho e dependente da I-206. I-208 aguardando a aprovação da demanda.
 */
export function semearDemandas(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    demanda("I-206", "em_execucao", {
      rodadas: [rodada("I-206", 1, "gate_pr"), rodada("I-206", 2, "implementar")],
      tickets: [
        ticket("I-206", 1, "implementar", 1, "concluido"),
        ticket("I-206", 2, "encerrar_rodada", 1, "concluido"),
        ticket("I-206", 3, "implementar", 2, "em_execucao"),
      ],
      evidencias: [
        {
          demanda_id: "I-206",
          ticket_id: 2,
          tipo: "pr_aberto",
          dados: { id: "7", url: "https://exemplo.com/pr/7" },
          autor: { tipo: "fabriquinha" },
          em,
        },
      ],
      pull_requests: [
        {
          rodada_id: 1,
          numero: 7,
          url: "https://exemplo.com/pr/7",
          head: "abc123",
          estado: "aberto",
          atualizado_em: em,
        },
      ],
    }),
  );
  gravarAgregadoPronto(
    banco,
    demanda("I-207", "em_execucao", {
      rodadas: [rodada("I-207", 1, "implementar")],
      tickets: [ticket("I-207", 1, "implementar", 1, "falhou")],
    }),
  );
  gravarAgregadoPronto(banco, comTicketDeDemanda("I-208"));
  banco.exec("INSERT INTO dependencia_demanda (demanda_id, depende_demanda_id) VALUES ('I-207', 'I-206')");
  banco.close();
}

/** Faz `demanda_id` depender de `depende_demanda_id`, que ainda não satisfaz a dependência. */
export function semearDependenciaEntreDemandas(raiz: string, demanda_id: string, depende_demanda_id: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  banco
    .prepare("INSERT INTO dependencia_demanda (demanda_id, depende_demanda_id) VALUES (?, ?)")
    .run(demanda_id, depende_demanda_id);
  banco.close();
}

/** Uma demanda sem ticket algum: nada em execução. */
export function semearDemandaOciosa(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(banco, demanda("I-209", "gate_demanda"));
  banco.close();
}

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * I-210 em encerramento, dependente da I-211 (em execução): R1 com o PR 7 e a nota 4, R2 na sessão de ajustes, o T2
 * reprovado na revisão, o T5 falho, o T6 global e o print do PR anexado. O encerramento final integrou e a limpeza falhou.
 */
export function semearPaginaDaDemanda(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  const { sha256, bytes } = guardarBytes(banco, PNG);
  const decisao = (ticket_id: number, gate: string, resultado: string, resto: object) => ({
    demanda_id: "I-210",
    ticket_id,
    decisao_id: ticket_id,
    gate,
    resultado,
    por: { tipo: "auditor" },
    em,
    ...resto,
  });
  gravarAgregadoPronto(
    banco,
    demanda("I-210", "encerrar_demanda", {
      rodadas: [rodada("I-210", 1, "gate_pr"), rodada("I-210", 2, "ajustar_resultado")],
      tickets: [
        ticket("I-210", 1, "implementar", 1, "concluido"),
        ticket("I-210", 2, "revisar_rodada", 1, "concluido"),
        ticket("I-210", 3, "encerrar_rodada", 1, "concluido"),
        ticket("I-210", 4, "implementar", 2, "concluido"),
        ticket("I-210", 5, "implementar", 2, "falhou"),
        { ...ticket("I-210", 6, "planejar", 1, "concluido"), rodada_id: undefined },
      ],
      tentativas: [
        {
          ticket: Endereco.doTicket("I-210", 5),
          numero: 1,
          inicio: em,
          fim: em,
          resultado: { tipo: "interrompida", por: { tipo: "fabriquinha" }, motivo: "o teste de erro não passou" },
        },
      ],
      decisoes: [
        decisao(2, "gate_revisao_rodada", "reprovado", { motivo: "falta teste do caminho de erro" }),
        decisao(3, "gate_pr", "aprovado", { nota: 4 }),
      ],
      evidencias: [
        {
          demanda_id: "I-210",
          ticket_id: 3,
          tipo: "pr_aberto",
          dados: { id: "7", url: "https://exemplo.com/pr/7" },
          autor: { tipo: "fabriquinha" },
          em,
        },
      ],
      encerramento: {
        demanda_id: "I-210",
        branch: "fabriquinha/I-210",
        base: "main",
        sha_verificado: "abc123",
        integracao: { sha: "def456" },
        limpeza_pendente: ["worktree da rodada 1"],
        falha: { etapa: "limpeza", motivo: "não consegui apagar a worktree" },
      },
      pull_requests: [
        {
          rodada_id: 1,
          numero: 7,
          url: "https://exemplo.com/pr/7",
          head: "abc123",
          estado: "aberto",
          atualizado_em: em,
        },
        { numero: 9, url: "https://exemplo.com/pr/9", head: "abc123", estado: "integrado", atualizado_em: em },
      ],
    }),
  );
  gravarAnexos(banco, { demanda_id: "I-210", ticket_id: 3, tipo: "pr_aberto" }, [
    { caminho: "print.png", sha256, mime: "image/png", bytes },
  ]);
  gravarAgregadoPronto(banco, demanda("I-211", "em_execucao"));
  banco.exec("INSERT INTO dependencia_demanda (demanda_id, depende_demanda_id) VALUES ('I-210', 'I-211')");
  banco.close();
}

/** A demanda no gate do planejamento: o ticket `planejar` em execução e o plano submetido, com uma rodada. */
const comPlano = (id: string): AgregadoDemanda =>
  demanda(id, "gate_planejamento", {
    tickets: [{ ...ticket(id, 1, "planejar", 1, "em_execucao"), rodada_id: undefined }],
    evidencias: [
      {
        demanda_id: id,
        tipo: "criterios_aceite",
        dados: { criterios: [{ id: "CA-1", dado: "d", quando: "q", entao: "e" }] },
        autor: { tipo: "externo", ferramenta: "claude", sessao: id },
        em,
      },
      {
        demanda_id: id,
        ticket_id: 1,
        tipo: "plano",
        dados: {
          demanda_id: id,
          criterios: ["CA-1"],
          rodadas: [{ demanda_id: id, rodada_id: 1, titulo: "r1", e2e: false, criterios: ["CA-1"], depende: [] }],
          tickets: [{ demanda_id: id, ticket_id: 1, rodada_id: 1, titulo: "t1", descricao: "d" }],
        },
        autor: { tipo: "fabriquinha" },
        em,
      },
    ],
  });

/** O projeto `loja` com a configuração do SDLC, que as decisões que integram exigem. */
function configurarProjeto(banco: ReturnType<typeof abrirBancoDaFabriquinha>, raiz: string): void {
  gravarProjeto(
    banco,
    Projeto.parse({
      nome: "loja",
      branch_base: "main",
      chave_sonarqube: "loja",
      raiz_git: join(raiz, "loja"),
      hospedagem: "github",
      verificacoes: {
        fitness: [{ nome: "f", comando: "true", descricao: "d" }],
        linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "true" }],
      },
    }),
  );
}

/** I-212 e I-213 com o planejamento aguardando aprovação. */
export function semearPlanejamento(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  configurarProjeto(banco, raiz);
  gravarAgregadoPronto(banco, comPlano("I-212"));
  gravarAgregadoPronto(banco, comPlano("I-213"));
  banco.close();
}

/** I-215 com a R1 aguardando o PR 9 (aberto); o ticket `encerrar_rodada` em execução é o que a decisão conclui. */
export function semearPrDaRodada(raiz: string): void {
  execFileSync(
    "git",
    ["worktree", "add", "-q", "-b", "fabriquinha/I-215", join(raiz, "worktrees/loja/I-215/demanda"), "main"],
    {
      cwd: join(raiz, "loja"),
    },
  );
  execFileSync(
    "git",
    ["config", "branch.fabriquinha/I-215.fabriquinha", `demanda:${join(raiz, "worktrees/loja/I-215/demanda")}`],
    { cwd: join(raiz, "loja") },
  );
  execFileSync("git", ["push", "-q", "origin", "fabriquinha/I-215"], { cwd: join(raiz, "loja") });
  writeFileSync(
    join(raiz, "gh-pr.json"),
    JSON.stringify({ state: "MERGED", url: "https://exemplo.com/pr/9", mergedAt: em, mergeCommit: { oid: "abc" } }),
  );
  const head = execFileSync("git", ["rev-parse", "main"], { cwd: join(raiz, "loja"), encoding: "utf8" }).trim();
  const banco = abrirBancoDaFabriquinha(raiz);
  configurarProjeto(banco, raiz);
  gravarAgregadoPronto(
    banco,
    demanda("I-215", "em_execucao", {
      rodadas: [rodada("I-215", 1, "gate_pr")],
      tickets: [ticket("I-215", 1, "encerrar_rodada", 1, "em_execucao")],
      evidencias: [
        {
          demanda_id: "I-215",
          ticket_id: 1,
          tipo: "pr_aberto",
          dados: { id: "9", url: "https://exemplo.com/pr/9", branch: "fabriquinha/I-215-1", head },
          autor: { tipo: "fabriquinha" },
          em,
        },
      ],
      pull_requests: [
        { rodada_id: 1, numero: 9, url: "https://exemplo.com/pr/9", head, estado: "aberto", atualizado_em: em },
      ],
    }),
  );
  banco.close();
}

/** I-216 com o T1 e o T2 abertos na R1 em desenvolvimento: só o T1 é elegível para o Executar agora. */
export function semearTicketAberto(raiz: string): void {
  const caminho = join(raiz, "worktrees/loja/I-216/demanda");
  const repo = join(raiz, "loja");
  execFileSync("git", ["worktree", "add", "-q", "-b", "fabriquinha/I-216", caminho, "main"], { cwd: repo });
  execFileSync("git", ["config", "branch.fabriquinha/I-216.fabriquinha", `demanda:${caminho}`], { cwd: repo });
  const banco = abrirBancoDaFabriquinha(raiz);
  configurarProjeto(banco, raiz);
  gravarAgregadoPronto(
    banco,
    demanda("I-216", "em_execucao", {
      rodadas: [rodada("I-216", 1, "implementar")],
      tickets: [ticket("I-216", 1, "implementar", 1, "aberto"), ticket("I-216", 2, "implementar", 1, "aberto")],
    }),
  );
  banco.close();
}

/** A I-217 concluída, que o Auditor arquiva. */
export function semearDemandaConcluida(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(banco, demanda("I-217", "concluida"));
  banco.close();
}

/** A I-218 em encerramento com o PR final verificado, à espera do merge humano na plataforma; sem `aguardando`, é a base recém-atualizada, com os checks do PR por passar. */
export function semearDemandaAguardandoMerge(raiz: string, aguardando = true): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    demanda("I-218", "encerrar_demanda", {
      rodadas: [rodada("I-218", 1, "concluida")],
      tickets: [
        ticket("I-218", 1, "implementar", 1, "concluido"),
        { ...ticket("I-218", 2, "encerrar_demanda", 1, "aberto"), rodada_id: undefined },
      ],
      encerramento: {
        demanda_id: "I-218",
        branch: "fabriquinha/I-218",
        base: "main",
        sha_verificado: "abc123",
        ...(aguardando && { aguardando_merge_humano: true as const }),
        limpeza_pendente: [],
      },
      pull_requests: [
        { numero: 12, url: "https://exemplo.com/pr/12", head: "abc123", estado: "aberto", atualizado_em: em },
      ],
    }),
  );
  banco.close();
}

const encerramentoIntegrado = (id: string, sha: string) => ({
  demanda_id: id,
  branch: `fabriquinha/${id}`,
  base: "main",
  sha_verificado: "abc123",
  limpeza_pendente: [],
  integracao: { sha },
});

const prIntegrado = {
  numero: 12,
  url: "https://exemplo.com/pr/12",
  head: "abc123",
  estado: "integrado",
  atualizado_em: em,
};

/** A I-219 concluída pelo PR final 12 integrado, com o pedido concluído: o Auditor registra um problema e ela reabre. */
export function semearDemandaConcluidaComPrFinal(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    demanda("I-219", "concluida", {
      encerramento: encerramentoIntegrado("I-219", "def456"),
      pull_requests: [prIntegrado],
    }),
  );
  banco.exec("UPDATE demanda SET situacao = 'concluido' WHERE id = 'I-219'");
  banco.close();
}

/** A I-220 reaberta e encerrada de novo: o PR final 12 já integrado (SHA def456) e o PR final 13 aberto. */
export function semearDemandaReencerrada(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    demanda("I-220", "encerrar_demanda", {
      rodadas: [rodada("I-220", 1, "concluida")],
      tickets: [
        ticket("I-220", 1, "implementar", 1, "concluido"),
        { ...ticket("I-220", 2, "encerrar_demanda", 1, "aberto"), rodada_id: undefined },
      ],
      encerramento: {
        demanda_id: "I-220",
        branch: "fabriquinha/I-220",
        base: "main",
        sha_verificado: "abc123",
        aguardando_merge_humano: true as const,
        limpeza_pendente: [],
      },
      encerramentos_anteriores: [
        {
          demanda_id: "I-220",
          numero: 1,
          base: "main",
          integracao: { sha: "def456" },
          pr: { numero: 12, url: "https://exemplo.com/pr/12", head: "abc123", estado: "integrado", atualizado_em: em },
        },
      ],
      pull_requests: [
        { numero: 13, url: "https://exemplo.com/pr/13", head: "fed789", estado: "aberto", atualizado_em: em },
      ],
    }),
  );
  banco.close();
}

/** Registra uma correção na sessão de ajustes da rodada, como o agente do ticket da sessão. */
export function registrarCorrecaoDaSessao(raiz: string, demanda_id: string, rodada_id: number): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  const sessao = carregarDemanda(banco, demanda_id).tickets.find(
    (t) => t.rodada_id === rodada_id && t.etapa === "ajustar_resultado",
  );
  if (!sessao) throw new Error("a rodada não tem ticket de sessão");
  comDemanda(banco, demanda_id, (a) =>
    registrarCorrecoesSessao(
      a,
      {
        demanda_id,
        rodada_id,
        ticket_id: sessao.ticket_id,
        correcoes: [{ demanda_id, rodada_id, ticket_id: 1, titulo: "Corrigir", descricao: "Corrigir" }],
      },
      { tipo: "agente", trabalho_id: "execucao-1" },
      { agora: em },
    ),
  );
  banco.close();
}

/** A I-230 em planejamento, com o ticket `planejar` aberto e a `descricao` que dirige o pi falso. */
export function semearPlanejamentoComPi(raiz: string, descricao: string): void {
  const caminho = join(raiz, "worktrees/loja/I-230/demanda");
  const repo = join(raiz, "loja");
  execFileSync("git", ["worktree", "add", "-q", "-b", "fabriquinha/I-230", caminho, "main"], { cwd: repo });
  execFileSync("git", ["config", "branch.fabriquinha/I-230.fabriquinha", `demanda:${caminho}`], { cwd: repo });
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarProjeto(
    banco,
    Projeto.parse({
      nome: "loja",
      branch_base: "main",
      chave_sonarqube: "loja",
      raiz_git: repo,
      hospedagem: "github",
      verificacoes: {
        fitness: [{ nome: "f", comando: "true", descricao: "d" }],
        linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "true" }],
      },
    }),
  );
  gravarAgregadoPronto(banco, {
    demanda: {
      id: "I-230",
      projeto: "loja",
      titulo: "Cupons com prioridade",
      tipo: "funcionalidade",
      descricao,
      estado: "planejar",
      estado_alterado_em: em,
      criada_por: { tipo: "externo", ferramenta: "claude", sessao: "I-230" },
      enviada: true,
      branch: "fabriquinha/I-230",
    },
    tickets: [
      {
        demanda_id: "I-230",
        ticket_id: 1,
        etapa: "planejar",
        estado: "aberto",
        estado_alterado_em: em,
        criado_por: { tipo: "fabriquinha" },
      },
    ],
    decisoes: [],
    evidencias: [
      {
        demanda_id: "I-230",
        tipo: "criterios_aceite",
        dados: { criterios: [{ id: "CA-1", dado: "d", quando: "q", entao: "e" }] },
        autor: { tipo: "externo", ferramenta: "claude", sessao: "I-230" },
        em,
      },
    ],
    rodadas: [],
    dependencias_rodada: [],
    criterios_citados: [],
    dependencias_ticket: [],
    caminhos_ticket: [],
    arquivos_previstos_rodada: [],
    arquivos_previstos_demanda: [],
    versoes_plano: [],
    problemas: [],
    encerramentos_anteriores: [],
    tentativas: [],
  } as unknown as AgregadoDemanda);
  banco.close();
}

/** Executar agora, como o Auditor na página da demanda; devolve o chat da sessão assim que o ticket ganha o link. */
export async function abrirOChatDoPlanejamento(pagina: Page, { base }: Fabriquinha): Promise<void> {
  await pagina.goto(`${base}/demandas/I-230`);
  const ticket = pagina.locator(".dm-ticket", { hasText: "I-230.T1" });
  await expect(ticket.getByRole("link", { name: "chat →" })).toHaveCount(0);
  await pagina.getByRole("button", { name: "Executar agora" }).click();
  await expect(async () => {
    await pagina.reload();
    await expect(ticket.getByRole("link", { name: "chat →" })).toBeVisible();
  }).toPass();
  await ticket.getByRole("link", { name: "chat →" }).click();
  await expect(pagina).toHaveTitle("Chat · Fabriquinha");
}

/** Reprova o PR da I-215 com o `motivo`, que dirige o pi falso da sessão de ajustes, e abre o chat dela. */
export async function abrirOChatDaSessaoDeAjustes(pagina: Page, { base }: Fabriquinha, motivo: string): Promise<void> {
  await pagina.goto(`${base}/demandas/I-215`);
  await pagina.getByLabel(/Motivo/).fill(motivo);
  await pagina.getByRole("button", { name: "Pedir ajustes" }).click();
  await pagina.locator("#ajustes-I-215\\.R1").getByRole("link", { name: "Abrir a sessão →" }).click();
  await expect(pagina).toHaveTitle("Chat · Fabriquinha");
}

const evidenciaDoPlanejador = (demanda_id: string, tipo: string, dados: object, ticket_id?: number) => ({
  demanda_id,
  ...(ticket_id === undefined ? {} : { ticket_id }),
  tipo,
  dados,
  autor: { tipo: "fabriquinha" },
  em,
});

const criteriosDaDemandaDoPlano = (demanda_id: string, ids: number[]) =>
  evidenciaDoPlanejador(demanda_id, "criterios_aceite", {
    criterios: ids.map((n) => ({
      id: `CA-${String(n)}`,
      dado: `um cupom do tipo ${String(n)}`,
      quando: "o cliente recarrega a página",
      entao: `o cupom ${String(n)} continua aplicado`,
    })),
  });

const demandaNoGateDoPlanejamento = (id: string, evidencias: object[]): AgregadoDemanda =>
  demanda(id, "gate_planejamento", {
    tickets: [{ ...ticket(id, 1, "planejar", 1, "em_execucao"), rodada_id: undefined }],
    evidencias,
  });

const rodadaDoPlano = (id: string, rodada_id: number, resto: object) => ({
  demanda_id: id,
  rodada_id,
  titulo: `Rodada ${String(rodada_id)}`,
  e2e: false,
  criterios: [],
  arquivos_previstos: [],
  depende: [],
  ...resto,
});

const ticketDoPlano = (id: string, ticket_id: number, rodada_id: number, resto: object) => ({
  demanda_id: id,
  ticket_id,
  rodada_id,
  titulo: `Ticket ${String(ticket_id)}`,
  descricao: `Faz o ticket ${String(ticket_id)} da rodada ${String(rodada_id)}.`,
  arquivos_previstos: [],
  depende: [],
  ...resto,
});

/**
 * I-220 no gate do planejamento, com o plano de três rodadas (R2 e R3 dependem da R1, a R3 é E2E, o T2 depende do T1),
 * os critérios CA-1 a CA-3 da demanda e um plano que cita o CA-9, ausente da demanda, e deixa o CA-3 sem rodada.
 */
export function semearPlanoDeTresRodadas(raiz: string): void {
  const id = "I-220";
  const depende = (rodada_id: number) => [{ demanda_id: id, rodada_id }];
  const plano = {
    demanda_id: id,
    criterios: ["CA-1", "CA-2", "CA-3", "CA-9"],
    arquivos_previstos: [
      "src/web/**",
      "src/carrinho/cupom.ts",
      "src/carrinho/validade/regra.ts",
      "src/server/rotas.ts",
      "e2e/cupom.spec.ts",
      "docs/guia/cupom/leia.md",
    ],
    rodadas: [
      rodadaDoPlano(id, 3, {
        titulo: "Fechar o cupom ponta a ponta",
        e2e: true,
        criterios: ["CA-9"],
        depende: depende(1),
        arquivos_previstos: ["e2e/cupom.spec.ts", "docs/guia/cupom/leia.md"],
      }),
      rodadaDoPlano(id, 1, {
        titulo: "Guardar o cupom na sessão",
        criterios: ["CA-1", "CA-2"],
        arquivos_previstos: ["src/carrinho/cupom.ts", "src/carrinho/validade/regra.ts"],
      }),
      rodadaDoPlano(id, 2, {
        titulo: "Mostrar o cupom na tela",
        criterios: ["CA-2"],
        depende: depende(1),
        arquivos_previstos: ["src/web/**", "src/server/rotas.ts"],
      }),
    ],
    tickets: [
      ticketDoPlano(id, 2, 1, {
        titulo: "Validar a validade",
        descricao: "Recusa o cupom **vencido**.",
        arquivos_previstos: ["src/carrinho/validade/regra.ts"],
        depende: [{ demanda_id: id, ticket_id: 1 }],
      }),
      ticketDoPlano(id, 1, 1, { titulo: "Ler o cupom", arquivos_previstos: ["src/carrinho/cupom.ts"] }),
      ticketDoPlano(id, 3, 2, { titulo: "Exibir o cupom", arquivos_previstos: ["src/web/**"] }),
      ticketDoPlano(id, 4, 3, { titulo: "Provar o fluxo" }),
    ],
  };
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    demandaNoGateDoPlanejamento(id, [
      criteriosDaDemandaDoPlano(id, [1, 2, 3]),
      evidenciaDoPlanejador(id, "plano", plano, 1),
    ]),
  );
  banco.close();
}

const CAMINHOS_DO_PLANO_GRANDE = Array.from(
  { length: 178 },
  (_, n) =>
    `src/modulos/ciclo_de_vida/subdominio_${String(n % 9)}/aplicacao/casos_de_uso/gerenciamento_de_cupons/um_nome_de_arquivo_bem_longo_para_provar_a_quebra_${String(n)}.ts`,
);

/** I-221 no gate do planejamento, com o plano de 13 rodadas, 24 tickets e 178 arquivos previstos de caminho longo. */
export function semearPlanoGrande(raiz: string): void {
  const id = "I-221";
  const rodadas = Array.from({ length: 13 }, (_, n) => n + 1);
  const arquivosDaRodada = (rodada_id: number) => CAMINHOS_DO_PLANO_GRANDE.filter((_, n) => n % 13 === rodada_id - 1);
  let proximoTicket = 1;
  const tickets = rodadas.flatMap((rodada_id) => {
    const arquivos = arquivosDaRodada(rodada_id);
    const primeiro = proximoTicket++;
    const doPrimeiro = ticketDoPlano(id, primeiro, rodada_id, {
      titulo: `Primeiro passo da rodada ${String(rodada_id)} com um título comprido que precisa quebrar a linha`,
      arquivos_previstos: arquivos.slice(0, 3),
    });
    if (rodada_id > 11) return [doPrimeiro];
    const segundo = proximoTicket++;
    return [
      doPrimeiro,
      ticketDoPlano(id, segundo, rodada_id, {
        titulo: `Segundo passo da rodada ${String(rodada_id)}`,
        arquivos_previstos: arquivos.slice(3, 6),
        depende: [{ demanda_id: id, ticket_id: primeiro }],
      }),
    ];
  });
  const plano = {
    demanda_id: id,
    criterios: ["CA-1", "CA-2", "CA-3", "CA-4"],
    arquivos_previstos: CAMINHOS_DO_PLANO_GRANDE,
    rodadas: rodadas.map((rodada_id) =>
      rodadaDoPlano(id, rodada_id, {
        titulo: `Rodada ${String(rodada_id)}: ajustar o fluxo completo de validação dos cupons e das regras de acúmulo`,
        e2e: rodada_id === 13,
        criterios: [`CA-${String((rodada_id % 4) + 1)}`],
        depende: rodada_id === 1 ? [] : [{ demanda_id: id, rodada_id: rodada_id - 1 }],
        arquivos_previstos: arquivosDaRodada(rodada_id),
      }),
    ),
    tickets,
  };
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    demandaNoGateDoPlanejamento(id, [
      criteriosDaDemandaDoPlano(id, [1, 2, 3, 4]),
      evidenciaDoPlanejador(id, "plano", plano, 1),
    ]),
  );
  banco.close();
}

/**
 * I-222 no gate do planejamento, com o plano antigo (sem `demanda_id` nas rodadas, que não confere com o formato atual) e
 * a demonstração da limpeza, tipo fora da lista de visualizações, com um anexo de texto, um de imagem e um HTML.
 */
export function semearEvidenciasSemVisualizacaoPropria(raiz: string): void {
  const id = "I-222";
  const planoAntigo = {
    criterios: ["CA-1"],
    rodadas: [{ rodada_id: 1, titulo: "Rodada antiga", e2e: false, criterios: ["CA-1"], depende: [] }],
    tickets: [{ ticket_id: 1, rodada_id: 1, titulo: "Ticket antigo", descricao: "Feito no formato antigo." }],
  };
  const limpeza = {
    removidas: [
      { tipo: "worktree", alvo: "worktrees/loja/I-222/demanda" },
      { tipo: "branch_local", alvo: "fabriquinha/I-222" },
    ],
    sobras: [],
  };
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    demandaNoGateDoPlanejamento(id, [
      evidenciaDoPlanejador(id, "plano", planoAntigo, 1),
      evidenciaDoPlanejador(id, "demonstracao_limpeza", limpeza),
    ]),
  );
  const dono = { demanda_id: id, tipo: "demonstracao_limpeza" };
  const texto = guardarBytes(banco, Buffer.from("notas da limpeza"));
  const imagem = guardarBytes(banco, PNG);
  const html = guardarBytes(banco, Buffer.from("<h1>Resumo da limpeza</h1>"));
  gravarAnexos(banco, dono, [
    { caminho: "notas.txt", mime: "text/plain; charset=utf-8", ...texto },
    { caminho: "print.png", mime: "image/png", ...imagem },
    { caminho: "resumo.html", mime: "text/html; charset=utf-8", ...html },
  ]);
  banco.close();
}

const SHA_BASE = "a".repeat(40);
const SHA_HEAD = "b".repeat(40);
const CAMINHO_LONGO =
  "src/modulos/ciclo_de_vida/subdominio_1/aplicacao/casos_de_uso/gerenciamento_de_cupons/um_nome_de_arquivo_bem_longo_para_provar_a_quebra.ts";

const comandoRodado = (comando: string, codigoSaida: number) => ({
  comando,
  codigoSaida,
  estourou: false,
  duracaoMs: 1500,
  log: `logs/${comando.replaceAll(" ", "-")}.txt`,
});

const consumoDaRodada = {
  execucoes: 2,
  tokensEntrada: 12000,
  tokensSaida: 3400,
  tokensCacheLeitura: 8000,
  tokensCacheEscrita: 1000,
  custo: 0.42,
  custoIncompleto: false,
};

interface EvidenciaDeTipoComVisualizacao {
  tipo: string;
  nome: string;
  dados: object;
  pilulaDoResumo?: { classe: "pill-ok" | "pill-falha"; texto: string };
}

/**
 * Uma evidência de cada um dos outros tipos do CA-7 que o banco aceita (a `revisao_integral` não está no CHECK da
 * tabela de evidências), com `nome` como a página o mostra no chip e na caixa.
 */
export const EVIDENCIAS_DOS_OUTROS_20_TIPOS: readonly EvidenciaDeTipoComVisualizacao[] = [
  {
    tipo: "criterios_aceite",
    nome: "Critérios de aceite",
    dados: {
      criterios: [
        { id: "CA-1", dado: "um cupom válido", quando: "o cliente o aplica", entao: "o desconto aparece no total" },
        { id: "CA-2", dado: "um cupom vencido", quando: "o cliente o aplica", entao: "a tela recusa o cupom" },
      ],
    },
  },
  {
    tipo: "desenho_solucao",
    nome: "Desenho da solução",
    dados: {
      resumo: "Guarda o cupom na **sessão** e recalcula o total a cada alteração do carrinho.",
      arquivosPrevistos: [
        { caminho: CAMINHO_LONGO, acao: "alterar", motivo: "Passa a ler o cupom da sessão." },
        { caminho: "src/carrinho/validade/regra.ts", acao: "criar", motivo: "Isola a regra de validade." },
      ],
      foraDeEscopo: ["Cupons acumulados."],
    },
  },
  {
    tipo: "comprovacao_criterios",
    nome: "Comprovação dos critérios",
    pilulaDoResumo: { classe: "pill-ok", texto: "aprovado" },
    dados: {
      criterios: [
        {
          id: "CA-1",
          atendido: true,
          comoVerificado: "Abri o carrinho e conferi o total.",
          arquivos: ["carrinho.png"],
        },
        {
          id: "CA-2",
          atendido: true,
          comoVerificado: "Tentei o cupom vencido.",
          arquivos: ["vencido.png", "erro.webm"],
        },
      ],
    },
  },
  {
    tipo: "arquivos_alterados",
    nome: "Arquivos alterados",
    dados: {
      base: SHA_BASE,
      head: SHA_HEAD,
      arquivos: [
        { caminho: CAMINHO_LONGO, status: "M", adicionadas: 12, removidas: 3, previsto: "src/modulos/**" },
        { caminho: "src/carrinho/novo.ts", status: "A", adicionadas: 30, removidas: 0, previsto: null },
      ],
      previstosNaoTocados: ["src/carrinho/validade/regra.ts"],
    },
  },
  {
    tipo: "execucao_testes",
    nome: "Testes",
    pilulaDoResumo: { classe: "pill-ok", texto: "passou" },
    dados: { comandos: [comandoRodado("npm test", 0), comandoRodado("npm run tipos", 0)] },
  },
  {
    tipo: "matriz_fitness",
    nome: "Fitness",
    pilulaDoResumo: { classe: "pill-falha", texto: "falhou" },
    dados: {
      linhas: [
        {
          nome: "fronteiras",
          descricao: "Os módulos só se falam pela fachada.",
          ...comandoRodado("npm run fronteiras", 0),
        },
        { nome: "ciclos", descricao: "Nenhum ciclo entre módulos.", ...comandoRodado("npm run ciclos", 1) },
      ],
    },
  },
  {
    tipo: "relatorio_sonar",
    nome: "SonarQube",
    pilulaDoResumo: { classe: "pill-falha", texto: "reprovado" },
    dados: {
      chave_sonarqube: "loja",
      ceTaskId: "AX-123",
      arquivosAnalisados: [CAMINHO_LONGO],
      issues: [
        {
          arquivo: CAMINHO_LONGO,
          linha: 12,
          regra: "typescript:S1234",
          severidade: "MAJOR",
          mensagem: "Reduza a complexidade cognitiva desta função.",
        },
      ],
    },
  },
  {
    tipo: "pr_aberto",
    nome: "PR aberto",
    dados: {
      hospedagem: "github",
      id: "7",
      url: "https://github.com/loja/loja/pull/7",
      branch: "fabriquinha/I-223-1",
      base: "main",
      head: SHA_HEAD,
      corpoCompleto: "## Resumo\n\nGuarda o cupom na sessão.\n\n- um item\n- outro item",
      condensado: false,
    },
  },
  {
    tipo: "explicacao_fitness",
    nome: "Explicação das fitness",
    dados: {
      explicacoes: [
        { nome: "fronteiras", explicacao: "A mudança só usa a fachada do módulo de carrinho." },
        { nome: "ciclos", explicacao: "O novo arquivo não importa ninguém que o importe." },
      ],
    },
  },
  {
    tipo: "relatorio_impactos_arquitetura",
    nome: "Impactos na arquitetura",
    dados: {
      impacto: "medio",
      novasDependencias: [{ nome: "zod", motivo: "Valida o cupom na entrada." }],
      novosAcoplamentos: [{ de: "src/carrinho", para: "src/cupons", motivo: "O carrinho consulta a validade." }],
      riscos: [{ descricao: "A sessão cresce com o cupom.", mitigacao: "Guarda só o código do cupom." }],
    },
  },
  {
    tipo: "prototipo",
    nome: "Protótipo",
    dados: {
      descricao: "Tela do carrinho com o campo de cupom.",
      comoExecutar: "Rode `npm run dev` e abra o carrinho.",
    },
  },
  {
    tipo: "relatorio_complexidade",
    nome: "Complexidade",
    dados: {
      variaveis: [{ simbolo: "n", significado: "itens no carrinho" }],
      fluxos: [
        {
          nome: "recalcular-total",
          gatilho: "o cliente altera o carrinho",
          situacao: "alterado",
          antes: { tempo: "O(n)", espaco: "O(1)" },
          depois: { tempo: "O(n log n)", espaco: "O(n)" },
        },
        {
          nome: "aplicar-cupom",
          gatilho: "o cliente informa o cupom",
          situacao: "novo",
          depois: { tempo: "O(1)", espaco: "O(1)" },
        },
      ],
    },
  },
  {
    tipo: "mensagem_pr",
    nome: "Mensagem do PR",
    dados: {
      titulo: "Guardar o cupom na sessão do carrinho",
      oQueMudou: "O carrinho passa a guardar o cupom e a recalcular o total.",
      decisoesNaoObvias: ["O cupom vive na sessão e não no banco."],
      naoFeito: ["Cupons acumulados."],
      naoPrevistos: [{ caminho: "src/carrinho/novo.ts", motivo: "Isolou a leitura do cupom." }],
      comoRevisar: ["Leia o desenho.", "Confira o novo arquivo."],
      naoVerificado: ["Carga com muitos itens."],
      reversao: "Reverta o commit; a sessão ignora o cupom guardado.",
    },
  },
  {
    tipo: "aula_codigo",
    nome: "Aula do código",
    dados: {
      trechos: [
        {
          arquivo: CAMINHO_LONGO,
          inicio: 10,
          fim: 30,
          oQueFaz: "Lê o cupom da sessão.",
          porQue: "O total depende do cupom aplicado.",
          decisaoDoDesenho: "O cupom vive na sessão.",
          alternativaDescartada: "Guardar o cupom no banco.",
        },
      ],
    },
  },
  {
    tipo: "video_demonstracao",
    nome: "Vídeo de demonstração",
    dados: { roteiro: "1. Abra o carrinho.\n2. Aplique o cupom.\n3. Veja o total." },
  },
  {
    tipo: "relatorio_produtividade",
    nome: "Produtividade",
    dados: {
      tickets: [{ ticket: "I-223.T1", etapa: "implementar", ...consumoDaRodada }],
      total: consumoDaRodada,
    },
  },
  {
    tipo: "testes_estresse",
    nome: "Testes de estresse",
    pilulaDoResumo: { classe: "pill-ok", texto: "aprovado" },
    dados: {
      aplicavel: true,
      cenarios: [
        {
          nome: "carrinho-grande",
          objetivo: "Aplicar o cupom com mil itens.",
          comando: "npm run estresse",
          resultado: "passou",
          observado: "O total saiu em menos de um segundo.",
        },
      ],
    },
  },
  {
    tipo: "analise_seguranca",
    nome: "Análise de segurança",
    pilulaDoResumo: { classe: "pill-falha", texto: "reprovado" },
    dados: {
      aplicavel: true,
      ameacas: [{ descricao: "Cupom forjado no cliente.", mitigacao: "O servidor valida o cupom." }],
      achados: [
        {
          descricao: "O código do cupom entra na consulta sem validação.",
          severidade: "alta",
          arquivo: CAMINHO_LONGO,
          recomendacao: "Valide o formato do código antes da consulta.",
        },
      ],
    },
  },
  {
    tipo: "comportamento",
    nome: "Comportamento",
    dados: {
      descricao: "O cupom some quando o cliente recarrega a página.",
      comoReproduzir: ["Aplique um cupom.", "Recarregue a página."],
    },
  },
];

/** I-223 no gate do planejamento, com uma evidência de cada tipo de `EVIDENCIAS_DOS_OUTROS_20_TIPOS`, sem anexos. */
export function semearUmaEvidenciaDeCadaTipo(raiz: string): void {
  const id = "I-223";
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    demandaNoGateDoPlanejamento(
      id,
      EVIDENCIAS_DOS_OUTROS_20_TIPOS.map(({ tipo, dados }) => evidenciaDoPlanejador(id, tipo, dados)),
    ),
  );
  banco.close();
}

const MINUTO_MS = 60_000;

/** Três tickets concluídos de cada Etapa nas últimas 24 h do projeto `loja`, cada um com o tempo de relógio em minutos. */
export function semearHistoricoDaPrevisao(raiz: string, minutosPorEtapa: Record<string, number>): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  const concluidoEm = Date.now() - 24 * 60 * MINUTO_MS;
  for (const [etapa, minutos] of Object.entries(minutosPorEtapa)) {
    for (let amostra = 0; amostra < 3; amostra++) {
      const id = gravarAmostraDoHistorico(banco, { projeto: "loja", etapa, minutos });
      banco
        .prepare("UPDATE ticket_demanda SET criado_em = ?, concluido_em = ? WHERE demanda_id = ?")
        .run(new Date(concluidoEm - minutos * MINUTO_MS).toISOString(), new Date(concluidoEm).toISOString(), id);
    }
  }
  banco.close();
}

const ticketEmExecucaoHaMinutos = (
  demanda_id: string,
  ticket_id: number,
  etapa: string,
  rodada_id: number,
  minutos: number,
) => ({
  ...ticket(demanda_id, ticket_id, etapa, rodada_id, "em_execucao"),
  estado_alterado_em: new Date(Date.now() - minutos * MINUTO_MS).toISOString(),
});

/**
 * As demandas da previsão: I-240 em `planejar` com o ticket em execução agora; I-241 com as rodadas R1 (implementar em
 * execução há 15 min) e R2 (implementar aberto), ambas prontas; I-242 com o ticket falho que espera o Auditor; I-243 no
 * gate da demanda e a I-218 esperando o merge do PR final, as duas já paradas num gate.
 */
export function semearDemandasDaPrevisao(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    demanda("I-240", "planejar", {
      tickets: [{ ...ticketEmExecucaoHaMinutos("I-240", 1, "planejar", 1, 0), rodada_id: undefined }],
    }),
  );
  gravarAgregadoPronto(
    banco,
    demanda("I-241", "em_execucao", {
      rodadas: [rodada("I-241", 1, "implementar"), rodada("I-241", 2, "implementar")],
      tickets: [
        ticket("I-241", 1, "entender_e_desenhar", 1, "concluido"),
        ticket("I-241", 2, "planejar", 1, "concluido"),
        ticketEmExecucaoHaMinutos("I-241", 3, "implementar", 1, 15),
        ticket("I-241", 4, "implementar", 2, "aberto"),
      ],
    }),
  );
  gravarAgregadoPronto(
    banco,
    demanda("I-242", "em_execucao", {
      rodadas: [rodada("I-242", 1, "implementar")],
      tickets: [ticket("I-242", 1, "implementar", 1, "falhou")],
    }),
  );
  gravarAgregadoPronto(banco, comTicketDeDemanda("I-243"));
  banco.close();
  semearDemandaAguardandoMerge(raiz);
}

const tentativaEntre = (demanda_id: string, ticket_id: number, numero: number, inicio: string, fim?: string) => ({
  ticket: Endereco.doTicket(demanda_id, ticket_id),
  numero,
  inicio,
  ...(fim === undefined ? {} : { fim }),
  resultado: { tipo: "sucesso" },
});

/**
 * A I-224 com tickets sem `criado_em`/`concluido_em` e tentativas de início e fim conhecidos: o T1 de planejar (5 min), o
 * T2 de implementar concluído em duas tentativas (19:47 a 19:55 e 20:49 a 20:53), o T3 de implementar em execução, o T4 aberto, sem tentativa, e o T5 de encerrar a rodada (8 min).
 */
export function semearTemposDaDemanda(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    demanda("I-224", "em_execucao", {
      rodadas: [rodada("I-224", 1, "implementar")],
      tickets: [
        { ...ticket("I-224", 1, "planejar", 1, "concluido"), rodada_id: undefined },
        ticket("I-224", 2, "implementar", 1, "concluido"),
        ticket("I-224", 3, "implementar", 1, "em_execucao"),
        ticket("I-224", 4, "implementar", 1, "aberto"),
        ticket("I-224", 5, "encerrar_rodada", 1, "concluido"),
      ],
      tentativas: [
        tentativaEntre("I-224", 1, 1, "2026-10-11T09:00:00.000Z", "2026-10-11T09:05:00.000Z"),
        tentativaEntre("I-224", 2, 1, "2026-10-11T19:47:00.000Z", "2026-10-11T19:55:00.000Z"),
        tentativaEntre("I-224", 2, 2, "2026-10-11T20:49:00.000Z", "2026-10-11T20:53:00.000Z"),
        tentativaEntre("I-224", 3, 1, "2026-10-11T21:00:00.000Z"),
        tentativaEntre("I-224", 5, 1, "2026-10-11T21:10:00.000Z", "2026-10-11T21:18:00.000Z"),
      ],
    }),
  );
  banco.close();
}
