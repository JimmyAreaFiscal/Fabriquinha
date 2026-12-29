/**
 * A persona do agente (MELHORIAS §9, Personas): quem escreve, revisa ou encerra, com o autor Git, o prompt base, o
 * modelo e o effort. Modelo, effort e prompt base não a definem: trocá-los mantém a mesma persona, e cada troca vira uma
 * linha do histórico dela. Fonte única: o schema gera o tipo e valida em runtime (D2).
 */
import { z } from "zod";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { Id } from "../../../../shared/nucleo/primitivos.ts";
import { Effort, Modelo } from "../../modelos/publico.ts";

const AutorGit = z.object({
  nome: z.string().trim().min(1).max(100),
  email: z.email("e-mail do autor Git inválido, use o formato nome@dominio"),
});

const CamposAlteraveis = {
  papel: z.string().trim().min(1).max(200),
  autor_git: AutorGit,
  prompt_base: z.string().trim().min(1).max(10_000),
  modelo: Modelo,
  effort: Effort,
};

/** A persona a cadastrar: o nome é único e fica como foi cadastrado. */
export const NovaPersona = z.object({ nome: z.string().trim().min(1).max(100), ...CamposAlteraveis });
export const Persona = NovaPersona.extend({ id: Id, deletada_em: z.string().optional() });
/** As trocas de uma persona que já existe: só os campos enviados mudam, e o nome não está entre eles. */
export const AlteracaoDaPersona = z.object(CamposAlteraveis).partial().strict();

export type NovaPersona = z.infer<typeof NovaPersona>;
export type Persona = z.infer<typeof Persona>;
export type AlteracaoDaPersona = z.infer<typeof AlteracaoDaPersona>;

type CampoAlterado = keyof typeof CamposAlteraveis;

/** Um campo trocado, com o texto do valor anterior e do novo, como o histórico da persona o guarda. */
export interface DiferencaDoCampo {
  campo: CampoAlterado;
  valor_anterior: string;
  valor_novo: string;
}

const textoDoCampo: Record<CampoAlterado, (persona: NovaPersona) => string> = {
  papel: (persona) => persona.papel,
  autor_git: ({ autor_git }) => `${autor_git.nome} <${autor_git.email}>`,
  prompt_base: (persona) => persona.prompt_base,
  modelo: ({ modelo }) => `${modelo.provedor}/${modelo.nome}`,
  effort: (persona) => persona.effort,
};

/** Os campos que a `alteracao` realmente muda na persona `atual`: o campo enviado com o mesmo valor não conta. */
export function diferencasDaAlteracao(atual: Persona, alteracao: AlteracaoDaPersona): DiferencaDoCampo[] {
  const alterada = { ...atual, ...alteracao };
  return (Object.keys(textoDoCampo) as CampoAlterado[])
    .map((campo) => ({
      campo,
      valor_anterior: textoDoCampo[campo](atual),
      valor_novo: textoDoCampo[campo](alterada),
    }))
    .filter(({ valor_anterior, valor_novo }) => valor_anterior !== valor_novo);
}

const semDiferencaDeCaixa = (nome: string): string => nome.toLocaleLowerCase("pt-BR");

/** Recusa o `nome` que já é de uma das personas `existentes`, deletadas inclusive, sem distinguir maiúsculas de minúsculas. */
export function recusarNomeRepetido(nome: string, existentes: readonly Pick<Persona, "nome" | "deletada_em">[]): void {
  const repetida = existentes.find((persona) => semDiferencaDeCaixa(persona.nome) === semDiferencaDeCaixa(nome));
  if (repetida === undefined) return;
  if (repetida.deletada_em !== undefined) {
    throw new ErroDeRegra(`o nome ${nome} é de uma persona deletada`, "restaure essa persona ou escolha outro nome");
  }
  throw new ErroDeRegra(`já existe a persona ${nome}: o nome repetido não é aceito`, "escolha outro nome para ela");
}
