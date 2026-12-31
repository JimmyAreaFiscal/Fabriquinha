import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { after, test } from "node:test";
import { lerArquivo, lerLinhas } from "../../../../../apoio-testes/banco/acesso_ao_banco.ts";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { mensagem } from "../../../../shared/nucleo/erros.ts";
import { Endereco } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { carregarDemanda } from "../../../../modulos/ciclo_de_vida/processo/publico.ts";
import { comDemanda } from "../../../../modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import { hospedagemFalsa } from "../../../../../apoio-testes/falsos/hospedagem_falsa.ts";
import { montarDemandasDoBanco } from "../../banco_da_fabriquinha.ts";
import { executarFabriquinha } from "../../executar_fabriquinha.ts";
import { ErroDeUso } from "../comando.ts";
import { COMANDOS_DEMANDA_EXTERNA } from "./demanda_externa.ts";

const novoBancoTemporario = fabricaDeBancosTemporarios();
const base = mkdtempSync(join(tmpdir(), "fabriquinha-demanda-externa-"));
const pasta = mkdtempSync(join(base, "pasta-"));
const cwd = process.cwd();
process.chdir(pasta);
process.env.GH_TOKEN = "token-do-servico";
const hospedagem = hospedagemFalsa(base);
after(() => {
  process.chdir(cwd);
  rmSync(base, { recursive: true, force: true });
});

const arquivo = (nome: string, conteudo: string | object): string => {
  const caminho = join(pasta, nome);
  writeFileSync(caminho, typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo));
  return caminho;
};

const CRITERIOS = { criterios: [{ id: "CA-1", dado: "d", quando: "q", entao: "e" }] };
const DESENHO = { resumo: "r", arquivosPrevistos: [{ caminho: "src/a.ts", acao: "criar", motivo: "m" }] };
const HTML = "<!doctype html><p>x</p>";
arquivo("desc.md", "descrição");
arquivo("criterios.json", CRITERIOS);
arquivo("desenho.json", DESENHO);
arquivo("desenho.html", HTML);

