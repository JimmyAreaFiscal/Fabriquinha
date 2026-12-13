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
const MOTIVO_ARQUIVOS_PREVISTOS =
  "I-280.R1: o campo `caminhos` do ticket passa a se chamar `arquivos_previstos`, o mesmo nome dos três níveis do plano";
const MOTIVO_TRES_NIVEIS =
  "I-280.R1: o plano prevê `arquivos_previstos` na demanda, na rodada e no ticket (Ticket ⊆ Rodada ⊆ Demanda), e mudança de rumo é correção do Plano";
const TRES_NIVEIS_NO_PLANEJAR =
  "   Os arquivos previstos existem em três níveis: `arquivos_previstos` na demanda, em cada rodada e em cada ticket. Todo arquivo previsto do ticket está na sua rodada e todo arquivo previsto da rodada está na demanda (Ticket ⊆ Rodada ⊆ Demanda); o plano que viola isso é recusado na submissão, com o arquivo e o nível no motivo.\n   Depois da aprovação não há replanejamento: mudança de rumo é correção do Plano, nunca um plano novo.\n";
const MOTIVO_DECISOES_DO_PLANO =
  "I-354.R1: o plano ganha o campo obrigatório `decisoes`, e o agente decide sozinho e registra o motivo e as alternativas descartadas";
const MOTIVO_PLANEJAR_AUTONOMO =
  "I-354: o planejar passa a agente autônomo: não pergunta ao Auditor e registra as decisões no plano";
const MOTIVO_PLANO_E_DESENHO_NO_PROMPT =
  "I-375: o implementar, as revisões e o encerrar_rodada recebem o plano e o desenho no prompt, e o passo de leitura aponta as seções";
const MOTIVO_NOME_NOVO = "o fluxo de issues foi desligado (cutover de 2026-10-28), e o texto passa a falar de demanda";
const MOTIVO_REVISOES_ANTERIORES =
  "I-294: a revisar_rodada recebe as revisões anteriores da rodada e confere primeiro os motivos, sem reabrir o decidido";
const PASSOS_DO_REVISAR_RODADA_DA_BASE =
  "2. Confira o código da worktree contra o plano e contra cada critério citado.\n3. Explique o resultado de cada fitness function, inclusive as que falharam.\n4. Comprove cada critério da rodada com o que você viu no código e nos testes.\n5. Depois";
const PASSOS_DO_REVISAR_RODADA_COM_REVISOES_ANTERIORES =
  '2. Confira primeiro, na seção "Revisões anteriores da rodada", se cada motivo anterior foi resolvido e se o diff dos tickets corretivos (`git log --grep` do endereço de cada um) regrediu algo. O que uma revisão anterior ou o Auditor já decidiu, inclusive nas respostas às perguntas listadas, não se reabre: não pergunte de novo nem reprove por isso. Isso não impede reprovar de novo um motivo anterior que continua sem correção: se o corretivo não o resolveu, reprove e registre o motivo.\n3. Confira o código da worktree contra o plano e contra cada critério citado.\n4. Explique o resultado de cada fitness function, inclusive as que falharam.\n5. Comprove cada critério da rodada com o que você viu no código e nos testes.\n6. Depois';
const MOTIVO_ESTRESSE_DESATIVADO =
  "estresse desativado por enquanto pelo operador: o agente não roda `npm run estresse` nem exercita carga";
const MOTIVO_RODADAS_EM_CADEIA =
  "otimização: o plano junta as rodadas em cadeia pura e deixa as independentes em paralelo";
const MOTIVO_VERIFICACOES_JA_FEITAS =
  "otimização: a revisão usa os testes, as fitness e o Sonar que a Fabriquinha já rodou no commit, sem sleep de espera";
const MOTIVO_SO_OS_TESTES_AFETADOS =
  "I-316 e I-374: o agente roda só os testes afetados pelo diff, sem as opções de cobertura; a suíte inteira e o e2e inteiro ficam com a Fabriquinha";
const MOTIVO_FITNESS_ANTES_DE_ENTREGAR =
  "I-380: o agente roda as fitness functions do projeto que rodam sem a suíte de testes antes de entregar, em vez de descobrir a reprovação só na verificação";
