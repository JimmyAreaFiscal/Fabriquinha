import { PRIMEIRA_ETAPA_DA_RODADA, type TicketDemanda } from "../../../processo/publico.ts";
import { formatarTicketRef } from "../../../etapas/publico.ts";
import type { Commit, EspacoDeTrabalho, RepositorioDoProjeto } from "../../../../repositorio/publico.ts";
import type { ConfiguracaoDoModelo, Persona } from "../../../../sessoes/publico.ts";
import type { ProjetoConduzido } from "../projetos_cadastrados.ts";

type Ref = Parameters<typeof formatarTicketRef>[0];

/** A marca do ticket na mensagem do commit, que acha o commit já feito. */
export const marcaDoTicket = (ref: Ref): string => `[${formatarTicketRef(ref)}]`;

const SEM_CONFIGURACAO = "padrão do harness";

/** O que a execução do ticket diz de quem o fez: a persona e o modelo e o effort com que rodou. */
export interface AutoriaDoCommit {
  persona: Pick<Persona, "id" | "nome" | "autor_git">;
  configuracao_agente?: ConfiguracaoDoModelo;
}

/** A mensagem do commit seguida dos trailers `Persona`, `Modelo` e `Effort`, nesta ordem. */
function mensagemComTrailersDaPersona(mensagem: string, { persona, configuracao_agente }: AutoriaDoCommit): string {
  const modelo = configuracao_agente?.modelo;
  const trailers = [
    `Persona: ${persona.nome}`,
    `Modelo: ${modelo ? `${modelo.provedor}/${modelo.nome}` : SEM_CONFIGURACAO}`,
    `Effort: ${configuracao_agente?.effort ?? SEM_CONFIGURACAO}`,
  ];
  return `${mensagem}\n\n${trailers.join("\n")}`;
}

/**
 * Commita o ticket no Espaço, com os hooks e sem credenciais, e o grava; o commit que já tem a marca é reaproveitado.
 * Na resolução do conflito, o commit conclui o merge em andamento, mesmo sem alteração; o ticket do Plano (a primeira
 * Etapa da rodada) sem alteração não gera commit vazio e é rejeitado com `ErroDeReprovacao`, salvo o que corrige um
 * comentário do PR.
 */
export function commitarTicketDemanda(
  repositorio: Pick<RepositorioDoProjeto, "commitar">,
  ref: Ref,
  {
    projeto,
    espaco,
    tipo,
    titulo,
    etapa,
    autoria,
    corrigeComentarioDoPR,
  }: {
    projeto: Pick<ProjetoConduzido, "nome" | "raiz_git" | "branch_base" | "arquivos_de_dependencias">;
    espaco: EspacoDeTrabalho;
    tipo: "feat" | "fix";
    titulo: string;
    etapa: TicketDemanda["etapa"];
    /** A execução que fez o ticket: o autor Git do commit e os trailers; sem ela, o commit sai como a Fabriquinha. */
    autoria?: AutoriaDoCommit;
    corrigeComentarioDoPR?: boolean;
  },
  limiteMs?: number,
): Promise<Commit> {
  const marca = marcaDoTicket(ref);
  return repositorio.commitar(
    projeto,
    espaco,
    {
      demanda_id: ref.demanda_id,
      ticket_id: ref.ticket_id,
      marca,
      mensagem: autoria
        ? mensagemComTrailersDaPersona(`${tipo}: ${titulo} ${marca}`, autoria)
        : `${tipo}: ${titulo} ${marca}`,
      ...(autoria && { persona: { id: autoria.persona.id, autor: autoria.persona.autor_git } }),
      ...(etapa === PRIMEIRA_ETAPA_DA_RODADA &&
        !corrigeComentarioDoPR && {
          recusaSemAlteracao: `o ticket ${formatarTicketRef(ref)} terminou sem alteração na worktree e não gera commit vazio: faça nos arquivos da worktree a correção que o ticket pede; o corpo do PR nasce da mensagem do PR no encerramento da rodada e não muda nesta etapa`,
        }),
    },
    limiteMs,
  );
}
