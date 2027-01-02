/**
 * A consulta da página de uma demanda, montada no contrato da API (contrato/) a partir de um snapshot só, com as leituras
 * em lote, sem uma consulta por ticket ou por dependente. O board é de board_de_demandas.ts.
 */
import type { DatabaseSync } from "node:sqlite";
import { VezDoE2E } from "../../../../../modulos/ambiente/publico.ts";
import { montarRepositorio } from "../../../../../modulos/repositorio/publico.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import { encontrado } from "../../../../../shared/nucleo/erros.ts";
import { lerEmSnapshot } from "../../../../../shared/armazenamento/snapshot.ts";
import type { Ator } from "../../../../../shared/nucleo/demanda/ator.ts";
import {
  listarPersonas,
  listarReprocessamentosDaPersona,
  montarSessoesDeAgente,
} from "../../../../../modulos/sessoes/publico.ts";
import {
  type Andamento,
  type CicloDeVida,
  dadosNoFormato,
  Endereco,
  etapaDoPapel,
  lerComentariosDoPR,
  type PrevisaoDosGates,
  type ResumoDaDemanda,
  donosDosTickets,
  listarSessoesDosTickets,
} from "../../../../../modulos/ciclo_de_vida/publico.ts";
import { usoDaDemanda } from "../../metricas/metricas_do_periodo.ts";
import { prDoEspaco } from "../../../../../modulos/repositorio/publico.ts";
import type { GestaoDeDemandas } from "../../../../../modulos/demandas/publico.ts";
import type { PaginaDaDemanda, PrevisaoAteOGate } from "../../contrato/demanda.ts";
import { sessaoDeCadaTicketDasDemandas, ticketsComPiAtivo } from "../../sessoes/historico_demanda.ts";
import { lerPedidosDasMetricas } from "./pedidos_das_metricas.ts";
import { pendenciasDeUmaDemanda, situacoesDoBanco, type SituacaoDaSessao } from "./pendencias.ts";
import { bloqueiosDaDemanda, predecessorasDasDemandas, predecessorasDe } from "./predecessoras.ts";

/** Os endereços públicos das rodadas e dos tickets da demanda. */
export const enderecosNaDemanda = (demanda_id: string) => ({
  rodada: (rodada_id: number) => Endereco.daRodada(demanda_id, rodada_id).toString(),
  ticket: (ticket_id: number) => Endereco.doTicket(demanda_id, ticket_id).toString(),
});

/** O PR da rodada que espera decisão ou ajustes: o `espaco.pr` dela, só nos estados em que o Gate do PR espera gente. */
export function prDoGateDaRodada(
  cicloDeVida: CicloDeVida,
  ag: ResumoDaDemanda,
  rodada_id: number,
): { id: string; url: string } | undefined {
  const estado = ag.rodadas.find((r) => r.rodada_id === rodada_id)?.estado;
  if (estado === undefined || cicloDeVida.etapas().rodada.gateQueEsperaGente(estado) === undefined) return undefined;
  const pr = prDoEspaco(ag, rodada_id);
  return pr && { id: String(pr.numero), url: pr.url };
}

/** A classe do anexo pelo mime, para a tela escolher como mostrar. */
const classeDoMime = (mime: string): "imagem" | "video" | "html" | "texto" | "outro" => {
  if (mime.startsWith("image/")) return "imagem";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("text/html")) return "html";
  return mime.startsWith("text/") || mime === "application/json" ? "texto" : "outro";
};

