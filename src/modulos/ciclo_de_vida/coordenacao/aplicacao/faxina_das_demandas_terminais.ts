/**
 * A faxina das demandas terminais (`concluida`, `cancelada` ou `arquivada`): uma varredura idempotente que, para cada
 * demanda sem o passo registrado, o executa e o registra. Os passos são `saida_removida`, que apaga a `saida/` das
 * execuções das sessões da demanda, `log_e_prompt_comprimidos`, que comprime o `log` e o `prompt.md` delas e os logs
 * de operação da demanda, e `transcripts_compactados`, que troca as imagens base64 da conversa de cada sessão por
 * referências a `arquivos/` e comprime o transcript. Os `.json` de operação não são tocados.
 */
import type { DatabaseSync } from "node:sqlite";
import { demandasSemOPassoDaFaxina, registrarPassoDaFaxina } from "../../despacho/publico.ts";
import { demandasNosEstados, type EstadoDemanda, listarSessoesDosTickets } from "../../processo/publico.ts";
import {
  compactarConversasDasSessoes,
  comprimirLogsEPromptsDasExecucoes,
  removerSaidasDasExecucoes,
  type SessoesDeAgente,
} from "../../../sessoes/publico.ts";
import { raizDo } from "../../../../shared/armazenamento/banco.ts";
import { comprimirArquivo } from "../../../../shared/infra/texto_comprimido.ts";
import { logsDeOperacaoDaDemanda } from "../../../../shared/infra/registro.ts";
import type { Relogio } from "../../../../shared/nucleo/relogio.ts";

const ESTADOS_TERMINAIS: readonly EstadoDemanda[] = ["concluida", "cancelada", "arquivada"];

interface AlvoDaFaxina {
  banco: DatabaseSync;
  raiz: string;
  demanda: string;
  idsDasExecucoes: readonly string[];
  idsDasSessoes: readonly string[];
}

interface PassoDaFaxina {
  nome: string;
  executar(alvo: AlvoDaFaxina): Promise<number>;
}

const PASSOS: readonly PassoDaFaxina[] = [
  { nome: "saida_removida", executar: ({ raiz, idsDasExecucoes }) => removerSaidasDasExecucoes(raiz, idsDasExecucoes) },
  {
    nome: "log_e_prompt_comprimidos",
    async executar({ raiz, demanda, idsDasExecucoes }) {
      const bytesDasExecucoes = await comprimirLogsEPromptsDasExecucoes(raiz, idsDasExecucoes);
      return logsDeOperacaoDaDemanda(raiz, demanda).reduce(
        (soma, log) => soma + comprimirArquivo(log),
        bytesDasExecucoes,
      );
    },
  },
  {
    nome: "transcripts_compactados",
    executar: ({ banco, idsDasSessoes }) => Promise.resolve(compactarConversasDasSessoes(banco, idsDasSessoes)),
  },
];

interface ResultadoDaFaxina {
  demandasLimpas: string[];
  bytesLiberados: number;
}

/**
 * Uma rodada da faxina. A demanda com execução ainda aberta fica para a rodada seguinte, e o passo que falha vai ao
 * `registrarNoLog` com o caminho, sem registrar o passo e sem parar os outros passos nem as outras demandas. Só as
 * demandas com todos os passos pendentes feitos somam ao resultado, que a rodada também escreve no log quando não é
 * vazio.
 */
export async function faxinaDasDemandasTerminais(
  banco: DatabaseSync,
  sessoes: SessoesDeAgente,
  relogio: Relogio,
  registrarNoLog: (texto: string) => void,
): Promise<ResultadoDaFaxina> {
  const terminais = demandasNosEstados(banco, ESTADOS_TERMINAIS);
  const demandasPorPasso = PASSOS.map((passo) => ({
    passo,
    pendentes: new Set(demandasSemOPassoDaFaxina(banco, passo.nome, terminais)),
  }));
  const pendentes = terminais.filter((id) => demandasPorPasso.some((p) => p.pendentes.has(id)));
  const resultado: ResultadoDaFaxina = { demandasLimpas: [], bytesLiberados: 0 };
  if (pendentes.length === 0) return resultado;
  const comExecucaoAberta = new Set(
    listarSessoesDosTickets(sessoes, { demandas: pendentes, abertas: true }).map((s) => s.demanda_id),
  );
  const sessoesPorDemanda = Object.groupBy(
    listarSessoesDosTickets(sessoes, { demandas: pendentes }),
    (sessao) => sessao.demanda_id,
  );
  const raiz = raizDo(banco);
  for (const demanda of pendentes.filter((id) => !comExecucaoAberta.has(id))) {
    const sessoesDaDemanda = sessoesPorDemanda[demanda] ?? [];
    const alvo = {
      banco,
      raiz,
      demanda,
      idsDasExecucoes: sessoesDaDemanda.flatMap((sessao) => sessao.execucoes.map((e) => e.id)),
      idsDasSessoes: sessoesDaDemanda.map((sessao) => sessao.id),
    };
    let limpa = true;
    for (const { passo, pendentes: daqueleParaFazer } of demandasPorPasso) {
      if (!daqueleParaFazer.has(demanda)) continue;
      try {
        const bytes = await passo.executar(alvo);
        resultado.bytesLiberados += bytes;
        registrarPassoDaFaxina(banco, demanda, passo.nome, relogio.agora());
      } catch (erro) {
        limpa = false;
        registrarNoLog(`faxina das demandas terminais: a ${demanda} não foi limpa: ${String(erro)}`);
      }
    }
    if (limpa) resultado.demandasLimpas.push(demanda);
  }
  if (resultado.demandasLimpas.length > 0) {
    registrarNoLog(
      `faxina das demandas terminais: ${String(resultado.demandasLimpas.length)} demandas limpas ` +
        `(${resultado.demandasLimpas.join(", ")}), ${String(resultado.bytesLiberados)} bytes liberados`,
    );
  }
  return resultado;
}
