import { join } from "node:path";

/** O que a entrega da memória ou das skills deixa para o agente: o nome do que foi entregue. */
export interface ItemEntregue {
  nome: string;
}

/**
 * O contrato de entrega da sessão ao agente, por nome e sem a sintaxe do harness: as ferramentas da allowlist, as
 * extensões do pacote do pi que só esta sessão usa e as skills entregues, cada uma na pasta que `pastaDaSkillEntregue`
 * indica. As proteções sobem sempre, sem entrar em `extensoes`. Quem traduz para a linha de comando é o adapter do harness.
 */
export interface EntregaDaSessao {
  ferramentas: readonly string[];
  extensoes: readonly string[];
  skills: readonly string[];
}

/** A pasta em que a entrega copia a skill `nome` dentro da pasta `dir` da execução. */
export const pastaDaSkillEntregue = (dir: string, nome: string): string => join(dir, "skills", nome);
