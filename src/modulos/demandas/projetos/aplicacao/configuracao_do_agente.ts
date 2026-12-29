/**
 * A alocação das personas de cada etapa do projeto: a persona e a sobreposição de effort passam entre o formato do
 * formulário e o cadastro, e as recusas (etapa que não lança agente, persona inexistente ou deletada) são daqui.
 */
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import type { EtapaTicket } from "../../../ciclo_de_vida/publico.ts";
import {
  ETAPAS_COM_AGENTE,
  nomeDaEtapa,
  PERSONA_DESENVOLVIMENTO,
  PERSONA_PADRAO_DA_ETAPA,
  type Projeto,
} from "../nucleo/projeto.ts";

type Effort = NonNullable<Projeto["effort_auditor_automatico"]>;
type Modelo = NonNullable<Projeto["modelo_auditor_automatico"]>;

/** A conferência de que a persona `id` existe e está ativa, que a composição entrega: a persona é de Sessões, e não de Demandas. */
export type ConferirPersonaExistente = (id: number) => boolean;

/** A persona escolhida e a sobreposição do effort e do modelo dela; o campo ausente vale a persona padrão, o effort e o modelo da persona. */
export interface AlocacaoDoFormulario {
  persona_id?: number | undefined;
  effort?: Effort | undefined;
  modelo?: Modelo | undefined;
}

/** A alocação de cada etapa; a etapa ausente usa a persona padrão. */
export type AlocacoesDasEtapas = Partial<Record<EtapaTicket, AlocacaoDoFormulario>>;

const foiEscolhida = (alocacao: AlocacaoDoFormulario | undefined): alocacao is AlocacaoDoFormulario =>
  alocacao?.persona_id !== undefined || alocacao?.effort !== undefined || alocacao?.modelo !== undefined;

/** Recusa a persona inativa: a escolhida pelo id, e a padrão pedindo a escolha no `lugar` que ficou sem persona. */
function recusarPersonaInativa(
  escolhida: number | undefined,
  padrao: number,
  lugar: string,
  personaExiste: ConferirPersonaExistente,
): void {
  if (personaExiste(escolhida ?? padrao)) return;
  if (escolhida === undefined) {
    throw new ErroDeRegra(
      `a persona padrão foi deletada: escolha uma persona em ${lugar}`,
      "escolha uma persona ativa ou restaure a padrão",
    );
  }
  throw new ErroDeRegra(`a persona ${String(escolhida)} não existe ou foi deletada`, "escolha uma persona ativa");
}

/** Recusa a etapa que não lança agente com persona ou effort escolhido: `encerrar_demanda` e `entender_e_desenhar`. */
function recusarEtapaSemAgente(configuracoes: AlocacoesDasEtapas): void {
  const semAgente = Object.entries(configuracoes).find(
    ([etapa, alocacao]) => foiEscolhida(alocacao) && !(ETAPAS_COM_AGENTE as readonly string[]).includes(etapa),
  );
  if (semAgente) {
    throw new ErroDeRegra(
      `a etapa ${semAgente[0]} não lança agente e não aceita persona`,
      `aloque persona só nas etapas ${ETAPAS_COM_AGENTE.join(", ")} e no Auditor automático`,
    );
  }
}

/**
 * A alocação do formulário no formato do cadastro: só as etapas e o Auditor com persona ou effort escolhido, que o
 * projeto completa com as personas padrão. Recusa a etapa sem agente e a persona inativa, escolhida ou padrão, antes
 * de qualquer gravação.
 */
export function alocacoesDoCadastro(
  configuracoes: AlocacoesDasEtapas,
  auditor: AlocacaoDoFormulario | undefined,
  personaExiste: ConferirPersonaExistente,
): Pick<Projeto, "etapas"> &
  Partial<Pick<Projeto, "persona_auditor_automatico" | "effort_auditor_automatico" | "modelo_auditor_automatico">> {
  recusarEtapaSemAgente(configuracoes);
  const etapas = ETAPAS_COM_AGENTE.flatMap((etapa) => {
    const alocacao = configuracoes[etapa];
    const padrao = PERSONA_PADRAO_DA_ETAPA[etapa];
    recusarPersonaInativa(alocacao?.persona_id, padrao, nomeDaEtapa(etapa), personaExiste);
    if (!foiEscolhida(alocacao)) return [];
    return [
      {
        etapa,
        persona_id: alocacao.persona_id ?? padrao,
        ...(alocacao.effort && { effort: alocacao.effort }),
        ...(alocacao.modelo && { modelo: alocacao.modelo }),
      },
    ];
  });
  recusarPersonaInativa(auditor?.persona_id, PERSONA_DESENVOLVIMENTO, "Auditor automático", personaExiste);
  if (!foiEscolhida(auditor)) return { etapas };
  return {
    etapas,
    persona_auditor_automatico: auditor.persona_id ?? PERSONA_DESENVOLVIMENTO,
    ...(auditor.effort && { effort_auditor_automatico: auditor.effort }),
    ...(auditor.modelo && { modelo_auditor_automatico: auditor.modelo }),
  };
}
