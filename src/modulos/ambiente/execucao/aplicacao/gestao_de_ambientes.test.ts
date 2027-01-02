import assert from "node:assert/strict";
import { INSTALACAO_DO_PI_FALSO } from "../../../../../apoio-testes/falsos/pi_falso.ts";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, test as testeDoNode, type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";
import { esperarCondicaoOuFalhar } from "../../../../../apoio-testes/espera_de_condicao.ts";
import {
  instalarSbxFalso,
  PULAR_SBX_FALSO_NO_WINDOWS,
  type SandboxFalso,
} from "../../../../../apoio-testes/falsos/sbx_falso.ts";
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
import { AmbienteMicrovm } from "../infra/microvm/ambiente_microvm.ts";
import { AmbienteHostLocal } from "../infra/host_local/ambiente_host_local.ts";
import { montarGestaoDeAmbientes } from "./gestao_de_ambientes.ts";
import { PACOTE } from "../../../../shared/infra/isolamento_do_ambiente.ts";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";

const test = (nome: string, corpo: (t: TestContext) => void | Promise<void>) => {
  void testeDoNode(nome, { skip: PULAR_SBX_FALSO_NO_WINDOWS }, corpo);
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
const LIMITES = { tipo: "microvm", memoria_maxima_mb: 768, cpus: 3 };

/** O Ambiente microvm alocado que a gestão devolve, com o nome da vaga no sbx. */
function comoMicrovm(ambiente: unknown): AmbienteMicrovm {
  assert.ok(ambiente instanceof AmbienteMicrovm);
  return ambiente;
}

/**
 * Espera a manutenção que o relógio do conjunto disparou, que roda o sbx (falso) de verdade e que o teste não tem como
 * aguardar. `avancarORelogio` repete o tique a cada volta: a gestão ignora o que chega com uma manutenção em andamento.
 */
async function esperarAManutencaoDoConjunto(
  manutencaoConcluida: () => boolean,
  avancarORelogio?: () => void,
): Promise<void> {
  for (let tentativa = 0; !manutencaoConcluida() && tentativa < 1200; tentativa++) {
    avancarORelogio?.();
    await setTimeout(25);
  }
  assert.ok(manutencaoConcluida());
}

const esperarNaFila = (gestao: Awaited<ReturnType<typeof montarGestaoDeAmbientes>>, dono: string) =>
  esperarCondicaoOuFalhar(() => gestao.ocupantesNaFilaDeEspera().includes(dono), `${dono} na fila de espera`);

let cenarios = 0;
async function cenario({
  relogio = relogioFixo("2026-11-13T10:00:00.000Z"),
  tipo = "microvm",
  servico = SERVICO,
} = {}) {
  const pastaDoSbx = join(base, `sbx-${String(++cenarios)}`);
  const sbx = instalarSbxFalso(pastaDoSbx);
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  const configuracao = { atual: ConfiguracaoDoAmbiente.parse({ ...LIMITES, tipo }) };
  const erros: unknown[] = [];
  const gestao = await montarGestaoDeAmbientes({
    banco,
    configuracao: () => configuracao.atual,
    servico,
    relogio,
    registrarErro: (erro) => erros.push(erro),
  });
  after(() => gestao.parar());
  const chamadasDaMontagem = sbx.registro().length;
  const chamadasDepoisDaMontagem = () => sbx.registro().slice(chamadasDaMontagem);
  const criacoes = () => sbx.registro().filter(([, comando]) => comando === "create");
  const alocar = async (ocupante = espacoA, doProjeto = projeto) =>
    comoMicrovm(await gestao.alocar(ocupante, doProjeto));
  return { sbx, banco, gestao, configuracao, erros, criacoes, alocar, pastaDoSbx, chamadasDepoisDaMontagem };
}

const nomesDasVagas = (sbx: ReturnType<typeof instalarSbxFalso>) =>
  sbx
    .sandboxes()
    .map(({ nome }) => nome)
    .sort((a, b) => a.localeCompare(b));

const origensEDestinos = (vaga: SandboxFalso | undefined) =>
  (vaga?.montagens ?? []).map((montagem) => {
    const [origem = "", destino = origem] = montagem.replace(/:ro$/, "").split(":");
    return [origem, destino] as const;
  });

/** Uma segunda montagem sobre o mesmo banco e o mesmo sbx: o serviço que sobe de novo. */
async function subirDeNovo(banco: DatabaseSync, tipo = "microvm") {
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

test("alocar sem ambiente cria a vaga com os limites da configuração e grava alocado", async () => {
  const { sbx, banco, alocar } = await cenario();
  const ambiente = await alocar();
  const [gravado] = listarAmbientes(banco);
  assert.equal(gravado?.estado, "alocado");
  assert.equal(gravado.alocado_para, "I-1");
  assert.equal(dirname(gravado.imagem), join(base, "kits"));
  assert.match(basename(gravado.imagem), /^[0-9a-f]{64}$/);
  assert.equal(ambiente.id, gravado.id);
  const [vaga] = sbx.sandboxes();
  assert.equal(vaga?.nome, ambiente.nome_da_vaga);
  assert.equal(vaga.nome, `${lerNomeDaInstancia(banco)}-slot-1`);
  assert.equal(vaga.memoria_mb, 768);
  assert.equal(vaga.cpus, 3);
  assert.equal(vaga.kits[0], gravado.imagem);
});

test("alocar cria a vaga com a pasta das worktrees do projeto, o .git e só as pastas próprias de sessão e de execução montados", async () => {
  const { sbx, alocar } = await cenario();
  const ambiente = await alocar(espacoB);
  const montagens = origensEDestinos(sbx.sandboxes()[0]);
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
    "a worktree do Espaço não é montada: o git da vaga a cria",
  );
});

test("limpar tira da vaga as sessões e execuções do Espaço: o próximo Espaço não as vê, e o core ainda as lê", async () => {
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
  assert.notEqual(outroEspaco.id, ambiente.id, "o outro Espaço recebe uma vaga nova");
  assert.equal(
    existsSync(join(sessoes, "s-501")) || existsSync(join(execucoes, "E-501")),
    false,
    "o outro Espaço não as vê",
  );
  assert.equal(readlinkSync(join(base, "sessoes", "s-501")), join(base, "espacos", "I-1", "sessoes", "s-501"));
  assert.equal(readFileSync(join(base, "sessoes", "s-501", "2026_s-501.jsonl"), "utf8"), "do espaço A\n");
  assert.ok(existsSync(join(base, "execucoes", "E-501", "saida")));
});

test("a vaga nova para outra demanda do projeto tem as worktrees dela montadas", async () => {
  const { sbx, banco, gestao, alocar, criacoes } = await cenario();
  const primeiro = await alocar();
  await gestao.limpar(primeiro.id);
  const espacoDeOutraDemanda = noConjunto(espacoDaDemanda(projeto, "I-2", base));
  const segundo = await alocar(espacoDeOutraDemanda);
  assert.notEqual(segundo.id, primeiro.id);
  assert.equal(criacoes().length, 2);
  assert.equal(listarAmbientes(banco)[0]?.alocado_para, "I-2");
  const origens = origensEDestinos(sbx.sandboxes()[0]).map(([origem]) => origem);
  const montadas = (caminho: string) => origens.some((origem) => caminho.startsWith(`${origem}/`));
  assert.ok(montadas(espacoDaDemanda(projeto, "I-2", base).pasta), "a worktree da outra demanda");
  const destinos = origensEDestinos(sbx.sandboxes()[0]).map(([, destino]) => destino);
  assert.ok(destinos.includes(join(base, "execucoes")), "onde a vaga vê a pasta de qualquer processo do Espaço");
});

test("alocar duas vezes para o mesmo Espaço devolve a mesma vaga", async () => {
  const { alocar, criacoes } = await cenario();
  const primeiro = await alocar();
  assert.equal((await alocar()).nome_da_vaga, primeiro.nome_da_vaga);
  assert.equal(criacoes().length, 1);
});

test("alocar e a liberação que falha gravam o instante do relógio recebido", async () => {
  const { sbx, banco, gestao, alocar } = await cenario({ relogio: relogioFixo("2026-01-02T03:04:05.000Z") });
  const ambiente = await alocar();
  assert.equal(listarAmbientes(banco)[0]?.criado_em, "2026-01-02T03:04:05.000Z");
  sbx.falharComando("rm", "sbx travado");
  await gestao.limpar(ambiente.id);
  assert.equal(listarAmbientes(banco)[0]?.liberado_em, "2026-01-02T03:04:05.000Z");
});

test("no host_local, ou para o projeto sem arquivos de dependências, alocar devolve o Ambiente do serviço sem tocar o sbx", async () => {
  const { gestao, configuracao, chamadasDepoisDaMontagem } = await cenario();
  const doServico = await gestao.alocar(espacoA, projetoComDependencias());
  assert.ok(doServico instanceof AmbienteHostLocal);
  configuracao.atual = { ...configuracao.atual, tipo: "host_local" };
  assert.equal(await gestao.alocar(espacoA, projeto), doServico);
  assert.deepEqual(chamadasDepoisDaMontagem(), []);
});

test("limpar elimina a vaga; o próximo alocar cria outra com instante posterior", async () => {
  const { relogio, aos } = relogioQueAvanca();
  const { sbx, banco, gestao, alocar, criacoes } = await cenario({ relogio });
  const primeiro = await alocar();
  const [gravadoAntes] = listarAmbientes(banco);
  assert.ok(gravadoAntes);
  await gestao.limpar(primeiro.id);
  assert.deepEqual(listarAmbientes(banco), []);
  assert.deepEqual(sbx.sandboxes(), []);
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(primeiro.id)?.estado, "eliminado");
  assert.ok(sbx.registro().some(([comando, , nome]) => comando === "rm" && nome === primeiro.nome_da_vaga));

  aos(1);
  const segundo = await alocar(espacoB);
  assert.notEqual(segundo.id, primeiro.id);
  const [gravadoDepois] = listarAmbientes(banco);
  assert.ok(gravadoDepois);
  assert.ok(gravadoDepois.criado_em > gravadoAntes.criado_em);
  assert.equal(listarAmbientes(banco)[0]?.alocado_para, "I-1.R2");
  assert.equal(criacoes().length, 2);
});

