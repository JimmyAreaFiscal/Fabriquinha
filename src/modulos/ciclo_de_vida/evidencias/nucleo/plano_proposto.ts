import { z } from "zod";
import {
  CaminhoPrevisto,
  ConfiguracaoAgente,
  CriterioId,
  RodadaRef,
  TicketIdentidade,
  TicketRef,
} from "../../etapas/publico.ts";
import { DemandaId } from "../../../../shared/nucleo/demanda/demanda_id.ts";
import { GrafoDeDependencias } from "../../../../shared/nucleo/demanda/grafo_de_dependencias.ts";
import { Markdown, Motivo, Titulo } from "../../../../shared/nucleo/primitivos.ts";

export const ArquivosPrevistos = CaminhoPrevisto.array().default([]);

export const RodadaDoPlano = RodadaRef.extend({
  titulo: Titulo,
  e2e: z.boolean(),
  criterios: z.array(CriterioId).default([]),
  depende: z.array(RodadaRef).default([]),
  arquivos_previstos: ArquivosPrevistos,
});
const DecisaoDoPlano = z.object({
  decisao: Motivo,
  motivo: Motivo,
  alternativas_descartadas: z.array(Motivo),
});
export const TicketDoPlano = TicketIdentidade.extend({
  titulo: Titulo,
  descricao: Markdown,
  arquivos_previstos: ArquivosPrevistos,
  depende: z.array(TicketRef).default([]),
  configuracao_agente: ConfiguracaoAgente.optional(),
});

/**
 * Plano flat de uma demanda: `criterios` são os `CA-n` da demanda; cada rodada e ticket carrega o seu `demanda_id`.
 * Os arquivos previstos existem nos três níveis, com Ticket ⊆ Rodada ⊆ Demanda (CONCEITOS.md §10).
 */
const DadosDoPlano = z.object({
  demanda_id: DemandaId,
  criterios: z.array(CriterioId),
  decisoes: z.array(
    DecisaoDoPlano,
    "o plano precisa do campo decisoes (lista de decisao, motivo e alternativas_descartadas; pode ser vazia)",
  ),
  arquivos_previstos: ArquivosPrevistos,
  rodadas: z.array(RodadaDoPlano),
  tickets: z.array(TicketDoPlano),
});
type DadosDoPlano = z.infer<typeof DadosDoPlano>;

/** Estrutura do plano: identidades, vínculos e dependências coerentes. */
const exigirEstruturaDoPlano = (plano: DadosDoPlano, ctx: z.core.$RefinementCtx): void => {
  const erro = (message: string) => {
    ctx.addIssue({ code: "custom", message });
  };
  const { demanda_id: demanda } = plano;
  const rodadas = new Set<number>();
  for (const r of plano.rodadas) {
    if (r.demanda_id !== demanda) erro(`a rodada ${String(r.rodada_id)} é de outra demanda (${r.demanda_id})`);
    if (rodadas.has(r.rodada_id)) erro(`a rodada ${String(r.rodada_id)} se repete`);
    rodadas.add(r.rodada_id);
  }
  for (const r of plano.rodadas) {
    for (const c of r.criterios) {
      if (!plano.criterios.includes(c)) erro(`a rodada ${String(r.rodada_id)} cita o ${c}, que a demanda não tem`);
    }
    for (const d of r.depende) {
      if (d.demanda_id !== demanda)
        erro(`a rodada ${String(r.rodada_id)} depende de rodada de outra demanda (${d.demanda_id})`);
      else if (d.rodada_id === r.rodada_id) erro(`a rodada ${String(r.rodada_id)} não pode depender de si mesma`);
      else if (!rodadas.has(d.rodada_id))
        erro(`a rodada ${String(r.rodada_id)} depende da rodada ${String(d.rodada_id)}, que não existe`);
    }
  }
  const cicloDeRodadas = new GrafoDeDependencias(
    plano.rodadas.flatMap((r) => r.depende.map((d): [number, number] => [r.rodada_id, d.rodada_id])),
    "as rodadas",
  ).descreverCiclo();
  if (cicloDeRodadas) erro(cicloDeRodadas);

  const tickets = new Map<number, number | undefined>();
  for (const t of plano.tickets) {
    if (t.demanda_id !== demanda) erro(`o ticket ${String(t.ticket_id)} é de outra demanda (${t.demanda_id})`);
    if (tickets.has(t.ticket_id)) erro(`o ticket ${String(t.ticket_id)} se repete`);
    if (new Set(t.arquivos_previstos).size !== t.arquivos_previstos.length)
      erro(`o ticket ${String(t.ticket_id)} repete caminho`);
    if (t.rodada_id !== undefined && !rodadas.has(t.rodada_id))
      erro(`o ticket ${String(t.ticket_id)} está na rodada ${String(t.rodada_id)}, que não existe`);
    tickets.set(t.ticket_id, t.rodada_id);
  }
  for (const r of plano.rodadas) {
    if (!plano.tickets.some((t) => t.rodada_id === r.rodada_id))
      erro(`a rodada ${String(r.rodada_id)} não tem ticket de implementação`);
  }
  for (const t of plano.tickets) {
    for (const d of t.depende) {
      const alvo = tickets.get(d.ticket_id);
      const nome = `o ticket ${String(t.ticket_id)} depende do ${String(d.ticket_id)}`;
      if (d.demanda_id !== demanda) erro(`${nome}, de outra demanda (${d.demanda_id})`);
      else if (d.ticket_id === t.ticket_id) erro(`o ticket ${String(t.ticket_id)} não pode depender de si mesmo`);
      else if (!tickets.has(d.ticket_id)) erro(`${nome}, que não existe`);
      else if (t.rodada_id === undefined || alvo === undefined)
        erro(`${nome}: ticket sem rodada não participa de dependência`);
      else if (t.rodada_id !== alvo) erro(`${nome}, de outra rodada`);
    }
  }
  const cicloDeTickets = new GrafoDeDependencias(
    plano.tickets.flatMap((t) => t.depende.map((d): [number, number] => [t.ticket_id, d.ticket_id])),
    "os tickets",
  ).descreverCiclo();
  if (cicloDeTickets) erro(cicloDeTickets);
};

/** Ticket ⊆ Rodada ⊆ Demanda: o motivo cita o arquivo e o nível que não o prevê. */
const exigirInclusaoDosArquivos = (plano: DadosDoPlano, ctx: z.core.$RefinementCtx): void => {
  const erro = (message: string) => {
    ctx.addIssue({ code: "custom", message });
  };
  const rodadas = new Map(plano.rodadas.map((r) => [r.rodada_id, r.arquivos_previstos]));
  for (const t of plano.tickets) {
    const daRodada = t.rodada_id === undefined ? undefined : rodadas.get(t.rodada_id);
    if (daRodada === undefined) continue;
    for (const arquivo of t.arquivos_previstos.filter((a) => !daRodada.includes(a))) {
      erro(
        `o arquivo ${arquivo} do ticket ${String(t.ticket_id)} não está nos arquivos previstos da rodada ${String(t.rodada_id)}`,
      );
    }
  }
  for (const r of plano.rodadas) {
    for (const arquivo of r.arquivos_previstos.filter((a) => !plano.arquivos_previstos.includes(a))) {
      erro(
        `o arquivo ${arquivo} da rodada ${String(r.rodada_id)} não está nos arquivos previstos da demanda ${plano.demanda_id}`,
      );
    }
  }
};

export const PlanoProposto = DadosDoPlano.superRefine(exigirEstruturaDoPlano).superRefine(exigirInclusaoDosArquivos);
export type PlanoProposto = z.infer<typeof PlanoProposto>;
