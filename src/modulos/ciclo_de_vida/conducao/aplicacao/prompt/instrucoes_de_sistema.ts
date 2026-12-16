import { secao } from "./secoes_do_prompt.ts";
import { type ContextoDoPrompt } from "./contexto_do_prompt.ts";

/**
 * Tudo o que entra na conversa é reenviado a cada turno; arquivo inteiro despejado cedo é o maior custo das sessões
 * (investigação de 2026-11-04 sobre as sessões do pi).
 */
const SECAO_LEITURA_ECONOMICA = secao(
  "Leitura e edição",
  [
    "Tudo o que entra na conversa é reenviado a cada turno: leia só o que vai usar.",
    "",
    "- Localize com `grep -n` antes de abrir um arquivo e abra só a faixa que interessa, com `read` e `offset`/`limit`.",
    "- Não despeje arquivos inteiros, nem vários de uma vez, com `cat`, `sed -n` ou `head`.",
    "- Altere arquivos com `edit` e crie com `write`; não use heredoc, `python` ou `sed -i` para editar código.",
    "- Para explorar várias partes do código, delegue ao subagente `Explore` e traga só a conclusão.",
  ].join("\n"),
);

/**
 * Kill por padrão de nome (`pkill -f "node ..."`) já derrubou duas vezes o serviço da Fabriquinha, que também é node, e
 * falhou os tickets de todas as demandas em andamento (o último em 2026-11-08). No sandbox, o mesmo padrão ainda pega o
 * próprio agente.
 */
const SECAO_ENCERRAR_PROCESSOS = secao(
  "Encerrar processos",
  [
    "Nunca use `pkill`, `killall`, `pgrep -f` nem qualquer kill por padrão de nome: o padrão pega processos que você não iniciou, como o do próprio agente no sandbox, e derruba a demanda.",
    "Para encerrar um processo que você iniciou, guarde o PID (`$!`) e use `kill <PID>`, ou rode o comando com `timeout`.",
  ].join("\n"),
);

const SECAO_LEMBRAR_DE_EXPERIENCIAS = secao(
  "Lembrar de experiências anteriores",
  'Antes de decidir como agir numa situação nova, consulte o que você já viveu com `fabriquinha memoria lembrar --situacao "<a situação em poucas palavras>"`. A saída traz até 5 fatos parecidos, cada um com id, fato, resultado e conclusão; lista vazia quer dizer que não há experiência parecida.',
);

/** As seções iguais em todo ticket, que o harness entrega no prompt de sistema (`--append-system-prompt`) e não no prompt do ticket. */
export const instrucoesDeSistemaDoTicket = ({ persona }: ContextoDoPrompt): string =>
  [SECAO_LEITURA_ECONOMICA, SECAO_ENCERRAR_PROCESSOS, ...(persona ? [SECAO_LEMBRAR_DE_EXPERIENCIAS] : [])].join("\n");
