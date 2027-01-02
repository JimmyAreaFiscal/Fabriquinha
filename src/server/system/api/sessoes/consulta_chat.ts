/**
 * A visão do chat da sessão de um ticket (comparacao-sdlc-implementacao.md §9.1): junta a situação técnica, de Sessões (a
 * sessão, as execuções, a conversa e o processo vivo), à do desenvolvimento, do Ciclo de Vida (a demanda, o ticket, o
 * estado da sessão, a Pendência que a segura e as da demanda), no cabeçalho com os endereços públicos, na conversa com
 * as marcas e no fluxo ao vivo; e o histórico da conversa em Markdown. A conversa com a persona tem o chat dela, sem
 * demanda; a sessão que não é de ticket nem de conversa não tem chat.
 */
import type { DatabaseSync } from "node:sqlite";
import type { GestaoDeDemandas } from "../../../../modulos/demandas/publico.ts";
import { encontrado } from "../../../../shared/nucleo/erros.ts";
import type { Instante } from "../../../../shared/nucleo/primitivos.ts";
import { type Relogio, relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import {
  type CicloDeVida,
  Endereco,
  type EtapaTicket,
  type ResumoDaDemanda,
  type SessaoNoCicloDeVida,
  conversaComPersona,
  listarSessoesDosTickets,
} from "../../../../modulos/ciclo_de_vida/publico.ts";
import {
  buscarPersona,
  type Dialogo,
  type EventoDaSessao,
  type Execucao,
  type Mensagem,
  type Modelo,
  type ModoTrabalho,
  montarSessoesDeAgente,
  type SessoesDeAgente,
} from "../../../../modulos/sessoes/publico.ts";
import { emMarkdown } from "./markdown_da_conversa.ts";
import {
  bloqueiosDaDemanda,
  predecessorasDasDemandas,
  predecessorasDe,
  predecessorasPorIntegrar,
} from "../demandas/leituras/predecessoras.ts";

/** A sessão do ticket da demanda com o estado calculado; `execucao` é o id (uuid) da última execução. */
interface InfoSessaoDemanda {
  sessao: string;
  projeto: string;
  modo: ModoTrabalho;
  execucao: string;
  modelo?: Modelo;
  estado: SessaoNoCicloDeVida["estado"];
  /** A Pendência que segura a sessão enquanto ela espera o Auditor. */
  pendencia?: PendenciaDoChat;
  desde: Instante;
  dialogos: Dialogo[];
}

/** A Pendência como o chat a leva: `item` pelo endereço público (D09). */
type PendenciaDoChat = NonNullable<ReturnType<SessaoNoCicloDeVida["pendencia"]>>;

/** A execução como o chat a mostra: o motivo da falha é o da Tentativa que ela abriu. */
type ExecucaoDoChat = Execucao & { motivo?: string };

/** O que o Histórico lê da sessão; demanda, rodada e ticket pelo endereço público (D09). */
interface CabecalhoDaSessao {
  origem: "demanda";
  sessao: InfoSessaoDemanda;
  demanda: string;
  rodada?: string;
  ticket: string;
  etapa: EtapaTicket;
  /** O motivo da última Tentativa do ticket, na falha. */
  erro?: string;
  /** As execuções da sessão, em ordem, cada uma com o motivo da Tentativa que ela abriu, se essa falhou. */
  execucoes: ExecucaoDoChat[];
}

/** O que a barra de estado e as linhas do sistema do chat leem: a sessão e as Pendências da demanda dela. */
interface CabecalhoDemanda extends CabecalhoDaSessao {
  pendencias: PendenciaDoChat[];
}

/** Uma entrada do JSONL; o prompt montado pela Fabriquinha vem com `fabriquinha`. */
type EntradaDemanda = Record<string, unknown> & { fabriquinha?: true };

/** Um evento ao vivo do chat: o da sessão, com o cabeçalho novo no `estado` (o `message_end` leva também a autoria). */
type EventoDoChat<Cabecalho> = Exclude<EventoDaSessao, { type: "estado" }> | ({ type: "estado" } & Cabecalho);

interface ChatComConversa<Cabecalho> {
  cabecalho: Cabecalho;
  conversa: EntradaDemanda[];
  /** Os eventos ao vivo; `{ type: "estado", ...cabecalho }` traz o cabeçalho novo. Devolve a função que cancela. */
  assinar(ouvinte: (evento: EventoDoChat<Cabecalho>) => void): () => void;
}

export type ChatDemanda = ChatComConversa<CabecalhoDemanda>;

/** O que o cabeçalho da conversa com a persona diz da sessão, sem demanda, ticket nem projeto. */
interface CabecalhoDaPersona {
  origem: "persona";
  persona: { id: number; nome: string };
  sessao: Omit<InfoSessaoDemanda, "projeto">;
  execucoes: Execucao[];
}

export type ChatDaPersona = ChatComConversa<CabecalhoDaPersona>;

/** A sessão `id` do ticket, com o agregado e as execuções dela; `undefined` se o id não é de uma sessão. */
function lerSessaoDoTicket(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  id: string,
  relogio: Relogio,
): SessaoNoCicloDeVida | undefined {
  const [resumo] = listarSessoesDosTickets(montarSessoesDeAgente({ banco }), { sessoes: [id] });
  return resumo && cicloDeVida.sessaoDoTicket(cicloDeVida.andamento(resumo.demanda_id).agregado, resumo, relogio);
}

/** O cabeçalho da sessão: o estado e a Pendência dela, pela situação viva do processo, e os endereços públicos. */
export function montarCabecalhoDaSessao(c: SessaoNoCicloDeVida): CabecalhoDaSessao {
  const { ag, ticket, sessao, execucoes, viva, estado, desde, ultima } = c;
  const pendencia = c.pendencia();
  return {
    origem: "demanda",
    sessao: {
      sessao: sessao.id,
      projeto: ag.demanda.projeto,
      modo: sessao.modo,
      execucao: ultima.id,
      ...(ultima.configuracao_agente?.modelo && { modelo: ultima.configuracao_agente.modelo }),
      estado,
      ...(pendencia && { pendencia }),
      desde,
      dialogos: viva?.dialogos ?? [],
    },
    demanda: ag.demanda.id,
    ...(ticket.rodada_id !== undefined && {
      rodada: Endereco.daRodada(ag.demanda.id, ticket.rodada_id).toString(),
    }),
    ticket: Endereco.doTicket(ag.demanda.id, ticket.ticket_id).toString(),
    etapa: ticket.etapa,
    ...((pendencia?.tipo === "item_bloqueado" || pendencia?.tipo === "retomada_automatica") && {
      erro: c.motivoDaFalha,
    }),
    execucoes: execucoes.map((e) => {
      const resultado = ag.tentativas.find((t) => t.processo_id === e.id)?.resultado;
      return resultado && "motivo" in resultado && resultado.motivo !== undefined
        ? { ...e, motivo: resultado.motivo }
        : e;
    }),
  };
}

/** O que a medição da Interação do Auditor lê da sessão. */
interface SessaoParaMedicao {
  etapa: EtapaTicket;
  projeto: string;
  demanda: string;
  dialogos: Dialogo[];
}

/**
 * O mínimo da sessão para a medição, sem a conversa nem as Pendências do chat; `undefined` se o id não é de uma sessão.
 */
export function lerSessaoParaMedicao(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  id: string,
  relogio: Relogio = relogioDoSistema,
): SessaoParaMedicao | undefined {
  const c = lerSessaoDoTicket(banco, cicloDeVida, id, relogio);
  if (!c) return undefined;
  const { etapa, demanda, sessao } = montarCabecalhoDaSessao(c);
  return { etapa, projeto: sessao.projeto, demanda, dialogos: sessao.dialogos };
}

/** As sessões da demanda paradas no diálogo ou na conversa: o que as Pendências pedem dos trabalhos vivos. */
function trabalhosVivosDaDemanda(banco: DatabaseSync, cicloDeVida: CicloDeVida, ag: ResumoDaDemanda, relogio: Relogio) {
  return listarSessoesDosTickets(montarSessoesDeAgente({ banco }), { demandas: [ag.demanda.id] })
    .filter((resumo) => resumo.execucoes.length > 0)
    .flatMap((resumo) => cicloDeVida.sessaoDoTicket(ag, resumo, relogio).trabalhoVivo ?? []);
}

/** As Pendências da demanda, as mesmas do Início, para o chat mostrar o que a demanda espera do Auditor. */
function pendenciasDoChat(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  ag: ResumoDaDemanda,
  relogio: Relogio,
): PendenciaDoChat[] {
  const { id } = ag.demanda;
  const catalogo = cicloDeVida.etapas();
  const predecessoras = predecessorasDe(predecessorasDasDemandas(cicloDeVida, gestaoDeDemandas, [id]), id);
  const predecessorasSatisfeitas = bloqueiosDaDemanda(catalogo, predecessoras).length === 0;
  const porIntegrar = predecessorasPorIntegrar(catalogo, predecessoras);
  return cicloDeVida
    .pendencias([ag], {
      vivos: trabalhosVivosDaDemanda(banco, cicloDeVida, ag, relogio),
      agora: relogio.agora(),
      predecessorasSatisfeitas: () => predecessorasSatisfeitas,
      porIntegrar: () => porIntegrar,
    })
    .map((pendencia) => ({ ...pendencia, item: pendencia.item.toString() }));
}

const montarCabecalho = (
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  c: SessaoNoCicloDeVida,
  relogio: Relogio,
): CabecalhoDemanda => ({
  ...montarCabecalhoDaSessao(c),
  pendencias: pendenciasDoChat(banco, cicloDeVida, gestaoDeDemandas, c.ag, relogio),
});

/** A conversa do JSONL com as marcas e o fluxo ao vivo, com o cabeçalho que `cabecalhoAtual` relê a cada mudança de estado. */
function abrirChat<Cabecalho extends object>(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  id: string,
  cabecalho: Cabecalho,
  cabecalhoAtual: () => Cabecalho,
): ChatComConversa<Cabecalho> {
  const sessoes = montarSessoesDeAgente({ banco });
  const conversa = sessoes.conversa(id);
  const marcar = cicloDeVida.marcasDaConversa(conversa);
  return {
    cabecalho,
    conversa: conversa.entradas.map((e) => ({
      ...(e as EntradaDemanda),
      ...marcar((e as EntradaDemanda).message),
    })),
    assinar: (ouvinte) =>
      sessoes.assinar(id, (evento) => {
        if (evento.type === "estado") ouvinte({ type: "estado", ...cabecalhoAtual() });
        else if (evento.type === "message_end") {
          ouvinte({ ...evento, ...cicloDeVida.marcasDaConversa(sessoes.conversa(id))(evento.message) });
        } else ouvinte(evento);
      }),
  };
}

/** A conversa do JSONL com o fluxo ao vivo; `undefined` se o id não é de uma sessão da demanda. */
export function abrirChatDemanda(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  id: string,
  relogio: Relogio = relogioDoSistema,
): ChatDemanda | undefined {
  const c = lerSessaoDoTicket(banco, cicloDeVida, id, relogio);
  if (!c) return undefined;
  const relida = () =>
    encontrado(
      lerSessaoDoTicket(banco, cicloDeVida, id, relogio),
      `a sessão ${id} não existe`,
      "confira o endereço do chat",
    );
  return abrirChat(banco, cicloDeVida, id, montarCabecalho(banco, cicloDeVida, gestaoDeDemandas, c, relogio), () =>
    montarCabecalho(banco, cicloDeVida, gestaoDeDemandas, relida(), relogio),
  );
}

/**
 * O chat da conversa com a persona: a persona, a sessão com o estado (a conversa espera o usuário enquanto o pi está
 * ocioso) e as execuções; `undefined` se o id não é de uma conversa.
 */
export function abrirChatDaPersona(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  id: string,
): ChatDaPersona | undefined {
  const cabecalhoAtual = (): CabecalhoDaPersona | undefined => {
    const conversa = conversaComPersona(montarSessoesDeAgente({ banco }), id);
    if (!conversa) return undefined;
    const { execucoes, situacao, modo, persona_id } = conversa;
    const ultima = encontrado(execucoes.at(-1), `a sessão ${id} não tem execução`, "confira o banco");
    const aguardaOUsuario = situacao !== undefined && !situacao.ocupado;
    const encerrada = ultima.fim != null;
    return {
      origem: "persona",
      persona: {
        id: persona_id,
        nome: encontrado(buscarPersona(banco, persona_id), "a persona não existe", "confira a persona").nome,
      },
      sessao: {
        sessao: id,
        modo,
        execucao: ultima.id,
        modelo: ultima.configuracao_agente?.modelo,
        estado: encerrada ? "terminada" : aguardaOUsuario ? "aguardando_humano" : "rodando",
        desde: situacao?.desde ?? ultima.inicio,
        dialogos: situacao?.dialogos ?? [],
      },
      execucoes,
    };
  };
  const cabecalho = cabecalhoAtual();
  if (!cabecalho) return undefined;
  return abrirChat(banco, cicloDeVida, id, cabecalho, () =>
    encontrado(cabecalhoAtual(), `a sessão ${id} não existe`, "confira o endereço do chat"),
  );
}

/** O histórico da sessão em Markdown, na ordem da conversa, e o nome do arquivo; `undefined` se o id não é da demanda. */
export function exportarHistoricoDemanda(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  id: string,
): { nome: string; markdown: string } | undefined {
  const c = lerSessaoDoTicket(banco, cicloDeVida, id, relogioDoSistema);
  if (!c) return undefined;
  const { ag, ticket } = c;
  const enderecoDoTicket = Endereco.doTicket(ag.demanda.id, ticket.ticket_id).toString();
  const { conversa, mensagens, modelos } = lerMensagensDaSessao(banco, id);
  const cabecalho = [
    `# Histórico da sessão ${enderecoDoTicket} (${ticket.etapa})`,
    "",
    `- Projeto: ${ag.demanda.projeto}`,
    `- Demanda: ${ag.demanda.id} — ${ag.demanda.titulo}`,
    ...(ticket.rodada_id === undefined
      ? []
      : [`- Rodada: ${Endereco.daRodada(ag.demanda.id, ticket.rodada_id).toString()}`]),
    `- Ticket: ${enderecoDoTicket} — ${ticket.titulo ?? ticket.etapa}`,
    `- Etapa: ${ticket.etapa}`,
    `- Modelo: ${modelos}`,
    `- Início: ${c.primeira.inicio}`,
    `- Fim: ${c.ultima.fim ?? "em andamento"}`,
  ].join("\n");
  return {
    nome: `historico-${enderecoDoTicket}.md`,
    markdown: historicoEmMarkdown(cabecalho, conversa.promptsDoPedido, mensagens),
  };
}

/** O histórico da conversa com a persona em Markdown, sem demanda; `undefined` se o id não é de uma conversa. */
export function exportarHistoricoDaPersona(
  banco: DatabaseSync,
  id: string,
): { nome: string; markdown: string } | undefined {
  const resumo = conversaComPersona(montarSessoesDeAgente({ banco }), id);
  if (!resumo) return undefined;
  const { conversa, mensagens, modelos } = lerMensagensDaSessao(banco, id);
  const { execucoes, persona_id } = resumo;
  const primeira = encontrado(execucoes[0], `a sessão ${id} não tem execução`, "confira o banco");
  const ultima = encontrado(execucoes.at(-1), `a sessão ${id} não tem execução`, "confira o banco");
  const persona = encontrado(buscarPersona(banco, persona_id), "a persona não existe", "confira a persona");
  const cabecalho = [
    `# Histórico da conversa com a persona ${persona.nome}`,
    "",
    `- Sessão: ${id}`,
    `- Modelo: ${modelos}`,
    `- Início: ${primeira.inicio}`,
    `- Fim: ${ultima.fim ?? "em andamento"}`,
  ].join("\n");
  return { nome: `historico-${id}.md`, markdown: historicoEmMarkdown(cabecalho, conversa.promptsDoPedido, mensagens) };
}

/** As mensagens da sessão na ordem da conversa e os modelos que responderam, em texto. */
function lerMensagensDaSessao(banco: DatabaseSync, id: string) {
  const conversa = montarSessoesDeAgente({ banco }).conversa(id);
  const mensagens = conversa.entradas.flatMap((entrada) => {
    const { type, message } = entrada as { type?: string; message?: Mensagem };
    return type === "message" && message ? [message] : [];
  });
  const modelos = new Set(
    mensagens.filter((m) => m.role === "assistant").map((m) => `${String(m.provider)}/${String(m.model)}`),
  );
  return { conversa, mensagens, modelos: [...modelos].join(", ") || "—" };
}

function historicoEmMarkdown(
  cabecalho: string,
  promptsDoPedido: ReturnType<SessoesDeAgente["conversa"]>["promptsDoPedido"],
  mensagens: Mensagem[],
): string {
  return [cabecalho, ...mensagens.flatMap((m) => emMarkdown(m, promptsDoPedido))].join("\n\n") + "\n";
}
