/**
 * A faxina das demandas terminais (`concluida`, `cancelada` ou `arquivada`): uma varredura idempotente que, para cada
 * demanda sem o passo `saida_removida` registrado, apaga a `saida/` das execuções das sessões dela e registra o passo.
 * A pasta `arquivos/`, o `prompt.md` e o `log` das execuções não são tocados.
 */
import type { DatabaseSync } from "node:sqlite";
import { demandasSemOPassoDaFaxina, registrarPassoDaFaxina } from "../../despacho/publico.ts";
import { demandasNosEstados, type EstadoDemanda } from "../../processo/publico.ts";
import { removerSaidasDasExecucoes, type SessoesDeAgente } from "../../../sessoes/publico.ts";
import { raizDo } from "../../../../shared/armazenamento/banco.ts";
import type { Relogio } from "../../../../shared/nucleo/relogio.ts";

const PASSO_SAIDA_REMOVIDA = "saida_removida";
const ESTADOS_TERMINAIS: readonly EstadoDemanda[] = ["concluida", "cancelada", "arquivada"];

interface ResultadoDaFaxina {
  demandasLimpas: string[];
  bytesLiberados: number;
}

/**
 * Uma rodada da faxina. A demanda com execução ainda aberta fica para a rodada seguinte, e a que falha ao apagar vai ao
 * `registrarNoLog` com o caminho, sem registrar o passo e sem parar as outras. Só as demandas realmente limpas somam
 * ao resultado, que a rodada também escreve no log quando não é vazio.
 */
export async function faxinaDasDemandasTerminais(
  banco: DatabaseSync,
  sessoes: SessoesDeAgente,
  relogio: Relogio,
  registrarNoLog: (texto: string) => void,
): Promise<ResultadoDaFaxina> {
  const pendentes = demandasSemOPassoDaFaxina(
    banco,
    PASSO_SAIDA_REMOVIDA,
    demandasNosEstados(banco, ESTADOS_TERMINAIS),
  );
  const resultado: ResultadoDaFaxina = { demandasLimpas: [], bytesLiberados: 0 };
  if (pendentes.length === 0) return resultado;
  const comExecucaoAberta = new Set(sessoes.listar({ demandas: pendentes, abertas: true }).map((s) => s.demanda_id));
  const sessoesPorDemanda = Object.groupBy(sessoes.listar({ demandas: pendentes }), (sessao) => sessao.demanda_id);
  const raiz = raizDo(banco);
  for (const demanda of pendentes.filter((id) => !comExecucaoAberta.has(id))) {
    try {
      const idsDasExecucoes = (sessoesPorDemanda[demanda] ?? []).flatMap((sessao) => sessao.execucoes.map((e) => e.id));
      const bytes = await removerSaidasDasExecucoes(raiz, idsDasExecucoes);
      registrarPassoDaFaxina(banco, demanda, PASSO_SAIDA_REMOVIDA, relogio.agora());
      resultado.demandasLimpas.push(demanda);
      resultado.bytesLiberados += bytes;
    } catch (erro) {
      registrarNoLog(`faxina das demandas terminais: a ${demanda} não foi limpa: ${String(erro)}`);
    }
  }
  if (resultado.demandasLimpas.length > 0) {
    registrarNoLog(
      `faxina das demandas terminais: ${String(resultado.demandasLimpas.length)} demandas limpas ` +
        `(${resultado.demandasLimpas.join(", ")}), ${String(resultado.bytesLiberados)} bytes liberados`,
    );
  }
  return resultado;
}
