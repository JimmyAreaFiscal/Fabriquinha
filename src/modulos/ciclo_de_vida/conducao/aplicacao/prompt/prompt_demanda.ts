import { catalogoDaEtapa, lerModoDeTrabalhar } from "../../../etapas/publico.ts";
import { secao, type SecaoDoPrompt } from "./secoes_do_prompt.ts";
import { type ContextoDoPrompt } from "./contexto_do_prompt.ts";

type Criterio = Record<"id" | "dado" | "quando" | "entao", string>;
const linhaCriterio = (c: Criterio): string => `- **${c.id}**: dado ${c.dado}, quando ${c.quando}, então ${c.entao}.`;

/**
 * Tudo o que entra na conversa é reenviado a cada turno; arquivo inteiro despejado cedo é o maior custo das sessões
 * (investigação de 2026-11-04 sobre as sessões do pi).
 */
const SECAO_LEITURA_ECONOMICA = secao(
  "Leitura e edição",
  [
    "Tudo o que entra na conversa é reenviado a cada turno: leia só o que vai usar.",
    "",
    "- Localize com `grep -n` antes de abrir um arquivo e abra só a faixa que interessa, com `read` e `offset`/`limit`.",
    "- Não despeje arquivos inteiros, nem vários de uma vez, com `cat`, `sed -n` ou `head`.",
    "- Altere arquivos com `edit` e crie com `write`; não use heredoc, `python` ou `sed -i` para editar código.",
    "- Para explorar várias partes do código, delegue ao subagente `Explore` e traga só a conclusão.",
  ].join("\n"),
);

/**
 * Kill por padrão de nome (`pkill -f "node ..."`) já derrubou duas vezes o serviço da Fabriquinha, que também é node, e
 * falhou os tickets de todas as demandas em andamento (o último em 2026-11-08). No sandbox, o mesmo padrão ainda pega o
 * próprio agente.
 */
const SECAO_ENCERRAR_PROCESSOS = secao(
  "Encerrar processos",
  [
    "Nunca use `pkill`, `killall`, `pgrep -f` nem qualquer kill por padrão de nome: o padrão pega processos que você não iniciou, como o do próprio agente no sandbox, e derruba a demanda.",
    "Para encerrar um processo que você iniciou, guarde o PID (`$!`) e use `kill <PID>`, ou rode o comando com `timeout`.",
  ].join("\n"),
);

const listaDeCaminhos = (caminhos: readonly string[]): string =>
  caminhos.map((caminho) => `- \`${caminho}\``).join("\n");

const listaDosLogsDaDevolucao = (caminhos: readonly string[]): string =>
  caminhos.length === 0
    ? ""
    : `\n\nLog completo de cada comando que falhou (leia o do comando que o motivo aponta):\n\n${listaDeCaminhos(caminhos)}`;

const secaoDosLogsDaPrimeiraExecucao = (caminhos: readonly string[]): string[] =>
  caminhos.length === 0
    ? []
    : [
        secao(
          "Logs do que falhou",
          `Log completo do que falhou, para ler antes de corrigir:\n\n${listaDeCaminhos(caminhos)}`,
        ),
      ];

const listaDeSkills = (skills: readonly { nome: string; descricao: string }[]): string =>
  skills.map((s) => `- \`${s.nome}\`: ${s.descricao.replaceAll(/\s+/g, " ").trim()}`).join("\n");

