/**
 * Preparo do estresse das rotas POST e DELETE: cada função cria, no banco da raiz temporária do ambiente, um registro só
 * para uma chamada, já no estado que a rota exige (CA-2). Roda antes de medir, então o custo fica fora do tempo medido; o
 * grupo prepara as chamadas de uma ação de uma vez e só então dispara. O pi é o falso do ambiente ($FABRIQUINHA_PI)
 * e o `gh` é o de `integracao/falsos.ts`, com o estado de cada PR no arquivo dele.
 * Não usa `integracao/apoio.ts`: ele registra hooks do node:test e mexe no process.env ao ser importado.
 */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgregadoDemanda } from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { registrarCorrecoesSessao } from "../../src/modulos/ciclo_de_vida/processo/nucleo/transicoes/transicoes_rodada.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { comDemanda } from "../../src/modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import { gravarAgregadoPronto } from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { garantirWorktreeDemanda, garantirWorktreeRodada, exigirGit } from "../../apoio-testes/repositorio_de_teste.ts";
import { ghFalso } from "../../integracao/falsos.ts";
import type { Ambiente } from "../instancia_descartavel.ts";
import { AmbienteHostLocal } from "../../apoio-testes/falsos/ambiente_falso.ts";
import { registrarProjeto } from "../../apoio-testes/demandas_de_teste.ts";
import { comSessoesDoContexto } from "../../apoio-testes/sessoes_de_teste.ts";
import { comandoQueSaiComCodigo } from "../../src/modulos/comandos_de_shell_para_teste.ts";
import { instalarProgramaFalsoEmNode } from "../../src/modulos/programa_falso_para_teste.ts";

const ambiente = new AmbienteHostLocal();

const em = "2026-10-11T12:00:00.000Z";
const CRITERIOS = ["CA-1", "CA-2"];

/** O que uma rodada com PR deixa para a rota: o endereço `I-n.R1` e o número do PR na hospedagem falsa. */
export interface RodadaComPR {
  demanda: string;
  rodada: string;
  pr: number;
}

/** Os preparos de uma chamada cada; todos devolvem os ids que o caminho e o corpo da rota usam. */
export interface Preparo {
  /** O projeto onde os preparos nascem: git real, remoto bare local e configuração do SDLC. */
  projeto: string;
  /** Em `gate_demanda`: decisão da demanda e cancelar. */
  demandaEnviada(): string;
  /** Em `concluida`: arquivar. */
  demandaConcluida(): string;
  /** Em `gate_planejamento`, com o plano submetido: decisão do planejamento. */
  planejamentoPronto(): string;
  /** Em `gate_pr`, com as branches no origin, as worktrees e o PR aberto: decisão do PR. */
  rodadaComPR(): Promise<RodadaComPR>;
  /** Na sessão de ajustes (rodada em `sessao`, sem pi vivo): com `corrigida`, concluir. */
  rodadaEmAjustes(corrigida?: boolean): Promise<string>;
  /** Ticket `implementar` em `falhou`, endereço `I-n.T1`, sem worktree (reabrir só muda o ticket): reabrir. */
  ticketFalho(): Promise<string>;
  /** Ticket `implementar` `aberto` de uma demanda em execução, com as worktrees prontas, `I-n.T1`: executar. */
  ticketAberto(): Promise<string>;
  /**
   * Sessão interativa parada (conversa): mensagem, com a rodada pronta para o pi falso. Sem `comWorktree`, para as rotas
   * que não chegam ao git (diálogo): as worktrees de cada chamada eram o grosso do tempo do estresse.
   */
  sessaoParada(comWorktree?: boolean): Promise<string>;
  /** Sessão com a execução aberta e sem pi vivo, sem worktree (abortar não chega ao git): abortar. */
  sessaoRodando(): Promise<string>;
  /** Um projeto próprio, para remover ou editar. */
  projetoProprio(): Promise<string>;
  /** Um repositório git novo (com remoto), para cadastrar um projeto. */
  repositorioNovo(): Promise<string>;
  fechar(): void;
}

