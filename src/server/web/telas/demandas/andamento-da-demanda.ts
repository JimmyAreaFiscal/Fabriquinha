/**
 * O andamento da demanda: as rodadas, uma linha cada, que abrem os tickets com as decisões, as evidências e as ações; o
 * encerramento final; e quem fez cada parte, com o selo da persona. Funções puras que devolvem HTML.
 */
import type { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { aparenciaDoEstado, etapaDoPapel, rotuloDaEtapa } from "../../apresentacao/etapas.ts";
import {
  caminhoDaSessao,
  diaMes,
  duracao,
  escapar,
  hora,
  pilulaDoEstadoDoTicket,
  rotuloDoEstadoDoTicket,
} from "../../apresentacao/render.ts";
import { rostoDaPersona } from "../../apresentacao/rosto_da_persona.ts";
import { agoraNoNavegador } from "../../compartilhado/agora_no_navegador.ts";
import {
  chipsDasEvidencias,
  type ContextoDasEvidencias,
  contextoDasEvidencias,
  type FeedbackDaDemanda,
  feedbackDoArtefato,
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

/** O selo leva à persona e mostra o rosto dela ao lado do nome. */
const seloDaPersona = ({ id, nome }: NonNullable<PersonaDoTrabalho>): string =>
  `<a class="selo-persona" href="/personas/${String(id)}">${rostoDaPersona(id, nome, "no-selo")}${escapar(nome)}</a>`;

/** Os selos das personas, cada uma uma vez só; sem nenhuma, o traço. */
function selosDasPersonas(personas: readonly PersonaDoTrabalho[]): string {
  const distintas = new Map(personas.flatMap((persona) => (persona === null ? [] : [[persona.id, persona] as const])));
  return distintas.size > 0 ? [...distintas.values()].map(seloDaPersona).join(" ") : SEM_PERSONA;
}

/** A persona da última execução do ticket; sem execução, ou anterior à atribuição por persona, `null`. */
const personaDoTicket = (ref: string, paginaDaDemanda: Pagina): PersonaDoTrabalho =>
  paginaDaDemanda.execucoes
    .filter((execucao) => execucao.ticket === ref)
    .sort((execucaoAnterior, execucaoSeguinte) => execucaoAnterior.inicio.localeCompare(execucaoSeguinte.inicio))
    .at(-1)?.persona ?? null;

const ticketsDaEtapa = (etapa: EtapaTicket, tickets: readonly Ticket[]): Ticket[] =>
  tickets.filter((ticketDaLista) => ticketDaLista.etapa === etapa);

const personasDosTickets = (tickets: readonly Ticket[], paginaDaDemanda: Pagina): PersonaDoTrabalho[] =>
  tickets.map((ticketDaLista) => personaDoTicket(ticketDaLista.ref, paginaDaDemanda));

const autoria = (itens: readonly (readonly [papel: string, personas: readonly PersonaDoTrabalho[]])[]): string =>
  itens.map(([papel, personas]) => `<span class="dm-autor">${papel} ${selosDasPersonas(personas)}</span>`).join("");

/**
 * Quem fez a demanda, na coluna da direita: quem planejou, e, na última rodada, quem implementou, revisou e encerrou,
 * e quem revisou a demanda. Só os papéis que a demanda já teve; sem nenhum, nada.
 */
export function quemFez(paginaDaDemanda: Pagina): string {
  const ultima = paginaDaDemanda.rodadas.at(-1)?.ref;
  const daUltima = paginaDaDemanda.tickets.filter(
    (ticketDaDemanda) => ultima !== undefined && ticketDaDemanda.rodada === ultima,
  );
  const papeis: [string, Ticket[]][] = [
    ["planejou", ticketsDaEtapa(etapaDoPapel("planeja_a_demanda"), paginaDaDemanda.tickets)],
    ["implementou", ticketsDaEtapa(etapaDoPapel("implementa_a_rodada"), daUltima)],
    ["revisou", ticketsDaEtapa(etapaDoPapel("revisa_a_rodada"), daUltima)],
    ["revisou a demanda", ticketsDaEtapa(etapaDoPapel("revisa_a_demanda"), paginaDaDemanda.tickets)],
    ["encerrou", ticketsDaEtapa(etapaDoPapel("publica_o_pr_da_rodada"), daUltima)],
  ];
  const linhas = papeis
    .filter(([, tickets]) => tickets.length > 0)
    .map(
      ([papel, tickets]) =>
        `<li><span class="dm-papel">${papel}</span> <span class="dm-selos">${selosDasPersonas(personasDosTickets(tickets, paginaDaDemanda))}</span></li>`,
    );
  return linhas.length === 0
    ? ""
    : `<section class="dm-lateral-secao dm-quem-fez" aria-label="Autoria da demanda"><h2>Quem fez</h2><ul>${linhas.join("")}</ul></section>`;
}

/** O início do trabalho e, quando terminou, o fim. */
type TempoDoTrabalho = NonNullable<Ticket["tempo"]>;

const duracaoEntre = (inicio: string, fim: string): string => duracao(Date.parse(fim) - Date.parse(inicio));

const desdeAgora = ({ inicio }: TempoDoTrabalho): string =>
  `desde ${hora(inicio)} · ${duracao(agoraNoNavegador() - Date.parse(inicio))}`;

/** O tempo do ticket: "19:47 → 20:53 · 1 h 6 min" terminado, "desde 19:47 · 12 min" andando, só o início se terminou sem fim; sem tentativa, nada. */
function textoDoTempoDoTicket({ tempo, estado }: Ticket): string {
  if (tempo === undefined) return "";
  if (tempo.fim !== undefined)
    return `${hora(tempo.inicio)} → ${hora(tempo.fim)} · ${duracaoEntre(tempo.inicio, tempo.fim)}`;
  return estado === "concluido" || estado === "falhou" || estado === "cancelado"
    ? hora(tempo.inicio)
    : desdeAgora(tempo);
}

function textoDoTempoDaRodada(tempo: Rodada["tempo"]): string {
  if (tempo === undefined) return "";
  return tempo.fim === undefined ? desdeAgora(tempo) : duracaoEntre(tempo.inicio, tempo.fim);
}

/** O tempo por etapa, na coluna da direita: a soma dos tickets terminados de cada etapa, na ordem do processo; sem nenhuma, nada. */
export function tempoPorEtapa({ tempo_por_etapa: tempos }: Pagina): string {
  if (tempos.length === 0) return "";
  const linhas = tempos.map(
    ({ etapa, duracao_ms: duracaoEmMs }) =>
      `<li><span class="dm-etapa-do-tempo">${rotuloDaEtapa(etapa)}</span> <span class="dm-duracao-da-etapa">${duracao(duracaoEmMs)}</span></li>`,
  );
  return `<section class="dm-lateral-secao dm-tempo-por-etapa" aria-label="Tempo por etapa"><h2>Tempo por etapa</h2><ul>${linhas.join("")}</ul></section>`;
}

const DECISAO = { aprovado: ["Aprovado", "pill-ok"], reprovado: ["Reprovado", "pill-falha"] } as const;

/** O botão que solta o texto recolhido logo antes dele; o montar o esconde quando o texto já cabe. */
const LER_TUDO = '<button type="button" class="link dm-ler-tudo" data-expandir>ler tudo</button>';

const ROTULO_DO_DEFEITO_SEM_CRITERIO_NA_RODADA = " (qualidade do código)";

const defeitosDaDecisao = (defeitos: Pagina["decisoes"][number]["defeitos"], ehDecisaoDaRodada: boolean): string =>
  defeitos === undefined
    ? ""
    : `<div class="dm-defeitos"><strong>Defeitos</strong><ul>${defeitos
        .map(
          (defeito) =>
            `<li><strong>${escapar(defeito.id)}</strong>${defeito.criterio !== undefined ? ` (${escapar(defeito.criterio)})` : ehDecisaoDaRodada ? ROTULO_DO_DEFEITO_SEM_CRITERIO_NA_RODADA : ""}: ${escapar(defeito.descricao)}<div class="dm-caso-concreto">Caso concreto: ${escapar(defeito.caso_concreto)}</div></li>`,
        )
        .join("")}</ul></div>`;

const conferenciaDaDecisao = (conferencia: Pagina["decisoes"][number]["conferencia"]): string =>
  conferencia === undefined
    ? ""
    : `<div class="dm-conferencia"><strong>Conferência</strong><ul>${conferencia
        .map(
          (itemConferido) =>
            `<li><strong>${escapar(itemConferido.id)}</strong> ${itemConferido.situacao === "corrigido" ? "corrigido" : "persiste"}: ${escapar(itemConferido.como_conferido)}</li>`,
        )
        .join("")}</ul></div>`;

const origemDaFerramenta = ({ ferramenta, sessao }: NonNullable<Pagina["decisoes"][number]["via"]>): string =>
  `, via ${escapar(ferramenta)} · sessão ${escapar(sessao)}`;

/** A decisão do ticket: resultado, nota e motivo (CA-11), com defeitos e conferência da revisão integral (CA-9); o motivo longo fica recolhido em três linhas. */
const decisao = (decisaoDoTicket: Pagina["decisoes"][number], contexto: ContextoDasEvidencias): string =>
  `<li class="dm-decisao dm-decisao-${decisaoDoTicket.resultado}"><div class="dm-recolhivel"><strong>${DECISAO[decisaoDoTicket.resultado][0]}</strong> por ${escapar(decisaoDoTicket.por.charAt(0).toUpperCase() + decisaoDoTicket.por.slice(1))}${decisaoDoTicket.via === undefined ? "" : origemDaFerramenta(decisaoDoTicket.via)}${decisaoDoTicket.por === "agente" || decisaoDoTicket.persona !== null ? ` ${selosDasPersonas([decisaoDoTicket.persona])}` : ""}${decisaoDoTicket.nota === undefined ? "" : ` · nota ${String(decisaoDoTicket.nota)}`}${decisaoDoTicket.motivo === undefined ? "" : `: ${escapar(decisaoDoTicket.motivo)}`}</div>${decisaoDoTicket.motivo === undefined ? "" : LER_TUDO}${defeitosDaDecisao(decisaoDoTicket.defeitos, decisaoDoTicket.gate === "gate_revisao_rodada")}${conferenciaDaDecisao(decisaoDoTicket.conferencia)}${feedbackDoArtefato("decisao", `${decisaoDoTicket.ticket}@${decisaoDoTicket.em}`, decisaoDoTicket.persona, contexto)}</li>`;

const commitsDoTicket = (ref: string, paginaDaDemanda: Pagina, contexto: ContextoDasEvidencias): string => {
  const meus = paginaDaDemanda.commits.filter((commit) => commit.ticket === ref);
  return meus.length === 0
    ? ""
    : `<ul class="dm-commits">${meus.map((commit) => `<li><strong>Commit</strong> <code class="id">${escapar(commit.sha.slice(0, 7))}</code> ${selosDasPersonas([commit.persona])}${feedbackDoArtefato("commit", commit.sha, commit.persona, contexto)}</li>`).join("")}</ul>`;
};

const respostasAutomaticasDoTicket = (
  ref: string,
  paginaDaDemanda: Pagina,
  contexto: ContextoDasEvidencias,
): string => {
  const minhas = paginaDaDemanda.respostas_automaticas.filter((resposta) => resposta.ticket === ref);
  return minhas.length === 0
    ? ""
    : `<ul class="dm-respostas-automaticas">${minhas.map((resposta) => `<li><div class="dm-recolhivel"><strong>Resposta automática</strong> ${selosDasPersonas([resposta.persona])}: ${escapar(resposta.pergunta)} → ${escapar(resposta.resposta)}</div>${LER_TUDO}${feedbackDoArtefato("resposta", `${resposta.execucao}@${resposta.em}`, resposta.persona, contexto)}</li>`).join("")}</ul>`;
};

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
function ticket(ticketDaDemanda: Ticket, paginaDaDemanda: Pagina, contexto: ContextoDasEvidencias): string {
  const minhas = paginaDaDemanda.decisoes.filter((decisaoDaDemanda) => decisaoDaDemanda.ticket === ticketDaDemanda.ref);
  const ultima = minhas.at(-1);
  const decidido = ticketDaDemanda.satisfaz_dependencia && ultima !== undefined ? ultima.resultado : undefined;
  const estado = decidido
    ? pilula(DECISAO[decidido])
    : `<span class="pill ${pilulaDoEstadoDoTicket(ticketDaDemanda.estado, ticketDaDemanda.pi_ativo)}">${rotuloDoEstadoDoTicket(ticketDaDemanda.estado, ticketDaDemanda.pi_ativo)}</span>`;
  const tempo = textoDoTempoDoTicket(ticketDaDemanda);
  const chat =
    ticketDaDemanda.sessao === undefined
      ? ""
      : ` <a class="link" href="${caminhoDaSessao(ticketDaDemanda.sessao)}">chat →</a>`;
  return `<li class="dm-ticket" id="${escapar(ticketDaDemanda.ref)}"><div class="dm-no">
    <div class="dm-no-cabeca"><span class="id">${escapar(ticketDaDemanda.ref)}</span> <strong>${rotuloDaEtapa(ticketDaDemanda.etapa)}</strong>${ticketDaDemanda.titulo === undefined ? "" : ` <span class="dm-no-titulo">${escapar(ticketDaDemanda.titulo)}</span>`} ${selosDasPersonas([personaDoTicket(ticketDaDemanda.ref, paginaDaDemanda)])}<span class="dm-no-estado">${tempo === "" ? "" : `<span class="dm-no-tempo">${tempo}</span>`}${estado}${chat}</span></div>
    ${ticketDaDemanda.instrucao === undefined ? "" : `<p class="dm-texto"><strong>Instrução:</strong> ${escapar(ticketDaDemanda.instrucao)}</p>`}
    ${ticketDaDemanda.aguardando_e2e === undefined ? "" : `<p class="dm-texto dm-aguardando-e2e">aguardando e2e de ${escapar(ticketDaDemanda.aguardando_e2e)}</p>`}
    ${ticketDaDemanda.motivo === undefined ? "" : `<p class="dm-texto dm-falha"><strong>Motivo da falha:</strong> ${escapar(ticketDaDemanda.motivo)}</p>`}
    ${minhas.length > 0 ? `<ul class="dm-decisoes">${minhas.map((decisaoDoTicket) => decisao(decisaoDoTicket, contexto)).join("")}</ul>` : ""}
    ${commitsDoTicket(ticketDaDemanda.ref, paginaDaDemanda, contexto)}
    ${respostasAutomaticasDoTicket(ticketDaDemanda.ref, paginaDaDemanda, contexto)}
    ${chipsDasEvidencias(
      paginaDaDemanda.evidencias.filter((evidencia) => evidencia.ticket === ticketDaDemanda.ref),
      contexto,
    )}
    ${acaoDoTicket(ticketDaDemanda)}
  </div></li>`;
}

const listaDeTickets = (tickets: readonly Ticket[], paginaDaDemanda: Pagina, contexto: ContextoDasEvidencias): string =>
  `<ol class="dm-tickets">${tickets.map((ticketDaLista) => ticket(ticketDaLista, paginaDaDemanda, contexto)).join("")}</ol>`;

/** O ticket pede o Auditor ou está andando: a linha dele fica aberta. */
const pedeAtencao = (ticketDaDemanda: Ticket): boolean =>
  ticketDaDemanda.estado === "falhou" ||
  ticketDaDemanda.estado === "em_execucao" ||
  (ticketDaDemanda.estado === "aberto" && ticketDaDemanda.elegivel);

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
  tempo?: string;
  pr: string;
  aberta: boolean;
  corpo: string;
}

/** A linha da rodada (ou dos tickets fora delas), que abre o corpo com os tickets. */
const linhaDoAndamento = ({ id, ref, titulo, estado, tempo = "", pr, aberta, corpo }: LinhaDoAndamento): string =>
  `<details class="dm-rodada" id="${escapar(id)}" aria-labelledby="titulo-${escapar(id)}"${aberta ? " open" : ""}><summary class="dm-rodada-linha"><span class="dm-rodada-ref">${escapar(ref)}</span><span class="dm-rodada-titulo" id="titulo-${escapar(id)}">${escapar(titulo)}</span><span class="dm-rodada-estado ${tomDoEstado(estado[1])}">${escapar(estado[0])}</span>${tempo === "" ? "" : `<span class="dm-rodada-tempo">${tempo}</span>`}<span class="dm-rodada-pr">${pr}</span></summary><div class="dm-rodada-corpo">${corpo}</div></details>`;

function linhaDaRodada(
  rodada: Rodada,
  paginaDaDemanda: Pagina,
  contexto: ContextoDasEvidencias,
  atual: boolean,
): string {
  const meus = paginaDaDemanda.tickets.filter((ticketDaRodada) => ticketDaRodada.rodada === rodada.ref);
  const ticketAtual = (etapa: EtapaTicket) =>
    meus.find((ticketDaRodada) => ticketDaRodada.ref === rodada.ticket_atual_por_etapa[etapa]);
  const encerra = ticketAtual(etapaDoPapel("publica_o_pr_da_rodada"));
  const etapaDosAjustes = etapaDoPapel("ajusta_o_pr_reprovado");
  const nota = paginaDaDemanda.decisoes.findLast(
    (decisaoDaDemanda) => decisaoDaDemanda.ticket === encerra?.ref && decisaoDaDemanda.resultado === "aprovado",
  )?.nota;
  const { pr } = rodada;
  const estado = aparenciaDoEstado(rodada.estado);
  const corpo = `<div class="dm-linha">${pilula(estado)}${nota === undefined ? "" : ` <span class="tag">nota ${String(nota)}</span>`}${pr === undefined ? "" : ` ${linkExterno(pr.url, `PR #${escapar(pr.id)}`)} ${selosDasPersonas([encerra === undefined ? null : personaDoTicket(encerra.ref, paginaDaDemanda)])}`}</div>
    <div class="dm-linha dm-autoria-rodada">${autoria([
      [
        "planejou",
        personasDosTickets(ticketsDaEtapa(etapaDoPapel("planeja_a_demanda"), paginaDaDemanda.tickets), paginaDaDemanda),
      ],
      ["implementou", personasDosTickets(ticketsDaEtapa(etapaDoPapel("implementa_a_rodada"), meus), paginaDaDemanda)],
      ["revisou", personasDosTickets(ticketsDaEtapa(etapaDoPapel("revisa_a_rodada"), meus), paginaDaDemanda)],
      ["encerrou", personasDosTickets(ticketsDaEtapa(etapaDoPapel("publica_o_pr_da_rodada"), meus), paginaDaDemanda)],
    ])}</div>
    ${chipsDasEvidencias(
      paginaDaDemanda.evidencias.filter(
        (evidencia) => evidencia.rodada === rodada.ref && evidencia.ticket === undefined,
      ),
      contexto,
    )}
    ${meus.length > 0 ? listaDeTickets(meus, paginaDaDemanda, contexto) : '<p class="muted vazio">Sem tickets.</p>'}
    ${rodada.estado === etapaDosAjustes ? sessaoDeAjustes(rodada.ref, ticketAtual(etapaDosAjustes)?.sessao) : ""}`;
  return linhaDoAndamento({
    id: rodada.ref,
    ref: refCurta(rodada.ref),
    titulo: rodada.titulo,
    estado,
    tempo: textoDoTempoDaRodada(rodada.tempo),
    pr: pr === undefined ? "" : `#${escapar(pr.id)}`,
    aberta: atual || rodada.estado === etapaDosAjustes || rodada.estado === "gate_pr" || meus.some(pedeAtencao),
    corpo,
  });
}

/** Os tickets fora das rodadas (a demanda e o planejamento antes delas, a revisão e o encerramento depois). */
function linhaDosGlobais(
  id: string,
  titulo: string,
  tickets: readonly Ticket[],
  paginaDaDemanda: Pagina,
  contexto: ContextoDasEvidencias,
  atual: boolean,
): string {
  const deles = tickets.filter((ticketSemRodada) => ticketSemRodada.rodada === undefined);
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
    corpo: listaDeTickets(deles, paginaDaDemanda, contexto),
  });
}