const bancoDaRaiz = new Map<string | undefined, DatabaseSync>();
const novaRaiz = (hospedagemDoProjeto = "github"): NodeJS.ProcessEnv => {
  const { raiz, banco: b } = novoBancoTemporario();
  b.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
    VALUES ('fabriquinha', '${pasta}', 'main', '${hospedagemDoProjeto}', 'k')`);
  bancoDaRaiz.set(raiz, b);
  return { FABRIQUINHA_ROOT: raiz, FABRIQUINHA_FERRAMENTA: "claude", FABRIQUINHA_SESSAO: "S1" };
};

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
interface Visao {
  id: string;
  titulo: string;
  descricao: string;
  objetivo?: string;
  estado: string;
  enviada: boolean;
  dependencias: string[];
  avisos: string[];
  itens_do_boards?: unknown;
  evidencias: { tipo: string; arquivos: { nome: string; sha256: string }[] }[];
}
interface Schema {
  dados: { properties: { criterios: unknown } };
  arquivos: { min: number; max?: number };
}
const ler = (s: Saida): unknown => {
  assert.equal(s.err, "");
  assert.equal(s.codigo, 0);
  assert.match(s.out, /^[^\n]+\n$/);
  return JSON.parse(s.out);
};
const json = (s: Saida) => ler(s) as Visao;
const jsonSchema = (s: Saida) => ler(s) as Schema;
/** A mensagem com que `Endereco.ler` recusa `texto`. */
function recusaDoEndereco(texto: string): string {
  try {
    Endereco.ler(texto);
  } catch (erro) {
    return mensagem(erro);
  }
  throw new Error(`${texto} deveria ser rejeitado`);
}

const falha = (s: Saida, codigo: number, mensagem: RegExp) => {
  assert.deepEqual([s.codigo, s.out], [codigo, ""]);
  assert.match(s.err, mensagem);
};

const REGISTRAR_SEM_OBJETIVO = [
  "demanda",
  "registrar",
  "--projeto",
  "fabriquinha",
  "--titulo",
  "T",
  "--tipo",
  "funcionalidade",
];
const REGISTRAR = [...REGISTRAR_SEM_OBJETIVO, "--objetivo", "Prompts menores sem perder qualidade"];
const registrar = async (env: NodeJS.ProcessEnv, extra: string[] = []) =>
  json(await cli(env, [...REGISTRAR, "--descricao", "desc.md", ...extra])).id;
const outra = (env: NodeJS.ProcessEnv) => ({ ...env, FABRIQUINHA_SESSAO: "S2" });
const completar = async (env: NodeJS.ProcessEnv, id: string, pular = "") => {
  const evid = [
    ["criterios_aceite", "criterios.json"],
    ["desenho_solucao", "desenho.json", "--arquivo", "desenho.html"],
  ].filter(([tipo]) => tipo !== pular);
  for (const [tipo, dados, ...resto] of evid) {
    json(await cli(env, ["demanda", "evidencia", id, String(tipo), "--dados", String(dados), ...resto]));
  }
};

test("CA-1 e CA-2: registra I-n não enviada e a seguinte com dependência", async () => {
  const env = novaRaiz();
  const r = json(await cli(env, [...REGISTRAR, "--descricao", "desc.md"]));
  assert.deepEqual([r.id, r.enviada, r.dependencias], ["I-1", false, []]);
  const d = json(await cli(env, [...REGISTRAR, "--descricao", "-", "--dep", "1"], "do stdin"));
  assert.deepEqual([d.id, d.descricao, d.dependencias], ["I-2", "do stdin", ["I-1"]]);
});

test("CA-1: registrar com --objetivo grava o objetivo e a demanda o mostra", async () => {
  const env = novaRaiz();
  const registrada = json(await cli(env, [...REGISTRAR, "--descricao", "desc.md"]));
  assert.equal(registrada.objetivo, "Prompts menores sem perder qualidade");
  const vista = json(await cli(env, ["demanda", "ver", registrada.id]));
  assert.equal(vista.objetivo, "Prompts menores sem perder qualidade");
});

test("CA-2: registrar sem --objetivo dá código 2 dizendo o que falta, e vazio é recusado; nada é criado", async () => {
  const env = novaRaiz();
  falha(await cli(env, [...REGISTRAR_SEM_OBJETIVO, "--descricao", "desc.md"]), 2, /^falta --objetivo/);
  falha(await cli(env, [...REGISTRAR_SEM_OBJETIVO, "--objetivo", "  ", "--descricao", "desc.md"]), 1, /objetivo/);
  assert.equal(await registrar(env), "I-1");
});

test("CA-3: editar --objetivo antes do envio troca o objetivo e a demanda o mostra", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  assert.equal(
    json(await cli(env, ["demanda", "editar", id, "--objetivo", "Novo objetivo"])).objetivo,
    "Novo objetivo",
  );
  assert.equal(json(await cli(env, ["demanda", "ver", id])).objetivo, "Novo objetivo");
});

test("CA-3: dependência inexistente é rejeitada e nada é criado", async () => {
  const env = novaRaiz();
  falha(await cli(env, [...REGISTRAR, "--descricao", "desc.md", "--dep", "I-9"]), 1, /I-9/);
  assert.equal(await registrar(env), "I-1");
});

test("CA-4: projeto inexistente é rejeitado e o número não é consumido", async () => {
  const env = novaRaiz();
  const args = [...REGISTRAR, "--descricao", "desc.md"];
  args[3] = "nao-existe";
  falha(await cli(env, args), 1, /projeto nao-existe não existe/);
  assert.equal(await registrar(env), "I-1");
});

test("CA-5: sem ferramenta ou sessão de origem, código 2 nomeando o que falta", async () => {
  const env = novaRaiz();
  const args = [...REGISTRAR, "--descricao", "desc.md"];
  falha(await cli({ ...env, FABRIQUINHA_FERRAMENTA: "" }, args), 2, /^falta a ferramenta de origem/);
  falha(await cli({ ...env, FABRIQUINHA_SESSAO: "" }, args), 2, /^falta a sessão de origem/);
  falha(await cli({ FABRIQUINHA_ROOT: env.FABRIQUINHA_ROOT }, args), 2, /ferramenta.* e a sessão/);
  assert.equal(
    await registrar({ ...env, FABRIQUINHA_FERRAMENTA: "", FABRIQUINHA_SESSAO: "" }, [
      "--ferramenta",
      "pi",
      "--sessao",
      "x",
    ]),
    "I-1",
  );
});

test("CA-6: sem --titulo, código 2", async () => {
  const env = novaRaiz();
  falha(await cli(env, ["demanda", "registrar", "--projeto", "fabriquinha"]), 2, /^falta --titulo/);
});

test("CA-7, CA-8 e CA-9: editar pela autora, por outra sessão e depois do envio", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  assert.equal(json(await cli(env, ["demanda", "editar", id, "--titulo", "Novo"])).titulo, "Novo");
  const d = json(await cli(env, ["demanda", "editar", "1", "--descricao", "-"], "outra"));
  assert.equal(d.descricao, "outra");
  falha(
    await cli(outra(env), ["demanda", "editar", id, "--titulo", "X"]),
    1,
    /só a ferramenta claude da sessão S1 pode editar/,
  );
  assert.equal(json(await cli(env, ["demanda", "ver", id])).titulo, "Novo");
  await completar(env, id);
  json(await cli(env, ["demanda", "enviar", id]));
  falha(await cli(env, ["demanda", "editar", id, "--titulo", "X"]), 1, /congelado/);
});

test("CA-10: evidência com anexo guarda o arquivo por SHA-256 e a demanda a lista", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  const r = json(
    await cli(env, [
      "demanda",
      "evidencia",
      id,
      "desenho_solucao",
      "--dados",
      "desenho.json",
      "--arquivo",
      "desenho.html",
    ]),
  );
  assert.deepEqual(r.avisos, []);
  const [ev] = json(await cli(env, ["demanda", "ver", id])).evidencias;
  assert.ok(ev);
  assert.equal(ev.tipo, "desenho_solucao");
  assert.deepEqual(
    ev.arquivos.map((a: { nome: string }) => a.nome),
    ["desenho.html"],
  );
  const b = bancoDaRaiz.get(env.FABRIQUINHA_ROOT);
  assert.ok(b);
  assert.equal(lerArquivo(b, ev.arquivos[0]?.sha256 ?? "").toString(), HTML);
});

test("anexo fora da pasta do comando é rejeitado", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  const fora = join(base, "fora.html");
  writeFileSync(fora, HTML);
  falha(
    await cli(env, ["demanda", "evidencia", id, "desenho_solucao", "--dados", "desenho.json", "--arquivo", fora]),
    1,
    /fora da pasta do comando/,
  );
  assert.equal(existsSync(fora), true);
});

const EVIDENCIA = (id: string, tipo: string, dados: string, arquivo: string) => [
  "demanda",
  "evidencia",
  id,
  tipo,
  "--dados",
  dados,
  "--arquivo",
  arquivo,
];
const anexosGuardados = (env: NodeJS.ProcessEnv) => {
  const b = bancoDaRaiz.get(env.FABRIQUINHA_ROOT);
  return b ? lerLinhas(b, "SELECT caminho, mime, sha256 FROM arquivo_evidencia") : [];
};

test("anexo que é link simbólico para fora da pasta é recusado e nada é guardado (O_NOFOLLOW)", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  const segredo = join(base, "segredo.html");
  writeFileSync(segredo, HTML);
  symlinkSync(segredo, join(pasta, "link.html"));
  falha(
    await cli(env, EVIDENCIA(id, "desenho_solucao", "desenho.json", "link.html")),
    1,
    /link\.html é um link simbólico/,
  );
  assert.deepEqual(anexosGuardados(env), []);
  assert.deepEqual(json(await cli(env, ["demanda", "ver", id])).evidencias, []);
});

test("anexo trocado por link durante a submissão nunca guarda o conteúdo de fora (/proc/self/fd)", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  const b = bancoDaRaiz.get(env.FABRIQUINHA_ROOT);
  assert.ok(b);
  const segredo = join(base, "segredo-troca.html");
  writeFileSync(segredo, "<!doctype html>SEGREDO");
  arquivo("regular.html", HTML);
  arquivo("troca.html", HTML);
  const trocador = spawn(
    "/bin/sh",
    [
      "-c",
      `while :; do cp regular.html r.tmp; mv -f r.tmp troca.html; ln -sf '${segredo}' l.tmp; mv -fT l.tmp troca.html; done`,
    ],
    { cwd: pasta, stdio: "ignore" },
  );
  const fim = once(trocador, "close");
  await once(trocador, "spawn");
  const guardados = new Set<string>();
  try {
    for (let i = 0; i < 300; i++) {
      const saida = await cli(env, EVIDENCIA(id, "desenho_solucao", "desenho.json", "troca.html"));
      if (saida.codigo === 0) {
        for (const { sha256 } of anexosGuardados(env)) guardados.add(lerArquivo(b, String(sha256)).toString());
      } else assert.match(saida.err, /troca\.html é um link simbólico/);
    }
  } finally {
    trocador.kill();
    await fim;
  }
  assert.deepEqual([...guardados], [HTML]);
});

test("anexo: a classe vem dos bytes iniciais, não da extensão, e o limite da classe vale", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  const comportamento = arquivo("comportamento.json", { descricao: "lento", comoReproduzir: ["abrir"] });
  arquivo("passos.png", "passo 1: abrir");
  json(await cli(env, EVIDENCIA(id, "comportamento", comportamento, "passos.png")));
  assert.deepEqual(
    anexosGuardados(env).map((a) => [a.caminho, a.mime]),
    [["passos.png", "text/plain; charset=utf-8"]],
  );
  arquivo("grande.png", "a".repeat(5 * 1024 * 1024 + 1));
  falha(await cli(env, EVIDENCIA(id, "comportamento", comportamento, "grande.png")), 1, /grande\.png tem 5\.0 MiB/);
});

test("evidência: tipo inválido, sem --dados e JSON inválido", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  falha(await cli(env, ["demanda", "evidencia", id, "foo", "--dados", "x"]), 2, /foo não é evidência da demanda/);
  falha(await cli(env, ["demanda", "evidencia", id, "criterios_aceite"]), 2, /^falta --dados/);
  falha(
    await cli(env, ["demanda", "evidencia", id, "criterios_aceite", "--dados", "-"], "{"),
    1,
    /não é um JSON válido/,
  );
});

const USO = {
  sessoes: [
    {
      ferramenta: "claude",
      sessao: "S1",
      linhas: [
        {
          provedor: "anthropic",
          modelo: "opus",
          tokens_entrada: 10,
          tokens_saida: 2,
          tokens_cache_leitura: 0,
          tokens_cache_escrita: 0,
        },
      ],
    },
  ],
};
const linhasDeUso = (env: NodeJS.ProcessEnv) => {
  const b = bancoDaRaiz.get(env.FABRIQUINHA_ROOT);
  return b ? lerLinhas(b, "SELECT demanda_id, linhas FROM uso_declarado") : [];
};

test("CA-6: uso inválido sai com o caminho do campo e a dica; o válido enviado duas vezes deixa uma só linha", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  arquivo("uso_invalido.json", {
    sessoes: [{ ...USO.sessoes[0], linhas: [{ ...USO.sessoes[0]?.linhas[0], tokens_entrada: -1 }] }],
  });
  falha(
    await cli(env, ["demanda", "uso", id, "--dados", "uso_invalido.json"]),
    1,
    /sessoes\.0\.linhas\.0\.tokens_entrada.*corrija o campo indicado e submeta de novo/s,
  );
  assert.deepEqual(linhasDeUso(env), []);
  arquivo("uso.json", USO);
  for (let vez = 0; vez < 2; vez++)
    assert.deepEqual(json(await cli(env, ["demanda", "uso", id, "--dados", "uso.json"])).avisos, []);
  const [linha, ...resto] = linhasDeUso(env);
  assert.ok(linha);
  assert.deepEqual(resto, []);
  assert.equal(linha.demanda_id, id);
  assert.deepEqual(JSON.parse(String(linha.linhas)), [
    {
      modelo: "anthropic/opus",
      tokens_entrada: 10,
      tokens_saida: 2,
      tokens_cache_leitura: 0,
      tokens_cache_escrita: 0,
      custo: null,
      chamadas: 0,
    },
  ]);
});

test("uso: falta --dados, JSON inválido, outra sessão antes do envio e demanda terminada", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  falha(await cli(env, ["demanda", "uso", id]), 2, /^falta --dados/);
  falha(await cli(env, ["demanda", "uso", id, "--dados", "-"], "{"), 1, /não é um JSON válido/);
  arquivo("uso.json", USO);
  falha(await cli(outra(env), ["demanda", "uso", id, "--dados", "uso.json"]), 1, /só a ferramenta claude da sessão S1/);
  await completar(env, id);
  json(await cli(env, ["demanda", "enviar", id]));
  json(await cli(outra(env), ["demanda", "uso", id, "--dados", "uso.json"]));
  bancoDaRaiz
    .get(env.FABRIQUINHA_ROOT)
    ?.exec(`UPDATE processo_demanda SET estado = 'concluida' WHERE demanda_id = '${id}'`);
  falha(await cli(env, ["demanda", "uso", id, "--dados", "uso.json"]), 1, /já terminou \(concluida\)/);
});

test("uso: a sessão que outra demanda já informou é avisada e não é contada de novo", async () => {
  const env = novaRaiz();
  const primeira = await registrar(env);
  const segunda = await registrar(env);
  arquivo("uso.json", USO);
  await cli(env, ["demanda", "uso", primeira, "--dados", "uso.json"]);
  const { avisos } = json(await cli(env, ["demanda", "uso", segunda, "--dados", "uso.json"]));
  assert.match(String(avisos[0]), /já consta na demanda I-1 e não é contada de novo para I-2/);
  assert.equal(linhasDeUso(env).length, 1);
});

test("CA-2: o endereço inválido sai com a mensagem de Endereco.ler e o de rodada ou ticket não é de demanda", async () => {
  const env = novaRaiz();
  const { codigo, out, err } = await cli(env, ["demanda", "ver", "I-x"]);
  assert.deepEqual([codigo, out], [1, ""]);
  assert.ok(err.includes(recusaDoEndereco("I-x")), err);
  falha(await cli(env, ["demanda", "ver", "I-1.R2"]), 1, /I-1\.R2 não é o endereço de uma demanda/);
  falha(await cli(env, ["demanda", "ver", "I-1.T2"]), 1, /I-1\.T2 não é o endereço de uma demanda/);
});

test("CA-12: schema do tipo com as regras de arquivo", async () => {
  const env = novaRaiz();
  const s = jsonSchema(await cli(env, ["demanda", "schema", "criterios_aceite"]));
  assert.ok(s.dados.properties.criterios);
  assert.equal(s.arquivos.max, 0);
  assert.ok(jsonSchema(await cli(env, ["demanda", "schema", "desenho_solucao"])).arquivos.min >= 1);
});

test("CA-13: enviar sem desenho_solucao lista o que falta e não envia", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  await completar(env, id, "desenho_solucao");
  falha(await cli(env, ["demanda", "enviar", id]), 1, /desenho_solucao.*submeta/);
  assert.equal(json(await cli(env, ["demanda", "ver", id])).enviada, false);
});

test("CA-14 e CA-16: enviar com as duas evidências e ver", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  await completar(env, id);
  const e = json(await cli(env, ["demanda", "enviar", id]));
  assert.equal(e.enviada, true);
  assert.equal(e.estado, "gate_demanda");
  const v = json(await cli({ FABRIQUINHA_ROOT: env.FABRIQUINHA_ROOT }, ["demanda", "ver", id]));
  assert.deepEqual(v.evidencias.map((x: { tipo: string }) => x.tipo).sort(), ["criterios_aceite", "desenho_solucao"]);
});

test("CA-15: outra sessão não envia", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  await completar(env, id);
  falha(await cli(outra(env), ["demanda", "enviar", id]), 1, /só a ferramenta claude da sessão S1 pode enviar/);
  assert.equal(json(await cli(env, ["demanda", "ver", id])).enviada, false);
});

async function registradaEmEncerramento(env: NodeJS.ProcessEnv, integrada = false): Promise<string> {
  const id = await registrar(env);
  hospedagem.zerar();
  hospedagem.abrirPr({ head: `fabriquinha/${id}`, base: "main", titulo: "final", corpo: "c", estado: "aberto" });
  const banco = bancoDaRaiz.get(env.FABRIQUINHA_ROOT);
  assert.ok(banco);
  montarDemandasDoBanco(banco).configurarSdlc({
    nome: "fabriquinha",
    harness: "pi",
    branch_base: "main",
    chave_sonarqube: "k",
    persona_auditor_automatico: 1,
    raiz_git: pasta,
    hospedagem: "github",
    etapas: [],
    verificacoes: {
      preparacao: [],
      instalacao: [],
      fitness: [],
      linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "true" }],
      e2e: [],
      globs: [],
    },
  });
  comDemanda(banco, id, (ag) => ({
    ...ag,
    demanda: { ...ag.demanda, estado: "encerrar_demanda", enviada: true },
    tickets: [
      {
        demanda_id: id,
        ticket_id: 9,
        etapa: "encerrar_demanda",
        criado_por: { tipo: "fabriquinha" },
        estado: "aberto",
        estado_alterado_em: ag.demanda.estado_alterado_em,
      },
    ],
    encerramento: {
      demanda_id: id,
      branch: `fabriquinha/${id}`,
      base: "main",
      sha_verificado: "abc",
      limpeza_pendente: [],
      integracao: integrada ? { sha: "def" } : undefined,
    },
    pull_requests: [
      {
        numero: 1,
        url: "https://pr/1",
        head: "abc",
        estado: "aberto",
        atualizado_em: ag.demanda.estado_alterado_em,
      },
    ],
  }));
  return id;
}

test("CA-8: o problema da ferramenta externa imprime o problema registrado e a demanda volta à revisão", async () => {
  const env = novaRaiz();
  const id = await registradaEmEncerramento(env);
  arquivo("problema.md", "o deploy quebrou o login");
  const r = ler(await cli(env, ["demanda", "problema", id, "--descricao", "problema.md"])) as Visao & {
    problema: { origem: string; passo: string; descricao: string };
  };
  assert.deepEqual(
    [r.estado, r.problema.origem, r.problema.passo, r.problema.descricao],
    ["revisar_demanda", "externo", "manual", "o deploy quebrou o login"],
  );
  assert.equal(json(await cli(env, ["demanda", "ver", id])).estado, "revisar_demanda");
});

test("CA-8: o problema da ferramenta externa com o encerramento em execução imprime o JSON e a demanda continua legível", async () => {
  const env = novaRaiz();
  const id = await registradaEmEncerramento(env);
  const banco = bancoDaRaiz.get(env.FABRIQUINHA_ROOT);
  assert.ok(banco);
  comDemanda(banco, id, (ag) => ({
    ...ag,
    tickets: ag.tickets.map((t) => (t.ticket_id === 9 ? { ...t, estado: "em_execucao" as const } : t)),
    tentativas: [
      { ticket: Endereco.doTicket(id, 9), numero: 1, processo_id: "exec-1", inicio: ag.demanda.estado_alterado_em },
    ],
  }));
  arquivo("problema.md", "o deploy quebrou o login");
  const r = ler(await cli(env, ["demanda", "problema", id, "--descricao", "problema.md"])) as Visao & {
    problema: { origem: string };
  };
  assert.deepEqual([r.estado, r.problema.origem], ["revisar_demanda", "externo"]);
  assert.equal(json(await cli(env, ["demanda", "ver", id])).estado, "revisar_demanda");
});

test("CA-2: o problema da ferramenta externa na demanda concluída imprime o problema e a demanda volta à revisão", async () => {
  const env = novaRaiz();
  const id = await registradaEmEncerramento(env, true);
  const banco = bancoDaRaiz.get(env.FABRIQUINHA_ROOT);
  assert.ok(banco);
  banco.exec(`UPDATE processo_demanda SET estado = 'concluida' WHERE demanda_id = '${id}'`);
  banco.exec(`UPDATE demanda SET situacao = 'concluido' WHERE id = '${id}'`);
  arquivo("problema.md", "o login quebrou depois do merge");
  const r = ler(await cli(env, ["demanda", "problema", id, "--descricao", "problema.md"])) as Visao & {
    problema: { origem: string; descricao: string };
  };
  assert.deepEqual(
    [r.estado, r.problema.origem, r.problema.descricao],
    ["revisar_demanda", "externo", "o login quebrou depois do merge"],
  );
  assert.equal(json(await cli(env, ["demanda", "ver", id])).estado, "revisar_demanda");
});

test("CA-7: o problema da demanda arquivada pela ferramenta externa é recusado e nada muda", async () => {
  const env = novaRaiz();
  const id = await registradaEmEncerramento(env, true);
  const banco = bancoDaRaiz.get(env.FABRIQUINHA_ROOT);
  assert.ok(banco);
  banco.exec(`UPDATE processo_demanda SET estado = 'arquivada' WHERE demanda_id = '${id}'`);
  arquivo("problema.md", "o login quebrou");
  falha(
    await cli(env, ["demanda", "problema", id, "--descricao", "problema.md"]),
    1,
    /o problema só se registra com a demanda em encerramento ou concluída/,
  );
  assert.equal(json(await cli(env, ["demanda", "ver", id])).estado, "arquivada");
});

test("CA-7: o problema sem --descricao é uso inválido e com descrição em branco é recusado", async () => {
  const env = novaRaiz();
  const id = await registradaEmEncerramento(env);
  falha(await cli(env, ["demanda", "problema", id]), 2, /^falta --descricao/);
  falha(await cli(env, ["demanda", "problema", id, "--descricao", "-"], "  "), 1, /descreva o problema/);
  assert.equal(json(await cli(env, ["demanda", "ver", id])).estado, "encerrar_demanda");
});

test("CA-9 e CA-10: o problema fora do encerramento ou com o PR final integrado é recusado e nada muda", async () => {
  const env = novaRaiz();
  const emExecucao = await registrar(env);
  falha(
    await cli(env, ["demanda", "problema", emExecucao, "--descricao", "-"], "x"),
    1,
    /o problema só se registra com a demanda em encerramento/,
  );
  const integrada = await registradaEmEncerramento(env, true);
  falha(await cli(env, ["demanda", "problema", integrada, "--descricao", "-"], "x"), 1, /o PR final já foi integrado/);
  assert.equal(json(await cli(env, ["demanda", "ver", integrada])).estado, "encerrar_demanda");
});

test("CA-10: o problema com o PR final mergeado na plataforma, antes da integração gravada, é recusado e nada muda", async () => {
  const env = novaRaiz();
  const id = await registradaEmEncerramento(env);
  hospedagem.mudar(1, { estado: "mergeado" });
  const banco = bancoDaRaiz.get(env.FABRIQUINHA_ROOT);
  assert.ok(banco);
  const antes = carregarDemanda(banco, id);
  falha(await cli(env, ["demanda", "problema", id, "--descricao", "-"], "x"), 1, /o PR final já foi integrado/);
  assert.deepEqual(carregarDemanda(banco, id), antes);
});

test("CA-17: decidir, cancelar e arquivar só existem na API: com o serviço parado, orientam a subi-lo", async () => {
  const env = novaRaiz();
  const id = await registrar(env);
  for (const c of ["decidir", "cancelar", "arquivar"]) {
    falha(await cli(env, ["demanda", c, id]), 1, /suba-o com fabriquinha servidor/);
  }
  assert.equal(json(await cli(env, ["demanda", "ver", id])).estado, "entender_e_desenhar");
});

const itemGravado = (numero: number, tipo: string, titulo: string) => ({
  numero,
  tipo,
  titulo,
  link: `https://dev.azure.com/org/loja/_workitems/edit/${String(numero)}`,
});
const BUG = itemGravado(11, "Bug", "Total errado");
const TASK = itemGravado(12, "Task", "Gravar o item");
const PBI_PRONTO = itemGravado(13, "Product Backlog Item", "Exportar");

