/**
 * O andamento da demanda: as rodadas, uma linha cada, que abrem os tickets com as decisões, as evidências e as ações; o
 * encerramento final; e quem fez cada parte, com o selo da persona. Funções puras que devolvem HTML.
 */
import type { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { aparenciaDoEstado, etapaDoPapel, rotuloDaEtapa } from "../../apresentacao/etapas.ts";
import { caminhoDaSessao, escapar, pilulaDoEstadoDoTicket, rotuloDoEstadoDoTicket } from "../../apresentacao/render.ts";
import {
  chipsDasEvidencias,
  type ContextoDasEvidencias,
  contextoDasEvidencias,
  type Pagina,
  refCurta,
} from "./artefatos-da-demanda.ts";

type Ticket = Pagina["tickets"][number];
type Rodada = Pagina["rodadas"][number];
type PersonaDoTrabalho = Pagina["execucoes"][number]["persona"];

export const pilula = ([rotulo, classe]: readonly [string, string]): string =>
  `<span class="pill ${classe}">${escapar(rotulo)}</span>`;

export const linkExterno = (url: string, texto: string): string =>
  /^https?:\/\//.test(url)
    ? `<a class="link" href="${escapar(url)}" target="_blank" rel="noopener">${texto} ↗</a>`
    : texto;

const SEM_PERSONA = '<span class="muted">—</span>';

/** A cor do avatar das personas padrão; as demais ficam na cor neutra. */
const AVATAR_DA_PERSONA: Record<string, string> = {
  desenvolvimento: " avatar-desenvolvimento",
  revisao: " avatar-revisao",
  encerramento: " avatar-encerramento",
};

const chaveDoNome = (nome: string): string =>
  nome
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** O selo leva à persona; a sigla do avatar vem do CSS (`data-sigla`), para o texto do selo ser só o nome. */
const seloDaPersona = ({ id, nome }: NonNullable<PersonaDoTrabalho>): string =>
  `<a class="selo-persona" href="/personas/${String(id)}"><span class="avatar-persona${AVATAR_DA_PERSONA[chaveDoNome(nome)] ?? ""}" data-sigla="${escapar(nome.slice(0, 2))}" aria-hidden="true"></span>${escapar(nome)}</a>`;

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

const ticketsDaEtapa = (etapa: EtapaTicket, tickets: readonly Ticket[]): Ticket[] =>
  tickets.filter((t) => t.etapa === etapa);

const personasDosTickets = (tickets: readonly Ticket[], p: Pagina): PersonaDoTrabalho[] =>
  tickets.map((t) => personaDoTicket(t.ref, p));

const autoria = (itens: readonly (readonly [papel: string, personas: readonly PersonaDoTrabalho[]])[]): string =>
  itens.map(([papel, personas]) => `<span class="dm-autor">${papel} ${selosDasPersonas(personas)}</span>`).join("");

/**
 * Quem fez a demanda, na coluna da direita: quem planejou, e, na última rodada, quem implementou, revisou e encerrou,
 * e quem revisou a demanda. Só os papéis que a demanda já teve; sem nenhum, nada.
 */
export function quemFez(p: Pagina): string {
  const ultima = p.rodadas.at(-1)?.ref;
  const daUltima = p.tickets.filter((t) => ultima !== undefined && t.rodada === ultima);
  const papeis: [string, Ticket[]][] = [
    ["planejou", ticketsDaEtapa(etapaDoPapel("planeja_a_demanda"), p.tickets)],
    ["implementou", ticketsDaEtapa(etapaDoPapel("implementa_a_rodada"), daUltima)],
    ["revisou", ticketsDaEtapa(etapaDoPapel("revisa_a_rodada"), daUltima)],
    ["revisou a demanda", ticketsDaEtapa(etapaDoPapel("revisa_a_demanda"), p.tickets)],
    ["encerrou", ticketsDaEtapa(etapaDoPapel("publica_o_pr_da_rodada"), daUltima)],
  ];
  const linhas = papeis
    .filter(([, tickets]) => tickets.length > 0)
    .map(
      ([papel, tickets]) =>
        `<li><span class="dm-papel">${papel}</span> <span class="dm-selos">${selosDasPersonas(personasDosTickets(tickets, p))}</span></li>`,
    );
  return linhas.length === 0
    ? ""
    : `<section class="dm-lateral-secao dm-quem-fez" aria-label="Autoria da demanda"><h2>Quem fez</h2><ul>${linhas.join("")}</ul></section>`;
}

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

/** O bloco de uma ação do ticket ou da rodada: título e corpo, com a borda na cor do estado. */
export const blocoDeAcao = (titulo: string, corpo: string, perigo = false, extra = ""): string =>
  `<div class="dm-acao${perigo ? " dm-acao-perigo" : ""}"${extra}><span class="dm-acao-titulo">${titulo}</span>${corpo}</div>`;

/** A ação do estado (CA-24 a CA-26): reabrir o ticket em falha com instrução, ou executar agora o aberto e elegível. */
function acaoDoTicket({ ref, estado, elegivel }: Ticket): string {
  const base = `/api/demandas/tickets/${escapar(ref)}`;
  if (estado === "aberto" && elegivel)
    return `<div class="dm-botoes"><button type="button" class="btn btn-primario" data-acao="executar" data-caminho="${base}/executar">Executar agora</button></div>`;
  if (estado !== "falhou") return "";
  const campo = `instrucao-${escapar(ref)}`;
  return blocoDeAcao(
    `Reabrir ${escapar(ref)}`,
    `<label for="${campo}">Instrução (obrigatória para reabrir)</label><textarea id="${campo}" rows="2" aria-describedby="${campo}-erro"></textarea><span class="msg-erro" id="${campo}-erro" role="alert" hidden></span><div class="dm-botoes"><button type="button" class="btn btn-primario" data-acao="reabrir" data-caminho="${base}/reabrir" data-campo="${campo}">Reabrir</button></div>`,
    true,
  );
}

/**
 * O ticket na rodada. No ticket concluído e decidido, a decisão toma o lugar do "Concluído": a revisão reprovada não
 * pode parecer sucesso.
 */
function ticket(t: Ticket, p: Pagina, contexto: ContextoDasEvidencias): string {
  const minhas = p.decisoes.filter((d) => d.ticket === t.ref);
  const ultima = minhas.at(-1);
  const decidido = t.satisfaz_dependencia && ultima !== undefined ? ultima.resultado : undefined;
  const estado = decidido
    ? pilula(DECISAO[decidido])
    : `<span class="pill ${pilulaDoEstadoDoTicket(t.estado, t.pi_ativo)}">${rotuloDoEstadoDoTicket(t.estado, t.pi_ativo)}</span>`;
  const chat = t.sessao === undefined ? "" : ` <a class="link" href="${caminhoDaSessao(t.sessao)}">chat →</a>`;
  return `<li class="dm-ticket" id="${escapar(t.ref)}"><div class="dm-no">
    <div class="dm-no-cabeca"><span class="id">${escapar(t.ref)}</span> <strong>${rotuloDaEtapa(t.etapa)}</strong>${t.titulo === undefined ? "" : ` <span class="dm-no-titulo">${escapar(t.titulo)}</span>`} ${selosDasPersonas([personaDoTicket(t.ref, p)])}<span class="dm-no-estado">${estado}${chat}</span></div>
    ${t.instrucao === undefined ? "" : `<p class="dm-texto"><strong>Instrução:</strong> ${escapar(t.instrucao)}</p>`}
    ${t.motivo === undefined ? "" : `<p class="dm-texto dm-falha"><strong>Motivo da falha:</strong> ${escapar(t.motivo)}</p>`}
    ${minhas.length > 0 ? `<ul class="dm-decisoes">${minhas.map(decisao).join("")}</ul>` : ""}
    ${chipsDasEvidencias(
      p.evidencias.filter((e) => e.ticket === t.ref),
      contexto,
    )}
    ${acaoDoTicket(t)}
  </div></li>`;
}

const listaDeTickets = (tickets: readonly Ticket[], p: Pagina, contexto: ContextoDasEvidencias): string =>
  `<ol class="dm-tickets">${tickets.map((t) => ticket(t, p, contexto)).join("")}</ol>`;

/** O ticket pede o Auditor ou está andando: a linha dele fica aberta. */
const pedeAtencao = (t: Ticket): boolean =>
  t.estado === "falhou" || t.estado === "em_execucao" || (t.estado === "aberto" && t.elegivel);

/**
 * A sessão de ajustes do PR reprovado: a conversa acontece no chat da sessão do ticket; aqui ficam o caminho até ele e
 * a conclusão, que é do Auditor.
 */
function sessaoDeAjustes(ref: string, sessao: string | undefined): string {
  const texto =
    sessao === undefined
      ? '<p class="muted vazio">A conversa começa quando o pi da sessão sobe.</p>'
      : '<p class="dm-texto">Converse com o agente, responda às perguntas dele e acompanhe o trabalho no chat da sessão.</p>';
  const abrir =
    sessao === undefined ? "" : `<a class="btn btn-primario" href="${caminhoDaSessao(sessao)}">Abrir a sessão →</a>`;
  return `<div id="ajustes-${escapar(ref)}">${blocoDeAcao(
    `Sessão de ajustes de ${escapar(ref)}`,
    `${texto}<div class="dm-botoes">${abrir}<button type="button" class="btn" data-acao="concluir" data-caminho="/api/demandas/rodadas/${encodeURIComponent(ref)}/ajustes/concluir">Concluir a sessão</button></div>`,
  )}</div>`;
}

/** O tom do texto do estado na linha da rodada, pela cor da pílula. */
const tomDoEstado = (pilulaDoEstado: string): string => pilulaDoEstado.replace("pill-", "dm-tom-");

interface LinhaDoAndamento {
  id: string;
  ref: string;
  titulo: string;
  estado: readonly [rotulo: string, pilula: string];
  pr: string;
  aberta: boolean;
  corpo: string;
}

/** A linha da rodada (ou dos tickets fora delas), que abre o corpo com os tickets. */
const linhaDoAndamento = ({ id, ref, titulo, estado, pr, aberta, corpo }: LinhaDoAndamento): string =>
  `<details class="dm-rodada" id="${escapar(id)}" aria-labelledby="titulo-${escapar(id)}"${aberta ? " open" : ""}><summary class="dm-rodada-linha"><span class="dm-rodada-ref">${escapar(ref)}</span><span class="dm-rodada-titulo" id="titulo-${escapar(id)}">${escapar(titulo)}</span><span class="dm-rodada-estado ${tomDoEstado(estado[1])}">${escapar(estado[0])}</span><span class="dm-rodada-pr">${pr}</span></summary><div class="dm-rodada-corpo">${corpo}</div></details>`;

function linhaDaRodada(r: Rodada, p: Pagina, contexto: ContextoDasEvidencias, atual: boolean): string {
  const meus = p.tickets.filter((t) => t.rodada === r.ref);
  const ticketAtual = (etapa: EtapaTicket) => meus.find((t) => t.ref === r.ticket_atual_por_etapa[etapa]);
  const encerra = ticketAtual(etapaDoPapel("publica_o_pr_da_rodada"));
  const etapaDosAjustes = etapaDoPapel("ajusta_o_pr_reprovado");
  const nota = p.decisoes.findLast((d) => d.ticket === encerra?.ref && d.resultado === "aprovado")?.nota;
  const { pr } = r;
  const estado = aparenciaDoEstado(r.estado);
  const corpo = `<div class="dm-linha">${pilula(estado)}${nota === undefined ? "" : ` <span class="tag">nota ${String(nota)}</span>`}${pr === undefined ? "" : ` ${linkExterno(pr.url, `PR #${escapar(pr.id)}`)} ${selosDasPersonas([encerra === undefined ? null : personaDoTicket(encerra.ref, p)])}`}</div>
    <div class="dm-linha dm-autoria-rodada">${autoria([
      ["planejou", personasDosTickets(ticketsDaEtapa(etapaDoPapel("planeja_a_demanda"), p.tickets), p)],
      ["implementou", personasDosTickets(ticketsDaEtapa(etapaDoPapel("implementa_a_rodada"), meus), p)],
      ["revisou", personasDosTickets(ticketsDaEtapa(etapaDoPapel("revisa_a_rodada"), meus), p)],
      ["encerrou", personasDosTickets(ticketsDaEtapa(etapaDoPapel("publica_o_pr_da_rodada"), meus), p)],
    ])}</div>
    ${chipsDasEvidencias(
      p.evidencias.filter((e) => e.rodada === r.ref && e.ticket === undefined),
      contexto,
    )}
    ${meus.length > 0 ? listaDeTickets(meus, p, contexto) : '<p class="muted vazio">Sem tickets.</p>'}
    ${r.estado === etapaDosAjustes ? sessaoDeAjustes(r.ref, ticketAtual(etapaDosAjustes)?.sessao) : ""}`;
  return linhaDoAndamento({
    id: r.ref,
    ref: refCurta(r.ref),
    titulo: r.titulo,
    estado,
    pr: pr === undefined ? "" : `#${escapar(pr.id)}`,
    aberta: atual || r.estado === etapaDosAjustes || r.estado === "gate_pr" || meus.some(pedeAtencao),
    corpo,
  });
}

/** Os tickets fora das rodadas (a demanda e o planejamento antes delas, a revisão e o encerramento depois). */
function linhaDosGlobais(
  id: string,
  titulo: string,
  tickets: readonly Ticket[],
  p: Pagina,
  contexto: ContextoDasEvidencias,
  atual: boolean,
): string {
  const deles = tickets.filter((t) => t.rodada === undefined);
  const ultimo = deles.at(-1);
  if (ultimo === undefined) return "";
  return linhaDoAndamento({
    id,
    ref: "",
    titulo,
    estado: [
      rotuloDoEstadoDoTicket(ultimo.estado, ultimo.pi_ativo),
      pilulaDoEstadoDoTicket(ultimo.estado, ultimo.pi_ativo).replace(" sem-pulso", ""),
    ],
    pr: "",
    aberta: atual || deles.some(pedeAtencao),
    corpo: listaDeTickets(deles, p, contexto),
  });
}

/**
 * As rodadas, da mais recente para a mais antiga, entre os tickets globais de depois e de antes delas. Fica aberta a
 * linha atual (a do último ticket, na demanda que não terminou), a que espera o Auditor (o PR ou os ajustes) e a que
 * tem ticket pedindo o Auditor ou andando.
 */
export function rodadasDaDemanda(p: Pagina): string {
  if (p.tickets.length === 0 && p.rodadas.length === 0) return "";
  const contexto = contextoDasEvidencias(p);
  const primeira = p.tickets.findIndex((t) => t.rodada !== undefined);
  const corte = primeira === -1 ? p.tickets.length : primeira;
  const ultimo = p.demanda.terminal ? undefined : p.tickets.at(-1);
  const contemOUltimo = (tickets: readonly Ticket[]) => ultimo !== undefined && tickets.includes(ultimo);
  const antes = p.tickets.slice(0, corte);
  const depois = p.tickets.slice(corte);
  const linhas = [
    linhaDosGlobais(
      "depois-das-rodadas",
      "Depois das rodadas",
      depois,
      p,
      contexto,
      contemOUltimo(depois) && ultimo?.rodada === undefined,
    ),
    ...p.rodadas.map((r) => linhaDaRodada(r, p, contexto, ultimo?.rodada === r.ref)).reverse(),
    linhaDosGlobais("antes-das-rodadas", "Antes das rodadas", antes, p, contexto, contemOUltimo(antes)),
  ];
  return `<section class="dm-andamento" aria-labelledby="titulo-rodadas"><h2 id="titulo-rodadas">Rodadas</h2>${linhas.join("")}</section>`;
}

const ESTADO_DO_PASSO = {
  feito: ["Feito", "pill-ok"],
  pendente: ["Pendente", "pill-neutro"],
  aguardando: ["Aguardando você", "pill-aguarda"],
  falhou: ["Falhou", "pill-falha"],
} as const;

/** O encerramento final (CA-12): só com progresso; integração feita e limpeza falha nunca viram "nada integrado". */
export function encerramento({
  passos,
  limpeza_pendente: pendentes,
  falha,
  aguardando_merge,
}: Pagina["encerramento"]): string {
  const feito = (nome: string) => passos.find((p) => p.passo === nome)?.feito === true;
  if (!passos.some((p) => p.feito) && !falha && pendentes.length === 0) return "";
  const limpezaFalhou = falha?.etapa === "limpeza" || pendentes.length > 0;
  const integracao = (): keyof typeof ESTADO_DO_PASSO => {
    if (feito("integracao")) return "feito";
    if (falha?.etapa === "integracao") return "falhou";
    return aguardando_merge ? "aguardando" : "pendente";
  };
  const estados: [string, keyof typeof ESTADO_DO_PASSO][] = [
    ["Verificação", feito("verificacao") ? "feito" : falha?.etapa === "check_final" ? "falhou" : "pendente"],
    ["PR final", feito("pr") ? "feito" : "pendente"],
    ["Integração", integracao()],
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
    return `<li class="dm-passo"><span class="dm-passo-nome">${nome}</span>${pilula(ESTADO_DO_PASSO[estado])}${detalhe.length > 0 ? `<span class="dm-texto">${detalhe.join(" · ")}</span>` : ""}</li>`;
  });
  const resumo =
    feito("integracao") && limpezaFalhou
      ? '<p class="dm-texto dm-falha">Integração concluída. Limpeza falhou: o código já foi integrado, só a limpeza precisa de atenção.</p>'
      : "";
  return `<section class="dm-encerramento" aria-labelledby="titulo-encerramento"><h2 id="titulo-encerramento">Encerramento final</h2>${resumo}<ul class="dm-passos">${itens.join("")}</ul></section>`;
}
