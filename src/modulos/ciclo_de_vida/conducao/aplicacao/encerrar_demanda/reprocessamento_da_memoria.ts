import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { existe } from "../../../../../shared/nucleo/erros.ts";
import {
  ARQUIVO_DA_MEMORIA,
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
  memoriaMd: string,
  pastaDaMemoria: string,
  arquivoDaDemanda: string,
): string =>
  [
    persona.prompt_base,
    `A demanda ${demandaId} acaba de ser integrada. Reflita sobre o seu trabalho nela e atualize a sua memória. O \`memoria.md\` atual, inteiro:\n\n${memoriaMd}`,
    `Na pasta ${pastaDaMemoria} estão o \`memoria.md\` e o \`pendentes.md\`, com as entradas que ainda não entraram na memória. Os dados da demanda sobre o seu trabalho (tickets, tentativas, motivos de reprovação, duração, tokens e conversa das suas execuções, com as chamadas de ferramenta) estão em ${arquivoDaDemanda}.`,
    "Avalie o que deu certo e o que deu errado, e o que melhorar com base no feedback do usuário e no consumo de tokens. Ignore as chamadas de ferramenta bem-sucedidas, para não sobrecarregar a memória.",
    "Use três comandos, todos de `fabriquinha memoria`:",
    '- `lembrar --situacao "<a situação em poucas palavras>"`: traz até 5 fatos parecidos que você já registrou, para não repetir o que já guardou.',
    '- `refletir --fato "<o que aconteceu>" --resultado "<o que resultou>" --conclusao "<o que concluiu>" --justificativa "<por que guardar>"`: grava um fato na sua camada de fatos.',
    '- `aprender --aprendizado "<o que aprendeu>" --justificativa "<por que entra>" --texto <caminho do memoria.md editado>`: publica o `memoria.md` editado como a versão nova da sua memória.',
    "Para atualizar o `memoria.md`: edite o arquivo da pasta item a item (acrescente, ajuste ou remova itens; nunca reescreva o arquivo inteiro) e depois rode `aprender` apontando o arquivo editado. Cada `aprender` grava uma versão, então rode um por aprendizado.",
    "- Cada item é uma regra acionável numa linha, no formato `- [E|S|A n] Regra. Porquê: … Origem: I-x`, sem contadores. O id usa E nos erros a evitar, S nas estratégias que funcionaram e A nos atalhos e eficiência, com n sequencial dentro da seção.",
    "- Mantenha as três seções do `memoria.md`: `## Erros a evitar`, `## Estratégias que funcionaram` e `## Atalhos e eficiência`.",
    "- O `memoria.md` tem no máximo 100 linhas, contando títulos e linhas em branco; acima disso o `aprender` recusa. Junte as duplicatas, resolva as contradições e remova o que ficou obsoleto.",
    "- Antes de remover um item do `memoria.md`, grave-o como fato com `refletir` (o fato, o resultado e a conclusão dele), e só então rode o `aprender` que o remove.",
    "- Cada entrada `feedback` do `pendentes.md` é uma instrução do usuário sobre um artefato seu: estruture-a em um item, com regra, porquê e como aplicar.",
    "- Se nada mudou, não rode o `aprender`. Não mexa em nada fora da pasta; o `pendentes.md` não faz parte da memória.",
  ].join("\n\n");

/**
 * As entradas da conversa com `timestamp` dentro de `[inicio, fim]` da execução, o critério do Uso (`lerUsoDoPi`);
 * a execução sem fim (duração 0) vai até o fim do arquivo. @testes recorte usado só pelo teste da montagem do demanda.md
 */
export function entradasDaJanelaDaExecucao(
  entradas: readonly unknown[],
  { inicio, duracaoMs }: { inicio: string; duracaoMs: number },
): unknown[] {
  const inicioMs = Date.parse(inicio);
  const fimMs = duracaoMs === 0 ? Infinity : inicioMs + duracaoMs;
  return entradas.filter((entrada) => {
    const instante = Date.parse(String((entrada as { timestamp?: unknown } | null)?.timestamp));
    return instante >= inicioMs && instante <= fimMs;
  });
}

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
    const memoriaMd = existe(
      entregarMemoriaDaPersona(banco, persona.id, dir, true).find(({ nome }) => nome === ARQUIVO_DA_MEMORIA),
      "a memória da persona veio sem o memoria.md",
      "confira a entrega da memória",
    ).conteudo;
    const arquivoDaDemanda = join(dir, "demanda.md");
    const metricas = sessoes.metricas({ demandas: [ticket.demanda_id], periodo: {} });
    const conversaPorExecucao = new Map(
      metricas.execucoes
        .filter((e) => e.persona_id === persona.id && e.ticket_id !== ticketId)
        .map((e) => [e.id, entradasDaJanelaDaExecucao(sessoes.conversa(e.sessao).entradas, e)]),
    );
    writeFileSync(
      arquivoDaDemanda,
      montarDemandaParaAMemoria(
        { agregado: carregarDemanda(banco, ticket.demanda_id), ...metricas, conversaPorExecucao },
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
        memoriaMd,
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
    ? { execucao_id: lancada.execucao.id }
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