test("limpar o Ambiente do serviço, o desconhecido ou o já eliminado não faz nada", async () => {
  const { sbx, banco, gestao, alocar, chamadasDepoisDaMontagem } = await cenario();
  await gestao.limpar(gestao.ambienteDo().id);
  await gestao.limpar("desconhecido");
  assert.deepEqual(chamadasDepoisDaMontagem(), []);
  const ambiente = await alocar();
  await gestao.limpar(ambiente.id);
  const chamadasAntes = sbx.registro().length;
  await gestao.limpar(ambiente.id);
  assert.equal(sbx.registro().length, chamadasAntes);
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(ambiente.id)?.estado, "eliminado");
});

test("limpar com o rm falhando grava sujo, e ninguém recebe essa vaga", async () => {
  const { sbx, banco, gestao, alocar, pastaDoSbx } = await cenario();
  const primeiro = await alocar();
  sbx.falharComando("rm", "vaga travada");
  await gestao.limpar(primeiro.id);
  rmSync(join(pastaDoSbx, "falhas", "rm"));
  assert.equal(listarAmbientes(banco)[0]?.estado, "sujo");
  const segundo = await alocar(espacoB);
  assert.notEqual(segundo.nome_da_vaga, primeiro.nome_da_vaga);
});

test("deletar remove a vaga e grava eliminado, mas só do sujo", async () => {
  const { sbx, banco, gestao, alocar } = await cenario();
  const ambiente = await alocar();
  await assert.rejects(gestao.deletar(ambiente.id), /alocado/);
  liberarAmbiente(banco, ambiente.id, "sujo", "2026-11-13T10:00:00.000Z");
  await gestao.deletar(ambiente.id);
  assert.deepEqual(sbx.sandboxes(), []);
  assert.deepEqual(listarAmbientes(banco), []);
  const gravado = banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(ambiente.id);
  assert.equal(gravado?.estado, "eliminado");
  await assert.rejects(gestao.deletar(ambiente.id), /não existe/);
});

