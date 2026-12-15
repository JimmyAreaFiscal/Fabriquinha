import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { existe } from "../../../../../shared/nucleo/erros.ts";
import {
  entregarMemoriaDaPersona,
  FERRAMENTAS_DE_LEITURA_E_EDICAO,
  type ExecucaoAberta,
  type ExecucaoDoReprocessamento,
  type Persona,
  type PreparoDoLancamento,
  reprocessarMemoriasDaDemanda,
} from "../../../../sessoes/publico.ts";
import type { Endereco } from "../../../etapas/publico.ts";
import { carregarDemanda } from "../../../processo/publico.ts";
import type { DepsDaConducao } from "../conducao_de_etapa/conducao_de_etapa.ts";
import { limitesDasSessoes } from "../limites_das_sessoes.ts";
import { falhaDaTentativaDaExecucao } from "../politica_dos_agentes/condutor.ts";
import type { ProjetoConduzido } from "../projetos_cadastrados.ts";
import { montarDemandaParaAMemoria } from "./dados_da_demanda_para_a_memoria.ts";

const promptDoReprocessamento = (
  persona: Persona,
  demandaId: string,
  pastaDaMemoria: string,
  arquivoDaDemanda: string,
): string =>
  [
    persona.prompt_base,
    `A demanda ${demandaId} acaba de ser integrada. Reflita sobre o seu trabalho nela e atualize a sua memória, na pasta ${pastaDaMemoria}: ela traz o \`memoria.md\` e o \`pendentes.md\`, com as entradas que ainda não entraram na memória. Os dados da demanda sobre o seu trabalho (tickets, tentativas, motivos de reprovação, duração e tokens das suas execuções) estão em ${arquivoDaDemanda}.`,
    "- Edite o `memoria.md` item a item: acrescente, ajuste ou remova itens. Nunca reescreva o arquivo inteiro.",
    "- Cada item é uma regra acionável numa linha, no formato `- [E|S|A n] Regra. Porquê: … Origem: I-x, I-y. Ajudou: n · Atrapalhou: n`. O id usa E nos erros a evitar, S nas estratégias que funcionaram e A nos atalhos e eficiência, com n sequencial dentro da seção.",
    "- Atualize os contadores: some 1 em Ajudou quando o item se confirmou na demanda e 1 em Atrapalhou quando ele falhou ou levou ao erro; acrescente a demanda em Origem.",
    "- Cada entrada `feedback` é uma instrução do usuário sobre um artefato seu: estruture-a em um item, com regra, porquê e como aplicar.",
    "- Incorpore o que as entradas pendentes e o `demanda.md` ensinam; junte as duplicatas, resolva as contradições e remova o que ficou obsoleto. Se nada mudou, deixe o `memoria.md` como está.",
    "- Mantenha as três seções do `memoria.md`: `## Erros a evitar`, `## Estratégias que funcionaram` e `## Atalhos e eficiência`.",
    "- Edite direto na pasta e não mexa em nada fora dela. O `pendentes.md` não faz parte da memória: pode deixá-lo.",
  ].join("\n\n");

/** O pedido da execução autônoma da persona, no contexto do ticket do encerramento, sem worktree do projeto. */
async function executarAPersonaSobreAMemoria(
  deps: DepsDaConducao,
  ticket: Endereco,
  projeto: ProjetoConduzido,
  persona: Persona,
): Promise<ExecucaoDoReprocessamento> {
  const { banco, sessoes, ambientes, relogio } = deps;
  const ticketId = existe(ticket.ticket_id, `${ticket.toString()} não é um ticket`, "use I-n.Tm, como I-206.T3");
  const preparar = ({ dir, sessao }: ExecucaoAberta): Promise<PreparoDoLancamento> => {
    for (const subpasta of ["saida", "vazio"]) mkdirSync(join(dir, subpasta), { recursive: true });
    entregarMemoriaDaPersona(banco, persona.id, dir, true);
    const arquivoDaDemanda = join(dir, "demanda.md");
    writeFileSync(
      arquivoDaDemanda,
      montarDemandaParaAMemoria(
        {
          agregado: carregarDemanda(banco, ticket.demanda_id),
          ...sessoes.metricas({ demandas: [ticket.demanda_id], periodo: {} }),
        },
        persona.id,
        ticketId,
      ),
    );
    const ambiente = ambientes.ambienteDo();
    ambiente.abrigarProcesso(dir, sessao.id);
    return Promise.resolve({
      lancamento: {
        tipo: "ticket",
        raiz: raizDo(banco),
        sessao: sessao.id,
        dir,
        skills: [],
        ferramentas: FERRAMENTAS_DE_LEITURA_E_EDICAO,
        modelo: persona.modelo,
        effort: persona.effort,
        modo: "autonomo",
        repositorio: projeto.raiz_git,
      },
      cwd: dir,
      ambiente,
      prompt: promptDoReprocessamento(
        persona,
        ticket.demanda_id,
        ambiente.caminhoNoAmbiente(join(dir, "memoria")),
        ambiente.caminhoNoAmbiente(arquivoDaDemanda),
      ),
    });
  };
  const lancada = sessoes.lancar({
    contexto: { demanda_id: ticket.demanda_id, ticket_id: ticketId },
    modo: "autonomo",
    sessaoNova: true,
    configuracao_agente: { modelo: persona.modelo, effort: persona.effort },
    persona_id: persona.id,
    limiteMin: deps.limiteMin ?? limitesDasSessoes().timeoutMin(banco),
    relogio,
    aoAbrir: () => undefined,
    preparar,
    aoEncerrar: () => Promise.resolve(),
  });
  const falha = await lancada.fim;
  return falha === undefined
    ? { execucao_id: lancada.execucao.id, pastaDaMemoria: join(lancada.dir, "memoria") }
    : { execucao_id: lancada.execucao.id, falha: falhaDaTentativaDaExecucao(falha).motivo };
}

/**
 * Reprocessa a memória de cada persona que atuou na demanda do `ticket` do encerramento, com ou sem
 * entradas pendentes, cada uma numa execução autônoma dela; o resultado e a falha de cada uma ficam gravados pelo reprocessamento.
 */
export function reprocessarMemoriaDasPersonasDaDemanda(
  deps: DepsDaConducao,
  ticket: Endereco,
  projeto: ProjetoConduzido,
): Promise<void> {
  const { banco, sessoes, relogio } = deps;
  const personasQueAtuaram = sessoes
    .listar({ demandas: [ticket.demanda_id] })
    .flatMap(({ execucoes }) => execucoes.map(({ persona_id }) => persona_id))
    .filter((personaId) => personaId !== undefined);
  return reprocessarMemoriasDaDemanda(banco, {
    demanda_id: ticket.demanda_id,
    personasQueAtuaram,
    relogio,
    executar: (persona) => executarAPersonaSobreAMemoria(deps, ticket, projeto, persona),
  });
}
