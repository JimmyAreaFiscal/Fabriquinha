/**
 * Falso da suíte de integração do SDLC: a hospedagem (`gh` na frente do PATH, com o estado dos PRs num JSON). O pi falso
 * é o de `apoio-testes/falsos/pi_falso.ts`. Combinado com a I-244: quem precisa de mais, acrescenta aqui.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { after, type TestContext } from "node:test";
import { instalarProgramaFalsoEmNode } from "../src/modulos/programa_falso_para_teste.ts";
import { hospedagemFalsa } from "../apoio-testes/falsos/hospedagem_falsa.ts";
import { instalarDockerQueCai } from "../apoio-testes/falsos/docker_que_cai.ts";
import { type GestaoDeAmbientes, montarGestaoDeAmbientes } from "../src/modulos/ambiente/publico.ts";
import { noLog } from "../src/shared/infra/registro.ts";
import {
  configuracaoDoAmbiente,
  salvarConfiguracaoDoAmbiente,
} from "../src/shared/armazenamento/configuracao_do_ambiente.ts";
import { AmbienteContainer, ligarGestaoDeAmbientesNosModulos } from "../apoio-testes/falsos/ambiente_falso.ts";
import { Projeto } from "../src/modulos/demandas/publico.ts";
import { dirDoPiDoAuditor, type InstalacaoDoHarness, PACOTE } from "../src/shared/infra/isolamento_do_ambiente.ts";
import { levarPiFalsoParaOContainer } from "./apoio-execucao.ts";
import { type Cenario, git } from "./apoio.ts";
import { gravarProjeto } from "../apoio-testes/demandas_de_teste.ts";
import { montarDemandasDoBanco } from "../src/server/system/banco_da_fabriquinha.ts";

/** O `gh` falso (a hospedagem já testada em `apoio-testes/falsos/hospedagem_falsa.ts`) com os cenários da seção 12 nomeados. */
export function ghFalso(dir: string) {
  const h = hospedagemFalsa(dir);
  h.zerar();
  return {
    ...h,
    conflito: (id: number) => {
      h.mudar(id, { conflito: true });
    },
    checkFalho: (id: number) => {
      h.mudar(id, { checks: [{ nome: "ci", estado: "falho" }] });
    },
    mergeFalha: (stderr = "merge rejeitado pela hospedagem") => {
      h.falhar("pr merge", stderr);
    },
  };
}

/** Onde, na raiz do cenário, mora a instalação do harness do container: o pi falso, que a Fabriquinha monta em leitura. */
export const pastaDoPiFalsoNoContainer = (raiz: string) => join(raiz, "pi-falso");

/** O pi falso e o que ele importa, com o mesmo layout do repositório: no container, os imports relativos só resolvem assim. */
const ARQUIVOS_DO_PI_FALSO = [
  "apoio-testes/falsos/pi_falso.ts",
  "apoio-testes/rodando_no_windows.ts",
  "src/shared/infra/plataforma/plataforma.ts",
  "src/shared/infra/plataforma/posix.ts",
  "src/shared/infra/plataforma/windows.ts",
  "src/shared/nucleo/erros.ts",
];

/**
 * A instalação do harness do container de teste: um `pi` que roda o pi falso, já que a imagem gerada só traz Node e Git.
 * Roteiro e registro ficam em `.git/objects/pi-falso`, a única parte gravável do `.git` que o container monta.
 */
function instalarPiFalsoNoContainer(raiz: string): InstalacaoDoHarness {
  const pasta = pastaDoPiFalsoNoContainer(raiz);
  mkdirSync(pasta, { recursive: true });
  for (const arquivo of ARQUIVOS_DO_PI_FALSO) {
    mkdirSync(dirname(join(pasta, arquivo)), { recursive: true });
    copyFileSync(join(import.meta.dirname, "..", arquivo), join(pasta, arquivo));
  }
  const executavel = join(pasta, "pi");
  writeFileSync(
    executavel,
    `#!/usr/bin/env sh
pasta=$(git rev-parse --path-format=absolute --git-common-dir)/objects/pi-falso || exit 1
FALSO_PI_ROTEIRO="$pasta/pi-roteiro.json" FALSO_PI_REGISTRO="$pasta/pi-registro.jsonl" exec node ${pasta}/apoio-testes/falsos/pi_falso.ts "$@"
`,
    { mode: 0o755 },
  );
  return { comando: "pi", executavel, raiz: pasta };
}

/**
 * Faz do repositório do cenário o projeto de teste de `integracao/projeto-container/` (package.json, teste, e2e e hook
 * de commit) e o configura com esse arquivo de dependências, de onde a Fabriquinha gera a imagem. O commit já sai pelo
 * hook do projeto.
 */
export function projetoDeTesteEmContainer(c: Cenario): void {
  cpSync(join(import.meta.dirname, "projeto-container"), c.repo, { recursive: true });
  git(c.repo, "add", "-A");
  git(c.repo, "commit", "-q", "-m", "projeto de teste em container");
  git(c.repo, "push", "-q", "origin", "main");
  git(c.repo, "config", "core.hooksPath", "hooks");
  const projeto = montarDemandasDoBanco(c.banco).projeto(c.projeto);
  gravarProjeto(
    c.banco,
    Projeto.parse({
      ...projeto,
      arquivos_de_dependencias: ["package.json"],
      verificacoes: {
        preparacao: ["node --version"],
        fitness: [{ nome: "e2e", comando: "npm run e2e", descricao: "o programa imprime a soma" }],
        linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "npm test" }],
      },
    }),
  );
}