/** Os passos do encerramento final: feito o que o progresso já registra. */
const passosDoEncerramento = ({ agregado, pr }: Andamento): PaginaDaDemanda["encerramento"] => {
  const e = agregado.encerramento;
  const ticketDoEncerramento = agregado.tickets.findLast((t) => t.etapa === etapaDoPapel("integra_a_demanda"));
  return {
    passos: [
      { passo: "verificacao", feito: e?.aguardando_merge_humano === true || e?.integracao !== undefined },
      { passo: "pr", feito: pr !== undefined },
      { passo: "integracao", feito: e?.integracao !== undefined },
    ],
    limpeza_pendente: e?.limpeza_pendente ?? [],
    ...(e?.falha && { falha: e.falha }),
    ...(pr && { pr: { numero: pr.numero, url: pr.url } }),
    ...(e?.aguardando_merge_humano &&
      pr &&
      ticketDoEncerramento && {
        aguardando_merge: {
          url: pr.url,
          ticket: enderecosNaDemanda(agregado.demanda.id).ticket(ticketDoEncerramento.ticket_id),
        },
      }),
  };
};

/** A previsão de uma demanda do último cálculo, nos nomes do contrato. */
export function previsaoAteOGate(previsao: PrevisaoDosGates["demandas"][number]): PrevisaoAteOGate {
  if ("semPrevisao" in previsao) return { sem_previsao: previsao.semPrevisao };
  const { gate, restanteMs, chegaEm, iniciaEm } = previsao.chegada;
  const { fim } = previsao;
  return {
    gate,
    restante_ms: restanteMs,
    chega_em: chegaEm,
    ...(iniciaEm && { inicia_em: iniciaEm }),
    fim:
      "semPrevisao" in fim ? { sem_previsao: fim.semPrevisao } : { restante_ms: fim.restanteMs, chega_em: fim.chegaEm },
  };
}

