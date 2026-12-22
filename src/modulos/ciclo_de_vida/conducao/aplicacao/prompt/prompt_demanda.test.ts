import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  type AgregadoDemanda,
  type TicketDemanda,
  montarRetornoAoAgente,
  tentativaAnteriorEmMemoria,
} from "../../../processo/publico.ts";
import { Endereco, EtapaTicket } from "../../../etapas/publico.ts";
import { promptDaEtapa } from "../../../../../../apoio-testes/prompt_da_etapa.ts";

const AGORA = "2026-10-11T12:00:00.000Z";
const NOVAS = EtapaTicket.options.filter((e) => e !== "entender_e_desenhar");

const ag = {
  demanda: { id: "I-206", titulo: "Busca", tipo: "problema", descricao: "A busca demora.", estado: "em_execucao" },
  tickets: [],
  decisoes: [],
  evidencias: [
    {
      demanda_id: "I-206",
      tipo: "criterios_aceite",
      em: AGORA,
      dados: {
        criterios: [
          { id: "CA-1", dado: "a", quando: "b", entao: "c" },
          { id: "CA-2", dado: "d", quando: "e", entao: "f" },
        ],
      },
    },
  ],
  rodadas: [
    {
      demanda_id: "I-206",
      rodada_id: 2,
      titulo: "Índice",
      estado: "implementar",
      estado_alterado_em: "2026-01-01T00:00:00.000Z",
      e2e: false,
      branch: "x",
    },
  ],
  dependencias_rodada: [],
  arquivos_previstos_rodada: [],
  versoes_plano: [],
  problemas: [],
  encerramentos_anteriores: [],
  criterios_citados: [{ demanda_id: "I-206", rodada_id: 2, criterio_id: "CA-2" }],
  dependencias_ticket: [{ demanda_id: "I-206", ticket_id: 3, depende_ticket_id: 1 }],
  caminhos_ticket: [{ demanda_id: "I-206", ticket_id: 3, caminho: "src/a.ts" }],
} as unknown as AgregadoDemanda;

const ticket = (etapa: string, campos: Partial<TicketDemanda> = {}) =>
  ({
    demanda_id: "I-206",
    ticket_id: 3,
    rodada_id: 2,
    titulo: "Fazer",
    descricao: "Detalhe.",
    etapa,
    ...campos,
  }) as TicketDemanda;
const base = {
  ag,
  projeto: { nome: "loja", branch_base: "main" },
  worktree: "/w",
  saida: "/s",
  skills: [] as { nome: string; descricao: string }[],
  anexos: [],
};
const devolvido = (motivoDaReprovacao: string) =>
  montarRetornoAoAgente(tentativaAnteriorEmMemoria(Endereco.doTicket("I-1", 1), { motivoDaReprovacao }));
const reaberto = (instrucao: string) =>
  montarRetornoAoAgente(tentativaAnteriorEmMemoria(Endereco.doTicket("I-1", 1), { instrucao }));
const metodoDa = (etapa: string) =>
  readFileSync(
    new URL(`../../../../sessoes/skills/partida/metodo-${etapa.replaceAll("_", "-")}/SKILL.md`, import.meta.url),
    "utf8",
  );
const montar = (
  etapa: string,
  campos: Partial<TicketDemanda> = {},
  retomada?: Parameters<typeof promptDaEtapa>[0]["retomada"],
) => promptDaEtapa({ ...base, ticket: ticket(etapa, campos), retomada });

test("as oito etapas montam com contexto da demanda, da rodada, do ticket e o modo próprio (CA-1)", () => {
  for (const etapa of NOVAS) {
    const p = montar(etapa);
    for (const trecho of [
      "I-206, Busca",
      "I-206.R2, Índice",
      "I-206.T3, Fazer",
      readFileSync(new URL(`../../../etapas/nucleo/${etapa}/${etapa}.md`, import.meta.url), "utf8").split("\n", 1)[0] ??
        "",
    ])
      assert.ok(p.includes(trecho), `${etapa}: ${trecho}`);
  }
  const p = montar("implementar");
  assert.ok(p.includes("**CA-2**") && p.includes("I-206.T1") && p.includes("`src/a.ts`"));
  assert.match(montar("planejar", { rodada_id: undefined }), /não tem rodada/);
});

test("o modo de trabalhar de cada etapa traz só Objetivo, Entregas, Quando parar e O que não fazer (I-384 CA-1)", () => {
  for (const etapa of NOVAS.filter((e) => e !== "encerrar_demanda")) {
    const prompt = montar(etapa);
    const modo = prompt.slice(prompt.indexOf("## Modo de trabalhar")).split("\n## ", 1)[0] ?? "";
    const rotulos = [...modo.matchAll(/^\*\*([^*]+):\*\*/gm)].map((m) => m[1]);
    assert.deepEqual(rotulos, ["Objetivo", "Entregas", "Quando parar", "O que não fazer"], etapa);
    assert.doesNotMatch(modo, /Passos|O que reprova|Fica fora da revisão|modo incremental|commit-base/, etapa);
  }
});

test("cada etapa com agente tem a sua skill de partida, com o nome da pasta e a descrição (I-384)", () => {
  for (const etapa of NOVAS.filter((e) => e !== "encerrar_demanda")) {
    const skill = metodoDa(etapa);
    const nome = `metodo-${etapa.replaceAll("_", "-")}`;
    assert.match(skill, new RegExp(`^---\\nname: ${nome}\\ndescription: Use ao .+\\n---\\n`), etapa);
    assert.doesNotMatch(skill, /\{(demanda|rodada|ticket)\}/, etapa);
  }
});

test("CA-4, CA-5: o prompt de nenhuma etapa traz as instruções que vão no prompt de sistema", () => {
  const persona = { nome: "Desenvolvimento", papel: "Implementa", prompt_base: "Seja direto." };
  for (const etapa of NOVAS)
    assert.doesNotMatch(
      promptDaEtapa({ ...base, ticket: ticket(etapa), persona }),
      /## (Leitura e edição|Encerrar processos|Lembrar de experiências anteriores)/,
      etapa,
    );
});

