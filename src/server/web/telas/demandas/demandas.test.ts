import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { BoardDeDemandas, PendenciaDoInicio } from "../../../system/api/contrato/demanda.ts";
import { quadro } from "./demandas.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));

type DemandaDoBoard = BoardDeDemandas["demandas"][number];

const ACAO_DO_TIPO: Record<PendenciaDoInicio["tipo"], PendenciaDoInicio["acao_esperada"]> = {
  gate_humano: "decidir_gate",
  item_bloqueado: "reabrir_com_instrucao",
  retomada_automatica: "reabrir_com_instrucao",
  dialogo_do_agente: "responder",
  revisao_parada: "reabrir_com_instrucao",
  acao_externa: "integrar_na_plataforma",
  resposta_a_comentario: "responder",
  despacho_parado: "executar",
};

/** Uma Pendência como o servidor a manda; o `motivo` é o texto pronto. */
const pendencia = (
  tipo: PendenciaDoInicio["tipo"],
  item: string,
  motivo = "motivo",
  fase: PendenciaDoInicio["fase"] = "desenvolvimento",
): PendenciaDoInicio => ({
  tipo,
  item,
  motivo,
  acao_esperada: ACAO_DO_TIPO[tipo],
  fase,
  desde: "2026-11-05T10:00:00.000Z",
  demanda: item.split(".")[0] ?? item,
  projeto: "loja",
  titulo: "t",
  destrava: 0,
});

const demanda = (id: string, resto: Partial<DemandaDoBoard> = {}): DemandaDoBoard => ({
  id,
  projeto: "loja",
  titulo: `Demanda ${id}`,
  estado: "em_execucao",
  terminal: false,
  rodadas: [],
  bloqueios: [],
  pendencias: [],
  tickets: { executados: 0, por_fazer: 0 },
  custo: { conhecido: 0 },
  ...resto,
});

test("sem trabalho nem demandas, o quadro diz que não há nada em vez de ficar vazio (CA-7)", () => {
  const html = quadro({ demandas: [], trabalho: [] });
  assert.match(html, /Não há trabalho em andamento\./);
  assert.match(html, /Nenhuma demanda em andamento\./);
});

test("o trabalho ativo traz o ticket, a etapa, a rodada, quando há, e se é o pi ou o sistema que roda (CA-6)", () => {
  const html = quadro({
    demandas: [],
    trabalho: [
      { ref: "I-206.T3", etapa: "implementar", rodada: "I-206.R2", pi_ativo: true },
      { ref: "I-206.T5", etapa: "planejar" },
    ],
  });
  assert.match(
    html,
    /I-206\.T3<\/span> Implementação · rodada <span class="id">I-206\.R2<\/span> <span class="pill pill-rodando">Sessão pi ativa<\/span><\/li>/,
  );
  assert.match(
    html,
    /I-206\.T5<\/span> Planejamento <span class="pill pill-rodando sem-pulso">Em execução \(sistema\)<\/span><\/li>/,
  );
});

test("o cartão traz o título, o estado, as rodadas e o link do PR só na rodada que tem PR (CA-1, CA-2)", () => {
  const html = quadro({
    demandas: [
      demanda("I-206", {
        pendencias: [pendencia("gate_humano", "I-206.R1")],
        rodadas: [
          { ref: "I-206.R1", estado: "gate_pr", pr: { id: "7", url: "https://pr/7?a=1&b=2" } },
          { ref: "I-206.R2", estado: "implementar" },
        ],
      }),
    ],
    trabalho: [],
  });
  assert.match(html, /Demanda I-206<\/h3>/);
  assert.match(html, /Execução/);
  assert.match(
    html,
    /I-206\.R1<\/span> <span class="pill pill-aguarda">Aprovação do PR<\/span> <a [^>]*href="https:\/\/pr\/7\?a=1&#38;b=2" target="_blank" rel="noopener">/,
  );
  assert.match(html, /I-206\.R2<\/span> <span class="pill pill-rodando">Desenvolvimento<\/span><\/li>/);
  assert.equal(html.match(/target="_blank"/g)?.length, 1);
  assert.match(html, /aguarda você · gate · I-206\.R1/);
  assert.match(html, /href="\/demandas\/I-206">abrir a demanda →/);
});

test("as marcas: uma por Pendência, do tipo e do item, e a dependência à parte, com título e estado (CA-3 a CA-5)", () => {
  const html = quadro({
    demandas: [
      demanda("I-206"),
      demanda("I-207", {
        pendencias: [pendencia("item_bloqueado", "I-207.T1")],
        bloqueios: [
          { demanda_id: "I-206", estado: "em_execucao" },
          { demanda_id: "I-300", estado: "planejar" },
        ],
      }),
      demanda("I-208", {
        estado: "gate_demanda",
        pendencias: [pendencia("gate_humano", "I-208", "motivo", "planejamento")],
      }),
      demanda("I-209", {
        estado: "encerrar_demanda",
        pendencias: [pendencia("acao_externa", "I-209", "motivo", "encerramento")],
      }),
    ],
    trabalho: [],
  });
  assert.match(html, /pill-vermelha">aguarda você · bloqueado · I-207\.T1/);
  assert.match(html, /bloqueada por I-206 · Demanda I-206 · Execução/);
  assert.match(html, /bloqueada por I-300 · Planejamento</);
  assert.match(html, /pill-verde">aguarda você · gate · I-208/);
  assert.match(html, /pill-vermelha">aguarda você · ação externa · I-209/);
  assert.equal(html.match(/class="cartao dm-cartao aguarda"/g)?.length, 3);
  assert.doesNotMatch(html, /aguarda você · [^<]*I-300/);
});

test("o texto do servidor é escapado", () => {
  const html = quadro({ demandas: [demanda("I-1", { titulo: "<img onerror=x>" })], trabalho: [] });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&#60;img onerror=x&#62;/);
});

test("o quadro só linka o PR da rodada quando a URL é http(s)", () => {
  const d = (url: string) => ({
    ...demanda("I-206"),
    rodadas: [{ ref: "I-206.R1", estado: "gate_pr" as const, pr: { id: "7", url } }],
  });
  assert.match(quadro({ demandas: [d("https://x/7")], trabalho: [] }), /href="https:\/\/x\/7"/);
  assert.doesNotMatch(quadro({ demandas: [d("javascript:x")], trabalho: [] }), /javascript/);
});

test("o cartão de demanda cancelada não diz que aguarda a decisão do Auditor", () => {
  const html = quadro({
    demandas: [
      demanda("I-206", { estado: "cancelada", terminal: true, rodadas: [{ ref: "I-206.R1", estado: "gate_pr" }] }),
    ],
    trabalho: [],
  });
  assert.doesNotMatch(html, /aguarda você/);
});
