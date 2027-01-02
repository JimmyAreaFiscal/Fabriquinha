import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { instalarPiFalso, type PassoPi } from "../../../../../apoio-testes/falsos/pi_falso.ts";
import { esperarCondicaoOuFalhar } from "../../../../../apoio-testes/espera_de_condicao.ts";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import {
  abrirTrabalhoDoAgente,
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { buscarProjeto, gravarProjeto } from "../../../../../apoio-testes/demandas_de_teste.ts";
import { criarRepositorioDeTeste } from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { ConversaComPersonaAberta, ListaDePersonas, PersonaComHistorico } from "../contrato/personas.ts";
import { PaginaDaDemanda } from "../contrato/demanda.ts";
import { montarSessoesDeAgente, Persona } from "../../../../modulos/sessoes/publico.ts";
import { demandasDoCicloDeVida } from "../../banco_da_fabriquinha.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

const dirDoPiFalso = mkdtempSync(join(tmpdir(), "fabriquinha-personas-"));
after(() => {
  rmSync(dirDoPiFalso, { recursive: true, force: true });
});
const piFalso = instalarPiFalso(dirDoPiFalso);
const PI_COM_OS_MODELOS: PassoPi[] = [
  {
    listaDeModelos: {
      tabela:
        "provider       model              context  max-out  thinking  images\n" +
        "claude-bridge  claude-opus-5-5    200K     64K      yes       yes\n" +
        "claude-bridge  claude-sonnet-5-5  200K     64K      yes       yes\n",
    },
  },
];
piFalso.roteirizar(PI_COM_OS_MODELOS);

const personaNova = {
  nome: "Testes",
  papel: "escreve os testes",
  autor_git: { nome: "Testes", email: "testes@fabriquinha.local" },
  prompt_base: "Você escreve testes.",
  modelo: { provedor: "claude-bridge", nome: "claude-sonnet-5-5" },
  effort: "low",
};

test("GET /api/personas lista as personas padrão com modelo e effort", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const r = await pedir("/api/personas");
  assert.equal(r.status, 200);
  const personas = ListaDePersonas.parse(r.json());
  assert.deepEqual(
    personas.map(({ nome, modelo, effort }) => [nome, `${modelo.provedor}/${modelo.nome}`, effort]),
    [
      ["Desenvolvimento", "claude-bridge/claude-sonnet-5-5", "medium"],
      ["Revisão", "claude-bridge/claude-opus-5-5", "medium"],
      ["Encerramento", "claude-bridge/claude-sonnet-5-5", "low"],
      ["Johnny Dev", "claude-bridge/claude-sonnet-5-5", "medium"],
      ["Ruth Tech Lead", "claude-bridge/claude-sonnet-5-5", "medium"],
      ["Amanda QA", "claude-bridge/claude-opus-5-5", "medium"],
      ["Montesquieu Revisor", "claude-bridge/claude-opus-5-5", "medium"],
      ["Fátima", "claude-bridge/claude-sonnet-5-5", "low"],
    ],
  );
  assert.equal((await pedir("/api/personas", { cookie: false })).status, 401);
});

test("POST /api/personas cadastra a persona, que passa a constar na lista e no GET por id", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const criada = await pedir("/api/personas", { metodo: "POST", corpo: personaNova });
  assert.equal(criada.status, 200);
  const persona = Persona.parse(criada.json());
  assert.equal(persona.nome, "Testes");
  const lida = PersonaComHistorico.parse((await pedir(`/api/personas/${String(persona.id)}`)).json());
  assert.deepEqual(lida, { ...persona, historico: [] });
  const nomes = ListaDePersonas.parse((await pedir("/api/personas")).json()).map(({ nome }) => nome);
  assert.ok(nomes.includes("Testes"));
});

test("CA-12: POST /api/personas com e-mail sem arroba responde 400 citando o e-mail e não cadastra", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const r = await pedir("/api/personas", {
    metodo: "POST",
    corpo: { ...personaNova, autor_git: { nome: "Testes", email: "sem-arroba" } },
  });
  assert.equal(r.status, 400);
  assert.match(r.json<{ erro: string }>().erro, /e-mail/);
  const nomes = ListaDePersonas.parse((await pedir("/api/personas")).json()).map(({ nome }) => nome);
  assert.ok(!nomes.includes("Testes"));
});