function semearBoards(): void {
  hospedagem.zerar();
  hospedagem.semearItem(11, { tipo: "Bug", titulo: "Total errado", estado: "New" });
  hospedagem.semearItem(12, { tipo: "Task", titulo: "Gravar o item", estado: "In Progress" });
  hospedagem.semearItem(13, { tipo: "Product Backlog Item", titulo: "Exportar", estado: "Done" });
  hospedagem.semearItem(21, { tipo: "Epic", titulo: "E", estado: "New" });
  hospedagem.semearItem(22, { tipo: "Feature", titulo: "F", estado: "New" });
  hospedagem.semearItem(23, { tipo: "Product Backlog Item", titulo: "R", estado: "Removed" });
}

const opcoesDeItem = (numeros: readonly string[]) => numeros.flatMap((numero) => ["--item", numero]);
const pedirRegistro = (env: NodeJS.ProcessEnv, ...numeros: string[]) =>
  cli(env, [...REGISTRAR, "--descricao", "desc.md", ...opcoesDeItem(numeros)]);

test("CA-2, CA-3 e CA-7: no azure-devops a demanda nasce com os itens na ordem informada, sem repetir", async () => {
  semearBoards();
  const env = novaRaiz("azure-devops");
  assert.deepEqual(json(await pedirRegistro(env, "11")).itens_do_boards, [BUG]);
  assert.deepEqual(json(await pedirRegistro(env, "13", "12", "13")).itens_do_boards, [PBI_PRONTO, TASK]);
});

