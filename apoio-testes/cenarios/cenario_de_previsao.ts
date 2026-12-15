/**
 * O cenário da previsão dos gates: um banco com três projetos e o histórico de tickets concluídos, cada um numa demanda
 * concluída própria, com o tempo de relógio e o tamanho que o teste escolhe.
 */
import type { DatabaseSync } from "node:sqlite";
import { CATALOGO_DE_ETAPAS, type EtapaTicket } from "../../src/modulos/ciclo_de_vida/etapas/publico.ts";
import { instanteAntes, instanteDepois } from "../../src/shared/nucleo/relogio.ts";
import { abrirBancoTemporario } from "../banco/banco_temporario.ts";
import { gravarAgregadoPronto, montarAgregadoDemanda, montarRodada, montarTicket } from "./cenarios_de_demanda.ts";

export const AGORA_DA_PREVISAO = "2026-12-13T12:00:00.000Z";
const MINUTO_MS = 60_000;
const DIA_MS = 24 * 3_600_000;

/** Um banco com os projetos `loja`, `site` e `novo` cadastrados. */
export function bancoDaPrevisao(): DatabaseSync {
  const { banco } = abrirBancoTemporario();
  for (const nome of ["loja", "site", "novo"])
    banco
      .prepare(
        "INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube) VALUES (?, ?, 'main', 'github', ?)",
      )
      .run(nome, `/repos/${nome}`, nome);
  return banco;
}

/**
 * O ticket concluído de uma Etapa que o histórico guarda: quanto levou e o tamanho da demanda dele. Com
 * `esperaNoGateEmMinutos`, a Etapa tem gate e a Decisão dele veio esse tempo depois do fim da última Tentativa.
 */
interface AmostraDoHistorico {
  projeto: string;
  etapa: string;
  minutos: number;
  esperaNoGateEmMinutos?: number;
  diasAtras?: number;
  arquivos?: number;
  rodadas?: number;
  criterios?: number;
}

let proximaDemandaDoHistorico = 1_000;

function gravarDecisaoDoGate(
  banco: DatabaseSync,
  demandaId: string,
  etapa: EtapaTicket,
  esperaEmMinutos: number,
): void {
  const fimDaTentativa = instanteAntes(AGORA_DA_PREVISAO, DIA_MS + 10 * MINUTO_MS);
  banco
    .prepare(
      "INSERT INTO tentativa (demanda_id, ticket_id, numero, inicio, fim, resultado_tipo) VALUES (?, 1, 1, ?, ?, 'sucesso')",
    )
    .run(demandaId, instanteAntes(fimDaTentativa, MINUTO_MS), fimDaTentativa);
  banco
    .prepare(
      "INSERT INTO decisao_ticket (demanda_id, ticket_id, decisao_id, gate, resultado, por_tipo, em) VALUES (?, 1, 1, ?, 'aprovado', 'auditor', ?)",
    )
    .run(
      demandaId,
      CATALOGO_DE_ETAPAS[etapa].gate?.nome ?? null,
      instanteDepois(fimDaTentativa, esperaEmMinutos * MINUTO_MS),
    );
}

/** Grava o ticket concluído numa demanda concluída nova; `criado_em` e `concluido_em` como o backfill os grava. */
export function gravarAmostraDoHistorico(banco: DatabaseSync, amostra: AmostraDoHistorico): string {
  const id = `I-${String(proximaDemandaDoHistorico++)}`;
  const {
    projeto,
    etapa,
    minutos,
    esperaNoGateEmMinutos,
    diasAtras = 1,
    arquivos = 1,
    rodadas = 1,
    criterios = 1,
  } = amostra;
  const rodadasDaDemanda = Array.from({ length: rodadas }, (_, i) => montarRodada(id, i + 1, "concluida"));
  const agregado = montarAgregadoDemanda(id, "concluida", {
    rodadas: rodadasDaDemanda,
    tickets: [montarTicket(id, 1, etapa, { estado: "concluido", rodada_id: 1 })],
    arquivos_previstos_demanda: Array.from({ length: arquivos }, (_, i) => ({
      demanda_id: id,
      caminho: `a${String(i)}.ts`,
    })),
    criterios_citados: Array.from({ length: criterios }, (_, i) => ({
      demanda_id: id,
      rodada_id: 1,
      criterio_id: `CA-${String(i + 1)}`,
    })),
  });
  gravarAgregadoPronto(banco, { ...agregado, demanda: { ...agregado.demanda, projeto } });
  const concluidoEm = instanteAntes(AGORA_DA_PREVISAO, diasAtras * DIA_MS);
  banco
    .prepare("UPDATE ticket_demanda SET criado_em = ?, concluido_em = ? WHERE demanda_id = ?")
    .run(instanteAntes(concluidoEm, minutos * MINUTO_MS), concluidoEm, id);
  if (esperaNoGateEmMinutos !== undefined) gravarDecisaoDoGate(banco, id, etapa as EtapaTicket, esperaNoGateEmMinutos);
  return id;
}