/**
 * As rodadas, da mais recente para a mais antiga, entre os tickets globais de depois e de antes delas. Fica aberta a
 * linha atual (a do último ticket, na demanda que não terminou), a que espera o Auditor (o PR ou os ajustes) e a que
 * tem ticket pedindo o Auditor ou andando.
 */
export function rodadasDaDemanda(paginaDaDemanda: Pagina, feedbacks: readonly FeedbackDaDemanda[] = []): string {
  if (paginaDaDemanda.tickets.length === 0 && paginaDaDemanda.rodadas.length === 0) return "";
  const contexto = contextoDasEvidencias(paginaDaDemanda, feedbacks);
  const primeira = paginaDaDemanda.tickets.findIndex((ticketDaDemanda) => ticketDaDemanda.rodada !== undefined);
  const corte = primeira === -1 ? paginaDaDemanda.tickets.length : primeira;
  const ultimo = paginaDaDemanda.demanda.terminal ? undefined : paginaDaDemanda.tickets.at(-1);
  const contemOUltimo = (tickets: readonly Ticket[]) => ultimo !== undefined && tickets.includes(ultimo);
  const antes = paginaDaDemanda.tickets.slice(0, corte);
  const depois = paginaDaDemanda.tickets.slice(corte);
  const linhas = [
    linhaDosGlobais(
      "depois-das-rodadas",
      "Depois das rodadas",
      depois,
      paginaDaDemanda,
      contexto,
      contemOUltimo(depois) && ultimo?.rodada === undefined,
    ),
    ...paginaDaDemanda.rodadas
      .map((rodada) => linhaDaRodada(rodada, paginaDaDemanda, contexto, ultimo?.rodada === rodada.ref))
      .reverse(),
    linhaDosGlobais("antes-das-rodadas", "Antes das rodadas", antes, paginaDaDemanda, contexto, contemOUltimo(antes)),
  ];
  return `<section class="dm-andamento" aria-labelledby="titulo-rodadas"><h2 id="titulo-rodadas">Rodadas</h2>${linhas.join("")}</section>`;
}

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

