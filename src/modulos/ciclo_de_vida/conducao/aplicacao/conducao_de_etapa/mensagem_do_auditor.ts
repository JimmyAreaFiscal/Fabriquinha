import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { type Relogio, relogioDoSistema } from "../../../../../shared/nucleo/relogio.ts";
import { formatarTicketRef, etapaDoPapel } from "../../../etapas/publico.ts";
import { ticketDaSessao } from "../chat_do_auditor/acoes_do_auditor_no_chat.ts";
import { iniciarExecucaoDemanda } from "../execucao/execucao_demanda.ts";
import {
  carregarSessaoDoTicket,
  estadoEDesdeDaSessao,
  execucaoDaSessao,
  pendenciaDaSessao,
} from "../chat_do_auditor/sessao_do_ticket.ts";
import type { ResumoDaDemanda, RetomadaPrevista } from "../../../processo/publico.ts";
import { retomarSessaoAjustes } from "../ajustar_resultado/sessao_ajustes.ts";
import { limitesDasSessoes } from "../limites_das_sessoes.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";

/** Como a mensagem do Auditor chega ao pi: nova, redirecionando ou enfileirada. */
type ModoEnvio = "prompt" | "steer" | "follow_up";

/**
 * Envia a mensagem do Auditor à sessão de um ticket, pelo chat (comparacao-sdlc-implementacao.md §9.1): a sessão rodando
 * a recebe redirecionada ou enfileirada, a parada em conversa a recebe como prompt e volta a rodar. A sessão de ajustes do
 * PR reprovado volta pelo caminho dela, que restaura as branches no fim; as outras, pela execução da demanda. Devolve
 * `false` se o id não é de uma sessão da demanda.
 */
export function enviarDemanda(
  modulos: ModulosDoCiclo,
  id: string,
  texto: string,
  modo: ModoEnvio,
  limiteMin = limitesDasSessoes().ociosidadeMin(modulos.banco),
  relogio: Relogio = relogioDoSistema,
  retomadasDaDemanda: (demanda: ResumoDaDemanda) => ReadonlyMap<number, RetomadaPrevista> = () => new Map(),
): boolean {
  const { banco, sessoes } = modulos;
  const ref = ticketDaSessao(banco, id);
  if (!ref) return false;
  const c = carregarSessaoDoTicket(banco, ref, id);
  const viva = sessoes.listar({ sessoes: [id] })[0]?.situacao;
  const estadoEDesde = estadoEDesdeDaSessao(c, viva);
  const [estado] = estadoEDesde;
  const tipoDaPendencia = pendenciaDaSessao(c, viva, estadoEDesde, relogio, retomadasDaDemanda(c.ag))?.tipo;
  const rotulo = tipoDaPendencia ? `${estado}: ${tipoDaPendencia}` : estado;
  const emConversa = tipoDaPendencia === "dialogo_do_agente" && !viva?.dialogos.length;
  const aceitos: ModoEnvio[] = estado === "rodando" ? ["steer", "follow_up"] : emConversa ? ["prompt"] : [];
  if (!aceitos.includes(modo)) {
    throw new ErroDeRegra(
      `a sessão de ${formatarTicketRef(c.ticket)} está ${rotulo} e não recebe ${modo}`,
      aceitos.length > 0 ? `envie com ${aceitos.join(" ou ")}` : SEM_MENSAGEM[tipoDaPendencia ?? estado],
    );
  }
  if (estado === "rodando" || viva) sessoes.mandar(execucaoDaSessao(c).id, { type: modo, message: texto });
  else if (c.ticket.etapa === etapaDoPapel("ajusta_o_pr_reprovado"))
    retomarSessaoAjustes(modulos, c.ticket, texto, { limiteMin });
  else iniciarExecucaoDemanda(modulos, ref, { limiteMin, modo: "interativo", mensagem: texto }, relogio);
  return true;
}

const SEM_MENSAGEM: Record<string, string> = {
  dialogo_do_agente: "responda o diálogo aberto pelo agente",
  item_bloqueado: "reabra o ticket na página da demanda",
  retomada_automatica: "reabra o ticket na página da demanda",
  gate_humano: "decida o gate na página da demanda",
  terminada: "a sessão é só leitura",
};