/** Instala o `gh` falso na frente do PATH do serviço e abre o banco da raiz do ambiente. */
export async function criarPreparo(amb: Ambiente): Promise<Preparo> {
  const banco = abrirBancoDaFabriquinha(amb.raiz);
  const log = join(amb.raiz, "execucoes", "preparo.log");
  mkdirSync(join(amb.raiz, "execucoes"), { recursive: true });
  let contador = 1000;
  const proximo = () => ++contador;

  const git = (dir: string, ...args: string[]) =>
    exigirGit(dir, "-c", "user.name=Estresse", "-c", "user.email=estresse@exemplo.com", ...args);

  const hospedagem = join(amb.raiz, "hospedagem");
  ghFalso(hospedagem);
  const pastaDoWrapper = join(amb.raiz, "gh-novo");
  mkdirSync(pastaDoWrapper);
  instalarProgramaFalsoEmNode(
    pastaDoWrapper,
    "gh",
    `const { existsSync } = require("node:fs");\nconst { spawnSync } = require("node:child_process");\nconst hospedagemDoPR = ${JSON.stringify(hospedagem)} + "/pr-" + process.argv[4] + ".json";\nconst FALSO_HOSPEDAGEM = existsSync(hospedagemDoPR) ? hospedagemDoPR : ${JSON.stringify(join(hospedagem, "hospedagem.json"))};\nconst resultado = spawnSync(process.execPath, [${JSON.stringify(join(hospedagem, "bin", "gh"))}, ...process.argv.slice(2)], {\n  stdio: "inherit",\n  env: { ...process.env, FALSO_HOSPEDAGEM },\n});\nprocess.exit(resultado.status ?? 1);`,
  );
  for (const arquivo of ["gh", "gh.cmd"]) renameSync(join(pastaDoWrapper, arquivo), join(amb.raiz, "bin", arquivo));
  let numeroDoPR = 0;
  const abrirPR = (head: string, base: string): number => {
    const id = ++numeroDoPR;
    writeFileSync(
      join(hospedagem, `pr-${String(id)}.json`),
      JSON.stringify({
        prs: [{ id, head, base, titulo: "t", corpo: "c", estado: "aberto" }],
        chamadas: [],
        falha: {},
        saida: {},
      }),
    );
    return id;
  };

  /** Um repositório git de verdade com o remoto num bare local e a `main` publicada. */
  async function repositorio(pasta: string) {
    const dir = join(amb.raiz, `${pasta}-${String(proximo())}`);
    mkdirSync(dir);
    const bare = join(dir, "origin.git");
    const repo = join(dir, "repo");
    mkdirSync(repo);
    await git(dir, "init", "-q", "--bare", bare);
    await git(repo, "init", "-q", "-b", "main");
    writeFileSync(join(repo, "LEIAME"), "estresse\n");
    await git(repo, "add", "LEIAME");
    await git(repo, "commit", "-q", "-m", "início");
    await git(repo, "remote", "add", "origin", bare);
    await git(repo, "push", "-q", "origin", "main");
    return { repo, bare };
  }

  async function cadastrar(nome: string) {
    const { repo } = await repositorio(nome);
    return registrarProjeto(banco, {
      nome,
      branch_base: "main",
      chave_sonarqube: nome,
      raiz_git: repo,
      hospedagem: "github",
      etapas: [],
      verificacoes: {
        fitness: [{ nome: "f", comando: comandoQueSaiComCodigo(0), descricao: "d" }],
        linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: comandoQueSaiComCodigo(0) }],
      },
    });
  }

  const principal = await cadastrar("estresse");

  const ticket = (demanda_id: string, ticket_id: number, etapa: string, status: string, extra: object = {}) => ({
    demanda_id,
    ticket_id,
    etapa,
    estado: status,
    estado_alterado_em: em,
    criado_por: { tipo: "fabriquinha" },
    ...extra,
  });
  const rodada = (demanda_id: string, estado: string) => ({
    demanda_id,
    rodada_id: 1,
    titulo: "rodada 1",
    estado,
    estado_alterado_em: "2026-01-01T00:00:00.000Z",
    e2e: false,
    branch: `fabriquinha/${demanda_id}-1`,
  });

  const novoId = () => `I-${String(proximo())}`;

  /** Cria a demanda `estado` do projeto principal; `resto` traz tickets, rodadas, evidências... */
  function criar(estado: string, resto: object = {}, id = novoId()): string {
    gravarAgregadoPronto(banco, {
      demanda: {
        id,
        projeto: principal.nome,
        titulo: `Demanda ${id}`,
        tipo: "funcionalidade",
        descricao: "d",
        estado,
        estado_alterado_em: em,
        criada_por: { tipo: "externo", ferramenta: "claude", sessao: id },
        enviada: true,
        branch: `fabriquinha/${id}`,
      },
      tickets: [],
      decisoes: [],
      evidencias: [],
      rodadas: [],
      dependencias_rodada: [],
      criterios_citados: [],
      dependencias_ticket: [],
      caminhos_ticket: [],
      arquivos_previstos_rodada: [],
      arquivos_previstos_demanda: [],
      versoes_plano: [],
      tentativas: [],
      ...resto,
    } as unknown as AgregadoDemanda);
    return id;
  }

  /** As worktrees da demanda e da rodada 1, como o planejamento aprovado as deixa; devolve a da rodada. */
  async function worktrees(id: string): Promise<string> {
    await garantirWorktreeDemanda(ambiente, amb.raiz, principal, id, log);
    return garantirWorktreeRodada(ambiente, amb.raiz, principal, { demanda_id: id, rodada_id: 1 }, log);
  }

  /** Demanda em `em_execucao` com a rodada 1 no `estado`, as worktrees prontas (se `comWorktree`) e os tickets dados. */
  async function emExecucao(estado: string, tickets: object[], resto: object = {}, comWorktree = true) {
    const id = novoId();
    const dir = comWorktree ? await worktrees(id) : "";
    criar(
      "em_execucao",
      { rodadas: [rodada(id, estado)], tickets: tickets.map((t) => ({ ...t, demanda_id: id })), ...resto },
      id,
    );
    return { id, dir };
  }

  /** O ticket 1 `implementar` da rodada 1 com `status`, numa demanda em execução. */
  const comTicket = async (status: string, comWorktree = true) =>
    (await emExecucao("implementar", [ticket("", 1, "implementar", status, { rodada_id: 1 })], {}, comWorktree)).id;

  /** Uma sessão interativa do ticket `ticket_id` com a execução dada. */
  function abrirSessao(demanda_id: string, ticket_id: number, aberta: boolean): string {
    const sessao = `sd-${String(proximo())}`;
    comSessoesDoContexto(banco, { demanda_id, ticket_id }, (e) => ({
      ...e,
      sessoes: [{ demanda_id, ticket_id, id: sessao, modo: "interativo", conversa_referencia: sessao }],
      execucoes: [
        {
          id: `ed-${String(proximo())}`,
          trabalho_id: sessao,
          inicio: em,
          ...(aberta ? {} : { fim: em }),
          falha: false,
        },
      ],
    }));
    return sessao;
  }

  return {
    projeto: principal.nome,

    demandaEnviada() {
      const id = novoId();
      return criar("gate_demanda", { tickets: [ticket(id, 1, "entender_e_desenhar", "em_execucao")] }, id);
    },

    demandaConcluida: () => criar("concluida"),

    planejamentoPronto() {
      const id = novoId();
      const plano = {
        demanda_id: id,
        criterios: CRITERIOS,
        decisoes: [],
        rodadas: [{ demanda_id: id, rodada_id: 1, titulo: "r1", e2e: false, criterios: [CRITERIOS[0]], depende: [] }],
        tickets: [{ demanda_id: id, ticket_id: 1, rodada_id: 1, titulo: "t1", descricao: "d" }],
      };
      return criar(
        "gate_planejamento",
        {
          tickets: [ticket(id, 1, "planejar", "em_execucao")],
          evidencias: [
            {
              demanda_id: id,
              tipo: "criterios_aceite",
              dados: { criterios: CRITERIOS.map((c) => ({ id: c, dado: "d", quando: "q", entao: "e" })) },
              autor: { tipo: "externo", ferramenta: "claude", sessao: id },
              em,
            },
            { demanda_id: id, ticket_id: 1, tipo: "plano", dados: plano, autor: { tipo: "fabriquinha" }, em },
          ],
        },
        id,
      );
    },

    async rodadaComPR() {
      const id = novoId();
      const dir = await worktrees(id);
      await git(dir, "commit", "-q", "--allow-empty", "-m", "rodada 1");
      const head = (await git(dir, "rev-parse", "HEAD")).trim();
      await git(principal.raiz_git, "push", "-q", "origin", `fabriquinha/${id}`, `fabriquinha/${id}-1`);
      const pr = abrirPR(`fabriquinha/${id}-1`, `fabriquinha/${id}`);
      const url = `https://github.com/org/loja/pull/${String(pr)}`;
      criar(
        "em_execucao",
        {
          rodadas: [rodada(id, "gate_pr")],
          tickets: [
            ticket(id, 1, "implementar", "concluido", { rodada_id: 1 }),
            ticket(id, 2, "encerrar_rodada", "em_execucao", { rodada_id: 1 }),
          ],
          evidencias: [
            {
              demanda_id: id,
              ticket_id: 2,
              tipo: "pr_aberto",
              dados: { id: String(pr), url, branch: `fabriquinha/${id}-1`, head },
              autor: { tipo: "fabriquinha" },
              em,
            },
          ],
          pull_requests: [{ rodada_id: 1, numero: pr, url, head, estado: "aberto", atualizado_em: em }],
        },
        id,
      );
      return { demanda: id, rodada: `${id}.R1`, pr };
    },

    async rodadaEmAjustes(corrigida = false) {
      const { id, dir } = await emExecucao("ajustar_resultado", [
        ticket("", 1, "implementar", "concluido", { rodada_id: 1 }),
        ticket("", 2, "encerrar_rodada", "concluido", { rodada_id: 1 }),
        ticket("", 3, "ajustar_resultado", "em_execucao", { rodada_id: 1 }),
      ]);
      abrirSessao(id, 3, false);
      const marco = {
        rodada: { branch: `fabriquinha/${id}-1`, sha: (await git(dir, "rev-parse", "HEAD")).trim() },
        demanda: { branch: `fabriquinha/${id}`, sha: (await git(dir, "rev-parse", `fabriquinha/${id}`)).trim() },
      };
      writeFileSync(join(amb.raiz, "execucoes", `ajustes-${id}.R1.json`), JSON.stringify(marco));
      if (corrigida) {
        comDemanda(banco, id, (ag) =>
          registrarCorrecoesSessao(
            ag,
            {
              demanda_id: id,
              rodada_id: 1,
              ticket_id: 3,
              correcoes: [{ demanda_id: id, rodada_id: 1, ticket_id: 1, titulo: "Corrigir", descricao: "Corrigir" }],
            },
            { tipo: "agente", trabalho_id: "execucao-1" },
            { agora: em },
          ),
        );
      }
      return `${id}.R1`;
    },

    async ticketFalho() {
      const id = await comTicket("falhou", false);
      return `${id}.T1`;
    },

    async ticketAberto() {
      return `${await comTicket("aberto")}.T1`;
    },

    async sessaoParada(comWorktree = true) {
      const tickets = [ticket("", 1, "ajustar_resultado", "em_execucao", { rodada_id: 1 })];
      const { id } = await emExecucao("ajustar_resultado", tickets, {}, comWorktree);
      return abrirSessao(id, 1, false);
    },

    async sessaoRodando() {
      const tickets = [ticket("", 1, "ajustar_resultado", "em_execucao", { rodada_id: 1 })];
      const { id } = await emExecucao("ajustar_resultado", tickets, {}, false);
      return abrirSessao(id, 1, true);
    },

    projetoProprio: async () => (await cadastrar(`proprio-${String(proximo())}`)).nome,

    repositorioNovo: async () => (await repositorio("novo")).repo,

    fechar: () => {
      banco.close();
    },
  };
}
