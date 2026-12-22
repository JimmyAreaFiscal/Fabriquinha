import assert from "node:assert/strict";
import { INSTALACAO_DO_PI_FALSO } from "../../../../../apoio-testes/falsos/pi_falso.ts";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test as testeDoNode, type TestContext } from "node:test";
import { setImmediate, setTimeout } from "node:timers/promises";
import { instalarDockerFalso, PULAR_DOCKER_FALSO_NO_WINDOWS } from "../../../../../apoio-testes/falsos/docker_falso.ts";
import {
  inserirAmbienteAlocado,
  liberarAmbiente,
  lerNomeDaInstancia,
  listarAmbientes,
} from "../../sandboxes/armazenamento/ambientes.ts";
import { ErroDeConjuntoNaoConferido, ErroDeRegra, ErroExterno } from "../../../../shared/nucleo/erros.ts";
import { type EspacoDeTrabalho, espacoDaDemanda } from "../../../repositorio/publico.ts";
import { espacoDaRodada, ocupanteDoAmbiente, rodarGit } from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { Projeto } from "../../../demandas/publico.ts";
import { ConfiguracaoDoAmbiente } from "../../../../shared/nucleo/configuracao_do_ambiente.ts";
import { relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import { pastasDoAmbiente } from "../../sandboxes/infra/pastas_do_ambiente.ts";
import { CredenciaisDosContainers } from "../../sandboxes/publico.ts";
import { AmbienteContainer } from "../infra/container/ambiente_container.ts";
import { AmbienteHostLocal } from "../infra/host_local/ambiente_host_local.ts";
import { montarGestaoDeAmbientes } from "./gestao_de_ambientes.ts";
import { PACOTE } from "../../../../shared/infra/isolamento_do_ambiente.ts";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";

const test = (nome: string, corpo: (t: TestContext) => void | Promise<void>) => {
  void testeDoNode(nome, { skip: PULAR_DOCKER_FALSO_NO_WINDOWS }, corpo);
};

const base = mkdtempSync(join(tmpdir(), "fabriquinha-conjunto-"));
const dirDoPiDoAuditorDoTeste = join(base, "pi-do-auditor");
mkdirSync(dirDoPiDoAuditorDoTeste);
writeFileSync(join(dirDoPiDoAuditorDoTeste, "auth.json"), "{}");
process.env.PI_CODING_AGENT_DIR = dirDoPiDoAuditorDoTeste;
after(() => {
  rmSync(base, { recursive: true, force: true });
});

writeFileSync(join(base, "package.json"), "{}");
writeFileSync(join(base, "package-lock.json"), "{}");
writeFileSync(join(base, "requirements.txt"), "requests\n");
rodarGit(base, "init", "-q", "-b", "main");
rodarGit(base, "add", "package.json", "package-lock.json", "requirements.txt");
rodarGit(base, "commit", "-q", "-m", "dependências");
rodarGit(base, "update-ref", "refs/remotes/origin/main", "HEAD");
const projetoComDependencias = (arquivo?: string) =>
  Projeto.parse({
    nome: "loja",
    raiz_git: base,
    branch_base: "main",
    hospedagem: "github",
    chave_sonarqube: "Loja",
    ...(arquivo && { arquivos_de_dependencias: [arquivo] }),
  });
const projeto = projetoComDependencias("package.json");
const noConjunto = (espaco: EspacoDeTrabalho) => ocupanteDoAmbiente(espaco, base, projeto.nome);
const espacoA = noConjunto(espacoDaDemanda(projeto, "I-1", base));
const espacoB = noConjunto(espacoDaRodada(projeto, "I-1", 2, base));
const SERVICO = {
  raiz: base,
  porta_da_api: 4999,
  home_do_usuario: base,
  pacote_do_harness: PACOTE,
  instalacao_do_harness: () => INSTALACAO_DO_PI_FALSO,
  dir_do_harness_do_auditor: dirDoPiDoAuditorDoTeste,
};
const LIMITES = { tipo: "container", memoria_maxima_mb: 768, cpus: 1.5 };

/** O container alocado que a gestão devolve, com o id do docker. */
function comoContainer(ambiente: unknown): AmbienteContainer {
  assert.ok(ambiente instanceof AmbienteContainer);
  return ambiente;
}

/** Espera a manutenção que o relógio do conjunto disparou, que roda o docker (falso) de verdade e que o teste não tem como aguardar. */
async function esperarAManutencaoDoConjunto(manutencaoConcluida: () => boolean): Promise<void> {
  for (let tentativa = 0; !manutencaoConcluida() && tentativa < 200; tentativa++) await setTimeout(25);
  assert.ok(manutencaoConcluida());
}

/**
 * Avança um minuto do relógio falso e espera terminar a manutenção que ele disparou na gestão dona de `registrarErro`: a
 * gestão descarta a batida que chega com a anterior em andamento. Manter as credenciais é o último passo da manutenção, e
 * o `setImmediate` deixa a gestão dá-la por encerrada.
 */
async function avancarUmMinutoAteOFimDaManutencao(
  t: TestContext,
  registrarErro: (erro: unknown) => void,
): Promise<void> {
  const espiaoDasCredenciais = t.mock.method(CredenciaisDosContainers.prototype, "manter");
  const chamadaDestaGestao = () =>
    espiaoDasCredenciais.mock.calls.find(({ arguments: [, registrador] }) => registrador === registrarErro);
  t.mock.timers.tick(60_000);
  while (!chamadaDestaGestao()) await setTimeout(5);
  await chamadaDestaGestao()?.result;
  await setImmediate();
  espiaoDasCredenciais.mock.restore();
}

let cenarios = 0;
async function cenario({
  relogio = relogioFixo("2026-11-13T10:00:00.000Z"),
  tipo = "container",
  servico = SERVICO,
} = {}) {
  const pastaDoDocker = join(base, `docker-${String(++cenarios)}`);
  const docker = instalarDockerFalso(pastaDoDocker);
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  const configuracao = { atual: ConfiguracaoDoAmbiente.parse({ ...LIMITES, tipo }) };
  const erros: unknown[] = [];
  const registrarErro = (erro: unknown) => {
    erros.push(erro);
  };
  const gestao = await montarGestaoDeAmbientes({
    banco,
    configuracao: () => configuracao.atual,
    servico,
    relogio,
    registrarErro,
  });
  after(() => gestao.parar());
  const chamadasDaMontagem = docker.registro().length;
  const chamadasDepoisDaMontagem = () => docker.registro().slice(chamadasDaMontagem);
  const criacoes = () =>
    docker.registro().filter(([comando, opcao]) => (comando === "run" && opcao !== "--rm") || comando === "create");
  const alocar = async (ocupante = espacoA, doProjeto = projeto) =>
    comoContainer(await gestao.alocar(ocupante, doProjeto));
  const avancarUmMinuto = (t: TestContext) => avancarUmMinutoAteOFimDaManutencao(t, registrarErro);
  return {
    docker,
    banco,
    gestao,
    configuracao,
    erros,
    criacoes,
    alocar,
    pastaDoDocker,
    chamadasDepoisDaMontagem,
    avancarUmMinuto,
  };
}

/** Uma segunda montagem sobre o mesmo banco e o mesmo docker: o serviço que sobe de novo. */
async function subirDeNovo(banco: DatabaseSync, tipo = "container") {
  const erros: unknown[] = [];
  const gestao = await montarGestaoDeAmbientes({
    banco,
    configuracao: () => ConfiguracaoDoAmbiente.parse({ ...LIMITES, tipo }),
    servico: SERVICO,
    registrarErro: (erro) => erros.push(erro),
  });
  after(() => gestao.parar());
  return { gestao, erros };
}

test("alocar sem ambiente cria o container com os limites da configuração e grava alocado", async () => {
  const { docker, banco, alocar } = await cenario();
  const ambiente = await alocar();
  const [gravado] = listarAmbientes(banco);
  assert.equal(gravado?.estado, "alocado");
  assert.equal(gravado.alocado_para, "I-1");
  assert.match(gravado.imagem, /^fabriquinha\/loja:[0-9a-f]{64}$/);
  assert.equal(ambiente.id, gravado.id);
  const [container] = docker.containers();
  assert.equal(container?.id, ambiente.container_id);
  assert.equal(container.memoria, 768 * 1048576);
  assert.equal(container.cpus, 1.5);
  assert.equal(container.rotulos["fabriquinha.ambiente"], ambiente.id);
});

test("alocar cria o container com a pasta das worktrees do projeto, o .git e só as pastas próprias de sessão e de execução montados", async () => {
  const { docker, alocar } = await cenario();
  const ambiente = await alocar(espacoB);
  const montagens = (docker.containers()[0]?.montagens ?? []).map((montagem) => montagem.split(":").slice(0, 2));
  const { sessoes, execucoes } = pastasDoAmbiente(base, ambiente.id);
  const origens = montagens.map(([origem]) => origem);
  assert.ok(origens.includes(join(base, "worktrees", "loja")), "a pasta das worktrees do projeto");
  assert.ok(origens.includes(join(base, ".git")), "o .git do projeto");
  assert.deepEqual(
    montagens.filter(([, destino]) => destino === join(base, "sessoes")),
    [[sessoes, join(base, "sessoes")]],
  );
  assert.deepEqual(
    montagens.filter(([, destino]) => destino === join(base, "execucoes")),
    [[execucoes, join(base, "execucoes")]],
    "onde mora o FABRIQUINHA_SAIDA",
  );
  assert.ok(
    !origens.includes(join(base, "sessoes")) && !origens.includes(join(base, "execucoes")),
    "nunca a pasta inteira",
  );
  assert.ok(
    !origens.includes(espacoDaRodada(projeto, "I-1", 2, base).pasta),
    "a worktree do Espaço não é montada: o git do container a cria",
  );
});

test("limpar tira do container as sessões e execuções do Espaço: o próximo Espaço não as vê, e o core ainda as lê", async () => {
  const { gestao, alocar } = await cenario();
  const ambiente = await alocar();
  mkdirSync(join(base, "execucoes", "E-501", "saida"), { recursive: true });
  mkdirSync(join(base, "sessoes", "s-501"), { recursive: true });
  ambiente.abrigarProcesso(join(base, "execucoes", "E-501"), "s-501");
  writeFileSync(join(base, "sessoes", "s-501", "2026_s-501.jsonl"), "do espaço A\n");
  const { sessoes, execucoes } = pastasDoAmbiente(base, ambiente.id);
  assert.ok(
    existsSync(join(sessoes, "s-501")) && existsSync(join(execucoes, "E-501")),
    "dentro, enquanto o Espaço usa",
  );

  await gestao.limpar(ambiente.id);
  const outroEspaco = await alocar(espacoB);
  assert.notEqual(outroEspaco.container_id, ambiente.container_id, "o outro Espaço recebe um container novo");
  assert.equal(
    existsSync(join(sessoes, "s-501")) || existsSync(join(execucoes, "E-501")),
    false,
    "o outro Espaço não as vê",
  );
  assert.equal(readlinkSync(join(base, "sessoes", "s-501")), join(base, "espacos", "I-1", "sessoes", "s-501"));
  assert.equal(readFileSync(join(base, "sessoes", "s-501", "2026_s-501.jsonl"), "utf8"), "do espaço A\n");
  assert.ok(existsSync(join(base, "execucoes", "E-501", "saida")));
});

test("o container novo para outra demanda do projeto tem as worktrees dela montadas", async () => {
  const { docker, banco, gestao, alocar, criacoes } = await cenario();
  const primeiro = await alocar();
  await gestao.limpar(primeiro.id);
  const espacoDeOutraDemanda = noConjunto(espacoDaDemanda(projeto, "I-2", base));
  const segundo = await alocar(espacoDeOutraDemanda);
  assert.notEqual(segundo.container_id, primeiro.container_id);
  assert.equal(criacoes().length, 2);
  assert.equal(listarAmbientes(banco)[0]?.alocado_para, "I-2");
  const origens = (docker.containers()[0]?.montagens ?? []).map((montagem) => montagem.split(":")[0] ?? "");
  const montadas = (caminho: string) => origens.some((origem) => caminho.startsWith(`${origem}/`));
  assert.ok(montadas(espacoDaDemanda(projeto, "I-2", base).pasta), "a worktree da outra demanda");
  const destinos = (docker.containers()[0]?.montagens ?? []).map((montagem) => montagem.split(":")[1] ?? "");
  assert.ok(destinos.includes(join(base, "execucoes")), "onde o container vê a pasta de qualquer processo do Espaço");
});

test("alocar duas vezes para o mesmo Espaço devolve o mesmo container", async () => {
  const { alocar, criacoes } = await cenario();
  const primeiro = await alocar();
  assert.equal((await alocar()).container_id, primeiro.container_id);
  assert.equal(criacoes().length, 1);
});

test("alocar e a liberação que falha gravam o instante do relógio recebido", async () => {
  const { docker, banco, gestao, alocar } = await cenario({ relogio: relogioFixo("2026-01-02T03:04:05.000Z") });
  const ambiente = await alocar();
  assert.equal(listarAmbientes(banco)[0]?.criado_em, "2026-01-02T03:04:05.000Z");
  docker.falharComando("rm", "docker travado");
  await gestao.limpar(ambiente.id);
  assert.equal(listarAmbientes(banco)[0]?.liberado_em, "2026-01-02T03:04:05.000Z");
});

test("no host_local, ou para o projeto sem arquivos de dependências, alocar devolve o Ambiente do serviço sem tocar o docker", async () => {
  const { gestao, configuracao, chamadasDepoisDaMontagem } = await cenario();
  const doServico = await gestao.alocar(espacoA, projetoComDependencias());
  assert.ok(doServico instanceof AmbienteHostLocal);
  configuracao.atual = { ...configuracao.atual, tipo: "host_local" };
  assert.equal(await gestao.alocar(espacoA, projeto), doServico);
  assert.deepEqual(chamadasDepoisDaMontagem(), []);
});

test("limpar elimina o container; o próximo alocar cria outro com instante posterior", async () => {
  const { relogio, aos } = relogioQueAvanca();
  const { docker, banco, gestao, alocar, criacoes } = await cenario({ relogio });
  const primeiro = await alocar();
  const [gravadoAntes] = listarAmbientes(banco);
  assert.ok(gravadoAntes);
  await gestao.limpar(primeiro.id);
  assert.deepEqual(listarAmbientes(banco), []);
  assert.deepEqual(docker.containers(), []);
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(primeiro.id)?.estado, "eliminado");
  assert.ok(docker.registro().some(([comando, , id]) => comando === "rm" && id === primeiro.container_id));

  aos(1);
  const segundo = await alocar(espacoB);
  assert.notEqual(segundo.container_id, primeiro.container_id);
  const [gravadoDepois] = listarAmbientes(banco);
  assert.ok(gravadoDepois);
  assert.ok(gravadoDepois.criado_em > gravadoAntes.criado_em);
  assert.equal(listarAmbientes(banco)[0]?.alocado_para, "I-1.R2");
  assert.equal(criacoes().length, 2);
});