const RECUSAS_NO_AZURE: [string, string[], RegExp][] = [
  ["CA-1: sem --item", [], /^informe ao menos um item do Azure Boards \(Task, PBI ou Bug\) com --item\n$/],
  ["CA-4: número inexistente depois de um aceito", ["11", "999"], /item 999 do Azure Boards: .*TF401232/],
  ["CA-5: Epic", ["21"], /item 21 do Azure Boards é do tipo Epic .*Task, Product Backlog Item ou Bug/],
  ["CA-5: Feature", ["22"], /item 22 do Azure Boards é do tipo Feature .*Task, Product Backlog Item ou Bug/],
  ["CA-6: PBI em Removed", ["23"], /item 23 foi removido do Boards/],
];
for (const [caso, numeros, recusa] of RECUSAS_NO_AZURE) {
  test(`${caso} é recusado sem criar a demanda nem gastar o ID`, async () => {
    semearBoards();
    const env = novaRaiz("azure-devops");
    falha(await pedirRegistro(env, ...numeros), 1, recusa);
    falha(await cli(env, ["demanda", "ver", "I-1"]), 1, /I-1/);
    assert.equal(json(await pedirRegistro(env, "11")).id, "I-1");
  });
}

test("CA-8: o az sem acesso recusa o registro com o erro dele e a orientação, sem criar a demanda", async () => {
  semearBoards();
  const env = novaRaiz("azure-devops");
  hospedagem.falhar("boards work-item show", "TF400813: The user is not authorized to access this resource.");
  falha(await pedirRegistro(env, "11"), 1, /TF400813: .*confira o acesso do az/);
  hospedagem.voltarAAceitarTudo();
  assert.equal(json(await pedirRegistro(env, "11")).id, "I-1");
});

