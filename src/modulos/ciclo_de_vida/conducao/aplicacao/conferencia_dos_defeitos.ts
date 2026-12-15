import { type EntradaDoGate } from "../../processo/publico.ts";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";

interface RevisaoQueConfereDefeitos {
  readonly revisao: string;
  readonly alvoDaReprovacao: string;
  readonly idsDosDefeitosAnteriores: readonly string[];
}

/**
 * A regra comum das revisões que reprovam com defeitos: reprovar traz os defeitos, aprovar não traz, a decisão seguinte
 * confere cada defeito da reprovação anterior e aprovar não deixa nenhum persistir.
 */
export function conferirDefeitosEConferencia(
  { resultado, defeitos, conferencia = [] }: EntradaDoGate,
  { revisao, alvoDaReprovacao, idsDosDefeitosAnteriores }: RevisaoQueConfereDefeitos,
): void {
  if (resultado === "aprovado" && defeitos !== undefined) {
    throw new ErroDeRegra("aprovar não leva --defeitos", "omita --defeitos");
  }
  if (resultado === "reprovado" && defeitos === undefined) {
    throw new ErroDeRegra(
      `reprovar ${revisao} exige --defeitos`,
      'passe --defeitos com a lista [{"id":"D-1","descricao":"...","caso_concreto":"...","criterio":"CA-1"}] (criterio é opcional)',
    );
  }
  const idsConferidos = conferencia.map(({ id }) => id);
  const desconhecidos = idsConferidos.filter((id) => !idsDosDefeitosAnteriores.includes(id));
  if (desconhecidos.length > 0) {
    throw new ErroDeRegra(
      `a conferência cita ${desconhecidos.join(", ")}, que a reprovação anterior não tem`,
      `confira só ${idsDosDefeitosAnteriores.join(", ") || "nenhum defeito"}`,
    );
  }
  const naoConferidos = idsDosDefeitosAnteriores.filter((id) => !idsConferidos.includes(id));
  if (naoConferidos.length > 0) {
    throw new ErroDeRegra(
      `a conferência não cita ${naoConferidos.join(", ")}`,
      'passe --conferencia com cada defeito anterior: [{"id":"D-1","situacao":"corrigido|persiste","como_conferido":"..."}]',
    );
  }
  const persistem = conferencia.filter(({ situacao }) => situacao === "persiste").map(({ id }) => id);
  if (resultado === "aprovado" && persistem.length > 0) {
    throw new ErroDeRegra(
      `não aprova com ${persistem.join(", ")} que persiste`,
      `reprove ${alvoDaReprovacao} com os defeitos`,
    );
  }
}