test("limpar o Ambiente do serviço, o desconhecido ou o já eliminado não faz nada", async () => {
  const { docker, banco, gestao, alocar, chamadasDepoisDaMontagem } = await cenario();
  await gestao.limpar(gestao.ambienteDo().id);
  await gestao.limpar("desconhecido");
  assert.deepEqual(chamadasDepoisDaMontagem(), []);
  const ambiente = await alocar();
  await gestao.limpar(ambiente.id);
  const chamadasAntes = docker.registro().length;
  await gestao.limpar(ambiente.id);
  assert.equal(docker.registro().length, chamadasAntes);
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(ambiente.id)?.estado, "eliminado");
});

test("limpar com o rm falhando grava sujo, e ninguém recebe esse container", async () => {
  const { docker, banco, gestao, alocar, pastaDoDocker } = await cenario();
  const primeiro = await alocar();
  docker.falharComando("rm", "container travado");
  await gestao.limpar(primeiro.id);
  rmSync(join(pastaDoDocker, "falhas", "rm"));
  assert.equal(listarAmbientes(banco)[0]?.estado, "sujo");
  const segundo = await alocar(espacoB);
  assert.notEqual(segundo.container_id, primeiro.container_id);
});

test("deletar remove o container e grava eliminado, mas só do sujo", async () => {
  const { docker, banco, gestao, alocar } = await cenario();
  const ambiente = await alocar();
  await assert.rejects(gestao.deletar(ambiente.id), /alocado/);
  liberarAmbiente(banco, ambiente.id, "sujo", "2026-11-13T10:00:00.000Z");
  await gestao.deletar(ambiente.id);
  assert.deepEqual(docker.containers(), []);
  assert.deepEqual(listarAmbientes(banco), []);
  const gravado = banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(ambiente.id);
  assert.equal(gravado?.estado, "eliminado");
  await assert.rejects(gestao.deletar(ambiente.id), /não existe/);
});