const reprocessamentoDoEncerramento = ({ persona, resultado, motivo }: Pagina["reprocessamentos"][number]): string =>
  `<li class="dm-passo"><strong>${escapar(persona.nome)}</strong> ${pilula(RESULTADO_DO_REPROCESSAMENTO[resultado])}${motivo === undefined ? "" : ` <span class="dm-texto dm-falha">${escapar(motivo)}</span>`}</li>`;

const ORIGEM_DO_PROBLEMA: Record<Pagina["problemas"][number]["origem"], string> = {
  fabriquinha: "Fabriquinha",
  auditor: "Auditor",
  externo: "Ferramenta externa",
};

const PASSO_DO_PROBLEMA: Record<Pagina["problemas"][number]["passo"], string> = {
  check_final: "check final",
  integracao: "integração",
  limpeza: "limpeza",
  manual: "manual",
};

/** Os problemas registrados no encerramento (CA-11): data, origem, passo e descrição de cada um; sem nenhum, nada. */
export function problemasDoEncerramento({ problemas }: Pick<Pagina, "problemas">): string {
  if (problemas.length === 0) return "";
  const itens = problemas.map(
    ({ origem, passo, descricao, em }) =>
      `<li class="dm-passo"><span class="dm-passo-nome">${diaMes(em)} ${hora(em)}</span>${pilula([ORIGEM_DO_PROBLEMA[origem], "pill-neutro"])}<span class="dm-texto">${PASSO_DO_PROBLEMA[passo]}: ${escapar(descricao)}</span></li>`,
  );
  return `<section class="dm-problemas" aria-labelledby="titulo-problemas"><h2 id="titulo-problemas">Problemas do encerramento</h2><ul class="dm-passos">${itens.join("")}</ul></section>`;
}