test("CA-13: POST /api/personas com o nome de uma persona existente é recusado citando o nome repetido", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const r = await pedir("/api/personas", { metodo: "POST", corpo: { ...personaNova, nome: "Revisão" } });
  assert.equal(r.status, 409);
  assert.match(r.json<{ erro: string }>().erro, /nome repetido/);
  assert.equal(ListaDePersonas.parse((await pedir("/api/personas")).json()).length, 8);
});

test("CA-7: PATCH /api/personas/:id troca o modelo mantendo id e nome, e o GET traz a troca no histórico", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const [desenvolvimento] = ListaDePersonas.parse((await pedir("/api/personas")).json());
  assert.ok(desenvolvimento);
  const alterada = await pedir(`/api/personas/${String(desenvolvimento.id)}`, {
    metodo: "PATCH",
    corpo: { modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" } },
  });
  assert.equal(alterada.status, 200);
  const persona = Persona.parse(alterada.json());
  assert.deepEqual([persona.id, persona.nome], [desenvolvimento.id, "Desenvolvimento"]);
  const { historico, modelo } = PersonaComHistorico.parse(
    (await pedir(`/api/personas/${String(desenvolvimento.id)}`)).json(),
  );
  assert.equal(modelo.nome, "claude-opus-5-5");
  assert.equal(historico.length, 1);
  assert.deepEqual(
    { ...historico[0], alterada_em: undefined },
    {
      campo: "modelo",
      valor_anterior: "claude-bridge/claude-sonnet-5-5",
      valor_novo: "claude-bridge/claude-opus-5-5",
      alterada_em: undefined,
    },
  );
  assert.ok(!Number.isNaN(Date.parse(String(historico[0]?.alterada_em))));
});

test("I-437 CA-7: POST e PATCH com um par fora de pi --list-models dão 400 'o modelo <provedor>/<nome> não existe no pi' e nada muda", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const inexistente = { provedor: "claude-bridge", nome: "nao-existe" };
  const criada = await pedir("/api/personas", { metodo: "POST", corpo: { ...personaNova, modelo: inexistente } });
  assert.equal(criada.status, 400);
  assert.match(criada.json<{ erro: string }>().erro, /o modelo claude-bridge\/nao-existe não existe no pi/);
  assert.equal(ListaDePersonas.parse((await pedir("/api/personas")).json()).length, 8);
  const alterada = await pedir("/api/personas/1", { metodo: "PATCH", corpo: { modelo: inexistente } });
  assert.equal(alterada.status, 400);
  assert.match(alterada.json<{ erro: string }>().erro, /o modelo claude-bridge\/nao-existe não existe no pi/);
  assert.equal(PersonaComHistorico.parse((await pedir("/api/personas/1")).json()).modelo.nome, "claude-sonnet-5-5");
  assert.equal((await pedir("/api/personas/1", { metodo: "PATCH", corpo: { effort: "low" } })).status, 200);
});

test("I-437: com o pi fora do ar, POST /api/personas não diz que o modelo não existe: a falha é do pi, e nada é criado", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  piFalso.roteirizar([{ listaDeModelos: { codigo: 1, stderr: "pi fora do ar" } }]);
  try {
    const r = await pedir("/api/personas", { metodo: "POST", corpo: personaNova });
    assert.equal(r.status, 409);
    assert.doesNotMatch(r.json<{ erro: string }>().erro, /não existe no pi/);
  } finally {
    piFalso.roteirizar(PI_COM_OS_MODELOS);
  }
  assert.equal(ListaDePersonas.parse((await pedir("/api/personas")).json()).length, 8);
});

test("PATCH /api/personas/:id recusa o nome no corpo (400) e a persona inexistente (404)", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  assert.equal((await pedir("/api/personas/1", { metodo: "PATCH", corpo: { nome: "Outro" } })).status, 400);
  assert.equal((await pedir("/api/personas/999", { metodo: "PATCH", corpo: { effort: "low" } })).status, 404);
  assert.equal((await pedir("/api/personas/999")).status, 404);
});

