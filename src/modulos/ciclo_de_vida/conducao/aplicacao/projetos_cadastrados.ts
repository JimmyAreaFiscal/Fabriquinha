import type { DatabaseSync } from "node:sqlite";
import { buscarPersona, type Effort, type LancamentoDoTicket, type Modelo } from "../../../sessoes/publico.ts";
import { ErroDeRegra, encontrado } from "../../../../shared/nucleo/erros.ts";
import type { ConfiguracaoAgente, EtapaTicket } from "../../etapas/publico.ts";
import type { ProjetoAVerificar } from "./verificacoes/publico.ts";
import type { ProjetoDoRepositorio } from "../../../repositorio/publico.ts";

/** O que a Condução lê do projeto: o repositório, as verificações, a configuração de cada Etapa e os arquivos de dependências do Ambiente. */
export interface ProjetoConduzido extends ProjetoAVerificar, ProjetoDoRepositorio {
  readonly chave_sonarqube: string;
  readonly etapas: readonly {
    readonly etapa: EtapaTicket;
    readonly persona_id?: number;
    readonly configuracao_agente?: ConfiguracaoAgente;
  }[];
  readonly arquivos_de_dependencias?: readonly string[];
  readonly harness?: LancamentoDoTicket["harness"];
  /** A persona alocada ao Auditor automático, e o effort e o modelo do projeto para ela; sem eles valem os da persona. */
  readonly persona_auditor_automatico: number;
  readonly effort_auditor_automatico?: Effort;
  readonly modelo_auditor_automatico?: Modelo;
  readonly verificacoes: ProjetoAVerificar["verificacoes"] & ProjetoDoRepositorio["verificacoes"];
}

/** A leitura dos projetos cadastrados que a composição liga. */
interface EtapaDoProjetoCadastrado {
  readonly etapa: EtapaTicket;
  readonly persona_id: number;
  readonly effort?: Effort;
  readonly modelo?: Modelo;
}

export interface ProjetoLidoDoCadastro extends Omit<ProjetoConduzido, "etapas"> {
  readonly etapas: readonly EtapaDoProjetoCadastrado[];
}

interface LeituraDosProjetosCadastrados {
  /** O projeto cadastrado, ou `ErroDeInexistente` com a orientação. */
  projetoExistente(banco: DatabaseSync, nome: string, orientacao?: string): ProjetoLidoDoCadastro;
}

let leituraLigada: LeituraDosProjetosCadastrados | undefined;

/** A composição liga a leitura dos projetos de Demandas, uma vez, antes de qualquer condução. */
export const ligarLeituraDosProjetosCadastrados = (leitura: LeituraDosProjetosCadastrados): void => {
  leituraLigada = leitura;
};

const leituraDosProjetos = (): LeituraDosProjetosCadastrados =>
  encontrado(
    leituraLigada,
    "a leitura dos projetos cadastrados não foi ligada ao Ciclo de Vida",
    "abra o banco por abrirBancoDaFabriquinha, que liga a leitura de Demandas",
  );

/**
 * Os projetos como a Condução e o Despacho os leem: o cadastrado e, para conduzir uma Etapa, o que tem a configuração do
 * SDLC (ao menos uma linguagem), ou a recusa com a orientação. O projeto de uma demanda sempre existe (chave estrangeira).
 */
export const projetosCadastrados = () => ({
  projetoExistente: (banco: DatabaseSync, nome: string, orientacao?: string): ProjetoConduzido => {
    const projeto = leituraDosProjetos().projetoExistente(banco, nome, orientacao);
    return {
      ...projeto,
      etapas: projeto.etapas.map(({ etapa, persona_id, effort, modelo }) => {
        const persona = encontrado(
          buscarPersona(banco, persona_id),
          `a persona ${String(persona_id)} não existe`,
          "recarregue",
        );
        return {
          etapa,
          persona_id,
          configuracao_agente: { modelo: modelo ?? persona.modelo, effort: effort ?? persona.effort },
        };
      }),
    };
  },
  carregarProjeto(banco: DatabaseSync, nome: string): ProjetoConduzido {
    const projeto = projetosCadastrados().projetoExistente(banco, nome);
    if (projeto.verificacoes.linguagens.length === 0)
      throw new ErroDeRegra(`o projeto ${nome} não tem configuração do SDLC`, "configure o projeto");
    return projeto;
  },
});
