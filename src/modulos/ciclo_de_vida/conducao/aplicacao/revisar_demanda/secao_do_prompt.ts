import { arquivosAlteradosDoRevisor, caminhoDoAnexoNoPrompt, secao } from "../prompt/secoes_do_prompt.ts";
import type { ContextoDoPrompt } from "../prompt/contexto_do_prompt.ts";
import type { ProblemaDaDemanda } from "../../../processo/publico.ts";
import { decidirModoDaRevisao, type ModoDaRevisao, reprovacaoDaRevisaoIntegralAnterior } from "./modo_da_revisao.ts";

const entreCrases = (texto: string): string => `\`${texto}\``;
const NAO_REGISTRADO = "(não registrado)";

const ORIGENS_DO_PROBLEMA: Record<ProblemaDaDemanda["origem"], string> = {
  fabriquinha: "Fabriquinha",
  auditor: "Auditor",
  externo: "ferramenta externa",
};
const PASSOS_DO_PROBLEMA: Record<ProblemaDaDemanda["passo"], string> = {
  check_final: "check final",
  integracao: "integração",
  limpeza: "limpeza",
  manual: "registrado à mão",
};

const secaoDoProblemaDoEncerramento = (problema: ProblemaDaDemanda): string =>
  secao(
    "Problema registrado no encerramento",
    [
      `Origem: ${ORIGENS_DO_PROBLEMA[problema.origem]}. Passo do encerramento: ${PASSOS_DO_PROBLEMA[problema.passo]}. Registrado em ${problema.registrado_em}.`,
      problema.descricao,
      "Esta revisão existe por causa desse problema. Se ele é de código, reprove com um plano corretivo (`--plano`); se não é (pipeline instável, por exemplo), aprove: a demanda volta a `encerrar_demanda` e a Fabriquinha confere o mesmo PR final de novo.",
    ].join("\n\n"),
  );

function instrucoesDoModo(modo: ModoDaRevisao, ticketAnterior: string, commitRevisadoAnterior: string): string {
  if (modo.tipo === "completo") {
    return "Faça a revisão completa do modo da etapa e, além dela, confira cada defeito da revisão anterior, se houve.";
  }
  const estresse = modo.rodarEstresseDeNovo
    ? "O diff toca caminhos que disparam o estresse no modo da etapa: rode o estresse e submeta a evidência `testes_estresse` com o resultado."
    : `O diff não toca os caminhos que disparam o estresse no modo da etapa: não rode o estresse. Reaproveite a evidência \`testes_estresse\` de ${ticketAnterior}: submeta \`testes_estresse\` com os cenários dela e uma justificativa que cite o ticket ${ticketAnterior} e o commit ${entreCrases(commitRevisadoAnterior)}, em que ela valeu.`;
  return [
    "Revisão incremental. Faça só isto:",
    "1. Confira cada defeito da revisão anterior, um a um, contra o caso concreto.",
    "2. Revise a fundo o diff do commit revisado anterior ao desta revisão, incluindo quem chama o que mudou.",
    `3. Prove de novo só os critérios que o diff afeta. Para os outros, reaproveite a prova da revisão anterior, citando em \`comoVerificado\` o ticket ${ticketAnterior} e o commit ${entreCrases(commitRevisadoAnterior)}.`,
    "4. Analise a segurança só desse diff.",
    `5. ${estresse}`,
  ].join("\n");
}

/**
 * Revisar demanda: o modo da revisão integral que a Fabriquinha decidiu antes do pi (completo ou incremental, com o
 * motivo), o commit revisado, os defeitos da reprovação anterior com o caso concreto, o diff desde o commit que ela
 * revisou, as evidências que ela aceitou e a ordem de rodar ou reaproveitar o estresse. O modo sai do
 * `arquivos_alterados` dos tickets `revisar_demanda`: a união deles é o conjunto de arquivos da demanda.
 */
