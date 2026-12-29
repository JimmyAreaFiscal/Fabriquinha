import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  acrescentarAoPadraoGlobalDaEtapa,
  ajustarSkillDaEtapaNoProjeto,
  desfazerAjusteDaSkillNoProjeto,
  EtapaTicket,
  exigirSkillRetiravelDaEtapa,
  lerAtribuicaoGravadaDaEtapa,
  retirarDoPadraoGlobalDaEtapa,
  skillsAtribuidasNaEtapa,
  skillsEmbutidasDaEtapa,
} from "../../../../modulos/ciclo_de_vida/publico.ts";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import {
  contextoDaExecucao,
  criarSkillDeConteudo,
  extrairSkillDoGit,
  instalarSkillDaPasta,
  instalarSkillDoGit,
  lerDescricaoDaSkillDoGitEmCache,
  lerSkillDaPasta,
  lerSkillInstalada,
  lerSkillsEmbutidas,
  listarCatalogo,
  listarSkillsDaExecucao,
  listarVersoesDoConteudo,
  salvarConteudoDaSkill,
} from "../../../../modulos/sessoes/publico.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import {
  AtribuicoesDoProjeto,
  AtribuicoesGlobais,
  CatalogoDeSkills,
  ConteudoDaSkill,
  InstalacaoDeSkill,
  SkillDoCatalogo,
  SkillsDaExecucao,
  SkillsDoProjeto,
  VersaoDoConteudo,
  VersoesDoConteudo,
} from "../contrato/skills.ts";
import type { Rota } from "../rotas.ts";

function lerAtribuicoesGlobais(banco: DatabaseSync) {
  return {
    etapas: Object.fromEntries(
      EtapaTicket.options.map((etapa) => [
        etapa,
        skillsAtribuidasNaEtapa(etapa, lerAtribuicaoGravadaDaEtapa(banco, etapa, "")),
      ]),
    ),
  };
}

function lerSkillsDoProjeto(banco: DatabaseSync, projeto: string) {
  return {
    etapas: Object.fromEntries(
      EtapaTicket.options.map((etapa) => {
        const atribuicao = lerAtribuicaoGravadaDaEtapa(banco, etapa, projeto);
        return [
          etapa,
          {
            herdadas: [...new Set([...skillsEmbutidasDaEtapa(etapa), ...atribuicao.padraoGlobal])],
            acrescentar: atribuicao.acrescimosDoProjeto,
            retirar: atribuicao.retiradasDoProjeto,
            efetivas: skillsAtribuidasNaEtapa(etapa, atribuicao),
          },
        ];
      }),
    ),
  };
}

function exigirSkillNoCatalogo(nomesDoCatalogo: Set<string>, nome: string): void {
  if (!nomesDoCatalogo.has(nome)) throw new ErroDeInexistente(`skill ${nome} não está no catálogo`);
}

async function resolverCommitDaBranch(raiz: string, origem: Extract<SkillDoCatalogo["origem"], { tipo: "git" }>) {
  await mkdir(join(raiz, "skills"), { recursive: true });
  const temporaria = await mkdtemp(join(raiz, "skills/consulta-"));
  try {
    const extraida = await extrairSkillDoGit(raiz, origem, join(temporaria, "skill")).catch(() => null);
    return extraida?.commit ?? null;
  } finally {
    await rm(temporaria, { recursive: true, force: true });
  }
}

async function listarSkillsComCommit(banco: DatabaseSync, raiz: string) {
  const skills = listarCatalogo(banco, await lerSkillsEmbutidas());
  return Promise.all(
    skills.map(async (skill) => {
      if (skill.origem.tipo === "pasta") {
        const lida = await lerSkillDaPasta(skill.origem.caminho).catch(() => null);
        return { ...skill, descricao: lida?.descricao ?? null, sha256: lida?.sha256 ?? null, commit: null };
      }
      if (skill.origem.tipo !== "git") return { ...skill, commit: null };
      const commit = skill.commitCongelado ?? (await resolverCommitDaBranch(raiz, skill.origem));
      const descricao = commit === null ? null : await lerDescricaoDaSkillDoGitEmCache(raiz, skill.origem, commit);
      return { ...skill, descricao, commit };
    }),
  );
}