test("no host_local, deletar ainda elimina o container que sobrou do tipo container, e o alocado é recusado", async () => {
  const { docker, banco, gestao, alocar, configuracao } = await cenario();
  const sobra = await alocar();
  const alocado = await alocar(espacoB);
  liberarAmbiente(banco, sobra.id, "sujo", "2026-11-13T10:00:00.000Z");
  configuracao.atual = { ...configuracao.atual, tipo: "host_local" };
  await assert.rejects(gestao.deletar(alocado.id), ErroDeRegra);
  await gestao.deletar(sobra.id);
  assert.deepEqual(
    listarAmbientes(banco).map(({ id }) => id),
    [alocado.id],
  );
  assert.deepEqual(
    docker.containers().map(({ id }) => id),
    [alocado.container_id],
  );
});

test("dois alocar após uma liberação recebem containers novos e diferentes", async () => {
  const { banco, gestao, alocar } = await cenario();
  const inicial = await alocar();
  await gestao.limpar(inicial.id);
  const [primeiro, segundo] = await Promise.all([
    alocar(espacoB),
    alocar(noConjunto(espacoDaDemanda(projeto, "I-2", base))),
  ]);
  assert.notEqual(primeiro.container_id, segundo.container_id);
  assert.ok(![primeiro.container_id, segundo.container_id].includes(inicial.container_id));
  assert.equal(listarAmbientes(banco).filter(({ estado }) => estado === "alocado").length, 2);
});