/**
 * Liga o Ambiente `container` do serviço: a gestão de Ambientes do cenário, montada como a composição a monta (com a
 * Configuração lida do banco), o `auth.json` do pi que o container recebe e o pi falso do harness, que devolve com a
 * gestão. Ao fim do teste, elimina os containers que o cenário criou. `portaDaApi` é a única porta do host que o
 * container alcança; só o teste da rede põe um servidor nela. O docker que o serviço chama é o `dockerQueCai`, que o
 * teste derruba e religa; `subirDeNovo` para a gestão e monta outra sobre o mesmo banco, como o serviço que sobe depois.
 */
export async function ligarContainerAoCenario(t: TestContext, c: Cenario, portaDaApi = 1) {
  writeFileSync(join(dirDoPiDoAuditor(), "auth.json"), "{}");
  const instalacaoDoPi = instalarPiFalsoNoContainer(c.raiz);
  const dockerQueCai = instalarDockerQueCai(mkdtempSync(join(tmpdir(), "docker-que-cai-")));
  salvarConfiguracaoDoAmbiente(c.banco, {
    tipo: "container",
    memoria_maxima_mb: 1024,
    cpus: 1,
    ociosidade_para_eliminar_min: 60,
    conjunto: "variavel",
    capacidade_do_conjunto: null,
    minimo_do_conjunto: 0,
  });
  const montadas: GestaoDeAmbientes[] = [];
  const containersDoCenario = new Set<string>();
  const montarGestao = async (): Promise<GestaoDeAmbientes> => {
    const montada = await montarGestaoDeAmbientes({
      banco: c.banco,
      configuracao: () => configuracaoDoAmbiente(c.banco),
      servico: {
        raiz: c.raiz,
        porta_da_api: portaDaApi,
        home_do_usuario: c.raiz,
        pacote_do_harness: PACOTE,
        instalacao_do_harness: () => instalacaoDoPi,
        dir_do_harness_do_auditor: dirDoPiDoAuditor(),
      },
      registrarErro: noLog,
    });
    montadas.push(montada);
    return {
      listar: () => montada.listar(),
      async alocar(ocupante, projeto) {
        const ambiente = await montada.alocar(ocupante, projeto);
        if (ambiente instanceof AmbienteContainer) {
          containersDoCenario.add(ambiente.container_id);
          dockerQueCai.incluir(ambiente.container_id);
        }
        return ambiente;
      },
      conjuntoConferidoComODocker: () => montada.conjuntoConferidoComODocker(),
      ocupantesNaFilaDeEspera: () => montada.ocupantesNaFilaDeEspera(),
      ambienteDo: (ocupante) => montada.ambienteDo(ocupante),
      limpar: (id) => montada.limpar(id),
      deletar: (id) => montada.deletar(id),
      parar: () => montada.parar(),
    };
  };
  let gestao = await montarGestao();
  ligarGestaoDeAmbientesNosModulos(gestao);
  const piDoContainer = levarPiFalsoParaOContainer(join(c.repo, ".git", "objects", "pi-falso"));
  t.after(async () => {
    ligarGestaoDeAmbientesNosModulos();
    for (const montada of montadas) await montada.parar();
    dockerQueCai.religar();
    for (const containerId of containersDoCenario)
      execFileSync("docker", ["rm", "--force", containerId], { stdio: "ignore" }); // NOSONAR
    dockerQueCai.desinstalar();
  });
  return {
    pi: piDoContainer,
    gestao,
    dockerQueCai,
    subirDeNovo: async (): Promise<GestaoDeAmbientes> => {
      await gestao.parar();
      gestao = await montarGestao();
      ligarGestaoDeAmbientesNosModulos(gestao);
      return gestao;
    },
  };
}

/**
 * Uma raiz nova para o cenário, na home: o Docker Desktop só compartilha com o container as pastas dela, e o cenário
 * monta a worktree, o `.git` e as sessões. `criarCenario` a apaga ao fim do teste. O home vem do sistema, e não do
 * `HOME`, que o harness dos testes troca por uma pasta temporária.
 */
export function raizCompartilhadaComODocker(): string {
  const pasta = join(userInfo().homedir, ".cache");
  mkdirSync(pasta, { recursive: true });
  return mkdtempSync(join(pasta, "teste-com-docker-"));
}

/** O `sonar-scanner` falso (na frente do PATH, em `bin`) e o SonarQube falso: o scanner informa a tarefa e o servidor não acusa issue. */
export async function instalarSonarFalso(bin: string): Promise<void> {
  instalarProgramaFalsoEmNode(
    bin,
    "sonar-scanner",
    `const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const prefixo = "-Dsonar.working.directory=";
const argumento = process.argv.find((a) => a.startsWith(prefixo));
writeFileSync(join(argumento.slice(prefixo.length), "report-task.txt"), "ceTaskId=AX1\\n");`,
  );
  const servidor = createServer((req, res) => {
    const pathname = (req.url ?? "").split("?")[0];
    const corpo =
      pathname === "/api/system/status"
        ? { status: "UP" }
        : pathname === "/api/ce/task"
          ? { task: { status: "SUCCESS" } }
          : { paging: { total: 0 }, issues: [] };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(corpo));
  });
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  process.env.SONAR_HOST_URL = `http://127.0.0.1:${String((servidor.address() as AddressInfo).port)}`;
  process.env.SONAR_TOKEN = "segredo";
  after(() => {
    servidor.close();
  });
}
