/**
 * Extensão `uso_dos_subagentes` do pacote `pi-fabriquinha`: cada subagente roda numa sessão própria do pi, e o gasto dele
 * não aparece na sessão do agente que o chamou. A `pi-subagents` avisa cada resposta de modelo dos subagentes, inclusive
 * dos aninhados, uma única vez; a extensão a grava como uma entrada `usage` da sessão principal, de onde a Fabriquinha
 * lê o Uso. Não importa o pacote do pi.
 */

/** O aviso `subagents:usage` da `pi-subagents`: `model` é `provedor/modelo` e falta enquanto o subagente não o informa. */
interface UsoDoSubagente {
  type: string;
  model?: string;
  usage: object;
}

/** O pedaço da API de extensões do pi que a extensão usa. */
interface Pi {
  events: { on(evento: "subagents:usage", tratador: (uso: UsoDoSubagente) => void): void };
  appendUsage(registro: { kind: string; provider: string; model: string; usage: object; note: string }): void;
}

const MODELO_DESCONHECIDO = "desconhecido/desconhecido";

export default function usoDosSubagentes(pi: Pi): void {
  pi.events.on("subagents:usage", ({ type, model = MODELO_DESCONHECIDO, usage }) => {
    const [provedor = "", ...nomeDoModelo] = model.split("/");
    pi.appendUsage({ kind: "subagent", provider: provedor, model: nomeDoModelo.join("/"), usage, note: type });
  });
}
