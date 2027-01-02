import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { registrarProjeto } from "../../../../../apoio-testes/demandas_de_teste.ts";
import type { ResumoDaDemanda } from "../../processo/publico.ts";
import { registrarEventoDeInteracao } from "../armazenamento/eventos_de_interacao.ts";
import { artefatosPorEtapa } from "./artefatos_por_etapa.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
let banco: ReturnType<typeof abrirBancoTemporario>["banco"];

const ANTES_DO_PERIODO = "2026-02-28T23:59:59.000Z";
const NO_PERIODO = "2026-03-10T12:00:00.000Z";
const PERIODO = { de: "2026-03-01T00:00:00.000Z", ate: "2026-04-01T00:00:00.000Z", projeto: "loja" };

interface TicketDoCenario {
  demanda: string;
  ticket: number;
  etapa: string;
}

function gravarDemandasComTickets(tickets: readonly TicketDoCenario[]): ResumoDaDemanda[] {
  const demandas = [...new Set(tickets.map((ticketDoCenario) => ticketDoCenario.demanda))];
  for (const demanda of demandas)
    banco.exec(`INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('${demanda}', 'loja', 'Título', 'problema', 'd', 'em_execucao', '${NO_PERIODO}', 'f', 's', 1, 'b-${demanda}')`);
  for (const { demanda, ticket, etapa } of tickets)
    banco.exec(`INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('${demanda}', ${String(ticket)}, '${etapa}', 'concluido', '${NO_PERIODO}')`);
  return demandas.map((demanda) => ({
    demanda: { id: demanda, projeto: "loja" },
    tickets: tickets
      .filter((ticketDoCenario) => ticketDoCenario.demanda === demanda)
      .map(({ ticket, etapa }) => ({ ticket_id: ticket, etapa })),
  })) as unknown as ResumoDaDemanda[];
}

interface EvidenciaDoCenario {
  demanda: string;
  tipo: string;
  ticket?: number;
  rodada?: number;
  em?: string;
  dados?: string;
  execucaoDoAutor?: string;
}

