import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { PaginaDaDemanda, PendenciaDoInicio } from "../../../system/api/contrato/demanda.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";
import { diaMes, escapar, hora } from "../../apresentacao/render.ts";
import { type ArtefatoMedido, enderecoDoVisualizador } from "../visualizador/visualizador.ts";
import { pagina } from "./demandas.ts";
import { ancoraDoArtefato, leituraDaEvidencia, tamanhoDoArquivo } from "./artefatos-da-demanda.ts";

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));

type Evidencia = PaginaDaDemanda["evidencias"][number];
type Ticket = PaginaDaDemanda["tickets"][number];
type Rodada = PaginaDaDemanda["rodadas"][number];

const EM = "2026-01-01T12:00:00.000Z";
const USO = { modelos: [], custo: { conhecido: 0, trabalhosSemCusto: 0, trabalhosComCustoEstimado: 0 } };
const ANEXO_IMAGEM = "/api/demandas/I-206/anexos/aaa?tipo=comportamento&ticket=1";
const ANEXO_TEXTO = "/api/demandas/I-206/anexos/bbb?tipo=comportamento&ticket=1";
const ANEXO_VIDEO = "/api/demandas/I-206/anexos/ccc?tipo=comportamento&ticket=1";
const ANEXO_HTML = "/api/demandas/I-206/anexos/ddd?tipo=desenho_solucao";

const medido = (artefato: ArtefatoMedido): string => `data-artefato="${escapar(JSON.stringify(artefato))}"`;

const ACAO_DO_TIPO: Record<PendenciaDoInicio["tipo"], PendenciaDoInicio["acao_esperada"]> = {
  gate_humano: "decidir_gate",
  item_bloqueado: "reabrir_com_instrucao",
  retomada_automatica: "reabrir_com_instrucao",
  dialogo_do_agente: "responder",
  revisao_parada: "reabrir_com_instrucao",
  acao_externa: "integrar_na_plataforma",
  resposta_a_comentario: "responder",
  despacho_parado: "executar",
};

/** Uma Pendência como o servidor a manda; o `motivo` é o texto pronto. */
const pendencia = (tipo: PendenciaDoInicio["tipo"], itemDaPendencia: string, motivo = "motivo"): PendenciaDoInicio => ({
  tipo,
  item: itemDaPendencia,
  motivo,
  acao_esperada: ACAO_DO_TIPO[tipo],
  fase: "desenvolvimento",
  desde: "2026-11-05T10:00:00.000Z",
  demanda: itemDaPendencia.split(".")[0] ?? itemDaPendencia,
  projeto: "loja",
  titulo: "t",
  destrava: 0,
});

const dadosDaPagina = (resto: Partial<PaginaDaDemanda> = {}): PaginaDaDemanda => ({
  pendencias: [],
  demanda: {
    id: "I-206",
    projeto: "loja",
    titulo: "Demanda <I-206>",
    tipo: "funcionalidade",
    descricao: "Corrigir <b>",
    estado: "em_execucao",
    terminal: false,
    arquivavel: false,
  },
  rodadas: [],
  tickets: [],
  tempo_por_etapa: [],
  decisoes: [],
  execucoes: [],
  commits: [],
  respostas_automaticas: [],
  reprocessamentos: [],
  comentarios_do_pr: [],
  problemas: [],
  encerramentos_anteriores: [],
  evidencias: [],
  encerramento: { passos: [], limpeza_pendente: [] },
  dependencias: [],
  dependentes: [],
  uso: { ...USO, textoDoCusto: "US$ 1,50" },
  ...resto,
});

/** A demanda da página no estado pedido, com a classificação que a API entrega. */
const demandaNoEstado = (
  estado: PaginaDaDemanda["demanda"]["estado"],
  resto: Partial<PaginaDaDemanda["demanda"]> = {},
): PaginaDaDemanda["demanda"] => ({
  ...dadosDaPagina().demanda,
  estado,
  terminal: ["concluida", "arquivada", "cancelada"].includes(estado),
  arquivavel: estado === "concluida",
  ...resto,
});

const ticketDe = (ref: string, etapa: Ticket["etapa"], resto: Partial<Ticket> = {}): Ticket => ({
  ref,
  etapa,
  estado: "concluido",
  satisfaz_dependencia: true,
  elegivel: false,
  ...resto,
});

const rodadaDe = (ref: string, estado: Rodada["estado"], resto: Partial<Rodada> = {}): Rodada => ({
  ref,
  titulo: `rodada ${ref}`,
  estado,
  ticket_atual_por_etapa: {},
  ...resto,
});

const evidenciaDe = (tipo: string, dadosDaEvidencia: unknown, resto: Partial<Evidencia> = {}): Evidencia => ({
  tipo,
  em: EM,
  persona: null,
  dados: dadosDaEvidencia,
  anexos: [],
  ...resto,
});

/** O trecho do HTML que começa em `marca` e vai até a próxima seção ou linha de rodada. */
const trecho = (html: string, marca: string): string => {
  const inicio = html.indexOf(marca);
  assert.notEqual(inicio, -1, `${marca} não está na página`);
  const fim = html.slice(inicio + 1).search(/<section|<details/);
  return html.slice(inicio, fim === -1 ? undefined : inicio + 1 + fim);
};

/** O trecho do ticket: do `<li>` dele até o fim do item. */
const doTicket = (html: string, ref: string): string => {
  const inicio = html.indexOf(`<li class="dm-ticket" id="${ref}">`);
  assert.notEqual(inicio, -1, `${ref} não está na página`);
  return html.slice(inicio, html.indexOf("</div></li>", inicio));
};