/** A página da demanda `id`, lida num snapshot só; as dependentes que o cancelamento leva junto vêm de uma leitura em lote. */
export function consultarDemanda(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  id: string,
  relogio: Relogio,
  situacaoDa: SituacaoDaSessao = situacoesDoBanco(banco),
): PaginaDaDemanda {
  return lerEmSnapshot(banco, () => {
    const predecessoras = predecessorasDe(predecessorasDasDemandas(cicloDeVida, gestaoDeDemandas, [id]), id);
    const andamento = cicloDeVida.andamento(id, {
      predecessorasPendentes: bloqueiosDaDemanda(cicloDeVida.etapas(), predecessoras).map((p) => p.demanda_id),
    });
    const { agregado: ag } = andamento;
    const { demanda } = ag;
    const catalogo = cicloDeVida.etapas();
    const { ticket, rodada } = enderecosNaDemanda(id);
    const { origem: achado, dependentesPendentes } = gestaoDeDemandas.pedido(id);
    const sessoes = new Map(sessaoDeCadaTicketDasDemandas(banco, [id]).get(id));
    const comPiAtivo = ticketsComPiAtivo(banco);
    const esperandoOE2E = new VezDoE2E(banco, relogio).quemOcupaAVezDeQuemEspera(demanda.projeto);
    const sessoesDeAgente = montarSessoesDeAgente({ banco });
    const personas = new Map(listarPersonas(banco).map((persona) => [persona.id, persona]));
    const personaDoTrabalho = (persona_id: number | null | undefined) => {
      const persona = persona_id == null ? undefined : personas.get(persona_id);
      return persona ? { id: persona.id, nome: persona.nome } : null;
    };
    const execucoes = listarSessoesDosTickets(sessoesDeAgente, { demandas: [id] }).flatMap((sessao) =>
      sessao.execucoes.map((execucao) => ({ ...execucao, ticket_id: sessao.ticket_id })),
    );
    const personaIdPorExecucao = new Map(execucoes.map((e) => [e.id, e.persona_id]));
    const personaDoAtor = (ator: Ator) =>
      personaDoTrabalho(ator.tipo === "agente" ? personaIdPorExecucao.get(ator.trabalho_id) : undefined);
    const { modelos, custo, textoDoCusto } = usoDaDemanda(
      {
        banco,
        cicloDeVida,
        repositorio: montarRepositorio({ banco }),
        pedidos: lerPedidosDasMetricas(banco, cicloDeVida, gestaoDeDemandas, [id]),
      },
      id,
    );
    const previsaoDaDemanda = cicloDeVida.previsaoDosGates().demandas.find((p) => p.demanda === id);
    return {
      pendencias: pendenciasDeUmaDemanda(banco, cicloDeVida, gestaoDeDemandas, ag, situacaoDa, relogio.agora()),
      ...(achado && { origem: { avaliacao: achado.avaliacao_id, achado: achado.achado_id, titulo: achado.titulo } }),
      demanda: {
        id,
        projeto: demanda.projeto,
        titulo: demanda.titulo,
        tipo: demanda.tipo,
        descricao: demanda.descricao,
        ...(demanda.objetivo !== undefined && { objetivo: demanda.objetivo }),
        ...(demanda.itens_do_boards && { itens_do_boards: demanda.itens_do_boards }),
        estado: demanda.estado,
        terminal: catalogo.demanda.ehTerminal(demanda.estado),
        arquivavel: catalogo.demanda.arquivavel(demanda.estado),
      },
      uso: { modelos, custo, textoDoCusto },
      rodadas: ag.rodadas.map((r) => {
        const pr = prDoGateDaRodada(cicloDeVida, ag, r.rodada_id);
        const tempo = andamento.tempos.rodadas.get(r.rodada_id);
        return {
          ref: rodada(r.rodada_id),
          titulo: r.titulo,
          estado: r.estado,
          ...(pr && { pr }),
          ...(tempo && { tempo }),
          ticket_atual_por_etapa: Object.fromEntries(
            Object.entries(
              encontrado(
                andamento.ticketAtualPorRodada.get(r.rodada_id),
                `a rodada ${rodada(r.rodada_id)} não foi lida`,
                "recarregue",
              ),
            ).map(([etapa, atual]) => [etapa, ticket(atual)]),
          ),
        };
      }),
      tickets: ag.tickets.map((t) => {
        const motivo = andamento.motivoDaFalha.get(t.ticket_id);
        const tempo = andamento.tempos.tickets.get(t.ticket_id);
        return {
          ref: ticket(t.ticket_id),
          etapa: t.etapa,
          estado: t.estado,
          satisfaz_dependencia: catalogo.ticket.satisfazDependencia(t.estado),
          elegivel: andamento.prontosParaExecutarAgora.has(t.ticket_id),
          ...(sessoes.has(t.ticket_id) && { sessao: sessoes.get(t.ticket_id) }),
          ...(comPiAtivo.has(ticket(t.ticket_id)) && { pi_ativo: true as const }),
          ...(esperandoOE2E.has(ticket(t.ticket_id)) && { aguardando_e2e: esperandoOE2E.get(ticket(t.ticket_id)) }),
          ...(t.rodada_id !== undefined && { rodada: rodada(t.rodada_id) }),
          ...(t.titulo !== undefined && { titulo: t.titulo }),
          ...(t.instrucao !== undefined && { instrucao: t.instrucao }),
          ...(motivo !== undefined && { motivo }),
          ...(tempo && { tempo }),
        };
      }),
      tempo_por_etapa: andamento.tempos.porEtapa,
      ...(previsaoDaDemanda && { previsao: previsaoAteOGate(previsaoDaDemanda) }),
      ...(ag.acoes_externas && {
        acoes_externas: ag.acoes_externas.map(({ acao, ticket_id, ferramenta, sessao, em }) => ({
          acao,
          ...(ticket_id !== undefined && { ticket: ticket(ticket_id) }),
          ferramenta,
          sessao,
          em,
        })),
      }),
      decisoes: ag.decisoes.map(({ ticket_id, decisao_id: _, demanda_id: __, por, ...d }) => ({
        ticket: ticket(ticket_id),
        ...d,
        por: por.tipo,
        ...(por.tipo === "auditor" && por.via && { via: por.via }),
        persona: personaDoAtor(por),
      })),
      execucoes: execucoes.map((e) => ({
        id: e.id,
        ticket: ticket(e.ticket_id),
        inicio: e.inicio,
        ...(e.fim != null && { fim: e.fim }),
        falha: e.falha,
        ...(e.configuracao_agente?.modelo && { modelo: e.configuracao_agente.modelo }),
        ...(e.configuracao_agente?.effort && { effort: e.configuracao_agente.effort }),
        persona: personaDoTrabalho(e.persona_id),
      })),
      commits: montarRepositorio({ banco })
        .commitsDaDemanda(id)
        .map((c) => ({
          sha: c.sha,
          ticket: ticket(c.ticket_id),
          em: c.em,
          persona: personaDoTrabalho(c.persona_id),
        })),
      respostas_automaticas: sessoesDeAgente.respostasAutomaticas(donosDosTickets([id])).map((r) => ({
        ticket: r.dono.id,
        execucao: r.processo_id,
        pergunta: r.pergunta,
        resposta: r.resposta,
        persona: personaDoTrabalho(r.persona_id),
        em: r.respondida_em,
      })),
      reprocessamentos: [...personas.values()]
        .flatMap((persona) =>
          listarReprocessamentosDaPersona(banco, persona.id)
            .filter((reprocessamento) => reprocessamento.demanda_id === id)
            .map(({ id: reprocessamento_id, resultado, motivo, em }) => ({
              id: reprocessamento_id,
              persona: { id: persona.id, nome: persona.nome },
              resultado,
              ...(motivo !== undefined && { motivo }),
              em,
            })),
        )
        .sort((a, b) => a.id - b.id),
      problemas: ag.problemas.map(({ numero, origem, passo, descricao, registrado_em }) => ({
        numero,
        origem,
        passo,
        descricao,
        em: registrado_em,
      })),
      comentarios_do_pr: ag.pull_requests.flatMap(({ numero }) =>
        lerComentariosDoPR(banco, id, numero).map(
          ({ demanda_id: _, problema: __, rodada_id, ticket_id: ___, ...comentario }) => ({
            ...comentario,
            ...(rodada_id !== undefined && { rodada: rodada(rodada_id) }),
          }),
        ),
      ),
      evidencias: andamento.evidencias.map(({ evidencia: e, anexos }) => ({
        tipo: e.tipo,
        ...(e.rodada_id !== undefined && { rodada: rodada(e.rodada_id) }),
        ...(e.ticket_id !== undefined && { ticket: ticket(e.ticket_id) }),
        em: e.em,
        dados: e.dados,
        persona: personaDoAtor(e.autor),
        no_formato: dadosNoFormato(e.tipo, e.dados),
        anexos: anexos.map((a) => {
          const dono = new URLSearchParams({ tipo: a.tipo });
          if (a.rodada_id !== undefined) dono.set("rodada", String(a.rodada_id));
          if (a.ticket_id !== undefined) dono.set("ticket", String(a.ticket_id));
          return {
            nome: a.nome,
            classe: classeDoMime(a.mime),
            mime: a.mime,
            bytes: a.bytes,
            link: `/api/demandas/${id}/anexos/${a.sha256}?${dono.toString()}`,
          };
        }),
      })),
      encerramento: passosDoEncerramento(andamento),
      encerramentos_anteriores: ag.encerramentos_anteriores.map(({ pr, integracao }) => ({
        pr: pr.numero,
        url: pr.url,
        sha: integracao.sha,
      })),
      dependencias: predecessoras.map(({ demanda_id, estado }) => ({ demanda_id, estado })),
      dependentes: cicloDeVida.andamentos({ demandas: dependentesPendentes }).map(({ demanda: d }) => ({
        demanda_id: d.id,
        titulo: d.titulo,
        estado: d.estado,
      })),
    };
  });
}
