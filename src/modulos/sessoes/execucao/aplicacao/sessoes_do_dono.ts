/**
 * As sessões de um dono com as execuções e o Uso delas, lidos num snapshot e gravados numa unidade de trabalho só: o fim
 * de uma execução e o Uso dela entram juntos (MELHORIAS §5.2). Também o Uso em lote, por sessão, dono e período.
 */
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { lerEmSnapshot } from "../../../../shared/armazenamento/snapshot.ts";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { gravarUsoDasExecucoes, lerUsoDasExecucoes, type UsoDaExecucao } from "../../metricas_de_execucao/publico.ts";
import {
  execucoesDoFiltro,
  type FiltroDasExecucoes,
  gravarSessoesEExecucoes,
  type IdentidadeDoDono,
  lerSessoesEExecucoes,
  type SessoesEExecucoes,
} from "../armazenamento/sessoes_e_execucoes.ts";
import { type DonoDaSessao, Execucao } from "../nucleo/sessao.ts";

interface SessoesDoDono extends SessoesEExecucoes {
  usos: UsoDaExecucao[];
}

/**
 * O Uso medido das execuções que casam com o filtro, sem ler conversa nem sessão, na ordem em que foi gravado.
 * @testes o teste exercita os filtros direto; a produção o usa só dentro do módulo
 */
export const usoEmLote = (banco: DatabaseSync, filtro: FiltroDasExecucoes): UsoDaExecucao[] =>
  lerEmSnapshot(banco, () => lerUsoDasExecucoes(banco, execucoesDoFiltro(banco, filtro)));

/** As sessões do dono, com as execuções e o Uso delas, num snapshot só. */
export const carregarSessoesDoDono = (banco: DatabaseSync, dono: IdentidadeDoDono): SessoesDoDono =>
  lerEmSnapshot(banco, () => {
    const lidas = lerSessoesEExecucoes(banco, dono);
    return { ...lidas, usos: usoEmLote(banco, { sessoes: lidas.sessoes.map(({ id }) => id) }) };
  });

function validar({ tipo, id }: IdentidadeDoDono, { sessoes, execucoes, usos }: SessoesDoDono): void {
  const deOutroDono = sessoes.find(({ dono }) => dono.tipo !== tipo || dono.id !== id);
  if (deOutroDono) throw new ErroDeRegra(`sessão ${deOutroDono.id} não é de ${tipo} ${id}`);
  const ids = new Set(sessoes.map((s) => s.id));
  const semSessao = execucoes.find((e) => !ids.has(e.trabalho_id));
  if (semSessao) throw new ErroDeRegra(`execução ${semSessao.id} não é de uma sessão do dono`);
  for (const execucao of execucoes) {
    const validacao = Execucao.safeParse(execucao);
    if (!validacao.success)
      throw new ErroDeRegra(
        `execução ${execucao.id} inválida: ${validacao.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      );
  }
  const idsDasExecucoes = new Set(execucoes.map((e) => e.id));
  const usoSemExecucao = usos.find((u) => !idsDasExecucoes.has(u.execucao_id));
  if (usoSemExecucao)
    throw new ErroDeRegra(`uso da execução ${usoSemExecucao.execucao_id} não é de uma execução do dono`);
}

/** Carrega as sessões do dono, aplica a transição pura e grava o resultado numa unidade de trabalho (erro desfaz tudo). */
export const comSessoesDoDono = (
  banco: DatabaseSync,
  dono: DonoDaSessao,
  transicao: (estado: SessoesDoDono) => SessoesDoDono,
): SessoesDoDono =>
  escrever(banco, () => {
    const antes = carregarSessoesDoDono(banco, dono);
    const depois = transicao(antes);
    validar(dono, depois);
    gravarSessoesEExecucoes(banco, antes, depois);
    gravarUsoDasExecucoes(banco, depois.usos);
    return depois;
  });
