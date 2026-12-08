import { ErroDeOrigemDeSkillInacessivel, ErroDeRegra, mensagem } from "../../../../shared/nucleo/erros.ts";

/** De onde a skill vem: `embutida` é a do `pacote-pi/skills`; as demais são instaladas no catálogo. */
type OrigemDaSkill =
  | { tipo: "embutida" }
  | { tipo: "git"; url: string; ref: string; caminho: string }
  | { tipo: "pasta"; caminho: string }
  | { tipo: "conteudo" };

/** @testes o catálogo e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export interface Skill {
  nome: string;
  descricao: string;
  origem: OrigemDaSkill;
}

interface CabecalhoDoSkillMd {
  name: string;
  description: string;
}

const CABECALHO_DO_SKILL_MD = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const NOME_VALIDO_DE_SKILL = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TAMANHO_MAXIMO_DO_NOME_DE_SKILL = 64;
const VALOR_ENTRE_ASPAS = /^(["'])(.*)\1$/;

function valorDoCabecalho(cabecalho: string, chave: "name" | "description"): string {
  const valor = new RegExp(`^${chave}:[ \\t]*(.*?)[ \\t]*$`, "m").exec(cabecalho)?.[1] ?? "";
  return valor.replace(VALOR_ENTRE_ASPAS, "$2").trim();
}

/** O `name` e a `description` do cabeçalho do `SKILL.md`; sem um dos dois, ErroDeRegra com "SKILL.md sem name" ou "SKILL.md sem description"; `name` fora de minúsculas, dígitos e hífens (até 64 caracteres) vira "SKILL.md com name inválido: <name>". */
/** @testes o catálogo e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function lerCabecalhoDoSkillMd(conteudo: string): CabecalhoDoSkillMd {
  const cabecalho = CABECALHO_DO_SKILL_MD.exec(conteudo)?.[1] ?? "";
  const name = valorDoCabecalho(cabecalho, "name");
  if (name === "") throw new ErroDeRegra("SKILL.md sem name");
  if (name.length > TAMANHO_MAXIMO_DO_NOME_DE_SKILL || !NOME_VALIDO_DE_SKILL.test(name)) {
    throw new ErroDeRegra(`SKILL.md com name inválido: ${name}`);
  }
  const description = valorDoCabecalho(cabecalho, "description");
  if (description === "") throw new ErroDeRegra("SKILL.md sem description");
  return { name, description };
}

/** Como a origem aparece no motivo de uma falha: a URL do Git, o caminho da pasta ou o nome do tipo. */
/** @testes o catálogo e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function descreverOrigemDaSkill(origem: OrigemDaSkill): string {
  if (origem.tipo === "git") return origem.url;
  if (origem.tipo === "pasta") return origem.caminho;
  return origem.tipo === "embutida" ? "embutida" : "conteúdo salvo";
}

/** A origem da skill não pôde ser lida (Git ou pasta inacessível, `SKILL.md` inválido): a execução falha como infraestrutura, sem lançar o pi. */
/** @testes o catálogo e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export class ErroDeSkillInacessivel extends ErroDeOrigemDeSkillInacessivel {
  override name = "ErroDeSkillInacessivel";
  readonly nomeDaSkill: string;
  readonly origem: OrigemDaSkill;
  readonly causa: unknown;
  constructor(nomeDaSkill: string, origem: OrigemDaSkill, causa: unknown) {
    super(`skill ${nomeDaSkill} inacessível (${descreverOrigemDaSkill(origem)}): ${mensagem(causa)}`);
    this.nomeDaSkill = nomeDaSkill;
    this.origem = origem;
    this.causa = causa;
  }
}
