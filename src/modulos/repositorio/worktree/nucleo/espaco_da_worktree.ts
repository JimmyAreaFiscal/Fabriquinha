import { resolve } from "node:path";
import { z } from "zod";
import { Id, Slug } from "../../../../shared/nucleo/primitivos.ts";
import type { ProjetoDoRepositorio } from "../../git/publico.ts";
import { PullRequest, prDoEspaco } from "../../pull_request/publico.ts";
import { branchDemanda, branchRodada } from "./nome_do_espaco.ts";
import { DemandaId } from "../../../../shared/nucleo/demanda/demanda_id.ts";

/** @testes tipo que o teste usa para conferir o resultado */
export const EspacoDeTrabalho = z.object({
  dono: z.object({ demanda_id: DemandaId, rodada_id: Id.optional() }),
  branch: z.string().min(1),
  base: z.string().min(1),
  pasta: z.string().min(1),
  pr: PullRequest.optional(),
});

export type EspacoDeTrabalho = z.infer<typeof EspacoDeTrabalho>;

/** A pasta das worktrees da demanda: a do Espaço da demanda e as das rodadas dela moram dentro. */
export const pastaDaDemanda = (raiz: string, projeto: string, demanda: string): string =>
  resolve(raiz, "worktrees", Slug.parse(projeto), DemandaId.parse(demanda));

/** O Espaço da demanda: parte da base do projeto ou, com `branchDePartida`, da branch da predecessora liberadora. */
export function espacoDaDemanda(
  projeto: Pick<ProjetoDoRepositorio, "nome" | "branch_base">,
  demanda: string,
  raiz: string,
  branchDePartida?: string,
): EspacoDeTrabalho {
  return {
    dono: { demanda_id: demanda },
    branch: branchDemanda(demanda),
    base: branchDePartida ?? projeto.branch_base,
    pasta: resolve(pastaDaDemanda(raiz, projeto.nome, demanda), "demanda"),
  };
}

/** @testes o teste exercita direto; a produção a usa só dentro do módulo */
export function espacoDaRodada(
  projeto: Pick<ProjetoDoRepositorio, "nome">,
  demanda: string,
  rodada: number,
  raiz: string,
): EspacoDeTrabalho {
  return {
    dono: { demanda_id: demanda, rodada_id: rodada },
    branch: branchRodada(demanda, rodada),
    base: branchDemanda(demanda),
    pasta: resolve(pastaDaDemanda(raiz, projeto.nome, demanda), "rodadas", String(rodada)),
  };
}

/** A única regra da pasta do ticket; os casos de uso a chamam em vez de escolher entre a demanda e a rodada. */
export function espacoDoTicket(
  ag: { demanda: { id: string } } & Parameters<typeof prDoEspaco>[0],
  ticket: { rodada_id?: number | undefined },
  projeto: Pick<ProjetoDoRepositorio, "nome" | "branch_base">,
  raiz: string,
): EspacoDeTrabalho {
  const espaco =
    ticket.rodada_id === undefined
      ? espacoDaDemanda(projeto, ag.demanda.id, raiz)
      : espacoDaRodada(projeto, ag.demanda.id, ticket.rodada_id, raiz);
  const pr = prDoEspaco(ag, ticket.rodada_id);
  return pr ? { ...espaco, pr } : espaco;
}