test("CA-4, CA-8: GET /api/personas/:id/rosto.svg devolve o mesmo SVG a cada pedido, com ETag e fundo claro", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const r = await pedir("/api/personas/1/rosto.svg");
  assert.equal(r.status, 200);
  assert.equal(r.headers["content-type"], "image/svg+xml");
  assert.equal(r.headers["cache-control"], "no-cache");
  assert.match(String(r.headers.etag), /^"[0-9a-f]{32}"$/);
  assert.match(r.corpo.toString("utf8"), /<rect width="980" height="980" fill="#[0-9a-f]{6}"\/>/);
  assert.deepEqual((await pedir("/api/personas/1/rosto.svg")).corpo, r.corpo);
  assert.notDeepEqual((await pedir("/api/personas/2/rosto.svg")).corpo, r.corpo);
});

test("GET /api/personas/:id/rosto.svg responde 304 com o ETag igual e o rosto novo depois de gerar outro", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const antes = await pedir("/api/personas/1/rosto.svg");
  const igual = await pedir("/api/personas/1/rosto.svg", { headers: { "if-none-match": String(antes.headers.etag) } });
  assert.deepEqual([igual.status, igual.corpo.length], [304, 0]);
  assert.equal((await pedir("/api/personas/1/rosto", { metodo: "POST" })).status, 204);
  const depois = await pedir("/api/personas/1/rosto.svg", { headers: { "if-none-match": String(antes.headers.etag) } });
  assert.equal(depois.status, 200);
  assert.notEqual(depois.headers.etag, antes.headers.etag);
  assert.notDeepEqual(depois.corpo, antes.corpo);
});

test("CA-5, CA-7: gerar outro rosto não grava histórico e a persona nova nasce com rosto", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const { id } = Persona.parse((await pedir("/api/personas", { metodo: "POST", corpo: personaNova })).json());
  assert.equal((await pedir(`/api/personas/${String(id)}/rosto.svg`)).status, 200);
  await pedir(`/api/personas/${String(id)}/rosto`, { metodo: "POST" });
  assert.deepEqual(PersonaComHistorico.parse((await pedir(`/api/personas/${String(id)}`)).json()).historico, []);
});

test("CA-11, CA-12: o rosto da persona 999 é 404 'não existe a persona 999' e nenhuma persona muda", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const etags = await Promise.all(
    [1, 2, 3].map(async (id) => (await pedir(`/api/personas/${String(id)}/rosto.svg`)).headers.etag),
  );
  for (const [metodo, caminho] of [
    ["GET", "/api/personas/999/rosto.svg"],
    ["POST", "/api/personas/999/rosto"],
  ] as const) {
    const r = await pedir(caminho, { metodo });
    assert.equal(r.status, 404);
    assert.match(r.json<{ erro: string }>().erro, /^não existe a persona 999/);
  }
  assert.deepEqual(
    await Promise.all([1, 2, 3].map(async (id) => (await pedir(`/api/personas/${String(id)}/rosto.svg`)).headers.etag)),
    etags,
  );
  assert.equal((await pedir("/api/personas/1/rosto.svg", { cookie: false })).status, 401);
});

const DESENVOLVIMENTO = 1;
const REVISAO = 2;
const JOHNNY_DEV = 4;
const RUTH = 5;

async function servirComProjetoLoja() {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const { pedir } = await servir(banco);
  const deletar = (id: number, corpo?: unknown) =>
    pedir(`/api/personas/${String(id)}/deletar`, { metodo: "POST", corpo });
  const restaurar = (id: number) => pedir(`/api/personas/${String(id)}/restaurar`, { metodo: "POST" });
  const listar = async (consulta = "") => ListaDePersonas.parse((await pedir(`/api/personas${consulta}`)).json());
  const nomes = async (consulta = "") => (await listar(consulta)).map(({ nome }) => nome);
  const projeto = (nome = "loja") => {
    const cadastrado = buscarProjeto(banco, nome);
    assert.ok(cadastrado);
    return cadastrado;
  };
  const personaDaEtapa = (etapa: string, nome?: string) =>
    projeto(nome).etapas.find((alocada) => alocada.etapa === etapa)?.persona_id;
  return { banco, pedir, deletar, restaurar, listar, nomes, projeto, personaDaEtapa };
}