function textoDasSkills(skills: readonly { nome: string; descricao: string }[]): string {
  const daEvidencia = skills.filter((s) => s.nome.startsWith("artefato-"));
  const daSituacao = skills.filter((s) => !s.nome.startsWith("artefato-"));
  return [
    "Skills carregadas nesta execução.",
    daEvidencia.length > 0 ? `Leia estas antes de produzir a evidência:\n\n${listaDeSkills(daEvidencia)}` : "",
    daSituacao.length > 0
      ? `Leia estas quando a situação descrita na skill aparecer:\n\n${listaDeSkills(daSituacao)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function montarPromptDemanda(c: ContextoDoPrompt, secaoDaEtapa?: SecaoDoPrompt): string {
  const { ag, ticket, retomada, skills, logsDaDevolucao = [] } = c;
  const { demanda } = ag;
  const endDemanda = demanda.id;
  const rodada = ag.rodadas.find((r) => r.rodada_id === ticket.rodada_id);
  const endRodada = rodada ? `${endDemanda}.R${String(rodada.rodada_id)}` : "(sem rodada)";
  const endTicket = `${endDemanda}.T${String(ticket.ticket_id)}`;
  const modo = lerModoDeTrabalhar(ticket.etapa, { demanda: endDemanda, rodada: endRodada, ticket: endTicket });

  const criterios =
    (
      ag.evidencias.find((e) => e.tipo === "criterios_aceite" && e.rodada_id === undefined && e.ticket_id === undefined)
        ?.dados as { criterios?: Criterio[] } | undefined
    )?.criterios ?? [];
  const citados = new Set(
    ag.criterios_citados.filter((x) => x.rodada_id === rodada?.rodada_id).map((x) => x.criterio_id),
  );
  const dependencias = ag.dependencias_ticket
    .filter((d) => d.ticket_id === ticket.ticket_id)
    .map((d) => `- ${endDemanda}.T${String(d.depende_ticket_id)}`);
  const caminhos = ag.caminhos_ticket.filter((x) => x.ticket_id === ticket.ticket_id).map((x) => `- \`${x.caminho}\``);
  const secaoDoPromptDaEtapa = secaoDaEtapa?.(c) ?? "";
  const catalogo = catalogoDaEtapa(ticket.etapa);
  const doAgente = catalogo.filter((i) => i.produtor === "agente");
  const daFabriquinha = catalogo.filter((i) => i.produtor === "fabriquinha");
  const item = (i: (typeof catalogo)[number]) => `- \`${i.tipo}\`${i.obrigatoria ? "" : " (opcional)"}`;

  const { persona } = c;
  const partes = [
    ...(persona?.prompt_base.trim()
      ? [secao("Quem você é", `${persona.nome}, ${persona.papel}\n\n${persona.prompt_base}`)]
      : []),
    ...(c.memoria && c.memoria.indice.length > 0
      ? [
          secao(
            "Sua memória",
            [
              `Seus arquivos de memória, de todos os projetos, estão em ${c.memoria.pasta}. Leia o arquivo quando o tema tocar o trabalho; o que você alterar nessa pasta é descartado.`,
              "",
              ...c.memoria.indice.map(({ nome, primeiraLinha }) => `- ${nome} — ${primeiraLinha}`),
            ].join("\n"),
          ),
        ]
      : []),
    "# Contexto\n",
    [
      `- Projeto: ${c.projeto.nome} (branch base ${c.projeto.branch_base})`,
      ...(demanda.partida
        ? [`- A branch da demanda parte de ${demanda.partida.branch} em ${demanda.partida.commit}`]
        : []),
      `- Worktree (diretório de trabalho): ${c.worktree}`,
      `- Diretório de saída (\`$FABRIQUINHA_SAIDA\`): ${c.saida}`,
      "",
    ].join("\n"),
    secao("Demanda", `${endDemanda}, ${demanda.titulo} (${demanda.tipo})\n\n${demanda.descricao}`),
    secao("Critérios de aceite da demanda", criterios.map(linhaCriterio).join("\n")),
    secao(
      "Rodada",
      rodada
        ? `${endRodada}, ${rodada.titulo} (estado ${rodada.estado})\n\nCritérios citados:\n\n` +
            (criterios
              .filter((x) => citados.has(x.id))
              .map(linhaCriterio)
              .join("\n") || "(nenhum)")
        : "Este ticket não tem rodada.",
    ),
    secao(
      "Ticket",
      [
        `${endTicket}, ${ticket.titulo ?? "sem título"} (etapa ${ticket.etapa})`,
        ticket.descricao ?? "",
        `Dependências:\n\n${dependencias.join("\n") || "(nenhuma)"}`,
        `Caminhos:\n\n${caminhos.join("\n") || "(nenhum)"}`,
      ].join("\n\n"),
    ),
    ...(secaoDoPromptDaEtapa ? [secaoDoPromptDaEtapa] : []),
    ...(retomada
      ? [secao(retomada.titulo, retomada.texto + listaDosLogsDaDevolucao(logsDaDevolucao))]
      : secaoDosLogsDaPrimeiraExecucao(logsDaDevolucao)),
    modo.trim() + "\n",
    SECAO_LEITURA_ECONOMICA,
    SECAO_ENCERRAR_PROCESSOS,
    ...(persona
      ? [
          secao(
            "Aprendizado (opcional)",
            'Se aprendeu algo que sua memória deveria guardar, registre com `fabriquinha memoria registrar --texto "<o que você aprendeu>"`. Só registre quando aprendeu algo: o ticket conclui sem o registro.',
          ),
        ]
      : []),
    secao(
      "Evidências",
      [
        doAgente.length > 0
          ? "Você submete (`fabriquinha evidencia schema <tipo>` mostra o formato; `fabriquinha evidencia add <tipo> --dados <arquivo.json> --arquivo <caminho>...` submete):\n\n" +
            doAgente.map(item).join("\n")
          : "Esta etapa não tem evidência do agente.",
        daFabriquinha.length > 0
          ? "A Fabriquinha produz:\n\n" + daFabriquinha.map(item).join("\n")
          : "A Fabriquinha não produz evidência nesta etapa.",
      ].join("\n\n"),
    ),
    ...(skills.length > 0 ? [secao("Skills", textoDasSkills(skills))] : []),
  ];
  return partes.join("\n");
}
