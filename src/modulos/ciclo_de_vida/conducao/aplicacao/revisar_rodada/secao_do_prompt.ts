import {
  arquivosAlteradosDoRevisor,
  type ArquivosAlterados,
  juntarSecoes,
  secao,
  secaoMatrizFitness,
  secaoVerificacoesJaFeitas,
} from "../prompt/secoes_do_prompt.ts";
import { secaoDoDesenhoAprovado, secaoDoPlanoDaRodada } from "../prompt/secoes_do_plano.ts";
import { type ContextoDoPrompt } from "../prompt/contexto_do_prompt.ts";
import { idsDosDefeitosDaUltimaReprovacaoDaRodada } from "./gate.ts";

/** Revisar rodada: o diff da rodada que a Fabriquinha apurou antes do pi, cada arquivo com o caminho do plano que casou. */
function secaoArquivosAlterados({ ag, ticket }: ContextoDoPrompt): string {
  const alterados = arquivosAlteradosDoRevisor(ag, ticket.ticket_id);
  const linhasDoDiff = (a: ArquivosAlterados["arquivos"][number]) =>
    a.adicionadas === null ? "binário" : `+${String(a.adicionadas)} −${String(a.removidas)}`;
  return secao(
    "Arquivos alterados",
    "O diff da rodada contra a branch da demanda, apurado pela Fabriquinha antes desta execução, com o caminho dos " +
      "tickets do plano que cada arquivo casou:\n\n" +
      ((alterados?.arquivos ?? [])
        .map((a) => `- \`${a.caminho}\` (${a.status}, ${linhasDoDiff(a)}): ${a.previsto ?? "não previsto"}`)
        .join("\n") || "(nenhum)") +
      "\n\nCaminhos do plano que a rodada não tocou:\n\n" +
      ((alterados?.previstosNaoTocados ?? []).map((c) => `- \`${c}\``).join("\n") || "(nenhum)"),
  );
}

const orientacaoDaConferencia = (idsParaConferir: readonly string[]): string =>
  `Ao decidir, aprovando ou reprovando, passe \`--conferencia <json|->\` com cada defeito da última reprovação da ` +
  `revisão (${idsParaConferir.join(", ")}): ` +
  '`[{"id":"D-1","situacao":"corrigido|persiste","como_conferido":"..."}]`. A Fabriquinha recusa a ' +
  "decisão que deixa um desses defeitos de fora e recusa aprovar com defeito que persiste. Os defeitos de " +
  "reprovações mais antigas já foram conferidos e não entram na conferência.";

/**
 * Revisar rodada: o que cada ticket anterior da rodada recusou (revisão ou gate do PR), os corretivos que a recusa gerou
 * (`implementar` até a revisão seguinte) e as perguntas que ela fez com resposta; a revisão confere isso e não reabre.
 */
function secaoRevisoesAnteriores({ ag, ticket, perguntasDasRevisoesAnteriores }: ContextoDoPrompt): string {
  const endereco = (id: number) => `${ag.demanda.id}.T${String(id)}`;
  const daRodada = ag.tickets.filter((t) => t.rodada_id === ticket.rodada_id);
  const idsDasRevisoes = daRodada.filter((t) => t.etapa === "revisar_rodada").map((t) => t.ticket_id);
  const entradas = ag.decisoes
    .filter((d) => d.resultado === "reprovado" && d.ticket_id < ticket.ticket_id)
    .flatMap((d) => {
      const reprovado = daRodada.find((t) => t.ticket_id === d.ticket_id);
      return reprovado ? [{ decisao: d, etapa: reprovado.etapa }] : [];
    })
    .sort((a, b) => a.decisao.ticket_id - b.decisao.ticket_id)
    .map(({ decisao, etapa }) => {
      const proximaRevisao = Math.min(...idsDasRevisoes.filter((id) => id > decisao.ticket_id), Infinity);
      const corretivos = daRodada
        .filter((t) => t.etapa === "implementar" && t.ticket_id > decisao.ticket_id && t.ticket_id < proximaRevisao)
        .map((t) => endereco(t.ticket_id));
      const perguntas = (perguntasDasRevisoesAnteriores?.get(decisao.ticket_id) ?? []).map(
        (p) => `  - Pergunta: ${p.pergunta}\n    Resposta: ${p.resposta}`,
      );
      const defeitos = (decisao.defeitos ?? []).map(
        (d) =>
          `  - Defeito ${d.id}${d.criterio ? ` (${d.criterio})` : ""}: ${d.descricao}\n    Caso concreto: ${d.caso_concreto}`,
      );
      return [
        `- ${endereco(decisao.ticket_id)} (${etapa}), reprovado: ${String(decisao.motivo)}`,
        ...defeitos,
        ...(corretivos.length ? [`  - Corretivos: ${corretivos.join(", ")}`] : []),
        ...perguntas,
      ].join("\n");
    });
  const idsParaConferir = idsDosDefeitosDaUltimaReprovacaoDaRodada(ag, ticket);
  return secao(
    "Revisões anteriores da rodada",
    "Decisões reprovadas dos tickets anteriores da rodada, pelo revisor ou pelo Auditor; confira cada uma e não " +
      "reabra o que já foi decidido:\n\n" +
      (entradas.join("\n") || "(nenhuma)") +
      (idsParaConferir.length ? `\n\n${orientacaoDaConferencia(idsParaConferir)}` : ""),
  );
}

export const secaoDoPromptDoRevisarRodada = (contexto: ContextoDoPrompt): string =>
  juntarSecoes([
    secaoDoPlanoDaRodada(contexto),
    secaoDoDesenhoAprovado(contexto),
    secaoRevisoesAnteriores(contexto),
    secaoArquivosAlterados(contexto),
    secaoMatrizFitness(contexto),
    secaoVerificacoesJaFeitas(contexto),
  ]);