test("revisar_rodada mostra o formato do --correcoes e pede espera num único comando", () => {
  const rodada = montar("revisar_rodada");
  assert.match(rodada, /\[\{"titulo": "\.\.\.", "descricao": "\.\.\.", "arquivos_previstos": \["src\/a\.ts"\]\}\]/);
  assert.match(metodoDa("revisar_rodada"), /espere num único comando/);
});

test("o passo do --correcoes exige mudança em arquivos da worktree e exclui PR, Sonar, deploy e cópia do banco (I-295 CA-5)", () => {
  const passo = montar("revisar_rodada")
    .split("\n")
    .find((linha) => linha.includes("`--correcoes` leva"));
  assert.match(passo ?? "", /pede mudança em arquivos da worktree/);
  assert.match(metodoDa("revisar_rodada"), /corpo do PR, Sonar, deploy e cópia do banco não são correção/);
});

test("as revisões só reprovam por defeito material; o resto vira observação e, na dúvida, aprova (CA-1, CA-2, CA-3)", () => {
  for (const etapa of ["revisar_rodada", "revisar_demanda"]) {
    const prompt = metodoDa(etapa);
    assert.match(
      prompt,
      /## O que reprova\n\nSó defeito material, demonstrado por um caso concreto \(entrada, comando ou arquivo:linha e o resultado errado\): critério de aceite da (rodada|demanda) não cumprido; bug de comportamento; teste ou verificação existente removido sem cobertura equivalente; `npm run check`, integração ou e2e falhando; mudança fora do escopo do plano que altera comportamento\./,
      etapa,
    );
    assert.match(
      prompt,
      /Todo o resto é observação: redação de texto, comentário ou nome que não fere gravemente o AGENTS\.md; corpo do PR, inventário, foto ou evidência a completar; sugestão de robustez ou caso-limite além do que o critério pede; item que pertence a outra rodada\. Para observação, aprove e registre-a na evidência de comprovação, para o Auditor ver no gate do PR\. Na dúvida entre material e observação, aprove e registre a observação\./,
      etapa,
    );
    assert.match(
      montar(etapa),
      /Cada correção (do plano )?cita o critério ou o defeito material que a justifica/,
      etapa,
    );
    assert.ok(prompt.indexOf("## O que reprova") < prompt.indexOf("## Fica fora da revisão"), etapa);
  }
});

test("implementar e resolver_conflito não fazem commit nem PR (CA-2)", () => {
  for (const etapa of ["implementar", "resolver_conflito"])
    assert.match(montar(etapa), /não faz commit nem PR por conta própria/);
});

test("a falha de outro ticket ou do ambiente não trava: o implementar corrige e a revisão escala em vez de reprovar", () => {
  assert.match(metodoDa("implementar"), /Docker, containers e deploy de teste estão liberados/);
  assert.match(
    metodoDa("implementar"),
    /Se a falha vier de outro ticket ou do ambiente .* corrija a causa mesmo fora dos arquivos previstos do ticket/,
  );
  assert.match(
    metodoDa("revisar_rodada"),
    /Se o ambiente impedir outra verificação \(serviço da rodada fora do ar, contêiner, dúvida de escopo\), não reprove por isso/,
  );
  assert.match(metodoDa("revisar_rodada"), /Pergunte ao Auditor com a ferramenta `perguntar`/);
  for (const etapa of ["revisar_rodada", "revisar_demanda"]) {
    const prompt = metodoDa(etapa);
    assert.match(
      prompt,
      /## Fica fora da revisão\n\nO quality gate do SonarQube \(a Fabriquinha o confere nos tickets e o Auditor, no gate do PR\), o PR \(/,
    );
    assert.match(
      prompt,
      /o deploy e a cópia do banco real \(do Auditor e do operador\)\. Nada disso é motivo de pergunta nem de reprovação\./,
    );
    assert.match(prompt, /"verificado fora da revisão: <por quem>", e você decide pelo resto\./);
  }
  assert.match(metodoDa("revisar_rodada"), /o PR \(nasce no encerramento da rodada, depois da revisão\)/);
  assert.match(metodoDa("revisar_demanda"), /o PR \(o PR final ainda não existe nesta revisão\)/);
});

test("CA-1: planejar manda deixar fora da rodada o critério provado só no PR final, no deploy ou nos critérios gerais", () => {
  assert.match(
    metodoDa("planejar"),
    /Critério cujo ponto de prova é o PR final da demanda, o deploy ou critérios gerais do projeto \(ex\.: "PR pronto", CG-1 a CG-9\) não é citado em rodada: fica só para a revisão da demanda/,
  );
});

test("I-280 CA-5: planejar explica os três níveis de arquivos previstos, a inclusão e que mudança de rumo é correção", () => {
  const prompt = montar("planejar");
  assert.match(prompt, /cada um com seus critérios e arquivos previstos/);
  assert.match(prompt, /`arquivos_previstos` existem na demanda, em cada rodada e em cada ticket/);
  assert.match(
    prompt,
    /\(Ticket ⊆ Rodada ⊆ Demanda\)\. O plano que viola isso é recusado na submissão, com o arquivo e o nível/,
  );
  assert.match(prompt, /não há replanejamento: mudança de rumo é correção do Plano/);
  assert.doesNotMatch(prompt, /caminhos/);
});