const LINHA_DE_TESTES_DO_AGENTE = "Rode os testes e as verificações do projeto até passarem.\n";
const LINHAS_DE_SO_OS_TESTES_AFETADOS =
  "Rode só os testes dos arquivos que o diff toca e dos módulos que os importam, mais a checagem de tipos, o lint e o formato inteiros, até passarem.\n" +
  "   Como rodar: use o mesmo executor e as mesmas opções do script de teste do projeto (`package.json`, `pyproject.toml`, `Cargo.toml`), sem as opções de cobertura e só com os arquivos afetados: `node --test <arquivos>`, `pytest <arquivos>`, `cargo test <nome>`.\n" +
  "   Não rode a suíte inteira, com ou sem cobertura (`npm run check`, `npm test`, `npm run integracao`, `pytest` sem arquivos), nem as fitness functions, nem o e2e inteiro. Do e2e, rode só os specs que cobrem o que o ticket muda.\n" +
  "   A Fabriquinha roda tudo depois de você. Se ela reprovar, corrija e rode de novo só o que falhou.\n";
const LINHA_DO_ESTRESSE =
  "   Não rode o estresse do projeto nem exercite carga: o estresse está desativado por enquanto (na Fabriquinha, não rode `npm run estresse`).";
const USE_AS_VERIFICACOES_JA_FEITAS =
  ' Na seção "Verificações já feitas", veja o que a Fabriquinha já rodou no commit da worktree: código igual ao verificado não roda de novo os mesmos comandos (`npm run check`, integração, e2e).';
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
const PASSO_4_DO_PLANEJAR =
  "4. Monte o plano: rodadas com os critérios que cada uma atende, tickets de implementação com dependências e caminhos.\n";
const PERMISSAO_DO_IMPLEMENTAR =
  "   Docker, containers e deploy de teste estão liberados para isso; não peça permissão.\n";
const PASSO_3_DO_REVISAR_DEMANDA =
  "3. Exercite o que a demanda entrega sob carga e entradas extremas e registre o que quebrou ou aguentou.\n";
const MOTIVO_PARTIDA_NA_REVISAO_DA_DEMANDA =
  "I-364: a demanda que parte da branch da predecessora tem o diff da revisão integral medido a partir do commit de partida";
const MOTIVO_MODO_INCREMENTAL_NA_REVISAO_DA_DEMANDA =
  "I-371: a revisar_demanda ganha os passos do modo incremental, --defeitos ao reprovar e --conferencia quando há defeitos anteriores";
const PASSO_3_DO_MODO_INCREMENTAL =
  '3. Leia a seção "Revisões integrais anteriores": a Fabriquinha decidiu o modo antes desta execução (completo ou incremental) e o motivo, e você não o muda. Sem revisão anterior, ou no modo completo, siga os passos 4 a 6 sobre a demanda inteira e, se a seção traz defeitos de uma revisão anterior, confira cada um deles. No modo incremental, siga o passo 7.';
const PASSOS_7_E_8_DO_MODO_INCREMENTAL =
  '7. Modo incremental (da segunda revisão integral em diante, quando a seção diz "incremental"): faça só isto.\n   1. Confira cada defeito `D-n` da revisão anterior, um a um, contra o caso concreto dele, e marque cada um como corrigido ou persiste, dizendo como o conferiu (comando, entrada ou arquivo:linha e o resultado).\n   2. Revise a fundo o diff do commit revisado da vez anterior até o commit desta revisão, que a seção lista, incluindo quem chama o que mudou (procure os chamadores de cada função, tipo ou contrato alterado).\n   3. Prove de novo só os critérios que o diff afeta. Para os outros, reaproveite a prova da revisão anterior, citando em `comoVerificado` o ticket e o commit dela.\n   4. Analise a segurança só do diff dessa correção.\n   5. Rode o estresse só se a seção mandar (o diff tocou os caminhos do passo 5); senão, registre `testes_estresse` reaproveitando a evidência anterior, citando o ticket e o commit em que ela valeu.\n8. Depois das evidências aceitas, registre a decisão como último passo:\n   - Reprovar: `fabriquinha revisao decidir {ticket} reprovar --motivo <texto> --defeitos <json|-> --plano <json|->`. `--defeitos` é a lista de defeitos materiais, cada um com `id` (`D-1`, `D-2`…), `descricao`, `caso_concreto` (entrada, comando ou arquivo:linha e o resultado errado) e, quando houver, `criterio` (`CA-n`); `--plano` leva o plano de correção da demanda, em JSON. Cada correção do plano cita o critério ou o defeito material que a justifica. O defeito é citado pelo `D-n` que a correção corrige.\n   - Aprovar: `fabriquinha revisao decidir {ticket} aprovar`, se a demanda não tem defeito material.\n   - Quando a seção traz defeitos de uma revisão anterior, aprovar ou reprovar leva também `--conferencia <json|->`, com todos os `D-n` anteriores: `[{"id":"D-1","situacao":"corrigido|persiste","como_conferido":"..."}]`. A Fabriquinha recusa a decisão que deixa algum `D-n` de fora e recusa aprovar com algum `D-n` que persiste. Um `D-n` que persiste entra de novo na lista de `--defeitos`.';
