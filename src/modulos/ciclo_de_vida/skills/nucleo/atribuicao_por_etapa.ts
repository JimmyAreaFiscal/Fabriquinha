import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { CATALOGO_DE_ETAPAS, type EtapaTicket } from "../../etapas/publico.ts";

interface AtribuicaoDeSkillsDaEtapa {
  padraoGlobal: readonly string[];
  acrescimosDoProjeto: readonly string[];
  retiradasDoProjeto: readonly string[];
}

/** As skills que o catálogo de etapas declara para a etapa: obrigatórias, não saem por atribuição. */
/** @testes o catálogo e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export const skillsEmbutidasDaEtapa = (etapa: EtapaTicket): readonly string[] =>
  CATALOGO_DE_ETAPAS[etapa].capacidades.skills;

/** Recusa tirar da etapa uma skill que o catálogo de etapas declara: vale para o padrão global e para o ajuste do projeto. */
/** @testes o catálogo e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function exigirSkillRetiravelDaEtapa(etapa: EtapaTicket, nomeDaSkill: string): void {
  if (skillsEmbutidasDaEtapa(etapa).includes(nomeDaSkill)) {
    throw new ErroDeRegra(`${nomeDaSkill} é embutida e obrigatória na etapa ${etapa}`);
  }
}

/** As skills da etapa num projeto: embutidas da etapa, padrão global e acréscimos do projeto, sem as retiradas dele, sem repetir nome. */
/** @testes o catálogo e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function skillsAtribuidasNaEtapa(etapa: EtapaTicket, atribuicao: AtribuicaoDeSkillsDaEtapa): string[] {
  for (const nomeDaSkill of atribuicao.retiradasDoProjeto) exigirSkillRetiravelDaEtapa(etapa, nomeDaSkill);
  const retiradas = new Set(atribuicao.retiradasDoProjeto);
  const candidatas = [...skillsEmbutidasDaEtapa(etapa), ...atribuicao.padraoGlobal, ...atribuicao.acrescimosDoProjeto];
  return [...new Set(candidatas)].filter((nomeDaSkill) => !retiradas.has(nomeDaSkill));
}