test("no host_local, deletar ainda elimina a vaga que sobrou do tipo microvm, e o alocado é recusado", async () => {
  const { sbx, banco, gestao, alocar, configuracao } = await cenario();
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
  assert.deepEqual(nomesDasVagas(sbx), [alocado.nome_da_vaga]);
});

test("dois alocar após uma liberação recebem vagas novas e diferentes", async () => {
  const { banco, gestao, alocar } = await cenario();
  const inicial = await alocar();
  await gestao.limpar(inicial.id);
  const [primeiro, segundo] = await Promise.all([
    alocar(espacoB),
    alocar(noConjunto(espacoDaDemanda(projeto, "I-2", base))),
  ]);
  assert.notEqual(primeiro.nome_da_vaga, segundo.nome_da_vaga);
  assert.ok(![primeiro.id, segundo.id].includes(inicial.id));
  assert.equal(listarAmbientes(banco).filter(({ estado }) => estado === "alocado").length, 2);
});

test("dois alocar ao mesmo tempo para o mesmo Espaço recebem a mesma vaga, sem criar outra", async () => {
  const { gestao, sbx } = await cenario();
  const resultados = await Promise.allSettled([gestao.alocar(espacoA, projeto), gestao.alocar(espacoA, projeto)]);
  assert.deepEqual(
    resultados.map(({ status }) => status),
    ["fulfilled", "fulfilled"],
  );
  assert.equal(sbx.sandboxes().length, 1);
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
  const { sbx, banco, gestao, alocar, pastaDoSbx } = await cenario();
  const outroSujo = await alocar();
  const sujo = await alocar(espacoB);
  const ocupado = await alocar(noConjunto(espacoDaDemanda(projeto, "I-3", base)));
  liberarAmbiente(banco, outroSujo.id, "sujo", "2026-11-13T10:00:00.000Z");
  sbx.falharComando("rm", "sbx travado");
  await gestao.limpar(sujo.id);
  const tentativas = () => sbx.registro().filter(([comando]) => comando === "rm").length;

  const continuaSujo = () => listarAmbientes(banco).find(({ id }) => id === sujo.id)?.estado === "sujo";
  const passarUmMinuto = () => {
    t.mock.timers.tick(60_000);
  };

  for (const total of [3, 5]) {
    await esperarAManutencaoDoConjunto(() => tentativas() === total && continuaSujo(), passarUmMinuto);
  }

  rmSync(join(pastaDoSbx, "falhas", "rm"));
  await esperarAManutencaoDoConjunto(() => listarAmbientes(banco).length === 1, passarUmMinuto);
  await gestao.parar();
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(sujo.id)?.estado, "eliminado");
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(outroSujo.id)?.estado, "eliminado");
  assert.deepEqual(
    listarAmbientes(banco).map(({ id }) => id),
    [ocupado.id],
  );
  assert.deepEqual(nomesDasVagas(sbx), [ocupado.nome_da_vaga]);
});

