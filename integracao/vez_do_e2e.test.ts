import assert from "node:assert/strict";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { despachoDasEtapas, Endereco, executarAgora } from "../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { liberacaoDasDemandas } from "../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import { modulosDoCicloDeTeste } from "../apoio-testes/falsos/ambiente_falso.ts";
import { montarCicloDeVidaDoBanco, montarDemandasDoBanco } from "../src/server/system/banco_da_fabriquinha.ts";
import { consultarDemanda } from "../src/server/system/api/demandas/leituras/demanda.ts";
import { relogioDoSistema } from "../src/shared/nucleo/relogio.ts";
import { abrirPortao, agente, demandaEmExecucao, pi, statusDe, ticketDe, verificacoes } from "./apoio-execucao.ts";
import { adicionarProjeto, base, type Cenario, criarCenario, esperar } from "./apoio.ts";
import { ghFalso } from "./falsos.ts";

ghFalso(base);

const registroDoE2E = join(base, "vez-do-e2e.log");
const eventosDoE2E = () => readFileSync(registroDoE2E, "utf8").split("\n").filter(Boolean);
const registrarEventoDoE2E = (evento: string): void => {
  appendFileSync(registroDoE2E, `${evento}\n`);
};
const esperarEventoDoE2E = (evento: string) =>
  esperar(() => eventosDoE2E().includes(evento), `o evento ${evento} do e2e`);

type TicketDoCenario = ReturnType<typeof ticketDe>;

async function demandaComUmTicket(c: Cenario): Promise<{ id: string; ref: TicketDoCenario }> {
  const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
  return { id, ref: ticketDe(c, id, 1) };
}

async function cenarioComDuasDemandas(t: Parameters<typeof criarCenario>[0], projetoDaSegunda?: string) {
  const c = criarCenario(t);
  writeFileSync(registroDoE2E, "");
  const primeira = await demandaComUmTicket(c);
  const cenarioDaSegunda =
    projetoDaSegunda === undefined ? c : { ...c, projeto: projetoDaSegunda, ...adicionarProjeto(c, projetoDaSegunda) };
  const segunda = await demandaComUmTicket(cenarioDaSegunda);
  abrirPortao();
  pi.roteirizar([{ agente }, { agente }]);
  return { c, primeira, segunda };
}

function despachoQueRodaOE2E(rotulo: string, e2ePassa: () => Promise<boolean>) {
  return despachoDasEtapas({
    implementacao: {
      coletarVerificacoes: async ({ ocuparVezDoE2E }) => {
        const passou = await ocuparVezDoE2E(async () => {
          registrarEventoDoE2E(`${rotulo}:inicio`);
          const resultado = await e2ePassa();
          registrarEventoDoE2E(`${rotulo}:fim`);
          return resultado;
        });
        return verificacoes(passou);
      },
    },
  });
}

const executarTicket = (c: Cenario, ref: TicketDoCenario, despacho: ReturnType<typeof despachoQueRodaOE2E>) =>
  executarAgora(modulosDoCicloDeTeste(c.banco), ref, c.config, despacho, liberacaoDasDemandas(c.banco));

const quemOcupaAVezDe = (c: Cenario, id: string): string | undefined =>
  consultarDemanda(
    c.banco,
    montarCicloDeVidaDoBanco(c.banco),
    montarDemandasDoBanco(c.banco),
    id,
    relogioDoSistema,
  ).tickets.find((ticket) => ticket.aguardando_e2e !== undefined)?.aguardando_e2e;

const e2eTerminaQuando = () => {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  return { promise: () => promise, terminar: resolve };
};
const e2ePassaNaHora = () => Promise.resolve(true);

test("CA-1 e CA-3: no mesmo projeto o e2e da segunda demanda só começa depois do fim do e2e da primeira, e a página dela mostra quem ocupa a vez", async (t) => {
  const { c, primeira, segunda } = await cenarioComDuasDemandas(t);
  const e2eDaPrimeira = e2eTerminaQuando();

  const verificacaoDaPrimeira = executarTicket(c, primeira.ref, despachoQueRodaOE2E("A", e2eDaPrimeira.promise));
  await esperarEventoDoE2E("A:inicio");
  const verificacaoDaSegunda = executarTicket(c, segunda.ref, despachoQueRodaOE2E("B", e2ePassaNaHora));
  await esperar(() => quemOcupaAVezDe(c, segunda.id) !== undefined, "a página da segunda demanda mostrar a espera");

  assert.equal(quemOcupaAVezDe(c, segunda.id), Endereco.doTicket(primeira.id, primeira.ref.ticket_id).toString());
  assert.equal(quemOcupaAVezDe(c, primeira.id), undefined);
  assert.deepEqual(eventosDoE2E(), ["A:inicio"]);

  e2eDaPrimeira.terminar(true);
  await Promise.all([verificacaoDaPrimeira, verificacaoDaSegunda]);
  assert.deepEqual(eventosDoE2E(), ["A:inicio", "A:fim", "B:inicio", "B:fim"]);
  assert.equal(statusDe(c, primeira.ref), "concluido");
  assert.equal(statusDe(c, segunda.ref), "concluido");
  assert.equal(quemOcupaAVezDe(c, segunda.id), undefined);
});

test("CA-2: em projetos diferentes os e2e rodam sobrepostos, sem um esperar o outro", async (t) => {
  const { c, primeira, segunda } = await cenarioComDuasDemandas(t, "outra");
  const e2eDaPrimeira = e2eTerminaQuando();

  const verificacaoDaPrimeira = executarTicket(c, primeira.ref, despachoQueRodaOE2E("A", e2eDaPrimeira.promise));
  await esperarEventoDoE2E("A:inicio");
  const verificacaoDaSegunda = executarTicket(c, segunda.ref, despachoQueRodaOE2E("B", e2ePassaNaHora));
  await esperarEventoDoE2E("B:fim");

  assert.deepEqual(eventosDoE2E(), ["A:inicio", "B:inicio", "B:fim"]);
  e2eDaPrimeira.terminar(true);
  await Promise.all([verificacaoDaPrimeira, verificacaoDaSegunda]);
  assert.equal(statusDe(c, primeira.ref), "concluido");
  assert.equal(statusDe(c, segunda.ref), "concluido");
});

test("CA-7: o e2e que falha libera a vez, e o e2e da demanda que esperava começa", async (t) => {
  const { c, primeira, segunda } = await cenarioComDuasDemandas(t);
  const e2eDaPrimeira = e2eTerminaQuando();

  const verificacaoDaPrimeira = executarTicket(c, primeira.ref, despachoQueRodaOE2E("A", e2eDaPrimeira.promise));
  await esperarEventoDoE2E("A:inicio");
  const verificacaoDaSegunda = executarTicket(c, segunda.ref, despachoQueRodaOE2E("B", e2ePassaNaHora));
  await esperar(() => quemOcupaAVezDe(c, segunda.id) !== undefined, "a página da segunda demanda mostrar a espera");

  e2eDaPrimeira.terminar(false);
  await Promise.all([verificacaoDaPrimeira, verificacaoDaSegunda]);
  assert.deepEqual(eventosDoE2E(), ["A:inicio", "A:fim", "B:inicio", "B:fim"]);
  assert.equal(statusDe(c, primeira.ref), "aberto");
  assert.equal(statusDe(c, segunda.ref), "concluido");
});
