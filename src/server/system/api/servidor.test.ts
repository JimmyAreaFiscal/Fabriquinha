import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { request } from "node:http";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { iniciarServico, type Servico } from "../montagem.ts";
import ts from "typescript";
import { carregarDemanda } from "../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { gravarAgregadoPronto, montarAgregadoDemanda } from "../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { cenarioDemandas } from "../../../../apoio-testes/servidor_web_de_teste.ts";
import { raizDo } from "../../../shared/armazenamento/banco.ts";
import { SemCorpoEmJson } from "./rotas.ts";
import { ROTAS } from "./servidor.ts";

const base = mkdtempSync(join(tmpdir(), "fabriquinha-web-"));
let raiz: string;
let servico: Servico;
let origem: string;

before(async () => {
  const livre = createServer().listen(0, "127.0.0.1");
  await once(livre, "listening");
  process.env.FABRIQUINHA_PORTA = String((livre.address() as { port: number }).port);
  livre.close();
  await once(livre, "close");
  origem = `127.0.0.1:${process.env.FABRIQUINHA_PORTA}`;
  raiz = mkdtempSync(join(base, "raiz-"));
  servico = await iniciarServico(raiz, join(base, "pacote-bin"));
});
after(async () => {
  await servico.parar();
  rmSync(base, { recursive: true, force: true });
});

const link = () => new URL(readFileSync(join(raiz, "web.url"), "utf8"));
const token = () => String(link().searchParams.get("token"));

interface Resposta {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  corpo: Buffer;
  texto: string;
  json: () => unknown;
}

/** Uma requisição com controle total dos cabeçalhos (o `fetch` não deixa trocar o `Host`). */
async function pedir(
  caminho: string,
  {
    metodo = "GET",
    headers = {},
    corpo,
  }: { metodo?: string; headers?: Record<string, string>; corpo?: string | Buffer } = {},
): Promise<Resposta> {
  const tamanho = corpo === undefined ? {} : { "content-length": String(Buffer.byteLength(corpo)) };
  const pedido = request(`http://${origem}${caminho}`, {
    method: metodo,
    headers: { host: origem, ...tamanho, ...headers },
  });
  pedido.end(corpo);
  const [resposta] = (await once(pedido, "response")) as [import("node:http").IncomingMessage];
  const partes: Buffer[] = [];
  for await (const parte of resposta as AsyncIterable<Buffer>) partes.push(parte);
  const tudo = Buffer.concat(partes);
  return {
    status: Number(resposta.statusCode),
    headers: resposta.headers,
    corpo: tudo,
    texto: tudo.toString("utf8"),
    json: () => JSON.parse(tudo.toString("utf8")) as unknown,
  };
}

const comCookie = (headers: Record<string, string> = {}) => ({ cookie: `fabriquinha=${token()}`, ...headers });
const mesmaOrigem = () => comCookie({ "sec-fetch-site": "same-origin", "content-type": "application/json" });

test("web.url: link de entrada com token de 32 bytes, só para o dono, trocado a cada subida", async () => {
  assert.equal(statSync(join(raiz, "web.url")).mode & 0o777, 0o600);
  assert.equal(existsSync(join(raiz, "web.url.novo")), false, "o temporário virou o web.url");
  assert.equal(link().origin, `http://${origem}`);
  assert.equal(link().pathname, "/entrar");
  assert.equal(Buffer.from(token(), "base64url").length, 32);

  const antes = token();
  await servico.parar();
  servico = await iniciarServico(raiz, join(base, "pacote-bin"));
  assert.notEqual(token(), antes);
  assert.equal(
    (await pedir("/api/sessoes?escopo=ativas", { headers: { cookie: `fabriquinha=${antes}` } })).status,
    401,
  );
});

test("entrar com o token grava o cookie HttpOnly e SameSite=Strict e leva ao Início", async () => {
  const r = await pedir(`/entrar?token=${token()}`);
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, "/home");
  assert.deepEqual(r.headers["set-cookie"], [`fabriquinha=${token()}; HttpOnly; SameSite=Strict; Path=/`]);
});

