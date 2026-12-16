import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgregadoDemanda, TicketDemanda } from "../../../processo/publico.ts";
import type { ContextoDoPrompt } from "./contexto_do_prompt.ts";
import {
  secaoDoDesenhoAprovado,
  secaoDoPlanoDaDemanda,
  secaoDoPlanoDaRodada,
  textoDoDesenhoAprovado,
} from "./secoes_do_plano.ts";

const AGORA = "2026-10-11T12:00:00.000Z";

const planoGravado = {
  demanda_id: "I-9",
  criterios: ["CA-1", "CA-2"],
  decisoes: [
    { decisao: "Usar índice parcial", motivo: "a busca filtra por estado", alternativas_descartadas: [] },
    { decisao: "Manter a API", motivo: "os clientes já a usam", alternativas_descartadas: ["v2"] },
  ],
  arquivos_previstos: ["src/a.ts"],
  rodadas: [
    {
      demanda_id: "I-9",
      rodada_id: 1,
      titulo: "Base",
      e2e: false,
      criterios: ["CA-1"],
      arquivos_previstos: ["src/a.ts"],
    },
  ],
  tickets: [
    { demanda_id: "I-9", ticket_id: 1, titulo: "T", descricao: "d", rodada_id: 1, arquivos_previstos: ["src/a.ts"] },
  ],
};

const rodada = (rodada_id: number, titulo: string) => ({
  demanda_id: "I-9",
  rodada_id,
  titulo,
  estado: "implementar",
});
const ticketDe = (ticket_id: number, rodada_id: number | undefined, titulo: string, etapa = "implementar") => ({
  demanda_id: "I-9",
  ticket_id,
  rodada_id,
  titulo,
  etapa,
  descricao: `DESCRICAO-LONGA-${titulo}`,
});

const agregado = (mudanca: Record<string, unknown> = {}) =>
  ({
    demanda: { id: "I-9" },
    tickets: [
      ticketDe(1, 1, "Base"),
      ticketDe(3, 2, "Índice"),
      ticketDe(4, 2, "Consulta"),
      ticketDe(5, 3, "Corretivo da revisão"),
      ticketDe(6, 2, "Revisão", "revisar_rodada"),
    ],
    decisoes: [],
    evidencias: [],
    rodadas: [rodada(1, "Base"), rodada(2, "Busca"), rodada(3, "Correção integral")],
    dependencias_rodada: [{ demanda_id: "I-9", rodada_id: 2, depende_rodada_id: 1 }],
    criterios_citados: [
      { demanda_id: "I-9", rodada_id: 1, criterio_id: "CA-3" },
      { demanda_id: "I-9", rodada_id: 2, criterio_id: "CA-1" },
      { demanda_id: "I-9", rodada_id: 2, criterio_id: "CA-2" },
    ],
    dependencias_ticket: [{ demanda_id: "I-9", ticket_id: 4, depende_ticket_id: 3 }],
    caminhos_ticket: [
      { demanda_id: "I-9", ticket_id: 3, caminho: "src/indice.ts" },
      { demanda_id: "I-9", ticket_id: 4, caminho: "src/consulta.ts" },
      { demanda_id: "I-9", ticket_id: 5, caminho: "src/extra.ts" },
    ],
    arquivos_previstos_rodada: [
      { demanda_id: "I-9", rodada_id: 2, caminho: "src/indice.ts" },
      { demanda_id: "I-9", rodada_id: 2, caminho: "src/consulta.ts" },
      { demanda_id: "I-9", rodada_id: 2, caminho: "src/extra.ts" },
      { demanda_id: "I-9", rodada_id: 3, caminho: "src/corretiva.ts" },
    ],
    versoes_plano: [
      {
        demanda_id: "I-9",
        numero: 1,
        origem: "aprovacao_do_planejamento",
        criada_em: AGORA,
        dados: planoGravado,
      },
    ],
    ...mudanca,
  }) as unknown as AgregadoDemanda;

const contexto = (ag: AgregadoDemanda, ticket: Partial<TicketDemanda> = { ticket_id: 4, rodada_id: 2 }) =>
  ({ ag, ticket, anexos: [] }) as unknown as ContextoDoPrompt;