function gravarEvidencia({ demanda, tipo, ticket, rodada, em, dados, execucaoDoAutor }: EvidenciaDoCenario): string {
  const id = `ev-${demanda}-${tipo}-${String(ticket ?? "")}-${String(rodada ?? "")}`;
  banco
    .prepare(
      `INSERT INTO evidencia_demanda (id, demanda_id, rodada_id, ticket_id, tipo, dados, em, autor_tipo, autor_trabalho_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      demanda,
      rodada ?? null,
      ticket ?? null,
      tipo,
      dados ?? "{}",
      em ?? NO_PERIODO,
      execucaoDoAutor === undefined ? "fabriquinha" : "agente",
      execucaoDoAutor ?? null,
    );
  return id;
}

function registrarEventoDoArtefato(
  tipo: "abertura_de_artefato" | "fim_de_artefato",
  demanda: string,
  identidade: {
    tipoDeArtefato: string;
    ticket?: string;
    rodada?: string;
    classe?: "dados" | "pr" | "texto";
    anexo?: string;
  },
): void {
  registrarEventoDeInteracao(banco, {
    tipo,
    projeto: "loja",
    demanda,
    instante: NO_PERIODO,
    classe: "dados",
    ...identidade,
  });
}

const artefatosDaEtapa = (porEtapa: ReturnType<typeof artefatosPorEtapa>, etapa: string) =>
  Object.fromEntries(
    (porEtapa.find((daEtapa) => daEtapa.etapa === etapa)?.artefatos ?? []).map((artefato) => [artefato.tipo, artefato]),
  );

beforeEach(() => {
  banco = abrirBancoTemporario().banco;
  registrarProjeto(banco, {
    nome: "loja",
    raiz_git: "/repos/loja",
    branch_base: "main",
    hospedagem: "github",
    chave_sonarqube: "loja",
  });
});

test("cada Etapa traz os artefatos que exige, com o que entregou no período e o que o Auditor abriu e leu", () => {
  const andamentos = gravarDemandasComTickets([
    { demanda: "I-1", ticket: 1, etapa: "planejar" },
    { demanda: "I-1", ticket: 2, etapa: "encerrar_rodada" },
    { demanda: "I-2", ticket: 1, etapa: "planejar" },
    { demanda: "I-3", ticket: 1, etapa: "planejar" },
  ]);
  banco.exec(`INSERT INTO rodada VALUES ('I-1', 1, 't', 'implementar', '${NO_PERIODO}', 0, 'b')`);
  gravarEvidencia({ demanda: "I-1", tipo: "criterios_aceite" });
  gravarEvidencia({ demanda: "I-1", tipo: "custos_realizados" });
  gravarEvidencia({ demanda: "I-1", tipo: "plano", ticket: 1 });
  gravarEvidencia({ demanda: "I-2", tipo: "plano", ticket: 1 });
  gravarEvidencia({ demanda: "I-3", tipo: "plano", ticket: 1, em: ANTES_DO_PERIODO });
  gravarEvidencia({ demanda: "I-1", tipo: "pr_aberto", ticket: 2 });
  gravarEvidencia({ demanda: "I-1", tipo: "pr_aberto", rodada: 1 });
  registrarEventoDoArtefato("abertura_de_artefato", "I-1", { tipoDeArtefato: "criterios_aceite" });
  registrarEventoDoArtefato("abertura_de_artefato", "I-1", { tipoDeArtefato: "plano", ticket: "I-1.T1" });
  registrarEventoDoArtefato("abertura_de_artefato", "I-1", { tipoDeArtefato: "plano", ticket: "I-1.T1" });
  registrarEventoDoArtefato("fim_de_artefato", "I-1", { tipoDeArtefato: "plano", ticket: "I-1.T1" });
  registrarEventoDoArtefato("abertura_de_artefato", "I-2", { tipoDeArtefato: "plano", ticket: "I-2.T1" });
  registrarEventoDoArtefato("fim_de_artefato", "I-3", { tipoDeArtefato: "plano", ticket: "I-3.T1" });
  registrarEventoDoArtefato("abertura_de_artefato", "I-1", { tipoDeArtefato: "pr", ticket: "I-1.T2", classe: "pr" });
  registrarEventoDoArtefato("abertura_de_artefato", "I-1", { tipoDeArtefato: "pr", rodada: "I-1.R1", classe: "pr" });

  const porEtapa = artefatosPorEtapa(banco, andamentos, PERIODO);

  assert.deepEqual(
    porEtapa.map((daEtapa) => daEtapa.etapa),
    [
      "entender_e_desenhar",
      "planejar",
      "implementar",
      "revisar_rodada",
      "encerrar_rodada",
      "ajustar_resultado",
      "revisar_demanda",
      "encerrar_demanda",
      "resolver_conflito",
    ],
  );
  assert.deepEqual(artefatosDaEtapa(porEtapa, "planejar"), {
    plano: {
      tipo: "plano",
      produtor: "agente",
      gerados: 2,
      abertos: 2,
      lidosAteOFim: 1,
      taxaDeAbertura: 100,
      taxaDeLeituraAteOFim: 50,
      tokensEscritos: 0,
      custoDeEscrita: 0,
      escritosSemPreco: 0,
    },
  });
  const daDemanda = artefatosDaEtapa(porEtapa, "entender_e_desenhar");
  assert.partialDeepStrictEqual(daDemanda.criterios_aceite, { produtor: "externo", gerados: 1, abertos: 1 });
  assert.partialDeepStrictEqual(daDemanda.desenho_solucao, {
    gerados: 0,
    abertos: 0,
    lidosAteOFim: 0,
    taxaDeAbertura: null,
    taxaDeLeituraAteOFim: null,
  });
  const doEncerramento = artefatosDaEtapa(porEtapa, "encerrar_rodada");
  assert.partialDeepStrictEqual(doEncerramento.pr_aberto, { produtor: "fabriquinha", gerados: 2, abertos: 0 });
  assert.partialDeepStrictEqual(doEncerramento.pr, {
    produtor: "fabriquinha",
    gerados: 2,
    abertos: 2,
    lidosAteOFim: null,
    taxaDeAbertura: 100,
    taxaDeLeituraAteOFim: null,
  });
  assert.deepEqual(artefatosDaEtapa(porEtapa, "ajustar_resultado"), {});
});

test("o ticket que o andamento não traz deixa a evidência dele fora, e sem demandas nenhuma Etapa entregou nada", () => {
  const andamentos = gravarDemandasComTickets([{ demanda: "I-1", ticket: 1, etapa: "planejar" }]);
  gravarEvidencia({ demanda: "I-1", tipo: "plano", ticket: 1 });
  const semOTicket = andamentos.map((resumo) => ({ ...resumo, tickets: [] }));
  assert.equal(artefatosDaEtapa(artefatosPorEtapa(banco, semOTicket, PERIODO), "planejar").plano?.gerados, 0);
  assert.equal(artefatosDaEtapa(artefatosPorEtapa(banco, [], PERIODO), "planejar").plano?.gerados, 0);
  assert.equal(artefatosDaEtapa(artefatosPorEtapa(banco, andamentos, PERIODO), "planejar").plano?.gerados, 1);
});

test("a evidência com anexo só é lida até o fim pelo fim do anexo, não pelo dos dados", () => {
  const andamentos = gravarDemandasComTickets([{ demanda: "I-1", ticket: 1, etapa: "encerrar_rodada" }]);
  const sha256DoAnexo = "a".repeat(64);
  const idDaEvidencia = gravarEvidencia({ demanda: "I-1", tipo: "mensagem_pr", ticket: 1 });
  banco
    .prepare("INSERT INTO arquivo_evidencia VALUES (?, 1, 'anexo', ?, 'text/plain', 1)")
    .run(idDaEvidencia, sha256DoAnexo);
  const daMensagem = { tipoDeArtefato: "mensagem_pr", ticket: "I-1.T1" };
  const leituraAteOFim = () =>
    artefatosDaEtapa(artefatosPorEtapa(banco, andamentos, PERIODO), "encerrar_rodada").mensagem_pr
      ?.taxaDeLeituraAteOFim;
  registrarEventoDoArtefato("abertura_de_artefato", "I-1", daMensagem);
  registrarEventoDoArtefato("fim_de_artefato", "I-1", daMensagem);
  assert.equal(leituraAteOFim(), 0);
  registrarEventoDoArtefato("fim_de_artefato", "I-1", { ...daMensagem, classe: "texto", anexo: sha256DoAnexo });
  assert.equal(leituraAteOFim(), 100);
});

test("o custo de escrita são os tokens do texto do agente pelo preço de saída do modelo que o escreveu", () => {
  const andamentos = gravarDemandasComTickets([
    { demanda: "I-1", ticket: 1, etapa: "planejar" },
    { demanda: "I-2", ticket: 1, etapa: "planejar" },
    { demanda: "I-3", ticket: 1, etapa: "planejar" },
    { demanda: "I-3", ticket: 2, etapa: "encerrar_demanda" },
  ]);
  const execucoes = [
    { id: "e-sonnet", demanda: "I-1", modelo: "claude-sonnet-5-5" },
    { id: "e-opus", demanda: "I-2", modelo: "claude-opus-5-5" },
    { id: "e-sem-preco", demanda: "I-3", modelo: "modelo-sem-preco" },
  ];
  for (const { id, demanda, modelo } of execucoes)
    banco.exec(`INSERT INTO trabalho_agentico VALUES ('s-${id}', 'ticket', '${demanda}.T1', '${demanda}', 'autonomo', 'conv');
      INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha, modelo_provedor, modelo_nome)
        VALUES ('${id}', 's-${id}', '${NO_PERIODO}', 0, 'anthropic', '${modelo}')`);
  for (const [modelo, usdPorMilhaoDeSaida] of [
    ["claude-sonnet-5-5", 10],
    ["claude-opus-5-5", 20],
  ] as const)
    banco.exec(`INSERT INTO preco_do_modelo (modelo_provedor, modelo_nome, usd_por_milhao_entrada, usd_por_milhao_saida,
        usd_por_milhao_cache_leitura, usd_por_milhao_cache_escrita, origem, vigente_de)
      VALUES ('anthropic', '${modelo}', 1, ${String(usdPorMilhaoDeSaida)}, 0, 0, 'pi', '${ANTES_DO_PERIODO}')`);
  const dadosComCaracteres = (caracteres: number) => `{"t":"${"a".repeat(caracteres - 8)}"}`;
  gravarEvidencia({
    demanda: "I-1",
    tipo: "plano",
    ticket: 1,
    dados: dadosComCaracteres(400),
    execucaoDoAutor: "e-sonnet",
  });
  gravarEvidencia({
    demanda: "I-2",
    tipo: "plano",
    ticket: 1,
    dados: dadosComCaracteres(800),
    execucaoDoAutor: "e-opus",
  });
  gravarEvidencia({
    demanda: "I-3",
    tipo: "plano",
    ticket: 1,
    dados: dadosComCaracteres(40),
    execucaoDoAutor: "e-sem-preco",
  });
  gravarEvidencia({ demanda: "I-3", tipo: "demonstracao_limpeza", ticket: 2, dados: dadosComCaracteres(4000) });

  const porEtapa = artefatosPorEtapa(banco, andamentos, PERIODO);

  const plano = artefatosDaEtapa(porEtapa, "planejar").plano;
  assert.partialDeepStrictEqual(plano, { gerados: 3, tokensEscritos: 310, escritosSemPreco: 1 });
  assert.ok(Math.abs((plano?.custoDeEscrita ?? 0) - 0.005) < 1e-12);
  assert.partialDeepStrictEqual(artefatosDaEtapa(porEtapa, "encerrar_demanda").demonstracao_limpeza, {
    produtor: "fabriquinha",
    gerados: 1,
    tokensEscritos: 0,
    custoDeEscrita: 0,
    escritosSemPreco: 0,
  });
});