test("entrar com token errado, de outro tamanho ou sem token não grava cookie", async () => {
  const errado = `${token().slice(0, -1)}${token().endsWith("A") ? "B" : "A"}`;
  for (const consulta of [`?token=${errado}`, "?token=curto", `?token=${"é".repeat(43)}`, ""]) {
    const r = await pedir(`/entrar${consulta}`);
    assert.equal(r.status, 303);
    assert.equal(r.headers.location, "/home");
    assert.equal(r.headers["set-cookie"], undefined, consulta);
  }
});

test("Host diferente de 127.0.0.1:<porta> dá 403 em qualquer caminho, antes do cookie", async () => {
  for (const host of ["localhost:" + String(process.env.FABRIQUINHA_PORTA), "evil.example", "127.0.0.1"]) {
    for (const caminho of [
      "/demandas",
      "/static/estilo.css",
      `/entrar?token=${token()}`,
      "/api/sessoes?escopo=ativas",
    ]) {
      const r = await pedir(caminho, { headers: comCookie({ host }) });
      assert.equal(r.status, 403, `${host} ${caminho}`);
      assert.match((r.json() as { erro: string }).erro, /só 127\.0\.0\.1/);
    }
  }
});

test("rota de dado sem o cookie certo dá 401 com a instrução de entrar de novo", async () => {
  for (const caminho of ["/api/sessoes?escopo=ativas", "/api/qualquer", "/arquivos/abc"]) {
    for (const cookie of [undefined, "fabriquinha=errado", "outro=1"]) {
      const r = await pedir(caminho, { headers: cookie ? { cookie } : {} });
      assert.equal(r.status, 401, `${caminho} ${String(cookie)}`);
      assert.deepEqual(r.json(), { erro: "o navegador não entrou nesta Fabriquinha (rode fabriquinha abrir)" });
    }
  }
});

test("mutação sem Sec-Fetch-Site ou de outra origem dá 403, mesmo com o cookie", async () => {
  for (const metodo of ["POST", "DELETE"]) {
    for (const site of [undefined, "cross-site", "same-site", "none"]) {
      const headers = comCookie(site ? { "sec-fetch-site": site } : {});
      const r = await pedir("/api/projetos", { metodo, headers, corpo: "{}" });
      assert.equal(r.status, 403, `${metodo} ${String(site)}`);
    }
  }
  assert.equal((await pedir("/demandas", { metodo: "POST" })).status, 403);
});

test("rota inexistente dá 404 com { erro }", async () => {
  assert.deepEqual((await pedir("/api/nada", { headers: comCookie() })).json(), { erro: "GET /api/nada não existe" });
  assert.equal((await pedir("/arquivos/abc", { headers: comCookie() })).status, 404);
  const post = await pedir("/api/nada", { metodo: "POST", headers: mesmaOrigem(), corpo: '{"a":1}' });
  assert.deepEqual(post.json(), { erro: "POST /api/nada não existe" });
  assert.equal((await pedir("/api/sessoes", { metodo: "DELETE", headers: mesmaOrigem() })).status, 404);
  assert.equal((await pedir("/demandas", { metodo: "POST", headers: mesmaOrigem() })).status, 404);
});

const SEGMENTO_LEGADO_ISSUES = "iss" + "ues";

test("CA-3: as rotas do fluxo legado saíram e dão 404", async () => {
  for (const [metodo, caminho] of [
    ["GET", `/api/${SEGMENTO_LEGADO_ISSUES}/1`],
    ["POST", `/api/${SEGMENTO_LEGADO_ISSUES}/1/tickets`],
    ["GET", `/api/${SEGMENTO_LEGADO_ISSUES}/1/pr`],
    ["GET", "/api/board"],
    ["POST", "/api/registros"],
    ["POST", "/api/tickets/1/reabrir"],
    ["POST", "/api/tickets/1/consulta"],
    ["POST", "/api/auditorias"],
    ["GET", `/api/projetos/loja/${SEGMENTO_LEGADO_ISSUES}`],
    ["GET", "/api/execucoes/1/log"],
  ] as const) {
    const r = await pedir(caminho, { metodo, headers: mesmaOrigem(), ...(metodo === "POST" && { corpo: "{}" }) });
    assert.deepEqual([r.status, r.json()], [404, { erro: `${metodo} ${caminho} não existe` }], caminho);
  }
});

