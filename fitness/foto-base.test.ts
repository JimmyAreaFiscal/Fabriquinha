import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";

const PASTA_DA_FOTO = resolve(import.meta.dirname, "foto-base");
const PASTA_DA_FOTO_DA_BASE = join(PASTA_DA_FOTO, "base");
const PASTA_DA_FOTO_ATUAL = mkdtempSync(join(tmpdir(), "fabriquinha-foto-atual-"));
after(() => {
  rmSync(PASTA_DA_FOTO_ATUAL, { recursive: true, force: true });
});

/** Uma diferença intencional: o trecho `de`, na foto da base, vira `para` na foto atual. */
interface DiferencaIntencional {
  arquivo: string;
  de: string;
  para: string;
  motivo: string;
}

const MOTIVO_BRANCH_BASE_COM_NOME_DO_CAMPO = "I-269.R4: o texto cita o campo do projeto pelo nome novo, branch_base";
const MOTIVO_TRES_NIVEIS =
  "I-280.R1: o plano prevê `arquivos_previstos` na demanda, na rodada e no ticket (Ticket ⊆ Rodada ⊆ Demanda), e mudança de rumo é correção do Plano";
const MOTIVO_DECISOES_DO_PLANO =
  "I-354.R1: o plano ganha o campo obrigatório `decisoes`, e o agente decide sozinho e registra o motivo e as alternativas descartadas";
const MOTIVO_PLANO_E_DESENHO_NO_PROMPT =
  "I-375: o implementar, as revisões e o encerrar_rodada recebem o plano e o desenho no prompt, e o passo de leitura aponta as seções";
const MOTIVO_FATOS_DAS_SKILLS =
  "auditoria de 2026-12-22: as skills descrevem o que o código faz hoje (evidências obrigatórias, origem dos anexos externos, campos do plano e contexto das etapas)";
const MOTIVO_ESTRESSE_DESATIVADO =
  "decisão do Auditor em 2026-12-22: o teste de estresse está desativado, e só o modo da etapa diz isso";
const MOTIVO_NOME_NOVO = "o fluxo de issues foi desligado (cutover de 2026-10-28), e o texto passa a falar de demanda";
const MOTIVO_REVISOES_ANTERIORES =
  "I-294: a revisar_rodada recebe as revisões anteriores da rodada e confere primeiro os motivos, sem reabrir o decidido";
const MOTIVO_DEFEITOS_NA_REVISAO_DA_RODADA =
  "I-385: a revisar_rodada reprova com `--defeitos` (com `criterio` ou de qualidade do código) e a revisão seguinte confere cada um com `--conferencia`";
const MOTIVO_SEM_ROTEIRO_DE_VERIFICACAO =
  "I-429: comandos e roteiros de verificação não entram no critério, que fica só com o resultado observável";
const MOTIVO_DESCRICAO_EM_TOPICOS =
  "I-429: a descrição do ticket segue o molde O que muda, Onde e Teste, com até 8 linhas, e o diagnóstico longo fica na evidência";
const MOTIVO_VERIFICACOES_JA_FEITAS =
  "otimização: a revisão usa os testes, as fitness e o Sonar que a Fabriquinha já rodou no commit, sem sleep de espera";
const SECAO_VERIFICACOES_JA_FEITAS =
  "## Verificações já feitas\n\nA Fabriquinha rodou estas verificações no commit de cada ticket abaixo, antes de commitá-lo. Se `git rev-parse HEAD^{tree}` na worktree é igual a `git rev-parse <sha>^{tree}` de um deles e `git status --porcelain` está vazio, o código é o verificado: use estes resultados e logs, sem rodar de novo os comandos listados.\n\n(nenhuma)\n\n";
const MOTIVO_MATRIZ_NA_REVISAO_DA_DEMANDA =
  "I-322: a revisar_demanda recebe a matriz de fitness rodada na worktree da demanda, e matriz com falha impede aprovar";
const SECAO_MATRIZ_SEM_LINHAS =
  "## Matriz de fitness functions\n\nA Fabriquinha rodou cada fitness function na worktree antes desta execução:\n\n(nenhuma)\n\nOs logs, em arquivos que você lê:\n\n(nenhum)\n\n";
const MOTIVO_SECAO_DAS_REVISOES_INTEGRAIS =
  "I-371: a revisar_demanda recebe a seção das revisões integrais anteriores com o modo da revisão";
const SECAO_PRIMEIRA_REVISAO_INTEGRAL =
  "## Revisões integrais anteriores\n\nModo desta revisão: **completo** (primeira revisão integral da demanda). A Fabriquinha decidiu o modo antes desta execução; você não o muda.\nCommit revisado agora: `(não registrado)`.\nNão há revisão integral anterior: revise a demanda inteira, como o modo da etapa descreve.\n\n";
const MOTIVO_SKILLS_NO_MODO_INCREMENTAL =
  "I-371: as skills de comprovação e segurança dizem o que fazer na revisão integral incremental";
const SKILLS_NO_MODO_INCREMENTAL = [
  {
    arquivo: "textos/pacote-pi/skills/artefato-comprovacao-criterios/SKILL.md.txt",
    paragrafo:
      '**Revisão incremental.** Quando a seção "Revisões integrais anteriores" do prompt diz "incremental", a lista de `criterios` continua com todos os critérios da demanda, mas só os que o diff da correção afeta são executados de novo, com os passos acima. Para os outros, reaproveite a prova da revisão anterior (os caminhos dos anexos dela estão na seção): `atendido: true` e `comoVerificado` começando com "Prova anterior de <ticket> no commit <commit>:", seguido do que ela mostrou; em `arquivos`, anexe um texto curto (`ca-3-prova-anterior.txt`) em `$FABRIQUINHA_SAIDA` com o ticket, o commit e os caminhos dos anexos da revisão anterior. Critério que o diff afeta não se reaproveita.',
    antes: "- [ ] Cada critério a comprovar aparece uma vez, e cada um foi executado nesta execução.",
    depois:
      "- [ ] Cada critério a comprovar aparece uma vez, e cada um foi executado nesta execução, ou, no modo incremental e fora do alcance do diff, cita o ticket e o commit da prova anterior.",
  },
  {
    arquivo: "textos/pacote-pi/skills/artefato-analise-seguranca/SKILL.md.txt",
    paragrafo:
      '**Revisão incremental.** Quando a seção "Revisões integrais anteriores" do prompt diz "incremental", a análise cobre só o diff da correção (do commit revisado da vez anterior ao desta revisão), incluindo quem chama o que mudou; o resto da demanda já foi analisado na revisão anterior. A regra da severidade é a mesma: achado `alta` ou `critica` reprova, e a revisão seguinte volta ao modo completo.',
    antes: "- [ ] A análise cobre o diff inteiro da demanda, não só o último ticket.",
    depois:
      "- [ ] A análise cobre o diff inteiro da demanda, não só o último ticket; no modo incremental, o diff inteiro da correção.",
  },
] as const;
const MOTIVO_ESTADO_COM_NOME_DA_ETAPA =
  "I-267.R1: fase e status viram estado, com o nome da Etapa corrente (fase desenvolvimento vira estado implementar)";
