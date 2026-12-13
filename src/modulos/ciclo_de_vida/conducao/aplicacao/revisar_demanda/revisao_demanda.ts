import { Endereco, formatarTicketRef } from "../../../etapas/publico.ts";
import { encontrado } from "../../../../../shared/nucleo/erros.ts";
import type { Ambiente } from "../../../../ambiente/publico.ts";
import { espacoDoTicket, exigirGit } from "../../../../repositorio/publico.ts";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { carregarDemanda } from "../../../processo/publico.ts";
import { projetosCadastrados } from "../projetos_cadastrados.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";
import { arquivosAlteradosComPrevistos, gravarMatrizFitnessDoTicket } from "../revisar_rodada/revisao_rodada.ts";
import { arquivosAlteradosDoRevisor } from "../prompt/secoes_do_prompt.ts";
import { reprovacaoDaRevisaoIntegralAnterior } from "./modo_da_revisao.ts";

/**
 * `arquivos_alterados` e `matriz_fitness` do ticket `revisar_demanda`, gravadas como evidência dele (regravar substitui).
 * O diff vai do commit que a revisão anterior revisou, ou do início da demanda (a partida dela ou o ponto em que saiu de
 * `origin/<branch_base>`) na primeira revisão, até a ponta da demanda. Devolve o Espaço da demanda que ela preparou para
 * rodar a fitness, o mesmo em que o pi roda.
 */
export async function prepararRevisaoDemanda(
  { banco, repositorio }: Pick<ModulosDoCiclo, "banco" | "repositorio">,
  ref: { demanda_id: string; ticket_id: number },
): Promise<{ pasta: string; ambiente: Ambiente }> {
  const { demanda_id, ticket_id } = ref;
  const ag = carregarDemanda(banco, demanda_id);
  const ticket = encontrado(
    ag.tickets.find((t) => t.ticket_id === ticket_id),
    `o ticket ${formatarTicketRef(ref)} não existe`,
    "use um ticket da demanda",
  );
  const projeto = projetosCadastrados().carregarProjeto(banco, ag.demanda.projeto);

  const raiz = raizDo(banco);
  const espacoDaDemanda = espacoDoTicket(ag, ticket, projeto, raiz);
  const { pasta: worktree, ambiente } = await repositorio.prepararEspaco(projeto, espacoDaDemanda, `${raiz}/log`);

  const reprovacaoAnterior = reprovacaoDaRevisaoIntegralAnterior(ag, ticket_id);
  const commitRevisadoAnterior =
    reprovacaoAnterior && arquivosAlteradosDoRevisor(ag, reprovacaoAnterior.ticket_id)?.head;
  const inicioDaDemanda = async (): Promise<string> =>
    (
      await exigirGit(
        projeto.raiz_git,
        "merge-base",
        ag.demanda.partida?.commit ?? `refs/remotes/origin/${projeto.branch_base}`,
        `refs/heads/${espacoDaDemanda.branch}`,
      )
    ).trim();
  const alteracoes = await repositorio.alteracoesDoEspaco(
    projeto,
    espacoDaDemanda,
    commitRevisadoAnterior ?? (await inicioDaDemanda()),
  );
  const ticketsImplementar = new Set(ag.tickets.filter((t) => t.etapa === "implementar").map((t) => t.ticket_id));

  await gravarMatrizFitnessDoTicket(banco, {
    etapa: "revisar_demanda",
    projeto,
    ambiente,
    worktree,
    dono: Endereco.doTicket(demanda_id, ticket_id),
    arquivosAlterados: arquivosAlteradosComPrevistos(ag, ticketsImplementar, alteracoes),
  });
  return { pasta: worktree, ambiente };
}