test("a manutenção só roda no microvm, uma por vez, e a falha de rm preserva o sujo sem lançar", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { sbx, banco, gestao, alocar, configuracao, erros, pastaDoSbx } = await cenario();
  const ambiente = await alocar();
  sbx.falharComando("rm", "sbx travado");
  await gestao.limpar(ambiente.id);
  configuracao.atual = { ...configuracao.atual, tipo: "host_local" };
  t.mock.timers.tick(60_000);
  assert.equal(listarAmbientes(banco).length, 1, "no host_local, o conjunto fica como está");

  configuracao.atual = { ...configuracao.atual, tipo: "microvm" };
  sbx.falharComando("rm", "sbx travado");
  t.mock.timers.tick(60_000);
  t.mock.timers.tick(60_000);
  await gestao.parar();
  rmSync(join(pastaDoSbx, "falhas", "rm"));
  assert.equal(sbx.registro().filter(([comando]) => comando === "rm").length, 2);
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
  await esperarNaFila(gestao, espacoB.dono);
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), [espacoB.dono]);

  await gestao.parar();
  await rejeitada;
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), []);
  assert.equal(gestao.ambienteDo(espacoA.dono).id, ambiente.id);
});

test("na capacidade, liberar acorda o primeiro da fila, que recebe uma vaga nova antes do segundo", async () => {
  const { gestao, configuracao, alocar } = await cenario();
  configuracao.atual = ConfiguracaoDoAmbiente.parse({ ...LIMITES, capacidade_do_conjunto: 1 });
  const ambiente = await alocar();
  const espera = gestao.alocar(espacoB, projeto);
  await esperarNaFila(gestao, espacoB.dono);

  const segundaEspera = gestao.alocar({ ...espacoA, dono: "I-3" }, projeto);
  await esperarNaFila(gestao, "I-3");
  await gestao.limpar(ambiente.id);
  const primeiroDaFila = comoMicrovm(await espera);
  assert.notEqual(primeiroDaFila.id, ambiente.id);
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), ["I-3"]);
  await gestao.limpar(primeiroDaFila.id);
  const segundoDaFila = comoMicrovm(await segundaEspera);
  assert.notEqual(segundoDaFila.id, primeiroDaFila.id);
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), []);
});

test("na capacidade, a manutenção elimina o sujo e acorda o primeiro da fila para criar uma vaga nova", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { sbx, banco, gestao, alocar, configuracao, pastaDoSbx } = await cenario();
  configuracao.atual = ConfiguracaoDoAmbiente.parse({ ...LIMITES, capacidade_do_conjunto: 1 });
  const antigo = await alocar();
  sbx.falharComando("rm", "sbx travado");
  await gestao.limpar(antigo.id);
  const espera = gestao.alocar(espacoB, projeto);
  await esperarNaFila(gestao, espacoB.dono);
  const tentativas = () => sbx.registro().filter(([comando]) => comando === "rm").length;
  const passarUmMinuto = () => {
    t.mock.timers.tick(60_000);
  };
  await esperarAManutencaoDoConjunto(
    () => tentativas() === 2 && listarAmbientes(banco)[0]?.estado === "sujo",
    passarUmMinuto,
  );
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), [espacoB.dono]);

  rmSync(join(pastaDoSbx, "falhas", "rm"));
  await esperarAManutencaoDoConjunto(() => gestao.ocupantesNaFilaDeEspera().length === 0, passarUmMinuto);
  const recebido = comoMicrovm(await espera);
  assert.notEqual(recebido.id, antigo.id);
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(antigo.id)?.estado, "eliminado");
  assert.deepEqual(gestao.ocupantesNaFilaDeEspera(), []);
  assert.deepEqual(nomesDasVagas(sbx), [recebido.nome_da_vaga]);
});