test("dois alocar ao mesmo tempo para o mesmo Espaço recebem o mesmo container, sem criar outro", async () => {
  const { gestao, docker } = await cenario();
  const resultados = await Promise.allSettled([gestao.alocar(espacoA, projeto), gestao.alocar(espacoA, projeto)]);
  assert.deepEqual(
    resultados.map(({ status }) => status),
    ["fulfilled", "fulfilled"],
  );
  assert.equal(docker.containers().length, 1);
});

/** O relógio que o teste avança para comparar os instantes de criação. */
function relogioQueAvanca() {
  let instante = "2026-11-13T10:00:00.000Z";
  return {
    relogio: { agora: () => instante },
    aos: (minuto: number) => {
      instante = new Date(Date.parse("2026-11-13T10:00:00.000Z") + minuto * 60_000).toISOString();
    },
  };
}

test("a cada minuto a gestão tenta eliminar os sujos novamente e preserva o alocado", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { docker, banco, gestao, alocar, pastaDoDocker, avancarUmMinuto } = await cenario();
  const outroSujo = await alocar();
  const sujo = await alocar(espacoB);
  const ocupado = await alocar(noConjunto(espacoDaDemanda(projeto, "I-3", base)));
  liberarAmbiente(banco, outroSujo.id, "sujo", "2026-11-13T10:00:00.000Z");
  docker.falharComando("rm", "docker travado");
  await gestao.limpar(sujo.id);
  const tentativas = () => docker.registro().filter(([comando]) => comando === "rm").length;

  for (const total of [3, 5]) {
    await avancarUmMinuto(t);
    assert.equal(tentativas(), total);
    assert.equal(listarAmbientes(banco).find(({ id }) => id === sujo.id)?.estado, "sujo");
  }

  rmSync(join(pastaDoDocker, "falhas", "rm"));
  await avancarUmMinuto(t);
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(sujo.id)?.estado, "eliminado");
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(outroSujo.id)?.estado, "eliminado");
  assert.deepEqual(
    listarAmbientes(banco).map(({ id }) => id),
    [ocupado.id],
  );
  assert.deepEqual(
    docker.containers().map(({ id }) => id),
    [ocupado.container_id],
  );
});

test("a manutenção só roda no container, uma por vez, e a falha de rm preserva o sujo sem lançar", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { docker, banco, gestao, alocar, configuracao, erros, pastaDoDocker } = await cenario();
  const ambiente = await alocar();
  docker.falharComando("rm", "docker travado");
  await gestao.limpar(ambiente.id);
  configuracao.atual = { ...configuracao.atual, tipo: "host_local" };
  t.mock.timers.tick(60_000);
  assert.equal(listarAmbientes(banco).length, 1, "no host_local, o conjunto fica como está");

  configuracao.atual = { ...configuracao.atual, tipo: "container" };
  docker.falharComando("rm", "docker travado");
  t.mock.timers.tick(60_000);
  t.mock.timers.tick(60_000);
  await gestao.parar();
  rmSync(join(pastaDoDocker, "falhas", "rm"));
  assert.equal(docker.registro().filter(([comando]) => comando === "rm").length, 2);
  assert.equal(listarAmbientes(banco)[0]?.estado, "sujo");
  assert.deepEqual(erros, []);
});

