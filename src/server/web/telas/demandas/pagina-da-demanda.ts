/**
 * A página da demanda: o cabeçalho com o estado e a conversa com o agente, o progresso em fases, o "Sobre a demanda", os
 * painéis de decisão, as rodadas e o encerramento; à direita, os fatos, os artefatos, quem fez e as ações. Função pura
 * que devolve HTML; o texto que vem do servidor passa por `escapar`.
 */
import type { EstadoDemanda } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { PendenciaDoInicio } from "../../../system/api/contrato/demanda.ts";
import {
  aparenciaDoEstado,
  colunasDoAndamento,
  ESTADO_DA_EXECUCAO,
  estadosDaDemandaEmAndamento,
  rotuloDaEtapa,
} from "../../apresentacao/etapas.ts";
import { markdown, markdownEmLinha } from "../../apresentacao/markdown.ts";
import { caminhoDaDemanda, caminhoDaSessao, escapar, hora, nomeDoEstadoDoTicket } from "../../apresentacao/render.ts";
import {
  frasePrevisaoAteOGate,
  frasePrevisaoDoFim,
  motivoDaPendencia,
  ROTULO_DO_TIPO_DE_PENDENCIA,
  textoDaPrevisao,
} from "../inicio/inicio.ts";
import {
  acoesPorFerramenta,
  blocoDeAcao,
  encerramento,
  linkExterno,
  pilula,
  problemasDoEncerramento,
  prsFinais,
  quemFez,
  registroDoProblema,
  rodadasDaDemanda,
  tempoPorEtapa,
} from "./andamento-da-demanda.ts";
import {
  type CriterioDeAceite,
  criteriosDaDemanda,
  type FeedbackDaDemanda,
  listaDeArtefatos,
  type Pagina,
  refCurta,
} from "./artefatos-da-demanda.ts";
import { comentariosDoPR } from "./comentarios-do-pr.ts";
import { paineisDeDecisao } from "./decisao-da-demanda.ts";

const ICONE_DA_CONVERSA =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg>';

/**
 * A sessão com que conversar sobre a demanda: a do pi que está de pé, senão a do ticket em execução, senão a do último
 * ticket que teve sessão. Sem nenhuma, nada.
 */
function conversaComOAgente({ tickets }: Pagina): string {
  const comSessao = tickets.filter((ticketDaDemanda) => ticketDaDemanda.sessao !== undefined);
  const escolhido =
    comSessao.find((ticketDaDemanda) => ticketDaDemanda.pi_ativo) ??
    comSessao.find((ticketDaDemanda) => ticketDaDemanda.estado === "em_execucao") ??
    comSessao.at(-1);
  if (escolhido?.sessao === undefined) return "";
  return `<a class="dm-conversar" href="${caminhoDaSessao(escolhido.sessao)}"><span class="dm-conversar-icone">${ICONE_DA_CONVERSA}</span><span class="dm-conversar-texto"><span class="dm-conversar-titulo">Conversar com o agente</span><span class="dm-conversar-detalhe">${escapar(`${rotuloDaEtapa(escolhido.etapa)} · ${escolhido.ref} ${nomeDoEstadoDoTicket(escolhido.estado, escolhido.pi_ativo)}`)}</span></span></a>`;
}

/** O cabeçalho: o projeto e o id, o título, o estado, o tipo, os tickets concluídos e o custo; à direita, a conversa. */
function cabecalho(paginaDaDemanda: Pagina): string {
  const { demanda, tickets, uso } = paginaDaDemanda;
  const valendo = tickets.filter((ticketDaDemanda) => ticketDaDemanda.estado !== "cancelado");
  const concluidos = valendo.filter((ticketDaDemanda) => ticketDaDemanda.estado === "concluido").length;
  const fatos = [
    `<span>${escapar(demanda.tipo)}</span>`,
    ...(valendo.length === 0
      ? []
      : [
          `<span>${String(concluidos)} de ${String(valendo.length)} ${valendo.length === 1 ? "ticket" : "tickets"}</span>`,
        ]),
    `<span><span class="dm-so-leitor">Custo </span>${escapar(uso.textoDoCusto)}</span>`,
  ];
  return `<header class="dm-cabeca">
    <div class="dm-cabeca-texto">
      <span class="dm-trilha"><a href="/home">← Para você</a> / <a href="/projects/${encodeURIComponent(demanda.projeto)}">${escapar(demanda.projeto)}</a> / <span class="id">${escapar(demanda.id)}</span></span>
      <h1>${escapar(demanda.titulo)}</h1>
      <div class="dm-linha dm-cabeca-fatos">${pilula(aparenciaDoEstado(demanda.estado))}${fatos.join('<span aria-hidden="true">·</span>')}</div>
    </div>
    ${conversaComOAgente(paginaDaDemanda)}
  </header>`;
}