const tituloDaAcaoExterna = ({ acao, ticket: ref = "" }: NonNullable<Pagina["acoes_externas"]>[number]): string =>
  ({
    cancelar: "Demanda cancelada",
    arquivar: "Demanda arquivada",
    reabrir: `Ticket ${escapar(ref)} reaberto`,
  })[acao];

export function acoesPorFerramenta({ acoes_externas: acoes = [] }: Pick<Pagina, "acoes_externas">): string {
  if (acoes.length === 0) return "";
  const itens = acoes.map(
    (acaoExterna) =>
      `<li class="dm-passo"><strong>${tituloDaAcaoExterna(acaoExterna)}</strong><span class="dm-texto">Auditor${origemDaFerramenta(acaoExterna)} · ${diaMes(acaoExterna.em)} ${hora(acaoExterna.em)}</span></li>`,
  );
  return `<section class="dm-acoes-externas" aria-labelledby="titulo-acoes-externas"><h2 id="titulo-acoes-externas">Ações por ferramenta</h2><ul class="dm-passos">${itens.join("")}</ul></section>`;
}

/** Os PRs finais da demanda reaberta por um problema (CA-6): os anteriores, integrados e com o SHA do merge, e o atual; sem anterior, nada. */
export function prsFinais({
  encerramentos_anteriores: anteriores,
  encerramento: { pr, passos },
}: Pick<Pagina, "encerramentos_anteriores" | "encerramento">): string {
  if (anteriores.length === 0) return "";
  const item = (numero: number, estado: readonly [string, string], detalhe: string[]) =>
    `<li class="dm-passo"><span class="dm-passo-nome">PR #${String(numero)}</span>${pilula(estado)}<span class="dm-texto">${detalhe.join(" · ")}</span></li>`;
  const itens = anteriores.map(({ pr: numero, url, sha }) =>
    item(numero, ["Integrado", "pill-ok"], [linkExterno(url, "abrir o PR"), `merge ${escapar(sha)}`]),
  );
  if (pr) {
    const integrado = passos.some((passoDoPr) => passoDoPr.passo === "integracao" && passoDoPr.feito);
    itens.push(
      item(pr.numero, integrado ? ["Integrado", "pill-ok"] : ["Em andamento", "pill-neutro"], [
        linkExterno(pr.url, "abrir o PR"),
      ]),
    );
  }
  return `<section class="dm-prs-finais" aria-labelledby="titulo-prs-finais"><h2 id="titulo-prs-finais">PRs finais</h2><ul class="dm-passos">${itens.join("")}</ul></section>`;
}