test("o plano da rodada traz título, arquivos, dependência e os tickets sem descrição nem caminhos", () => {
  const texto = secaoDoPlanoDaRodada(contexto(agregado()));
  assert.match(texto, /^## Plano da rodada/);
  assert.match(texto, /### I-9\.R2, Busca/);
  assert.doesNotMatch(texto, /Critérios citados/);
  for (const arquivo of ["indice", "extra"]) assert.match(texto, new RegExp(`- \`src/${arquivo}\\.ts\``));
  assert.doesNotMatch(texto, /src\/consulta\.ts/);
  assert.match(texto, /- I-9\.R1, Base/);
  assert.match(texto, /- I-9\.T3, Índice\n {2}- Dependências: \(nenhuma\)/);
  assert.match(texto, /- I-9\.T4, Consulta\n {2}- Dependências: I-9\.T3/);
  assert.doesNotMatch(texto, /Caminhos/);
  assert.doesNotMatch(texto, /DESCRICAO-LONGA/);
  assert.doesNotMatch(texto, /I-9\.R3|I-9\.T5|Revisão/);
});

test("o plano traz as decisões com o motivo de cada uma", () => {
  const texto = secaoDoPlanoDaRodada(contexto(agregado()));
  assert.match(texto, /- Usar índice parcial \(motivo: a busca filtra por estado\)/);
  assert.match(texto, /- Manter a API \(motivo: os clientes já a usam\)/);
});

test("o plano da demanda lista todas as rodadas, a corretiva inclusive", () => {
  const texto = secaoDoPlanoDaDemanda(contexto(agregado(), { ticket_id: 9 }));
  assert.match(texto, /^## Plano da demanda/);
  for (const r of ["R1, Base", "R2, Busca", "R3, Correção integral"]) assert.match(texto, new RegExp(`### I-9\\.${r}`));
  assert.match(texto, /- I-9\.T5, Corretivo da revisão/);
  assert.match(texto, /- `src\/corretiva\.ts`/);
  assert.equal(texto.match(/Decisões do plano/g)?.length, 1);
});

test("o ticket corretivo aparece com o endereço da demanda e o arquivo acrescentado", () => {
  const texto = secaoDoPlanoDaRodada(contexto(agregado(), { ticket_id: 5, rodada_id: 3 }));
  assert.match(texto, /- I-9\.T5, Corretivo da revisão/);
  assert.match(texto, /- `src\/corretiva\.ts`/);
});

test("sem plano aprovado, as peças do plano somem", () => {
  const c = contexto(agregado({ versoes_plano: [] }));
  assert.equal(secaoDoPlanoDaRodada(c), "");
  assert.equal(secaoDoPlanoDaDemanda(c), "");
});

test("o ticket sem rodada não tem plano da rodada", () => {
  assert.equal(secaoDoPlanoDaRodada(contexto(agregado(), { ticket_id: 9 })), "");
});

test("o ticket sem título aparece como sem título e sem decisões o plano diz nenhuma", () => {
  const ag = agregado({
    tickets: [{ ...ticketDe(3, 2, "x"), titulo: undefined }],
    versoes_plano: [
      {
        demanda_id: "I-9",
        numero: 1,
        origem: "aprovacao_do_planejamento",
        criada_em: AGORA,
        dados: { ...planoGravado, decisoes: [] },
      },
    ],
  });
  const texto = secaoDoPlanoDaRodada(contexto(ag));
  assert.match(texto, /- I-9\.T3, sem título/);
  assert.match(texto, /Decisões do plano:\n\n\(nenhuma\)/);
});

const evidenciaDoDesenho = {
  demanda_id: "I-9",
  tipo: "desenho_solucao",
  em: AGORA,
  dados: {
    resumo: "Um índice parcial.",
    arquivosPrevistos: [{ caminho: "src/a.ts", acao: "criar", motivo: "novo" }],
    foraDeEscopo: ["Mudar a API", "Migrar dados"],
  },
};
const anexoDoDesenho = { nome: "desenho.html", caminho: "/saida/desenho.html", tipo: "desenho_solucao" };

test("o desenho traz resumo, fora de escopo e o HTML, sem os arquivos previstos", () => {
  const c = { ...contexto(agregado({ evidencias: [evidenciaDoDesenho] })), anexos: [anexoDoDesenho] };
  const texto = secaoDoDesenhoAprovado(c);
  assert.match(texto, /^## Desenho aprovado\n\nUm índice parcial\./);
  assert.match(texto, /- Mudar a API\n- Migrar dados/);
  assert.match(texto, /`desenho\.html`: `\/saida\/desenho\.html`/);
  assert.doesNotMatch(texto, /Arquivos previstos|src\/a\.ts/);
});

test("sem a evidência do desenho, a peça some", () => {
  assert.equal(secaoDoDesenhoAprovado(contexto(agregado())), "");
});

test("o desenho com arquivos previstos os lista e, sem fora de escopo, diz nada", () => {
  const dados = { ...evidenciaDoDesenho.dados, foraDeEscopo: [] };
  const c = { ...contexto(agregado({ evidencias: [{ ...evidenciaDoDesenho, dados }] })), anexos: [anexoDoDesenho] };
  const texto = textoDoDesenhoAprovado(c, { comArquivosPrevistos: true });
  assert.match(texto, /Arquivos previstos:\n\n- `src\/a\.ts` \(criar\): novo/);
  assert.match(texto, /Fora de escopo:\n\n\(nada\)/);
});

test("sem a versão de aprovação, o plano não tem decisões; a dependência sem rodada vai só com o endereço", () => {
  const ag = agregado({
    versoes_plano: [{ demanda_id: "I-9", numero: 2, origem: "correcao", criada_em: AGORA, dados: {} }],
    dependencias_rodada: [{ demanda_id: "I-9", rodada_id: 2, depende_rodada_id: 7 }],
  });
  const texto = secaoDoPlanoDaRodada(contexto(ag));
  assert.match(texto, /Decisões do plano:\n\n\(nenhuma\)/);
  assert.match(texto, /Rodadas de que depende:\n\n- I-9\.R7\n/);
});