const MOTIVO_GATE_REPROVA = "I-272: o vocabulário do gate é aprovar ou reprovar";
const MOTIVO_VEREDITO_DO_PARECER =
  "I-277: o parecer fala em veredito (atende ou nao_atende), derivado dos dados pela Fabriquinha";
const MOTIVO_CRITERIOS_UMA_VEZ =
  "I-429: o ticket recebe os critérios numa seção só, cada um uma vez, e a rodada deixa de repeti-los";
const MOTIVO_INSTRUCOES_NO_PROMPT_DE_SISTEMA =
  "I-429: Leitura e edição vai no prompt de sistema do agente (--append-system-prompt), fora do prompt do ticket";
const MOTIVO_SEM_EVIDENCIAS_DO_AGENTE =
  "I-429: a seção Evidências some das etapas em que o agente não submete evidência";
const SECAO_LEITURA_E_EDICAO =
  "## Leitura e edição\n\nTudo o que entra na conversa é reenviado a cada turno: leia só o que vai usar.\n\n- Localize com `grep -n` antes de abrir um arquivo e abra só a faixa que interessa, com `read` e `offset`/`limit`.\n- Não despeje arquivos inteiros, nem vários de uma vez, com `cat`, `sed -n` ou `head`.\n- Altere arquivos com `edit` e crie com `write`; não use heredoc, `python` ou `sed -i` para editar código.\n- Para explorar várias partes do código, delegue ao subagente `Explore` e traga só a conclusão.\n\n";
const EVIDENCIAS_DA_FABRIQUINHA_NO_COMMIT =
  "A Fabriquinha produz:\n\n- `execucao_testes`\n- `matriz_fitness`\n- `relatorio_sonar`\n";
const MOTIVO_E2E_PELO_COMANDO_DO_CLI =
  "I-431: o e2e roda só por `e2e rodar`, que espera a vez do projeto, e as instruções da etapa dizem isso";
const INSTRUCAO_DO_E2E =
  "rode o build e a execução do e2e do projeto só por `fabriquinha e2e rodar -- <comando>`, que espera a vez do projeto e mostra quem a ocupa, nunca por outro caminho; ";
const ETAPAS_COM_INSTRUCAO_DO_E2E = [
  "implementar",
  "revisar_rodada",
  "revisar_demanda",
  "sessao_em_aberto",
  "resolver_conflito",
];
const MOTIVO_ETAPA_RENOMEADA = "I-267.R1: a etapa sessao_em_aberto passa a se chamar ajustar_resultado";
/** O arquivo da foto da base que passa a ter outro nome na foto atual. */
const ARQUIVOS_RENOMEADOS: Readonly<Record<string, string>> = {
  "prompts/sessao_em_aberto.txt": "prompts/ajustar_resultado.txt",
  "textos/src/execucao/etapas/sessao_em_aberto.md.txt": "textos/src/execucao/etapas/ajustar_resultado.md.txt",
};
/** As fotos da base que deixaram de existir de propósito, com o motivo. */
const ARQUIVOS_REMOVIDOS: Readonly<Record<string, string>> = {
  "textos/src/execucao/avaliacao.md.txt": "ticket 02: a Avaliação saiu da Fabriquinha, e o prompt dela com ela",
};
const MOTIVO_PROBLEMA_DO_ENCERRAMENTO =
  "I-434: o revisar_demanda aberto por um problema do encerramento orienta reprovar com plano corretivo, se for de código, ou aprovar";
const MOTIVO_PROBLEMA_PELO_CLI_EXTERNO =
  "I-434: a ferramenta externa registra o problema do encerramento pelo comando `fabriquinha demanda problema`";
const MOTIVO_TODAS_AS_SKILLS_ENTREGUES =
  "I-341: o prompt lista todas as skills entregues à execução, cada uma com a descrição do SKILL.md, e não só as de artefato";
const SKILLS_DE_ARTEFATO_DA_BASE: Readonly<Record<string, readonly string[]>> = {
  planejar: ["artefato-plano"],
  revisar_rodada: ["artefato-explicacao-fitness", "artefato-comprovacao-criterios"],
  encerrar_rodada: ["artefato-mensagem-pr", "artefato-aula-codigo", "artefato-video-demonstracao"],
  revisar_demanda: ["artefato-comprovacao-criterios", "artefato-testes-estresse", "artefato-analise-seguranca"],
};
const SECAO_DE_SKILLS_DA_BASE = (skills: readonly string[]): string =>
  `## Skills de artefato\n\nLeia a skill de cada evidência antes de produzi-la:\n\n${skills.map((s) => `- \`${s}\``).join("\n")}`;
const SECAO_DE_SKILLS_ENTREGUES = (skills: readonly string[]): string =>
  `## Skills\n\nSkills carregadas nesta execução.\n\nLeia estas antes de produzir a evidência:\n\n${skills.map((s) => `- \`${s}\`: descrição`).join("\n")}`;