test("a batida cuja Configuração não se lê vai para o registro de erros, sem lançar", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { gestao, configuracao, erros } = await cenario();
  const ilegivel = new Error("database is not open");
  Object.defineProperty(configuracao, "atual", {
    get: () => {
      throw ilegivel;
    },
  });
  t.mock.timers.tick(60_000);
  await gestao.parar();
  assert.deepEqual(erros, [ilegivel]);
});

test("na capacidade, o ocupante espera na fila da gestão e parar rejeita a espera", async () => {
  const { gestao, configuracao, alocar } = await cenario();
  configuracao.atual = ConfiguracaoDoAmbiente.parse({ ...LIMITES, capacidade_do_conjunto: 1 });
  const ambiente = await alocar();
  const espera = gestao.alocar(espacoB, projeto);
  const rejeitada = assert.rejects(espera, (erro) => erro instanceof ErroExterno && erro.message.includes("parando"));
  while (gestao.ocupantesNaFilaDeEspera().length === 0) await setTimeout(5);
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), [espacoB.dono]);

  await gestao.parar();
  await rejeitada;
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), []);
  assert.equal(gestao.ambienteDo(espacoA.dono).id, ambiente.id);
});

test("na capacidade, liberar acorda o primeiro da fila, que recebe um container novo antes do segundo", async () => {
  const { gestao, configuracao, alocar } = await cenario();
  configuracao.atual = ConfiguracaoDoAmbiente.parse({ ...LIMITES, capacidade_do_conjunto: 1 });
  const ambiente = await alocar();
  const espera = gestao.alocar(espacoB, projeto);
  while (gestao.ocupantesNaFilaDeEspera().length === 0) await setTimeout(5);

  const segundaEspera = gestao.alocar({ ...espacoA, dono: "I-3" }, projeto);
  while (gestao.ocupantesNaFilaDeEspera().length < 2) await setTimeout(5);
  await gestao.limpar(ambiente.id);
  const primeiroDaFila = comoContainer(await espera);
  assert.notEqual(primeiroDaFila.container_id, ambiente.container_id);
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), ["I-3"]);
  await gestao.limpar(primeiroDaFila.id);
  const segundoDaFila = comoContainer(await segundaEspera);
  assert.notEqual(segundoDaFila.container_id, primeiroDaFila.container_id);
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), []);
});

test("na capacidade, a manutenção elimina o sujo e acorda o primeiro da fila para criar um container novo", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { docker, banco, gestao, alocar, configuracao, pastaDoDocker, avancarUmMinuto } = await cenario();
  configuracao.atual = ConfiguracaoDoAmbiente.parse({ ...LIMITES, capacidade_do_conjunto: 1 });
  const antigo = await alocar();
  docker.falharComando("rm", "docker travado");
  await gestao.limpar(antigo.id);
  const espera = gestao.alocar(espacoB, projeto);
  while (gestao.ocupantesNaFilaDeEspera().length === 0) await setTimeout(5);
  await avancarUmMinuto(t);
  assert.equal(docker.registro().filter(([comando]) => comando === "rm").length, 2);
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), [espacoB.dono]);
  assert.equal(listarAmbientes(banco)[0]?.estado, "sujo");

  rmSync(join(pastaDoDocker, "falhas", "rm"));
  t.mock.timers.tick(60_000);
  const recebido = comoContainer(await espera);
  assert.notEqual(recebido.container_id, antigo.container_id);
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(antigo.id)?.estado, "eliminado");
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), []);
  assert.deepEqual(
    docker.containers().map(({ id }) => id),
    [recebido.container_id],
  );
});

test("parar desliga as novas tentativas de eliminar o sujo", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { docker, banco, gestao, alocar, pastaDoDocker } = await cenario();
  const ambiente = await alocar();
  docker.falharComando("rm", "docker travado");
  await gestao.limpar(ambiente.id);
  await gestao.parar();
  rmSync(join(pastaDoDocker, "falhas", "rm"));
  const chamadasAntes = docker.registro().length;
  t.mock.timers.tick(60_000);
  await gestao.parar();
  assert.equal(listarAmbientes(banco)[0]?.estado, "sujo");
  assert.equal(docker.registro().length, chamadasAntes);
});

test("deletar um sujo enquanto alocar cria outro nunca entrega um container que sumiu", async () => {
  const { docker, banco, gestao, alocar } = await cenario();
  const inicial = await alocar();
  liberarAmbiente(banco, inicial.id, "sujo", "2026-11-13T10:00:00.000Z");
  const eliminacao = gestao.deletar(inicial.id);
  const alocado = await alocar(espacoB);
  await eliminacao;
  assert.notEqual(alocado.container_id, inicial.container_id);
  assert.deepEqual(
    docker.containers().map(({ id }) => id),
    [alocado.container_id],
  );
  assert.deepEqual(
    listarAmbientes(banco).map(({ id, container_id }) => ({ id, container_id })),
    [{ id: alocado.id, container_id: alocado.container_id }],
  );
});

