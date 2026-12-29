/**
 * O Ciclo de Vida do agente (PROPOSTA §4.2): os casos de uso do agente no escopo que o token resolveu. Cada método confere
 * que o endereço pedido é do ticket do token antes de chamar o caso de uso, que confere de novo.
 */
import { z } from "zod";
import { encontrado, ErroDeEscopo } from "../../../../shared/nucleo/erros.ts";
import type { Relogio } from "../../../../shared/nucleo/relogio.ts";
import { raizDo } from "../../../../shared/armazenamento/banco.ts";
import { VezDoE2E } from "../../../ambiente/publico.ts";
import { espacoDoTicket, ocupanteDoDono } from "../../../repositorio/publico.ts";
import { carregarDemanda } from "../../processo/publico.ts";
import { Endereco, formatarTicketRef } from "../../etapas/publico.ts";
import { LIMITE } from "../../evidencias/publico.ts";
import {
  adicionarEvidenciaComAnexosEnviados,
  aprenderNaMemoriaDaPersona,
  criarTicketCorretivo,
  decidirRevisao,
  ehEscopoDaConversa,
  type EscopoDaConversa,
  type EscopoDoAgente,
  exigirDemandaPropria,
  exigirTicketProprio,
  lembrarFatosDaPersona,
  type ModulosDoCiclo,
  type ProcessoDoAgente,
  projetosCadastrados,
  refletirFatoDaPersona,
  tipoDoAgente,
  verDemanda,
  verProjeto,
  verTicket,
} from "../../conducao/publico.ts";

/** O que o agente lê: o projeto (o `ticket`, se vier, tem de ser o dele), a própria demanda ou o próprio ticket. */
type PedidoDeAndamento =
  { de: "projeto"; ticket?: string } | { de: "demanda"; demanda: string } | { de: "ticket"; ticket: string };

/** O JSON de uma opção do comando do agente, que já veio no corpo; `opcao` é a opção que o erro cita. */
type LeitorDoJsonDaOpcao = (valor: string, opcao?: string) => Promise<unknown>;

export interface CicloDeVidaDoAgente {
  /** A execução, a demanda e o ticket que o token alcança; na conversa com a persona, a execução e a persona. */
  readonly escopo: EscopoDoAgente | EscopoDaConversa;
  /** O maior anexo que alguma Evidência aceita, em bytes. */
  readonly maiorAnexoEmBytes: number;
  andamento(pedido: { de: "projeto"; ticket?: string }): ReturnType<typeof verProjeto>;
  andamento(pedido: { de: "demanda"; demanda: string }): ReturnType<typeof verDemanda>;
  andamento(pedido: { de: "ticket"; ticket: string }): ReturnType<typeof verTicket>;
  /** O JSON Schema dos `dados` e os arquivos que a Evidência `tipo` pede; o `ticket`, se vier, tem de ser o do agente. */
  schemaDaEvidencia(tipo: string, ticket?: string): { dados: unknown; arquivos: unknown };
  /** `conferirAnexosEnviados` roda logo depois de conferir que o ticket é do agente, antes de qualquer outra regra. */
  submeterEvidencia(
    pedido: Parameters<typeof adicionarEvidenciaComAnexosEnviados>[2],
    lerJson: LeitorDoJsonDaOpcao,
    conferirAnexosEnviados: () => void,
  ): ReturnType<typeof adicionarEvidenciaComAnexosEnviados>;
  criarTicketCorretivo(pedido: { rodada: string; titulo: string | undefined }): ReturnType<typeof criarTicketCorretivo>;
  decidirRevisao(
    pedido: Parameters<typeof decidirRevisao>[2],
    lerJson: LeitorDoJsonDaOpcao,
  ): ReturnType<typeof decidirRevisao>;
  /** Os fatos da persona da execução do agente semelhantes a `situacao`, gravados como lembrança. */
  lembrarFatos(situacao: string): ReturnType<typeof lembrarFatosDaPersona>;
  /** Grava o fato da persona; só vale na execução da reflexão do encerramento e na conversa com a persona. */
  refletirFato(pedido: Parameters<typeof refletirFatoDaPersona>[2]): ReturnType<typeof refletirFatoDaPersona>;
  /** Publica o `memoria.md` novo da persona; só vale na execução da reflexão do encerramento e na conversa com a persona. */
  aprenderNaMemoria(
    pedido: Parameters<typeof aprenderNaMemoriaDaPersona>[2],
  ): ReturnType<typeof aprenderNaMemoriaDaPersona>;
  /** Pede a vez do e2e do projeto do ticket, ou renova a que já tem; `ocupante` é o ticket que está com a vez. */
  pedirVezDoE2E(): { temAVez: boolean; ocupante: string };
  liberarVezDoE2E(): void;
}

/** A rodada de outra demanda é recusada aqui; o endereço malformado segue para o caso de uso, que mostra a forma certa. */
function exigirRodadaDaPropriaDemanda(agente: EscopoDoAgente, rodada: string): void {
  let demanda;
  try {
    demanda = Endereco.ler(rodada).demanda_id;
  } catch {
    return;
  }
  if (demanda !== agente.demanda_id) {
    throw new ErroDeEscopo(`${rodada} é de outra demanda`, `use uma rodada de ${agente.demanda_id}`);
  }
}

const MAIOR_ANEXO_EM_BYTES = Math.max(...Object.values(LIMITE));

function memoriaDoAgente(
  modulos: ModulosDoCiclo,
  escopo: EscopoDoAgente | EscopoDaConversa,
  relogio: Relogio,
): Pick<CicloDeVidaDoAgente, "lembrarFatos" | "refletirFato" | "aprenderNaMemoria"> {
  return {
    lembrarFatos: (situacao) => lembrarFatosDaPersona(modulos, escopo, situacao, relogio),
    refletirFato: (pedido) => refletirFatoDaPersona(modulos, escopo, pedido, relogio),
    aprenderNaMemoria: (pedido) => aprenderNaMemoriaDaPersona(modulos, escopo, pedido, relogio),
  };
}