test("parar desliga as novas tentativas de eliminar o sujo", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { sbx, banco, gestao, alocar, pastaDoSbx } = await cenario();
  const ambiente = await alocar();
  sbx.falharComando("rm", "sbx travado");
  await gestao.limpar(ambiente.id);
  await gestao.parar();
  rmSync(join(pastaDoSbx, "falhas", "rm"));
  const chamadasAntes = sbx.registro().length;
  t.mock.timers.tick(60_000);
  await gestao.parar();
  assert.equal(listarAmbientes(banco)[0]?.estado, "sujo");
  assert.equal(sbx.registro().length, chamadasAntes);
});

test("deletar um sujo enquanto alocar cria outro nunca entrega uma vaga que sumiu", async () => {
  const { sbx, banco, gestao, alocar } = await cenario();
  const inicial = await alocar();
  liberarAmbiente(banco, inicial.id, "sujo", "2026-11-13T10:00:00.000Z");
  const eliminacao = gestao.deletar(inicial.id);
  const alocado = await alocar(espacoB);
  await eliminacao;
  assert.notEqual(alocado.id, inicial.id);
  assert.deepEqual(nomesDasVagas(sbx), [alocado.nome_da_vaga]);
  assert.deepEqual(
    listarAmbientes(banco).map(({ id, nome_da_vaga }) => ({ id, nome_da_vaga })),
    [{ id: alocado.id, nome_da_vaga: alocado.nome_da_vaga }],
  );
});

test("deletar com o sbx falhando deixa a linha eliminado e a vaga órfã para a próxima subida", async () => {
  const { sbx, banco, gestao, alocar, pastaDoSbx } = await cenario();
  const ambiente = await alocar();
  sbx.falharComando("rm", "sbx travado");
  await gestao.limpar(ambiente.id);
  assert.equal(listarAmbientes(banco)[0]?.estado, "sujo");
  await assert.rejects(gestao.deletar(ambiente.id), /sbx travado/);
  assert.deepEqual(listarAmbientes(banco), []);
  assert.equal(sbx.sandboxes().length, 1);
  rmSync(join(pastaDoSbx, "falhas", "rm"));
  await subirDeNovo(banco);
  assert.deepEqual(sbx.sandboxes(), []);
});

test("na subida elimina o órfão da própria instância, dá baixa no que o sbx perdeu e nunca toca o sandbox de fora do prefixo dela", async () => {
  const { sbx, banco, alocar, pastaDoSbx } = await cenario();
  await alocar();
  const perdido = await alocar(espacoB);
  const orfao = sbx.semearSandbox({ nome: `${lerNomeDaInstancia(banco)}-slot-3` });
  const intocaveis = ["fab-bbbb-slot-1", "fabriquinha-slot-1", "sonarqube", "teste-microvm"];
  for (const nome of intocaveis) sbx.semearSandbox({ nome });
  rmSync(join(pastaDoSbx, "sandboxes", perdido.nome_da_vaga));
  const chamadasAntes = sbx.registro().length;

  await subirDeNovo(banco);

  assert.deepEqual(nomesDasVagas(sbx), intocaveis);
  assert.deepEqual(listarAmbientes(banco), []);
  const chamadas = sbx.registro().slice(chamadasAntes);
  assert.ok(chamadas.some((argumentos) => argumentos.includes(orfao.nome)));
  for (const intocavel of intocaveis)
    assert.equal(
      chamadas.some((argumentos) => argumentos.includes(intocavel)),
      false,
    );
});

test("na subida do host_local o sbx nunca é chamado", async () => {
  const { sbx, banco, alocar } = await cenario();
  await alocar();
  const chamadasAntes = sbx.registro().length;
  const { gestao } = await subirDeNovo(banco, "host_local");
  assert.equal(sbx.registro().length, chamadasAntes);
  assert.equal(gestao.conjuntoConferidoComODocker(), true);
});