test("CA-9 e CA-10: no github a demanda nasce sem item, e --item é recusado no registro e na edição", async () => {
  semearBoards();
  const env = novaRaiz();
  const recusa = /só projeto no Azure DevOps aceita item do Boards/;
  falha(await pedirRegistro(env, "11"), 1, recusa);
  const registrada = json(await pedirRegistro(env));
  assert.deepEqual([registrada.id, "itens_do_boards" in registrada], ["I-1", false]);
  falha(await cli(env, ["demanda", "editar", "I-1", "--item", "11"]), 1, recusa);
  assert.deepEqual(hospedagem.chamadas(), []);
});

test("--item que não é número inteiro positivo é uso inválido, e o projeto inexistente é recusado antes do az", async () => {
  semearBoards();
  const env = novaRaiz("azure-devops");
  for (const numero of ["abc", "0", "1.5", "-3", ""]) {
    falha(await cli(env, [...REGISTRAR, "--descricao", "desc.md", `--item=${numero}`]), 2, /não é um número de item/);
  }
  falha(await cli(env, ["demanda", "editar", "I-1", "--item", "abc"]), 2, /não é um número de item/);
  const emProjetoInexistente = [...REGISTRAR, "--descricao", "desc.md", "--item", "11"];
  emProjetoInexistente[3] = "nao-existe";
  falha(await cli(env, emProjetoInexistente), 1, /projeto nao-existe não existe/);
  assert.deepEqual(hospedagem.chamadas(), []);
});