interface FaseDoProgresso {
  nome: string;
  estados: EstadoDemanda[];
  gates: string[];
}

/**
 * As fases do progresso: cada estado de Etapa da demanda abre uma, e os gates entram na fase da Etapa que decidem; na
 * execução, entram os gates das rodadas.
 */
function fasesDoProgresso(): FaseDoProgresso[] {
  const colunas = colunasDoAndamento();
  const ehGate = (estado: string) => colunas.some((coluna) => coluna.estado === estado && coluna.gate);
  const fases: FaseDoProgresso[] = [];
  for (const estado of estadosDaDemandaEmAndamento()) {
    const ultima = fases.at(-1);
    if (ultima !== undefined && ehGate(estado)) {
      ultima.estados.push(estado);
      ultima.gates.push(aparenciaDoEstado(estado)[0]);
      continue;
    }
    const gatesDasRodadas =
      estado === ESTADO_DA_EXECUCAO
        ? colunas.filter((coluna) => coluna.de === "rodada" && coluna.gate).map((coluna) => coluna.noInicio)
        : [];
    fases.push({ nome: aparenciaDoEstado(estado)[0], estados: [estado], gates: gatesDasRodadas });
  }
  return fases;
}

/** Onde a demanda está nas fases: concluída e arquivada as completam, e a cancelada fica sem elas. */
function faseAtual(estado: EstadoDemanda, fases: readonly FaseDoProgresso[]): number | undefined {
  if (estado === "cancelada") return undefined;
  if (estado === "concluida" || estado === "arquivada") return fases.length;
  return fases.findIndex((fase) => fase.estados.includes(estado));
}

/**
 * O progresso em cinco fases, com os gates dentro delas (losangos no fim da barra). A fase atual leva o que acontece
 * nela agora: a rodada em execução ou o gate que espera; espera o Auditor em âmbar.
 */
function progresso(paginaDaDemanda: Pagina): string {
  const { estado } = paginaDaDemanda.demanda;
  const fases = fasesDoProgresso();
  const atual = faseAtual(estado, fases);
  if (atual === undefined) return "";
  const aguarda = paginaDaDemanda.pendencias.length > 0;
  const itens = fases.map((fase, posicaoDaFase) => {
    const situacao =
      posicaoDaFase < atual ? "feita" : posicaoDaFase === atual ? (aguarda ? "aguarda" : "atual") : "futura";
    const ultimaRodada = paginaDaDemanda.rodadas.at(-1)?.ref;
    const agora =
      posicaoDaFase !== atual
        ? ""
        : estado === ESTADO_DA_EXECUCAO
          ? ultimaRodada === undefined
            ? ""
            : refCurta(ultimaRodada)
          : fase.estados[0] === estado
            ? ""
            : aparenciaDoEstado(estado)[0];
    const gates = fase.gates.map((gate) => `<span class="dm-fase-gate" title="${escapar(gate)}"></span>`).join("");
    return `<li class="dm-fase dm-fase-${situacao}"${posicaoDaFase === atual ? ' aria-current="step"' : ""}><span class="dm-fase-barra">${gates}</span><span class="dm-fase-nome">${escapar(fase.nome)}${agora === "" ? "" : ` · ${escapar(agora)}`}</span></li>`;
  });
  return `<ol class="dm-fases" aria-label="Fases da demanda">${itens.join("")}</ol>`;
}