test("com o sbx fora do ar na subida, a gestão sobe sem alocar; quando ele responde, a manutenção periódica confere o conjunto e libera a alocação", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { sbx, banco, alocar } = await cenario();
  const ambiente = await alocar();
  sbx.pararSbx();
  const erros: unknown[] = [];
  const gestao = await montarGestaoDeAmbientes({
    banco,
    configuracao: () => ConfiguracaoDoAmbiente.parse(LIMITES),
    servico: SERVICO,
    registrarErro: (erro) => erros.push(erro),
  });
  after(() => gestao.parar());
  assert.match(String(erros), /sbx ls falhou: error: daemon is not running/);
  assert.equal(listarAmbientes(banco)[0]?.estado, "alocado", "sem o sbx, nada é conferido");
  await assert.rejects(gestao.alocar(espacoB, projeto), (erro) => erro instanceof ErroDeConjuntoNaoConferido);
  assert.equal(gestao.conjuntoConferidoComODocker(), false);
  assert.ok(gestao.ambienteDo("I-1") instanceof AmbienteMicrovm);

  t.mock.timers.tick(60_000);
  await esperarAManutencaoDoConjunto(() => erros.length === 2);
  assert.equal(listarAmbientes(banco)[0]?.estado, "alocado");

  sbx.religarSbx();
  t.mock.timers.tick(60_000);
  await esperarAManutencaoDoConjunto(() => gestao.conjuntoConferidoComODocker());
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(ambiente.id)?.estado, "eliminado");
  assert.deepEqual(sbx.sandboxes(), []);
  assert.notEqual(comoMicrovm(await gestao.alocar(espacoB, projeto)).id, ambiente.id);

  const chamadasAntes = sbx.registro().length;
  t.mock.timers.tick(60_000);
  await gestao.parar();
  assert.equal(
    sbx
      .registro()
      .slice(chamadasAntes)
      .some(([comando]) => comando === "ls"),
    false,
    "conferido, a manutenção periódica só elimina parados e mantém credenciais",
  );
});

test("na subida a vaga parada é eliminada: as sessões do ocupante vão para o Espaço e ele recebe uma vaga nova", async () => {
  const { sbx, banco, alocar } = await cenario();
  const ambiente = await alocar();
  mkdirSync(join(base, "sessoes", "s-601"), { recursive: true });
  ambiente.abrigarProcesso(join(base, "execucoes", "E-601"), "s-601");
  writeFileSync(join(base, "sessoes", "s-601", "2026_s-601.jsonl"), "do espaço A\n");
  const sujo = await alocar(espacoB);
  liberarAmbiente(banco, sujo.id, "sujo", "2026-11-13T10:00:00.000Z");
  sbx.pararSandbox(ambiente.nome_da_vaga);
  sbx.pararSandbox(sujo.nome_da_vaga);

  const { gestao } = await subirDeNovo(banco);

  assert.deepEqual(listarAmbientes(banco), [], "os dois parados saíram do inventário");
  assert.deepEqual(sbx.sandboxes(), []);
  assert.equal(readlinkSync(join(base, "sessoes", "s-601")), join(base, "espacos", "I-1", "sessoes", "s-601"));
  assert.equal(readFileSync(join(base, "sessoes", "s-601", "2026_s-601.jsonl"), "utf8"), "do espaço A\n");
  const novo = comoMicrovm(await gestao.alocar(espacoA, projeto));
  assert.notEqual(novo.id, ambiente.id);
});

test("a vaga parada não é entregue: o ocupante recebe uma nova, com os dois Kits", async () => {
  const { sbx, banco, alocar } = await cenario();
  const alocadoParado = await alocar(espacoB);
  sbx.pararSandbox(alocadoParado.nome_da_vaga);

  const novoDoOcupante = await alocar(espacoB);
  assert.notEqual(novoDoOcupante.id, alocadoParado.id, "o alocado parado é trocado");
  const novoDoOutro = await alocar({ ...espacoA, dono: "I-8" });
  assert.deepEqual(
    nomesDasVagas(sbx),
    [novoDoOcupante.nome_da_vaga, novoDoOutro.nome_da_vaga].sort((a, b) => a.localeCompare(b)),
  );
  assert.ok(sbx.sandboxes().every(({ estado, kits }) => estado === "running" && kits.length === 2));
  assert.equal(listarAmbientes(banco).length, 2);
});

