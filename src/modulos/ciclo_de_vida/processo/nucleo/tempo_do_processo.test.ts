import assert from "node:assert/strict";
import { test } from "node:test";
import { Endereco } from "../../etapas/publico.ts";
import { AgregadoDemanda } from "../publico.ts";
import { tempoDoProcesso } from "./tempo_do_processo.ts";

const MINUTO = 60_000;
const instante = (hora: string): string => `2026-01-01T${hora}:00.000Z`;
const ticket = (ticket_id: number, etapa: string, estado: string, rodada_id?: number) => ({
  demanda_id: "I-1",
  ticket_id,
  etapa,
  estado,
  estado_alterado_em: instante("08:00"),
  criado_por: { tipo: "fabriquinha" },
  ...(rodada_id !== undefined && { rodada_id }),
});
const rodada = (rodada_id: number) => ({
  demanda_id: "I-1",
  rodada_id,
  titulo: "r",
  estado: "implementar",
  estado_alterado_em: instante("08:00"),
  e2e: false,
  branch: `fabriquinha/I-1-${String(rodada_id)}`,
});
const tentativa = (ticket_id: number, numero: number, inicio: string, fim?: string) => ({
  ticket: Endereco.doTicket("I-1", ticket_id),
  numero,
  inicio: instante(inicio),
  ...(fim !== undefined && { fim: instante(fim) }),
});
const montar = (extra: Record<string, unknown>) =>
  AgregadoDemanda.parse({
    demanda: {
      id: "I-1",
      projeto: "p",
      titulo: "t",
      tipo: "funcionalidade",
      descricao: "d",
      estado: "em_execucao",
      estado_alterado_em: instante("08:00"),
      criada_por: { tipo: "externo", ferramenta: "f", sessao: "s" },
      enviada: true,
      branch: "fabriquinha/I-1",
    },
    decisoes: [],
    evidencias: [],
    tickets: [],
    ...extra,
  });

test("o ticket vai do início da primeira Tentativa ao fim da última, com a espera entre elas (CA-1, CA-2)", () => {
  const { tickets } = tempoDoProcesso(
    montar({
      tickets: [ticket(1, "implementar", "concluido"), ticket(2, "implementar", "concluido")],
      tentativas: [
        tentativa(1, 1, "19:47", "20:53"),
        tentativa(2, 1, "19:47", "19:55"),
        tentativa(2, 2, "20:49", "20:53"),
      ],
    }),
  );
  assert.deepEqual(tickets.get(1), { inicio: instante("19:47"), fim: instante("20:53") });
  assert.deepEqual(tickets.get(2), { inicio: instante("19:47"), fim: instante("20:53") });
});

test("ticket que falhou ou foi cancelado tem fim; ticket terminal com a última Tentativa sem fim mostra só o início (CA-3)", () => {
  const { tickets } = tempoDoProcesso(
    montar({
      tickets: [
        ticket(1, "implementar", "falhou"),
        ticket(2, "implementar", "cancelado"),
        ticket(3, "implementar", "falhou"),
      ],
      tentativas: [tentativa(1, 1, "10:00", "10:12"), tentativa(2, 1, "10:00", "10:03"), tentativa(3, 1, "10:00")],
    }),
  );
  assert.deepEqual(tickets.get(1), { inicio: instante("10:00"), fim: instante("10:12") });
  assert.deepEqual(tickets.get(2), { inicio: instante("10:00"), fim: instante("10:03") });
  assert.deepEqual(tickets.get(3), { inicio: instante("10:00") });
});

test("ticket não terminal com Tentativa conta como em andamento, mesmo com a Tentativa encerrada; sem Tentativa não tem tempo (CA-4, CA-5)", () => {
  const { tickets } = tempoDoProcesso(
    montar({
      tickets: [
        ticket(1, "implementar", "em_execucao"),
        ticket(2, "implementar", "aberto"),
        ticket(3, "implementar", "aberto"),
      ],
      tentativas: [tentativa(1, 1, "19:47"), tentativa(2, 1, "10:00", "10:05")],
    }),
  );
  assert.deepEqual(tickets.get(1), { inicio: instante("19:47") });
  assert.deepEqual(tickets.get(2), { inicio: instante("10:00") });
  assert.equal(tickets.has(3), false);
});

test("a rodada vai do menor início ao maior fim dos tickets dela, e fica sem fim se um ticket com Tentativa não terminou (CA-6, CA-7, CA-8)", () => {
  const { rodadas } = tempoDoProcesso(
    montar({
      rodadas: [rodada(1), rodada(2), rodada(3), rodada(4)],
      tickets: [
        ticket(1, "implementar", "concluido", 1),
        ticket(2, "revisar_rodada", "concluido", 1),
        ticket(3, "implementar", "concluido", 2),
        ticket(4, "implementar", "em_execucao", 2),
        ticket(5, "implementar", "aberto", 3),
        ticket(6, "implementar", "concluido"),
      ],
      tentativas: [
        tentativa(1, 1, "09:00", "09:40"),
        tentativa(2, 1, "09:50", "10:30"),
        tentativa(3, 1, "09:10", "09:30"),
        tentativa(4, 1, "09:00"),
        tentativa(6, 1, "07:00", "11:00"),
      ],
    }),
  );
  assert.deepEqual(rodadas.get(1), { inicio: instante("09:00"), fim: instante("10:30") });
  assert.deepEqual(rodadas.get(2), { inicio: instante("09:00") });
  assert.equal(rodadas.has(3), false);
  assert.equal(rodadas.has(4), false);
});

test("a rodada compara os instantes pelo momento, não pelo texto", () => {
  const inicioEmOutroFuso = "2026-01-01T12:00:00.000+03:00";
  const { rodadas } = tempoDoProcesso(
    montar({
      rodadas: [rodada(1)],
      tickets: [ticket(1, "implementar", "concluido", 1), ticket(2, "implementar", "concluido", 1)],
      tentativas: [
        { ...tentativa(1, 1, "10:00", "10:30"), inicio: inicioEmOutroFuso, fim: "2026-01-01T12:30:00.000+03:00" },
        tentativa(2, 1, "09:30", "10:00"),
      ],
    }),
  );
  assert.deepEqual(rodadas.get(1), { inicio: inicioEmOutroFuso, fim: instante("10:00") });
});

test("a etapa soma só os tickets terminados, na ordem das Etapas, e some sem nenhum (CA-9, CA-10, CA-11, CA-12)", () => {
  const { porEtapa } = tempoDoProcesso(
    montar({
      tickets: [
        ticket(1, "implementar", "concluido"),
        ticket(2, "implementar", "concluido"),
        ticket(3, "planejar", "concluido"),
        ticket(4, "implementar", "em_execucao"),
        ticket(5, "revisar_demanda", "aberto"),
        ticket(6, "entender_e_desenhar", "concluido"),
      ],
      tentativas: [
        tentativa(1, 1, "10:00", "10:10"),
        tentativa(2, 1, "10:00", "10:20"),
        tentativa(3, 1, "09:00", "09:05"),
        tentativa(4, 1, "10:30"),
      ],
    }),
  );
  assert.deepEqual(porEtapa, [
    { etapa: "planejar", duracao_ms: 5 * MINUTO },
    { etapa: "implementar", duracao_ms: 30 * MINUTO },
  ]);
  assert.deepEqual(tempoDoProcesso(montar({ tickets: [ticket(1, "implementar", "em_execucao")] })).porEtapa, []);
});
