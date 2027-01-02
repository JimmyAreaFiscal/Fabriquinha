/** A persona como dona da conversa com ela: Sessões guarda um dono opaco, e aqui ele vira a persona. */
import type { DonoDaSessao, ResumoDaSessao, SessoesDeAgente } from "../../../../sessoes/publico.ts";

const TIPO_DO_DONO_PERSONA = "persona";

/** A persona como o dono que Sessões guarda. */
export const donoDaConversa = (personaId: number): DonoDaSessao => ({
  tipo: TIPO_DO_DONO_PERSONA,
  id: String(personaId),
});

/** A persona do dono, ou `undefined` se a sessão é de outro tipo de dono. */
export const personaDoDono = ({ tipo, id }: DonoDaSessao): number | undefined =>
  tipo === TIPO_DO_DONO_PERSONA ? Number(id) : undefined;

/** O resumo da conversa com a persona, com ela no lugar do dono. */
type ResumoDaConversa = Omit<ResumoDaSessao, "dono"> & { persona_id: number };

/** A sessão `id`, se é uma conversa com a persona; `undefined` se não é. */
export function conversaComPersona(sessoes: Pick<SessoesDeAgente, "listar">, id: string): ResumoDaConversa | undefined {
  const [resumo] = sessoes.listar({ sessoes: [id], donos: { tipo: TIPO_DO_DONO_PERSONA } });
  if (!resumo) return undefined;
  const { dono, ...conversa } = resumo;
  return { ...conversa, persona_id: Number(dono.id) };
}
