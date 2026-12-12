import {
  type AgregadoDemanda,
  carregarDemanda,
  decidirGateNaDemanda,
  type EntradaDoGate,
} from "../../../processo/publico.ts";
import type { Ator, Endereco } from "../../../etapas/publico.ts";
import { mensagem } from "../../../../../shared/nucleo/erros.ts";
import { type EspacoDeTrabalho, espacoDoTicket } from "../../../../repositorio/publico.ts";
import { GateDoPlanejamento } from "./gate.ts";
import type { GateComEfeitos } from "../decisao_dos_gates/gate_com_efeitos.ts";
import { lerPlanoGravado } from "../../../planejamento/publico.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { anotar, logDaOperacao } from "../../../../../shared/infra/registro.ts";
import { devolverAmbienteDoEspaco } from "../devolucao_do_ambiente.ts";
import { projetosCadastrados } from "../projetos_cadastrados.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";

const gate = new GateDoPlanejamento();
const preparacoesEmAndamento = new Set<Promise<void>>();

/** Espera as preparações soltas que as aprovações deixaram (os testes a usam para ver o resultado delas). */
export const esperarPreparacoesDaAprovacao = async (): Promise<void> => {
  await Promise.all(preparacoesEmAndamento);
};

/**
 * Grava a aprovação e responde na hora; a preparação da worktree da demanda e da de cada rodada independente roda solta,
 * porque pode esperar vaga de sandbox. Repetível: o que já existe é reaproveitado, e a condução refaz o que falhou.
 */
function aprovarGateDoPlanejamento(
  modulos: ModulosDoCiclo,
  endereco: Endereco,
  entrada: EntradaDoGate,
  ator: Ator,
  relogio: Relogio,
): AgregadoDemanda {
  const { banco, repositorio } = modulos;
  const { demanda_id } = endereco;
  const ag = carregarDemanda(banco, demanda_id);
  gate.ensaiar(ag, endereco, entrada, ator, { agora: relogio.agora() });
  const { ticket_id } = gate.ancora(ag, endereco);
  const plano = lerPlanoGravado(ag.evidencias.find((e) => e.tipo === "plano" && e.ticket_id === ticket_id)?.dados);
  const projeto = projetosCadastrados().carregarProjeto(banco, ag.demanda.projeto);
  const raiz = raizDo(banco);
  const log = logDaOperacao(raiz, `planejamento-${demanda_id}`);
  const garantirEspaco = async (espaco: EspacoDeTrabalho): Promise<void> => {
    await repositorio.prepararEspaco(projeto, espaco, log);
    await devolverAmbienteDoEspaco(modulos, espaco.dono, true);
  };
  const espacoDaDemanda = espacoDoTicket(ag, {}, projeto, raiz);
  const passos = [
    { caminho: espacoDaDemanda.pasta, garantir: () => garantirEspaco(espacoDaDemanda) },
    ...plano.rodadas
      .filter((rodada) => rodada.depende.length === 0)
      .map(({ rodada_id }) => {
        const espaco = espacoDoTicket(ag, { rodada_id }, projeto, raiz);
        return { caminho: espaco.pasta, garantir: () => garantirEspaco(espaco) };
      }),
  ];
  const prepararEspacosDaAprovacao = async (): Promise<void> => {
    try {
      for (const { caminho, garantir } of passos) {
        await garantir().catch((erro: unknown) => {
          throw new Error(`em ${caminho}: ${mensagem(erro)}`);
        });
      }
    } finally {
      await devolverAmbienteDoEspaco(modulos, { demanda_id }, true);
    }
  };
  const aprovado = decidirGateNaDemanda(banco, gate, endereco, entrada, ator, relogio);
  const preparacao = prepararEspacosDaAprovacao()
    .catch((erro: unknown) => {
      anotar(log, `preparação falhou ${mensagem(erro)}`);
    })
    .finally(() => preparacoesEmAndamento.delete(preparacao));
  preparacoesEmAndamento.add(preparacao);
  return aprovado;
}

/** O Gate do planejamento: a aprovação grava e prepara as worktrees sem esperar; a reprovação só grava a decisão. */
export const GATE_DO_PLANEJAMENTO: GateComEfeitos = {
  regra: gate,
  decidir(modulos, endereco, entrada, ator, relogio) {
    const e = gate.validarEntrada(entrada, ator);
    const demanda =
      e.resultado === "aprovado"
        ? aprovarGateDoPlanejamento(modulos, endereco, e, ator, relogio)
        : decidirGateNaDemanda(modulos.banco, gate, endereco, e, ator, relogio);
    return Promise.resolve({ demanda, canceladas: [] });
  },
};
