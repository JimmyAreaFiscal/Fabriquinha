import { z } from "zod";
import { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { Instante } from "../../../../shared/nucleo/primitivos.ts";

const NomesDeSkills = z.array(z.string().min(1));
const OrigemGit = z.strictObject({
  tipo: z.literal("git"),
  url: z.string().min(1),
  ref: z.string().min(1),
  caminho: z.string().min(1),
});
const OrigemPasta = z.strictObject({ tipo: z.literal("pasta"), caminho: z.string().min(1) });

export const ConteudoDaSkill = z.strictObject({ conteudo: z.string() });
export const InstalacaoDeSkill = z.strictObject({
  origem: z.discriminatedUnion("tipo", [
    OrigemGit,
    OrigemPasta,
    z.strictObject({ tipo: z.literal("conteudo"), conteudo: z.string() }),
  ]),
});
export const SkillDoCatalogo = z.strictObject({
  nome: z.string(),
  descricao: z.string().nullable(),
  origem: z.discriminatedUnion("tipo", [
    OrigemGit,
    OrigemPasta,
    z.strictObject({ tipo: z.literal("conteudo") }),
    z.strictObject({ tipo: z.literal("embutida") }),
  ]),
  commitCongelado: z.string().nullable(),
  commit: z.string().nullable(),
  versao: z.number().int().positive().nullable(),
  sha256: z.string().nullable(),
});
export type SkillDoCatalogo = z.infer<typeof SkillDoCatalogo>;
export const CatalogoDeSkills = z.array(SkillDoCatalogo);
export const VersaoDoConteudo = z.strictObject({
  versao: z.number().int().positive(),
  conteudo: z.string(),
  sha256: z.string(),
  salva_em: Instante,
});
export type VersaoDoConteudo = z.infer<typeof VersaoDoConteudo>;
export const VersoesDoConteudo = z.array(VersaoDoConteudo);
export const AtribuicoesGlobais = z.strictObject({ etapas: z.partialRecord(EtapaTicket, NomesDeSkills) });
const AjusteDoProjeto = z.strictObject({ acrescentar: NomesDeSkills, retirar: NomesDeSkills });
export const AtribuicoesDoProjeto = z.strictObject({ etapas: z.partialRecord(EtapaTicket, AjusteDoProjeto) });
export const SkillsDoProjeto = z.strictObject({
  etapas: z.record(EtapaTicket, AjusteDoProjeto.extend({ herdadas: NomesDeSkills, efetivas: NomesDeSkills })),
});
export const SkillsDaExecucao = z.array(
  z.strictObject({
    nome: z.string(),
    origem: z.enum(["embutida", "git", "pasta", "conteudo"]),
    versao: z.string(),
  }),
);