function recusarForaDoTicket(): never {
  throw new ErroDeEscopo(
    "a conversa com a persona não tem ticket",
    "use só os comandos de memoria: lembrar, refletir e aprender",
  );
}

function cicloDeVidaDaConversa(
  modulos: ModulosDoCiclo,
  escopo: EscopoDaConversa,
  relogio: Relogio,
): CicloDeVidaDoAgente {
  return {
    escopo,
    maiorAnexoEmBytes: MAIOR_ANEXO_EM_BYTES,
    andamento: recusarForaDoTicket,
    schemaDaEvidencia: recusarForaDoTicket,
    submeterEvidencia: recusarForaDoTicket,
    criarTicketCorretivo: recusarForaDoTicket,
    decidirRevisao: recusarForaDoTicket,
    pedirVezDoE2E: recusarForaDoTicket,
    liberarVezDoE2E: recusarForaDoTicket,
    ...memoriaDoAgente(modulos, escopo, relogio),
  };
}

export function cicloDeVidaDoAgente(
  modulos: ModulosDoCiclo,
  escopo: EscopoDoAgente | EscopoDaConversa,
  relogio: Relogio,
): CicloDeVidaDoAgente {
  return ehEscopoDaConversa(escopo)
    ? cicloDeVidaDaConversa(modulos, escopo, relogio)
    : cicloDeVidaDoTicket(modulos, escopo, relogio);
}

function ambienteDoTicketTemDockerProprio(
  { banco, ambientes }: ModulosDoCiclo,
  { demanda_id, ticket_id }: EscopoDoAgente,
): boolean {
  const ag = carregarDemanda(banco, demanda_id);
  const ticket = encontrado(
    ag.tickets.find((t) => t.ticket_id === ticket_id),
    `o ticket ${formatarTicketRef({ demanda_id, ticket_id })} não existe`,
    "use um ticket da demanda",
  );
  const projeto = projetosCadastrados().projetoExistente(banco, ag.demanda.projeto);
  const { dono } = espacoDoTicket(ag, ticket, projeto, raizDo(banco));
  return ambientes.ambienteDo(ocupanteDoDono(dono)).temDockerProprio;
}

function cicloDeVidaDoTicket(modulos: ModulosDoCiclo, escopo: EscopoDoAgente, relogio: Relogio): CicloDeVidaDoAgente {
  const { banco } = modulos;
  const processo: ProcessoDoAgente = { id: escopo.ator.trabalho_id };
  const vezDoE2E = new VezDoE2E(banco, relogio);
  const quemUsaAVezDoE2E = {
    ocupante: formatarTicketRef({ demanda_id: escopo.demanda_id, ticket_id: escopo.ticket_id }),
    origem: "agente",
  } as const;
  const exigirTicketOpcionalProprio = (ticket: string | undefined) => {
    if (ticket !== undefined) exigirTicketProprio(escopo, ticket);
  };
  function andamento(pedido: { de: "projeto"; ticket?: string }): ReturnType<typeof verProjeto>;
  function andamento(pedido: { de: "demanda"; demanda: string }): ReturnType<typeof verDemanda>;
  function andamento(pedido: { de: "ticket"; ticket: string }): ReturnType<typeof verTicket>;
  function andamento(pedido: PedidoDeAndamento) {
    if (pedido.de === "projeto") {
      exigirTicketOpcionalProprio(pedido.ticket);
      return verProjeto(banco, processo);
    }
    if (pedido.de === "demanda") {
      exigirDemandaPropria(escopo, pedido.demanda);
      return verDemanda(banco, processo, pedido.demanda);
    }
    exigirTicketProprio(escopo, pedido.ticket);
    return verTicket(banco, processo, pedido.ticket);
  }
  return {
    escopo,
    maiorAnexoEmBytes: MAIOR_ANEXO_EM_BYTES,
    andamento,
    schemaDaEvidencia(tipo, ticket) {
      exigirTicketOpcionalProprio(ticket);
      const { dados, arquivos } = tipoDoAgente(tipo).schema;
      return { dados: z.toJSONSchema(dados, { io: "input" }), arquivos };
    },
    submeterEvidencia(pedido, lerJson, conferirAnexosEnviados) {
      exigirTicketProprio(escopo, pedido.ticket, true);
      conferirAnexosEnviados();
      return adicionarEvidenciaComAnexosEnviados(modulos, processo, pedido, lerJson);
    },
    criarTicketCorretivo(pedido) {
      exigirRodadaDaPropriaDemanda(escopo, pedido.rodada);
      return criarTicketCorretivo(banco, processo, pedido, relogio);
    },
    decidirRevisao(pedido, lerJson) {
      exigirTicketProprio(escopo, pedido.ticket, true);
      return decidirRevisao(modulos, processo, pedido, lerJson);
    },
    pedirVezDoE2E() {
      if (ambienteDoTicketTemDockerProprio(modulos, escopo)) {
        return { temAVez: true, ocupante: quemUsaAVezDoE2E.ocupante };
      }
      const { temAVez, ocupante } = vezDoE2E.pedir(escopo.projeto, quemUsaAVezDoE2E);
      return { temAVez, ocupante: ocupante.ocupante };
    },
    liberarVezDoE2E() {
      if (ambienteDoTicketTemDockerProprio(modulos, escopo)) return;
      vezDoE2E.liberar(escopo.projeto, quemUsaAVezDoE2E);
    },
    ...memoriaDoAgente(modulos, escopo, relogio),
  };
}