test("CA-3, CA-4: critério que nenhuma rodada cita aparece na revisão da demanda e não na da rodada", () => {
  const soCA1 = { ...ag, criterios_citados: [{ demanda_id: "I-206", rodada_id: 2, criterio_id: "CA-1" }] };
  const prompt = (etapa: string) => promptDaEtapa({ ...base, ag: soCA1, ticket: ticket(etapa) });
  const demanda = promptDaEtapa({ ...base, ag: soCA1, ticket: ticket("revisar_demanda", { rodada_id: undefined }) });
  assert.match(demanda, /## Critérios\n[\s\S]*\*\*CA-1\*\*[\s\S]*\*\*CA-2\*\*/);
  const rodada = prompt("revisar_rodada");
  assert.ok(rodada.includes("**CA-1**") && !rodada.includes("**CA-2**"));
});

const ocorrencias = (texto: string, trecho: string): number => texto.split(trecho).length - 1;

test("CA-1: o ticket da rodada recebe só os critérios que ela cita, cada um uma vez", () => {
  const prompt = montar("implementar");
  assert.equal(ocorrencias(prompt, "dado d, quando e, então f."), 1);
  assert.doesNotMatch(prompt, /dado a, quando b|Critérios citados|Critérios de aceite da demanda/);
});

test("CA-2: o ticket sem rodada recebe todos os critérios, cada um uma vez", () => {
  for (const etapa of ["planejar", "revisar_demanda"]) {
    const prompt = montar(etapa, { rodada_id: undefined });
    assert.equal(ocorrencias(prompt, "dado a, quando b, então c."), 1, etapa);
    assert.equal(ocorrencias(prompt, "dado d, quando e, então f."), 1, etapa);
  }
});

test("CA-9: o critério cujo então termina em ponto não ganha outro", () => {
  const comPonto = {
    ...ag,
    evidencias: [{ ...ag.evidencias[0], dados: { criterios: [{ id: "CA-2", dado: "d", quando: "e", entao: "f." }] } }],
  } as unknown as AgregadoDemanda;
  const prompt = promptDaEtapa({ ...base, ag: comPonto, ticket: ticket("implementar") });
  assert.match(prompt, /então f\.\n/);
  assert.doesNotMatch(prompt, /\.\./);
});

test("planejar é autônomo, não pergunta ao Auditor e manda registrar as decisões no plano (CA-3)", () => {
  const prompt = montar("planejar");
  assert.match(prompt, /autônoma/);
  assert.match(prompt, /decisoes/);
  assert.match(prompt, /alternativas_descartadas/);
  assert.doesNotMatch(prompt, /Espere a resposta/);
});

test("devolução e reabertura trazem o motivo (CA-7)", () => {
  assert.match(montar("implementar", {}, devolvido("testes falharam")), /## Devolução[\s\S]*Motivo: testes falharam/);
  assert.match(montar("implementar", {}, reaberto("faltou X")), /## Reabertura[\s\S]*Motivo: faltou X/);
  assert.ok(!montar("implementar").includes("Motivo:"));
});

test("a devolução lista os logs completos ao fim da seção e não lista nada sem logs (CA-8, CA-9)", () => {
  const retomada = devolvido("testes falharam");
  const comLogs = promptDaEtapa({
    ...base,
    ticket: ticket("implementar"),
    retomada,
    logsDaDevolucao: ["/e/devolucao/e2e.log"],
  });
  assert.match(
    comLogs,
    /Motivo: testes falharam\n\nLog completo de cada comando que falhou[^\n]*\n\n- `\/e\/devolucao\/e2e\.log`\n\n## /,
  );
  assert.doesNotMatch(montar("implementar", {}, retomada), /Log completo de cada comando/);
});

test("a primeira execução lista os logs da devolução em seção própria (I-383 CA-3)", () => {
  const prompt = promptDaEtapa({ ...base, ticket: ticket("implementar"), logsDaDevolucao: ["/e/devolucao/ci.log"] });
  assert.match(prompt, /## Logs do que falhou\n\nLog completo do que falhou[^\n]*\n\n- `\/e\/devolucao\/ci\.log`\n\n/);
  assert.doesNotMatch(promptDaEtapa({ ...base, ticket: ticket("implementar") }), /Logs do que falhou/);
});

test("o ticket devolvido por falta de alteração traz o motivo no prompt (I-295 CA-3)", () => {
  const motivo =
    "o ticket I-1.T5 terminou sem alteração na worktree e não gera commit vazio: faça nos arquivos da worktree a correção que o ticket pede";
  assert.match(
    montar("implementar", {}, devolvido(motivo)),
    /## Devolução[\s\S]*Motivo: .*terminou sem alteração na worktree/,
  );
});

test("seção de evidências e skills vêm do catálogo", () => {
  const p = montar("revisar_rodada");
  assert.ok(p.includes("`explicacao_fitness`") && p.includes("A Fabriquinha produz"));
  assert.ok(montar("encerrar_rodada").includes("`video_demonstracao` (opcional)"));
  const vazia = montar("ajustar_resultado");
  assert.doesNotMatch(vazia, /## Evidências/);
  assert.match(vazia, /tickets corretivos da rodada I-206\.R2[^]*antes de concluir/);
  assert.ok(!vazia.includes("descartadas"));
});

test("o prompt lista todas as skills entregues, as de artefato e as instaladas, com a descrição (CA-12, CA-22)", () => {
  const skills = [
    { nome: "artefato-plano", descricao: "Como escrever o plano." },
    { nome: "revisao-sql", descricao: "Revisa SQL\n  com atenção a índices." },
  ];
  const p = promptDaEtapa({ ...base, skills, ticket: ticket("implementar") });
  assert.match(p, /- `artefato-plano`: Como escrever o plano\./);
  assert.match(p, /- `revisao-sql`: Revisa SQL com atenção a índices\./);
});

test("as skills de artefato se leem antes da evidência e as demais quando a situação da descrição aparecer (CA-8)", () => {
  const skills = [
    { nome: "artefato-plano", descricao: "Como escrever o plano." },
    { nome: "depurar-bug", descricao: "Use ao depurar um bug" },
  ];
  const p = promptDaEtapa({ ...base, skills, ticket: ticket("implementar") });
  assert.match(p, /antes de produzir a evidência:\n\n- `artefato-plano`: Como escrever o plano\.\n\n/);
  assert.match(p, /quando a situação descrita na skill aparecer:\n\n- `depurar-bug`: Use ao depurar um bug/);
  assert.doesNotMatch(p, /antes de produzir a evidência:[^]*depurar-bug[^]*quando a situação/);
});

test("sem skill de artefato o prompt não manda ler antes da evidência", () => {
  const skills = [{ nome: "depurar-bug", descricao: "Use ao depurar um bug" }];
  const p = promptDaEtapa({ ...base, skills, ticket: ticket("implementar") });
  assert.doesNotMatch(p, /antes de produzir a evidência/);
  assert.match(p, /quando a situação descrita na skill aparecer/);
});

test("sem skills entregues o prompt não tem a seção de skills", () => {
  assert.doesNotMatch(montar("implementar"), /## Skills/);
});

test("ticket 3 da I-206 na rodada 2 só usa os endereços públicos (CA-10)", () => {
  for (const etapa of NOVAS) {
    const md = readFileSync(new URL(`../../../etapas/nucleo/${etapa}/${etapa}.md`, import.meta.url), "utf8");
    for (const texto of [montar(etapa), md]) {
      assert.doesNotMatch(texto, /\bT-\d|(?<![.\w])R\d/);
      assert.doesNotMatch(texto, /fabriquinha (ticket|[i]ssue|necessidade|rodada)/);
    }
    assert.ok(montar(etapa).includes("I-206.T3"));
  }
});

test("I-364 CA-8 e CA-10: o contexto traz a branch e o commit de partida só quando a demanda os tem, e a revisão manda medir o diff deles", () => {
  const partida = { branch: "fabriquinha/I-205", commit: "a".repeat(40) };
  const daPredecessora = { ...base, ag: { ...ag, demanda: { ...ag.demanda, partida } } };
  for (const etapa of NOVAS) {
    assert.doesNotMatch(montar(etapa), /parte de fabriquinha\//, etapa);
    const prompt = promptDaEtapa({ ...daPredecessora, ticket: ticket(etapa) });
    assert.match(prompt, /parte de fabriquinha\/I-205 em a{40}/, etapa);
  }
  assert.match(
    metodoDa("revisar_demanda"),
    /parte de <branch> em <commit>.*a partir desse commit.*não de `origin\/<branch_base>`/s,
  );
});

test("etapa sem modo de trabalhar recusa nomeando a etapa (CA-9)", () => {
  assert.throws(
    () => montar("entender_e_desenhar"),
    (e: Error) => e.constructor === Error && e.message.includes("entender_e_desenhar"),
  );
});

test("sem critérios, citações, título, descrição, dependências nem caminhos, cada seção diz que está vazia", () => {
  const vazio = {
    ...ag,
    demanda: { ...ag.demanda, descricao: "" },
    evidencias: [],
    criterios_citados: [],
    dependencias_ticket: [],
    caminhos_ticket: [],
    arquivos_previstos_rodada: [],
    arquivos_previstos_demanda: [],
    versoes_plano: [],
    problemas: [],
    encerramentos_anteriores: [],
  };
  const p = promptDaEtapa({
    ...base,
    ag: vazio,
    ticket: ticket("implementar", { titulo: undefined, descricao: undefined }),
  });
  assert.ok(p.includes("sem título") && p.includes("(vazio)") && p.includes("(nenhum)") && p.includes("(nenhuma)"));
});

test("as revisões pedem revisao decidir do próprio ticket como último passo (CA-1)", () => {
  const rodada = montar("revisar_rodada");
  assert.match(rodada, /fabriquinha revisao decidir I-206\.T3 aprovar/);
  assert.match(
    rodada,
    /fabriquinha revisao decidir I-206\.T3 reprovar --motivo <texto> --defeitos <json\|-> --correcoes/,
  );
  const demanda = montar("revisar_demanda");
  assert.match(demanda, /fabriquinha revisao decidir I-206\.T3 aprovar/);
  assert.match(demanda, /fabriquinha revisao decidir I-206\.T3 reprovar --motivo <texto> --defeitos <json\|-> --plano/);
  assert.match(demanda, /--conferencia <json\|->/);
  assert.match(demanda, /cita o critério ou o defeito material que a justifica\. O defeito é citado pelo `D-n`/);
  assert.ok(!demanda.includes("--correcoes") && !rodada.includes("--plano"));
});

test("cada etapa recebe o que só ela lê: o desenho no planejar, o diff e a matriz no revisar_rodada, os não previstos e o impacto no encerrar_rodada", () => {
  const evidencia = (tipo: string, dados: object, ticket_id?: number) => ({
    demanda_id: "I-206",
    tipo,
    em: AGORA,
    dados,
    ticket_id,
  });
  const desenho = {
    resumo: "Índice invertido.",
    arquivosPrevistos: [{ caminho: "src/a.ts", acao: "criar", motivo: "o índice" }],
  };
  const linha = { descricao: "camadas", comando: "npm run fitness", duracaoMs: 1 };
  const comEvidencias = {
    ...ag,
    tickets: [
      { ticket_id: 4, rodada_id: 2, etapa: "revisar_rodada", estado: "concluido" },
      { ticket_id: 5, rodada_id: 2, etapa: "revisar_rodada", estado: "concluido" },
      { ticket_id: 6, rodada_id: 9, etapa: "revisar_rodada", estado: "concluido" },
    ],
    evidencias: [
      evidencia("desenho_solucao", { ...desenho, foraDeEscopo: ["o ranking"] }),
      evidencia(
        "matriz_fitness",
        {
          linhas: [
            { ...linha, nome: "camadas", codigoSaida: 1, estourou: false, log: "camadas.log" },
            { ...linha, nome: "ciclos", codigoSaida: null, estourou: true, log: "ciclos.log" },
          ],
        },
        3,
      ),
      evidencia(
        "arquivos_alterados",
        {
          arquivos: [
            { caminho: "src/b.ts", previsto: null },
            { caminho: "src/a.ts", previsto: "src/a.ts" },
          ],
        },
        4,
      ),
      evidencia(
        "arquivos_alterados",
        {
          arquivos: [
            { caminho: "src/a.ts", status: "M", adicionadas: 2, removidas: 1, previsto: "src/**" },
            { caminho: "logo.png", status: "A", adicionadas: null, removidas: null, previsto: null },
          ],
          previstosNaoTocados: ["src/c.ts"],
        },
        3,
      ),
    ],
  } as unknown as AgregadoDemanda;
  const anexo = (nome: string, tipo: string, ticket_id?: number) => ({
    nome,
    tipo,
    ticket_id,
    caminho: `/raiz/arquivos/${nome}`,
    mime: "text/plain",
    bytes: 1,
    sha256: "0",
  });
  const anexos = [
    anexo("d.html", "desenho_solucao"),
    anexo("camadas.log", "matriz_fitness", 3),
    anexo("outro.log", "matriz_fitness", 8),
  ];
  const montarCom = (agregado: AgregadoDemanda, etapa: string, rodada_id = 2) =>
    promptDaEtapa({ ...base, ag: agregado, anexos, ticket: ticket(etapa, { rodada_id }) });

  const planejar = montarCom(comEvidencias, "planejar");
  for (const trecho of [
    "## Desenho aprovado",
    "Índice invertido.",
    "- `src/a.ts` (criar): o índice",
    "- o ranking",
    "- `d.html`: `/raiz/arquivos/d.html`",
  ])
    assert.ok(planejar.includes(trecho), trecho);
  assert.ok(!planejar.includes("## Matriz de fitness functions"));
  const semForaDeEscopo = {
    ...comEvidencias,
    evidencias: [evidencia("desenho_solucao", { ...desenho, foraDeEscopo: [] })],
  };
  assert.match(montarCom(semForaDeEscopo as unknown as AgregadoDemanda, "planejar"), /Fora de escopo:\n\n\(nada\)/);
  assert.match(montar("planejar"), /## Desenho aprovado\n\n\(vazio\)/);

  const revisar = montarCom(comEvidencias, "revisar_rodada");
  assert.match(revisar, /- \*\*camadas\*\* \(camadas\): `npm run fitness` saiu com código 1; log `camadas\.log`/);
  assert.match(revisar, /- \*\*ciclos\*\* \(camadas\): `npm run fitness` estourou o tempo; log `ciclos\.log`/);
  assert.ok(revisar.includes("- `camadas.log`: `/raiz/arquivos/camadas.log`") && !revisar.includes("outro.log"));
  const revisarDemanda = montarCom(comEvidencias, "revisar_demanda");
  assert.match(
    revisarDemanda,
    /## Matriz de fitness functions\n[\s\S]*- \*\*camadas\*\* \(camadas\): `npm run fitness` saiu com código 1; log `camadas\.log`/,
  );
  assert.ok(
    revisarDemanda.includes("- `camadas.log`: `/raiz/arquivos/camadas.log`") && !revisarDemanda.includes("outro.log"),
  );
  assert.ok(!revisarDemanda.includes("## Arquivos alterados"));
  assert.match(revisar, /- `src\/a\.ts` \(M, \+2 −1\): src\/\*\*\n- `logo\.png` \(A, binário\): não previsto/);
  assert.match(revisar, /não tocou:\n\n- `src\/c\.ts`/);
  assert.match(montar("revisar_rodada"), /execução:\n\n\(nenhuma\)[\s\S]*você lê:\n\n\(nenhum\)/);
  assert.match(
    montar("revisar_rodada"),
    /casou:\n\n\(nenhum\)\n\nCaminhos do plano que a rodada não tocou:\n\n\(nenhum\)/,
  );

  assert.match(
    montarCom(comEvidencias, "encerrar_rodada"),
    /## Arquivos não previstos[\s\S]*mensagem do PR:\n\n\(nenhum\)/,
  );
  const soT4 = { ...comEvidencias, tickets: comEvidencias.tickets.filter((t) => t.ticket_id === 4) };
  assert.match(montarCom(soT4, "encerrar_rodada"), /mensagem do PR:\n\n- `src\/b\.ts`\n/);
  assert.match(montar("encerrar_rodada"), /mensagem do PR:\n\n\(nenhum\)/);

  const comImpacto = (impacto: string) =>
    ({ ...ag, evidencias: [evidencia("relatorio_impactos_arquitetura", { impacto })] }) as unknown as AgregadoDemanda;
  assert.match(
    montarCom(comImpacto("medio"), "encerrar_rodada"),
    /## Impacto na arquitetura\n\nmedio: escreva em `reversao` da mensagem do PR como desfazer a mudança\./,
  );
  assert.match(montarCom(comImpacto("baixo"), "encerrar_rodada"), /baixo: `reversao` é opcional/);
  assert.match(montar("encerrar_rodada"), /a demanda não tem relatório de impactos: `reversao` é opcional/);
});

test("revisar_rodada lista as recusas anteriores da rodada com motivo, corretivos e perguntas respondidas (I-294 CA-1 a CA-5)", () => {
  const t = (ticket_id: number, etapa: string, rodada_id = 2) => ({ ticket_id, rodada_id, etapa, estado: "concluido" });
  const recusa = (ticket_id: number, motivo: string) => ({ ticket_id, resultado: "reprovado", motivo });
  const comHistorico = {
    ...ag,
    tickets: [
      t(4, "revisar_rodada"),
      t(5, "implementar"),
      t(6, "revisar_rodada"),
      t(7, "encerrar_rodada"),
      t(3, "revisar_rodada", 9),
    ],
    decisoes: [
      recusa(6, "o teste de X quebrou Y"),
      recusa(4, "falta teste de X"),
      recusa(7, "reverter docs/x.md"),
      { ticket_id: 4, resultado: "aprovado" },
      recusa(3, "de outra rodada"),
    ],
  } as unknown as AgregadoDemanda;
  const perguntas = new Map([
    [4, [{ pergunta: "Como confiro o Sonar?", resposta: "fica com o Auditor no gate do PR" }]],
  ]);
  const revisaoSeguinte = (campos: Partial<TicketDemanda>) =>
    promptDaEtapa({
      ...base,
      ag: comHistorico,
      perguntasDasRevisoesAnteriores: perguntas,
      ticket: ticket("revisar_rodada", { ticket_id: 8, ...campos }),
    });
  const prompt = revisaoSeguinte({});
  const secao = prompt.split("## Revisões anteriores da rodada")[1]?.split("## Arquivos alterados")[0] ?? "";
  assert.match(secao, /I-206\.T4 \(revisar_rodada\), reprovado: falta teste de X\n {2}- Corretivos: I-206\.T5\n/);
  assert.ok(secao.indexOf("I-206.T4") < secao.indexOf("I-206.T6"));
  assert.match(secao, /I-206\.T6 \(revisar_rodada\), reprovado: o teste de X quebrou Y\n- I-206\.T7/);
  assert.match(secao, /I-206\.T7 \(encerrar_rodada\), reprovado: reverter docs\/x\.md/);
  assert.match(secao, /Pergunta: Como confiro o Sonar\?\n {4}Resposta: fica com o Auditor no gate do PR/);
  assert.ok(!secao.includes("de outra rodada"));
  assert.ok(!secao.includes("T6 (revisar_rodada), reprovado: o teste de X quebrou Y\n  - Corretivos"));

  assert.match(montar("revisar_rodada"), /## Revisões anteriores da rodada\n\n.*\n\n\(nenhuma\)/s);
  const semPerguntas = promptDaEtapa({
    ...base,
    ag: comHistorico,
    ticket: ticket("revisar_rodada", { ticket_id: 8 }),
  });
  assert.ok(semPerguntas.includes("reprovado: falta teste de X") && !semPerguntas.includes("Pergunta:"));
});

test("só o revisar_rodada traz as revisões anteriores (I-294 CA-7)", () => {
  for (const etapa of NOVAS.filter((e) => e !== "revisar_rodada"))
    assert.ok(!montar(etapa).includes("Revisões anteriores da rodada"), etapa);
});

test("o modo do revisar_rodada manda conferir os motivos anteriores e proíbe reabrir o decidido (I-294 CA-8)", () => {
  const modo = metodoDa("revisar_rodada");
  assert.match(
    modo,
    /2\. Confira primeiro, na seção "Revisões anteriores da rodada", se cada motivo anterior foi resolvido e se o diff dos tickets corretivos \(`git log --grep`/,
  );
  assert.match(
    modo,
    /O que uma revisão anterior ou o Auditor já decidiu, inclusive nas respostas às perguntas listadas, não se reabre/,
  );
  assert.match(modo, /Isso não impede reprovar de novo um motivo anterior que continua sem correção/);
});

test("as revisões recebem o que a Fabriquinha já verificou no último commit de cada rodada, com comandos e logs", () => {
  const implementar = (ticket_id: number, rodada_id: number) => ({ ticket_id, rodada_id, etapa: "implementar" });
  const verificacao = (tipo: string, ticket_id: number, dados: object) => ({
    demanda_id: "I-206",
    ticket_id,
    tipo,
    em: AGORA,
    dados,
  });
  const comCommits = {
    ...ag,
    rodadas: [...ag.rodadas, { ...ag.rodadas[0], rodada_id: 5 }],
    tickets: [implementar(1, 2), implementar(2, 2), implementar(4, 2), implementar(6, 5)],
    evidencias: [
      verificacao("execucao_testes", 2, { comandos: [{ comando: "npm run check", codigoSaida: 1 }] }),
      verificacao("execucao_testes", 2, { comandos: [{ comando: "npm run check", codigoSaida: 0 }] }),
      verificacao("matriz_fitness", 2, { linhas: [] }),
    ],
  } as unknown as AgregadoDemanda;
  const log = (nome: string, caminho: string) => ({
    nome,
    tipo: "execucao_testes",
    ticket_id: 2,
    caminho,
    mime: "text/plain",
    bytes: 1,
    sha256: "0",
  });
  const commitsDosTickets = new Map([
    [1, "a".repeat(40)],
    [2, "b".repeat(40)],
    [6, "c".repeat(40)],
  ]);
  const montarCom = (etapa: string) =>
    promptDaEtapa({
      ...base,
      ag: comCommits,
      ticket: ticket(etapa),
      commitsDosTickets,
      anexos: [log("teste-..log", "/raiz/velho.log"), log("teste-..log", "/raiz/novo.log")],
    });

  const rodada = montarCom("revisar_rodada");
  assert.match(
    rodada,
    new RegExp(
      "## Verificações já feitas\n\n.*HEAD\\^\\{tree\\}.*\n\n" +
        `- I-206\\.R2: último commit I-206\\.T2, \`${"b".repeat(40)}\`\n` +
        "  - `execucao_testes`: evidência aceita \\(`npm run check` saiu com 0\\); logs: `/raiz/novo.log`\n" +
        "  - `matriz_fitness`: evidência aceita; logs: \\(nenhum\\)\n" +
        "  - `relatorio_sonar`: sem evidência aceita; logs: \\(nenhum\\)\n\n",
    ),
  );
  assert.doesNotMatch(rodada, /I-206\.R5/);
  assert.match(
    montarCom("revisar_demanda"),
    new RegExp(`- I-206\\.R5: último commit I-206\\.T6, \`${"c".repeat(40)}\``),
  );
  assert.match(montar("revisar_demanda"), /## Verificações já feitas\n\n.*\n\n\(nenhuma\)/);
  assert.doesNotMatch(montar("implementar"), /## Verificações já feitas/);
});

test("o prompt não leva o caminho do banco: o agente fala com a Fabriquinha pela API", () => {
  for (const etapa of NOVAS) assert.doesNotMatch(montar(etapa), /fabriquinha\.db/);
});

const planoGravado = {
  demanda_id: "I-206",
  criterios: ["CA-1", "CA-2"],
  decisoes: [
    { decisao: "Usar índice parcial", motivo: "a busca filtra por estado", alternativas_descartadas: [] },
    { decisao: "Manter a API", motivo: "os clientes já a usam", alternativas_descartadas: [] },
  ],
  arquivos_previstos: ["src/a.ts"],
  rodadas: [],
  tickets: [],
};
const ticketDoAgregado = (ticket_id: number, rodada_id: number, titulo: string) => ({
  demanda_id: "I-206",
  ticket_id,
  rodada_id,
  titulo,
  etapa: "implementar",
  descricao: `DESCRICAO-LONGA-${titulo}`,
});
const agComPlanoEDesenho = {
  ...ag,
  tickets: [
    ticketDoAgregado(1, 1, "Base"),
    ticketDoAgregado(2, 2, "Índice"),
    ticketDoAgregado(3, 2, "Fazer"),
    ticketDoAgregado(4, 3, "Corretivo da revisão integral"),
  ],
  rodadas: [
    ...ag.rodadas,
    { ...ag.rodadas[0], rodada_id: 1, titulo: "Base" },
    { ...ag.rodadas[0], rodada_id: 3, titulo: "Correção integral" },
  ],
  dependencias_rodada: [{ demanda_id: "I-206", rodada_id: 2, depende_rodada_id: 1 }],
  arquivos_previstos_rodada: [
    { demanda_id: "I-206", rodada_id: 2, caminho: "src/a.ts" },
    { demanda_id: "I-206", rodada_id: 3, caminho: "src/corretiva.ts" },
  ],
  versoes_plano: [
    { demanda_id: "I-206", numero: 1, origem: "aprovacao_do_planejamento", criada_em: AGORA, dados: planoGravado },
  ],
  evidencias: [
    ...ag.evidencias,
    {
      demanda_id: "I-206",
      tipo: "desenho_solucao",
      em: AGORA,
      dados: { resumo: "Um índice parcial.", arquivosPrevistos: [], foraDeEscopo: ["Mudar a API", "Migrar dados"] },
    },
  ],
} as unknown as AgregadoDemanda;
const anexoDoDesenho = { nome: "desenho.html", caminho: "/saida/desenho.html", tipo: "desenho_solucao" };
const montarComPlanoEDesenho = (etapa: string, campos: Partial<TicketDemanda> = {}) =>
  promptDaEtapa({ ...base, ag: agComPlanoEDesenho, ticket: ticket(etapa, campos), anexos: [anexoDoDesenho] });

test("o implementar traz o plano da rodada com os outros tickets sem descrição, e a do próprio ticket fica na seção Ticket (I-375 CA-1, CA-2)", () => {
  const prompt = montarComPlanoEDesenho("implementar");
  assert.match(prompt, /## Plano da rodada\n\n### I-206\.R2, Índice/);
  assert.doesNotMatch(prompt, /Critérios citados/);
  assert.match(prompt, /- I-206\.R1, Base/);
  assert.match(prompt, /- I-206\.T2, Índice\n {2}- Dependências: \(nenhuma\)/);
  assert.match(prompt, /- I-206\.T3, Fazer\n {2}- Dependências: I-206\.T1/);
  assert.equal(ocorrencias(prompt, "Caminhos:"), 1);
  assert.equal(ocorrencias(prompt, "`src/a.ts`"), 1);
  assert.doesNotMatch(prompt, /DESCRICAO-LONGA/);
  assert.match(prompt, /## Ticket\n\nI-206\.T3, Fazer \(etapa implementar\)\n\nDetalhe\./);
  assert.doesNotMatch(prompt, /## Plano da demanda/);
});

test("o ticket sem rodada recebe o plano da demanda inteira", () => {
  const prompt = montarComPlanoEDesenho("implementar", { rodada_id: undefined });
  assert.match(prompt, /## Plano da demanda/);
  assert.doesNotMatch(prompt, /## Plano da rodada/);
});

test("implementar, resolver_conflito, revisar_rodada, encerrar_rodada e revisar_demanda trazem as decisões e o desenho (I-375 CA-3, CA-4)", () => {
  for (const etapa of ["implementar", "resolver_conflito", "revisar_rodada", "encerrar_rodada", "revisar_demanda"]) {
    const prompt = montarComPlanoEDesenho(etapa);
    assert.match(prompt, /- Usar índice parcial \(motivo: a busca filtra por estado\)/, etapa);
    assert.match(prompt, /- Manter a API \(motivo: os clientes já a usam\)/, etapa);
    assert.match(
      prompt,
      /## Desenho aprovado\n\nUm índice parcial\.\n\nFora de escopo:\n\n- Mudar a API\n- Migrar dados\n\nO HTML do desenho.*\n\n- `desenho\.html`: `\/saida\/desenho\.html`/,
      etapa,
    );
  }
});

test("o plano é o da rodada nas etapas da rodada e o da demanda no revisar_demanda, com a rodada corretiva (I-375 CA-5)", () => {
  for (const etapa of ["resolver_conflito", "revisar_rodada", "encerrar_rodada"])
    assert.match(montarComPlanoEDesenho(etapa), /## Plano da rodada/, etapa);
  const prompt = montarComPlanoEDesenho("revisar_demanda", { rodada_id: undefined });
  assert.match(prompt, /## Plano da demanda/);
  for (const r of ["R1, Base", "R2, Índice", "R3, Correção integral"])
    assert.match(prompt, new RegExp(`### I-206\\.${r}`));
  assert.match(prompt, /- I-206\.T4, Corretivo da revisão integral/);
  assert.match(prompt, /- `src\/corretiva\.ts`/);
  assert.doesNotMatch(prompt, /## Plano da rodada/);
});

test("o ticket corretivo recebe o plano da rodada dele com o arquivo acrescentado (I-375 CA-6)", () => {
  const corretivo = ticket("implementar", { ticket_id: 4, rodada_id: 3 });
  const prompt = promptDaEtapa({ ...base, ag: agComPlanoEDesenho, ticket: corretivo });
  assert.match(prompt, /### I-206\.R3, Correção integral/);
  assert.match(prompt, /- I-206\.T4, Corretivo da revisão integral/);
  assert.match(prompt, /- `src\/corretiva\.ts`/);
});

test("sem plano aprovado e sem desenho, as seções somem e o prompt não ganha linha vazia (I-375 CA-7)", () => {
  for (const etapa of ["implementar", "revisar_rodada", "encerrar_rodada", "revisar_demanda"])
    assert.doesNotMatch(montar(etapa), /## Plano da (rodada|demanda)|## Desenho aprovado/, etapa);
  assert.doesNotMatch(montar("implementar"), /\n\n\n/);
});

test("o prompt abre com a seção Quem você é, com o nome, o papel e o prompt base da persona (I-344 CA-5)", () => {
  const persona = { nome: "Revisão", papel: "Revisa a rodada", prompt_base: "Seja cético com testes que não falham." };
  const prompt = promptDaEtapa({ ...base, ticket: ticket("revisar_rodada"), persona });
  assert.ok(
    prompt.startsWith(
      "## Quem você é\n\nRevisão, Revisa a rodada\n\nSeja cético com testes que não falham.\n\n# Contexto",
    ),
  );
});

test("o prompt base vazio ou só de espaços não cria a seção Quem você é (I-344 CA-6)", () => {
  for (const prompt_base of ["", "  \n "]) {
    const prompt = promptDaEtapa({
      ...base,
      ticket: ticket("implementar"),
      persona: { nome: "Desenvolvimento", papel: "Implementa", prompt_base },
    });
    assert.ok(prompt.startsWith("# Contexto"));
    assert.doesNotMatch(prompt, /Quem você é/);
  }
  assert.doesNotMatch(montar("implementar"), /Quem você é/);
});

test("CA-9: a seção Sua memória vem depois de Quem você é e traz o memoria.md inteiro; sem memoria.md, sem seção", () => {
  const persona = { nome: "Desenvolvimento", papel: "Implementa", prompt_base: "Seja direto." };
  const memoria = Array.from({ length: 40 }, (_, i) => `- regra ${String(i + 1)}`).join("\n");
  const prompt = promptDaEtapa({ ...base, ticket: ticket("implementar"), persona, memoria });
  assert.ok(prompt.includes(`Seja direto.\n\n## Sua memória\n\n${memoria}\n\n# Contexto`));
  assert.doesNotMatch(promptDaEtapa({ ...base, ticket: ticket("implementar"), persona }), /Sua memória/);
});

const skillDaEquipe = (nome: string) =>
  readFileSync(new URL(`../../../../sessoes/skills/equipe/${nome}/SKILL.md`, import.meta.url), "utf8");

test("revisar-rodada e revisar-demanda trazem a decisão como último passo e a espera num único comando (I-391 CA-8, CA-9)", () => {
  for (const nome of ["revisar-rodada", "revisar-demanda"]) {
    const skill = skillDaEquipe(nome);
    assert.match(skill, /Depois das evidências aceitas, registre a decisão como último passo/, nome);
    assert.match(skill, /espere num único comando, até a condição ou um tempo limite; nunca com `sleep` fixo/, nome);
    assert.match(skill, /motivo anterior que continua sem correção reprova de novo/, nome);
  }
});

test("revisar-rodada pede uma correção por ticket corretivo e --defeitos com criterio CA-n ou sem criterio (I-391 CA-8)", () => {
  const skill = skillDaEquipe("revisar-rodada");
  assert.match(skill, /uma correção por ticket corretivo, cada uma pedindo mudança em arquivos da worktree/);
  assert.match(skill, /--defeitos <json\|->/);
  assert.match(skill, /quando descumpre um critério, `criterio` \(`CA-n`\)/);
  assert.match(skill, /Defeito de qualidade vai sem `criterio`/);
});

test("revisar-demanda reprova com o plano de correção e a lista de defeitos (I-391 CA-9)", () => {
  assert.match(skillDaEquipe("revisar-demanda"), /reprove com o plano de correção da demanda e a lista de defeitos/);
});

const DESCRICAO_LONGA = "## Problema\nA busca demora.\n\n## Decisões travadas com o usuário\n- Usar índice.";
const agComObjetivo = (objetivo?: string) =>
  ({ ...ag, demanda: { ...ag.demanda, descricao: DESCRICAO_LONGA, objetivo } }) as unknown as AgregadoDemanda;
const montarComObjetivo = (etapa: string, objetivo?: string) =>
  promptDaEtapa({ ...base, ag: agComObjetivo(objetivo), ticket: ticket(etapa) });

test("CA-5, CA-6: as etapas de execução recebem endereço, título, tipo e objetivo no lugar da descrição", () => {
  for (const etapa of ["implementar", "resolver_conflito", "ajustar_resultado"]) {
    const prompt = montarComObjetivo(etapa, "Busca rápida");
    assert.ok(
      prompt.includes(
        "I-206, Busca (problema)\n\nBusca rápida\n\nA descrição completa está em `fabriquinha demanda ver`.",
      ),
      etapa,
    );
    assert.doesNotMatch(prompt, /## Problema|Decisões travadas com o usuário|Usar índice/, etapa);
  }
});

test("CA-7: planejar e as revisões recebem a descrição completa, mesmo com objetivo", () => {
  for (const etapa of ["planejar", "revisar_rodada", "revisar_demanda"]) {
    const prompt = montarComObjetivo(etapa, "Busca rápida");
    assert.ok(prompt.includes(DESCRICAO_LONGA), etapa);
    assert.doesNotMatch(prompt, /A descrição completa está em/, etapa);
  }
});

test("CA-8: a demanda sem objetivo recebe a descrição completa na etapa de execução", () => {
  for (const etapa of ["implementar", "resolver_conflito", "ajustar_resultado"])
    assert.ok(montarComObjetivo(etapa).includes(DESCRICAO_LONGA), etapa);
});
