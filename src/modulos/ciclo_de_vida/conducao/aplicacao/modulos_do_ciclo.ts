/**
 * Os módulos de que a condução do Ciclo de Vida depende (CONCEITOS.md §2): o banco, a gestão de Ambientes, o Repositório
 * e as Sessões de agente, montados pela composição e entregues a cada condução, gate e caso de uso do agente, e a parada
 * do Ciclo de Vida montado.
 */
import type { DatabaseSync } from "node:sqlite";
import type { GestaoDeAmbientes } from "../../../ambiente/publico.ts";
import type { RepositorioDoProjeto } from "../../../repositorio/publico.ts";
import type { ModeloDeSemelhanca, SessoesDeAgente } from "../../../sessoes/publico.ts";

/** O que a condução registra na memória de uma persona: a reprovação que ela sofreu ou o aprendizado que registrou, com o endereço de onde veio. */
interface EntradaParaAMemoriaDaPersona {
  persona_id: number;
  fonte: "reprovacao_gate" | "reprovacao_tecnica" | "aprendizado";
  texto: string;
  demanda_id: string;
  rodada_id?: number;
  ticket_id?: number;
  execucao_id?: string;
  em: string;
}

export interface ModulosDoCiclo {
  banco: DatabaseSync;
  ambientes: GestaoDeAmbientes;
  repositorio: RepositorioDoProjeto;
  sessoes: SessoesDeAgente;
  /** Grava a entrada na memória da persona; a composição liga a memória, e o Ciclo de Vida não a importa. */
  registrarEntradaDaMemoria(entrada: EntradaParaAMemoriaDaPersona): void;
  modelo: ModeloDeSemelhanca;
  /**
   * O serviço está parando: o erro das conduções fora do pi (preparação do Espaço, coleta das verificações, hooks do
   * commit) é efeito da parada, e o ticket falha como "serviço reiniciado".
   */
  emParada(): boolean;
}
