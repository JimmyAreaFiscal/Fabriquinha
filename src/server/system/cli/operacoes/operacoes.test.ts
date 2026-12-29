import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { after, test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { carregarDemanda } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { hospedagemFalsa } from "../../../../../apoio-testes/falsos/hospedagem_falsa.ts";
import { criarRepositorioDeTeste, rodarGit } from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { cenarioDemandas, servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import { raizDo } from "../../../../shared/armazenamento/banco.ts";
import { executarFabriquinha } from "../../executar_fabriquinha.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const pasta = mkdtempSync(join(tmpdir(), "fabriquinha-operacoes-"));
after(() => {
  rmSync(pasta, { recursive: true, force: true });
});

const IDENTIDADE = { FABRIQUINHA_FERRAMENTA: "claude", FABRIQUINHA_SESSAO: "S1" };

async function cli(env: NodeJS.ProcessEnv, args: string[], stdin = "") {
  let out = "";
  let err = "";
  const codigo = await executarFabriquinha(args, {
    env,
    stdin: Readable.from([stdin]),
    stdout: { write: (t: string) => (out += t) },
    stderr: { write: (t: string) => (err += t) },
    parada: () => Promise.resolve(),
  });
  return { codigo, out, err };
}

type Saida = Awaited<ReturnType<typeof cli>>;

function json(s: Saida): unknown {
  assert.deepEqual([s.codigo, s.err], [0, ""]);
  assert.match(s.out, /^[^\n]+\n$/);
  return JSON.parse(s.out);
}

function usoInvalido(s: Saida, motivo: string): void {
  assert.deepEqual([s.codigo, s.out], [2, ""]);
  assert.equal(s.err.split("\n")[0], motivo);
}

function arquivo(nome: string, dados: unknown): string {
  const caminho = join(pasta, nome);
  writeFileSync(caminho, JSON.stringify(dados));
  return caminho;
}

async function noAr() {
  const { banco, raiz } = abrirBancoTemporario();
  const { pedir } = await servir(banco);
  const tela = async <T>(caminho: string) => (await pedir(caminho)).json<T>();
  return { env: { FABRIQUINHA_ROOT: raiz, ...IDENTIDADE }, tela, pedir };
}

test("CA-1: operacoes lista nome e descrição, inteiro ou de um assunto; assunto inexistente lista os assuntos", async () => {
  const { env } = await noAr();
  const todas = json(await cli(env, ["operacoes"])) as Record<string, string>[];
  const dePersona = json(await cli(env, ["operacoes", "persona"])) as Record<string, string>[];
  assert.ok(dePersona.length > 1 && dePersona.length < todas.length);
  for (const operacao of dePersona) {
    assert.deepEqual(Object.keys(operacao), ["nome", "descricao"]);
    assert.match(String(operacao.nome), /^persona /);
    assert.ok(operacao.descricao);
  }

  const inexistente = await cli(env, ["operacoes", "nada"]);
  assert.equal(inexistente.codigo, 2);
  assert.match(inexistente.err, /^não há operações de nada; os assuntos são: .*\bpersona, .*\bprojeto\b/);
  usoInvalido(await cli(env, ["operacoes", "persona", "a-mais"]), "argumento a mais: a-mais");
});

test("CA-2: --schema mostra argumentos, consulta, corpo e a confirmação, sem exigir os posicionais", async () => {
  const { env } = await noAr();
  const criar = json(await cli(env, ["projeto", "criar", "--schema"])) as {
    corpo: { required: string[] };
    argumentos: string[];
  };
  assert.ok(["nome", "raiz_git", "branch_base"].every((campo) => criar.corpo.required.includes(campo)));
  assert.deepEqual(criar.argumentos, []);

  for (const args of [["--schema"], ["loja", "--schema"]]) {
    assert.deepEqual(json(await cli(env, ["projeto", "remover", ...args])), {
      nome: "projeto remover",
      descricao: "Remove o projeto e as demandas dele",
      argumentos: ["nome"],
      exige_confirmacao: true,
    });
  }
  const metricas = json(await cli(env, ["metricas", "ver", "--schema"])) as { consulta: { properties: object } };
  assert.deepEqual(Object.keys(metricas.consulta.properties), ["projeto", "de", "ate"]);
});

test("nome fora do catálogo é comando desconhecido; argumento que falta, a mais ou de caminho é uso inválido", async () => {
  const { env } = await noAr();
  usoInvalido(await cli(env, ["projeto", "voar", "loja"]), "comando desconhecido: projeto voar loja");
  usoInvalido(await cli(env, ["projeto", "ver"]), "falta <nome>");
  usoInvalido(await cli(env, ["projeto", "ver", "loja", "outra"]), "argumento a mais: outra");
  for (const segmento of [".", ".."]) {
    usoInvalido(await cli(env, ["projeto", "ver", segmento]), `${segmento} não é um argumento de caminho válido`);
  }
  assert.match((await cli(env, ["projeto", "listar", "--confirmar"])).err, /^Unknown option '--confirmar'/);
  assert.match((await cli(env, ["projeto", "listar", "--dados", "x"])).err, /^Unknown option '--dados'/);
});

test("o argumento de posição vai codificado no caminho", async () => {
  const { env } = await noAr();
  const s = await cli(env, ["projeto", "ver", "a/b?c"]);
  assert.deepEqual([s.codigo, s.err], [1, "o projeto a/b?c não existe (confira o nome do projeto)\n"]);
});

test("os campos da consulta viram opções", async () => {
  const { env } = await noAr();
  json(await cli(env, ["metricas", "ver", "--de", "2026-12", "--ate", "2026-12"]));
  const invalido = await cli(env, ["metricas", "ver", "--de", "dezembro"]);
  assert.equal(invalido.codigo, 1);
  assert.match(invalido.err, /\bde\b/);
});

test("CA-3 e CA-4: projeto criar grava o que a tela lê; sem raiz_git é recusado e nada é criado", async () => {
  const { env, tela } = await noAr();
  const hospedagem = hospedagemFalsa(pasta);
  hospedagem.zerar();
  hospedagem.responder("auth status", "");
  const { projeto, repo, bare } = criarRepositorioDeTeste();
  const remoto = "https://github.com/dono/repo.git";
  rodarGit(repo, "remote", "set-url", "origin", remoto);
  rodarGit(repo, "config", `url.${bare}.insteadOf`, remoto);
  const { verificacoes: _, raiz_git, ...campos } = projeto;
  const semRaiz = { ...campos, configuracoes: {} };
  const nomes = async () => (await tela<{ nome: string }[]>("/api/projetos")).map(({ nome }) => nome);

  const recusado = await cli(env, ["projeto", "criar", "--dados", arquivo("sem-raiz.json", semRaiz)]);
  assert.equal(recusado.codigo, 1);
  assert.match(recusado.err, /^[^\n]*raiz_git[^\n]*\n$/);
  assert.deepEqual(await nomes(), []);

  const criar = ["projeto", "criar", "--dados", arquivo("projeto.json", { ...semRaiz, raiz_git })];
  json(await cli(env, criar));
  assert.deepEqual(await nomes(), ["loja"]);

  const repetido = await cli(env, criar);
  assert.equal(repetido.codigo, 1);
  assert.match(repetido.err, /já existe/);
  assert.doesNotMatch(repetido.err, /--confirmar/);
});

test("CA-5: persona alterar muda o effort que a tela mostra, com a identidade das opções e os dados do stdin", async () => {
  const { env, tela } = await noAr();
  const effort = async () => (await tela<{ effort: string }>("/api/personas/1")).effort;
  assert.notEqual(await effort(), "max");
  const semIdentidade = { FABRIQUINHA_ROOT: env.FABRIQUINHA_ROOT };
  const alterar = ["persona", "alterar", "1", "--dados", "-"];

  usoInvalido(
    await cli(semIdentidade, alterar, '{"effort":"max"}'),
    "falta a ferramenta de origem (--ferramenta ou FABRIQUINHA_FERRAMENTA) e a sessão de origem (--sessao ou FABRIQUINHA_SESSAO)",
  );
  json(await cli(semIdentidade, [...alterar, "--ferramenta", "claude", "--sessao", "S2"], '{"effort":"max"}'));
  assert.equal(await effort(), "max");
  assert.equal((await cli(semIdentidade, ["persona", "ver", "1"])).codigo, 0);
});

test("CA-6: skill salvar cria a versão nova do conteúdo", async () => {
  const { env, tela } = await noAr();
  const skillMd = (corpo: string) => `---\nname: checklist-pr\ndescription: Use no PR.\n---\n${corpo}`;
  const instalacao = { origem: { tipo: "conteudo", conteudo: skillMd("antes") } };
  json(await cli(env, ["skill", "instalar", "--dados", arquivo("instalar.json", instalacao)]));
  for (const corpo of ["antes", "depois"]) {
    const skill = arquivo("skill.json", { conteudo: skillMd(corpo) });
    json(await cli(env, ["skill", "salvar", "checklist-pr", "--dados", skill]));
  }
  const versoes = await tela<{ versao: number }[]>("/api/skills/checklist-pr/versoes");
  assert.deepEqual(
    versoes.map(({ versao }) => versao),
    [1, 2],
  );
});

test("CA-9: --saida grava a resposta inteira e imprime só o caminho e o tamanho", async () => {
  const { env, pedir } = await noAr();
  const saida = join(pasta, "metricas.json");
  const impresso = json(await cli(env, ["metricas", "ver", "--saida", saida]));
  const gravado = readFileSync(saida);
  assert.deepEqual(impresso, { saida, bytes: gravado.length });
  assert.deepEqual(gravado, (await pedir("/api/metricas")).corpo);
});

test("CA-7 e CA-8: --campos deixa só o pedido de cada mês; inexistente sai 2 listando os disponíveis", async () => {
  const { env } = await noAr();
  const ver = ["metricas", "ver", "--de", "2026-12", "--ate", "2026-12"];
  const [mes] = json(await cli(env, ver)) as Record<string, unknown>[];
  assert.deepEqual(json(await cli(env, [...ver, "--campos", "total"])), [{ total: mes?.total }]);

  const inexistente = await cli(env, ["metricas", "ver", "--campos", "inexistente"]);
  assert.deepEqual([inexistente.codigo, inexistente.out], [2, ""]);
  assert.match(inexistente.err, /^não existe o campo inexistente; os disponíveis são: .*\btotal\b/);
});

test("--campos com --saida grava a resposta já cortada", async () => {
  const { env } = await noAr();
  const saida = join(pasta, "cortada.json");
  const impresso = json(await cli(env, ["persona", "ver", "1", "--campos", "effort", "--saida", saida]));
  const gravado = readFileSync(saida);
  assert.deepEqual(impresso, { saida, bytes: gravado.length });
  assert.deepEqual(Object.keys(JSON.parse(gravado.toString("utf8")) as object), ["effort"]);
});

test("--campos é recusado em mutação, antes do pedido, e em resposta que não é JSON", async () => {
  const { env, tela } = await noAr();
  const antes = await tela("/api/personas/1");
  const alterar = ["persona", "alterar", "1", "--dados", "-", "--campos", "effort"];
  assert.match((await cli(env, alterar, '{"effort":"max"}')).err, /^Unknown option '--campos'/);
  assert.deepEqual(await tela("/api/personas/1"), antes);
  usoInvalido(
    await cli(env, ["persona", "rosto", "1", "--campos", "x", "--saida", join(pasta, "nao.svg")]),
    "a resposta é image/svg+xml, não JSON: --campos não se aplica",
  );
});

test("--saida é recusado em mutação, antes do pedido", async () => {
  const { env, tela } = await noAr();
  const antes = await tela("/api/personas/1");
  const saida = join(pasta, "mutacao.json");
  const alterar = ["persona", "alterar", "1", "--dados", "-", "--saida", saida];
  const recusado = await cli(env, alterar, '{"effort":"max"}');
  assert.equal(recusado.codigo, 2);
  assert.match(recusado.err, /^Unknown option '--saida'/);
  assert.deepEqual(await tela("/api/personas/1"), antes);
  assert.equal(existsSync(saida), false);
});

test("resposta que não é JSON exige --saida, que grava os bytes como vieram", async () => {
  const { env, pedir } = await noAr();
  usoInvalido(await cli(env, ["persona", "rosto", "1"]), "a resposta é image/svg+xml, não JSON: use --saida <arquivo>");
  const saida = join(pasta, "rosto.svg");
  json(await cli(env, ["persona", "rosto", "1", "--saida", saida]));
  assert.deepEqual(readFileSync(saida), (await pedir("/api/personas/1/rosto.svg")).corpo);
});

test("CA-10: ambiente configurar grava o limite que a tela mostra", async () => {
  const { env, tela } = await noAr();
  json(await cli(env, ["ambiente", "configurar", "--dados", arquivo("ambiente.json", { memoria_maxima_mb: 4096 })]));
  const { configuracao } = await tela<{ configuracao: { memoria_maxima_mb: number } }>("/api/ambiente");
  assert.equal(configuracao.memoria_maxima_mb, 4096);
});

test("CA-13: a CLI não aprova o PR e a rodada continua em gate_pr", async () => {
  const { banco } = await cenarioDemandas();
  const env = { FABRIQUINHA_ROOT: raizDo(banco), ...IDENTIDADE };
  const estadoDaRodada = () => carregarDemanda(banco, "I-206").rodadas.find((r) => r.rodada_id === 2)?.estado;
  assert.equal(estadoDaRodada(), "gate_pr");

  const aprovado = arquivo("aprovado.json", { resultado: "aprovado", nota: 5 });
  assert.deepEqual(await cli(env, ["rodada", "decidir-pr", "I-206.R2", "--dados", aprovado]), {
    codigo: 1,
    out: "",
    err: "aprovar o PR é só na tela\n",
  });
  assert.equal(estadoDaRodada(), "gate_pr");
});