test("CA-11: editar --item troca a lista; a recusa a mantém e editar sem --item não consulta o az", async () => {
  semearBoards();
  const env = novaRaiz("azure-devops");
  const { id } = json(await pedirRegistro(env, "11", "13"));
  const editar = (quem: NodeJS.ProcessEnv, ...opcoes: string[]) => cli(quem, ["demanda", "editar", id, ...opcoes]);
  assert.deepEqual(json(await editar(env, "--item", "12")).itens_do_boards, [TASK]);
  falha(await editar(env, "--item", "23"), 1, /foi removido do Boards/);
  falha(await editar(outra(env), "--item", "11"), 1, /só a ferramenta claude da sessão S1 pode editar/);
  hospedagem.falhar("boards work-item show", "TF400813: sem acesso");
  assert.deepEqual(json(await editar(env, "--titulo", "Outro")).itens_do_boards, [TASK]);
  assert.deepEqual(json(await cli(env, ["demanda", "ver", id])).itens_do_boards, [TASK]);
});

test("CA-13: o rascunho de projeto azure-devops registrado antes, sem item, é enviado sem consultar o az", async () => {
  semearBoards();
  const env = novaRaiz();
  const id = await registrar(env);
  await completar(env, id);
  bancoDaRaiz.get(env.FABRIQUINHA_ROOT)?.exec("UPDATE projeto SET hospedagem = 'azure-devops'");
  const enviada = json(await cli(env, ["demanda", "enviar", id]));
  assert.deepEqual([enviada.enviada, "itens_do_boards" in enviada], [true, false]);
  assert.deepEqual(hospedagem.chamadas(), []);
});