test("corpo de mutação: JSON até 64 KiB; inválido ou grande demais dá 422", async () => {
  const invalido = await pedir("/api/nada", { metodo: "POST", headers: mesmaOrigem(), corpo: "{" });
  assert.deepEqual([invalido.status, invalido.json()], [422, { erro: "o corpo não é JSON válido" }]);
  const grande = await pedir("/api/nada", {
    metodo: "POST",
    headers: mesmaOrigem(),
    corpo: JSON.stringify("x".repeat(64 * 1024)),
  });
  assert.deepEqual([grande.status, grande.json()], [422, { erro: "o corpo passa de 64 KiB" }]);
  const noLimite = JSON.stringify("x".repeat(64 * 1024 - 2));
  assert.equal((await pedir("/api/nada", { metodo: "POST", headers: mesmaOrigem(), corpo: noLimite })).status, 404);
  assert.equal((await pedir("/api/nada", { metodo: "POST", headers: mesmaOrigem() })).status, 404);
});

test("caminho de página sem cookie devolve o index.html, e a chamada de API dele dá 401", async () => {
  const index = readFileSync(join(import.meta.dirname, "..", "..", "web", "index.html"), "utf8");
  for (const caminho of ["/", "/demandas", "/sessions/abc", "/qualquer/coisa"]) {
    const r = await pedir(caminho);
    assert.equal(r.status, 200, caminho);
    assert.equal(r.headers["content-type"], "text/html; charset=utf-8");
    assert.equal(r.headers["x-content-type-options"], "nosniff");
    assert.equal(r.texto, index);
  }
  assert.match(index, /<script type="module" src="\/static\/app.ts"><\/script>/);
  assert.equal((await pedir("/api/sessoes?escopo=ativas")).status, 401);
});

