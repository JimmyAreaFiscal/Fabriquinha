import { randomBytes, timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { extname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { CicloDeVida } from "../../../modulos/ciclo_de_vida/publico.ts";
import type { GestaoDeDemandas } from "../../../modulos/demandas/publico.ts";
import type { RepositorioDoProjeto } from "../../../modulos/repositorio/publico.ts";
import type { Relogio } from "../../../shared/nucleo/relogio.ts";
import { casar } from "../../web/compartilhado/caminhos.ts";
import { autenticarAgente } from "../cli/api_do_agente/autenticacao.ts";
import { rotasDeEvidenciaAdd } from "../cli/api_do_agente/evidencia.ts";
import { rotasDeMemoria } from "../cli/api_do_agente/memoria.ts";
import {
  erroDaApiDoAgente,
  PREFIXO_DA_API_DO_AGENTE,
  type RotaDoAgente,
  rotasDoAgente,
} from "../cli/api_do_agente/rotas.ts";
import { ErroHttp, traduzir } from "./erros.ts";
import type { AmbientesDoServico, Pedido, Rota } from "./rotas.ts";
import { ROTAS_DO_CHAT } from "./sessoes/chat.ts";
import { ROTAS_DOS_AMBIENTES } from "./ambientes/ambientes.ts";
import { ROTAS_DA_CONFIGURACAO } from "./configuracao/configuracao.ts";
import { ROTAS_DAS_ETAPAS } from "./configuracao/etapas.ts";
import { ROTAS_DAS_DEMANDAS } from "./demandas/demandas.ts";
import { ROTAS_DAS_ACOES_DE_DEMANDA } from "./demandas/demandas_acoes.ts";
import { ROTAS_DO_HISTORICO } from "./sessoes/historico.ts";
import { ROTAS_DO_INICIO } from "./inicio/inicio.ts";
import { ROTAS_DA_INTERACAO } from "./interacao/eventos.ts";
import { ROTAS_DAS_PASTAS } from "./pastas/pastas.ts";
import { ROTAS_DAS_METRICAS } from "./metricas/metricas.ts";
import { ROTAS_DAS_METRICAS_POR_PERSONA } from "./metricas/metricas_por_persona.ts";
import { ROTAS_DAS_CONVERSAS_COM_PERSONAS } from "./personas/conversas.ts";
import { ROTAS_DO_FEEDBACK_DAS_PERSONAS } from "./personas/feedback.ts";
import { ROTAS_DOS_APRENDIZADOS_DAS_PERSONAS } from "./personas/aprendizados.ts";
import { ROTAS_DA_MEMORIA_DAS_PERSONAS } from "./personas/memoria.ts";
import { ROTAS_DAS_PERSONAS } from "./personas/personas.ts";
import { ROTAS_DO_PROJETO } from "./projeto/projeto.ts";
import { ROTAS_DA_CONFIGURACAO_SDLC } from "./projeto/sdlc.ts";
import { ROTAS_DAS_SKILLS } from "./skills/skills.ts";
import { rotaDoCatalogo } from "./operacoes/operacoes.ts";

/** @testes o teste do servidor confere a tabela de rotas */
export const ROTAS: Rota[] = [
  ...ROTAS_DO_INICIO,
  ...ROTAS_DAS_ETAPAS,
  ...ROTAS_DO_HISTORICO,
  ...ROTAS_DA_CONFIGURACAO,
  ...ROTAS_DOS_AMBIENTES,
  ...ROTAS_DA_CONFIGURACAO_SDLC,
  ...ROTAS_DAS_DEMANDAS,
  ...ROTAS_DAS_ACOES_DE_DEMANDA,
  ...ROTAS_DO_CHAT,
  ...ROTAS_DA_INTERACAO,
  ...ROTAS_DO_PROJETO,
  ...ROTAS_DAS_METRICAS,
  ...ROTAS_DAS_METRICAS_POR_PERSONA,
  ...ROTAS_DAS_PERSONAS,
  ...ROTAS_DA_MEMORIA_DAS_PERSONAS,
  ...ROTAS_DO_FEEDBACK_DAS_PERSONAS,
  ...ROTAS_DAS_CONVERSAS_COM_PERSONAS,
  ...ROTAS_DOS_APRENDIZADOS_DAS_PERSONAS,
  ...ROTAS_DAS_PASTAS,
  ...ROTAS_DAS_SKILLS,
];
ROTAS.push(rotaDoCatalogo(ROTAS));

const ROTAS_DO_AGENTE: RotaDoAgente[] = [...rotasDoAgente(), ...rotasDeEvidenciaAdd(), ...rotasDeMemoria()];

const CLIENTE = join(import.meta.dirname, "../../web");
const COOKIE = "fabriquinha";
const LIMITE_DO_JSON = { bytes: 64 * 1024, texto: "64 KiB" };
const LIMITE_DO_JSON_DO_AGENTE = { bytes: 5 * 1024 * 1024, texto: "5 MiB" };
const CABECALHOS_DE_IDENTIDADE = ["X-Fabriquinha-Ferramenta", "X-Fabriquinha-Sessao"];
const CAMINHO_DA_DECISAO_DO_PR = "/api/demandas/rodadas/:ref/pr";

const TIPOS: Record<string, string> = {
  ".ts": "text/javascript; charset=utf-8",
  ".tsx": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
};

const ESTATICOS = new Map([
  ...readdirSync(CLIENTE, { recursive: true, encoding: "utf8" }).flatMap((arquivo) => {
    const tipo = TIPOS[extname(arquivo)];
    return tipo && !arquivo.endsWith(".test.ts") ? [[arquivo, [join(CLIENTE, arquivo), tipo]] as const] : [];
  }),
  ["markdown-it.js", [fileURLToPath(import.meta.resolve("markdown-it/browser")), "text/javascript; charset=utf-8"]],
]);

function enviar(resposta: ServerResponse, status: number, tipo: string, corpo: string | Buffer): void {
  resposta.writeHead(status, { "Content-Type": tipo }).end(corpo);
}

const json = (resposta: ServerResponse, status: number, valor: unknown): void => {
  enviar(resposta, status, "application/json; charset=utf-8", JSON.stringify(valor));
};

/**
 * ponytail: o corpo grande demais é lido até o fim e descartado, para a resposta chegar ao cliente.
 */
async function lerCorpo(pedido: IncomingMessage, limite = LIMITE_DO_JSON): Promise<unknown> {
  const partes: Buffer[] = [];
  let tamanho = 0;
  for await (const parte of pedido as AsyncIterable<Buffer>) {
    tamanho += parte.length;
    if (tamanho <= limite.bytes) partes.push(parte);
  }
  if (tamanho > limite.bytes) throw new ErroHttp(422, `o corpo passa de ${limite.texto}`);
  const texto = Buffer.concat(partes).toString("utf8");
  if (texto === "") return undefined;
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroHttp(422, "o corpo não é JSON válido");
  }
}

/**
 * ponytail: guardado até o servidor cair; editar o `.tsx` exige reiniciar o servidor.
 */
const PACOTES = new Map<string, Promise<string>>();

function empacotar(arquivo: string): Promise<string> {
  let pacote = PACOTES.get(arquivo);
  if (pacote === undefined) {
    pacote = build({
      entryPoints: [arquivo],
      bundle: true,
      format: "esm",
      jsx: "automatic",
      minify: true,
      write: false,
      external: ["markdown-it/browser"],
      define: { "process.env.NODE_ENV": '"production"' },
    }).then(({ outputFiles }) => String(outputFiles[0]?.text));
    PACOTES.set(arquivo, pacote);
  }
  return pacote;
}

async function estatico(caminho: string, resposta: ServerResponse): Promise<void> {
  const nome = caminho.slice("/static/".length);
  const achado = ESTATICOS.get(nome);
  if (achado === undefined) throw new ErroHttp(404, `${caminho} não existe`);
  const [arquivo, tipo] = achado;
  if (nome.endsWith(".tsx")) {
    enviar(resposta, 200, tipo, await empacotar(arquivo));
    return;
  }
  const conteudo = readFileSync(arquivo);
  enviar(resposta, 200, tipo, nome.endsWith(".ts") ? stripTypeScriptTypes(conteudo.toString()) : conteudo);
}
const cookie = (pedido: IncomingMessage): string | undefined =>
  pedido.headers.cookie
    ?.split(";")
    .map((par) => par.trim())
    .find((par) => par.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);

function exigirIdentidadeEConfirmacaoDaFerramenta(rota: Rota, pedido: Pedido): void {
  const { cabecalhos, corpo } = pedido;
  const faltando =
    rota.metodo === "GET" ? [] : CABECALHOS_DE_IDENTIDADE.filter((nome) => !cabecalhos[nome.toLowerCase()]);
  if (faltando.length > 0) throw new ErroHttp(422, `faltam os cabeçalhos ${faltando.join(" e ")}`);
  const resultado = (corpo as { resultado?: unknown } | null | undefined)?.resultado;
  if (rota.caminho === CAMINHO_DA_DECISAO_DO_PR && resultado === "aprovado") {
    throw new ErroHttp(403, "aprovar o PR é só na tela");
  }
  const afetado = "confirmacao" in rota.operacao ? rota.operacao.confirmacao?.(pedido) : undefined;
  if (afetado !== undefined && cabecalhos["x-fabriquinha-confirmar"] !== "sim") {
    throw new ErroHttp(409, afetado);
  }
}

interface Web {
  banco: DatabaseSync;
  raiz: string;
  porta: number;
  cicloDeVida: CicloDeVida;
  ambientes: AmbientesDoServico;
  demandas: GestaoDeDemandas;
  repositorio: RepositorioDoProjeto;
  relogio: Relogio;
  registrarErro: (erro: unknown) => void;
}

export function servirWeb({
  banco,
  raiz,
  porta,
  cicloDeVida,
  ambientes,
  demandas,
  repositorio,
  relogio,
  registrarErro,
}: Web): RequestListener {
  const token = Buffer.from(randomBytes(32).toString("base64url"));
  const origem = `127.0.0.1:${String(porta)}`;
  const arquivo = join(raiz, "web.url");
  const temporario = `${arquivo}.novo`;
  rmSync(temporario, { force: true });
  writeFileSync(temporario, `http://${origem}/entrar?token=${token.toString()}`, { mode: 0o600 });
  renameSync(temporario, arquivo);

  const confere = (valor: string | null | undefined): boolean => {
    const recebido = Buffer.from(valor ?? "");
    return recebido.length === token.length && timingSafeEqual(recebido, token);
  };

  /** Devolve se o pedido entrou por `Authorization: Bearer`, e não pelo navegador. */
  function guardar(pedido: IncomingMessage, caminho: string, mutacao: boolean): boolean {
    if (caminho.startsWith(PREFIXO_DA_API_DO_AGENTE)) return false;
    if (pedido.headers.host !== origem) throw new ErroHttp(403, `só ${origem} é atendido`);
    const bearer = /^Bearer(?: (.*))?$/.exec(pedido.headers.authorization ?? "");
    if (bearer) {
      if (!confere(bearer[1])) throw new ErroHttp(401, "o token do Authorization: Bearer não é o do web.url");
      return true;
    }
    const dado = caminho.startsWith("/api/") || caminho.startsWith("/arquivos/");
    if (dado && !confere(cookie(pedido))) {
      throw new ErroHttp(401, "o navegador não entrou nesta Fabriquinha (rode fabriquinha abrir)");
    }
    if (mutacao && pedido.headers["sec-fetch-site"] !== "same-origin") {
      throw new ErroHttp(403, "mutação só da própria página da Fabriquinha (Sec-Fetch-Site: same-origin)");
    }
    return false;
  }

  function entrar(url: URL, resposta: ServerResponse): void {
    if (confere(url.searchParams.get("token"))) {
      resposta.setHeader("Set-Cookie", `${COOKIE}=${token.toString()}; HttpOnly; SameSite=Strict; Path=/`);
    }
    resposta.writeHead(303, { Location: "/home" }).end();
  }

  async function api(
    pedido: IncomingMessage,
    url: URL,
    resposta: ServerResponse,
    corpo: unknown,
    porBearer: boolean,
  ): Promise<void> {
    for (const rota of ROTAS) {
      const params = rota.metodo === pedido.method ? casar(rota.caminho, url.pathname) : undefined;
      if (!params) continue;
      const contexto: Pedido = {
        banco,
        cicloDeVida,
        ambientes,
        demandas,
        repositorio,
        relogio,
        params,
        query: url.searchParams,
        corpo,
        cabecalhos: pedido.headers,
        resposta,
      };
      if (porBearer) exigirIdentidadeEConfirmacaoDaFerramenta(rota, contexto);
      const valor: unknown = await rota.tratar(contexto);
      if (resposta.headersSent) return;
      if (valor === undefined) resposta.writeHead(204).end();
      else json(resposta, 200, valor);
      return;
    }
    throw new ErroHttp(404, `${String(pedido.method)} ${url.pathname} não existe`);
  }

  async function apiDoAgente(pedido: IncomingMessage, url: URL, resposta: ServerResponse): Promise<void> {
    const agente = autenticarAgente(cicloDeVida, pedido.headers);
    for (const rota of ROTAS_DO_AGENTE) {
      const params = rota.metodo === pedido.method ? casar(rota.caminho, url.pathname) : undefined;
      if (!params) continue;
      let corpo: unknown;
      if (rota.corpoEmFluxo) corpo = pedido;
      else if (rota.metodo === "POST") corpo = await lerCorpo(pedido, LIMITE_DO_JSON_DO_AGENTE);
      json(resposta, 200, await rota.tratar({ agente, params, query: url.searchParams, corpo }));
      return;
    }
    throw new ErroHttp(404, `${String(pedido.method)} ${url.pathname} não existe`);
  }

  async function atender(pedido: IncomingMessage, resposta: ServerResponse): Promise<void> {
    resposta.setHeader("X-Content-Type-Options", "nosniff");
    const url = new URL(String(pedido.url), `http://${origem}`);
    const caminho = url.pathname;
    const mutacao = pedido.method !== "GET" && pedido.method !== "HEAD";
    const porBearer = guardar(pedido, caminho, mutacao);
    if (caminho.startsWith(PREFIXO_DA_API_DO_AGENTE)) {
      await apiDoAgente(pedido, url, resposta);
      return;
    }
    if (caminho.startsWith("/api/") || caminho.startsWith("/arquivos/")) {
      await api(pedido, url, resposta, mutacao ? await lerCorpo(pedido) : undefined, porBearer);
      return;
    }
    if (pedido.method !== "GET") throw new ErroHttp(404, `${String(pedido.method)} ${caminho} não existe`);
    if (caminho === "/entrar") entrar(url, resposta);
    else if (caminho.startsWith("/static/")) await estatico(caminho, resposta);
    else enviar(resposta, 200, "text/html; charset=utf-8", readFileSync(join(CLIENTE, "index.html")));
  }

  return (pedido, resposta) => {
    atender(pedido, resposta).catch((error_: unknown) => {
      const [status, mensagem] = traduzir(error_);
      if (status === 500) registrarErro(error_);
      if (resposta.headersSent) resposta.destroy();
      else if (String(pedido.url).startsWith(PREFIXO_DA_API_DO_AGENTE))
        json(resposta, status, erroDaApiDoAgente(mensagem));
      else json(resposta, status, { erro: mensagem });
    });
  };
}