test("deletar com o docker falhando deixa a linha eliminado e o container órfão para a próxima subida", async () => {
  const { docker, banco, gestao, alocar, pastaDoDocker } = await cenario();
  const ambiente = await alocar();
  docker.falharComando("rm", "docker travado");
  await gestao.limpar(ambiente.id);
  assert.equal(listarAmbientes(banco)[0]?.estado, "sujo");
  await assert.rejects(gestao.deletar(ambiente.id), /docker travado/);
  assert.deepEqual(listarAmbientes(banco), []);
  assert.equal(docker.containers().length, 1);
  rmSync(join(pastaDoDocker, "falhas", "rm"));
  await subirDeNovo(banco);
  assert.deepEqual(docker.containers(), []);
});

test("na subida elimina o órfão da própria instância, dá baixa no que o docker perdeu e nunca toca o que não tem o rótulo dela", async () => {
  const { docker, banco, alocar, pastaDoDocker } = await cenario();
  await alocar();
  const perdido = await alocar(espacoB);
  const orfao = docker.semearContainer({
    rotulos: { "fabriquinha.ambiente": "orfao", "fabriquinha.instancia": lerNomeDaInstancia(banco) },
  });
  const deOutraInstancia = docker.semearContainer({
    rotulos: { "fabriquinha.ambiente": "x", "fabriquinha.instancia": "fab-bbbb" },
  });
  const antigo = docker.semearContainer({ rotulos: { "fabriquinha.ambiente": "antigo" } });
  const sonar = docker.semearContainer({ imagem: "sonarqube" });
  const doUsuario = docker.semearContainer({ imagem: "postgres", rotulos: { dono: "usuario" } });
  rmSync(join(pastaDoDocker, "containers", perdido.container_id));
  const chamadasAntes = docker.registro().length;

  await subirDeNovo(banco);

  assert.deepEqual(
    docker
      .containers()
      .map(({ id }) => id)
      .sort(),
    [sonar.id, doUsuario.id, deOutraInstancia.id, antigo.id].sort(),
  );
  assert.deepEqual(listarAmbientes(banco), []);
  const chamadas = docker.registro().slice(chamadasAntes);
  assert.ok(chamadas.some((argumentos) => argumentos.includes(orfao.id)));
  for (const intocavel of [sonar.id, doUsuario.id, deOutraInstancia.id, antigo.id])
    assert.equal(
      chamadas.some((argumentos) => argumentos.includes(intocavel)),
      false,
    );
});

test("na subida do host_local o docker nunca é chamado", async () => {
  const { docker, banco, alocar } = await cenario();
  await alocar();
  const chamadasAntes = docker.registro().length;
  const { gestao } = await subirDeNovo(banco, "host_local");
  assert.equal(docker.registro().length, chamadasAntes);
  assert.equal(gestao.conjuntoConferidoComODocker(), true);
});

test("com o docker fora do ar na subida, a gestão sobe sem alocar; quando ele responde, a manutenção periódica confere o conjunto e libera a alocação", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { docker, banco, alocar } = await cenario();
  const ambiente = await alocar();
  docker.pararDocker();
  const erros: unknown[] = [];
  const gestao = await montarGestaoDeAmbientes({
    banco,
    configuracao: () => ConfiguracaoDoAmbiente.parse(LIMITES),
    servico: SERVICO,
    registrarErro: (erro) => erros.push(erro),
  });
  after(() => gestao.parar());
  assert.match(String(erros), /Cannot connect to the Docker daemon/);
  assert.equal(listarAmbientes(banco)[0]?.estado, "alocado", "sem o docker, nada é conferido");
  await assert.rejects(gestao.alocar(espacoB, projeto), (erro) => erro instanceof ErroDeConjuntoNaoConferido);
  assert.equal(gestao.conjuntoConferidoComODocker(), false);
  assert.ok(gestao.ambienteDo("I-1") instanceof AmbienteContainer);

  t.mock.timers.tick(60_000);
  await esperarAManutencaoDoConjunto(() => erros.length === 2);
  assert.equal(listarAmbientes(banco)[0]?.estado, "alocado");

  docker.religarDocker();
  t.mock.timers.tick(60_000);
  await esperarAManutencaoDoConjunto(() => gestao.conjuntoConferidoComODocker());
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(ambiente.id)?.estado, "eliminado");
  assert.deepEqual(docker.containers(), []);
  assert.notEqual(comoContainer(await gestao.alocar(espacoB, projeto)).container_id, ambiente.container_id);

  const chamadasAntes = docker.registro().length;
  t.mock.timers.tick(60_000);
  await gestao.parar();
  assert.equal(
    docker
      .registro()
      .slice(chamadasAntes)
      .some(([comando]) => comando === "ps"),
    false,
    "conferido, a manutenção periódica só elimina parados e mantém credenciais",
  );
});

