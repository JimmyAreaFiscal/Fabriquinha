import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { existe } from "../../../../../shared/nucleo/erros.ts";
import {
  entregarMemoriaDaPersona,
  type ExecucaoAberta,
  type ExecucaoDoReprocessamento,
  type Persona,
  type PreparoDoLancamento,
  reprocessarMemoriasDaDemanda,
} from "../../../../sessoes/publico.ts";
import { CATALOGO_DE_ETAPAS, type Endereco } from "../../../etapas/publico.ts";
import type { DepsDaConducao } from "../conducao_de_etapa/conducao_de_etapa.ts";
import { limitesDasSessoes } from "../limites_das_sessoes.ts";
import { falhaDaTentativaDaExecucao } from "../politica_dos_agentes/condutor.ts";
import type { ProjetoConduzido } from "../projetos_cadastrados.ts";

const promptDoReprocessamento = (persona: Persona, demandaId: string, pastaDaMemoria: string): string =>
  [
    persona.prompt_base,
    `A demanda ${demandaId} acaba de ser integrada. Reprocesse a sua memória, na pasta ${pastaDaMemoria}: ela traz um arquivo markdown por tema e o \`pendentes.md\`, com as entradas que ainda não entraram na memória.`,
    "- Incorpore ao arquivo do tema certo o que as entradas pendentes ensinam; crie arquivos de tema novos quando precisar.",
    "- Cada entrada `feedback` é uma instrução do usuário sobre um artefato seu: estruture-a, no arquivo do tema certo, em regra, porquê e como aplicar.",
    "- Junte as duplicatas, resolva as contradições e apague o que ficou obsoleto.",
    "- O nome de cada arquivo usa só letras minúsculas, dígitos e hífen, terminado em .md (por exemplo, testes.md); qualquer outro nome falha o reprocessamento e nada é gravado.",
    "- Edite, crie e apague os arquivos direto na pasta. Não crie subpastas nem mexa em nada fora dela. O `pendentes.md` não faz parte da memória: pode deixá-lo.",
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
    entregarMemoriaDaPersona(banco, persona.id, dir);
    const ambiente = ambientes.ambienteDo();
    ambiente.abrigarProcesso(dir, sessao.id);
    return Promise.resolve({
      lancamento: {
        tipo: "ticket",
        raiz: raizDo(banco),
        sessao: sessao.id,
        dir,
        skills: [],
        ferramentas: CATALOGO_DE_ETAPAS.encerrar_demanda.capacidades.ferramentas,
        modelo: persona.modelo,
        effort: persona.effort,
        modo: "autonomo",
        repositorio: projeto.raiz_git,
      },
      cwd: dir,
      ambiente,
      prompt: promptDoReprocessamento(persona, ticket.demanda_id, ambiente.caminhoNoAmbiente(join(dir, "memoria"))),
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
 * Reprocessa a memória de cada persona que atuou na demanda do `ticket` do encerramento e tem entradas pendentes, cada
 * uma numa execução autônoma dela; o resultado e a falha de cada uma ficam gravados pelo reprocessamento.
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