test("a página vazia traz o cabeçalho, as fases, o sobre e os fatos, sem seções vazias", () => {
  const html = pagina(dadosDaPagina());
  assert.match(
    html,
    /<span class="dm-trilha"><a href="\/home">← Para você<\/a> \/ <a href="\/projects\/loja">loja<\/a> \/ <span class="id">I-206<\/span><\/span>/,
  );
  assert.match(html, /<h1>Demanda &#60;I-206&#62;<\/h1>/);
  assert.match(
    html,
    /<div class="dm-linha dm-cabeca-fatos"><span class="pill pill-rodando">Execução<\/span><span>funcionalidade<\/span><span aria-hidden="true">·<\/span><span><span class="dm-so-leitor">Custo <\/span>US\$ 1,50<\/span><\/div>/,
  );
  assert.match(
    html,
    /<aside class="dm-lateral" aria-label="Detalhes da demanda"><dl class="dm-fatos"><dt>Custo<\/dt> <dd>US\$ 1,50<\/dd><\/dl>/,
  );
  assert.match(html, /<div class="md dm-sobre-resumo"><p>Corrigir &lt;b&gt;<\/p>\n<\/div><\/section>/);
  assert.doesNotMatch(
    html,
    /dm-conversar|dm-aguarda|dm-painel-decisao|dm-andamento|dm-encerramento|dm-artefatos|dm-quem-fez|Depende de|Critérios|data-sobre/,
  );
});

test("o cabeçalho conta os tickets que valem e mostra o custo que a rota entrega, com ≥ e o aviso", () => {
  const com = (tickets: Ticket[]) =>
    pagina(dadosDaPagina({ tickets, uso: { ...USO, textoDoCusto: "≥ US$ 4,20 (1 sessão sem custo)" } }));
  assert.match(com([ticketDe("I-206.T1", "planejar")]), /<span>1 de 1 ticket<\/span>/);
  const varios = com([
    ticketDe("I-206.T1", "planejar"),
    ticketDe("I-206.T2", "planejar", { estado: "aberto" }),
    ticketDe("I-206.T3", "planejar", { estado: "cancelado" }),
  ]);
  assert.match(varios, /<span>1 de 2 tickets<\/span>/);
  assert.match(varios, /Custo <\/span>≥ US\$ 4,20 \(1 sessão sem custo\)<\/span>/);
});

test("Conversar com o agente leva à sessão do pi de pé, senão à do ticket em execução, senão à última; sem sessão, some", () => {
  const sessao = (ticketDaDemanda: Ticket) => ({ ...ticketDaDemanda, sessao: `s/${ticketDaDemanda.ref}` });
  const conversa = (tickets: Ticket[]) => trecho(pagina(dadosDaPagina({ tickets })), '<a class="dm-conversar"');
  const planejar = sessao(ticketDe("I-206.T1", "planejar"));
  const executando = sessao(ticketDe("I-206.T2", "implementar", { estado: "em_execucao" }));
  const comPi = sessao(ticketDe("I-206.T3", "ajustar_resultado", { estado: "em_execucao", pi_ativo: true }));
  const ultimo = sessao(ticketDe("I-206.T4", "revisar_rodada"));
  assert.match(
    conversa([planejar, executando, comPi, ultimo]),
    /href="\/sessions\/s%2FI-206\.T3">[\s\S]*Conversar com o agente<\/span><span class="dm-conversar-detalhe">Sessão em aberto · I-206\.T3 /,
  );
  assert.match(conversa([planejar, executando, ultimo]), /href="\/sessions\/s%2FI-206\.T2"/);
  assert.match(conversa([planejar, ultimo, ticketDe("I-206.T5", "planejar")]), /href="\/sessions\/s%2FI-206\.T4"/);
  assert.doesNotMatch(pagina(dadosDaPagina({ tickets: [ticketDe("I-206.T1", "planejar")] })), /dm-conversar/);
});

test("as fases: feitas, a atual com o que acontece nela, os gates dentro delas; aguarda em âmbar; concluída completa e cancelada some", () => {
  const com = (estado: PaginaDaDemanda["demanda"]["estado"], resto: Partial<PaginaDaDemanda> = {}) =>
    pagina(dadosDaPagina({ demanda: demandaNoEstado(estado), ...resto }));
  const execucao = com("em_execucao", {
    rodadas: [rodadaDe("I-206.R1", "concluida"), rodadaDe("I-206.R2", "implementar")],
  });
  assert.equal(execucao.match(/<li class="dm-fase /g)?.length, 5);
  assert.match(
    execucao,
    /<li class="dm-fase dm-fase-feita"><span class="dm-fase-barra"><span class="dm-fase-gate" title="Aprovação da demanda"><\/span><\/span><span class="dm-fase-nome">Registro<\/span><\/li>/,
  );
  assert.match(
    execucao,
    /<li class="dm-fase dm-fase-atual" aria-current="step"><span class="dm-fase-barra"><span class="dm-fase-gate" title="Aprovação do PR"><\/span><\/span><span class="dm-fase-nome">Execução · R2<\/span>/,
  );
  assert.match(
    execucao,
    /<li class="dm-fase dm-fase-futura"><span class="dm-fase-barra"><\/span><span class="dm-fase-nome">Encerramento<\/span>/,
  );
  assert.match(com("em_execucao"), /<span class="dm-fase-nome">Execução<\/span>/);
  assert.match(
    com("gate_demanda", { pendencias: [pendencia("gate_humano", "I-206")] }),
    /<li class="dm-fase dm-fase-aguarda" aria-current="step">[\s\S]*?<span class="dm-fase-nome">Registro · Aprovação da demanda<\/span>/,
  );
  assert.match(com("planejar"), /dm-fase-atual" aria-current="step">[\s\S]*?Planejamento<\/span>/);
  for (const estado of ["arquivada", "concluida"] as const) {
    assert.equal(com(estado).match(/dm-fase-feita/g)?.length, 5);
    assert.doesNotMatch(com(estado), /aria-current/);
  }
  assert.doesNotMatch(com("cancelada"), /dm-fases/);
});

test("Sobre a demanda resume pela seção Problema, ou pelo primeiro parágrafo, e expande no lugar", () => {
  const sobre = (descricao: string) =>
    trecho(pagina(dadosDaPagina({ demanda: demandaNoEstado("em_execucao", { descricao }) })), 'class="dm-sobre"');
  const comProblema = sobre(
    "# Título\n\nIntro.\n\n## Problema\n\nO boot **morre**.\n\nCom 403.\n\n## Decisões\n\n- uma",
  );
  assert.match(
    comProblema,
    /<div class="md dm-sobre-resumo"><p>O boot <strong>morre<\/strong>\.<\/p>\n<p>Com 403\.<\/p>\n<\/div>/,
  );
  assert.match(comProblema, /<div class="md dm-sobre-completa" hidden><h1>Título<\/h1>/);
  assert.match(
    comProblema,
    /<button type="button" class="link dm-sobre-alternar" data-sobre aria-expanded="false">Ler a descrição completa<\/button>/,
  );
  assert.match(sobre("## Problema:\nSó o problema."), /dm-sobre-resumo"><p>Só o problema\.<\/p>/);
  assert.match(
    sobre("## Problema\n\n## Outra\n\nPrimeiro.\n\nSegundo."),
    /dm-sobre-resumo"><p>Primeiro\.<\/p>\n<\/div><div class="md dm-sobre-completa"/,
  );
  assert.doesNotMatch(sobre("Só uma linha."), /data-sobre/);
});

test("Sobre a demanda mostra o objetivo, escapado, acima do resumo, e nada quando a demanda não tem objetivo", () => {
  const sobre = (objetivo?: string) =>
    trecho(
      pagina(dadosDaPagina({ demanda: demandaNoEstado("em_execucao", objetivo === undefined ? {} : { objetivo }) })),
      'class="dm-sobre"',
    );
  const comObjetivo = sobre("Prompts <menores>");
  assert.match(
    comObjetivo,
    /<p class="dm-sobre-objetivo"><strong>Objetivo:<\/strong> Prompts &#60;menores&#62;<\/p><div class="md dm-sobre-resumo">/,
  );
  assert.doesNotMatch(sobre(), /dm-sobre-objetivo/);
});

test("I-478 CA-12: Sobre a demanda mostra tipo, número e título de cada item do Boards, com link, escapados", () => {
  const sobre = (itens_do_boards?: PaginaDaDemanda["demanda"]["itens_do_boards"]) =>
    trecho(
      pagina(dadosDaPagina({ demanda: demandaNoEstado("em_execucao", itens_do_boards ? { itens_do_boards } : {}) })),
      'class="dm-sobre"',
    );
  const comItens = sobre([
    { numero: 7, tipo: "Bug", titulo: "Boot <morre>", link: "https://dev.azure.com/o/p/_workitems/edit/7?a=1&b=2" },
    { numero: 8, tipo: "<Task>", titulo: "Trocar a chave", link: "https://dev.azure.com/o/p/_workitems/edit/8" },
  ]);
  assert.match(
    comItens,
    /<li><a class="link" href="https:\/\/dev\.azure\.com\/o\/p\/_workitems\/edit\/7\?a=1&#38;b=2" target="_blank" rel="noopener">Bug 7 ↗<\/a> · Boot &#60;morre&#62;<\/li>/,
  );
  assert.match(comItens, />&#60;Task&#62; 8 ↗<\/a> · Trocar a chave<\/li>/);
  assert.doesNotMatch(sobre(), /dm-sobre-itens/);
});

test("Aguarda você mostra as Pendências fora dos painéis e liga cada uma ao lugar onde o Auditor resolve", () => {
  const html = pagina(
    dadosDaPagina({
      demanda: demandaNoEstado("gate_planejamento"),
      pendencias: [
        pendencia("gate_humano", "I-206", "Aprovação do planejamento aguarda decisão"),
        pendencia("gate_humano", "I-206.R1", "PR #7 da rodada aguarda decisão"),
        pendencia("dialogo_do_agente", "I-206.R2", "A sessão de ajustes do resultado aguarda o Auditor"),
        pendencia("item_bloqueado", "I-206.T1", "Tentativas esgotadas: <x>"),
        pendencia("despacho_parado", "I-206.T2"),
        pendencia("dialogo_do_agente", "I-206.T4", "O agente pergunta: seguir?"),
        pendencia("revisao_parada", "I-206", "A revisão integral não começou"),
        pendencia("acao_externa", "I-206", "Integrar o PR final #9 na plataforma"),
        pendencia("resposta_a_comentario", "I-206"),
      ],
    }),
  );
  const aguarda = trecho(html, "dm-aguarda");
  assert.match(aguarda, /href="#titulo-comentarios-do-pr">Decidir a resposta I-206: motivo ↓/);
  assert.doesNotMatch(aguarda, /aguarda decisão/);
  assert.match(aguarda, /href="#ajustes-I-206\.R2">Responder I-206\.R2: A sessão de ajustes/);
  assert.match(aguarda, /href="#I-206\.T1">Reabrir o ticket I-206\.T1: Tentativas esgotadas: &#60;x&#62; ↓/);
  assert.match(aguarda, /href="#I-206\.T2">Executar I-206\.T2: motivo ↓/);
  assert.match(aguarda, /href="#I-206\.T4">Responder I-206\.T4: O agente pergunta: seguir\? ↓/);
  assert.match(aguarda, /<li>Ver a demanda I-206: A revisão integral não começou<\/li>/);
  assert.match(aguarda, /href="#titulo-encerramento">Integrar o PR I-206: Integrar o PR final #9 na plataforma ↓/);
  assert.doesNotMatch(pagina(dadosDaPagina({ pendencias: [pendencia("gate_humano", "I-206")] })), /dm-aguarda/);
});

test("Aguarda você diz quando o ticket volta sozinho, com o motivo, e leva ao ticket", () => {
  const voltaEm = "2026-11-05T14:32:00.000Z";
  const html = pagina(
    dadosDaPagina({
      pendencias: [{ ...pendencia("retomada_automatica", "I-206.T1", "serviço fora"), volta_em: voltaEm }],
    }),
  );
  assert.ok(
    trecho(html, "dm-aguarda").includes(
      `href="#I-206.T1">Reabrir o ticket I-206.T1: Volta sozinho às ${hora(voltaEm)} · serviço fora ↓`,
    ),
  );
});

test("os fatos trazem os critérios comprovados, que abrem a lista na janela, e as dependências com o estado", () => {
  const criterios = evidenciaDe("criterios_aceite", {
    criterios: ["CA-1", "CA-2", "CA-3", "CA-4"].map((id) => ({
      id,
      dado: "d",
      quando: "q",
      entao: `então ${id} \`x\``,
    })),
  });
  const comprovacao = (ticket: string, atendidos: Record<string, boolean>) =>
    evidenciaDe(
      "comprovacao_criterios",
      { criterios: Object.entries(atendidos).map(([id, atendido]) => ({ id, atendido })) },
      { ticket },
    );
  const html = pagina(
    dadosDaPagina({
      evidencias: [
        criterios,
        comprovacao("I-206.T1", { "CA-1": false, "CA-2": false, "CA-3": true }),
        comprovacao("I-206.T2", { "CA-1": true, "CA-2": false, "CA-3": false }),
      ],
      dependencias: [
        { demanda_id: "I-205", estado: "em_execucao" },
        { demanda_id: "I-204", estado: "concluida" },
      ],
    }),
  );
  const fatos = trecho(html, '<dl class="dm-fatos">');
  assert.match(
    fatos,
    /<dt>Critérios<\/dt> <dd><button type="button" class="link" data-criterios>1 de 4 comprovados<\/button><template><ul class="dm-criterios">/,
  );
  const criterio = (id: string, classe: string, estado: string) => {
    assert.match(
      fatos,
      new RegExp(
        `dm-bolinha-${classe}" aria-hidden="true"></span><span class="mono">${id}</span><span class="muted">${estado}</span></div><div class="dm-ca-entao md">então ${id} <code>x</code></div>`,
      ),
    );
  };
  criterio("CA-1", "ok", "comprovado");
  criterio("CA-2", "falha", "não comprovado em 2 comprovações");
  criterio("CA-3", "falha", "não comprovado em 1 comprovação");
  criterio("CA-4", "neutro", "sem comprovação");
  assert.match(
    fatos,
    /<dt>Depende de<\/dt> <dd><span class="dm-dependencia"><a class="link" href="\/demandas\/I-205">I-205<\/a> · execução<\/span><span class="dm-dependencia"><a class="link" href="\/demandas\/I-204">I-204<\/a> · concluída<\/span><\/dd>/,
  );
});

const passos = (verificacao: boolean, pr: boolean, integracao: boolean): PaginaDaDemanda["encerramento"]["passos"] => [
  { passo: "verificacao", feito: verificacao },
  { passo: "pr", feito: pr },
  { passo: "integracao", feito: integracao },
];

const comEncerramento = (encerramento: PaginaDaDemanda["encerramento"]) => pagina(dadosDaPagina({ encerramento }));

test("o encerramento lista cada reprocessamento com a persona e o resultado, e a falha com o motivo (CA-8)", () => {
  const persona = { id: 2, nome: "Desenvolvimento" };
  const html = pagina(
    dadosDaPagina({
      reprocessamentos: [
        { id: 1, persona, resultado: "sucesso", em: "2026-01-01T00:00:00.000Z" },
        {
          id: 2,
          persona: { id: 3, nome: "Revisão" },
          resultado: "falha",
          motivo: "modelo <fora>",
          em: "2026-01-01T00:00:00.000Z",
        },
      ],
    }),
  );
  assert.match(html, /Reprocessamentos da memória/);
  assert.match(html, /Desenvolvimento<\/strong> <span class="pill pill-ok">Sucesso/);
  assert.match(
    html,
    /Revisão<\/strong> <span class="pill pill-falha">Falhou<\/span> <span class="dm-texto dm-falha">modelo &#60;fora&#62;/,
  );
  assert.doesNotMatch(pagina(dadosDaPagina()), /Reprocessamentos da memória/);
});

test("CA-11: o andamento lista cada problema com a data, a origem, o passo e a descrição", () => {
  const html = pagina(
    dadosDaPagina({
      problemas: [
        { numero: 1, origem: "fabriquinha", passo: "check_final", descricao: "check <lint> falhou", em: EM },
        { numero: 2, origem: "auditor", passo: "manual", descricao: "login quebrou", em: EM },
        { numero: 3, origem: "externo", passo: "integracao", descricao: "PR fechado", em: EM },
      ],
    }),
  );
  const secao = trecho(html, '<section class="dm-problemas"');
  assert.match(secao, /<h2 id="titulo-problemas">Problemas do encerramento<\/h2>/);
  for (const [origem, passo, descricao] of [
    ["Fabriquinha", "check final", "check &#60;lint&#62; falhou"],
    ["Auditor", "manual", "login quebrou"],
    ["Ferramenta externa", "integração", "PR fechado"],
  ] as const)
    assert.match(
      secao,
      new RegExp(
        `${diaMes(EM)} ${hora(EM)}</span><span class="pill pill-neutro">${origem}</span><span class="dm-texto">${passo}: ${descricao}</span>`,
      ),
    );
  assert.doesNotMatch(pagina(dadosDaPagina()), /dm-problemas/);
});

test("I-454 CA-1 e CA-2: a decisão da ferramenta mostra a origem escapada; a da tela, só o Auditor", () => {
  const decisaoDoPlano = {
    ticket: "I-206.T1",
    gate: "gate_planejamento",
    em: EM,
    persona: null,
    resultado: "aprovado" as const,
    por: "auditor",
  };
  const htmlCom = (via?: { ferramenta: string; sessao: string }) =>
    pagina(
      dadosDaPagina({
        tickets: [ticketDe("I-206.T1", "planejar")],
        decisoes: [{ ...decisaoDoPlano, ...(via && { via }) }],
      }),
    );
  assert.match(
    htmlCom({ ferramenta: "claude-code", sessao: "<S1>" }),
    /por Auditor, via claude-code · sessão &#60;S1&#62;<\/div>/,
  );
  assert.match(htmlCom(), /por Auditor<\/div>/);
});

test("I-454 CA-3 a CA-5: a página da demanda cancelada lista o que as ferramentas fizeram pelo Auditor", () => {
  const origem = { ferramenta: "claude-code", sessao: "<S1>", em: EM };
  const html = pagina(
    dadosDaPagina({
      demanda: demandaNoEstado("cancelada", { terminal: true }),
      acoes_externas: [
        { acao: "reabrir", ticket: "I-206.T1", ...origem },
        { acao: "cancelar", ...origem },
        { acao: "arquivar", ...origem },
      ],
    }),
  );
  const secao = trecho(html, '<section class="dm-acoes-externas"');
  for (const titulo of ["Ticket I-206.T1 reaberto", "Demanda cancelada", "Demanda arquivada"])
    assert.ok(
      secao.includes(
        `<strong>${titulo}</strong><span class="dm-texto">Auditor, via claude-code · sessão &#60;S1&#62; · ${diaMes(EM)} ${hora(EM)}</span>`,
      ),
      titulo,
    );
  assert.doesNotMatch(pagina(dadosDaPagina()), /dm-acoes-externas/);
});

const demandaEmEncerramento = (integrada: boolean) =>
  dadosDaPagina({
    demanda: demandaNoEstado("encerrar_demanda"),
    encerramento: { passos: passos(true, true, integrada), limpeza_pendente: [] },
  });

type ComentarioDaPagina = PaginaDaDemanda["comentarios_do_pr"][number];

const comentarioDe = (resto: Partial<ComentarioDaPagina> = {}): ComentarioDaPagina => ({
  pr: 12,
  thread: "T<1>",
  autor: "ana <dev>",
  texto: "trate a lista <vazia>",
  arquivo: "src/app.py",
  linha: 12,
  url: "https://exemplo.com/pr/12#t1",
  resposta: 'Corrigido no commit abc1234. "Agora" trata.\r\nVeja.',
  desfecho: "corrigido",
  estado: "proposta",
  ...resto,
});

const comComentarios = (
  comentarios: ComentarioDaPagina[],
  estado: PaginaDaDemanda["demanda"]["estado"] = "encerrar_demanda",
  rodadas: PaginaDaDemanda["rodadas"] = [],
) =>
  trecho(
    pagina(dadosDaPagina({ demanda: demandaNoEstado(estado), comentarios_do_pr: comentarios, rodadas })),
    '<section class="dm-comentarios-do-pr"',
  );

const acoesOferecidas = (html: string): string[] =>
  [...html.matchAll(/data-acao="([a-z]+)"/g)].map(([, acao = ""]) => acao);

test("CA-1: o campo mostra o comentário com autor, local, texto e a resposta proposta com os três botões", () => {
  const secao = comComentarios([comentarioDe()]);
  assert.match(secao, /<h2 id="titulo-comentarios-do-pr">Comentários do PR<\/h2>/);
  assert.match(secao, /ana &#60;dev&#62; · src\/app\.py:12/);
  assert.match(secao, /<p>trate a lista &lt;vazia&gt;<\/p>/);
  assert.match(secao, /href="https:\/\/exemplo\.com\/pr\/12#t1"/);
  assert.match(secao, /<p>Corrigido no commit abc1234\./);
  assert.match(secao, />Aguardando você</);
  assert.match(secao, />corrigido</);
  assert.deepEqual(acoesOferecidas(secao), ["concordar", "reescrever", "reprovar"]);
  assert.match(secao, /data-caminho="\/api\/demandas\/I-206\/comentarios\/12\/T%3C1%3E\/reprovar"/);
  assert.ok(
    secao.includes(
      `data-corpo="${escapar(JSON.stringify({ resposta: 'Corrigido no commit abc1234. "Agora" trata.\r\nVeja.' }))}"`,
    ),
  );
  assert.doesNotMatch(pagina(dadosDaPagina()), /Comentários do PR/);
});

test("CA-2: a thread não corrigida leva a marca e a justificativa; sem arquivo ou sem linha, o local encolhe", () => {
  const secao = comComentarios([
    comentarioDe({ desfecho: "nao_corrigido", resposta: "É intencional.", arquivo: undefined, linha: undefined }),
    comentarioDe({ thread: "2", autor: "bia", linha: undefined }),
  ]);
  assert.match(secao, />não corrigido</);
  assert.match(secao, /<p>É intencional\.<\/p>/);
  assert.match(secao, /ana &#60;dev&#62;<\/span>/);
  assert.match(secao, /bia · src\/app\.py<\/span>/);
});

test("CA-6, CA-8: a indicação tem campo e erro junto; a reescrita pedida aparece sem botões", () => {
  const secao = comComentarios([comentarioDe()]);
  assert.match(
    secao,
    /<textarea id="indicacao-12-T&#60;1&#62;" rows="2" aria-describedby="indicacao-12-T&#60;1&#62;-erro"><\/textarea><span class="msg-erro" id="indicacao-12-T&#60;1&#62;-erro" role="alert" hidden><\/span>/,
  );
  assert.equal(secao.match(/data-campo="indicacao-12-T&#60;1&#62;"/g)?.length, 2);

  const pedida = comComentarios([comentarioDe({ estado: "aberto", indicacao: "cite o <teste>" })]);
  assert.match(pedida, />Reescrita pedida</);
  assert.match(pedida, /Indicação: cite o &#60;teste&#62;/);
  assert.deepEqual(acoesOferecidas(pedida), []);
});

test("o campo só oferece as ações que o servidor aceita no estado do comentário e da demanda", () => {
  const semResposta = comComentarios([comentarioDe({ estado: "aberto", resposta: undefined, desfecho: undefined })]);
  assert.match(semResposta, />Sem resposta ainda</);
  assert.doesNotMatch(semResposta, /Resposta proposta/);
  assert.deepEqual(acoesOferecidas(semResposta), []);

  for (const [estado, rotulo] of [
    ["aceita", "Aceita"],
    ["postada", "Respondida"],
  ] as const) {
    const secao = comComentarios([comentarioDe({ estado })]);
    assert.match(secao, new RegExp(`>${rotulo}<`));
    assert.match(secao, /Corrigido no commit abc1234/);
    assert.deepEqual(acoesOferecidas(secao), []);
  }

  assert.deepEqual(acoesOferecidas(comComentarios([comentarioDe()], "revisar_demanda")), ["concordar", "reescrever"]);
  assert.deepEqual(acoesOferecidas(comComentarios([comentarioDe()], "cancelada")), []);
});

test("I-443 CA-3: o comentário da rodada mostra o endereço dela e, fora do encerrar_rodada, só concordar e reescrever", () => {
  const secao = comComentarios([comentarioDe({ rodada: "I-206.R2" })], "em_execucao", [
    rodadaDe("I-206.R2", "implementar"),
  ]);
  assert.match(secao, /I-206\.R2 · ana &#60;dev&#62; · src\/app\.py:12/);
  assert.deepEqual(acoesOferecidas(secao), ["concordar", "reescrever"]);
  assert.match(secao, /Indicação \(obrigatória para reescrever\)/);
});

test("I-443 CA-5: o comentário da rodada em encerrar_rodada também oferece reprovar", () => {
  const secao = comComentarios([comentarioDe({ rodada: "I-206.R2" })], "em_execucao", [
    rodadaDe("I-206.R1", "concluida"),
    rodadaDe("I-206.R2", "encerrar_rodada"),
  ]);
  assert.deepEqual(acoesOferecidas(secao), ["concordar", "reescrever", "reprovar"]);
  assert.match(secao, /Indicação \(obrigatória para reescrever ou reprovar\)/);
});

test("CA-6, CA-7: o encerramento tem o botão Registrar problema, com a descrição obrigatória que vai à rota", () => {
  const html = pagina(demandaEmEncerramento(false));
  assert.match(html, /<details class="dm-registro-do-problema"><summary class="btn">Registrar problema<\/summary>/);
  assert.match(html, /<textarea id="descricao-do-problema" rows="3" aria-describedby="descricao-do-problema-erro">/);
  assert.match(
    html,
    /<button type="button" class="btn btn-primario" data-acao="problema" data-caminho="\/api\/demandas\/I-206\/problemas" data-campo="descricao-do-problema">Enviar<\/button>/,
  );
});

test("CA-9, CA-10: sem encerramento ou com o PR final integrado, não há Registrar problema", () => {
  assert.doesNotMatch(pagina(dadosDaPagina()), /Registrar problema/);
  assert.doesNotMatch(pagina(demandaEmEncerramento(true)), /Registrar problema/);
  assert.doesNotMatch(pagina(dadosDaPagina({ demanda: demandaNoEstado("arquivada") })), /Registrar problema/);
});

test("CA-1: a demanda concluída tem o botão Registrar problema, que vai à rota", () => {
  const html = pagina(
    dadosDaPagina({
      demanda: demandaNoEstado("concluida"),
      encerramento: { passos: passos(true, true, true), limpeza_pendente: [] },
    }),
  );
  assert.match(html, /<details class="dm-registro-do-problema"><summary class="btn">Registrar problema<\/summary>/);
  assert.match(html, /data-caminho="\/api\/demandas\/I-206\/problemas"/);
});

test("CA-6: a demanda reaberta e encerrada de novo mostra os dois PRs finais, o anterior integrado, com o SHA do merge", () => {
  const html = pagina(
    dadosDaPagina({
      demanda: demandaNoEstado("encerrar_demanda"),
      encerramento: { passos: passos(true, true, false), limpeza_pendente: [], pr: { numero: 2, url: "https://pr/2" } },
      encerramentos_anteriores: [{ pr: 1, url: "https://pr/1", sha: "abc1234" }],
    }),
  );
  assert.match(
    html,
    /PR #1<\/span><span class="pill pill-ok">Integrado<\/span><span class="dm-texto"><a class="link" href="https:\/\/pr\/1"[^>]*>abrir o PR ↗<\/a> · merge abc1234<\/span>/,
  );
  assert.match(
    html,
    /PR #2<\/span><span class="pill pill-neutro">Em andamento<\/span><span class="dm-texto"><a class="link" href="https:\/\/pr\/2"/,
  );
});

test("CA-6: o segundo PR final integrado aparece como integrado, e sem PR atual só o anterior aparece", () => {
  const anteriores = [{ pr: 1, url: "https://pr/1", sha: "abc1234" }];
  const integrado = pagina(
    dadosDaPagina({
      demanda: demandaNoEstado("concluida"),
      encerramento: { passos: passos(true, true, true), limpeza_pendente: [], pr: { numero: 2, url: "https://pr/2" } },
      encerramentos_anteriores: anteriores,
    }),
  );
  assert.match(integrado, /PR #2<\/span><span class="pill pill-ok">Integrado/);
  const semAtual = pagina(dadosDaPagina({ encerramentos_anteriores: anteriores }));
  assert.match(semAtual, /PR #1/);
  assert.doesNotMatch(semAtual, /PR #2/);
  assert.doesNotMatch(pagina(dadosDaPagina()), /dm-prs-finais/);
});

test("o encerramento só aparece com progresso, passo a passo", () => {
  assert.doesNotMatch(
    comEncerramento({ passos: passos(false, false, false), limpeza_pendente: [] }),
    /Encerramento final/,
  );
  assert.match(
    comEncerramento({ passos: passos(false, true, false), limpeza_pendente: [] }),
    /Verificação<\/span><span class="pill pill-neutro">Pendente/,
  );
  const html = comEncerramento({ passos: passos(true, false, false), limpeza_pendente: [] });
  assert.match(html, /<h2 id="titulo-encerramento">Encerramento final<\/h2><ul class="dm-passos">/);
  assert.match(html, /Verificação<\/span><span class="pill pill-ok">Feito/);
  assert.match(html, /PR final<\/span><span class="pill pill-neutro">Pendente/);
  assert.match(html, /Integração<\/span><span class="pill pill-neutro">Pendente/);
  assert.match(html, /Limpeza<\/span><span class="pill pill-neutro">Pendente/);
});

test("falha na verificação ou na integração marca só esse passo, com o motivo", () => {
  const verificacao = comEncerramento({
    passos: passos(false, false, false),
    limpeza_pendente: [],
    falha: { etapa: "check_final", motivo: "npm falhou" },
  });
  assert.match(
    verificacao,
    /Verificação<\/span><span class="pill pill-falha">Falhou<\/span><span class="dm-texto">npm falhou/,
  );
  assert.equal(verificacao.match(/Falhou/g)?.length, 1);
  const integracao = comEncerramento({
    passos: passos(true, true, false),
    limpeza_pendente: [],
    falha: { etapa: "integracao", motivo: "conflito" },
  });
  assert.match(
    integracao,
    /Integração<\/span><span class="pill pill-falha">Falhou<\/span><span class="dm-texto">conflito/,
  );
  assert.doesNotMatch(integracao, /Integração concluída/);
});

test("integração feita e limpeza falha: concluída e falhou, nunca nada integrado (CA-12)", () => {
  for (const encerramento of [
    {
      passos: passos(true, true, true),
      limpeza_pendente: ["worktree-1"],
      falha: { etapa: "limpeza" as const, motivo: "disco cheio" },
    },
    { passos: passos(true, true, true), limpeza_pendente: ["worktree-1"] },
  ]) {
    const html = comEncerramento(encerramento);
    assert.match(html, /Integração concluída\. Limpeza falhou/);
    assert.match(html, /Integração<\/span><span class="pill pill-ok">Feito/);
    assert.match(
      html,
      /Limpeza<\/span><span class="pill pill-falha">Falhou<\/span><span class="dm-texto">[^<]*pendente: worktree-1/,
    );
    assert.doesNotMatch(html, /nada foi integrado/i);
  }
  assert.match(
    comEncerramento({ passos: passos(true, true, true), limpeza_pendente: [] }),
    /Limpeza<\/span><span class="pill pill-ok">Feito/,
  );
});

test("a integração à espera do merge humano: o passo e o link do PR, sem pedir a execução", () => {
  const html = pagina(
    dadosDaPagina({
      demanda: demandaNoEstado("encerrar_demanda"),
      tickets: [ticketDe("I-206.T8", "encerrar_demanda", { estado: "aberto", satisfaz_dependencia: false })],
      encerramento: {
        passos: passos(true, true, false),
        limpeza_pendente: [],
        aguardando_merge: { url: "https://pr/9", ticket: "I-206.T8" },
      },
    }),
  );
  assert.match(
    html,
    /Integração<\/span><span class="pill pill-aguarda">Aguardando você<\/span><span class="dm-texto"><a class="link" href="https:\/\/pr\/9" target="_blank" rel="noopener">aprove e integre o PR final na plataforma ↗<\/a> · <button type="button" class="btn btn-pequeno" data-acao="executar" data-caminho="\/api\/demandas\/tickets\/I-206\.T8\/executar">Atualizar<\/button>/,
  );
  assert.doesNotMatch(html, /Executar agora/);
});

test("o botão Atualizar não aparece com a verificação falha nem com a integração feita (CA-2)", () => {
  for (const encerramento of [
    {
      passos: passos(false, false, false),
      limpeza_pendente: [],
      falha: { etapa: "check_final" as const, motivo: "check falho" },
    },
    { passos: passos(true, true, true), limpeza_pendente: [] },
  ]) {
    assert.doesNotMatch(pagina(dadosDaPagina({ encerramento })), /Atualizar/);
  }
});

test("Cancelar só abre a confirmação, que lista as dependentes que vão junto (CA-27)", () => {
  const html = pagina(
    dadosDaPagina({ dependentes: [{ demanda_id: "I-207", titulo: "Dep <b>", estado: "em_execucao" }] }),
  );
  assert.match(html, /<section class="dm-lateral-secao dm-acoes" aria-label="Ações da demanda">/);
  assert.match(html, /class="btn btn-pequeno btn-perigo" data-demanda="abrir-cancelar">Cancelar a demanda/);
  assert.match(html, /data-confirmar-cancelar hidden>[\s\S]*href="\/demandas\/I-207">I-207<\/a> Dep &#60;b&#62;/);
  assert.match(
    html,
    /<div class="dm-acao dm-acao-perigo" data-confirmar-cancelar hidden><span class="dm-acao-titulo">Cancelar I-206</,
  );
  assert.match(html, /data-demanda="cancelar" data-caminho="\/api\/demandas\/I-206\/cancelar"/);
  assert.match(pagina(dadosDaPagina()), /Nenhuma outra demanda depende desta/);
});

test("Arquivar só na demanda concluída; cancelada e arquivada não têm ação (CA-29)", () => {
  const com = (estado: PaginaDaDemanda["demanda"]["estado"]) =>
    pagina(dadosDaPagina({ demanda: demandaNoEstado(estado) }));
  assert.match(com("concluida"), /data-demanda="arquivar" data-caminho="\/api\/demandas\/I-206\/arquivar"/);
  assert.doesNotMatch(com("concluida"), /Cancelar a demanda/);
  assert.doesNotMatch(com("cancelada"), /data-demanda/);
  assert.doesNotMatch(com("arquivada"), /data-demanda/);
});

test("as rodadas: uma linha cada, da mais recente para a mais antiga, entre os globais de depois e de antes", () => {
  const html = pagina(
    dadosDaPagina({
      rodadas: [
        rodadaDe("I-206.R1", "gate_pr", {
          titulo: "Primeira <r>",
          pr: { id: "7", url: "https://pr/7" },
          ticket_atual_por_etapa: { encerrar_rodada: "I-206.T2" },
        }),
        rodadaDe("I-206.R2", "ajustar_resultado", { titulo: "Segunda" }),
      ],
      tickets: [
        ticketDe("I-206.T9", "entender_e_desenhar"),
        ticketDe("I-206.T1", "implementar", {
          estado: "falhou",
          satisfaz_dependencia: false,
          rodada: "I-206.R1",
          titulo: "T",
          instrucao: "refaça",
          motivo: "quebrou",
        }),
        ticketDe("I-206.T2", "encerrar_rodada", { rodada: "I-206.R1" }),
        ticketDe("I-206.T3", "implementar", { estado: "em_execucao", satisfaz_dependencia: false, rodada: "I-206.R2" }),
        ticketDe("I-206.T5", "revisar_rodada", { rodada: "I-206.R2" }),
        ticketDe("I-206.T4", "planejar", { estado: "aberto", satisfaz_dependencia: false }),
      ],
      decisoes: [
        {
          ticket: "I-206.T1",
          gate: "gate_pr",
          em: EM,
          persona: null,
          resultado: "reprovado",
          motivo: "falta teste",
          por: "agente",
        },
        {
          ticket: "I-206.T2",
          gate: "gate_pr",
          em: EM,
          persona: null,
          resultado: "reprovado",
          motivo: "x",
          por: "auditor",
        },
        { ticket: "I-206.T2", gate: "gate_pr", em: EM, persona: null, resultado: "aprovado", nota: 4, por: "auditor" },
        {
          ticket: "I-206.T5",
          gate: "gate_pr",
          em: EM,
          persona: null,
          resultado: "reprovado",
          motivo: "falta CA-2",
          por: "agente",
        },
      ],
    }),
  );
  const andamento = html.slice(html.indexOf('<section class="dm-andamento"'));
  assert.match(andamento, /<h2 id="titulo-rodadas">Rodadas<\/h2><details class="dm-rodada" id="depois-das-rodadas"/);
  const ordem = ["depois-das-rodadas", "I-206.R2", "I-206.R1", "antes-das-rodadas"].map((id) =>
    andamento.indexOf(`<details class="dm-rodada" id="${id}"`),
  );
  assert.deepEqual(
    [...ordem].sort((primeiraPosicao, segundaPosicao) => primeiraPosicao - segundaPosicao),
    ordem,
  );
  assert.match(
    andamento,
    /<details class="dm-rodada" id="I-206\.R1" aria-labelledby="titulo-I-206\.R1" open><summary class="dm-rodada-linha"><span class="dm-rodada-ref">R1<\/span><span class="dm-rodada-titulo" id="titulo-I-206\.R1">Primeira &#60;r&#62;<\/span><span class="dm-rodada-estado dm-tom-aguarda">Aprovação do PR<\/span><span class="dm-rodada-pr">#7<\/span><\/summary>/,
  );
  assert.match(andamento, /id="I-206\.R2" aria-labelledby="titulo-I-206\.R2" open><summary/);
  assert.match(
    andamento,
    /id="depois-das-rodadas" aria-labelledby="titulo-depois-das-rodadas" open><summary class="dm-rodada-linha"><span class="dm-rodada-ref"><\/span><span class="dm-rodada-titulo" id="titulo-depois-das-rodadas">Depois das rodadas<\/span><span class="dm-rodada-estado dm-tom-neutro">Aberto<\/span>/,
  );
  assert.match(andamento, /id="antes-das-rodadas" aria-labelledby="titulo-antes-das-rodadas"><summary/);
  const r1 = trecho(html, '<details class="dm-rodada" id="I-206.R1"');
  assert.match(
    r1,
    /<span class="pill pill-aguarda">Aprovação do PR<\/span> <span class="tag">nota 4<\/span> <a class="link" href="https:\/\/pr\/7" target="_blank" rel="noopener">PR #7 ↗<\/a>/,
  );
  const t1 = doTicket(html, "I-206.T1");
  assert.match(
    t1,
    /<span class="id">I-206\.T1<\/span> <strong>Implementação<\/strong> <span class="dm-no-titulo">T<\/span>/,
  );
  assert.match(t1, /<span class="pill pill-falha">Falhou<\/span>/);
  assert.match(t1, /Motivo da falha:<\/strong> quebrou/);
  assert.match(t1, /Instrução:<\/strong> refaça/);
  assert.match(
    t1,
    /Reprovado<\/strong> por Agente <span class="muted">—<\/span>: falta teste<\/div><button [^>]*data-expandir>ler tudo/,
  );
  const t2 = doTicket(html, "I-206.T2");
  assert.match(t2, /<span class="dm-no-estado"><span class="pill pill-ok">Aprovado<\/span><\/span>/);
  assert.match(t2, /Reprovado<\/strong> por Auditor: x/);
  assert.match(html, /Aprovado<\/strong> por Auditor · nota 4<\/div><\/li>/);
  assert.match(doTicket(html, "I-206.T5"), /<span class="pill pill-falha">Reprovado<\/span>/);
  const r2 = trecho(html, '<details class="dm-rodada" id="I-206.R2"');
  assert.match(r2, /Sessão de ajustes/);
  assert.doesNotMatch(r2, /nota|PR #/);
});

test("rodada sem ticket e PR com endereço que não é http não viram link; sem tickets nem rodadas, não há Rodadas", () => {
  const html = pagina(
    dadosDaPagina({
      rodadas: [
        rodadaDe("I-206.R1", "revisar_rodada", {
          pr: { id: "7", url: "javascript:x" },
          ticket_atual_por_etapa: { encerrar_rodada: "I-206.T1" },
        }),
      ],
      tickets: [ticketDe("I-206.T1", "encerrar_rodada", { rodada: "I-206.R1" })],
    }),
  );
  assert.doesNotMatch(html, /javascript:x/);
  assert.match(html, /PR #7/);
  assert.match(pagina(dadosDaPagina({ rodadas: [rodadaDe("I-206.R1", "revisar_rodada")] })), /Sem tickets\./);
  assert.doesNotMatch(pagina(dadosDaPagina()), /dm-andamento/);
});

test("a rodada atual abre na demanda que não terminou; na terminada, só a que pede atenção", () => {
  const rodadas = [rodadaDe("I-206.R1", "concluida"), rodadaDe("I-206.R2", "concluida")];
  const tickets = [
    ticketDe("I-206.T1", "planejar"),
    ticketDe("I-206.T2", "implementar", { rodada: "I-206.R1" }),
    ticketDe("I-206.T3", "implementar", { rodada: "I-206.R2" }),
    ticketDe("I-206.T4", "revisar_demanda", { estado: "aberto", elegivel: true, satisfaz_dependencia: false }),
  ];
  const andando = pagina(dadosDaPagina({ rodadas, tickets: tickets.slice(0, 3) }));
  assert.match(andando, /id="I-206\.R2" aria-labelledby="titulo-I-206\.R2" open>/);
  assert.match(andando, /id="I-206\.R1" aria-labelledby="titulo-I-206\.R1">/);
  const terminada = pagina(dadosDaPagina({ demanda: demandaNoEstado("concluida"), rodadas, tickets }));
  assert.match(terminada, /id="I-206\.R2" aria-labelledby="titulo-I-206\.R2">/);
  assert.match(terminada, /id="depois-das-rodadas" aria-labelledby="titulo-depois-das-rodadas" open>/);
  const soAntes = pagina(dadosDaPagina({ tickets: [ticketDe("I-206.T1", "planejar")] }));
  assert.match(soAntes, /id="antes-das-rodadas" aria-labelledby="titulo-antes-das-rodadas" open>/);
  assert.doesNotMatch(soAntes, /depois-das-rodadas/);
});

test("só o ticket com sessão leva ao chat dela, inclusive a sessão de ajustes (CA-16, CA-17)", () => {
  const html = pagina(
    dadosDaPagina({
      tickets: [
        ticketDe("I-206.T1", "planejar", { estado: "em_execucao", satisfaz_dependencia: false, sessao: "s/1" }),
        ticketDe("I-206.T2", "implementar", { estado: "aberto", satisfaz_dependencia: false }),
      ],
    }),
  );
  assert.match(doTicket(html, "I-206.T1"), /href="\/sessions\/s%2F1">chat →/);
  assert.doesNotMatch(doTicket(html, "I-206.T2"), /chat →/);
});

test("a decisão da revisão integral mostra os defeitos e a conferência da revisão seguinte (CA-9)", () => {
  const html = pagina(
    dadosDaPagina({
      tickets: [ticketDe("I-206.T1", "revisar_demanda"), ticketDe("I-206.T2", "revisar_demanda")],
      decisoes: [
        {
          ticket: "I-206.T1",
          gate: "revisar_demanda",
          em: EM,
          persona: null,
          resultado: "reprovado",
          motivo: "dois defeitos",
          defeitos: [
            { id: "D-1", descricao: "fila <trava>", caso_concreto: "src/a.ts:10 devolve 2", criterio: "CA-3" },
            { id: "D-2", descricao: "sem validação", caso_concreto: "entrada vazia passa" },
          ],
          por: "agente",
        },
        {
          ticket: "I-206.T2",
          gate: "revisar_demanda",
          em: EM,
          persona: null,
          resultado: "aprovado",
          conferencia: [
            { id: "D-1", situacao: "corrigido", como_conferido: "rodei o caso de src/a.ts:10" },
            { id: "D-2", situacao: "persiste", como_conferido: "entrada vazia ainda passa" },
          ],
          por: "agente",
        },
      ],
    }),
  );
  assert.match(
    html,
    /Defeitos<\/strong><ul><li><strong>D-1<\/strong> \(CA-3\): fila &#60;trava&#62;<div class="dm-caso-concreto">Caso concreto: src\/a\.ts:10 devolve 2<\/div><\/li><li><strong>D-2<\/strong>: sem validação<div class="dm-caso-concreto">Caso concreto: entrada vazia passa/,
  );
  assert.match(
    html,
    /Conferência<\/strong><ul><li><strong>D-1<\/strong> corrigido: rodei o caso de src\/a\.ts:10<\/li>/,
  );
  assert.match(html, /<strong>D-2<\/strong> persiste: entrada vazia ainda passa/);
});

test("a decisão da revisão da rodada rotula o defeito sem critério como qualidade do código (CA-2)", () => {
  const html = pagina(
    dadosDaPagina({
      tickets: [ticketDe("I-206.T1", "revisar_rodada")],
      decisoes: [
        {
          ticket: "I-206.T1",
          gate: "gate_revisao_rodada",
          em: EM,
          persona: null,
          resultado: "reprovado",
          motivo: "dois defeitos",
          defeitos: [
            { id: "D-1", descricao: "fila trava", caso_concreto: "src/a.ts:10 devolve 2", criterio: "CA-2" },
            { id: "D-2", descricao: "sem validação", caso_concreto: "entrada vazia passa" },
          ],
          por: "agente",
        },
      ],
    }),
  );
  assert.match(
    html,
    /<strong>D-1<\/strong> \(CA-2\): fila trava<div class="dm-caso-concreto">Caso concreto: src\/a\.ts:10 devolve 2/,
  );
  assert.match(
    html,
    /<strong>D-2<\/strong> \(qualidade do código\): sem validação<div class="dm-caso-concreto">Caso concreto: entrada vazia passa/,
  );
});

test("o ticket em falha traz a instrução e Reabrir; o aberto elegível traz Executar agora (CA-17, CA-24 a CA-26)", () => {
  const com = (estado: "falhou" | "aberto" | "concluido", elegivel = true) =>
    pagina(
      dadosDaPagina({
        tickets: [
          ticketDe("I-206.T3", "implementar", { estado, satisfaz_dependencia: estado === "concluido", elegivel }),
        ],
      }),
    );
  const falho = com("falhou");
  assert.match(falho, /<textarea id="instrucao-I-206\.T3"/);
  assert.match(falho, /<div class="dm-acao dm-acao-perigo"><span class="dm-acao-titulo">Reabrir I-206\.T3</);
  assert.match(
    falho,
    /data-acao="reabrir" data-caminho="\/api\/demandas\/tickets\/I-206\.T3\/reabrir" data-campo="instrucao-I-206\.T3">Reabrir</,
  );
  assert.match(
    com("aberto"),
    /data-acao="executar" data-caminho="\/api\/demandas\/tickets\/I-206\.T3\/executar">Executar agora</,
  );
  assert.doesNotMatch(com("aberto", false), /data-acao/);
  assert.doesNotMatch(com("concluido"), /data-acao/);
});

test("a sessão de ajustes leva ao chat da sessão do ticket e conclui pela página (CA-10)", () => {
  const rodadas = [
    rodadaDe("I-206.R1", "ajustar_resultado", { ticket_atual_por_etapa: { ajustar_resultado: "I-206.T3" } }),
  ];
  const ticket = ticketDe("I-206.T3", "ajustar_resultado", {
    estado: "aberto",
    satisfaz_dependencia: false,
    rodada: "I-206.R1",
  });
  const html = pagina(dadosDaPagina({ tickets: [{ ...ticket, sessao: "s/3" }], rodadas }));
  const secao = html.slice(html.indexOf('<div id="ajustes-I-206.R1">'));
  assert.match(secao, /Sessão de ajustes de I-206\.R1/);
  assert.match(secao, /<a class="btn btn-primario" href="\/sessions\/s%2F3">Abrir a sessão →<\/a>/);
  assert.match(secao, /data-acao="concluir" data-caminho="\/api\/demandas\/rodadas\/I-206\.R1\/ajustes\/concluir"/);
  assert.doesNotMatch(secao, /<textarea/);
  const semSessao = pagina(dadosDaPagina({ tickets: [ticket], rodadas }));
  assert.match(semSessao, /A conversa começa quando o pi da sessão sobe/);
  assert.doesNotMatch(semSessao, /Abrir a sessão/);
});

test("o gate da demanda: o painel com o resumo do desenho, os indicadores e Aprovar/Reprovar com o motivo (CA-14 a CA-16)", () => {
  const naAprovacao = (evidencias: Evidencia[]) =>
    trecho(pagina(dadosDaPagina({ demanda: demandaNoEstado("gate_demanda"), evidencias })), 'id="gate"');
  const painelDaAprovacao = naAprovacao([
    evidenciaDe("comportamento", { descricao: "Hoje" }),
    evidenciaDe("criterios_aceite", { criterios: [{ id: "CA-1", dado: "d", quando: "q", entao: "e" }] }),
    evidenciaDe("desenho_solucao", { resumo: "Guardar na `sessao`.", arquivosPrevistos: [{}, {}] }),
    evidenciaDe("relatorio_impactos_arquitetura", { impacto: "alto" }),
    evidenciaDe("criterios_aceite", { criterios: [] }, { ticket: "I-206.T1" }),
  ]);
  assert.match(
    painelDaAprovacao,
    /^id="gate" aria-labelledby="titulo-gate"><span class="dm-painel-origem">I-206 · aprovação da demanda<\/span><h2 id="titulo-gate">Aprovação da demanda<\/h2>/,
  );
  assert.match(painelDaAprovacao, /<div class="md dm-painel-texto"><p>Guardar na <code>sessao<\/code>\.<\/p>/);
  const indicadores = [
    ...painelDaAprovacao.matchAll(
      /<span class="dm-indicador-nome">([^<]*)<\/span><span class="dm-indicador-valor">([^<]*)<\/span>/g,
    ),
  ].map(([, nome, valorDoIndicador]) => `${String(nome)}: ${String(valorDoIndicador)}`);
  assert.deepEqual(indicadores, ["Comportamento: abrir", "Critérios: 1", "Desenho: 2 arquivos", "Impacto: alto"]);
  assert.match(
    painelDaAprovacao,
    /class="dm-chip dm-indicador dm-indicador-falha" data-evidencia="Impactos na arquitetura · demanda"/,
  );
  assert.match(
    painelDaAprovacao,
    /<label class="dm-campo" for="motivo-decisao"><span>Motivo \(obrigatório para reprovar\)<\/span><textarea id="motivo-decisao"/,
  );
  assert.match(
    painelDaAprovacao,
    /class="btn btn-primario" data-gate="aprovado" data-caminho="\/api\/demandas\/I-206\/decisao" data-campo="motivo-decisao">Aprovar</,
  );
  assert.match(
    painelDaAprovacao,
    /class="btn " data-gate="reprovado" data-caminho="\/api\/demandas\/I-206\/decisao" data-campo="motivo-decisao">Reprovar</,
  );
  const vazio = naAprovacao([evidenciaDe("desenho_solucao", {})]);
  assert.doesNotMatch(vazio, /dm-painel-texto/);
  assert.match(naAprovacao([]), /<\/h2><div class="dm-painel-campos">/);
  assert.doesNotMatch(pagina(dadosDaPagina()), /dm-painel-decisao/);
});

test("o gate do planejamento: a rota do planejamento, o último plano e as decisões dele (CA-5, CA-17 a CA-19)", () => {
  const noGate = (evidencias: Evidencia[]) =>
    trecho(
      pagina(
        dadosDaPagina({
          demanda: demandaNoEstado("gate_planejamento"),
          tickets: [
            ticketDe("I-206.T1", "entender_e_desenhar"),
            ticketDe("I-206.T2", "planejar"),
            ticketDe("I-206.T3", "planejar"),
          ],
          evidencias,
        }),
      ),
      'id="gate"',
    );
  const painelDoGateDoPlano = noGate([
    evidenciaDe("plano", { rodadas: [{}], decisoes: [] }, { ticket: "I-206.T2" }),
    evidenciaDe(
      "plano",
      {
        rodadas: [{}, {}],
        decisoes: [
          { decisao: "Duas rodadas", motivo: "Isola a <UI>", alternativas_descartadas: ["Uma rodada", "Três"] },
          { decisao: "Sem migração", motivo: "Compatível", alternativas_descartadas: [] },
        ],
      },
      { ticket: "I-206.T3" },
    ),
    evidenciaDe("comportamento", {}, { ticket: "I-206.T1" }),
  ]);
  assert.match(
    painelDoGateDoPlano,
    /data-caminho="\/api\/demandas\/I-206\/planejamento\/decisao" data-campo="motivo-planejamento-decisao">Reprovar planejamento</,
  );
  assert.match(painelDoGateDoPlano, />Aprovar planejamento</);
  assert.match(painelDoGateDoPlano, /Motivo \(obrigatório para reprovar planejamento\)/);
  assert.match(
    painelDoGateDoPlano,
    /<div class="dm-bloco-do-painel"><div class="titulo-bloco">Decisões do plano<\/div><ul class="dm-decisoes-do-plano">/,
  );
  assert.match(
    painelDoGateDoPlano,
    /Duas rodadas<\/strong><div class="md">Isola a &lt;UI&gt;<\/div><div class="muted">Alternativas descartadas: Uma rodada; Três<\/div>/,
  );
  assert.match(painelDoGateDoPlano, /Sem migração<\/strong><div class="md">Compatível<\/div><\/li>/);
  assert.match(
    painelDoGateDoPlano,
    /data-evidencia="Plano · I-206\.T3"[^>]*><span class="dm-indicador-nome">Plano<\/span><span class="dm-indicador-valor">2 rodadas</,
  );
  assert.doesNotMatch(painelDoGateDoPlano, /Comportamento/);
  assert.match(noGate([]), /O plano não registrou decisões\./);
});

test("o painel do PR: a origem, os indicadores da rodada, a nota, o motivo e Aprovar PR/Pedir ajustes ligados à rota do PR (CA-20 a CA-23)", () => {
  const html = pagina(
    dadosDaPagina({
      rodadas: [
        rodadaDe("I-206.R1", "concluida"),
        rodadaDe("I-206.R2", "gate_pr", {
          titulo: "Impedir <dev>",
          pr: { id: "7", url: "https://github.com/o/r/pull/7" },
          ticket_atual_por_etapa: { encerrar_rodada: "I-206.T3" },
        }),
      ],
      tickets: [
        ticketDe("I-206.T1", "revisar_rodada", { rodada: "I-206.R2" }),
        ticketDe("I-206.T2", "revisar_rodada", { rodada: "I-206.R2" }),
        ticketDe("I-206.T3", "encerrar_rodada", {
          estado: "em_execucao",
          satisfaz_dependencia: false,
          rodada: "I-206.R2",
        }),
        ticketDe("I-206.T4", "planejar"),
      ],
      evidencias: [
        evidenciaDe("plano", {}, { ticket: "I-206.T4" }),
        evidenciaDe("comprovacao_criterios", { criterios: [{ atendido: false }] }, { ticket: "I-206.T1" }),
        evidenciaDe("comprovacao_criterios", { criterios: [{ atendido: true }] }, { ticket: "I-206.T2" }),
        evidenciaDe("execucao_testes", { comandos: [{ codigoSaida: 0 }] }, { ticket: "I-206.T2" }),
        evidenciaDe("matriz_fitness", { linhas: [{ codigoSaida: 0 }, { codigoSaida: 1 }] }, { ticket: "I-206.T2" }),
        evidenciaDe("relatorio_sonar", { issues: [] }, { ticket: "I-206.T2" }),
        evidenciaDe("arquivos_alterados", { arquivos: [{ adicionadas: 3, removidas: null }] }, { rodada: "I-206.R2" }),
        evidenciaDe("aula_codigo", {}, { ticket: "I-206.T3" }),
      ],
    }),
  );
  const painelDoPr = trecho(html, 'id="pr-I-206.R2"');
  assert.match(
    painelDoPr,
    /<span class="dm-painel-origem">I-206\.R2 · PR #7 · rodada 2 de 2<\/span><h2 id="titulo-pr-I-206\.R2">Impedir &#60;dev&#62;<\/h2>/,
  );
  const indicadores = [
    ...painelDoPr.matchAll(
      /dm-indicador-(\w+)"[^>]*><span class="dm-indicador-nome">([^<]*)<\/span><span class="dm-indicador-valor">([^<]*)</g,
    ),
  ].map(([, tom, nome, valorDoIndicador]) => `${String(nome)}: ${String(valorDoIndicador)} (${String(tom)})`);
  assert.deepEqual(indicadores, [
    "Critérios: 1 de 1 (ok)",
    "Testes: passaram (ok)",
    "Fitness: 1 de 2 (falha)",
    "SonarQube: 0 issues (ok)",
    "Arquivos: 1 · +3 −0 (neutro)",
    "Aula: abrir (neutro)",
  ]);
  assert.match(
    painelDoPr,
    /<select id="nota-I-206\.R2" aria-describedby="nota-I-206\.R2-erro"><option value="">Escolha a nota<\/option><option value="1">1<\/option>/,
  );
  assert.match(painelDoPr, /<option value="5">5<\/option>/);
  assert.match(painelDoPr, /<textarea id="motivo-I-206\.R2"/);
  assert.match(
    painelDoPr,
    /data-gate="aprovado" data-caminho="\/api\/demandas\/rodadas\/I-206\.R2\/pr" data-nota="nota-I-206\.R2">Aprovar PR #7</,
  );
  assert.match(
    painelDoPr,
    /data-gate="reprovado" data-caminho="\/api\/demandas\/rodadas\/I-206\.R2\/pr" data-campo="motivo-I-206\.R2">Pedir ajustes</,
  );
  assert.match(
    painelDoPr,
    /<a class="link dm-abrir-pr" href="https:\/\/github\.com\/o\/r\/pull\/7" target="_blank" rel="noopener" data-artefato="\{&#34;tipoDeArtefato&#34;:&#34;pr&#34;,&#34;ticket&#34;:&#34;I-206\.T3&#34;,&#34;classe&#34;:&#34;pr&#34;\}">Abrir PR #7 no GitHub ↗<\/a>/,
  );
  assert.doesNotMatch(html, /id="pr-I-206\.R1"/);
});

test("o painel do PR sem PR nem ticket que encerra, e o link só com endereço http(s), no Azure DevOps", () => {
  const com = (pr?: { id: string; url: string }) =>
    trecho(
      pagina(dadosDaPagina({ rodadas: [rodadaDe("I-206.R1", "gate_pr", pr === undefined ? {} : { pr })] })),
      'id="pr-I-206.R1"',
    );
  const semPR = com();
  assert.match(semPR, /<span class="dm-painel-origem">I-206\.R1 · rodada 1 de 1<\/span>/);
  assert.match(semPR, />Aprovar PR<\/button>/);
  assert.doesNotMatch(semPR, /dm-indicadores|dm-abrir-pr/);
  assert.match(
    com({ id: "7", url: "https://dev.azure.com/o/p/_git/r/pullrequest/7" }),
    /data-artefato="\{&#34;tipoDeArtefato&#34;:&#34;pr&#34;,&#34;rodada&#34;:&#34;I-206\.R1&#34;,&#34;classe&#34;:&#34;pr&#34;\}">Abrir PR #7 no Azure DevOps ↗/,
  );
  assert.doesNotMatch(com({ id: "7", url: "javascript:alert(1)" }), /Abrir PR/);
});

test("as evidências viram chips junto de quem as gerou; o chip guarda os anexos e os dados para a janela (CA-10)", () => {
  const html = pagina(
    dadosDaPagina({
      rodadas: [rodadaDe("I-206.R1", "revisar_rodada")],
      tickets: [ticketDe("I-206.T1", "implementar", { rodada: "I-206.R1" })],
      evidencias: [
        evidenciaDe(
          "comportamento",
          { a: "<b>" },
          {
            ticket: "I-206.T1",
            anexos: [
              { nome: "print.png", classe: "imagem", mime: "x/y", bytes: 2048, link: ANEXO_IMAGEM },
              { nome: "log.txt", classe: "texto", mime: "x/y", bytes: 1, link: ANEXO_TEXTO },
              { nome: "demo.mp4", classe: "video", mime: "x/y", bytes: 1, link: ANEXO_VIDEO },
              { nome: "x.bin", classe: "outro", mime: "x/y", bytes: 1, link: "/api/z" },
            ],
          },
        ),
        evidenciaDe("revisao_integral", {}, { rodada: "I-206.R1" }),
      ],
    }),
  );
  const ticket = doTicket(html, "I-206.T1");
  const doDono = { tipoDeArtefato: "comportamento", ticket: "I-206.T1" };
  const texto: ArtefatoMedido = { ...doDono, anexo: "bbb", classe: "texto" };
  const video: ArtefatoMedido = { ...doDono, anexo: "ccc", classe: "video" };
  const imagem: ArtefatoMedido = { ...doDono, anexo: "aaa", classe: "imagem" };
  const linkDaImagem = `href="${escapar(ANEXO_IMAGEM)}" target="_blank" rel="noopener" data-imagem="print.png" data-origem="Da rodada R1 · I-206.T1 · print.png · 2 KB · 01/01" ${medido(imagem)}`;
  const aberturaDoVisualizador = (artefato: ArtefatoMedido, nome: string, link: string) =>
    `<a class="link" href="${escapar(enderecoDoVisualizador(artefato, nome, link))}" target="_blank" rel="noopener" ${medido(artefato)}>${nome}</a>`;
  assert.ok(
    ticket.includes(
      `<button type="button" class="dm-chip dm-chip-neutro" data-evidencia="Comportamento · I-206.T1" data-titulo="Comportamento" data-origem="Da rodada R1 · I-206.T1 · 01/01" ${medido({ ...doDono, classe: "dados" })}>Comportamento</button><template><ul class="dm-anexos"><li class="dm-anexo-imagem"><a class="dm-miniatura" ${linkDaImagem}><img src="${escapar(ANEXO_IMAGEM)}" alt="" loading="lazy" /><span>print.png</span></a></li><li>${aberturaDoVisualizador(texto, "log.txt", ANEXO_TEXTO)}</li><li>${aberturaDoVisualizador(video, "demo.mp4", ANEXO_VIDEO)}</li><li><a class="link" href="/api/z" target="_blank" rel="noopener">x.bin</a></li></ul><div class="dm-dados"><div class="dm-evidencia-generica"><dl class="dm-evidencia-objeto"><div><dt>a</dt><dd><span class="dm-evidencia-texto dm-evidencia-curto md">&lt;b&gt;</span></dd></div></dl></div></div></template>`,
    ),
  );
  assert.ok(ticket.includes(`<a class="dm-chip" ${linkDaImagem}>print.png</a>`));
  assert.equal(html.match(/data-imagem/g)?.length, 3);
  assert.match(
    trecho(html, '<details class="dm-rodada" id="I-206.R1"'),
    /data-evidencia="Revisão integral · I-206\.R1" data-titulo="Revisão integral" data-origem="Da rodada R1 · 01\/01" data-artefato="[^"]*">Revisão integral<\/button><template><div class="dm-dados"><div class="dm-evidencia-generica"><p class="muted dm-evidencia-vazio">Sem dados\.<\/p><\/div><\/div><\/template>/,
  );
});

test("a evidência com HTML abre como documento: o endereço, a origem e o artefato da visão Documento, e o detalhe HTML", () => {
  const html = pagina(
    dadosDaPagina({
      evidencias: [
        evidenciaDe(
          "desenho_solucao",
          { arquivosPrevistos: [{}] },
          { anexos: [{ nome: "d.html", classe: "html", mime: "x/y", bytes: 3 * 1024 * 1024, link: ANEXO_HTML }] },
        ),
        evidenciaDe("tipo_novo", {}),
      ],
    }),
  );
  const artefatos = trecho(html, 'class="dm-lateral-secao dm-artefatos"');
  assert.match(
    artefatos,
    /<h2 id="titulo-artefatos">Artefatos<\/h2><div class="dm-grupo-de-artefatos"><h3>Da demanda<\/h3><ul><li><button type="button" class="dm-chip dm-artefato"/,
  );
  assert.ok(
    artefatos.includes(
      ` data-html="${escapar(ANEXO_HTML)}" data-origem-documento="Da demanda · d.html · 3 MB · 01/01" data-artefato-html="${escapar(JSON.stringify({ tipoDeArtefato: "desenho_solucao", anexo: "ddd", classe: "html" }))}">`,
    ),
  );
  assert.match(
    artefatos,
    /<span class="dm-artefato-nome">Desenho da solução<\/span><span class="dm-artefato-detalhe">HTML<\/span>/,
  );
  assert.match(artefatos, /<span class="dm-artefato-nome">tipo novo<\/span><span class="dm-artefato-detalhe"><\/span>/);
  assert.match(
    artefatos,
    /<template><ul class="dm-anexos"><li><a class="link" href="[^"]*ddd[^"]*" target="_blank" rel="noopener">d\.html<\/a><\/li><\/ul>/,
  );
});

test("os artefatos da direita: os da demanda e os de cada rodada que já tem algum, da mais recente para a primeira, o último de cada tipo", () => {
  const html = pagina(
    dadosDaPagina({
      rodadas: [
        rodadaDe("I-206.R1", "concluida"),
        rodadaDe("I-206.R2", "gate_pr"),
        rodadaDe("I-206.R3", "implementar"),
      ],
      tickets: [
        ticketDe("I-206.T1", "planejar"),
        ticketDe("I-206.T2", "revisar_rodada", { rodada: "I-206.R1" }),
        ticketDe("I-206.T3", "revisar_rodada", { rodada: "I-206.R2" }),
      ],
      evidencias: [
        evidenciaDe("plano", { rodadas: [{}] }, { ticket: "I-206.T1" }),
        evidenciaDe("relatorio_sonar", { issues: [{}] }, { ticket: "I-206.T2" }),
        evidenciaDe("relatorio_sonar", { issues: [{}, {}] }, { ticket: "I-206.T3" }),
        evidenciaDe("relatorio_sonar", { issues: [{}, {}, {}] }, { ticket: "I-206.T3" }),
        evidenciaDe("pr_aberto", { id: "9" }, { rodada: "I-206.R2" }),
      ],
    }),
  );
  const artefatos = trecho(html, 'class="dm-lateral-secao dm-artefatos"');
  assert.match(
    artefatos,
    /<h3>Da demanda<\/h3><ul><li>[\s\S]*Plano<\/span><span class="dm-artefato-detalhe">1 rodada<\/span>/,
  );
  const titulos = [...artefatos.matchAll(/<h3>([^<]*)<\/h3>/g)].map(([, titulo]) => titulo);
  assert.deepEqual(titulos, ["Da demanda", "Da rodada R2", "Da rodada R1"]);
  const [, daSegundaRodada = "", daPrimeiraRodada = ""] = artefatos.split("<h3>Da rodada");
  assert.match(daSegundaRodada, /SonarQube<\/span><span class="dm-artefato-detalhe">3 issues</);
  assert.match(daSegundaRodada, /PR aberto<\/span><span class="dm-artefato-detalhe">PR #9</);
  assert.doesNotMatch(daSegundaRodada, /2 issues</);
  assert.match(daPrimeiraRodada, /SonarQube<\/span><span class="dm-artefato-detalhe">1 issue</);
  const soDaRodada = pagina(
    dadosDaPagina({
      rodadas: [rodadaDe("I-206.R1", "implementar")],
      evidencias: [evidenciaDe("pr_aberto", { id: 9 }, { rodada: "I-206.R1" })],
    }),
  );
  assert.match(
    soDaRodada,
    /<h2 id="titulo-artefatos">Artefatos<\/h2><div class="dm-grupo-de-artefatos"><h3>Da rodada R1<\/h3>/,
  );
});

test("a leitura de cada tipo que a Fabriquinha resume, e nada quando os dados não têm o formato", () => {
  const leitura = (tipo: string, dadosDaEvidencia: unknown) => {
    const { texto, tom } = leituraDaEvidencia({ tipo, dados: dadosDaEvidencia });
    return `${texto} (${tom})`;
  };
  assert.equal(
    leitura("comprovacao_criterios", { criterios: [{ atendido: true }, { atendido: false }] }),
    "1 de 2 (falha)",
  );
  assert.equal(leitura("comprovacao_criterios", {}), " (neutro)");
  assert.equal(leitura("matriz_fitness", { linhas: [{ codigoSaida: 0 }] }), "1 de 1 (ok)");
  assert.equal(leitura("matriz_fitness", null), " (neutro)");
  assert.equal(
    leitura("execucao_testes", { comandos: [{ codigoSaida: 1 }, { codigoSaida: 2 }] }),
    "2 falharam (falha)",
  );
  assert.equal(leitura("execucao_testes", { comandos: [{ codigoSaida: 1 }] }), "1 falhou (falha)");
  assert.equal(leitura("execucao_testes", {}), " (neutro)");
  assert.equal(leitura("relatorio_sonar", { issues: [{}] }), "1 issue (falha)");
  assert.equal(leitura("relatorio_sonar", {}), " (neutro)");
  assert.equal(
    leitura("arquivos_alterados", {
      arquivos: [
        { adicionadas: 3, removidas: 1 },
        { adicionadas: null, removidas: 10 },
      ],
    }),
    "2 · +3 −11 (neutro)",
  );
  assert.equal(leitura("arquivos_alterados", {}), " (neutro)");
  assert.equal(leitura("criterios_aceite", { criterios: [{}, {}] }), "2 (neutro)");
  assert.equal(leitura("criterios_aceite", {}), " (neutro)");
  assert.equal(leitura("plano", {}), " (neutro)");
  assert.equal(leitura("desenho_solucao", { arquivosPrevistos: [{}] }), "1 arquivo (neutro)");
  assert.equal(leitura("desenho_solucao", {}), " (neutro)");
  assert.equal(leitura("relatorio_impactos_arquitetura", { impacto: "baixo" }), "baixo (ok)");
  assert.equal(leitura("relatorio_impactos_arquitetura", { impacto: "medio" }), "médio (neutro)");
  assert.equal(leitura("relatorio_impactos_arquitetura", null), " (neutro)");
  assert.equal(leitura("pr_aberto", null), " (neutro)");
  assert.equal(leitura("comportamento", {}), " (neutro)");
  assert.equal(tamanhoDoArquivo(512), "512 B");
  assert.equal(tamanhoDoArquivo(16 * 1024), "16 KB");
  assert.equal(tamanhoDoArquivo(1.5 * 1024 * 1024), "1,5 MB");
});

const DESENVOLVIMENTO = { id: 1, nome: "Desenvolvimento" };
const REVISAO = { id: 2, nome: "Revisão" };
const ENCERRAMENTO = { id: 3, nome: "Encerramento" };
const ARQUITETA = { id: 4, nome: "Arquiteta" };

const seloEm = (persona: { id: number; nome: string }): string =>
  `<a class="selo-persona" href="/personas/${String(persona.id)}"><img class="avatar-persona avatar-no-selo" src="/api/personas/${String(persona.id)}/rosto.svg" alt="Rosto de ${persona.nome}">${persona.nome}</a>`;

const execucaoDoTicket = (
  ticket: string,
  persona: PaginaDaDemanda["execucoes"][number]["persona"],
  inicio = EM,
): PaginaDaDemanda["execucoes"][number] => ({ id: `${ticket}-${inicio}`, ticket, inicio, falha: false, persona });

const demandaComAutoria = (comPersona: boolean): PaginaDaDemanda => {
  const quem = (persona: { id: number; nome: string }) => (comPersona ? persona : null);
  return dadosDaPagina({
    rodadas: [
      rodadaDe("I-206.R1", "gate_pr", {
        pr: { id: "7", url: "https://x/7" },
        ticket_atual_por_etapa: { encerrar_rodada: "I-206.T5" },
      }),
    ],
    tickets: [
      ticketDe("I-206.T1", "planejar"),
      ticketDe("I-206.T2", "revisar_demanda"),
      ticketDe("I-206.T3", "implementar", { rodada: "I-206.R1" }),
      ticketDe("I-206.T4", "revisar_rodada", { rodada: "I-206.R1" }),
      ticketDe("I-206.T5", "encerrar_rodada", { rodada: "I-206.R1" }),
    ],
    execucoes: [
      execucaoDoTicket("I-206.T1", quem(DESENVOLVIMENTO)),
      execucaoDoTicket("I-206.T2", quem(REVISAO)),
      execucaoDoTicket("I-206.T3", quem(DESENVOLVIMENTO)),
      execucaoDoTicket("I-206.T4", quem(REVISAO)),
      execucaoDoTicket("I-206.T5", quem(ENCERRAMENTO)),
    ],
    decisoes: [
      { ticket: "I-206.T4", gate: "gate_pr", em: EM, resultado: "aprovado", por: "agente", persona: quem(REVISAO) },
      { ticket: "I-206.T5", gate: "gate_pr", em: EM, resultado: "aprovado", por: "auditor", persona: null },
    ],
  });
};

test("a linha da rodada mostra quem planejou, implementou, revisou e encerrou (CA-5)", () => {
  const rodada = trecho(pagina(demandaComAutoria(true)), '<details class="dm-rodada" id="I-206.R1"');
  assert.ok(rodada.includes(`planejou ${seloEm(DESENVOLVIMENTO)}`));
  assert.ok(rodada.includes(`implementou ${seloEm(DESENVOLVIMENTO)}`));
  assert.ok(rodada.includes(`revisou ${seloEm(REVISAO)}`));
  assert.ok(rodada.includes(`encerrou ${seloEm(ENCERRAMENTO)}`));
});

test("Quem fez mostra quem planejou, implementou, revisou, revisou a demanda e encerrou (CA-6)", () => {
  const quemFez = trecho(pagina(demandaComAutoria(true)), 'class="dm-lateral-secao dm-quem-fez"');
  assert.match(quemFez, /aria-label="Autoria da demanda"><h2>Quem fez<\/h2><ul>/);
  for (const [papel, persona] of [
    ["planejou", DESENVOLVIMENTO],
    ["implementou", DESENVOLVIMENTO],
    ["revisou", REVISAO],
    ["revisou a demanda", REVISAO],
    ["encerrou", ENCERRAMENTO],
  ] as const)
    assert.ok(
      quemFez.includes(
        `<li><span class="dm-papel">${papel}</span> <span class="dm-selos">${seloEm(persona)}</span></li>`,
      ),
      papel,
    );
  assert.doesNotMatch(pagina(dadosDaPagina({ rodadas: [rodadaDe("I-206.R1", "implementar")] })), /dm-quem-fez/);
});

test("o ticket, o PR e a decisão têm o selo da persona, que leva a /personas/:id (CA-7)", () => {
  const html = pagina(demandaComAutoria(true));
  assert.ok(doTicket(html, "I-206.T3").includes(seloEm(DESENVOLVIMENTO)));
  const linhaDoPR = html.slice(html.indexOf("PR #7 ↗"), html.indexOf("dm-autoria-rodada"));
  assert.ok(linhaDoPR.includes(seloEm(ENCERRAMENTO)));
  assert.ok(doTicket(html, "I-206.T4").includes(`por Agente ${seloEm(REVISAO)}`));
  assert.match(doTicket(html, "I-206.T5"), /Aprovado<\/strong> por Auditor$/);
});

test("a persona do ticket é a da última execução, várias no mesmo papel saem sem repetição e a fora do padrão fica neutra", () => {
  const paginaComAutoria = demandaComAutoria(true);
  const html = pagina({
    ...paginaComAutoria,
    tickets: [...paginaComAutoria.tickets, ticketDe("I-206.T6", "implementar", { rodada: "I-206.R1" })],
    execucoes: [
      ...paginaComAutoria.execucoes,
      execucaoDoTicket("I-206.T3", REVISAO, "2026-11-06T10:00:00.000Z"),
      execucaoDoTicket("I-206.T6", REVISAO),
    ],
    decisoes: [
      { ticket: "I-206.T4", gate: "gate_pr", em: EM, resultado: "aprovado", por: "auditor", persona: ARQUITETA },
    ],
  });
  assert.ok(doTicket(html, "I-206.T3").includes(seloEm(REVISAO)));
  assert.ok(html.includes(`implementou ${seloEm(REVISAO)}</span>`));
  assert.ok(doTicket(html, "I-206.T4").includes(`por Auditor ${seloEm(ARQUITETA)}`));
});

test("sem persona a página mostra — nos lugares da persona e carrega sem erro (CA-8)", () => {
  const html = pagina(demandaComAutoria(false));
  assert.doesNotMatch(html, /selo-persona/);
  assert.ok(html.includes('planejou <span class="muted">—</span>'));
  assert.ok(html.includes('encerrou <span class="muted">—</span>'));
  assert.ok(html.includes('por Agente <span class="muted">—</span>'));
});

test("a página mostra o próximo gate com o restante e o horário, ou «sem previsão», ou nada sem previsão no contrato", () => {
  const chegaEm = "2026-10-28T16:40:00.000Z";
  const fimEm = "2026-10-28T18:40:00.000Z";
  const comFim = pagina(
    dadosDaPagina({
      previsao: {
        gate: "gate_planejamento",
        restante_ms: 130 * 60_000,
        chega_em: chegaEm,
        fim: { restante_ms: 250 * 60_000, chega_em: fimEm },
      },
    }),
  );
  assert.match(comFim, new RegExp(`Próximo gate: gate_planejamento em ~2 h 10 min · por volta de ${hora(chegaEm)}`));
  assert.match(
    comFim,
    new RegExp(`<p class="dm-previsao-fim">Encerramento: ~4 h 10 min · por volta de ${hora(fimEm)}</p>`),
  );
  const fimSemPrevisao = pagina(
    dadosDaPagina({
      previsao: {
        gate: "gate_pr",
        restante_ms: 0,
        chega_em: chegaEm,
        fim: { sem_previsao: "falta histórico" },
      },
    }),
  );
  assert.match(fimSemPrevisao, /Próximo gate: gate_pr em ~0 min/);
  assert.match(
    fimSemPrevisao,
    /Encerramento: <strong>sem previsão<\/strong> <span class="muted">falta histórico<\/span>/,
  );
  assert.match(
    pagina(
      dadosDaPagina({
        previsao: {
          gate: "gate_pr",
          restante_ms: 130 * 60_000,
          inicia_em: "2026-10-28T14:00:00.000Z",
          chega_em: chegaEm,
          fim: { restante_ms: 250 * 60_000, chega_em: "2026-10-28T18:40:00.000Z" },
        },
      }),
    ),
    new RegExp(
      `Próximo gate: começa em ${hora("2026-10-28T14:00:00.000Z")} · gate_pr em ~2 h 10 min · por volta de ${hora(chegaEm)}`,
    ),
  );
  assert.match(
    pagina(dadosDaPagina({ previsao: { sem_previsao: "ticket falho" } })),
    /Próximo gate: <strong>sem previsão<\/strong>/,
  );
  assert.doesNotMatch(pagina(dadosDaPagina({ previsao: { sem_previsao: "ticket falho" } })), /Encerramento:/);
  assert.doesNotMatch(pagina(dadosDaPagina()), /Próximo gate/);
});

const SHA = "0123456789abcdef0123456789abcdef01234567";

type Feedback = NonNullable<Parameters<typeof pagina>[1]>[number];

const feedbackDe = (resto: Partial<Feedback> = {}): Feedback => ({
  id: 7,
  persona_id: DESENVOLVIMENTO.id,
  fonte: "feedback",
  texto: "mensagens de commit no imperativo",
  demanda_id: "I-206",
  artefato_tipo: "commit",
  artefato_id: SHA,
  em: EM,
  ...resto,
});

const paginaComArtefatosDaPersona = (persona: typeof DESENVOLVIMENTO | null): PaginaDaDemanda =>
  dadosDaPagina({
    rodadas: [rodadaDe("I-206.R1", "implementar")],
    tickets: [ticketDe("I-206.T3", "implementar", { rodada: "I-206.R1" })],
    commits: [{ sha: SHA, ticket: "I-206.T3", em: EM, persona }],
    decisoes: [
      {
        ticket: "I-206.T3",
        gate: "gate_pr",
        em: EM,
        resultado: "aprovado",
        por: persona === null ? "auditor" : "agente",
        persona,
      },
    ],
    respostas_automaticas: [
      { ticket: "I-206.T3", execucao: "E-1", pergunta: "Qual?", resposta: "Esta.", persona, em: EM },
    ],
    evidencias: [evidenciaDe("mensagem_pr", { titulo: "t" }, { ticket: "I-206.T3", persona })],
  });

test("o commit, a decisão, a evidência e a resposta automática de uma persona têm o botão Feedback e a âncora (CA-1 a CA-4)", () => {
  const html = pagina(paginaComArtefatosDaPersona(DESENVOLVIMENTO));
  for (const [tipo, id] of [
    ["commit", SHA],
    ["decisao", `I-206.T3@${EM}`],
    ["evidencia", `mensagem_pr@${EM}`],
    ["resposta", `E-1@${EM}`],
  ] as const) {
    assert.ok(
      html.includes(
        `<div class="dm-feedback" id="${ancoraDoArtefato(tipo, id)}" data-artefato-tipo="${tipo}" data-artefato-id="${id}"><button type="button" class="btn btn-pequeno" data-feedback="abrir">Feedback</button>`,
      ),
      tipo,
    );
  }
  assert.ok(html.includes(`id="artefato-commit-${SHA}"`));
  assert.ok(html.includes('<textarea id="feedback-novo-artefato-commit-'));
  assert.ok(html.includes('<span class="msg-erro" id="feedback-novo-artefato-commit-'));
});

test("o artefato sem persona não tem o botão Feedback (CA-9)", () => {
  const html = pagina(paginaComArtefatosDaPersona(null), [feedbackDe()]);
  assert.doesNotMatch(html, /data-feedback=|dm-feedback/);
});

test("o feedback pendente do artefato edita e apaga, e o incorporado só se lê com a orientação da memória (CA-1, CA-10)", () => {
  const html = pagina(paginaComArtefatosDaPersona(DESENVOLVIMENTO), [
    feedbackDe(),
    feedbackDe({ id: 8, texto: "já <incorporado>", reprocessamento_id: 3 }),
    feedbackDe({ id: 9, artefato_tipo: "decisao", artefato_id: "outro", texto: "de outro artefato" }),
  ]);
  const pendente = trecho(html, '<div class="dm-feedback-entrada" data-entrada="7">');
  assert.ok(pendente.includes('<span class="pill pill-neutro">Pendente</span>'));
  assert.ok(pendente.includes("mensagens de commit no imperativo"));
  assert.ok(pendente.includes('data-feedback="editar"'));
  assert.ok(pendente.includes('data-feedback="apagar"'));
  assert.ok(pendente.includes('<textarea id="feedback-7"'));
  const inicioDoIncorporado = html.indexOf('<div class="dm-feedback-entrada" data-entrada="8">');
  const incorporado = html.slice(inicioDoIncorporado, html.indexOf("</p></div>", inicioDoIncorporado));
  assert.ok(incorporado.includes("já &#60;incorporado&#62;"));
  assert.ok(incorporado.includes('<span class="pill pill-ok">Incorporado</span>'));
  assert.ok(incorporado.includes("edite o arquivo da memória"));
  assert.ok(incorporado.includes('href="/personas/1"'));
  assert.doesNotMatch(incorporado, /data-feedback=|<textarea/);
  assert.doesNotMatch(html, /de outro artefato/);
});

const em = (horaEMinuto: string): string => `2026-10-28T${horaEMinuto}:00.000Z`;
const cabecaDoTicket = (html: string, ref: string): string =>
  /<span class="dm-no-estado">.*/s.exec(doTicket(html, ref))?.[0] ?? "";
const linhaDaRodada = (html: string, ref: string): string => trecho(html, `<details class="dm-rodada" id="${ref}"`);
const comTickets = (tickets: Ticket[], resto: Partial<PaginaDaDemanda> = {}) =>
  pagina(dadosDaPagina({ rodadas: [rodadaDe("I-206.R1", "implementar")], tickets, ...resto }));

test("o ticket terminado mostra do início da primeira tentativa ao fim da última, com a duração (CA-1, CA-2, CA-13)", () => {
  const html = comTickets([
    ticketDe("I-206.T1", "implementar", { rodada: "I-206.R1", tempo: { inicio: em("19:47"), fim: em("20:53") } }),
  ]);
  const esperado = `${hora(em("19:47"))} → ${hora(em("20:53"))} · 1 h 6 min`;
  assert.ok(cabecaDoTicket(html, "I-206.T1").includes(`<span class="dm-no-tempo">${esperado}</span>`));
});

test("o ticket que falhou mostra o tempo ao lado da pílula Falhou (CA-3)", () => {
  const html = comTickets([
    ticketDe("I-206.T1", "implementar", {
      rodada: "I-206.R1",
      estado: "falhou",
      tempo: { inicio: em("10:00"), fim: em("10:12") },
    }),
  ]);
  assert.match(cabecaDoTicket(html, "I-206.T1"), /· 12 min<\/span><span class="pill [^"]*">Falhou<\/span>/);
});

for (const estado of ["concluido", "falhou", "cancelado"] as const)
  test(`o ticket ${estado} sem fim mostra só o início`, () => {
    const html = comTickets([
      ticketDe("I-206.T1", "implementar", { rodada: "I-206.R1", estado, tempo: { inicio: em("10:00") } }),
    ]);
    assert.ok(cabecaDoTicket(html, "I-206.T1").includes(`<span class="dm-no-tempo">${hora(em("10:00"))}</span>`));
  });

test("o ticket em execução mostra desde o início e o tempo corrido, e a rodada também (CA-4, CA-7)", () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse(em("19:59")) });
  try {
    const html = comTickets(
      [
        ticketDe("I-206.T1", "implementar", {
          rodada: "I-206.R1",
          estado: "em_execucao",
          tempo: { inicio: em("19:47") },
        }),
      ],
      { rodadas: [rodadaDe("I-206.R1", "implementar", { tempo: { inicio: em("19:47") } })] },
    );
    const esperado = `desde ${hora(em("19:47"))} · 12 min`;
    assert.ok(cabecaDoTicket(html, "I-206.T1").includes(esperado));
    assert.ok(linhaDaRodada(html, "I-206.R1").includes(`<span class="dm-rodada-tempo">${esperado}</span>`));
  } finally {
    mock.timers.reset();
  }
});

test("o ticket e a rodada sem tentativa não mostram tempo (CA-5, CA-8)", () => {
  const html = comTickets([ticketDe("I-206.T1", "implementar", { rodada: "I-206.R1", estado: "aberto" })]);
  assert.doesNotMatch(html, /dm-no-tempo|dm-rodada-tempo/);
});

test("a rodada concluída mostra a duração do primeiro início ao último fim ao lado do estado (CA-6)", () => {
  const html = comTickets(
    [ticketDe("I-206.T1", "implementar", { rodada: "I-206.R1", tempo: { inicio: em("09:00"), fim: em("10:30") } })],
    { rodadas: [rodadaDe("I-206.R1", "concluida", { tempo: { inicio: em("09:00"), fim: em("10:30") } })] },
  );
  assert.ok(linhaDaRodada(html, "I-206.R1").includes('</span><span class="dm-rodada-tempo">1 h 30 min</span>'));
});

test("Tempo por etapa lista as etapas com a soma, na ordem recebida, e some sem etapa terminada (CA-9 a CA-12)", () => {
  const html = pagina(
    dadosDaPagina({
      tempo_por_etapa: [
        { etapa: "planejar", duracao_ms: 300_000 },
        { etapa: "implementar", duracao_ms: 1_800_000 },
      ],
    }),
  );
  const secao = trecho(html, 'class="dm-lateral-secao dm-tempo-por-etapa"');
  assert.match(secao, /<h2>Tempo por etapa<\/h2>/);
  assert.match(
    secao,
    /<span class="dm-duracao-da-etapa">5 min<\/span>.*<span class="dm-duracao-da-etapa">30 min<\/span>/s,
  );
  assert.doesNotMatch(secao, /dm-papel/);
  assert.doesNotMatch(pagina(dadosDaPagina()), /Tempo por etapa/);
});

test("CA-3: o ticket que espera a vez do e2e mostra quem a ocupa, e o que não espera não mostra nada", () => {
  const html = comTickets([
    ticketDe("I-206.T1", "implementar", { rodada: "I-206.R1", aguardando_e2e: "I-300.T2" }),
    ticketDe("I-206.T2", "implementar", { rodada: "I-206.R1" }),
  ]);
  assert.match(doTicket(html, "I-206.T1"), /<p class="dm-texto dm-aguardando-e2e">aguardando e2e de I-300\.T2<\/p>/);
  assert.doesNotMatch(doTicket(html, "I-206.T2"), /aguardando e2e/);
});