const erroDe = (r: { json: () => Record<string, string> }): string => String(r.json().erro);

test("CA-1, CA-2: a persona deletada sai das ativas e entra nas deletadas com a data", async () => {
  const { pedir, deletar, listar, nomes } = await servirComProjetoLoja();
  assert.equal((await deletar(REVISAO)).status, 204);
  assert.ok(!(await nomes()).includes("Revisão"));
  assert.ok(!(await nomes("?situacao=ativas")).includes("Revisão"));
  const deletadas = await listar("?situacao=deletadas");
  assert.deepEqual(
    deletadas.map(({ nome, padrao_de }) => [nome, padrao_de]),
    [["Revisão", []]],
  );
  assert.ok(!Number.isNaN(Date.parse(String(deletadas[0]?.deletada_em))));
  const johnny = (await listar()).find(({ id }) => id === JOHNNY_DEV);
  assert.deepEqual(johnny?.padrao_de, ["ajustar_resultado", "implementar", "resolver_conflito"]);
  assert.equal(johnny.deletada_em, undefined);
  const desenvolvimento = (await listar()).find(({ id }) => id === DESENVOLVIMENTO);
  assert.deepEqual(desenvolvimento?.padrao_de, ["auditor_automatico"]);
  assert.equal((await pedir("/api/personas?situacao=todas")).status, 400);
});

test("CA-3: deletar persona alocada sem substituta é 409 com o projeto e a etapa, e ela segue ativa", async () => {
  const { deletar, nomes } = await servirComProjetoLoja();
  const r = await deletar(JOHNNY_DEV);
  assert.equal(r.status, 409);
  assert.match(erroDe(r), /loja.*Implementar/);
  assert.ok((await nomes()).includes("Johnny Dev"));
  assert.ok(!(await nomes("?situacao=deletadas")).includes("Johnny Dev"));
});

test("CA-4, CA-5, CA-11: a substituta assume as alocações dos dois projetos, com o mesmo effort e modelo, e as mantém após restaurar", async () => {
  const { banco, deletar, restaurar, projeto, personaDaEtapa } = await servirComProjetoLoja();
  banco.exec(
    "INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube) VALUES ('site', '/repos/site', 'main', 'github', 's')",
  );
  const modelo = { provedor: "claude-bridge", nome: "claude-opus-5-5" };
  const loja = projeto();
  gravarProjeto(banco, {
    ...loja,
    etapas: loja.etapas.map((alocada) =>
      alocada.etapa === "implementar" ? { ...alocada, effort: "high" as const, modelo } : alocada,
    ),
    persona_auditor_automatico: JOHNNY_DEV,
  });
  assert.equal((await deletar(JOHNNY_DEV, { substituta_id: RUTH })).status, 204);
  for (const nome of ["loja", "site"]) {
    for (const etapa of ["ajustar_resultado", "implementar", "resolver_conflito"]) {
      assert.equal(personaDaEtapa(etapa, nome), RUTH, `${nome} ${etapa}`);
    }
  }
  assert.equal(projeto().persona_auditor_automatico, RUTH);
  const implementar = projeto().etapas.find(({ etapa }) => etapa === "implementar");
  assert.deepEqual([implementar?.effort, implementar?.modelo], ["high", modelo]);
  assert.equal((await restaurar(JOHNNY_DEV)).status, 204);
  assert.equal(personaDaEtapa("implementar"), RUTH);
  assert.equal(projeto().persona_auditor_automatico, RUTH);
});

test("CA-6: substituta própria, deletada ou inexistente é 409 com o motivo, e nada muda", async () => {
  const { deletar, nomes, personaDaEtapa } = await servirComProjetoLoja();
  assert.equal((await deletar(REVISAO)).status, 204);
  for (const [substituta_id, motivo] of [
    [JOHNNY_DEV, /não substitui a si mesma/],
    [REVISAO, /Revisão foi deletada/],
    [999, /999 não existe/],
  ] as const) {
    const r = await deletar(JOHNNY_DEV, { substituta_id });
    assert.equal(r.status, 409);
    assert.match(erroDe(r), motivo);
  }
  assert.ok((await nomes()).includes("Johnny Dev"));
  assert.equal(personaDaEtapa("implementar"), JOHNNY_DEV);
  assert.equal((await deletar(3, { substituta_id: 999 })).status, 409);
  assert.ok((await nomes()).includes("Encerramento"));
  assert.equal((await deletar(3, { substituta: RUTH })).status, 400);
});

