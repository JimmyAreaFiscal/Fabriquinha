import type { AgregadoDemanda, RetornoAoAgente, TicketDemanda } from "../../../processo/publico.ts";

/** Um anexo de evidência da demanda com o caminho da cópia na pasta da execução, que o agente lê direto; `null` se o arquivo falta no armazenamento. */
export interface AnexoNoDisco {
  nome: string;
  caminho: string | null;
  tipo: string;
  rodada_id?: number;
  ticket_id?: number;
}

/** Uma skill entregue ao pi nesta execução: o nome e a descrição que o `SKILL.md` declara. */
interface SkillNoPrompt {
  nome: string;
  descricao: string;
}

export interface ContextoDoPrompt {
  /** A persona que faz o ticket; o prompt abre com o prompt base dela, e sem prompt base não abre. */
  persona?: { nome: string; papel: string; prompt_base: string };
  /** A memória da persona entregue nesta execução: a pasta no ambiente e o índice dos arquivos; sem arquivos, sem seção. */
  memoria?: { pasta: string; indice: readonly { nome: string; primeiraLinha: string }[] };
  ag: AgregadoDemanda;
  ticket: TicketDemanda;
  projeto: { nome: string; branch_base: string };
  worktree: string;
  saida: string;
  /** Todas as skills entregues ao pi nesta execução: as da etapa, as do padrão global e as do ajuste do projeto. */
  skills: readonly SkillNoPrompt[];
  retomada?: RetornoAoAgente;
  /** Os caminhos, vistos do ambiente do agente, dos logs completos dos comandos que falharam na verificação da devolução. */
  logsDaDevolucao?: readonly string[];
  /** Os anexos das evidências da demanda: a seção da etapa dá o caminho dos que o agente precisa ler. */
  anexos: readonly AnexoNoDisco[];
  /** As perguntas respondidas na sessão de cada ticket (por `ticket_id`); a seção de revisões anteriores as lista. */
  perguntasDasRevisoesAnteriores?: ReadonlyMap<number, readonly { pergunta: string; resposta: string }[]>;
  /** O SHA do commit de cada ticket que a Fabriquinha commitou (por `ticket_id`); as revisões leem o que já foi verificado nele. */
  commitsDosTickets?: ReadonlyMap<number, string>;
}