const PROMPTS_DA_BASE = [
  "implementar",
  "planejar",
  "encerrar_demanda",
  "sessao_em_aberto",
  "resolver_conflito",
  "revisar_rodada",
  "encerrar_rodada",
  "revisar_demanda",
].map((etapa) => `prompts/${etapa}.txt`);
const DIFERENCAS_INTENCIONAIS: readonly DiferencaIntencional[] = [
  ...Object.entries(SKILLS_DE_ARTEFATO_DA_BASE).map(([etapa, skills]) => ({
    arquivo: `prompts/${etapa}.txt`,
    de: SECAO_DE_SKILLS_DA_BASE(skills),
    para: SECAO_DE_SKILLS_ENTREGUES(skills),
    motivo: MOTIVO_TODAS_AS_SKILLS_ENTREGUES,
  })),
  ...PROMPTS_DA_BASE.flatMap((arquivo) => [
    {
      arquivo,
      de: "## Critérios de aceite da demanda\n",
      para: "## Critérios\n",
      motivo: MOTIVO_CRITERIOS_UMA_VEZ,
    },
    {
      arquivo,
      de: "\n\nCritérios citados:\n\n- **CA-2**: dado d, quando e, então f.\n",
      para: "\n",
      motivo: MOTIVO_CRITERIOS_UMA_VEZ,
    },
    { arquivo, de: SECAO_LEITURA_E_EDICAO, para: "", motivo: MOTIVO_INSTRUCOES_NO_PROMPT_DE_SISTEMA },
  ]),
  ...ETAPAS_COM_INSTRUCAO_DO_E2E.flatMap((etapa) =>
    [`prompts/${etapa}.txt`, `textos/src/execucao/etapas/${etapa}.md.txt`].map((arquivo) => ({
      arquivo,
      de: "**O que não fazer:** ",
      para: `**O que não fazer:** ${INSTRUCAO_DO_E2E}`,
      motivo: MOTIVO_E2E_PELO_COMANDO_DO_CLI,
    })),
  ),
  ...["implementar", "resolver_conflito"].map((etapa) => ({
    arquivo: `prompts/${etapa}.txt`,
    de: `\n## Evidências\n\nEsta etapa não tem evidência do agente.\n\n${EVIDENCIAS_DA_FABRIQUINHA_NO_COMMIT}`,
    para: "",
    motivo: MOTIVO_SEM_EVIDENCIAS_DO_AGENTE,
  })),
  {
    arquivo: "prompts/encerrar_demanda.txt",
    de: "\n## Evidências\n\nEsta etapa não tem evidência do agente.\n\nA Fabriquinha produz:\n\n- `arvore_prs_criterios_custos`\n- `demonstracao_limpeza`\n",
    para: "",
    motivo: MOTIVO_SEM_EVIDENCIAS_DO_AGENTE,
  },
  {
    arquivo: "prompts/sessao_em_aberto.txt",
    de: "\n## Evidências\n\nEsta etapa não tem evidência do agente.\n\nA Fabriquinha não produz evidência nesta etapa.\n",
    para: "",
    motivo: MOTIVO_SEM_EVIDENCIAS_DO_AGENTE,
  },
  ...(
    [
      ['"devolucoes":0,"evidencias"', '"evidencias"'],
      [',"devolucoes":0}', "}"],
    ] as const
  ).map(([de, para]) => ({
    arquivo: "cli/aula-e-demanda.txt",
    de,
    para,
    motivo: "I-270: Tentativas guardam os resultados; o ticket público deixa de imprimir o contador removido",
  })),
  ...PROMPTS_DA_BASE.map((arquivo) => ({
    arquivo,
    de: "(fase desenvolvimento)",
    para: "(estado implementar)",
    motivo: MOTIVO_ESTADO_COM_NOME_DA_ETAPA,
  })),
  {
    arquivo: "prompts/sessao_em_aberto.txt",
    de: "(etapa sessao_em_aberto)",
    para: "(etapa ajustar_resultado)",
    motivo: MOTIVO_ETAPA_RENOMEADA,
  },
  ...(
    [
      ['"fase":"planejamento","fase_alterada_em"', '"estado":"planejar","estado_alterado_em"'],
      ['"fase":"revisao","e2e"', '"estado":"revisar_rodada","estado_alterado_em":"<DATA>","e2e"'],
      ['"status":"em_execucao","status_alterado_em"', '"estado":"em_execucao","estado_alterado_em"'],
      ['"status":"concluido","status_alterado_em"', '"estado":"concluido","estado_alterado_em"'],
    ] as const
  ).map(([de, para]) => ({
    arquivo: "cli/aula-e-demanda.txt",
    de,
    para,
    motivo: MOTIVO_ESTADO_COM_NOME_DA_ETAPA,
  })),
  ...(
    [
      [
        "textos/skills/registrar-necessidade/SKILL.md.txt",
        "`custos_realizados` (obrigatória) traz o uso desta sessão do Claude Code, somado do transcript por modelo.",
        "O Uso desta sessão do Claude Code, somado do transcript por modelo, é declarado com `fabriquinha demanda uso` (não é evidência nem trava o envio).",
      ],
      [
        "textos/skills/registrar-necessidade/SKILL.md.txt",
        "fabriquinha demanda evidencia I-<n> custos_realizados --dados custos.json",
        "fabriquinha demanda uso I-<n> --dados custos.json",
      ],
      [
        "textos/skills/registrar-necessidade/SKILL.md.txt",
        "Depois do envio, só `custos_realizados` aceita nova submissão;",
        "Depois do envio, só `fabriquinha demanda uso` aceita nova submissão (até a demanda terminar);",
      ],
      [
        "textos/pacote-pi/skills/demanda-externa/SKILL.md.txt",
        "(`criterios_aceite`, `desenho_solucao` e `custos_realizados` são obrigatórias)",
        "(`criterios_aceite` e `desenho_solucao` são obrigatórias)",
      ],
      [
        "textos/pacote-pi/skills/demanda-externa/SKILL.md.txt",
        "fabriquinha demanda evidencia I-30 custos_realizados --dados custos.json\n```\n",
        "```\n",
      ],
      [
        "textos/pacote-pi/skills/demanda-externa/SKILL.md.txt",
        "`custos.json` (sessões externas; omita `custo` se desconhecido, nunca ponha 0):",
        "Declarar o Uso das sessões externas (opcional; vale até a demanda terminar, repetir a mesma sessão não duplica):\n\n```\nfabriquinha demanda uso I-30 --dados custos.json\n```\n\n`custos.json` (omita `custo` se desconhecido, nunca ponha 0):",
      ],
      [
        "textos/pacote-pi/skills/demanda-externa/SKILL.md.txt",
        "Depois do envio só `custos_realizados` aceita nova submissão;",
        "Depois do envio só `fabriquinha demanda uso` aceita nova submissão;",
      ],
    ] as const
  ).map(([arquivo, de, para]) => ({
    arquivo,
    de,
    para,
    motivo:
      "I-278: custos_realizados deixa de ser Evidência e vira o Uso declarado, pelo comando `fabriquinha demanda uso`",
  })),
  ...(
    [
      [
        "textos/skills/registrar-necessidade/SKILL.md.txt",
        "Mostre ao usuário o título, o tipo, a descrição,",
        "Mostre ao usuário o título, o tipo, o objetivo, a descrição,",
      ],
      [
        "textos/skills/registrar-necessidade/SKILL.md.txt",
        "--descricao desc.md [--dep",
        '--descricao desc.md --objetivo "<objetivo>" [--dep',
      ],
      [
        "textos/skills/registrar-necessidade/SKILL.md.txt",
        "A descrição (`desc.md`, até 1.000",
        "O objetivo diz em poucas palavras o efeito que a demanda quer alcançar; as etapas de execução o recebem no lugar da descrição.\n\nA descrição (`desc.md`, até 1.000",
      ],
      [
        "textos/pacote-pi/skills/demanda-externa/SKILL.md.txt",
        "--descricao descricao.md --dep I-12",
        '--descricao descricao.md --objetivo "Agentes registram demandas sem abrir a interface" --dep I-12',
      ],
      [
        "textos/pacote-pi/skills/demanda-externa/SKILL.md.txt",
        "`--descricao` lê um arquivo ou `-`):",
        "`--descricao` lê um arquivo ou `-`; `--objetivo` é obrigatório e diz o efeito que a demanda quer alcançar):",
      ],
      [
        "textos/pacote-pi/skills/demanda-externa/SKILL.md.txt",
        "(título, tipo e/ou descrição)",
        "(título, tipo, descrição e/ou objetivo)",
      ],
    ] as const
  ).map(([arquivo, de, para]) => ({
    arquivo,
    de,
    para,
    motivo:
      "I-430: a demanda ganha o objetivo, que o registro pede e as etapas de execução recebem no lugar da descrição",
  })),
  {
    arquivo: "textos/skills/registrar-necessidade/SKILL.md.txt",
    de: "mostra a fase,",
    para: "mostra o estado,",
    motivo: MOTIVO_ESTADO_COM_NOME_DA_ETAPA,
  },
  ...(
    [
      ["textos/skills/registrar-necessidade/SKILL.md.txt", "Se o Auditor recusar,", "Se o Auditor reprovar,"],
      [
        "textos/pacote-pi/skills/artefato-desenho-solucao/SKILL.md.txt",
        "aprová-la ou recusá-la",
        "aprová-la ou reprová-la",
      ],
      [
        "textos/pacote-pi/skills/artefato-mensagem-pr/SKILL.md.txt",
        '"Recusar a aprovação da demanda',
        '"Reprovar a aprovação da demanda',
      ],
      [
        "textos/pacote-pi/skills/artefato-criterios-aceite/SKILL.md.txt",
        "clica em Recusar sem motivo",
        "clica em Reprovar sem motivo",
      ],
    ] as const
  ).map(([arquivo, de, para]) => ({ arquivo, de, para, motivo: MOTIVO_GATE_REPROVA })),
  {
    arquivo: "cli/aula-e-demanda.txt",
    de: "não toca nenhuma linha alterada pela issue",
    para: "não toca nenhuma linha alterada pela demanda",
    motivo: MOTIVO_NOME_NOVO,
  },
  {
    arquivo: "cli/aula-e-demanda.txt",
    de: "não é um arquivo criado ou alterado pela issue",
    para: "não é um arquivo criado ou alterado pela demanda",
    motivo: MOTIVO_NOME_NOVO,
  },
  {
    arquivo: "cli/aula-e-demanda.txt",
    de: "a issue não tem revisão concluída",
    para: "a demanda não tem revisão concluída",
    motivo: MOTIVO_NOME_NOVO,
  },
  {
    arquivo: "cli/aula.html.txt",
    de: "foram alteradas pela issue.",
    para: "foram alteradas pela demanda.",
    motivo: MOTIVO_NOME_NOVO,
  },
  {
    arquivo: "cli/pr-criado-fora.txt",
    de: "decide o destino da issue)",
    para: "decide o destino da demanda)",
    motivo: MOTIVO_NOME_NOVO,
  },
  {
    arquivo: "textos/pacote-pi/skills/artefato-impactos-arquitetura/SKILL.md.txt",
    de: "A página da issue mostra",
    para: "A página da demanda mostra",
    motivo: MOTIVO_NOME_NOVO,
  },
  {
    arquivo: "prompts/revisar_rodada.txt",
    de: "\n## Arquivos alterados\n",
    para: "\n## Revisões anteriores da rodada\n\nDecisões reprovadas dos tickets anteriores da rodada, pelo revisor ou pelo Auditor; confira cada uma e não reabra o que já foi decidido:\n\n(nenhuma)\n\n## Arquivos alterados\n",
    motivo: `${MOTIVO_REVISOES_ANTERIORES}; I-272: o vocabulário do gate é aprovar ou reprovar`,
  },
  ...(
    [
      [
        "reprovar --motivo <texto> --correcoes <json|->`; `--correcoes`",
        "reprovar --motivo <texto> --defeitos <json|-> --correcoes <json|->`; `--defeitos` é a lista de defeitos, cada um com `id` (`D-1`, `D-2`…), `descricao`, `caso_concreto` (entrada, comando ou arquivo:linha e o resultado errado) e, quando descumpre um critério, `criterio` (`CA-n`); sem `criterio`, o defeito é de qualidade do código. `--correcoes`",
      ],
      [
        "Cada correção cita o critério ou o defeito material que a justifica e pede mudança em arquivos da worktree.\n",
        'Cada correção cita o critério ou o defeito material que a justifica e pede mudança em arquivos da worktree. O defeito é citado pelo `D-n` que a correção corrige.\nQuando a seção "Revisões anteriores da rodada" orienta a conferência, aprovar ou reprovar leva também `--conferencia <json|->`, com cada `D-n` da última reprovação, o que a seção cita: `[{"id":"D-1","situacao":"corrigido|persiste","como_conferido":"..."}]`. Aprovar não leva `--defeitos`.\n',
      ],
      [
        "A Fabriquinha recusa aprovar com critério não atendido ou com fitness function falhando.",
        "A Fabriquinha recusa reprovar sem `--defeitos`, a decisão que deixa algum `D-n` de fora da conferência e aprovar com `D-n` que persiste, com critério não atendido ou com fitness function falhando.",
      ],
    ] as const
  ).flatMap(([de, para]) =>
    ["prompts/revisar_rodada.txt", "textos/src/execucao/etapas/revisar_rodada.md.txt"].map((arquivo) => ({
      arquivo,
      de,
      para,
      motivo: MOTIVO_DEFEITOS_NA_REVISAO_DA_RODADA,
    })),
  ),
  ...["revisar_rodada", "revisar_demanda"].map((etapa) => ({
    arquivo: `prompts/${etapa}.txt`,
    de: `## Modo de trabalhar: ${etapa.replace("_", " ")}\n`,
    para: `${SECAO_VERIFICACOES_JA_FEITAS}## Modo de trabalhar: ${etapa.replace("_", " ")}\n`,
    motivo: MOTIVO_VERIFICACOES_JA_FEITAS,
  })),
  {
    arquivo: "prompts/revisar_demanda.txt",
    de: SECAO_VERIFICACOES_JA_FEITAS,
    para: `${SECAO_MATRIZ_SEM_LINHAS}${SECAO_VERIFICACOES_JA_FEITAS}`,
    motivo: MOTIVO_MATRIZ_NA_REVISAO_DA_DEMANDA,
  },
  {
    arquivo: "prompts/revisar_demanda.txt",
    de: SECAO_MATRIZ_SEM_LINHAS,
    para: `${SECAO_PRIMEIRA_REVISAO_INTEGRAL}${SECAO_MATRIZ_SEM_LINHAS}`,
    motivo: MOTIVO_SECAO_DAS_REVISOES_INTEGRAIS,
  },
  {
    arquivo: "prompts/revisar_demanda.txt",
    de: "A Fabriquinha não produz evidência nesta etapa.\n\n",
    para: "A Fabriquinha produz:\n\n- `matriz_fitness`\n\n",
    motivo: MOTIVO_MATRIZ_NA_REVISAO_DA_DEMANDA,
  },
  {
    arquivo: "prompts/revisar_demanda.txt",
    de: "- `matriz_fitness`\n\n",
    para: "- `arquivos_alterados` (opcional)\n- `matriz_fitness`\n\n",
    motivo: MOTIVO_SECAO_DAS_REVISOES_INTEGRAIS,
  },
  ...(
    [
      [
        "textos/pacote-pi/skills/artefato-comportamento/SKILL.md.txt",
        "sem branch base, a tela",
        "sem `branch_base`, a tela",
      ],
      [
        "textos/pacote-pi/skills/artefato-criterios-aceite/SKILL.md.txt",
        "com branch base `main`",
        "com `branch_base` `main`",
      ],
    ] as const
  ).map(([arquivo, de, para]) => ({ arquivo, de, para, motivo: MOTIVO_BRANCH_BASE_COM_NOME_DO_CAMPO })),
  ...(
    [
      [
        "artefato-testes-estresse",
        "A Fabriquinha calcula a aprovação: nenhum cenário `quebrou`. Não a informe.",
        "A Fabriquinha deriva o `veredito` dos dados: `atende` se nenhum cenário `quebrou`, `nao_atende` se algum quebrou. Não o informe.",
      ],
      [
        "artefato-analise-seguranca",
        "A Fabriquinha calcula a aprovação: nenhum achado `alta` ou `critica`. Não a informe.",
        "A Fabriquinha deriva o `veredito` dos dados: `atende` se nenhum achado é `alta` ou `critica`, `nao_atende` se algum é. Não o informe.",
      ],
      [
        "artefato-comprovacao-criterios",
        "um anexo pode provar mais de um critério.\n",
        "um anexo pode provar mais de um critério.\n\nA Fabriquinha deriva o `veredito` dos dados: `atende` se todos os critérios estão atendidos, `nao_atende` se algum não está. Não o informe.\n",
      ],
    ] as const
  ).map(([skill, de, para]) => ({
    arquivo: `textos/pacote-pi/skills/${skill}/SKILL.md.txt`,
    de,
    para,
    motivo: MOTIVO_VEREDITO_DO_PARECER,
  })),
  ...(
    [
      ["com os `caminhos` (arquivos", "com os `arquivos_previstos` (arquivos"],
      ["fora dos `caminhos` dos tickets", "fora dos `arquivos_previstos` dos tickets"],
      [
        "o PR dela é o que o Auditor revisa.\n",
        "o PR dela é o que o Auditor revisa.\n8. Os `arquivos_previstos` existem nos três níveis: todo arquivo previsto do ticket está na sua rodada e todo arquivo previsto da rodada está na demanda (Ticket ⊆ Rodada ⊆ Demanda).\n   O plano que viola isso é recusado na submissão, com o arquivo e o nível no motivo.\n   Depois da aprovação não há replanejamento: mudança de rumo é correção do Plano, nunca um plano novo.\n",
      ],
      [
        "- `demanda_id` e `criterios`: a demanda (`I-206`) e todos os seus `CA-n`.\n- `rodadas`: `demanda_id`, `rodada_id`, `titulo`, `e2e`, `criterios`, `depende`.\n- `tickets`: `demanda_id`, `ticket_id`, `rodada_id`, `titulo`, `descricao`, `caminhos`, `depende`.",
        "- `demanda_id`, `criterios` e `arquivos_previstos`: a demanda (`I-206`), todos os seus `CA-n` e os arquivos que o trabalho todo toca.\n- `rodadas`: `demanda_id`, `rodada_id`, `titulo`, `e2e`, `criterios`, `arquivos_previstos`, `depende`.\n- `tickets`: `demanda_id`, `ticket_id`, `rodada_id`, `titulo`, `descricao`, `arquivos_previstos`, `depende`.",
      ],
      [
        '  "criterios": ["CA-1", "CA-2"],\n  "rodadas": [\n    { "demanda_id": "I-206", "rodada_id": 1, "titulo": "Cadastro", "e2e": false, "criterios": ["CA-1"], "depende": [] },',
        '  "criterios": ["CA-1", "CA-2"],\n  "arquivos_previstos": ["src/cadastro/**", "src/listagem/**"],\n  "rodadas": [\n    {\n      "demanda_id": "I-206",\n      "rodada_id": 1,\n      "titulo": "Cadastro",\n      "e2e": false,\n      "criterios": ["CA-1"],\n      "arquivos_previstos": ["src/cadastro/**"],\n      "depende": []\n    },',
      ],
      [
        '      "criterios": ["CA-2"],\n',
        '      "criterios": ["CA-2"],\n      "arquivos_previstos": ["src/listagem/**"],\n',
      ],
      ['"caminhos": ["src/cadastro/**"]', '"arquivos_previstos": ["src/cadastro/**"]'],
      ['"caminhos": ["src/listagem/**"]', '"arquivos_previstos": ["src/listagem/**"]'],
      [
        "- [ ] Os `caminhos` cobrem os `arquivosPrevistos` do desenho, e nada do `foraDeEscopo` entra no plano.\n",
        "- [ ] Os `arquivos_previstos` cobrem os `arquivosPrevistos` do desenho, e nada do `foraDeEscopo` entra no plano.\n- [ ] Todo arquivo previsto do ticket está na sua rodada e todo o da rodada está na demanda (Ticket ⊆ Rodada ⊆ Demanda).\n",
      ],
      ["- [ ] Os `caminhos` de rodadas", "- [ ] Os `arquivos_previstos` de rodadas"],
    ] as const
  ).map(([de, para]) => ({
    arquivo: "textos/pacote-pi/skills/artefato-plano/SKILL.md.txt",
    de,
    para,
    motivo: MOTIVO_TRES_NIVEIS,
  })),
  ...(
    [
      [
        "5. Declare `depende`",
        "5. Decida e registre em `decisoes` cada decisão (rodadas, ordem, o que fica de fora), com o `motivo` e as `alternativas_descartadas`: ele lê a lista no gate do planejamento.\n6. Declare `depende`",
      ],
      ["6. Use `e2e", "7. Use `e2e"],
      ["7. O ideal", "8. O ideal"],
      ["8. Os `arquivos_previstos` existem", "9. Os `arquivos_previstos` existem"],
      [
        "- `rodadas`: `demanda_id`, `rodada_id`, `titulo`, `e2e`, `criterios`, `arquivos_previstos`, `depende`.",
        "- `decisoes` (obrigatório, pode ser `[]`): cada item tem `decisao`, `motivo` e `alternativas_descartadas` (lista de textos, pode ser vazia). O plano sem o campo é recusado.\n- `rodadas`: `demanda_id`, `rodada_id`, `titulo`, `e2e`, `criterios`, `arquivos_previstos`, `depende`.",
      ],
      [
        '  "arquivos_previstos": ["src/cadastro/**", "src/listagem/**"],\n',
        '  "decisoes": [],\n  "arquivos_previstos": ["src/cadastro/**", "src/listagem/**"],\n',
      ],
    ] as const
  ).map(([de, para]) => ({
    arquivo: "textos/pacote-pi/skills/artefato-plano/SKILL.md.txt",
    de,
    para,
    motivo: MOTIVO_DECISOES_DO_PLANO,
  })),
  ...(
    [
      [
        "textos/pacote-pi/skills/artefato-desenho-solucao/SKILL.md.txt",
        "Os agentes das rodadas não o recebem: enxergam a descrição e os critérios da demanda e o próprio ticket do plano.\nPor isso, toda decisão que o planejamento precisa seguir vai no `resumo`, que ele lê sem abrir o HTML.",
        "Os agentes da execução e das revisões recebem o `resumo`, o `foraDeEscopo` e o caminho do HTML do desenho, junto com o plano da rodada.\nPor isso, toda decisão que o planejamento e a execução precisam seguir vai no `resumo`, que eles leem sem abrir o HTML.",
      ],
      [
        "textos/pacote-pi/skills/artefato-plano/SKILL.md.txt",
        "e quem executa as rodadas só enxerga a descrição da demanda, os critérios e o seu ticket do plano.",
        "e os agentes da execução e das revisões recebem o plano da rodada, o resumo e o fora de escopo do desenho, a descrição da demanda, os critérios e o seu ticket do plano.",
      ],
    ] as const
  ).map(([arquivo, de, para]) => ({ arquivo, de, para, motivo: MOTIVO_PLANO_E_DESENHO_NO_PROMPT })),
  {
    arquivo: "textos/pacote-pi/skills/artefato-plano/SKILL.md.txt",
    de: "refez o trabalho do T8 e do T9.\n",
    para: "refez o trabalho do T8 e do T9. O export novo e o primeiro consumidor de produção ficam no mesmo ticket: a fitness `sem-export-morto` reprova o export que só testes importam (exemplo: I-366.T3).\n",
    motivo:
      "I-381: o export novo e o primeiro consumidor de produção ficam no mesmo ticket, senão o ticket reprova na fitness sem-export-morto",
  },
  {
    arquivo: "textos/pacote-pi/skills/artefato-criterios-aceite/SKILL.md.txt",
    de: 'Um número entra só com unidade e limite: "responde em até 2 s com 1.000 demandas".\n',
    para: 'Um número entra só com unidade e limite: "responde em até 2 s com 1.000 demandas".\n\nComandos e roteiros de verificação (`npm test`, `curl …`, passo a passo de terminal) não entram em `dado`, `quando` nem `entao`: descreva o resultado observável, e quem revisa escolhe como comprová-lo.\n',
    motivo: MOTIVO_SEM_ROTEIRO_DE_VERIFICACAO,
  },
  ...(
    [
      ["`rodada_id: 2`.\nEm `depende`", "`rodada_id: 2`. Em `depende`"],
      [
        "`titulo`, `descricao`, `arquivos_previstos`, `depende`.\n",
        "`titulo`, `descricao`, `arquivos_previstos`, `depende`.\n- `descricao` do ticket, em até 8 linhas, nos tópicos `O que muda`, `Onde` e `Teste`; o diagnóstico longo fica na evidência que o originou e entra por referência.\n",
      ],
      [
        '"descricao": "Cria o endpoint e valida a entrada."',
        '"descricao": "O que muda: cria o endpoint e valida a entrada.\\nOnde: src/cadastro/.\\nTeste: o cadastro válido grava e o inválido responde 400 (CA-1)."',
      ],
      [
        '"descricao": "Lista os cadastros."',
        '"descricao": "O que muda: lista os cadastros.\\nOnde: src/listagem/.\\nTeste: a tela mostra os cadastros gravados (CA-2)."',
      ],
      [
        "e a descrição basta para quem não viu a conversa.",
        "e a descrição, nos tópicos `O que muda`, `Onde` e `Teste` com até 8 linhas, basta para quem não viu a conversa.",
      ],
    ] as const
  ).map(([de, para]) => ({
    arquivo: "textos/pacote-pi/skills/artefato-plano/SKILL.md.txt",
    de,
    para,
    motivo: MOTIVO_DESCRICAO_EM_TOPICOS,
  })),
  ...SKILLS_NO_MODO_INCREMENTAL.flatMap(({ arquivo, paragrafo, antes, depois }) => [
    {
      arquivo,
      de: "\n## Estrutura\n",
      para: `\n${paragrafo}\n\n## Estrutura\n`,
      motivo: MOTIVO_SKILLS_NO_MODO_INCREMENTAL,
    },
    { arquivo, de: antes, para: depois, motivo: MOTIVO_SKILLS_NO_MODO_INCREMENTAL },
  ]),
  ...(
    [
      ["(`registrar`, `editar`, `evidencia`, `enviar`)", "(`registrar`, `editar`, `evidencia`, `enviar`, `problema`)"],
      [
        "o resto está congelado.\n",
        "o resto está congelado.\n\nCom a demanda em `encerrar_demanda` e o PR final ainda sem integrar, registre o problema do encerramento (`--descricao` é obrigatória e lê um arquivo ou `-`); a demanda volta a `revisar_demanda`:\n\n```\nfabriquinha demanda problema I-30 --descricao problema.md\n```\n",
      ],
    ] as const
  ).map(([de, para]) => ({
    arquivo: "textos/pacote-pi/skills/demanda-externa/SKILL.md.txt",
    de,
    para,
    motivo: MOTIVO_PROBLEMA_PELO_CLI_EXTERNO,
  })),
  ...["prompts/revisar_demanda.txt", "textos/src/execucao/etapas/revisar_demanda.md.txt"].map((arquivo) => ({
    arquivo,
    de: "A Fabriquinha recusa aprovar com critério não atendido ou com fitness function falhando.",
    para: `- Quando o prompt traz a seção "Problema registrado no encerramento", este ticket nasceu desse problema do PR final: se ele é de código, reprove com \`--plano\` corretivo; se não é (pipeline instável, por exemplo), aprove, e a Fabriquinha confere o mesmo PR final de novo. Se a demanda já estava concluída quando o problema foi registrado, aprovar a conclui de novo com o PR final que já foi integrado.\nA Fabriquinha recusa aprovar com critério não atendido ou com fitness function falhando.`,
    motivo: MOTIVO_PROBLEMA_DO_ENCERRAMENTO,
  })),
  ...(
    [
      ["demanda-externa", "submeta as três evidências obrigatórias", "submeta as duas evidências obrigatórias"],
      [
        "artefato-criterios-aceite",
        "recebem só a descrição e os critérios, sem a conversa do registro:",
        "recebem a demanda, os critérios e o desenho aprovado, sem a conversa do registro:",
      ],
      [
        "artefato-plano",
        "fora de escopo do desenho, a descrição da demanda, os critérios",
        "fora de escopo do desenho, o objetivo da demanda (nas revisões, a descrição completa), os critérios",
      ],
      [
        "artefato-plano",
        "ficam vazios: na I-259, o T7 não passava sem `tests/` e refez o trabalho do T8 e do T9.",
        "ficam vazios.",
      ],
      ["artefato-plano", " que só testes importam (exemplo: I-366.T3).", " que só testes importam."],
      ["artefato-mensagem-pr", "sem estar nos `caminhos` do plano", "sem estar nos `arquivos_previstos` do plano"],
      [
        "artefato-mensagem-pr",
        "(fora dos `caminhos` dos tickets do plano)",
        "(fora dos `arquivos_previstos` dos tickets do plano)",
      ],
      [
        "artefato-complexidade",
        "salve em `$FABRIQUINHA_SAIDA`;",
        "salve na pasta onde você roda o `fabriquinha`, que é a única origem aceita para os anexos;",
      ],
      [
        "artefato-impactos-arquitetura",
        "salve em `$FABRIQUINHA_SAIDA`;",
        "salve na pasta onde você roda o `fabriquinha`, que é a única origem aceita para os anexos;",
      ],
      ["artefato-prototipo", "código provisório na worktree, ou um HTML", "código provisório, ou um HTML"],
      [
        "artefato-prototipo",
        "Toda alteração na worktree é descartada ao fim desta execução; o código",
        "Ninguém descarta o código provisório por você: ele não vai para o repositório, e o código",
      ],
      [
        "artefato-prototipo",
        "Rode o projeto e grave em `$FABRIQUINHA_SAIDA`:",
        "Rode o projeto e grave na pasta onde você roda o `fabriquinha`, que é a única origem aceita para os anexos:",
      ],
      [
        "artefato-prototipo",
        "Arquivos, todos em `$FABRIQUINHA_SAIDA`:",
        "Arquivos, todos na pasta onde você roda o `fabriquinha`:",
      ],
      ["artefato-prototipo", "ele roda fora da worktree descartada", "ele roda sem o código provisório"],
      [
        "artefato-prototipo",
        "Os arquivos estão em `$FABRIQUINHA_SAIDA`, fora do repositório.",
        "Os arquivos estão na pasta onde você roda o `fabriquinha` e não entram em nenhum commit.",
      ],
      [
        "artefato-testes-estresse",
        "## Como produzir\n\n1. Leia o diff",
        "## Como produzir\n\nSe o modo da etapa diz que o estresse está desativado, não rode nada: submeta `aplicavel: false`, com `cenarios` vazio e a `justificativa` de que está desativado.\nSenão:\n\n1. Leia o diff",
      ],
      [
        "artefato-aula-codigo",
        "Escreva para quem conhece o projeto, mas não viu a conversa nem o diff.",
        "Escreva para o desenvolvedor novo no projeto, que não viu a conversa nem o diff: explique cada termo do domínio na primeira vez em que aparece.",
      ],
      ["artefato-mensagem-pr", "5. Escreva curto: no Azure", "5. Escreva curto, para o revisor do PR: no Azure"],
      ["demanda-externa", "FABRIQUINHA_FERRAMENTA=claude ", "FABRIQUINHA_FERRAMENTA=claude-code "],
      ["demanda-externa", '"ferramenta": "claude",', '"ferramenta": "claude-code",'],
    ] as const
  ).map(([skill, de, para]) => ({
    arquivo: `textos/pacote-pi/skills/${skill}/SKILL.md.txt`,
    de,
    para,
    motivo: MOTIVO_FATOS_DAS_SKILLS,
  })),
  ...["prompts/revisar_demanda.txt", "textos/src/execucao/etapas/revisar_demanda.md.txt"].map((arquivo) => ({
    arquivo,
    de: "aceite da demanda, submeter o código a testes de estresse e analisar",
    para: "aceite da demanda e analisar",
    motivo: MOTIVO_ESTRESSE_DESATIVADO,
  })),
  ...["prompts/revisar_demanda.txt", "textos/src/execucao/etapas/revisar_demanda.md.txt"].map((arquivo) => ({
    arquivo,
    de: "\nDepois das evidências aceitas, registre a decisão",
    para: "\nO teste de estresse está desativado: não o rode nem exercite carga; submeta `testes_estresse` com `aplicavel: false`, `cenarios` vazio e a justificativa de que está desativado.\nDepois das evidências aceitas, registre a decisão",
    motivo: MOTIVO_ESTRESSE_DESATIVADO,
  })),
  ...["prompts/implementar.txt", "textos/src/execucao/etapas/implementar.md.txt"].map((arquivo) => ({
    arquivo,
    de: "arquivos previstos de outros tickets e não mude",
    para: "arquivos previstos de outros tickets, salvo para corrigir a causa de uma falha que impede os testes de passar, e não mude",
    motivo: MOTIVO_FATOS_DAS_SKILLS,
  })),
  ...(
    [
      [
        "textos/skills/registrar-necessidade/SKILL.md.txt",
        'e só registre depois do "sim" dele.\n',
        'e só registre depois do "sim" dele.\nEm projeto `azure-devops`, pergunte ao usuário, antes de registrar, qual Task, PBI ou Bug do Azure Boards a demanda resolve, e passe cada número em um `--item <n>`: sem item o registro é recusado.\nProjeto `github` recusa `--item`.\n',
      ],
      ["textos/skills/registrar-necessidade/SKILL.md.txt", "[--dep I-<m>]...", "[--dep I-<m>]... [--item <n>]..."],
      [
        "textos/pacote-pi/skills/demanda-externa/SKILL.md.txt",
        "diz o efeito que a demanda quer alcançar):",
        "diz o efeito que a demanda quer alcançar; `--item <n>` é o número de uma Task, um PBI ou um Bug do Azure Boards, repete, é obrigatório em projeto `azure-devops` e recusado em projeto `github`):",
      ],
      [
        "textos/pacote-pi/skills/demanda-externa/SKILL.md.txt",
        "(título, tipo, descrição e/ou objetivo)",
        "(título, tipo, descrição, objetivo e/ou `--item <n>`, que repete e troca a lista inteira de itens do Boards)",
      ],
    ] as const
  ).map(([arquivo, de, para]) => ({
    arquivo,
    de,
    para,
    motivo: "I-478: o registro e a edição da demanda ganham `--item`, obrigatório no Azure DevOps e recusado no github",
  })),
];

