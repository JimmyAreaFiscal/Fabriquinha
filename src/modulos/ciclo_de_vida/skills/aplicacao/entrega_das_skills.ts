import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { PACOTE } from "../../../../shared/infra/isolamento_do_ambiente.ts";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import type { EtapaTicket } from "../../etapas/publico.ts";
import {
  lerAtribuicaoGravadaDaEtapa,
  lerSkillInstalada,
  listarVersoesDoConteudo,
  registrarSkillsDaExecucao,
} from "../armazenamento/catalogo_de_skills.ts";
import { extrairSkillDoGit } from "../infra/origem_git.ts";
import { copiarSkillDaPasta } from "../infra/origem_pasta.ts";
import { skillsAtribuidasNaEtapa } from "../nucleo/atribuicao_por_etapa.ts";
import { ErroDeSkillInacessivel, lerCabecalhoDoSkillMd, type Skill } from "../nucleo/skill.ts";

/** O que a entrega precisa: o banco do catálogo, a raiz do cache do Git, a execução e o projeto/etapa que decidem as skills. */
interface PedidoDeEntregaDasSkills {
  banco: DatabaseSync;
  raizDoCacheDoGit: string;
  execucaoId: string;
  pastaDaExecucao: string;
  projeto: string;
  etapa: EtapaTicket;
  pastaDasEmbutidas?: string;
}

/** Uma skill entregue ao pi: o nome, a descrição do `SKILL.md` e a pasta copiada, que vai em `--skill`. */
interface SkillEntregue {
  nome: string;
  descricao: string;
  caminho: string;
}

interface SkillCopiadaParaAExecucao {
  nome: string;
  descricao: string;
  versaoExata: string;
}

type SkillInstalada = NonNullable<ReturnType<typeof lerSkillInstalada>>;

async function copiarSkillDeConteudo(
  banco: DatabaseSync,
  nomeDaSkill: string,
  pastaDeDestino: string,
): Promise<SkillCopiadaParaAExecucao> {
  const ultimaVersao = listarVersoesDoConteudo(banco, nomeDaSkill).at(-1);
  if (ultimaVersao === undefined) throw new ErroDeRegra("nenhuma versão do conteúdo foi salva");
  const cabecalho = lerCabecalhoDoSkillMd(ultimaVersao.conteudo);
  await rm(pastaDeDestino, { recursive: true, force: true });
  await mkdir(pastaDeDestino, { recursive: true });
  await writeFile(join(pastaDeDestino, "SKILL.md"), ultimaVersao.conteudo);
  return { nome: cabecalho.name, descricao: cabecalho.description, versaoExata: ultimaVersao.sha256 };
}

async function copiarSkillDaOrigem(
  pedido: PedidoDeEntregaDasSkills,
  nomeDaSkill: string,
  skillInstalada: SkillInstalada | undefined,
  pastaDeDestino: string,
): Promise<SkillCopiadaParaAExecucao> {
  const origem = skillInstalada?.origem ?? { tipo: "embutida" };
  if (origem.tipo === "git") {
    const extraida = await extrairSkillDoGit(
      pedido.raizDoCacheDoGit,
      origem,
      pastaDeDestino,
      skillInstalada?.commitCongelado ?? undefined,
    );
    return { nome: extraida.nome, descricao: extraida.descricao, versaoExata: extraida.commit };
  }
  if (origem.tipo === "conteudo") return copiarSkillDeConteudo(pedido.banco, nomeDaSkill, pastaDeDestino);
  const pastaDeOrigem =
    origem.tipo === "pasta" ? origem.caminho : join(pedido.pastaDasEmbutidas ?? join(PACOTE, "skills"), nomeDaSkill);
  const copiada = await copiarSkillDaPasta(pastaDeOrigem, pastaDeDestino);
  return { nome: copiada.nome, descricao: copiada.descricao, versaoExata: copiada.sha256 };
}

function exigirDestinoDentroDaPastaDasSkills(pastaDasSkills: string, caminho: string, nomeDaSkill: string): void {
  const relativo = relative(resolve(pastaDasSkills), resolve(caminho));
  if (relativo === "" || relativo.startsWith("..")) {
    throw new ErroDeRegra(`nome de skill inválido: ${nomeDaSkill}`);
  }
}

async function entregarUmaSkill(
  pedido: PedidoDeEntregaDasSkills,
  nomeDaSkill: string,
): Promise<{ entregue: SkillEntregue; origem: Skill["origem"]["tipo"]; versaoExata: string }> {
  const skillInstalada = lerSkillInstalada(pedido.banco, nomeDaSkill);
  const origem: Skill["origem"] = skillInstalada?.origem ?? { tipo: "embutida" };
  const pastaDasSkills = join(pedido.pastaDaExecucao, "skills");
  const caminho = join(pastaDasSkills, nomeDaSkill);
  try {
    exigirDestinoDentroDaPastaDasSkills(pastaDasSkills, caminho, nomeDaSkill);
    const copiada = await copiarSkillDaOrigem(pedido, nomeDaSkill, skillInstalada, caminho);
    if (copiada.nome !== nomeDaSkill) {
      throw new ErroDeRegra(`SKILL.md com name ${copiada.nome}, mas a skill é ${nomeDaSkill}`);
    }
    return {
      entregue: { nome: nomeDaSkill, descricao: copiada.descricao, caminho },
      origem: origem.tipo,
      versaoExata: copiada.versaoExata,
    };
  } catch (erro) {
    throw new ErroDeSkillInacessivel(nomeDaSkill, origem, erro);
  }
}

/**
 * Resolve as skills da etapa no projeto (embutidas da etapa, padrão global e ajuste do projeto), lendo a origem de cada
 * uma agora: a cada execução, inclusive a retomada, pega o estado atual (branch na ponta, tag congelada, pasta como
 * está, última versão do conteúdo). Copia cada uma para `<pasta da execução>/skills/<nome>`, registra a versão exata
 * (commit para Git; SHA-256 do que foi copiado para as demais) e devolve as pastas. Origem que falha lança
 * ErroDeSkillInacessivel e nada é registrado.
 */
export async function entregarSkillsDaExecucao(pedido: PedidoDeEntregaDasSkills): Promise<SkillEntregue[]> {
  const { banco, execucaoId, projeto, etapa } = pedido;
  const nomesDasSkills = skillsAtribuidasNaEtapa(etapa, lerAtribuicaoGravadaDaEtapa(banco, etapa, projeto));
  const entregas = [];
  for (const nomeDaSkill of nomesDasSkills) entregas.push(await entregarUmaSkill(pedido, nomeDaSkill));
  registrarSkillsDaExecucao(
    banco,
    execucaoId,
    entregas.map(({ entregue, origem, versaoExata }) => ({ nome: entregue.nome, origem, versao: versaoExata })),
  );
  return entregas.map(({ entregue }) => entregue);
}