test("CA-7, CA-8, CA-12: deletar quem não existe é 404, deletar de novo e restaurar a ativa são 409", async () => {
  const { deletar, restaurar, listar } = await servirComProjetoLoja();
  assert.equal((await deletar(999)).status, 404);
  assert.equal((await restaurar(999)).status, 404);
  const ativa = await restaurar(REVISAO);
  assert.equal(ativa.status, 409);
  assert.match(erroDe(ativa), /não está deletada/);
  assert.equal((await deletar(REVISAO)).status, 204);
  const [antes] = await listar("?situacao=deletadas");
  const deNovo = await deletar(REVISAO);
  assert.equal(deNovo.status, 409);
  assert.match(erroDe(deNovo), /já foi deletada/);
  assert.deepEqual(await listar("?situacao=deletadas"), [antes]);
});

test("CA-9: a demanda continua com o nome da persona deletada no commit e na decisão", async () => {
  const { banco, pedir, deletar } = await servirComProjetoLoja();
  const trabalho = { tipo: "agente" as const, trabalho_id: "e-I-1-T3" };
  const base = agregadoNoEstado("I-1", "em_execucao");
  const decisao = {
    demanda_id: "I-1",
    ticket_id: 3,
    decisao_id: 1,
    gate: "gate_demanda",
    resultado: "aprovado",
    por: trabalho,
    em: "2026-01-01T00:00:00.000Z",
  };
  gravarAgregadoPronto(banco, { ...base, decisoes: [decisao] as unknown as typeof base.decisoes });
  abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 3 });
  banco.prepare("UPDATE processo_do_trabalho SET persona_id = ? WHERE id = ?").run(JOHNNY_DEV, trabalho.trabalho_id);
  banco
    .prepare(
      "INSERT INTO commit_ticket_demanda (sha, demanda_id, ticket_id, mensagem, em, persona_id) VALUES (?, 'I-1', 3, 'm', '2026-01-01T00:02:00.000Z', ?)",
    )
    .run("a".repeat(40), JOHNNY_DEV);
  assert.equal((await deletar(JOHNNY_DEV, { substituta_id: RUTH })).status, 204);
  const pagina = PaginaDaDemanda.parse((await pedir("/api/demandas/I-1")).json());
  assert.deepEqual([pagina.commits[0]?.persona?.nome, pagina.decisoes[0]?.persona?.nome], ["Johnny Dev", "Johnny Dev"]);
});

test("CA-10: restaurar devolve a persona com a mesma memória, prompt e histórico", async () => {
  const { pedir, deletar, restaurar, nomes } = await servirComProjetoLoja();
  const memoria = `/api/personas/${String(REVISAO)}/memoria/memoria.md`;
  const persona = `/api/personas/${String(REVISAO)}`;
  assert.equal((await pedir(memoria, { metodo: "PUT", corpo: { conteudo: "lembre disto" } })).status, 200);
  assert.equal((await pedir(persona, { metodo: "PATCH", corpo: { prompt_base: "Revise." } })).status, 200);
  const antes = [(await pedir(persona)).json(), (await pedir(memoria)).json()];
  assert.equal((await deletar(REVISAO)).status, 204);
  assert.equal((await restaurar(REVISAO)).status, 204);
  assert.ok((await nomes()).includes("Revisão"));
  assert.deepEqual([(await pedir(persona)).json(), (await pedir(memoria)).json()], antes);
});

test("CA-13: o nome de uma persona deletada fica reservado", async () => {
  const { pedir, deletar } = await servirComProjetoLoja();
  assert.equal((await deletar(REVISAO)).status, 204);
  const r = await pedir("/api/personas", { metodo: "POST", corpo: { ...personaNova, nome: "revisão" } });
  assert.equal(r.status, 409);
  assert.match(erroDe(r), /persona deletada/);
});