/** O "Registrar problema" (CA-6): com a demanda concluída, ou em encerramento e o PR final ainda não integrado. */
export function registroDoProblema({
  demanda,
  encerramento: { passos },
}: Pick<Pagina, "demanda" | "encerramento">): string {
  const integrado = passos.some((passoDoPr) => passoDoPr.passo === "integracao" && passoDoPr.feito);
  const emEncerramentoSemIntegrar = demanda.estado === etapaDoPapel("integra_a_demanda") && !integrado;
  if (demanda.estado !== "concluida" && !emEncerramentoSemIntegrar) return "";
  const campo = "descricao-do-problema";
  return `<details class="dm-registro-do-problema"><summary class="btn">Registrar problema</summary>${blocoDeAcao(
    "Problema do encerramento",
    `<label for="${campo}">Descrição (obrigatória)</label><textarea id="${campo}" rows="3" aria-describedby="${campo}-erro"></textarea><span class="msg-erro" id="${campo}-erro" role="alert" hidden></span><div class="dm-botoes"><button type="button" class="btn btn-primario" data-acao="problema" data-caminho="/api/demandas/${encodeURIComponent(demanda.id)}/problemas" data-campo="${campo}">Enviar</button></div>`,
  )}</details>`;
}

/** O encerramento final (CA-12): só com progresso; integração feita e limpeza falha nunca viram "nada integrado". */
export function encerramento(
  { passos, limpeza_pendente: pendentes, falha, aguardando_merge }: Pagina["encerramento"],
  reprocessamentos: Pagina["reprocessamentos"],
): string {
  const feito = (nome: string) => passos.find((passoDoPr) => passoDoPr.passo === nome)?.feito === true;
  if (!passos.some((passoDoPr) => passoDoPr.feito) && !falha && pendentes.length === 0 && reprocessamentos.length === 0)
    return "";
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
        ? [
            linkExterno(aguardando_merge.url, "aprove e integre o PR final na plataforma"),
            `<button type="button" class="btn btn-pequeno" data-acao="executar" data-caminho="/api/demandas/tickets/${escapar(aguardando_merge.ticket)}/executar">Atualizar</button>`,
          ]
        : []),
      ...(nome === "Limpeza" && pendentes.length > 0 ? [`pendente: ${pendentes.map(escapar).join(", ")}`] : []),
    ];
    return `<li class="dm-passo"><span class="dm-passo-nome">${nome}</span>${pilula(ESTADO_DO_PASSO[estado])}${detalhe.length > 0 ? `<span class="dm-texto">${detalhe.join(" · ")}</span>` : ""}</li>`;
  });
  const resumo =
    feito("integracao") && limpezaFalhou
      ? '<p class="dm-texto dm-falha">Integração concluída. Limpeza falhou: o código já foi integrado, só a limpeza precisa de atenção.</p>'
      : "";
  const listaDosReprocessamentos =
    reprocessamentos.length === 0
      ? ""
      : `<h3>Reprocessamentos da memória</h3><ul class="dm-passos">${reprocessamentos.map(reprocessamentoDoEncerramento).join("")}</ul>`;
  return `<section class="dm-encerramento" aria-labelledby="titulo-encerramento"><h2 id="titulo-encerramento">Encerramento final</h2>${resumo}<ul class="dm-passos">${itens.join("")}</ul>${listaDosReprocessamentos}</section>`;
}