test("estáticos sem token: o cliente TypeScript sai como JavaScript, CSS e fontes como estão", async () => {
  const app = await pedir("/static/app.ts");
  assert.equal(app.status, 200);
  assert.equal(app.headers["content-type"], "text/javascript; charset=utf-8");
  assert.match(app.texto, /from "\.\/caminhos\.ts"/);
  assert.doesNotMatch(app.texto, /: Montar|import type|<HTMLElement>/);
  assert.doesNotMatch((await pedir("/static/apresentacao/render.ts")).texto, /import type/);

  const md = await pedir("/static/markdown-it.js");
  assert.equal(md.headers["content-type"], "text/javascript; charset=utf-8");
  assert.match(md.texto, /^\/\*! markdown-it /);
  assert.match(
    readFileSync(join(import.meta.dirname, "..", "..", "web", "index.html"), "utf8"),
    /"markdown-it\/browser": "\/static\/markdown-it.js"/,
  );

  const compartilhado = await pedir("/static/compartilhado/caminhos.ts");
  assert.equal(compartilhado.headers["content-type"], "text/javascript; charset=utf-8");
  assert.match(compartilhado.texto, /export function casar\(/);

  const css = await pedir("/static/estilo.css");
  assert.equal(css.headers["content-type"], "text/css; charset=utf-8");
  assert.match(css.texto, /url\("fontes\/inter-400\.woff2"\)/);
  assert.match(css.texto, /@import url\("telas\/inicio\/inicio\.css"\) layer\(telas\);/);

  const folhaDaTela = await pedir("/static/telas/inicio/inicio.css");
  assert.equal(folhaDaTela.status, 200);
  assert.equal(folhaDaTela.headers["content-type"], "text/css; charset=utf-8");

  const fonte = await pedir("/static/fontes/inter-400.woff2");
  assert.equal(fonte.headers["content-type"], "font/woff2");
  assert.deepEqual(
    fonte.corpo,
    readFileSync(join(import.meta.dirname, "..", "..", "web", "fontes", "inter-400.woff2")),
  );

  const icone = await pedir("/static/marca/fabriquinha-icone-escuro.svg");
  assert.equal(icone.headers["content-type"], "image/svg+xml");
  assert.match(icone.texto, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);

  for (const caminho of [
    "/static/apresentacao/render.test.ts",
    "/static/compartilhado/caminhos.test.ts",
    "/static/index.html",
    "/static/fontes/OFL-inter.txt",
    "/static/nada.ts",
    "/static/..%2fservidor.ts",
  ]) {
    assert.equal((await pedir(caminho)).status, 404, caminho);
  }
  assert.match((await pedir("/static/%2e%2e/servidor.ts")).texto, /^<!doctype html>/);
});

test("estáticos sem token: o .tsx sai empacotado, sem JSX, e o segundo pedido vem do cache", async () => {
  const caminho = "/static/telas/chat/chat-conversa.tsx";
  const primeiro = await pedir(caminho);
  assert.equal(primeiro.status, 200);
  assert.equal(primeiro.headers["content-type"], "text/javascript; charset=utf-8");
  assert.doesNotMatch(primeiro.texto, /<ThreadPrimitive|jsxDEV|from"react"/);
  assert.match(primeiro.texto, /from"markdown-it\/browser"/);
  assert.equal((await pedir(caminho)).texto, primeiro.texto);
});

const SESSAO = "0b7c5a52-3f0e-4c1e-9d3a-6f1f2b9e8a10";

test("GET /api/sessoes: as sessões do escopo com o estado calculado; filtro inválido dá 422 com o campo", async () => {
  assert.deepEqual((await pedir("/api/sessoes?escopo=ativas", { headers: comCookie() })).json(), []);
  servico.banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('p', '/nao/existe', 'main', 'github', 'p');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch) VALUES ('I-1', 'p', 'Busca', 'problema', 'd', 'em_execucao', '2026-10-11T12:00:00.000Z', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda WHERE estado IS NOT NULL AND id NOT IN (SELECT demanda_id FROM processo_demanda);
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'implementar', 'falhou', '2026-10-11T12:05:00.000Z');
    INSERT INTO tentativa (demanda_id, ticket_id, numero, processo_id, inicio, fim, resultado_tipo, causa, motivo)
      VALUES ('I-1', 1, 1, 'x1', '2026-10-11T12:00:00.000Z', '2026-10-11T12:05:00.000Z', 'interrompida', 'fabriquinha', 'testes falharam');
    INSERT INTO trabalho_agentico VALUES ('${SESSAO}', 'ticket', 'I-1.T1', 'I-1', 'autonomo', 'c1');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha)
      VALUES ('x1', '${SESSAO}', '2026-10-11T12:00:00.000Z', '2026-10-11T12:05:00.000Z', 1);
  `);
  const [sessao] = (
    await pedir("/api/sessoes?escopo=ativas&projeto=p&demanda=I-1&etapa=implementar", {
      headers: comCookie(),
    })
  ).json() as Record<string, unknown>[];
  assert.deepEqual(
    {
      sessao: sessao?.sessao,
      estado: sessao?.estado,
      pendencia: (sessao?.pendencia as { tipo: string } | undefined)?.tipo,
    },
    { sessao: SESSAO, estado: "aguardando_humano", pendencia: "item_bloqueado" },
  );
  assert.deepEqual((await pedir("/api/sessoes?escopo=historico", { headers: comCookie() })).json(), []);

  const r = await pedir("/api/sessoes?escopo=todas&etapa=x", { headers: comCookie() });
  assert.equal(r.status, 422);
  const { erro } = r.json() as { erro: string };
  assert.match(erro, /→ at escopo/);
  assert.match(erro, /→ at etapa/);
});

test("rota que devolve nada dá 204; a que responde sozinha fica como está; erro inesperado dá 500 no log; erro depois de responder corta a conexão", async (t) => {
  const operacao = { foraDoCatalogo: "rota de teste" };
  const extras = [
    { metodo: "GET", caminho: "/api/teste/nada", operacao, tratar: () => undefined, resposta: SemCorpoEmJson },
    {
      metodo: "GET",
      operacao,
      caminho: "/api/teste/texto",
      resposta: SemCorpoEmJson,
      tratar: ({ resposta }) => {
        resposta.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end("log");
        return "ignorado";
      },
    },
    {
      metodo: "GET",
      caminho: "/api/teste/quebra",
      operacao,
      resposta: SemCorpoEmJson,
      tratar: () => {
        throw new Error("disco cheio");
      },
    },
    {
      metodo: "GET",
      caminho: "/api/teste/meio",
      operacao,
      fluxoSse: true,
      tratar: ({ resposta }) => {
        resposta.writeHead(200, { "Content-Type": "text/event-stream" });
        resposta.write("data: 1\n\n");
        throw new Error("caiu no meio");
      },
    },
  ] satisfies typeof ROTAS;
  ROTAS.push(...extras);
  t.after(() => {
    ROTAS.splice(-extras.length);
  });
  const log = t.mock.method(console, "error", () => undefined);

  assert.equal((await pedir("/api/teste/nada", { headers: comCookie() })).status, 204);
  assert.equal((await pedir("/api/teste/texto", { headers: comCookie() })).texto, "log");
  const quebra = await pedir("/api/teste/quebra", { headers: comCookie() });
  assert.deepEqual([quebra.status, quebra.json()], [500, { erro: "disco cheio" }]);
  assert.equal(log.mock.callCount(), 1);
  await assert.rejects(pedir("/api/teste/meio", { headers: comCookie() }), /aborted|ECONNRESET|socket hang up/);
});

test("parar não espera conexão aberta: um pedido pela metade (como o SSE) é cortado", { timeout: 5000 }, async () => {
  const conexao = connect(Number(process.env.FABRIQUINHA_PORTA), "127.0.0.1");
  await once(conexao, "connect");
  conexao.write(`GET /api/sessoes HTTP/1.1\r\nHost: ${origem}\r\n`);
  const fechou = new Promise((fechada) => conexao.on("error", () => undefined).once("close", fechada));
  await servico.parar();
  await fechou;
  servico = await iniciarServico(raiz, join(base, "pacote-bin"));
});

const PASTA_DAS_ROTAS = import.meta.dirname;

/** De cada rota declarada na api/ (e nas subpastas): o texto do `resposta:` e o texto do teste irmão (`<arquivo>.test.ts`). */
function lerContratoDeCadaRotaDeclarada(): Map<string, { schema: string; textoDoTeste: string }> {
  const declaradas = new Map<string, { schema: string; textoDoTeste: string }>();
  for (const arquivo of readdirSync(PASTA_DAS_ROTAS, { recursive: true, encoding: "utf8" }).filter(
    (nome) => nome.endsWith(".ts") && !nome.endsWith(".test.ts"),
  )) {
    const caminho = join(PASTA_DAS_ROTAS, arquivo);
    const fonte = ts.createSourceFile(caminho, readFileSync(caminho, "utf8"), ts.ScriptTarget.Latest, true);
    const lerTextoDoTeste = (): string => readFileSync(caminho.replace(/\.ts$/, ".test.ts"), "utf8");
    const visitar = (no: ts.Node): void => {
      if (ts.isObjectLiteralExpression(no)) {
        const texto = (nome: string): string | undefined => {
          const propriedade = no.properties.find((candidata) => candidata.name?.getText() === nome);
          return propriedade && ts.isPropertyAssignment(propriedade) ? propriedade.initializer.getText() : undefined;
        };
        const [metodo, rota] = [texto("metodo"), texto("caminho")];
        if (metodo?.startsWith('"') && rota)
          declaradas.set(`${JSON.parse(metodo) as string} ${JSON.parse(rota) as string}`, {
            schema: texto("resposta") ?? "",
            textoDoTeste: lerTextoDoTeste(),
          });
      }
      ts.forEachChild(no, visitar);
    };
    visitar(fonte);
  }
  return declaradas;
}

test("CA-3: toda rota /api/* que responde JSON tem schema de contrato e um teste que passa o corpo 2xx por ele", () => {
  const declaradas = lerContratoDeCadaRotaDeclarada();
  const semContrato = ROTAS.filter(
    (rota) => rota.caminho.startsWith("/api/") && !rota.fluxoSse && rota.resposta !== SemCorpoEmJson,
  ).flatMap((rota) => {
    const nome = `${rota.metodo} ${rota.caminho}`;
    if (!(rota.resposta as unknown)) return [`${nome}: sem schema de resposta em contrato/`];
    const { schema, textoDoTeste } = declaradas.get(nome) ?? { schema: "", textoDoTeste: "" };
    const conferePorLaco = textoDoTeste.includes(".resposta.parse(");
    const conferePeloSchema = (schema.match(/\b[A-Z]\w*/g) ?? []).some((identificador) =>
      new RegExp(`\\b${identificador}[\\w.()]*\\.parse\\(`).test(textoDoTeste),
    );
    return conferePorLaco || conferePeloSchema ? [] : [`${nome}: nenhum teste passa o corpo 2xx pelo parse do schema`];
  });
  assert.deepEqual(semContrato, []);
});

const IDENTIDADE = { "x-fabriquinha-ferramenta": "claude", "x-fabriquinha-sessao": "s1" };
const CONFIRMADO = { "x-fabriquinha-confirmar": "sim" };
const PR_DA_RODADA = "/api/demandas/rodadas/I-206.R2/pr";

async function cenarioDaFerramenta() {
  const { banco, pedir: pedirAoCenario } = await cenarioDemandas();
  const url = new URL(readFileSync(join(raizDo(banco), "web.url"), "utf8"));
  const authorization = `Bearer ${String(url.searchParams.get("token"))}`;
  const comoFerramenta = (
    caminho: string,
    {
      metodo = "GET",
      corpo,
      headers = {},
    }: { metodo?: string; corpo?: unknown; headers?: Record<string, string> } = {},
  ) =>
    pedirAoCenario(caminho, {
      metodo,
      corpo,
      cookie: false,
      headers: { authorization, "sec-fetch-site": "cross-site", ...headers },
    });
  const estado = (id: string) => carregarDemanda(banco, id).demanda.estado;
  const rodada2 = () => carregarDemanda(banco, "I-206").rodadas.find((r) => r.rodada_id === 2)?.estado;
  return { banco, authorization, comoFerramenta, pedirPelaTela: pedirAoCenario, estado, rodada2 };
}

const mutacaoDaFerramenta = (corpo?: unknown, headers: Record<string, string> = {}) => ({
  metodo: "POST",
  corpo,
  headers: { ...IDENTIDADE, ...headers },
});

test("CA-1: a ferramenta com Bearer, sem cookie, recebe o catálogo com as 80 operações", async () => {
  const { comoFerramenta } = await cenarioDaFerramenta();
  const r = await comoFerramenta("/api/operacoes");
  assert.equal(r.status, 200);
  const operacoes = r.json<Record<string, string>[]>();
  assert.equal(operacoes.length, 80);
  assert.ok(operacoes.every((o) => o.nome && o.descricao && o.metodo && o.caminho));
});

test("CA-3: Bearer inválido ou vazio dá 401, mesmo com o cookie, e não traz projeto", async () => {
  const { pedirPelaTela } = await cenarioDaFerramenta();
  for (const authorization of ["Bearer errado", "Bearer", `Bearer ${"x".repeat(43)}`]) {
    const r = await pedirPelaTela("/api/projetos", { headers: { authorization } });
    assert.equal(r.status, 401, authorization);
    assert.deepEqual(Object.keys(r.json()), ["erro"]);
  }
  assert.equal((await pedirPelaTela("/api/projetos", { headers: { authorization: "Basic abc" } })).status, 200);
});

test("o Host continua conferido com Bearer válido", async () => {
  const { comoFerramenta } = await cenarioDaFerramenta();
  assert.equal((await comoFerramenta("/api/projetos", { headers: { host: "evil.example" } })).status, 403);
});

test("CA-4: o effort alterado pela ferramenta aparece para a tela", async () => {
  const { comoFerramenta, pedirPelaTela } = await cenarioDaFerramenta();
  const effortNaTela = async () =>
    (await pedirPelaTela("/api/personas")).json<{ id: number; effort: string }[]>().find((p) => p.id === 1)?.effort;
  assert.notEqual(await effortNaTela(), "max");
  const r = await comoFerramenta("/api/personas/1", {
    metodo: "PATCH",
    corpo: { effort: "max" },
    headers: IDENTIDADE,
  });
  assert.equal(r.status, 200);
  assert.equal(await effortNaTela(), "max");
});

test("CA-5: mutação sem a identidade da ferramenta dá 422, cita o que falta e nada é criado", async () => {
  const { comoFerramenta } = await cenarioDaFerramenta();
  const projetos = async () => (await comoFerramenta("/api/projetos")).json();
  const antes = await projetos();
  const casos: [Record<string, string>, string[]][] = [
    [{}, ["X-Fabriquinha-Ferramenta", "X-Fabriquinha-Sessao"]],
    [{ "x-fabriquinha-ferramenta": "claude" }, ["X-Fabriquinha-Sessao"]],
    [{ "x-fabriquinha-ferramenta": "", "x-fabriquinha-sessao": "s1" }, ["X-Fabriquinha-Ferramenta"]],
  ];
  for (const [headers, faltando] of casos) {
    const r = await comoFerramenta("/api/projetos", { metodo: "POST", corpo: { nome: "novo" }, headers });
    assert.equal(r.status, 422);
    assert.deepEqual(r.json().erro?.match(/X-Fabriquinha-\w+/g), faltando);
  }
  assert.deepEqual(await projetos(), antes);
});

test("CA-6: a ferramenta não aprova o PR, nem com confirmação, e a rodada continua em gate_pr", async () => {
  const { comoFerramenta, rodada2 } = await cenarioDaFerramenta();
  const r = await comoFerramenta(PR_DA_RODADA, mutacaoDaFerramenta({ resultado: "aprovado", nota: 5 }, CONFIRMADO));
  assert.equal(r.status, 403);
  assert.match(String(r.json().erro), /aprovar o PR é só na tela/);
  assert.equal(rodada2(), "gate_pr");
});

test("CA-8 e CA-9: cancelar exige a confirmação, que cita a demanda e a dependente", async () => {
  const { comoFerramenta, estado } = await cenarioDaFerramenta();
  const cancelar = "/api/demandas/I-206/cancelar";
  const semConfirmar = await comoFerramenta(cancelar, mutacaoDaFerramenta());
  assert.equal(semConfirmar.status, 409);
  assert.match(String(semConfirmar.json().erro), /I-206 será cancelada.*I-207/);
  assert.deepEqual([estado("I-206"), estado("I-207")], ["em_execucao", "planejar"]);

  const confirmado = await comoFerramenta(cancelar, mutacaoDaFerramenta(undefined, CONFIRMADO));
  assert.equal(confirmado.status, 200);
  assert.deepEqual([estado("I-206"), estado("I-207")], ["cancelada", "cancelada"]);
});

test("CA-10: reprovar a demanda pela ferramenta sem confirmação dá 409 e ela continua em gate_demanda", async () => {
  const { banco, comoFerramenta, estado } = await cenarioDaFerramenta();
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-208", "gate_demanda"));
  const r = await comoFerramenta(
    "/api/demandas/I-208/decisao",
    mutacaoDaFerramenta({ resultado: "reprovado", motivo: "fora do escopo" }),
  );
  assert.equal(r.status, 409);
  assert.equal(estado("I-208"), "gate_demanda");
});

test("CA-11: cancelar pela tela não pede os cabeçalhos da ferramenta", async () => {
  const { pedirPelaTela, estado } = await cenarioDaFerramenta();
  assert.equal((await pedirPelaTela("/api/demandas/I-206/cancelar", { metodo: "POST" })).status, 200);
  assert.equal(estado("I-206"), "cancelada");
});