test("CA-16: a execução em curso segue com a persona deletada e a etapa já sai com a substituta", async () => {
  const { banco, pedir, deletar } = await servirComProjetoLoja();
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 3 });
  banco.prepare("UPDATE processo_do_trabalho SET persona_id = ? WHERE id = ?").run(JOHNNY_DEV, trabalho_id);
  assert.equal((await deletar(JOHNNY_DEV, { substituta_id: RUTH })).status, 204);
  assert.deepEqual(
    { ...banco.prepare("SELECT persona_id, fim FROM processo_do_trabalho WHERE id = ?").get(trabalho_id) },
    { persona_id: JOHNNY_DEV, fim: null },
  );
  assert.equal(PersonaComHistorico.parse((await pedir(`/api/personas/${String(JOHNNY_DEV)}`)).json()).id, JOHNNY_DEV);
  const etapas = demandasDoCicloDeVida(banco).projeto("loja", "confira").etapas;
  assert.equal(etapas.find(({ etapa }) => etapa === "implementar")?.persona_id, RUTH);
});

type Pedir = Awaited<ReturnType<typeof servir>>["pedir"];

function cadastrarSitePelaApi(pedir: Pedir, configuracoes: object, auditor_automatico?: object) {
  const { repo, bare } = criarRepositorioDeTeste();
  const url = "https://github.com/dono/site.git";
  execFileSync("git", ["-C", repo, "remote", "set-url", "origin", url]);
  execFileSync("git", ["-C", repo, "config", `url.${bare}.insteadOf`, url]);
  writeFileSync(join(dirDoPiFalso, "gh"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  process.env.PATH = `${dirDoPiFalso}:${process.env.PATH ?? ""}`;
  return pedir("/api/projetos", {
    metodo: "POST",
    corpo: {
      nome: "site",
      raiz_git: repo,
      branch_base: "integracao",
      preparacao: [],
      instalacao: [],
      configuracoes,
      auditor_automatico,
    },
  });
}

test("o cadastro de projeto recusa a persona deletada escolhida e não grava", async () => {
  const { banco, pedir, deletar } = await servirComProjetoLoja();
  assert.equal((await deletar(REVISAO)).status, 204);
  const r = await cadastrarSitePelaApi(pedir, { implementar: { persona_id: REVISAO } });
  assert.equal(r.status, 409, erroDe(r));
  assert.match(erroDe(r), /persona 2 não existe ou foi deletada/);
  assert.equal(buscarProjeto(banco, "site"), undefined);
});

test("CA-15: com a padrão de Planejar deletada, o cadastro pede a escolha em Planejar e não grava", async () => {
  const { banco, pedir, deletar } = await servirComProjetoLoja();
  assert.equal((await deletar(RUTH, { substituta_id: JOHNNY_DEV })).status, 204);
  for (const configuracoes of [{}, { planejar: { effort: "high" } }]) {
    const r = await cadastrarSitePelaApi(pedir, configuracoes);
    assert.equal(r.status, 409, erroDe(r));
    assert.match(erroDe(r), /escolha uma persona em Planejar/);
    assert.equal(buscarProjeto(banco, "site"), undefined);
  }
  const escolhida = await cadastrarSitePelaApi(pedir, { planejar: { persona_id: JOHNNY_DEV } });
  assert.equal(escolhida.status, 200, erroDe(escolhida));
});

test("com a padrão do Auditor automático deletada, o cadastro pede a escolha nele e não grava", async () => {
  const { banco, pedir, deletar } = await servirComProjetoLoja();
  assert.equal((await deletar(1, { substituta_id: RUTH })).status, 204);
  for (const auditor of [undefined, { effort: "low" }]) {
    const r = await cadastrarSitePelaApi(pedir, {}, auditor);
    assert.equal(r.status, 409, erroDe(r));
    assert.match(erroDe(r), /escolha uma persona em Auditor automático/);
    assert.equal(buscarProjeto(banco, "site"), undefined);
  }
});

test("CA-14: a persona deletada é somente leitura, nada é gravado, e restaurada volta a aceitar", async () => {
  const { banco, pedir, deletar, restaurar } = await servirComProjetoLoja();
  const persona = `/api/personas/${String(REVISAO)}`;
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  banco
    .prepare(
      "INSERT INTO commit_ticket_demanda (sha, demanda_id, ticket_id, mensagem, em, persona_id) VALUES (?, 'I-1', 3, 'm', '2026-01-01T00:02:00.000Z', ?)",
    )
    .run("a".repeat(40), REVISAO);
  const fato = banco
    .prepare(
      `INSERT INTO fato_memoria_persona (persona_id, fato, resultado, conclusao, justificativa, demanda_id, em)
      VALUES (?, 'f', 'r', 'c', 'j', 'I-1', '2026-01-01T00:00:00.000Z')`,
    )
    .run(REVISAO);
  const gravarAprendizado = banco.prepare(
    `INSERT INTO versao_memoria_persona
    (persona_id, arquivo, versao, conteudo, origem, referencia, aprendizado, justificativa, em)
    VALUES (?, 'memoria.md', ?, 'm', 'reprocessamento', 'I-1', 'a', 'j', '2026-01-01T00:00:00.000Z')`,
  );
  gravarAprendizado.run(REVISAO, 1);
  gravarAprendizado.run(REVISAO, 2);
  const feedback = { demanda_id: "I-1", artefato_tipo: "commit", artefato_id: "a".repeat(40), texto: "t" };
  const darFeedback = () => pedir("/api/personas/feedback", { metodo: "POST", corpo: feedback });
  const { id } = (await darFeedback()).json();
  const entrada = `/api/personas/feedback/${String(id)}`;
  const escritas = [
    () => pedir(`${persona}/aprendizados/2/desfazer`, { metodo: "POST" }),
    () => pedir(`${persona}/memoria/memoria.md`, { metodo: "PUT", corpo: { conteudo: "novo" } }),
    () => pedir(`${persona}/memoria/memoria.md/reverter`, { metodo: "POST", corpo: { versao: 1 } }),
    () => pedir(`${persona}/fatos/${String(fato.lastInsertRowid)}/arquivar`, { metodo: "POST" }),
    () => pedir(persona, { metodo: "PATCH", corpo: { prompt_base: "Revise." } }),
    () => pedir(`${persona}/rosto`, { metodo: "POST" }),
    darFeedback,
    () => pedir(entrada, { metodo: "PATCH", corpo: { texto: "outro" } }),
    () => pedir(entrada, { metodo: "DELETE" }),
    () => pedir(`${persona}/conversas`, { metodo: "POST", corpo: {} }),
  ];
  const linhasGravadas = () => banco.prepare("SELECT total_changes() AS total").get()?.total;
  assert.equal((await deletar(REVISAO)).status, 204);
  const antes = linhasGravadas();
  for (const [indice, escrever] of escritas.entries()) {
    const r = await escrever();
    assert.equal(r.status, 409, `escrita ${String(indice)}`);
    assert.match(erroDe(r), /Revisão foi deletada e pode ser restaurada/);
  }
  const modeloForaDoPi = { modelo: { provedor: "claude-bridge", nome: "nao-existe" } };
  assert.equal((await pedir(persona, { metodo: "PATCH", corpo: modeloForaDoPi })).status, 409);
  assert.equal(linhasGravadas(), antes);
  assert.equal((await pedir(`${persona}/memoria/memoria.md`)).status, 200);
  assert.equal((await pedir("/api/personas/999/rosto", { metodo: "POST" })).status, 404);

  assert.equal((await restaurar(REVISAO)).status, 204);
  piFalso.roteirizar([{ resposta: "", usuario: false }]);
  let ultima = await pedir(persona);
  for (const [indice, escrever] of escritas.entries()) {
    ultima = await escrever();
    assert.ok(ultima.status === 200 || ultima.status === 204, `escrita ${String(indice)}: ${String(ultima.status)}`);
  }
  const { sessao_id } = ConversaComPersonaAberta.parse(ultima.json());
  await esperarCondicaoOuFalhar(() => piFalso.prompts().length > 0, "o prompt da conversa chegar ao pi");
  const execucao = banco.prepare("SELECT id FROM processo_do_trabalho WHERE trabalho_id = ?").get(sessao_id);
  await montarSessoesDeAgente({ banco }).encerrar(String(execucao?.id));
});
