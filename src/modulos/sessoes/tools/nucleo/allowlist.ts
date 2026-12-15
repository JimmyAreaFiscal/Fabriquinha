import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";

/** Recusa a allowlist de ferramentas com algum nome vazio: o agente não saberia qual ferramenta liberar. */
export function exigirNomesDeFerramentasPreenchidos(ferramentas: readonly string[]): void {
  if (ferramentas.some((nome) => nome.trim() === ""))
    throw new ErroDeRegra(
      "a allowlist de ferramentas tem um nome vazio",
      "declare só nomes de ferramentas, como read ou bash",
    );
}

export const FERRAMENTAS_DE_LEITURA_E_EDICAO: readonly string[] = ["read", "bash", "edit", "write"];
export const FERRAMENTAS_DO_AGENTE: readonly string[] = [...FERRAMENTAS_DE_LEITURA_E_EDICAO, "perguntar"];
export const FERRAMENTAS_DO_AGENTE_COM_SUBAGENTES: readonly string[] = [
  ...FERRAMENTAS_DO_AGENTE,
  "Agent",
  "get_subagent_result",
];