test("alocar com configuração microvm cria a vaga no sbx e executa nela com a API do host e o pi próprio, e ambienteDo a reencontra", async () => {
  const { gestao, banco, sbx, alocar, configuracao } = await cenario({ tipo: "microvm" });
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
  const homeDaVaga = sbx.homeDoSandbox(ambiente.nome_da_vaga);
  assert.equal(saida.codigo, 0);
  assert.ok(sbx.sandboxes().some(({ nome }) => nome === ambiente.nome_da_vaga));
  assert.ok(
    sbx.registro().some(([comando, ...argumentos]) => comando === "exec" && argumentos.includes(ambiente.nome_da_vaga)),
  );
  assert.equal(
    saida.saida.trim(),
    `http://host.docker.internal:4999 ${join(homeDaVaga, ".pi", "agent")} ${homeDaVaga}`,
  );
  assert.equal(readFileSync(join(homeDaVaga, ".pi", "agent", "auth.json"), "utf8"), "{}");
  assert.equal(comoMicrovm(gestao.ambienteDo("I-1")).nome_da_vaga, ambiente.nome_da_vaga);
  assert.ok(gestao.ambienteDo("I-1.R2") instanceof AmbienteHostLocal);
  assert.equal(gestao.ambienteDo(), gestao.ambienteDo("I-1.R2"));
  configuracao.atual = { ...configuracao.atual, tipo: "host_local" };
  assert.ok(gestao.ambienteDo("I-1") instanceof AmbienteHostLocal, "no host_local, sempre o do serviço");
});

test("o PATH da vaga começa pela pasta de comandos do pacote do harness", async () => {
  const { alocar } = await cenario();
  const vaga = await alocar();
  const { saida } = await vaga.executar({ programa: "env", argumentos: [], cwd: base, env: {}, noShell: true });
  const path = saida.split("\n").find((linha) => linha.startsWith("PATH="));
  assert.equal(path?.split(":")[0], `PATH=${join(PACOTE, "bin")}`);
});

test("na subida a vaga alocada e rodando é recolhida ao Espaço e eliminada", async () => {
  const { sbx, banco, alocar } = await cenario();
  const ambiente = await alocar();
  const { sessoes } = pastasDoAmbiente(base, ambiente.id);
  mkdirSync(join(sessoes, "s-subida"), { recursive: true });
  writeFileSync(join(sessoes, "s-subida", "conversa.jsonl"), "conversa preservada");

  const { gestao } = await subirDeNovo(banco);

  assert.deepEqual(listarAmbientes(banco), []);
  assert.deepEqual(sbx.sandboxes(), []);
  assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(ambiente.id)?.estado, "eliminado");
  assert.equal(
    readFileSync(join(base, "espacos", "I-1", "sessoes", "s-subida", "conversa.jsonl"), "utf8"),
    "conversa preservada",
  );
  assert.notEqual(comoMicrovm(await gestao.alocar(espacoB, projeto)).id, ambiente.id);
});

test("na subida, o rm que falha deixa o alocado sujo, e o que o sbx perdeu vira eliminado", async () => {
  const { sbx, banco, alocar, pastaDoSbx } = await cenario();
  const comFalha = await alocar();
  const perdido = await alocar(espacoB);
  rmSync(join(pastaDoSbx, "sandboxes", perdido.nome_da_vaga));
  sbx.falharComando("rm", "vaga travada");

  await subirDeNovo(banco);

  assert.deepEqual(
    listarAmbientes(banco).map(({ nome_da_vaga, estado }) => ({ nome_da_vaga, estado })),
    [{ nome_da_vaga: comFalha.nome_da_vaga, estado: "sujo" }],
  );
});

test("listar traz o conjunto com o uso de CPU e de memória lido de dentro de cada vaga, com uma só listagem", async () => {
  const { sbx, banco, gestao, alocar } = await cenario();
  const ocupado = await alocar();
  const sujo = await alocar(espacoB);
  liberarAmbiente(banco, sujo.id, "sujo", "2026-11-13T10:00:00.000Z");
  sbx.mudarUso(ocupado.nome_da_vaga, { cpus: 0.375, memoria_mb: 300 });
  sbx.mudarUso(sujo.nome_da_vaga, { cpus: 0, memoria_mb: 2 });
  const chamadasAntes = sbx.registro().length;

  const conjunto = await gestao.listar();

  assert.deepEqual(conjunto, [
    { ...listarAmbientes(banco)[0], medido: { cpus: 0.375, memoria_mb: 300 } },
    { ...listarAmbientes(banco)[1], medido: { cpus: 0, memoria_mb: 2 } },
  ]);
  assert.deepEqual(
    sbx
      .registro()
      .slice(chamadasAntes)
      .map(([comando]) => comando),
    ["ls", "exec", "exec"],
  );
});

