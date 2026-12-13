/**
 * A faxina das demandas terminais (`concluida`, `cancelada` ou `arquivada`): uma varredura idempotente que, para cada
 * demanda sem o passo registrado, o executa e o registra. Os passos são `saida_removida`, que apaga a `saida/` das
 * execuções das sessões da demanda, e `log_e_prompt_comprimidos`, que comprime o `log` e o `prompt.md` delas e os logs
 * de operação da demanda. A pasta `arquivos/` e os `.json` de operação não são tocados.
 */
import type { DatabaseSync } from "node:sqlite";
import { demandasSemOPassoDaFaxina, registrarPassoDaFaxina } from "../../despacho/publico.ts";
import { demandasNosEstados, type EstadoDemanda } from "../../processo/publico.ts";
import {
  comprimirLogsEPromptsDasExecucoes,
  removerSaidasDasExecucoes,
  type SessoesDeAgente,
} from "../../../sessoes/publico.ts";
import { raizDo } from "../../../../shared/armazenamento/banco.ts";
import { comprimirArquivo } from "../../../../shared/armazenamento/texto_comprimido.ts";
import { logsDeOperacaoDaDemanda } from "../../../../shared/infra/registro.ts";
import type { Relogio } from "../../../../shared/nucleo/relogio.ts";

const ESTADOS_TERMINAIS: readonly EstadoDemanda[] = ["concluida", "cancelada", "arquivada"];

interface PassoDaFaxina {
  nome: string;
  executar(raiz: string, demanda: string, idsDasExecucoes: readonly string[]): Promise<number>;
}

const PASSOS: readonly PassoDaFaxina[] = [
  { nome: "saida_removida", executar: (raiz, _demanda, ids) => removerSaidasDasExecucoes(raiz, ids) },
  {
    nome: "log_e_prompt_comprimidos",
    async executar(raiz, demanda, ids) {
      const bytesDasExecucoes = await comprimirLogsEPromptsDasExecucoes(raiz, ids);
      return logsDeOperacaoDaDemanda(raiz, demanda).reduce(
        (soma, log) => soma + comprimirArquivo(log),
        bytesDasExecucoes,
      );
    },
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
  const comExecucaoAberta = new Set(sessoes.listar({ demandas: pendentes, abertas: true }).map((s) => s.demanda_id));
  const sessoesPorDemanda = Object.groupBy(sessoes.listar({ demandas: pendentes }), (sessao) => sessao.demanda_id);
  const raiz = raizDo(banco);
  for (const demanda of pendentes.filter((id) => !comExecucaoAberta.has(id))) {
    const idsDasExecucoes = (sessoesPorDemanda[demanda] ?? []).flatMap((sessao) => sessao.execucoes.map((e) => e.id));
    let limpa = true;
    for (const { passo, pendentes: daqueleParaFazer } of demandasPorPasso) {
      if (!daqueleParaFazer.has(demanda)) continue;
      try {
        const bytes = await passo.executar(raiz, demanda, idsDasExecucoes);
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