test("na subida o container parado é eliminado: as sessões do ocupante vão para o Espaço e ele recebe um container novo", async () => {
  const { docker, banco, alocar } = await cenario();
  const ambiente = await alocar();
  mkdirSync(join(base, "sessoes", "s-601"), { recursive: true });
  ambiente.abrigarProcesso(join(base, "execucoes", "E-601"), "s-601");
  writeFileSync(join(base, "sessoes", "s-601", "2026_s-601.jsonl"), "do espaço A\n");
  const sujo = await alocar(espacoB);
  liberarAmbiente(banco, sujo.id, "sujo", "2026-11-13T10:00:00.000Z");
  docker.pararContainer(ambiente.container_id);
  docker.pararContainer(sujo.container_id);

  const { gestao } = await subirDeNovo(banco);

  assert.deepEqual(listarAmbientes(banco), [], "os dois parados saíram do inventário");
  assert.deepEqual(docker.containers(), []);
  assert.equal(readlinkSync(join(base, "sessoes", "s-601")), join(base, "espacos", "I-1", "sessoes", "s-601"));
  assert.equal(readFileSync(join(base, "sessoes", "s-601", "2026_s-601.jsonl"), "utf8"), "do espaço A\n");
  const novo = comoContainer(await gestao.alocar(espacoA, projeto));
  assert.notEqual(novo.container_id, ambiente.container_id);
});

test("o container parado e religado fora da Fabriquinha não é entregue: o ocupante recebe um novo, com as regras de rede", async () => {
  const { docker, banco, alocar } = await cenario();
  const alocadoReligado = await alocar(espacoB);
  docker.pararContainer(alocadoReligado.container_id);
  docker.religarContainer(alocadoReligado.container_id);

  const novoDoOcupante = await alocar(espacoB);
  assert.notEqual(novoDoOcupante.container_id, alocadoReligado.container_id, "o alocado religado é trocado");
  const novoDoOutro = await alocar({ ...espacoA, dono: "I-8" });
  assert.notEqual(novoDoOutro.container_id, alocadoReligado.container_id);
  assert.deepEqual(
    docker
      .containers()
      .map(({ id }) => id)
      .sort(),
    [novoDoOcupante.container_id, novoDoOutro.container_id].sort(),
    "os que perderam as regras foram eliminados",
  );
  assert.equal(listarAmbientes(banco).length, 2);
  const regrasAplicadas = docker.registro().filter(([comando, opcao]) => comando === "run" && opcao === "--rm");
  assert.equal(regrasAplicadas.length, 3, "cada container novo recebe as regras: o primeiro e os 2 novos");
});

test("alocar devolve o Ambiente do container, que roda com a API do host e o pi próprio, e ambienteDo o reencontra", async () => {
  const { gestao, banco, docker, alocar, configuracao } = await cenario();
  assert.ok(gestao.ambienteDo("I-1") instanceof AmbienteHostLocal, "sem alocação, o do serviço");
  const ambiente = await alocar();
  assert.equal(ambiente.id, listarAmbientes(banco)[0]?.id);
  const saida = await ambiente.executar({
    programa: 'echo "$FABRIQUINHA_API $PI_CODING_AGENT_DIR $HOME"',
    argumentos: [],
    cwd: base,
    env: { FABRIQUINHA_API: "http://127.0.0.1:4000" },
    noShell: true,
  });
  const homeDoContainer = docker.homeDoContainer(ambiente.container_id);
  assert.equal(
    saida.saida.trim(),
    `http://host.docker.internal:4999 ${join(homeDoContainer, ".pi", "agent")} ${homeDoContainer}`,
  );
  assert.equal(readFileSync(join(homeDoContainer, ".pi", "agent", "auth.json"), "utf8"), "{}");
  assert.equal(comoContainer(gestao.ambienteDo("I-1")).container_id, ambiente.container_id);
  assert.ok(gestao.ambienteDo("I-1.R2") instanceof AmbienteHostLocal);
  assert.equal(gestao.ambienteDo(), gestao.ambienteDo("I-1.R2"));
  configuracao.atual = { ...configuracao.atual, tipo: "host_local" };
  assert.ok(gestao.ambienteDo("I-1") instanceof AmbienteHostLocal, "no host_local, sempre o do serviço");
});

test("na subida o container alocado e rodando é recolhido ao Espaço e eliminado", async () => {
  const { docker, banco, alocar } = await cenario();
  const ambiente = await alocar();
  const { sessoes } = pastasDoAmbiente(base, ambiente.id);
  mkdirSync(join(sessoes, "s-subida"), { recursive: true });
  writeFileSync(join(sessoes, "s-subida", "conversa.jsonl"), "conversa preservada");

  const { gestao } = await subirDeNovo(banco);

  assert.deepEqual(listarAmbientes(banco), []);
  assert.deepEqual(docker.containers(), []);
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(ambiente.id)?.estado, "eliminado");
  assert.equal(
    readFileSync(join(base, "espacos", "I-1", "sessoes", "s-subida", "conversa.jsonl"), "utf8"),
    "conversa preservada",
  );
  assert.notEqual(comoContainer(await gestao.alocar(espacoB, projeto)).container_id, ambiente.container_id);
});

test("na subida, o rm que falha deixa o alocado sujo, e o que o docker perdeu vira eliminado", async () => {
  const { docker, banco, alocar, pastaDoDocker } = await cenario();
  const comFalha = await alocar();
  const perdido = await alocar(espacoB);
  rmSync(join(pastaDoDocker, "containers", perdido.container_id));
  docker.falharComando("rm", "container travado");

  await subirDeNovo(banco);

  assert.deepEqual(
    listarAmbientes(banco).map(({ container_id, estado }) => ({ container_id, estado })),
    [{ container_id: comFalha.container_id, estado: "sujo" }],
  );
});

