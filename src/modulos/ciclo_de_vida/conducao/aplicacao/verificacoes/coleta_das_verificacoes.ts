import type { Ambiente } from "../../../../ambiente/publico.ts";
import type { ProjetoAVerificar } from "../../nucleo/verificacoes/projeto_a_verificar.ts";
import { VerificacaoDeFitness } from "../../infra/verificacoes/tipos_de_verificacao/fitness.ts";
import {
  arquivosAlterados,
  type OpcoesSonar,
  VerificacaoSonar,
} from "../../infra/verificacoes/tipos_de_verificacao/sonar.ts";
import { VerificacaoDeTestes } from "../../infra/verificacoes/tipos_de_verificacao/testes.ts";
import { montarVerificacoesDaEtapa, type RegistroDaVerificacao } from "../../infra/verificacoes/verificacao.ts";
import type { EtapaTicket } from "../../../etapas/publico.ts";

interface EntradaVerificacoes {
  /** A Etapa que verifica o código depois do agente; as verificações são as que ela declara. */
  etapa: EtapaTicket;
  /** O Ambiente do ciclo do Espaço, onde os comandos configurados rodam. */
  ambiente: Ambiente;
  projeto: ProjetoAVerificar;
  /** A rodada está marcada com e2e. */
  e2e: boolean;
  /** Espera a vez do e2e do projeto, roda o trabalho e libera a vez. */
  ocuparVezDoE2E: <T>(trabalho: () => Promise<T>) => Promise<T>;
  worktree: string;
  /** O git na worktree, no Ambiente do Espaço: dele saem os arquivos alterados. */
  lerGitDoEspaco: (...argumentos: string[]) => Promise<string>;
  opcoes?: OpcoesSonar;
}

/**
 * Roda as três verificações, sempre, e as devolve na ordem do catálogo. O Sonar lê o lcov dos testes das linguagens:
 * começa assim que eles terminam e roda junto com o E2E e as fitness functions, que seguem em série como antes. Se uma
 * falhar, espera a outra terminar antes de subir o erro, para não deixar comando rodando na worktree.
 */
export async function coletarVerificacoes(entrada: EntradaVerificacoes): Promise<RegistroDaVerificacao[]> {
  const { etapa, ambiente, projeto, e2e, ocuparVezDoE2E, worktree, opcoes } = entrada;
  const arquivos = await arquivosAlterados(entrada.lerGitDoEspaco);
  const contexto = { ambiente, worktree, limiteMs: opcoes?.limiteMs };
  let sonarEmAndamento: Promise<RegistroDaVerificacao> | undefined;
  const iniciarSonar = () => (sonarEmAndamento ??= sonar.coletar(contexto));
  const { testes, fitness, sonar } = montarVerificacoesDaEtapa(etapa, {
    testes: () =>
      new VerificacaoDeTestes({
        projeto,
        e2e,
        arquivos,
        ocuparVezDoE2E,
        aoTerminarAsLinguagens: () => {
          void Promise.allSettled([iniciarSonar()]);
        },
      }),
    fitness: () => new VerificacaoDeFitness(projeto),
    sonar: () => new VerificacaoSonar(projeto.chave_sonarqube, arquivos, opcoes),
  });
  const registroDosTestes = await testes.coletar(contexto);
  const registros: RegistroDaVerificacao[] = [registroDosTestes];
  for (const resultado of await Promise.allSettled([fitness.coletar(contexto), iniciarSonar()])) {
    if (resultado.status === "rejected") throw resultado.reason;
    registros.push(resultado.value);
  }
  return registros;
}