function lerSkillsDaExecucao(banco: DatabaseSync, endereco: string) {
  const idSemPrefixo = endereco.startsWith("E-") ? endereco.slice(2) : endereco;
  const idGravado = [endereco, idSemPrefixo].find((id) => contextoDaExecucao(banco, id) !== undefined);
  if (idGravado === undefined)
    throw new ErroDeInexistente(`a execução ${endereco} não existe`, "confira o endereço E-<id> da execução");
  return listarSkillsDaExecucao(banco, idGravado);
}

export const ROTAS_DAS_SKILLS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/skills",
    operacao: { nome: "skill listar", descricao: "Catálogo de skills" },
    tratar: async ({ banco, ambientes }) => listarSkillsComCommit(banco, ambientes.raiz),
    resposta: CatalogoDeSkills,
  },
  {
    metodo: "POST",
    caminho: "/api/skills",
    operacao: {
      nome: "skill instalar",
      descricao: "Instala uma skill do git, de uma pasta ou de um conteúdo",
      corpo: InstalacaoDeSkill,
    },
    tratar: async ({ banco, ambientes, corpo, relogio }) => {
      const { origem } = InstalacaoDeSkill.parse(corpo);
      const embutidas = await lerSkillsEmbutidas();
      let nome: string;
      let commit: string | null = null;
      let sha256DaPasta: string | null = null;
      let descricaoDaOrigem: string | null = null;
      if (origem.tipo === "conteudo") {
        nome = criarSkillDeConteudo(banco, origem.conteudo, embutidas, relogio.agora()).nome;
      } else if (origem.tipo === "pasta") {
        const lida = await lerSkillDaPasta(origem.caminho);
        nome = lida.nome;
        sha256DaPasta = lida.sha256;
        descricaoDaOrigem = lida.descricao;
        instalarSkillDaPasta(banco, { nome, origem }, embutidas);
      } else {
        const pastaDeSkills = join(ambientes.raiz, "skills");
        await mkdir(pastaDeSkills, { recursive: true });
        const temporaria = await mkdtemp(join(pastaDeSkills, "instalacao-"));
        try {
          const extraida = await extrairSkillDoGit(ambientes.raiz, origem, join(temporaria, "skill"));
          nome = extraida.nome;
          commit = extraida.commit;
          descricaoDaOrigem = extraida.descricao;
          instalarSkillDoGit(
            banco,
            {
              nome,
              origem,
              commitCongelado: extraida.refCongelada ? extraida.commit : null,
            },
            embutidas,
          );
        } finally {
          await rm(temporaria, { recursive: true, force: true });
        }
      }
      const instalada = lerSkillInstalada(banco, nome);
      return (
        instalada && {
          ...instalada,
          descricao: instalada.descricao ?? descricaoDaOrigem,
          sha256: sha256DaPasta ?? instalada.sha256,
          commit,
        }
      );
    },
    resposta: SkillDoCatalogo,
  },
  {
    metodo: "GET",
    caminho: "/api/skills/atribuicoes",
    operacao: { nome: "skill atribuicoes", descricao: "Skills atribuídas a cada etapa em todos os projetos" },
    tratar: ({ banco }) => lerAtribuicoesGlobais(banco),
    resposta: AtribuicoesGlobais,
  },
  {
    metodo: "PUT",
    caminho: "/api/skills/atribuicoes",
    operacao: {
      nome: "skill atribuir",
      descricao: "Grava as skills de cada etapa para todos os projetos",
      corpo: AtribuicoesGlobais,
    },
    tratar: async ({ banco, corpo }) => {
      const { etapas } = AtribuicoesGlobais.parse(corpo);
      const catalogo = listarCatalogo(banco, await lerSkillsEmbutidas());
      const nomesDoCatalogo = new Set(catalogo.map(({ nome }) => nome));
      escrever(banco, () => {
        for (const [nomeDaEtapa, nomes] of Object.entries(etapas)) {
          const etapa = EtapaTicket.parse(nomeDaEtapa);
          for (const nome of nomes) exigirSkillNoCatalogo(nomesDoCatalogo, nome);
          const embutidas = skillsEmbutidasDaEtapa(etapa);
          for (const nome of embutidas) {
            if (!nomes.includes(nome)) exigirSkillRetiravelDaEtapa(etapa, nome);
          }
          const gravada = lerAtribuicaoGravadaDaEtapa(banco, etapa, "");
          for (const nome of gravada.padraoGlobal) retirarDoPadraoGlobalDaEtapa(banco, etapa, nome);
          for (const nome of nomes) {
            if (!embutidas.includes(nome)) acrescentarAoPadraoGlobalDaEtapa(banco, etapa, nome);
          }
        }
      });
      return lerAtribuicoesGlobais(banco);
    },
    resposta: AtribuicoesGlobais,
  },
  {
    metodo: "PUT",
    caminho: "/api/skills/:nome",
    operacao: { nome: "skill salvar", descricao: "Grava o conteúdo de uma skill", corpo: ConteudoDaSkill },
    tratar: ({ banco, params, corpo, relogio }) => {
      const { conteudo } = ConteudoDaSkill.parse(corpo);
      return salvarConteudoDaSkill(banco, String(params.nome), conteudo, relogio.agora());
    },
    resposta: VersaoDoConteudo,
  },
  {
    metodo: "GET",
    caminho: "/api/skills/:nome/versoes",
    operacao: { nome: "skill versoes", descricao: "Versões do conteúdo de uma skill" },
    tratar: async ({ banco, params }) => {
      const nome = String(params.nome);
      const instaladas = listarCatalogo(banco, await lerSkillsEmbutidas());
      exigirSkillNoCatalogo(new Set(instaladas.map((skill) => skill.nome)), nome);
      return listarVersoesDoConteudo(banco, nome);
    },
    resposta: VersoesDoConteudo,
  },
  {
    metodo: "GET",
    caminho: "/api/projects/:projeto/skills",
    operacao: { nome: "projeto ver-skills", descricao: "Skills de cada etapa num projeto" },
    tratar: ({ banco, demandas, params }) => {
      const projeto = String(params.projeto);
      demandas.projeto(projeto);
      return lerSkillsDoProjeto(banco, projeto);
    },
    resposta: SkillsDoProjeto,
  },
  {
    metodo: "PUT",
    caminho: "/api/projects/:projeto/skills",
    operacao: {
      nome: "projeto atribuir-skills",
      descricao: "Grava o ajuste de skills por etapa num projeto",
      corpo: AtribuicoesDoProjeto,
    },
    tratar: async ({ banco, demandas, params, corpo }) => {
      const projeto = String(params.projeto);
      demandas.projeto(projeto);
      const { etapas } = AtribuicoesDoProjeto.parse(corpo);
      const catalogo = listarCatalogo(banco, await lerSkillsEmbutidas());
      const nomesDoCatalogo = new Set(catalogo.map(({ nome }) => nome));
      escrever(banco, () => {
        for (const [nomeDaEtapa, ajuste] of Object.entries(etapas)) {
          const etapa = EtapaTicket.parse(nomeDaEtapa);
          for (const nome of [...ajuste.acrescentar, ...ajuste.retirar]) exigirSkillNoCatalogo(nomesDoCatalogo, nome);
          for (const nome of ajuste.retirar) {
            exigirSkillRetiravelDaEtapa(etapa, nome);
            if (ajuste.acrescentar.includes(nome))
              throw new ErroDeRegra(`skill ${nome} não pode ser acrescentada e retirada juntas`);
          }
          const gravada = lerAtribuicaoGravadaDaEtapa(banco, etapa, projeto);
          for (const nome of [...gravada.acrescimosDoProjeto, ...gravada.retiradasDoProjeto]) {
            desfazerAjusteDaSkillNoProjeto(banco, { projeto, etapa, nome });
          }
          for (const nome of ajuste.acrescentar) {
            if (!skillsEmbutidasDaEtapa(etapa).includes(nome)) {
              ajustarSkillDaEtapaNoProjeto(banco, { projeto, etapa, nome, acao: "acrescenta" });
            }
          }
          for (const nome of ajuste.retirar)
            ajustarSkillDaEtapaNoProjeto(banco, { projeto, etapa, nome, acao: "retira" });
        }
      });
      return lerSkillsDoProjeto(banco, projeto);
    },
    resposta: SkillsDoProjeto,
  },
  {
    metodo: "GET",
    caminho: "/api/execucoes/:id/skills",
    operacao: { nome: "execucao skills", descricao: "Skills que uma execução recebeu" },
    tratar: ({ banco, params }) => lerSkillsDaExecucao(banco, String(params.id)),
    resposta: SkillsDaExecucao,
  },
];