test("com FABRIQUINHA_EXECUCAO a tabela externa não vale", async () => {
  const env = { ...novaRaiz(), FABRIQUINHA_EXECUCAO: "E-1" };
  falha(await cli(env, ["demanda", "registrar", "--projeto", "loja"]), 2, /comando desconhecido/);
});

test("a ajuda lista a seção externa", async () => {
  const { out } = await cli({}, ["demanda", "--help"]);
  assert.match(out, /Ferramenta externa, demandas/);
  assert.match(out, /fabriquinha demanda registrar/);
});

test("CA-19: a skill traz um exemplo de cada comando e cada comando citado existe", () => {
  const skill = readFileSync(join(cwd, "pacote-pi", "skills", "demanda-externa", "SKILL.md"), "utf8");
  const citados = [...skill.matchAll(/^fabriquinha demanda (\S+)/gm)].map((m) => m[1]);
  const existentes = COMANDOS_DEMANDA_EXTERNA.map((c) => c.nome.split(" ")[1]);
  assert.deepEqual(existentes.sort(), [
    "editar",
    "enviar",
    "evidencia",
    "problema",
    "registrar",
    "schema",
    "uso",
    "ver",
  ]);
  for (const c of citados) assert.ok(existentes.includes(c), c);
  for (const c of existentes) assert.ok(citados.includes(c), c);
  assert.ok(skill.trimEnd().split("\n").length <= 100);
  assert.ok(new ErroDeUso("x") instanceof Error);
});
