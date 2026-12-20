/**
 * A alocação das personas de cada etapa do projeto: a persona e a sobreposição de effort passam entre o formato do
 * formulário e o cadastro, e as recusas (etapa que não lança agente, persona inexistente) são daqui.
 */
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import type { EtapaTicket } from "../../../ciclo_de_vida/publico.ts";
import {
  ETAPAS_COM_AGENTE,
  PERSONA_DESENVOLVIMENTO,
  PERSONA_PADRAO_DA_ETAPA,
  type Projeto,
} from "../nucleo/projeto.ts";

type Effort = NonNullable<Projeto["effort_auditor_automatico"]>;
type Modelo = NonNullable<Projeto["modelo_auditor_automatico"]>;

/** A conferência de que a persona `id` existe, que a composição entrega: a persona é de Sessões, e não de Demandas. */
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

const recusarPersonaInexistente = (id: number, personaExiste: ConferirPersonaExistente): void => {
  if (!personaExiste(id)) throw new ErroDeRegra(`a persona ${String(id)} não existe`, "escolha uma persona cadastrada");
};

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
 * projeto completa com as personas padrão. Recusa a etapa sem agente e a persona inexistente antes de qualquer gravação.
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
    if (!foiEscolhida(alocacao)) return [];
    const persona_id = alocacao.persona_id ?? PERSONA_PADRAO_DA_ETAPA[etapa];
    recusarPersonaInexistente(persona_id, personaExiste);
    return [
      {
        etapa,
        persona_id,
        ...(alocacao.effort && { effort: alocacao.effort }),
        ...(alocacao.modelo && { modelo: alocacao.modelo }),
      },
    ];
  });
  if (!foiEscolhida(auditor)) return { etapas };
  const persona_auditor_automatico = auditor.persona_id ?? PERSONA_DESENVOLVIMENTO;
  recusarPersonaInexistente(persona_auditor_automatico, personaExiste);
  return {
    etapas,
    persona_auditor_automatico,
    ...(auditor.effort && { effort_auditor_automatico: auditor.effort }),
    ...(auditor.modelo && { modelo_auditor_automatico: auditor.modelo }),
  };
}
