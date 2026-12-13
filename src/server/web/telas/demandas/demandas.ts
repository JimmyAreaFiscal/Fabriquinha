import {
  aparenciaDoEstado,
  colunasDoAndamento,
  estadosDaDemandaEmAndamento,
  etapaDoPapel,
  rotuloDaEtapa,
} from "../../apresentacao/etapas.ts";
import type { EstadoDemanda, EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { BoardDeDemandas, PaginaDaDemanda, PendenciaDoInicio } from "../../../system/api/contrato/demanda.ts";
import { markdown, markdownEmLinha } from "../../apresentacao/markdown.ts";
import {
  caminhoDaDemanda,
  caminhoDaSessao,
  escapar,
  pilulaDoEstadoDoTicket,
  rotuloDoEstadoDoTicket,
} from "../../apresentacao/render.ts";
import { pilulaDaPendencia, ROTULO_DO_TIPO_DE_PENDENCIA } from "../inicio/inicio.ts";
import { type ArtefatoMedido, anexoDoLink, enderecoDoVisualizador } from "../visualizador/visualizador.ts";
import { despachoDaEvidencia } from "./evidencias/despacho.ts";

type DemandaDoBoard = BoardDeDemandas["demandas"][number];

export const pilula = ([rotulo, classe]: readonly [string, string]): string =>
  `<span class="pill ${classe}">${escapar(rotulo)}</span>`;

const linkExterno = (url: string, texto: string): string =>
  /^https?:\/\//.test(url)
    ? `<a class="link" href="${escapar(url)}" target="_blank" rel="noopener">${texto} ↗</a>`
    : texto;

const rodada = (r: DemandaDoBoard["rodadas"][number]): string => {
  const pr = r.pr ? ` ${linkExterno(r.pr.url, `PR #${escapar(r.pr.id)}`)}` : "";
  return `<li><span class="id">${escapar(r.ref)}</span> ${pilula(aparenciaDoEstado(r.estado))}${pr}</li>`;
};

function cartao(d: DemandaDoBoard, todas: readonly DemandaDoBoard[]): string {
  const marcas = [
    ...d.pendencias.map(
      (p) =>
        `<span class="pill ${pilulaDaPendencia(p)}">aguarda você · ${ROTULO_DO_TIPO_DE_PENDENCIA[p.tipo].marca} · ${escapar(p.item)}</span>`,
    ),
    ...d.bloqueios.map((b) => {
      const titulo = todas.find((o) => o.id === b.demanda_id)?.titulo;
      const partes = [b.demanda_id, ...(titulo === undefined ? [] : [titulo]), aparenciaDoEstado(b.estado)[0]];
      return `<span class="pill pill-neutro">bloqueada por ${partes.map(escapar).join(" · ")}</span>`;
    }),
  ];
  return `<article class="cartao dm-cartao${d.pendencias.length > 0 ? " aguarda" : ""}">
    <div class="cartao-topo"><span class="id">${escapar(d.id)}</span><span class="tag">${escapar(d.projeto)}</span></div>
    <h3 class="cartao-titulo">${escapar(d.titulo)}</h3>
    <div>${pilula(aparenciaDoEstado(d.estado))}</div>
    ${d.rodadas.length > 0 ? `<ul class="dm-rodadas">${d.rodadas.map(rodada).join("")}</ul>` : ""}
    ${marcas.length > 0 ? `<div class="cartao-marcas">${marcas.join("")}</div>` : ""}
    <a class="link dm-abrir" href="${caminhoDaDemanda(d.id)}">abrir a demanda →</a>
  </article>`;
}

export function quadro({ demandas, trabalho }: BoardDeDemandas): string {
  const ativo = trabalho.map(
    (t) =>
      `<li><span class="id">${escapar(t.ref)}</span> ${rotuloDaEtapa(t.etapa)}${t.rodada === undefined ? "" : ` · rodada <span class="id">${escapar(t.rodada)}</span>`} <span class="pill ${pilulaDoEstadoDoTicket("em_execucao", t.pi_ativo)}">${rotuloDoEstadoDoTicket("em_execucao", t.pi_ativo)}</span></li>`,
  );
  return `<div class="cabeca-pagina"><h1>Demandas</h1></div>
  <section class="bloco bloco-aguarda" aria-labelledby="titulo-trabalho">
    <div class="secao-titulo"><h2 id="titulo-trabalho">Trabalho ativo</h2></div>
    ${ativo.length > 0 ? `<ul class="dm-trabalho">${ativo.join("")}</ul>` : '<p class="muted vazio">Não há trabalho em andamento.</p>'}
  </section>
  <section class="bloco" aria-labelledby="titulo-demandas">
    <div class="secao-titulo"><h2 id="titulo-demandas">Demandas</h2></div>
    ${demandas.length > 0 ? `<div class="dm-grade">${demandas.map((d) => cartao(d, demandas)).join("")}</div>` : '<p class="muted vazio">Nenhuma demanda em andamento.</p>'}
  </section>`;
}

/** O tipo da evidência como a página o mostra; o que não está aqui sai com a chave legível. */
const TIPO_DA_EVIDENCIA: Record<string, string> = {
  comportamento: "Comportamento",
  pr_aberto: "PR aberto",
  revisao_integral: "Revisão integral",
  plano: "Plano",
  execucao_testes: "Testes",
  matriz_fitness: "Fitness",
  relatorio_sonar: "SonarQube",
  arquivos_alterados: "Arquivos alterados",
  explicacao_fitness: "Explicação das fitness",
  comprovacao_criterios: "Comprovação dos critérios",
  criterios_aceite: "Critérios de aceite",
  desenho_solucao: "Desenho da solução",
  relatorio_impactos_arquitetura: "Impactos na arquitetura",
  prototipo: "Protótipo",
  relatorio_complexidade: "Complexidade",
  mensagem_pr: "Mensagem do PR",
  aula_codigo: "Aula do código",
  video_demonstracao: "Vídeo de demonstração",
  relatorio_produtividade: "Produtividade",
  testes_estresse: "Testes de estresse",
  analise_seguranca: "Análise de segurança",
};
const tipoDaEvidencia = (tipo: string): string => TIPO_DA_EVIDENCIA[tipo] ?? tipo.replaceAll("_", " ");

const ESTADO_DO_PASSO = {
  feito: ["Feito", "pill-ok"],
  pendente: ["Pendente", "pill-neutro"],
  aguardando: ["Aguardando você", "pill-aguarda"],
  falhou: ["Falhou", "pill-falha"],
} as const;

const RESULTADO_DO_REPROCESSAMENTO = {
  sucesso: ["Sucesso", "pill-ok"],
  falha: ["Falhou", "pill-falha"],
} as const;

type Pagina = PaginaDaDemanda;
type Evidencia = Pagina["evidencias"][number];

const DECISAO = { aprovado: ["Aprovado", "pill-ok"], reprovado: ["Reprovado", "pill-falha"] } as const;

/** O botão que solta o texto recolhido logo antes dele; o montar o esconde quando o texto já cabe. */
const LER_TUDO = '<button type="button" class="link dm-ler-tudo" data-expandir>ler tudo</button>';

const defeitosDaDecisao = (defeitos: Pagina["decisoes"][number]["defeitos"]): string =>
  defeitos === undefined
    ? ""
    : `<div class="dm-defeitos"><strong>Defeitos</strong><ul>${defeitos
        .map(
          (d) =>
            `<li><strong>${escapar(d.id)}</strong>${d.criterio === undefined ? "" : ` (${escapar(d.criterio)})`}: ${escapar(d.descricao)}<div class="dm-caso-concreto">Caso concreto: ${escapar(d.caso_concreto)}</div></li>`,
        )
        .join("")}</ul></div>`;

const conferenciaDaDecisao = (conferencia: Pagina["decisoes"][number]["conferencia"]): string =>
  conferencia === undefined
    ? ""
    : `<div class="dm-conferencia"><strong>Conferência</strong><ul>${conferencia
        .map(
          (c) =>
            `<li><strong>${escapar(c.id)}</strong> ${c.situacao === "corrigido" ? "corrigido" : "persiste"}: ${escapar(c.como_conferido)}</li>`,
        )
        .join("")}</ul></div>`;

/** A decisão do ticket: resultado, nota e motivo (CA-11), com defeitos e conferência da revisão integral (CA-9); o motivo longo fica recolhido em três linhas. */
const decisao = (d: Pagina["decisoes"][number]): string =>
  `<li class="dm-decisao dm-decisao-${d.resultado}"><div class="dm-recolhivel"><strong>${DECISAO[d.resultado][0]}</strong> por ${escapar(d.por.charAt(0).toUpperCase() + d.por.slice(1))}${d.por === "agente" || d.persona !== null ? ` ${selosDasPersonas([d.persona])}` : ""}${d.nota === undefined ? "" : ` · nota ${String(d.nota)}`}${d.motivo === undefined ? "" : `: ${escapar(d.motivo)}`}</div>${d.motivo === undefined ? "" : LER_TUDO}${defeitosDaDecisao(d.defeitos)}${conferenciaDaDecisao(d.conferencia)}</li>`;

/**
 * O resumo da evidência no chip: o resultado, nos tipos que a própria Fabriquinha gera; nos demais, o tipo legível.
 * A classe pinta o chip de verde ou vermelho.
 */
function resumoDaEvidencia({ tipo, dados }: Evidencia): { texto: string; classe: string } {
  const resultado = (ok: boolean, texto: string) => ({ texto, classe: ok ? " dm-chip-ok" : " dm-chip-falha" });
  switch (tipo) {
    case "execucao_testes":
      return resultado(true, "Testes ✓");
    case "matriz_fitness": {
      const { linhas } = dados as { linhas: { codigoSaida: number }[] };
      const passaram = linhas.filter((l) => l.codigoSaida === 0).length;
      return resultado(passaram === linhas.length, `Fitness ${String(passaram)}/${String(linhas.length)}`);
    }
    case "relatorio_sonar": {
      const { issues } = dados as { issues?: unknown[] };
      if (issues === undefined) return { texto: "SonarQube", classe: "" };
      return resultado(issues.length === 0, `SonarQube · ${String(issues.length)} issues`);
    }
    case "arquivos_alterados": {
      const { arquivos } = dados as { arquivos: { adicionadas: number; removidas: number }[] };
      const soma = (campo: "adicionadas" | "removidas") => arquivos.reduce((total, a) => total + a[campo], 0);
      return {
        texto: `${String(arquivos.length)} arquivos · +${String(soma("adicionadas"))} −${String(soma("removidas"))}`,
        classe: "",
      };
    }
    case "comprovacao_criterios": {
      const { criterios } = dados as { criterios: { atendido: boolean }[] };
      const atendidos = criterios.filter((c) => c.atendido).length;
      return resultado(atendidos === criterios.length, `Critérios ${String(atendidos)}/${String(criterios.length)}`);
    }
    default:
      return { texto: tipoDaEvidencia(tipo), classe: "" };
  }
}

const atributoDoArtefato = (artefato: ArtefatoMedido): string => `data-artefato="${escapar(JSON.stringify(artefato))}"`;

/** Qual artefato a evidência é, para medir a abertura: o tipo dela, o dono, a classe e o SHA-256 do anexo (se houver). */
function artefatoDaEvidencia(e: Evidencia, classe: ArtefatoMedido["classe"], link?: string): ArtefatoMedido {
  const anexo = link === undefined ? undefined : anexoDoLink(link)?.anexo;
  return {
    tipoDeArtefato: e.tipo,
    ...(e.ticket !== undefined && { ticket: e.ticket }),
    ...(e.rodada !== undefined && { rodada: e.rodada }),
    ...(anexo !== undefined && { anexo }),
    classe,
  };
}

/** O link do anexo na caixa: o vídeo e o texto abrem no visualizador, que mede o fim; os demais seguem o arquivo cru. */
function linkDoAnexo(e: Evidencia, a: Evidencia["anexos"][number]): string {
  const nome = escapar(a.nome);
  if (a.classe !== "video" && a.classe !== "texto")
    return `<a class="link" href="${escapar(a.link)}" target="_blank" rel="noopener">${nome}</a>`;
  const artefato = artefatoDaEvidencia(e, a.classe, a.link);
  return `<a class="link" href="${escapar(enderecoDoVisualizador(artefato, a.nome, a.link))}" target="_blank" rel="noopener" ${atributoDoArtefato(artefato)}>${nome}</a>`;
}

/**
 * As evidências em chips, junto de quem as gerou (CA-10). O chip abre na caixa os anexos e os dados, guardados no
 * `<template>` ao lado; a imagem anexada e o HTML ganham chip próprio, porque são o que o Auditor quer ver. Cada chip e
 * link que abre um artefato leva `data-artefato`, que a página usa para gravar a abertura.
 */
function chipsDasEvidencias(evidencias: readonly Evidencia[], criterios: readonly CriterioDeAceite[] = []): string {
  const chips = evidencias.flatMap((e) => {
    const nome = tipoDaEvidencia(e.tipo);
    const { texto, classe } = resumoDaEvidencia(e);
    const anexos = e.anexos.map((a) => `<li>${linkDoAnexo(e, a)}</li>`);
    const visualizacao = despachoDaEvidencia(e.tipo, e.dados, e.no_formato, { criterios });
    const conteudo = `${anexos.length > 0 ? `<ul class="dm-anexos">${anexos.join("")}</ul>` : ""}<div class="dm-dados">${visualizacao}</div>`;
    return [
      `<button type="button" class="dm-chip${classe}" data-evidencia="${escapar(`${nome} · ${e.ticket ?? e.rodada ?? "demanda"}`)}" ${atributoDoArtefato(artefatoDaEvidencia(e, "dados"))}>${texto}</button><template>${conteudo}</template>`,
      ...e.anexos
        .filter((a) => a.classe === "imagem")
        .map(
          (a) =>
            `<a class="dm-chip" href="${escapar(a.link)}" target="_blank" rel="noopener" data-imagem="${escapar(a.nome)}" ${atributoDoArtefato(artefatoDaEvidencia(e, "imagem", a.link))}>${escapar(a.nome)}</a>`,
        ),
      ...e.anexos
        .filter((a) => a.classe === "html")
        .map(
          (a) =>
            `<button type="button" class="dm-chip" data-html="${escapar(a.link)}" data-nome="${escapar(nome)}" ${atributoDoArtefato(artefatoDaEvidencia(e, "html", a.link))}>${escapar(nome)} · HTML</button>`,
        ),
    ];
  });
  return chips.length > 0 ? `<div class="dm-chips">${chips.join("")}</div>` : "";
}

/** O bloco delimitado de um gate ou formulário de ação: título em caixa alta e borda na cor do estado. */
const blocoDeAcao = (titulo: string, corpo: string, perigo = false, extra = ""): string =>
  `<div class="dm-gate${perigo ? " dm-gate-perigo" : ""}"${extra}><span class="dm-gate-titulo">${titulo}</span>${corpo}</div>`;

/** A ação do estado (CA-24 a CA-26): reabrir o ticket em falha com instrução, ou executar agora o aberto e elegível. */
function acaoDoTicket({ ref, estado, elegivel }: Pagina["tickets"][number]): string {
  const base = `/api/demandas/tickets/${escapar(ref)}`;
  if (estado === "aberto" && elegivel)
    return `<div class="dm-botoes"><button type="button" class="btn btn-grande btn-primario" data-acao="executar" data-caminho="${base}/executar">Executar agora</button></div>`;
  if (estado !== "falhou") return "";
  const campo = `instrucao-${escapar(ref)}`;
  return blocoDeAcao(
    `Reabrir ${escapar(ref)}`,
    `<label for="${campo}">Instrução (obrigatória para reabrir)</label><textarea id="${campo}" rows="3" aria-describedby="${campo}-erro"></textarea><span class="msg-erro" id="${campo}-erro" role="alert" hidden></span><div class="dm-botoes"><button type="button" class="btn btn-grande btn-primario" data-acao="reabrir" data-caminho="${base}/reabrir" data-campo="${campo}">Reabrir</button></div>`,
    true,
  );
}

type PersonaDoTrabalho = Pagina["execucoes"][number]["persona"];

const SEM_PERSONA = '<span class="muted">—</span>';

const seloDaPersona = (persona: NonNullable<PersonaDoTrabalho>): string =>
  `<a class="selo-persona" href="/personas/${String(persona.id)}">${escapar(persona.nome)}</a>`;

/** Os selos das personas, cada uma uma vez só; sem nenhuma, o traço. */
function selosDasPersonas(personas: readonly PersonaDoTrabalho[]): string {
  const distintas = new Map(personas.flatMap((persona) => (persona === null ? [] : [[persona.id, persona] as const])));
  return distintas.size > 0 ? [...distintas.values()].map(seloDaPersona).join(" ") : SEM_PERSONA;
}

/** A persona da última execução do ticket; sem execução, ou anterior à atribuição por persona, `null`. */
const personaDoTicket = (ref: string, p: Pagina): PersonaDoTrabalho =>
  p.execucoes
    .filter((e) => e.ticket === ref)
    .sort((a, b) => a.inicio.localeCompare(b.inicio))
    .at(-1)?.persona ?? null;

const personasDaEtapa = (etapa: EtapaTicket, tickets: Pagina["tickets"], p: Pagina): PersonaDoTrabalho[] =>
  tickets.filter((t) => t.etapa === etapa).map((t) => personaDoTicket(t.ref, p));

const autoria = (itens: readonly (readonly [papel: string, personas: readonly PersonaDoTrabalho[]])[]): string =>
  itens.map(([papel, personas]) => `<span class="dm-autor">${papel} ${selosDasPersonas(personas)}</span>`).join("");

/** O quadro de autoria no topo: quem planejou, quem revisou a demanda e quem encerrou (o `encerrar_rodada` da última rodada). */
function quadroDeAutoria(p: Pagina): string {
  const ultimaRodada = p.rodadas.at(-1)?.ref;
  const daUltimaRodada = p.tickets.filter((t) => t.rodada === ultimaRodada);
  return `<section class="dm-autoria" aria-label="Autoria da demanda">${autoria([
    ["planejou", personasDaEtapa(etapaDoPapel("planeja_a_demanda"), p.tickets, p)],
    ["revisou a demanda", personasDaEtapa(etapaDoPapel("revisa_a_demanda"), p.tickets, p)],
    [
      "encerrou",
      ultimaRodada === undefined ? [] : personasDaEtapa(etapaDoPapel("publica_o_pr_da_rodada"), daUltimaRodada, p),
    ],
  ])}</section>`;
}

/**
 * O ticket na linha do tempo. No ticket concluído e decidido, a decisão toma o lugar do "Concluído": a revisão reprovada
 * não pode parecer sucesso. O marco da linha leva a mesma cor.
 */
function ticket(t: Pagina["tickets"][number], p: Pagina): string {
  const minhas = p.decisoes.filter((d) => d.ticket === t.ref);
  const ultima = minhas.at(-1);
  const decidido = t.satisfaz_dependencia && ultima !== undefined ? ultima.resultado : undefined;
  const estado = decidido
    ? pilula(DECISAO[decidido])
    : `<span class="pill ${pilulaDoEstadoDoTicket(t.estado, t.pi_ativo)}">${rotuloDoEstadoDoTicket(t.estado, t.pi_ativo)}</span>`;
  const chat = t.sessao === undefined ? "" : ` <a class="link" href="${caminhoDaSessao(t.sessao)}">chat →</a>`;
  const marco = decidido ?? (t.estado === "aberto" && t.elegivel ? "elegivel" : t.estado);
  return `<li class="dm-ticket dm-marco-${marco}" id="${escapar(t.ref)}"><div class="dm-no">
    <div class="dm-no-cabeca"><span class="id">${escapar(t.ref)}</span> <strong>${rotuloDaEtapa(t.etapa)}</strong>${t.titulo === undefined ? "" : ` <span>${escapar(t.titulo)}</span>`} ${selosDasPersonas([personaDoTicket(t.ref, p)])}<span class="dm-no-estado">${estado}${chat}</span></div>
    ${t.instrucao === undefined ? "" : `<p class="dm-texto"><strong>Instrução:</strong> ${escapar(t.instrucao)}</p>`}
    ${t.motivo === undefined ? "" : `<p class="dm-texto dm-falha"><strong>Motivo da falha:</strong> ${escapar(t.motivo)}</p>`}
    ${minhas.length > 0 ? `<ul class="dm-decisoes">${minhas.map(decisao).join("")}</ul>` : ""}
    ${chipsDasEvidencias(
      p.evidencias.filter((e) => e.ticket === t.ref),
      criteriosDaDemanda(p),
    )}
    ${acaoDoTicket(t)}
  </div></li>`;
}

const listaDeTickets = (tickets: readonly Pagina["tickets"][number][], p: Pagina): string =>
  `<ol class="dm-tickets dm-tempo">${tickets.map((t) => ticket(t, p)).join("")}</ol>`;

/**
 * O botão que abre o PR na hospedagem, para o Auditor ler o diff antes de decidir; só com endereço http(s). Leva o
 * `data-artefato` do tipo `pr`, que a página usa para gravar a abertura. O `pr_aberto` é do ticket que encerrou a rodada,
 * e é por ele que a abertura é contada; sem esse ticket, vale a rodada.
 */
function botaoAbrirPR(
  pr: { id: string; url: string } | undefined,
  dono: Pick<ArtefatoMedido, "ticket" | "rodada">,
): string {
  if (!pr || !/^https?:\/\//.test(pr.url)) return "";
  const hospedagem = new URL(pr.url).hostname.endsWith("github.com") ? "GitHub" : "Azure DevOps";
  const artefato = atributoDoArtefato({ tipoDeArtefato: "pr", ...dono, classe: "pr" });
  return `<p class="dm-botoes"><a class="btn" href="${escapar(pr.url)}" target="_blank" rel="noopener" ${artefato}>Abrir PR #${escapar(pr.id)} no ${hospedagem} ↗</a></p>`;
}

/**
 * Os artefatos que embasam a decisão, dentro do próprio gate, para o Auditor não caçá-los na linha do tempo. De cada
 * tipo vale a última evidência: a revisão reprovada antes não é o estado que está em julgamento.
 */
function artefatosDoGate(evidencias: readonly Evidencia[], criterios: readonly CriterioDeAceite[]): string {
  const ultimaDeCadaTipo = [...new Map(evidencias.map((e) => [e.tipo, e])).values()];
  const chips = chipsDasEvidencias(ultimaDeCadaTipo, criterios);
  return chips === "" ? "" : blocoTitulado("Artefatos", chips);
}

/** O gate do PR da rodada (CA-20 a CA-23): aprovar com nota 1–5, ou reprovar com motivo e sem nota (D03). */
function gatePR(
  ref: string,
  pr: { id: string; url: string } | undefined,
  artefatos: string,
  ticketDoPR: string | undefined,
): string {
  const base = `/api/demandas/rodadas/${escapar(ref)}/pr`;
  const motivo = `motivo-${escapar(ref)}`;
  const nota = `nota-${escapar(ref)}`;
  const notas = [1, 2, 3, 4, 5].map((n) => `<option value="${String(n)}">${String(n)}</option>`).join("");
  const aprovar = blocoDeAcao(
    "Aprovação do PR",
    `${artefatos}${botaoAbrirPR(pr, ticketDoPR === undefined ? { rodada: ref } : { ticket: ticketDoPR })}<label for="${nota}">Nota (obrigatória para aprovar o PR)</label><select id="${nota}" aria-describedby="${nota}-erro"><option value="">Escolha a nota</option>${notas}</select><span class="msg-erro" id="${nota}-erro" role="alert" hidden></span>
    <div class="dm-botoes"><button type="button" class="btn btn-grande btn-primario" data-gate="aprovado" data-caminho="${base}" data-nota="${nota}">Aprovar PR</button></div>`,
    false,
    ` id="pr-${escapar(ref)}"`,
  );
  const reprovar = blocoDeAcao(
    "Reprovação do PR",
    `<label for="${motivo}">Motivo (obrigatório para reprovar o PR)</label><textarea id="${motivo}" rows="3" aria-describedby="${motivo}-erro"></textarea><span class="msg-erro" id="${motivo}-erro" role="alert" hidden></span>
    <div class="dm-botoes"><button type="button" class="btn btn-grande btn-reprovar" data-gate="reprovado" data-caminho="${base}" data-campo="${motivo}">Reprovar PR</button></div>`,
    true,
  );
  return aprovar + reprovar;
}

/**
 * A sessão de ajustes do PR reprovado: a conversa (mensagens, perguntas do agente, trabalho) acontece no chat da sessão
 * do ticket; aqui ficam o caminho até ele e a conclusão, que é do Auditor.
 */
function sessaoDeAjustes(ref: string, sessao: string | undefined): string {
  const abrir =
    sessao === undefined
      ? '<p class="muted vazio">A conversa começa quando o pi da sessão sobe.</p>'
      : `<p class="dm-texto">Converse com o agente, responda às perguntas dele e acompanhe o trabalho no chat da sessão.</p>`;
  const botaoAbrir =
    sessao === undefined
      ? ""
      : `<a class="btn btn-grande btn-primario" href="${caminhoDaSessao(sessao)}">Abrir a sessão →</a>`;
  return `<div id="ajustes-${escapar(ref)}">${blocoDeAcao(
    `Sessão de ajustes de ${escapar(ref)}`,
    `${abrir}<div class="dm-botoes">${botaoAbrir}<button type="button" class="btn btn-grande" data-acao="concluir" data-caminho="/api/demandas/rodadas/${encodeURIComponent(ref)}/ajustes/concluir">Concluir a sessão</button></div>`,
  )}</div>`;
}

function rodadaDaPagina(r: Pagina["rodadas"][number], p: Pagina): string {
  const meus = p.tickets.filter((t) => t.rodada === r.ref);
  const ticketAtual = (etapa: EtapaTicket) => meus.find((t) => t.ref === r.ticket_atual_por_etapa[etapa]);
  const encerra = ticketAtual(etapaDoPapel("publica_o_pr_da_rodada"));
  const etapaDosAjustes = etapaDoPapel("ajusta_o_pr_reprovado");
  const nota = p.decisoes.findLast((d) => d.ticket === encerra?.ref && d.resultado === "aprovado")?.nota;
  const { pr } = r;
  return `<section class="bloco dm-rodada" id="${escapar(r.ref)}" aria-labelledby="titulo-${escapar(r.ref)}">
    <div class="secao-titulo"><h2 id="titulo-${escapar(r.ref)}"><span class="id">${escapar(r.ref)}</span> ${escapar(r.titulo)}</h2></div>
    <div class="dm-linha">${pilula(aparenciaDoEstado(r.estado))}${nota === undefined ? "" : ` <span class="tag">nota ${String(nota)}</span>`}${pr === undefined ? "" : ` ${linkExterno(pr.url, `PR #${escapar(pr.id)}`)} ${selosDasPersonas([encerra === undefined ? null : personaDoTicket(encerra.ref, p)])}`}</div>
    <div class="dm-linha dm-autoria-rodada">${autoria([
      ["planejou", personasDaEtapa(etapaDoPapel("planeja_a_demanda"), p.tickets, p)],
      ["implementou", personasDaEtapa(etapaDoPapel("implementa_a_rodada"), meus, p)],
      ["revisou", personasDaEtapa(etapaDoPapel("revisa_a_rodada"), meus, p)],
      ["encerrou", personasDaEtapa(etapaDoPapel("publica_o_pr_da_rodada"), meus, p)],
    ])}</div>
    ${chipsDasEvidencias(
      p.evidencias.filter((e) => e.rodada === r.ref && e.ticket === undefined),
      criteriosDaDemanda(p),
    )}
    ${meus.length > 0 ? listaDeTickets(meus, p) : '<p class="muted vazio">Sem tickets.</p>'}
    ${r.estado === etapaDosAjustes ? sessaoDeAjustes(r.ref, ticketAtual(etapaDosAjustes)?.sessao) : ""}
    ${
      r.estado === "gate_pr"
        ? gatePR(
            r.ref,
            pr,
            artefatosDoGate(
              p.evidencias.filter((e) => e.rodada === r.ref || meus.some((t) => t.ref === e.ticket)),
              criteriosDaDemanda(p),
            ),
            encerra?.ref,
          )
        : ""
    }
  </section>`;
}

const secao = (id: string, titulo: string, corpo: string): string =>
  `<section class="bloco" aria-labelledby="${id}"><div class="secao-titulo"><h2 id="${id}">${titulo}</h2></div>${corpo}</section>`;

/** O encerramento final (CA-12): só com progresso; integração feita e limpeza falha nunca viram "nada integrado". */
function encerramento(
  { passos, limpeza_pendente: pendentes, falha, aguardando_merge }: Pagina["encerramento"],
  reprocessamentos: Pagina["reprocessamentos"],
): string {
  const feito = (nome: string) => passos.find((p) => p.passo === nome)?.feito === true;
  if (!passos.some((p) => p.feito) && !falha && pendentes.length === 0 && reprocessamentos.length === 0) return "";
  const limpezaFalhou = falha?.etapa === "limpeza" || pendentes.length > 0;
  const estados: [string, keyof typeof ESTADO_DO_PASSO][] = [
    ["Verificação", feito("verificacao") ? "feito" : falha?.etapa === "check_final" ? "falhou" : "pendente"],
    ["PR final", feito("pr") ? "feito" : "pendente"],
    [
      "Integração",
      feito("integracao")
        ? "feito"
        : falha?.etapa === "integracao"
          ? "falhou"
          : aguardando_merge
            ? "aguardando"
            : "pendente",
    ],
    ["Limpeza", limpezaFalhou ? "falhou" : feito("integracao") ? "feito" : "pendente"],
  ];
  const itens = estados.map(([nome, estado]) => {
    const motivo =
      estado === "falhou" && falha && (nome === "Limpeza") === (falha.etapa === "limpeza") ? falha : undefined;
    const detalhe = [
      ...(motivo ? [escapar(motivo.motivo)] : []),
      ...(estado === "aguardando" && aguardando_merge
        ? [linkExterno(aguardando_merge.url, "aprove e integre o PR final na plataforma")]
        : []),
      ...(nome === "Limpeza" && pendentes.length > 0 ? [`pendente: ${pendentes.map(escapar).join(", ")}`] : []),
    ];
    return `<li class="dm-passo"><strong>${nome}</strong> ${pilula(ESTADO_DO_PASSO[estado])}${detalhe.length > 0 ? ` <span class="dm-texto">${detalhe.join(" · ")}</span>` : ""}</li>`;
  });
  const resumo =
    feito("integracao") && limpezaFalhou
      ? '<p class="dm-texto dm-falha">Integração concluída. Limpeza falhou: o código já foi integrado, só a limpeza precisa de atenção.</p>'
      : "";
  const listaDosReprocessamentos =
    reprocessamentos.length === 0
      ? ""
      : `<h3>Reprocessamentos da memória</h3><ul class="dm-passos">${reprocessamentos.map(reprocessamentoDoEncerramento).join("")}</ul>`;
  return secao(
    "titulo-encerramento",
    "Encerramento final",
    `${resumo}<ul class="dm-passos">${itens.join("")}</ul>${listaDosReprocessamentos}`,
  );
}

const reprocessamentoDoEncerramento = ({ persona, resultado, motivo }: Pagina["reprocessamentos"][number]): string =>
  `<li class="dm-passo"><strong>${escapar(persona.nome)}</strong> ${pilula(RESULTADO_DO_REPROCESSAMENTO[resultado])}${motivo === undefined ? "" : ` <span class="dm-texto dm-falha">${escapar(motivo)}</span>`}</li>`;

/** Os gates que o estado pede: a rota da decisão e os rótulos dos dois botões. */
const GATES: Partial<Record<EstadoDemanda, { titulo: string; rota: string; aprovar: string; reprovar: string }>> = {
  gate_demanda: { titulo: "Aprovação da demanda", rota: "decisao", aprovar: "Aprovar", reprovar: "Reprovar" },
  gate_planejamento: {
    titulo: "Aprovação do planejamento",
    rota: "planejamento/decisao",
    aprovar: "Aprovar planejamento",
    reprovar: "Reprovar planejamento",
  },
};

interface CriterioDeAceite {
  id: string;
  dado: string;
  quando: string;
  entao: string;
}
interface DesenhoDaSolucao {
  resumo: string;
  arquivosPrevistos: { caminho: string; acao: string; motivo: string }[];
  foraDeEscopo: string[];
}
type Impacto = "baixo" | "medio" | "alto";
const IMPACTO: Record<Impacto, string> = { baixo: "baixo", medio: "médio", alto: "alto" };

/** A evidência `tipo` da própria demanda (sem rodada nem ticket), a última submetida. */
const evidenciaDaDemanda = (p: Pagina, tipo: string): Pagina["evidencias"][number] | undefined =>
  p.evidencias.findLast((e) => e.tipo === tipo && e.rodada === undefined && e.ticket === undefined);

const criteriosDaDemanda = (p: Pagina): CriterioDeAceite[] =>
  (evidenciaDaDemanda(p, "criterios_aceite")?.dados as { criterios?: CriterioDeAceite[] } | undefined)?.criterios ?? [];

const tabela = (cabecalho: string, linhas: string[]): string =>
  `<div class="rola"><table class="tabela"><thead><tr>${cabecalho}</tr></thead><tbody>${linhas.join("")}</tbody></table></div>`;

/** Uma célula com o texto curto do agente, em Markdown de linha. */
const celulaDoAgente = (texto: string): string => `<td class="md">${markdownEmLinha(texto)}</td>`;

/** Um card de número, com o rótulo no singular ou no plural. */
const numero = (valor: string, rotulo: string): string =>
  `<div class="numero"><strong>${valor}</strong><span>${rotulo}</span></div>`;
const contagem = (n: number, um: string, varios: string): string => numero(String(n), n === 1 ? um : varios);

const blocoTitulado = (titulo: string, corpo: string): string =>
  `<div><div class="titulo-bloco">${titulo}</div>${corpo}</div>`;

/** O card que abre o HTML da evidência na caixa; sem HTML anexado, nada. */
function cardDoHtml(e: Pagina["evidencias"][number], nome: string): string {
  const html = e.anexos.find((a) => a.classe === "html");
  return html
    ? `<button type="button" class="art" data-html="${escapar(html.link)}" data-nome="${escapar(nome)}" ${atributoDoArtefato(artefatoDaEvidencia(e, "html", html.link))}><span class="tipo">HTML</span>${nome}</button>`
    : "";
}

/**
 * O que o Auditor precisa para decidir a demanda: tipo, descrição e comportamento, os critérios de aceite em tabela e o
 * desenho da solução (números, resumo, arquivos previstos, fora de escopo e o HTML, que abre na caixa). Os números do
 * impacto só aparecem com o relatório de impactos na arquitetura.
 */
function oQueAAprovacaoMostra(p: Pagina): string {
  const comportamento = evidenciaDaDemanda(p, "comportamento")?.dados as { descricao: string } | undefined;
  const fatos =
    `<dl class="fatos"><dt>Tipo</dt><dd><span class="tag">${escapar(p.demanda.tipo)}</span></dd>` +
    `<dt>Descrição</dt><dd><div class="md">${markdown(p.demanda.descricao)}</div></dd>` +
    (comportamento ? `<dt>Comportamento</dt><dd><div class="md">${markdown(comportamento.descricao)}</div></dd>` : "") +
    "</dl>";
  const criterios = (evidenciaDaDemanda(p, "criterios_aceite")?.dados as { criterios: CriterioDeAceite[] } | undefined)
    ?.criterios;
  const tabelaDeCriterios = criterios
    ? tabela(
        "<th>ID</th><th>Dado</th><th>Quando</th><th>Então</th>",
        criterios.map(
          (c) =>
            `<tr><td class="mono">${escapar(c.id)}</td>${[c.dado, c.quando, c.entao].map(celulaDoAgente).join("")}</tr>`,
        ),
      )
    : '<p class="muted">Sem critérios de aceite.</p>';
  return `<div class="dm-aprovacao">${fatos}${blocoTitulado("Critérios de aceite", tabelaDeCriterios)}${blocoTitulado("Desenho da solução", desenhoDaSolucao(p))}</div>`;
}

function desenhoDaSolucao(p: Pagina): string {
  const evidencia = evidenciaDaDemanda(p, "desenho_solucao");
  if (!evidencia) return '<p class="muted">Sem desenho da solução.</p>';
  const desenho = evidencia.dados as DesenhoDaSolucao;
  const relatorio = evidenciaDaDemanda(p, "relatorio_impactos_arquitetura");
  const impactos = relatorio?.dados as { impacto: Impacto; novosAcoplamentos: unknown[] } | undefined;
  const numeros = [
    contagem(desenho.arquivosPrevistos.length, "arquivo previsto", "arquivos previstos"),
    ...(impactos
      ? [
          contagem(impactos.novosAcoplamentos.length, "acoplamento novo", "acoplamentos novos"),
          numero(
            `<span class="impacto-${impactos.impacto}">${IMPACTO[impactos.impacto]}</span>`,
            "impacto na arquitetura",
          ),
        ]
      : []),
  ];
  const arquivos = tabela(
    "<th>Arquivo</th><th>Ação</th><th>Motivo</th>",
    desenho.arquivosPrevistos.map(
      (a) =>
        `<tr><td class="mono">${escapar(a.caminho).replaceAll("/", "/<wbr>")}</td><td>${escapar(a.acao)}</td>${celulaDoAgente(a.motivo)}</tr>`,
    ),
  );
  const fora =
    desenho.foraDeEscopo.length > 0
      ? blocoTitulado(
          "Fora de escopo",
          `<div class="md"><ul>${desenho.foraDeEscopo.map((f) => `<li>${markdownEmLinha(f)}</li>`).join("")}</ul></div>`,
        )
      : "";
  const cards = [
    cardDoHtml(evidencia, "Desenho da solução"),
    ...(relatorio ? [cardDoHtml(relatorio, "Impactos na arquitetura")] : []),
  ].join("");
  return `<div class="dm-desenho"><div class="numeros">${numeros.join("")}</div><div class="md">${markdown(desenho.resumo)}</div>${blocoTitulado("Arquivos previstos", arquivos)}${fora}${cards === "" ? "" : `<div class="cards-art">${cards}</div>`}</div>`;
}

interface DecisaoDoPlano {
  decisao: string;
  motivo: string;
  alternativas_descartadas: string[];
}

/** As decisões que o agente registrou no último plano; sem nenhuma, o bloco diz que o plano não registrou. */
function decisoesDoPlano(evidenciasDoPlanejamento: readonly Evidencia[]): string {
  const plano = evidenciasDoPlanejamento.findLast((e) => e.tipo === "plano")?.dados as
    { decisoes?: DecisaoDoPlano[] } | undefined;
  const decisoes = plano?.decisoes ?? [];
  if (decisoes.length === 0)
    return blocoTitulado("Decisões do plano", '<p class="muted">O plano não registrou decisões.</p>');
  const itens = decisoes.map(
    (d) =>
      `<li><strong>${escapar(d.decisao)}</strong><div class="md">${markdownEmLinha(d.motivo)}</div>${
        d.alternativas_descartadas.length > 0
          ? `<div class="muted">Alternativas descartadas: ${d.alternativas_descartadas.map(escapar).join("; ")}</div>`
          : ""
      }</li>`,
  );
  return blocoTitulado("Decisões do plano", `<ul class="dm-tickets">${itens.join("")}</ul>`);
}

/**
 * O formulário do gate do estado atual (CA-14 a CA-19); fora de um gate, nada. O motivo só vale para reprovar. Na
 * aprovação da demanda, o que o Auditor lê para decidir vem antes do motivo.
 */
function gate(p: Pagina): string {
  const { id, estado } = p.demanda;
  const g = GATES[estado];
  if (!g) return "";
  const campo = `motivo-${g.rota.replaceAll("/", "-")}`;
  const planejadores = p.tickets.filter((t) => t.etapa === etapaDoPapel("planeja_a_demanda")).map((t) => t.ref);
  const evidenciasDoPlanejamento = p.evidencias.filter(
    (e) => e.ticket !== undefined && planejadores.includes(e.ticket),
  );
  const leitura =
    estado === "gate_demanda"
      ? oQueAAprovacaoMostra(p)
      : `${decisoesDoPlano(evidenciasDoPlanejamento)}${artefatosDoGate(evidenciasDoPlanejamento, criteriosDaDemanda(p))}`;
  const botao = (resultado: "aprovado" | "reprovado", rotulo: string) =>
    `<button type="button" class="btn btn-grande ${resultado === "aprovado" ? "btn-primario" : "btn-reprovar"}" data-gate="${resultado}" data-caminho="/api/demandas/${escapar(id)}/${g.rota}" data-campo="${campo}">${rotulo}</button>`;
  return blocoDeAcao(
    g.titulo,
    `${leitura}<label for="${campo}">Motivo (obrigatório para ${g.reprovar.toLowerCase()})</label><textarea id="${campo}" rows="3" aria-describedby="${campo}-erro"></textarea><span class="msg-erro" id="${campo}-erro" role="alert" hidden></span><div class="dm-botoes">${botao("reprovado", g.reprovar)}${botao("aprovado", g.aprovar)}</div>`,
    false,
    ' id="gate"',
  );
}

/** Um cartão da lateral: o contexto que acompanha o Auditor enquanto ele desce pela linha do tempo. */
const cartaoLateral = (id: string, titulo: string, corpo: string): string =>
  `<section class="superficie dm-cartao-lateral" aria-labelledby="${id}"><h2 class="titulo-bloco" id="${id}">${titulo}</h2>${corpo}</section>`;

/**
 * Cancelar (CA-27) ou arquivar (CA-29). Cancelar só abre a confirmação, que lista as dependentes que vão junto; nada é
 * enviado antes de confirmar.
 */
function acoesDaDemanda({ demanda: { id, terminal, arquivavel }, dependentes }: Pagina): string {
  const caminho = `/api/demandas/${escapar(id)}`;
  const botao = (acao: string, classe: string, rotulo: string, extra = "") =>
    `<button type="button" class="btn btn-grande ${classe}" data-demanda="${acao}"${extra}>${rotulo}</button>`;
  if (arquivavel)
    return cartaoLateral(
      "titulo-acoes",
      "Ações",
      `<div class="dm-botoes">${botao("arquivar", "btn-primario", "Arquivar", ` data-caminho="${caminho}/arquivar"`)}</div>`,
    );
  if (terminal) return "";
  const junto =
    dependentes.length > 0
      ? `<p class="dm-texto">Estas demandas dependem desta e serão canceladas junto:</p><ul class="dm-tickets">${dependentes.map((d) => `<li class="dm-linha"><a class="link id" href="${caminhoDaDemanda(d.demanda_id)}">${escapar(d.demanda_id)}</a> ${escapar(d.titulo)} ${pilula(aparenciaDoEstado(d.estado))}</li>`).join("")}</ul>`
      : '<p class="dm-texto">Nenhuma outra demanda depende desta.</p>';
  return cartaoLateral(
    "titulo-acoes",
    "Ações",
    `<div class="dm-botoes">${botao("abrir-cancelar", "btn-reprovar", "Cancelar a demanda")}</div>
    ${blocoDeAcao(`Cancelar ${escapar(id)}`, `${junto}<div class="dm-botoes">${botao("voltar", "", "Voltar")}${botao("cancelar", "btn-reprovar", "Confirmar o cancelamento", ` data-caminho="${caminho}/cancelar"`)}</div>`, true, " data-confirmar-cancelar hidden")}`,
  );
}

/** Onde, na página, o Auditor resolve a Pendência; a revisão parada não tem lugar na página. */
function alvoDaPendencia({ tipo, item }: PendenciaDoInicio): string | undefined {
  const ehRodada = item.includes(".R");
  switch (tipo) {
    case "gate_humano":
      return ehRodada ? `pr-${item}` : "gate";
    case "acao_externa":
      return "titulo-encerramento";
    case "dialogo_do_agente":
      return ehRodada ? `ajustes-${item}` : item;
    case "item_bloqueado":
    case "despacho_parado":
      return item;
    case "revisao_parada":
      return undefined;
  }
}

/** O que espera o Auditor, como o servidor derivou, com o link até onde ele age. */
function pendenciasDaPagina({ pendencias }: Pagina): string {
  if (pendencias.length === 0) return "";
  const itens = pendencias.map((p) => {
    const alvo = alvoDaPendencia(p);
    const texto = `${escapar(ROTULO_DO_TIPO_DE_PENDENCIA[p.tipo].acao)} ${escapar(p.item)}: ${escapar(p.motivo)}`;
    return alvo === undefined
      ? `<li>${texto}</li>`
      : `<li><a class="link" href="#${escapar(alvo)}">${texto} ↓</a></li>`;
  });
  return `<section class="superficie dm-cartao-lateral dm-aguarda" aria-labelledby="titulo-aguarda"><h2 class="titulo-bloco" id="titulo-aguarda">Aguarda você</h2><ul class="dm-tickets">${itens.join("")}</ul></section>`;
}

interface Comprovacao {
  criterios: { id: string; atendido: boolean }[];
}

/**
 * Os critérios de aceite com o resultado da última comprovação; o que falhou diz em quantas comprovações, para a rodada
 * que anda em círculo saltar aos olhos.
 */
function criteriosDaLateral(p: Pagina): string {
  const criterios = (evidenciaDaDemanda(p, "criterios_aceite")?.dados as { criterios: CriterioDeAceite[] } | undefined)
    ?.criterios;
  if (!criterios) return "";
  const comprovacoes = p.evidencias
    .filter((e) => e.tipo === "comprovacao_criterios")
    .map((e) => (e.dados as Comprovacao).criterios);
  const itens = criterios.map((c) => {
    const resultados = comprovacoes.flatMap((lista) => lista.filter((x) => x.id === c.id).map((x) => x.atendido));
    const ultimo = resultados.at(-1);
    const falhas = resultados.filter((atendido) => !atendido).length;
    const [classe, estado] =
      ultimo === undefined
        ? ["neutro", "sem comprovação"]
        : ultimo
          ? ["ok", "comprovado"]
          : ["falha", `não comprovado em ${String(falhas)} ${falhas === 1 ? "comprovação" : "comprovações"}`];
    return `<li><div class="dm-linha"><span class="dm-bolinha dm-bolinha-${classe}" aria-hidden="true"></span><span class="mono">${escapar(c.id)}</span><span class="muted">${estado}</span></div><div class="dm-ca-entao md">${markdownEmLinha(c.entao)}</div></li>`;
  });
  return cartaoLateral("titulo-criterios", "Critérios de aceite", `<ul class="dm-criterios">${itens.join("")}</ul>`);
}

/** Os estados da demanda no trilho do cabeçalho, até a conclusão; os losangos são os gates do Auditor. */
function trilho(): { estado: EstadoDemanda; gate: boolean }[] {
  const gates = new Set<string>(colunasDoAndamento().flatMap((coluna) => (coluna.gate ? [coluna.estado] : [])));
  return [...estadosDaDemandaEmAndamento(), "concluida" as const].map((estado) => ({
    estado,
    gate: gates.has(estado),
  }));
}

/** Onde o estado fica no trilho: concluída e arquivada o completam, e a cancelada fica sem ele. */
function posicaoNoTrilho(estado: EstadoDemanda, passos: readonly { estado: EstadoDemanda }[]): number | undefined {
  switch (estado) {
    case "cancelada":
      return undefined;
    case "concluida":
    case "arquivada":
      return passos.length;
    default:
      return passos.findIndex((passo) => passo.estado === estado);
  }
}

/** Onde a demanda está no caminho; concluída e arquivada completam o trilho, e a cancelada fica sem ele. */
function trilhoDeEstados(estado: EstadoDemanda): string {
  const passosDoTrilho = trilho();
  const atual = posicaoNoTrilho(estado, passosDoTrilho);
  if (atual === undefined) return "";
  const passos = passosDoTrilho.map(({ estado: passo, gate }, i) => {
    const classes = [
      "dm-passo-trilho",
      ...(gate ? ["gate"] : []),
      ...(i < atual ? ["feito"] : i === atual ? ["atual"] : []),
    ];
    return `<li class="${classes.join(" ")}"${i === atual ? ' aria-current="step"' : ""}><span class="dm-marco-trilho"></span><span>${escapar(aparenciaDoEstado(passo)[0])}</span></li>`;
  });
  return `<ol class="dm-trilho" aria-label="Fases da demanda">${passos.join("")}</ol>`;
}

/**
 * A linha do tempo, na ordem dos tickets: os globais de antes da primeira rodada (demanda e planejamento), as rodadas e
 * os globais que vieram depois delas.
 */
function linhaDoTempo(p: Pagina): string {
  const primeira = p.tickets.findIndex((t) => t.rodada !== undefined);
  const corte = primeira === -1 ? p.tickets.length : primeira;
  const globais = (id: string, titulo: string, tickets: Pagina["tickets"]) => {
    const deles = tickets.filter((t) => t.rodada === undefined);
    return deles.length > 0 ? secao(id, titulo, listaDeTickets(deles, p)) : "";
  };
  return [
    globais("titulo-antes", "Antes das rodadas", p.tickets.slice(0, corte)),
    ...p.rodadas.map((r) => rodadaDaPagina(r, p)),
    globais("titulo-depois", "Depois das rodadas", p.tickets.slice(corte)),
  ].join("");
}

/**
 * A página em mesa: a lateral fixa com o que aguarda o Auditor e o contexto da demanda; ao centro, o gate do estado, a
 * linha do tempo e o encerramento. Na aprovação da demanda, o próprio gate já mostra a descrição e os critérios.
 */
export function pagina(p: PaginaDaDemanda): string {
  const { demanda: d } = p;
  const naAprovacao = d.estado === "gate_demanda";
  const evidenciasDaDemanda = chipsDasEvidencias(
    p.evidencias.filter((e) => e.rodada === undefined && e.ticket === undefined),
    criteriosDaDemanda(p),
  );
  const lateral = [
    pendenciasDaPagina(p),
    naAprovacao ? "" : criteriosDaLateral(p),
    naAprovacao
      ? ""
      : cartaoLateral(
          "titulo-descricao",
          "Descrição",
          `<div class="md dm-descricao">${markdown(d.descricao)}</div>${LER_TUDO}`,
        ),
    p.dependencias.length > 0
      ? cartaoLateral(
          "titulo-dependencias",
          "Dependências",
          `<ul class="dm-tickets">${p.dependencias.map((x) => `<li class="dm-linha"><a class="link id" href="${caminhoDaDemanda(x.demanda_id)}">${escapar(x.demanda_id)}</a> ${pilula(aparenciaDoEstado(x.estado))}</li>`).join("")}</ul>`,
        )
      : "",
    evidenciasDaDemanda === "" ? "" : cartaoLateral("titulo-evidencias", "Evidências da demanda", evidenciasDaDemanda),
    acoesDaDemanda(p),
  ];
  return `<a class="link" href="/home">← Início</a>
  <div class="cabeca-pagina dm-cabeca"><h1>${escapar(d.titulo)}</h1>
    <div class="dm-linha"><span class="id">${escapar(d.id)}</span><span class="tag">${escapar(d.projeto)}</span><span class="tag">${escapar(d.tipo)}</span>${pilula(aparenciaDoEstado(d.estado))}<span class="muted">Custo ${escapar(p.uso.textoDoCusto)}</span></div></div>
  ${trilhoDeEstados(d.estado)}
  ${quadroDeAutoria(p)}
  <div class="dm-mesa">
    <aside class="dm-lateral" aria-label="Contexto da demanda">${lateral.join("")}</aside>
    <div class="dm-principal">${gate(p)}${linhaDoTempo(p)}${encerramento(p.encerramento, p.reprocessamentos)}</div>
  </div>`;
}