/**
 * O resumo da descrição: a seção Problema, quando a descrição tem uma; senão, o primeiro parágrafo. Sai inteiro, já
 * que é o que a demanda diz que resolve.
 */
export function resumoDaDescricao(descricao: string): string {
  const linhas = descricao.split("\n");
  const titulo = linhas.findIndex((linha) => /^#{1,6}\s*problema(\s*:)?$/i.test(linha.trim()));
  if (titulo !== -1) {
    const fim = linhas.findIndex((linha, posicaoDaLinha) => posicaoDaLinha > titulo && /^#{1,6}\s/.test(linha.trim()));
    const secao = linhas
      .slice(titulo + 1, fim === -1 ? undefined : fim)
      .join("\n")
      .trim();
    if (secao !== "") return secao;
  }
  const semTitulos = linhas.filter((linha) => !/^#{1,6}\s/.test(linha.trim())).join("\n");
  return semTitulos
    .trim()
    .split(/\n\s*\n/, 1)
    .join("");
}

/** Os itens do Azure Boards que a demanda resolve; vazio quando ela não indica nenhum. */
function itensDoBoards({ demanda: { itens_do_boards } }: Pagina): string {
  if (itens_do_boards === undefined) return "";
  const linhas = itens_do_boards.map(
    ({ numero, tipo, titulo, link }) =>
      `<li>${linkExterno(link, `${escapar(tipo)} ${escapar(numero)}`)} · ${escapar(titulo)}</li>`,
  );
  return `<div class="md dm-sobre-itens"><ul>${linhas.join("")}</ul></div>`;
}

/** "Sobre a demanda": os itens do Boards, o resumo e, quando a descrição diz mais que ele, o botão que a mostra inteira no lugar. */
function sobreADemanda(paginaDaDemanda: Pagina): string {
  const { descricao, objetivo } = paginaDaDemanda.demanda;
  const resumo = resumoDaDescricao(descricao);
  const temMais = resumo !== descricao.trim();
  return `<section class="dm-sobre" aria-labelledby="titulo-sobre"><h2 id="titulo-sobre">Sobre a demanda</h2>${objetivo === undefined ? "" : `<p class="dm-sobre-objetivo"><strong>Objetivo:</strong> ${escapar(objetivo)}</p>`}${itensDoBoards(paginaDaDemanda)}<div class="md dm-sobre-resumo">${markdown(resumo)}</div>${
    temMais
      ? `<div class="md dm-sobre-completa" hidden>${markdown(descricao)}</div><button type="button" class="link dm-sobre-alternar" data-sobre aria-expanded="false">Ler a descrição completa</button>`
      : ""
  }</section>`;
}

/** Onde, na página, o Auditor resolve a Pendência; a revisão parada não tem lugar na página. */
function alvoDaPendencia(
  tipo: Exclude<PendenciaDoInicio["tipo"], "gate_humano">,
  itemDaPendencia: string,
): string | undefined {
  switch (tipo) {
    case "acao_externa":
      return "titulo-encerramento";
    case "resposta_a_comentario":
      return "titulo-comentarios-do-pr";
    case "dialogo_do_agente":
      return itemDaPendencia.includes(".R") ? `ajustes-${itemDaPendencia}` : itemDaPendencia;
    case "item_bloqueado":
    case "retomada_automatica":
    case "despacho_parado":
      return itemDaPendencia;
    case "revisao_parada":
      return undefined;
  }
}

/**
 * O que espera o Auditor e não está num painel de decisão, como o servidor derivou, com o link até onde ele age: o gate
 * já tem o painel dele logo abaixo.
 */
function aguardaVoce({ pendencias }: Pagina): string {
  const itens = pendencias.flatMap((pendencia) => {
    const { tipo, item: itemDaPendencia } = pendencia;
    if (tipo === "gate_humano") return [];
    const alvo = alvoDaPendencia(tipo, itemDaPendencia);
    const texto = `${escapar(ROTULO_DO_TIPO_DE_PENDENCIA[tipo].acao)} ${escapar(itemDaPendencia)}: ${escapar(motivoDaPendencia(pendencia))}`;
    return [
      alvo === undefined ? `<li>${texto}</li>` : `<li><a class="link" href="#${escapar(alvo)}">${texto} ↓</a></li>`,
    ];
  });
  if (itens.length === 0) return "";
  return `<section class="dm-aguarda" aria-labelledby="titulo-aguarda"><h2 id="titulo-aguarda">Aguarda você</h2><ul>${itens.join("")}</ul></section>`;
}

interface Comprovacao {
  criterios: { id: string; atendido: boolean }[];
}

/**
 * Os critérios com o resultado da última comprovação; o que falhou diz em quantas comprovações, para a rodada que anda
 * em círculo saltar aos olhos. A lista abre na janela; o fato diz quantos estão comprovados.
 */
function criteriosNosFatos(paginaDaDemanda: Pagina, criterios: readonly CriterioDeAceite[]): string {
  const comprovacoes = paginaDaDemanda.evidencias
    .filter((evidencia) => evidencia.tipo === "comprovacao_criterios")
    .map((evidencia) => (evidencia.dados as Comprovacao).criterios);
  let comprovados = 0;
  const itens = criterios.map((criterio) => {
    const resultados = comprovacoes.flatMap((criteriosComprovados) =>
      criteriosComprovados
        .filter((comprovacao) => comprovacao.id === criterio.id)
        .map((comprovacao) => comprovacao.atendido),
    );
    const ultimo = resultados.at(-1);
    const falhas = resultados.filter((atendido) => !atendido).length;
    if (ultimo === true) comprovados += 1;
    const [classe, estado] =
      ultimo === undefined
        ? ["neutro", "sem comprovação"]
        : ultimo
          ? ["ok", "comprovado"]
          : ["falha", `não comprovado em ${String(falhas)} ${falhas === 1 ? "comprovação" : "comprovações"}`];
    return `<li><div class="dm-criterio-cabeca"><span class="dm-bolinha dm-bolinha-${classe}" aria-hidden="true"></span><span class="mono">${escapar(criterio.id)}</span><span class="muted">${estado}</span></div><div class="dm-ca-entao md">${markdownEmLinha(criterio.entao)}</div></li>`;
  });
  return `<dt>Critérios</dt> <dd><button type="button" class="link" data-criterios>${String(comprovados)} de ${String(criterios.length)} comprovados</button><template><ul class="dm-criterios">${itens.join("")}</ul></template></dd>`;
}

/** Os fatos da demanda no topo da coluna da direita: os critérios, as dependências e o custo. */
function fatosDaDemanda(paginaDaDemanda: Pagina): string {
  const criterios = criteriosDaDemanda(paginaDaDemanda);
  const dependencias = paginaDaDemanda.dependencias.map(
    (dependencia) =>
      `<span class="dm-dependencia"><a class="link" href="${caminhoDaDemanda(dependencia.demanda_id)}">${escapar(dependencia.demanda_id)}</a> · ${escapar(aparenciaDoEstado(dependencia.estado)[0].toLowerCase())}</span>`,
  );
  return `<dl class="dm-fatos">${criterios.length > 0 ? criteriosNosFatos(paginaDaDemanda, criterios) : ""}${
    dependencias.length > 0 ? `<dt>Depende de</dt> <dd>${dependencias.join("")}</dd>` : ""
  }<dt>Custo</dt> <dd>${escapar(paginaDaDemanda.uso.textoDoCusto)}</dd></dl>`;
}

/**
 * Cancelar (CA-27) ou arquivar (CA-29). Cancelar só abre a confirmação, que lista as dependentes que vão junto; nada é
 * enviado antes de confirmar.
 */
function acoesDaDemanda({ demanda: { id, terminal, arquivavel }, dependentes }: Pagina): string {
  const caminho = `/api/demandas/${escapar(id)}`;
  const botao = (acao: string, classe: string, rotulo: string, extra = "") =>
    `<button type="button" class="btn btn-pequeno ${classe}" data-demanda="${acao}"${extra}>${rotulo}</button>`;
  const secao = (corpo: string) =>
    `<section class="dm-lateral-secao dm-acoes" aria-label="Ações da demanda">${corpo}</section>`;
  if (arquivavel)
    return secao(
      `<div class="dm-botoes">${botao("arquivar", "btn-primario", "Arquivar", ` data-caminho="${caminho}/arquivar"`)}</div>`,
    );
  if (terminal) return "";
  const junto =
    dependentes.length > 0
      ? `<p class="dm-texto">Estas demandas dependem desta e serão canceladas junto:</p><ul class="dm-dependentes">${dependentes.map((dependente) => `<li><a class="link id" href="${caminhoDaDemanda(dependente.demanda_id)}">${escapar(dependente.demanda_id)}</a> ${escapar(dependente.titulo)} ${pilula(aparenciaDoEstado(dependente.estado))}</li>`).join("")}</ul>`
      : '<p class="dm-texto">Nenhuma outra demanda depende desta.</p>';
  return secao(
    `<div class="dm-botoes">${botao("abrir-cancelar", "btn-perigo", "Cancelar a demanda")}</div>${blocoDeAcao(`Cancelar ${escapar(id)}`, `${junto}<div class="dm-botoes">${botao("voltar", "", "Voltar")}${botao("cancelar", "btn-perigo", "Confirmar o cancelamento", ` data-caminho="${caminho}/cancelar"`)}</div>`, true, " data-confirmar-cancelar hidden")}`,
  );
}

/** `gate_planejamento em ~2 h · por volta de 16:40`, ou `sem previsão`. */
function frasePrevisaoDaPagina(previsao: NonNullable<Pagina["previsao"]>): string {
  return "sem_previsao" in previsao
    ? frasePrevisaoAteOGate(previsao)
    : `${previsao.inicia_em ? `começa em ${hora(previsao.inicia_em)} · ` : ""}${escapar(previsao.gate)} em ${escapar(textoDaPrevisao(previsao.restante_ms, previsao.chega_em))}`;
}

/** O encerramento da demanda: o horário previsto, ou `sem previsão` com o motivo; nada quando o gate está sem previsão. */
function paragrafoDoFimPrevisto(previsao: NonNullable<Pagina["previsao"]>): string {
  return "fim" in previsao ? `<p class="dm-previsao-fim">Encerramento: ${frasePrevisaoDoFim(previsao.fim)}</p>` : "";
}

/**
 * A página: no alto, o cabeçalho, as fases e o "Sobre a demanda"; ao centro, o que aguarda o Auditor, os painéis de
 * decisão, as rodadas e o encerramento; à direita, os fatos, os artefatos, quem fez e as ações.
 */
export function pagina(paginaDaDemanda: Pagina, feedbacks: readonly FeedbackDaDemanda[] = []): string {
  const lateral = [
    fatosDaDemanda(paginaDaDemanda),
    listaDeArtefatos(paginaDaDemanda),
    quemFez(paginaDaDemanda),
    tempoPorEtapa(paginaDaDemanda),
    acoesDaDemanda(paginaDaDemanda),
  ];
  return `${cabecalho(paginaDaDemanda)}
  ${progresso(paginaDaDemanda)}
  ${paginaDaDemanda.previsao ? `<p class="dm-previsao">Próximo gate: ${frasePrevisaoDaPagina(paginaDaDemanda.previsao)}</p>${paragrafoDoFimPrevisto(paginaDaDemanda.previsao)}` : ""}
  ${sobreADemanda(paginaDaDemanda)}
  <div class="dm-mesa">
    <div class="dm-principal">${aguardaVoce(paginaDaDemanda)}${paineisDeDecisao(paginaDaDemanda)}${rodadasDaDemanda(paginaDaDemanda, feedbacks)}${comentariosDoPR(paginaDaDemanda)}${problemasDoEncerramento(paginaDaDemanda)}${acoesPorFerramenta(paginaDaDemanda)}${prsFinais(paginaDaDemanda)}${encerramento(paginaDaDemanda.encerramento, paginaDaDemanda.reprocessamentos)}${registroDoProblema(paginaDaDemanda)}</div>
    <aside class="dm-lateral" aria-label="Detalhes da demanda">${lateral.join("")}</aside>
  </div>`;
}