function secaoDasRevisoesIntegraisAnteriores({ ag, ticket, anexos }: ContextoDoPrompt): string {
  const endereco = (id: number) => `${ag.demanda.id}.T${String(id)}`;
  const alterados = arquivosAlteradosDoRevisor(ag, ticket.ticket_id);
  const reprovacao = reprovacaoDaRevisaoIntegralAnterior(ag, ticket.ticket_id);
  const commitRevisadoAnterior = reprovacao && arquivosAlteradosDoRevisor(ag, reprovacao.ticket_id)?.head;
  const arquivosDoDiff = alterados?.arquivos ?? [];
  const arquivosDaCorrecao = arquivosDoDiff.map((a) => a.caminho);
  const arquivosDaDemanda = ag.tickets
    .filter((t) => t.etapa === "revisar_demanda" && t.ticket_id <= ticket.ticket_id)
    .flatMap((t) => arquivosAlteradosDoRevisor(ag, t.ticket_id)?.arquivos ?? [])
    .map((a) => a.caminho);
  const severidadesDosAchadosDeSeguranca = reprovacao
    ? ((
        ag.evidencias.findLast((e) => e.tipo === "analise_seguranca" && e.ticket_id === reprovacao.ticket_id)?.dados as
          { achados: { severidade: string }[] } | undefined
      )?.achados.map((achado) => achado.severidade) ?? [])
    : [];
  const modo = decidirModoDaRevisao({
    ...(reprovacao && {
      revisaoAnterior: { commitRevisado: commitRevisadoAnterior, severidadesDosAchadosDeSeguranca },
    }),
    arquivosDaDemanda,
    arquivosDaCorrecao,
  });
  const descricaoDoModo = modo.tipo === "completo" ? `**completo** (${modo.motivo})` : "**incremental**";
  const cabecalho = [
    `Modo desta revisão: ${descricaoDoModo}. A Fabriquinha decidiu o modo antes desta execução; você não o muda.`,
    `Commit revisado agora: ${entreCrases(alterados?.head ?? NAO_REGISTRADO)}.`,
  ];
  if (!reprovacao) {
    return secao(
      "Revisões integrais anteriores",
      [...cabecalho, "Não há revisão integral anterior: revise a demanda inteira, como o modo da etapa descreve."].join(
        "\n",
      ),
    );
  }
  const ticketAnterior = endereco(reprovacao.ticket_id);
  const commitAnterior = commitRevisadoAnterior ?? NAO_REGISTRADO;
  const linhasDoDiff = (a: (typeof arquivosDoDiff)[number]) =>
    a.adicionadas === null ? "binário" : `+${String(a.adicionadas)} −${String(a.removidas)}`;
  const defeitos = (reprovacao.defeitos ?? []).map(
    (d) => `- ${d.id}${d.criterio ? ` (${d.criterio})` : ""}: ${d.descricao}\n  - Caso concreto: ${d.caso_concreto}`,
  );
  const evidenciasAceitas = ag.evidencias
    .filter((e) => e.ticket_id === reprovacao.ticket_id && e.autor.tipo !== "fabriquinha")
    .map((e) => {
      const caminhos = anexos
        .filter((a) => a.ticket_id === reprovacao.ticket_id && a.tipo === e.tipo)
        .map(caminhoDoAnexoNoPrompt);
      return `- ${entreCrases(e.tipo)}: ${caminhos.join(", ") || "(sem anexos)"}`;
    });
  return secao(
    "Revisões integrais anteriores",
    [
      ...cabecalho,
      `Revisão anterior: ${ticketAnterior}, reprovada; commit que ela revisou: ${entreCrases(commitAnterior)}.`,
      "",
      instrucoesDoModo(modo, ticketAnterior, commitAnterior),
      "",
      "Defeitos que a revisão anterior reprovou, para você conferir um a um:",
      "",
      defeitos.join("\n") || "(nenhum)",
      "",
      "Ao decidir, aprovando ou reprovando, passe `--conferencia <json|->` com cada defeito acima: " +
        '`[{"id":"D-1","situacao":"corrigido|persiste","como_conferido":"..."}]`. A Fabriquinha recusa a decisão que deixa um defeito de fora e recusa aprovar com defeito que persiste.',
      "",
      "Arquivos alterados do commit revisado anterior até este:",
      "",
      arquivosDoDiff.map((a) => `- \`${a.caminho}\` (${a.status}, ${linhasDoDiff(a)})`).join("\n") || "(nenhum)",
      "",
      `Evidências que a revisão anterior (${ticketAnterior}) teve aceitas, com o caminho dos anexos:`,
      "",
      evidenciasAceitas.join("\n") || "(nenhuma)",
    ].join("\n"),
  );
}

/** As revisões integrais anteriores e, quando o ticket nasceu de um problema do encerramento, o problema antes delas. */
export function secaoRevisoesIntegraisAnteriores(contexto: ContextoDoPrompt): string {
  const { ag, ticket } = contexto;
  const problema = ag.problemas.find((p) => p.ticket_id === ticket.ticket_id);
  const revisoes = secaoDasRevisoesIntegraisAnteriores(contexto);
  return problema === undefined ? revisoes : `${secaoDoProblemaDoEncerramento(problema)}\n${revisoes}`;
}