test("listar deixa o medido de fora no host_local, sem chamar o sbx, e quando o sbx não responde", async () => {
  const { sbx, banco, gestao, alocar, configuracao } = await cenario();
  await alocar();
  const gravados = listarAmbientes(banco);
  sbx.falharComando("ls", "error: daemon is not running");
  assert.deepEqual(await gestao.listar(), gravados);

  configuracao.atual = { ...configuracao.atual, tipo: "host_local" };
  const chamadasAntes = sbx.registro().length;
  assert.deepEqual(await gestao.listar(), gravados);
  assert.equal(sbx.registro().length, chamadasAntes);
});

test("listar o conjunto vazio não chama o sbx, e a vaga gravada vem com o uso lido de dentro dela", async () => {
  const { sbx, banco, gestao, chamadasDepoisDaMontagem } = await cenario();
  assert.deepEqual(await gestao.listar(), []);
  assert.deepEqual(chamadasDepoisDaMontagem(), []);
  inserirAmbienteAlocado(banco, {
    id: "amb-1",
    nome_da_vaga: sbx.semearSandbox({
      nome: `${lerNomeDaInstancia(banco)}-slot-1`,
      uso: { cpus: 0.5, memoria_mb: 1024 },
    }).nome,
    imagem: "alpine",
    alocado_para: "I-9",
    criado_em: "2026-11-13T10:00:00.000Z",
  });
  const [gravado] = listarAmbientes(banco);
  assert.deepEqual(await gestao.listar(), [{ ...gravado, medido: { cpus: 0.5, memoria_mb: 1024 } }]);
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

test("alocar leva à vaga a credencial enxuta do host, sem o token de renovação, e recusa a vencida como falha externa", async () => {
  const { servico, gravar } = homeComCredencialDoClaude("home-com-claude");
  gravar("acesso-1", "2026-11-13T18:00:00.000Z");
  const { sbx, alocar, criacoes } = await cenario({ servico });
  const ambiente = await alocar();
  const credencialNaVaga = readFileSync(
    join(sbx.homeDoSandbox(ambiente.nome_da_vaga), ".claude", ".credentials.json"),
    "utf8",
  );
  assert.match(credencialNaVaga, /acesso-1/);
  assert.doesNotMatch(credencialNaVaga, /renovacao-do-host/);
  gravar("acesso-velho", "2026-11-13T09:00:00.000Z");
  await assert.rejects(alocar(espacoB), (erro: unknown) => {
    assert.ok(erro instanceof ErroExterno);
    assert.match(erro.message, /credencial do Claude no host venceu.*claude auth login/s);
    assert.doesNotMatch(erro.message, /acesso-velho/);
    return true;
  });
  assert.equal(criacoes().length, 1, "o vencido não cria vaga");
});

test("de minuto em minuto, a credencial renovada no host chega à vaga alocada, e antes de cada comando também", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { servico, gravar } = homeComCredencialDoClaude("home-que-renova");
  gravar("acesso-1", "2026-11-13T18:00:00.000Z");
  const { sbx, alocar } = await cenario({ servico });
  const ambiente = await alocar();
  const credencialNaVaga = () =>
    readFileSync(join(sbx.homeDoSandbox(ambiente.nome_da_vaga), ".claude", ".credentials.json"), "utf8");
  gravar("acesso-2", "2026-11-13T19:00:00.000Z");
  t.mock.timers.tick(60_000);
  await esperarAManutencaoDoConjunto(() => credencialNaVaga().includes("acesso-2"));
  gravar("acesso-3", "2026-11-13T20:00:00.000Z");
  await ambiente.executar({ programa: "true", argumentos: [], cwd: base, env: {}, noShell: true });
  assert.match(credencialNaVaga(), /acesso-3/);
});

test("a vaga criada no slot reusado não herda nada da anterior e recebe a credencial de novo", async () => {
  const { servico, gravar } = homeComCredencialDoClaude("home-do-slot-reusado");
  gravar("acesso-1", "2026-11-13T18:00:00.000Z");
  const { sbx, gestao, alocar } = await cenario({ servico });
  const primeiro = await alocar();
  const sobraDaVagaAnterior = join(sbx.homeDoSandbox(primeiro.nome_da_vaga), "sobra");
  writeFileSync(sobraDaVagaAnterior, "");
  await gestao.limpar(primeiro.id);

  const segundo = await alocar(espacoB);

  assert.equal(segundo.nome_da_vaga, primeiro.nome_da_vaga);
  assert.equal(existsSync(sobraDaVagaAnterior), false);
  assert.match(
    readFileSync(join(sbx.homeDoSandbox(segundo.nome_da_vaga), ".claude", ".credentials.json"), "utf8"),
    /acesso-1/,
  );
});