const PASSO_6_ANTES_DO_MODO_INCREMENTAL =
  "6. Depois das evidências aceitas, registre a decisão como último passo com `fabriquinha revisao decidir {ticket} aprovar` se a demanda não tem defeito material, ou com `fabriquinha revisao decidir {ticket} reprovar --motivo <texto> --plano <json|->` se tem; `--plano` leva o plano de correção da demanda, em JSON. Cada correção do plano cita o critério ou o defeito material que a justifica.";
const comOTicketDoArquivo = (arquivo: string, texto: string): string =>
  arquivo.startsWith("prompts/") ? texto.replaceAll("{ticket}", "I-206.T3") : texto;
const MOTIVO_SKILLS_NO_MODO_INCREMENTAL =
  "I-371: as skills de estresse, comprovação e segurança dizem o que fazer na revisão integral incremental";
const SKILLS_NO_MODO_INCREMENTAL = [
  {
    arquivo: "textos/pacote-pi/skills/artefato-testes-estresse/SKILL.md.txt",
    paragrafo:
      '**Revisão incremental.** Quando a seção "Revisões integrais anteriores" do prompt diz "incremental" e manda reaproveitar o estresse, não rode nada: submeta `aplicavel: true` com os cenários da evidência `testes_estresse` da revisão anterior, cada `observado` iniciando com "Reaproveitado de <ticket> no commit <commit>: " seguido do que foi observado lá. Se a evidência anterior era `aplicavel: false`, repita-a com a `justificativa` citando o ticket e o commit. Quando a seção manda rodar o estresse, siga os passos acima sobre o diff da correção e registre os cenários novos normalmente.',
    antes: "- [ ] Se `aplicavel` é false,",
    depois:
      "- [ ] Num estresse reaproveitado, cada cenário cita o ticket e o commit em que valeu, e nada foi rodado de novo.\n- [ ] Se `aplicavel` é false,",
  },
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
const emPromptETexto = (etapa: string) => [`prompts/${etapa}.txt`, `textos/src/execucao/etapas/${etapa}.md.txt`];
const MOTIVO_CORRECAO_MUDA_ARQUIVO =
  "I-295: cada correção do --correcoes pede mudança em arquivos da worktree, pois o implementar sem alteração é devolvido";
const MOTIVO_ESTADO_COM_NOME_DA_ETAPA =
  "I-267.R1: fase e status viram estado, com o nome da Etapa corrente (fase desenvolvimento vira estado implementar)";
const MOTIVO_GATE_REPROVA = "I-272: o vocabulário do gate é aprovar ou reprovar";
const MOTIVO_VEREDITO_DO_PARECER =
  "I-277: o parecer fala em veredito (atende ou nao_atende), derivado dos dados pela Fabriquinha";
const MOTIVO_KILL_POR_PADRAO =
  "2026-11-08: kill por padrão de nome derrubou o serviço da Fabriquinha; toda etapa encerra processo só pelo PID";
const SECAO_ENCERRAR_PROCESSOS =
  "## Encerrar processos\n\nNunca use `pkill`, `killall`, `pgrep -f` nem qualquer kill por padrão de nome: o padrão pega processos que você não iniciou, como o do próprio agente no sandbox, e derruba a demanda.\nPara encerrar um processo que você iniciou, guarde o PID (`$!`) e use `kill <PID>`, ou rode o comando com `timeout`.\n\n";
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
  `## Skills\n\nSkills carregadas nesta execução. Leia a skill de cada evidência antes de produzi-la:\n\n${skills.map((s) => `- \`${s}\`: descrição`).join("\n")}`;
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
  ...PROMPTS_DA_BASE.map((arquivo) => ({
    arquivo,
    de: "\n## Evidências\n",
    para: `\n${SECAO_ENCERRAR_PROCESSOS}## Evidências\n`,
    motivo: MOTIVO_KILL_POR_PADRAO,
  })),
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
  ...["prompts/revisar_rodada.txt", "textos/src/execucao/etapas/revisar_rodada.md.txt"].map((arquivo) => ({
    arquivo,
    de: PASSOS_DO_REVISAR_RODADA_DA_BASE,
    para: PASSOS_DO_REVISAR_RODADA_COM_REVISOES_ANTERIORES,
    motivo: MOTIVO_REVISOES_ANTERIORES,
  })),
  ...["prompts/revisar_rodada.txt", "textos/src/execucao/etapas/revisar_rodada.md.txt"].map((arquivo) => ({
    arquivo,
    de: "o defeito material que a justifica.",
    para: "o defeito material que a justifica. Cada correção do `--correcoes` pede mudança em arquivos da worktree; corpo do PR, Sonar, deploy e cópia do banco não são correção.",
    motivo: MOTIVO_CORRECAO_MUDA_ARQUIVO,
  })),
  ...emPromptETexto("implementar").map((arquivo) => ({
    arquivo,
    de: PERMISSAO_DO_IMPLEMENTAR,
    para: `${PERMISSAO_DO_IMPLEMENTAR}${LINHA_DO_ESTRESSE}\n`,
    motivo: MOTIVO_ESTRESSE_DESATIVADO,
  })),
  ...emPromptETexto("planejar").map((arquivo) => ({
    arquivo,
    de: PASSO_4_DO_PLANEJAR,
    para:
      PASSO_4_DO_PLANEJAR +
      "   Cada rodada a mais paga revisão, encerramento e gate do PR. Junte numa rodada só as rodadas em cadeia pura (a seguinte depende só da anterior, e nenhuma outra depende da anterior) quando a soma cabe num PR revisável (até 30 arquivos).\n" +
      "   Rodadas independentes ficam sem `depende` entre si, para rodarem em paralelo; `depende` só onde a ordem importa.\n",
    motivo: MOTIVO_RODADAS_EM_CADEIA,
  })),
  ...["implementar", "resolver_conflito"].flatMap(emPromptETexto).map((arquivo) => ({
    arquivo,
    de: LINHA_DE_TESTES_DO_AGENTE,
    para: LINHAS_DE_SO_OS_TESTES_AFETADOS,
    motivo: MOTIVO_SO_OS_TESTES_AFETADOS,
  })),
  ...["implementar", "resolver_conflito"].flatMap(emPromptETexto).map((arquivo) => ({
    arquivo,
    de: "nem as fitness functions, nem o e2e inteiro. Do e2e, rode só os specs que cobrem o que o ticket muda.\n",
    para: "nem o e2e inteiro. Do e2e, rode só os specs que cobrem o que o ticket muda.\n   Antes de entregar, rode as fitness functions do projeto que rodam sem a suíte de testes (na Fabriquinha, `npm run fitness`) e corrija o que falhar.\n",
    motivo: MOTIVO_FITNESS_ANTES_DE_ENTREGAR,
  })),
  ...emPromptETexto("revisar_rodada").flatMap((arquivo) => [
    {
      arquivo,
      de: "3. Confira o código da worktree contra o plano e contra cada critério citado.",
      para: `3. Confira o código da worktree contra o plano e contra cada critério citado.${USE_AS_VERIFICACOES_JA_FEITAS}`,
      motivo: MOTIVO_VERIFICACOES_JA_FEITAS,
    },
    {
      arquivo,
      de: "não relance a espera turno após turno.",
      para: "não relance a espera turno após turno, nunca com `sleep` fixo nem esperando o check ou o e2e que a Fabriquinha já rodou.",
      motivo: MOTIVO_VERIFICACOES_JA_FEITAS,
    },
  ]),
  ...emPromptETexto("revisar_demanda").flatMap((arquivo) => [
    {
      arquivo,
      de: "2. Confira o código integrado da worktree contra cada critério da demanda.",
      para: `2. Confira o código integrado da worktree contra cada critério da demanda.${USE_AS_VERIFICACOES_JA_FEITAS}`,
      motivo: MOTIVO_VERIFICACOES_JA_FEITAS,
    },
    {
      arquivo,
      de: PASSO_3_DO_REVISAR_DEMANDA,
      para: `${PASSO_3_DO_REVISAR_DEMANDA}${LINHA_DO_ESTRESSE} Sem estresse, a evidência vai com \`aplicavel: false\` e a justificativa.\n`,
      motivo: MOTIVO_ESTRESSE_DESATIVADO,
    },
    {
      arquivo,
      de: "\n**Entregas:**",
      para: "\nNão espere com `sleep` fixo: para esperar um processo, espere num único comando até a condição ou um tempo limite.\n\n**Entregas:**",
      motivo: MOTIVO_VERIFICACOES_JA_FEITAS,
    },
  ]),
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
  ...emPromptETexto("revisar_demanda").map((arquivo) => ({
    arquivo,
    de: ", o plano e o resultado de cada rodada.\n2. Confira",
    para: ', o plano e o resultado de cada rodada, e a seção "Matriz de fitness functions": a Fabriquinha rodou cada fitness function na worktree da demanda, com todas as rodadas integradas, e o arquivo do log de cada linha está lá. Matriz com alguma linha fora do código 0 impede aprovar: reprove com uma rodada corretiva que conserte a linha.\n2. Confira',
    motivo: MOTIVO_MATRIZ_NA_REVISAO_DA_DEMANDA,
  })),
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
      ...["prompts/resolver_conflito.txt", "textos/src/execucao/etapas/resolver_conflito.md.txt"].flatMap((arquivo) => [
        [arquivo, "incorporando a branch base configurada", "incorporando a `branch_base` configurada"],
        [arquivo, "2. Incorpore a branch base configurada", "2. Incorpore a `branch_base` configurada"],
      ]),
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
  ...["prompts/revisar_rodada.txt", "textos/src/execucao/etapas/revisar_rodada.md.txt"].map((arquivo) => ({
    arquivo,
    de: '"caminhos": ["src/a.ts"]',
    para: '"arquivos_previstos": ["src/a.ts"]',
    motivo: MOTIVO_ARQUIVOS_PREVISTOS,
  })),
  ...(
    [
      ["cada um com seus critérios e caminhos.", "cada um com seus critérios e arquivos previstos."],
      ["com dependências e caminhos.\n", "com dependências e arquivos previstos.\n"],
      ["fica só para a revisão da demanda.\n", "fica só para a revisão da demanda.\n" + TRES_NIVEIS_NO_PLANEJAR],
    ] as const
  ).flatMap(([de, para]) =>
    emPromptETexto("planejar").map((arquivo) => ({ arquivo, de, para, motivo: MOTIVO_TRES_NIVEIS })),
  ),
  ...(
    [
      ["junto com o Auditor: dividir", "sozinho: dividir"],
      [
        "Esta sessão é interativa: o Auditor participa das decisões relevantes do plano, e você deve perguntar a ele antes de tomá-las.",
        "Esta sessão é autônoma: você decide e registra o porquê no plano; o Auditor decide no gate de aprovação do plano.",
      ],
      [
        "3. Leve ao Auditor cada decisão relevante (como dividir as rodadas, a ordem, o que fica de fora), uma por mensagem: o problema, duas ou três opções com o custo de cada uma e a sua recomendação. Espere a resposta dele antes de seguir.",
        "3. Decida sozinho cada ponto relevante (como dividir as rodadas, a ordem, o que fica de fora), sem perguntar ao Auditor: não há conversa nem resposta a esperar.",
      ],
      [
        "5. Resuma o plano na conversa, submeta-o e termine a sua resposta.\n   Não pergunte se pode submeter: o gate de aprovação do plano é onde o Auditor decide.",
        "5. Registre no campo `decisoes` do plano cada decisão tomada no passo 3, com o `motivo` e as `alternativas_descartadas`; sem decisões relevantes, `decisoes` é uma lista vazia. O plano sem o campo `decisoes` é recusado na submissão.\n6. Submeta o plano e termine a sua resposta. O gate de aprovação do plano é onde o Auditor decide.",
      ],
      ["Se reprovar, o motivo chega nesta conversa: ajuste", "Se reprovar, uma nova execução recebe o motivo: ajuste"],
      ["não tome sozinho uma decisão relevante, não implemente", "não pergunte nada ao Auditor, não implemente"],
    ] as const
  ).flatMap(([de, para]) =>
    emPromptETexto("planejar").map((arquivo) => ({ arquivo, de, para, motivo: MOTIVO_PLANEJAR_AUTONOMO })),
  ),
  ...emPromptETexto("implementar").flatMap((arquivo) =>
    (
      [
        ["só nos caminhos do ticket", "só nos arquivos previstos do ticket"],
        ["fora dos seus caminhos,", "fora dos seus arquivos previstos,"],
        ["mexa em caminhos de outros tickets", "mexa em arquivos previstos de outros tickets"],
      ] as const
    ).map(([de, para]) => ({ arquivo, de, para, motivo: MOTIVO_TRES_NIVEIS })),
  ),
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
      ["implementar", "1. Leia o plano, a descrição do ticket", "a descrição do ticket"],
      ["revisar_rodada", "1. Leia o plano, os critérios da rodada", "os critérios da rodada"],
      ["encerrar_rodada", "1. Leia o plano, as revisões", "as revisões"],
    ] as const
  ).flatMap(([etapa, de, seguinte]) =>
    emPromptETexto(etapa).map((arquivo) => ({
      arquivo,
      de,
      para: `1. Leia o plano e o desenho, nas seções "Plano da rodada" e "Desenho aprovado" quando o prompt as traz, ${seguinte}`,
      motivo: MOTIVO_PLANO_E_DESENHO_NO_PROMPT,
    })),
  ),
  ...emPromptETexto("revisar_demanda").map((arquivo) => ({
    arquivo,
    de: ", o plano e o resultado de cada rodada, e a seção",
    para: ', o plano e o desenho, nas seções "Plano da demanda" e "Desenho aprovado" quando o prompt as traz, o resultado de cada rodada, e a seção',
    motivo: MOTIVO_PLANO_E_DESENHO_NO_PROMPT,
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
  ...emPromptETexto("revisar_demanda").flatMap((arquivo) =>
    (
      [
        ["\n5. Depois", "\n6. Depois"],
        ["\n4. Analise", "\n5. Analise"],
        ["\n3. Exercite", "\n4. Exercite"],
        [
          "\n2. Confira o código integrado",
          '\n2. Se o Contexto traz "A branch da demanda parte de <branch> em <commit>", a demanda nasceu da branch de uma predecessora: meça o diff da revisão a partir desse commit (`git diff <commit>...HEAD`), e não de `origin/<branch_base>`; o que veio da predecessora não é desta demanda e fica fora da revisão.\n3. Confira o código integrado',
        ],
      ] as const
    ).map(([de, para]) => ({ arquivo, de, para, motivo: MOTIVO_PARTIDA_NA_REVISAO_DA_DEMANDA })),
  ),
  ...emPromptETexto("revisar_demanda").flatMap((arquivo) =>
    (
      [
        ["\n5. Analise", "\n6. Analise"],
        ["\n4. Exercite", "\n5. Exercite"],
        ["\n3. Confira o código integrado", `\n${PASSO_3_DO_MODO_INCREMENTAL}\n4. Confira o código integrado`],
        [PASSO_6_ANTES_DO_MODO_INCREMENTAL, PASSOS_7_E_8_DO_MODO_INCREMENTAL],
      ] as const
    ).map(([de, para]) => ({
      arquivo,
      de: comOTicketDoArquivo(arquivo, de),
      para: comOTicketDoArquivo(arquivo, para),
      motivo: MOTIVO_MODO_INCREMENTAL_NA_REVISAO_DA_DEMANDA,
    })),
  ),
  ...SKILLS_NO_MODO_INCREMENTAL.flatMap(({ arquivo, paragrafo, antes, depois }) => [
    {
      arquivo,
      de: "\n## Estrutura\n",
      para: `\n${paragrafo}\n\n## Estrutura\n`,
      motivo: MOTIVO_SKILLS_NO_MODO_INCREMENTAL,
    },
    { arquivo, de: antes, para: depois, motivo: MOTIVO_SKILLS_NO_MODO_INCREMENTAL },
  ]),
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