test("listar traz o conjunto com o uso de CPU e de memória medido de cada container numa chamada só ao docker", async () => {
  const { docker, banco, gestao, alocar } = await cenario();
  const ocupado = await alocar();
  const sujo = await alocar(espacoB);
  liberarAmbiente(banco, sujo.id, "sujo", "2026-11-13T10:00:00.000Z");
  docker.mudarUso(ocupado.container_id, { cpu: "37.50%", memoria: "300MiB / 768MiB" });
  docker.mudarUso(sujo.container_id, { cpu: "0.00%", memoria: "2MiB / 768MiB" });
  const chamadasAntes = docker.registro().length;

  const conjunto = await gestao.listar();

  assert.deepEqual(conjunto, [
    { ...listarAmbientes(banco)[0], medido: { cpus: 0.375, memoria_mb: 300 } },
    { ...listarAmbientes(banco)[1], medido: { cpus: 0, memoria_mb: 2 } },
  ]);
  assert.deepEqual(
    docker
      .registro()
      .slice(chamadasAntes)
      .map(([comando]) => comando),
    ["stats"],
  );
});

test("listar deixa o medido de fora no host_local, sem chamar o docker, e quando o docker não responde", async () => {
  const { docker, banco, gestao, alocar, configuracao } = await cenario();
  await alocar();
  const gravados = listarAmbientes(banco);
  docker.falharComando("stats", "Cannot connect to the Docker daemon");
  assert.deepEqual(await gestao.listar(), gravados);

  configuracao.atual = { ...configuracao.atual, tipo: "host_local" };
  const chamadasAntes = docker.registro().length;
  assert.deepEqual(await gestao.listar(), gravados);
  assert.equal(docker.registro().length, chamadasAntes);
});

test("listar o conjunto vazio não chama o docker, e o container gravado vem com o uso que o docker mede dele", async () => {
  const { docker, banco, gestao, chamadasDepoisDaMontagem } = await cenario();
  assert.deepEqual(await gestao.listar(), []);
  assert.deepEqual(chamadasDepoisDaMontagem(), []);
  inserirAmbienteAlocado(banco, {
    id: "amb-1",
    container_id: docker.semearContainer({ uso: { cpu: "10.00%", memoria: "1GiB / 2GiB" } }).id,
    imagem: "alpine",
    alocado_para: "I-9",
    criado_em: "2026-11-13T10:00:00.000Z",
  });
  const [gravado] = listarAmbientes(banco);
  assert.deepEqual(await gestao.listar(), [{ ...gravado, medido: { cpus: 0.1, memoria_mb: 1024 } }]);
});

/** Um home do usuário com a credencial do Claude Code que vence em `venceEm`, que o teste reescreve como o host renova. */
function homeComCredencialDoClaude(nome: string) {
  const home = join(base, nome);
  mkdirSync(join(home, ".claude"), { recursive: true });
  const gravar = (accessToken: string, venceEm: string) => {
    writeFileSync(
      join(home, ".claude", ".credentials.json"),
      JSON.stringify({
        claudeAiOauth: { accessToken, refreshToken: "renovacao-do-host", expiresAt: Date.parse(venceEm) },
      }),
    );
  };
  return { servico: { ...SERVICO, home_do_usuario: home }, gravar };
}

test("alocar leva ao container a credencial enxuta do host, sem o token de renovação, e recusa a vencida como falha externa", async () => {
  const { servico, gravar } = homeComCredencialDoClaude("home-com-claude");
  gravar("acesso-1", "2026-11-13T18:00:00.000Z");
  const { docker, alocar, criacoes } = await cenario({ servico });
  const ambiente = await alocar();
  const credencialNoContainer = readFileSync(
    join(docker.homeDoContainer(ambiente.container_id), ".claude", ".credentials.json"),
    "utf8",
  );
  assert.match(credencialNoContainer, /acesso-1/);
  assert.doesNotMatch(credencialNoContainer, /renovacao-do-host/);
  gravar("acesso-velho", "2026-11-13T09:00:00.000Z");
  await assert.rejects(alocar(espacoB), (erro: unknown) => {
    assert.ok(erro instanceof ErroExterno);
    assert.match(erro.message, /credencial do Claude no host venceu.*claude auth login/s);
    assert.doesNotMatch(erro.message, /acesso-velho/);
    return true;
  });
  assert.equal(criacoes().length, 1, "o vencido não cria container");
});

test("de minuto em minuto, a credencial renovada no host chega ao container alocado, e antes de cada comando também", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { servico, gravar } = homeComCredencialDoClaude("home-que-renova");
  gravar("acesso-1", "2026-11-13T18:00:00.000Z");
  const { docker, alocar, avancarUmMinuto } = await cenario({ servico });
  const ambiente = await alocar();
  const credencialNoContainer = () =>
    readFileSync(join(docker.homeDoContainer(ambiente.container_id), ".claude", ".credentials.json"), "utf8");
  gravar("acesso-2", "2026-11-13T19:00:00.000Z");
  await avancarUmMinuto(t);
  assert.match(credencialNoContainer(), /acesso-2/);
  gravar("acesso-3", "2026-11-13T20:00:00.000Z");
  await ambiente.executar({ programa: "true", argumentos: [], cwd: base, env: {}, noShell: true });
  assert.match(credencialNoContainer(), /acesso-3/);
});