function listarArquivos(pasta: string): string[] {
  return readdirSync(pasta, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile())
    .map((entrada) => join(entrada.parentPath, entrada.name).slice(pasta.length + 1))
    .sort();
}

function aplicarDiferencasIntencionais(arquivo: string, textoDaBase: string): string {
  return DIFERENCAS_INTENCIONAIS.filter((d) => d.arquivo === arquivo).reduce((texto, diferenca) => {
    assert.equal(
      texto.split(diferenca.de).length - 1,
      1,
      `${arquivo}: a diferença declarada "${diferenca.de}" não aparece uma vez na foto da base`,
    );
    return texto.replace(diferenca.de, diferenca.para);
  }, textoDaBase);
}

test("a foto atual de prompts e saídas do CLI é a da base anterior com só as diferenças intencionais", () => {
  execFileSync(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", join(PASTA_DA_FOTO, "gerar.ts"), PASTA_DA_FOTO_ATUAL],
    { cwd: resolve(import.meta.dirname, ".."), stdio: "pipe" },
  );

  const arquivosDaBase = listarArquivos(PASTA_DA_FOTO_DA_BASE).filter((arquivo) => !(arquivo in ARQUIVOS_REMOVIDOS));
  const arquivoAtualDe = (arquivo: string) => ARQUIVOS_RENOMEADOS[arquivo] ?? arquivo;
  assert.deepEqual(
    listarArquivos(PASTA_DA_FOTO_ATUAL),
    arquivosDaBase.map(arquivoAtualDe).sort(),
    "o conjunto de fotos mudou",
  );
  for (const arquivo of arquivosDaBase) {
    const esperado = aplicarDiferencasIntencionais(arquivo, readFileSync(join(PASTA_DA_FOTO_DA_BASE, arquivo), "utf8"));
    const atual = readFileSync(join(PASTA_DA_FOTO_ATUAL, arquivoAtualDe(arquivo)), "utf8");
    assert.equal(atual, esperado, `${arquivo} difere da base`);
  }
});

test("toda diferença declarada aponta para uma foto que existe", () => {
  const arquivosDaBase = new Set(listarArquivos(PASTA_DA_FOTO_DA_BASE));
  for (const { arquivo } of DIFERENCAS_INTENCIONAIS) assert.ok(arquivosDaBase.has(arquivo), arquivo);
  for (const arquivo of Object.keys(ARQUIVOS_REMOVIDOS)) assert.ok(arquivosDaBase.has(arquivo), arquivo);
});
