import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { exigirSkillInstalada } from "../../../sessoes/publico.ts";
import { exigirSkillRetiravelDaEtapa } from "../nucleo/atribuicao_por_etapa.ts";
import type { EtapaTicket } from "../nucleo/catalogo.ts";

/** As skills de uma etapa que o padrão global e o ajuste de um projeto acrescentam ou retiram. */
interface AtribuicaoGravadaDaEtapa {
  padraoGlobal: string[];
  acrescimosDoProjeto: string[];
  retiradasDoProjeto: string[];
}

/** Acrescenta a skill instalada ao padrão global da etapa; repetir não muda nada. */
export function acrescentarAoPadraoGlobalDaEtapa(banco: DatabaseSync, etapa: EtapaTicket, nome: string): void {
  escrever(banco, () => {
    exigirSkillInstalada(banco, nome);
    banco.prepare("INSERT OR IGNORE INTO skill_padrao_etapa (etapa, skill_nome) VALUES (?, ?)").run(etapa, nome);
  });
}

/** Retira a skill do padrão global da etapa; a embutida que o catálogo de etapas declara não sai. */
export function retirarDoPadraoGlobalDaEtapa(banco: DatabaseSync, etapa: EtapaTicket, nome: string): void {
  exigirSkillRetiravelDaEtapa(etapa, nome);
  banco.prepare("DELETE FROM skill_padrao_etapa WHERE etapa = ? AND skill_nome = ?").run(etapa, nome);
}

/** O projeto acrescenta ou retira a skill na etapa; novo ajuste da mesma skill substitui o anterior. A embutida da etapa não sai. */
export function ajustarSkillDaEtapaNoProjeto(
  banco: DatabaseSync,
  ajuste: { projeto: string; etapa: EtapaTicket; nome: string; acao: "acrescenta" | "retira" },
): void {
  const { projeto, etapa, nome, acao } = ajuste;
  if (acao === "retira") exigirSkillRetiravelDaEtapa(etapa, nome);
  escrever(banco, () => {
    exigirSkillInstalada(banco, nome);
    banco
      .prepare(
        `INSERT INTO skill_ajuste_projeto (projeto, etapa, skill_nome, acao) VALUES (?, ?, ?, ?)
         ON CONFLICT (projeto, etapa, skill_nome) DO UPDATE SET acao = excluded.acao`,
      )
      .run(projeto, etapa, nome, acao);
  });
}

/** Desfaz o ajuste do projeto para a skill na etapa: ela volta a seguir o padrão global. */
export function desfazerAjusteDaSkillNoProjeto(
  banco: DatabaseSync,
  ajuste: { projeto: string; etapa: EtapaTicket; nome: string },
): void {
  banco
    .prepare("DELETE FROM skill_ajuste_projeto WHERE projeto = ? AND etapa = ? AND skill_nome = ?")
    .run(ajuste.projeto, ajuste.etapa, ajuste.nome);
}

function listarNomesDoAjusteDoProjeto(
  banco: DatabaseSync,
  ajuste: { projeto: string; etapa: EtapaTicket; acao: "acrescenta" | "retira" },
): string[] {
  const linhas = banco
    .prepare(
      "SELECT skill_nome FROM skill_ajuste_projeto WHERE projeto = ? AND etapa = ? AND acao = ? ORDER BY skill_nome",
    )
    .all(ajuste.projeto, ajuste.etapa, ajuste.acao) as unknown as { skill_nome: string }[];
  return linhas.map((linha) => linha.skill_nome);
}

/** O que está gravado para a etapa no projeto, pronto para `skillsAtribuidasNaEtapa`. */
export function lerAtribuicaoGravadaDaEtapa(
  banco: DatabaseSync,
  etapa: EtapaTicket,
  projeto: string,
): AtribuicaoGravadaDaEtapa {
  const padrao = banco
    .prepare("SELECT skill_nome FROM skill_padrao_etapa WHERE etapa = ? ORDER BY skill_nome")
    .all(etapa) as unknown as { skill_nome: string }[];
  return {
    padraoGlobal: padrao.map((linha) => linha.skill_nome),
    acrescimosDoProjeto: listarNomesDoAjusteDoProjeto(banco, { projeto, etapa, acao: "acrescenta" }),
    retiradasDoProjeto: listarNomesDoAjusteDoProjeto(banco, { projeto, etapa, acao: "retira" }),
  };
}
