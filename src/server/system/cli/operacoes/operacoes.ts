import { writeFileSync } from "node:fs";
import type { ParseArgsOptionsConfig } from "node:util";
import { CatalogoDeOperacoes } from "../../api/contrato/operacoes.ts";
import { type Comando, type DepsDoCli, type EntradaDoComando, ErroDeUso, lerJsonDoArquivo } from "../comando.ts";
import { autorDe, IDENTIDADE } from "../demanda_externa/demanda_externa.ts";
import { cortarCampos } from "./campos.ts";
import { pedirAoServico, type RespostaDoServico } from "./cliente.ts";

type Operacao = CatalogoDeOperacoes[number];

const ORIENTACAO_DA_CONFIRMACAO = "repita com --confirmar depois do aval do usuário";

const assuntoDe = ({ nome }: Operacao): string => String(nome.split(" ")[0]);

function comandoQueListaAsOperacoes(catalogo: CatalogoDeOperacoes): Comando {
  return {
    nome: "operacoes",
    posicionais: ["[assunto]"],
    argumentos: {},
    executar({ posicionais: [assunto] }) {
      const escolhidas = catalogo.filter((o) => assunto === undefined || assuntoDe(o) === assunto);
      if (escolhidas.length === 0) {
        const assuntos = [...new Set(catalogo.map(assuntoDe))].sort((a, b) => a.localeCompare(b));
        throw new ErroDeUso(`não há operações de ${String(assunto)}; os assuntos são: ${assuntos.join(", ")}`);
      }
      return Promise.resolve(escolhidas.map(({ nome, descricao }) => ({ nome, descricao })));
    },
  };
}

/** `valor` como um só segmento do caminho: `.` e `..` mudariam a rota pedida. */
function segmentoDoCaminho(valor: string): string {
  if (valor === "." || valor === "..") throw new ErroDeUso(`${valor} não é um argumento de caminho válido`);
  return encodeURIComponent(valor);
}

function caminhoComArgumentos(caminho: string, posicionais: readonly string[]): string {
  const restantes = [...posicionais];
  return caminho.replaceAll(/:\w+/g, () => segmentoDoCaminho(String(restantes.shift())));
}

const ehJson = ({ tipo }: RespostaDoServico): boolean => tipo.startsWith("application/json");

function bytesComOsCampos(resposta: RespostaDoServico, campos: string | undefined): Buffer {
  if (campos === undefined) return resposta.bytes;
  if (!ehJson(resposta)) throw new ErroDeUso(`a resposta é ${resposta.tipo}, não JSON: --campos não se aplica`);
  return Buffer.from(JSON.stringify(cortarCampos(JSON.parse(resposta.bytes.toString("utf8")), campos)));
}

function resultadoDe(resposta: RespostaDoServico, { saida, campos }: Record<string, unknown>): unknown {
  if (resposta.status === 204) return undefined;
  const bytes = bytesComOsCampos(resposta, campos as string | undefined);
  if (saida !== undefined) {
    writeFileSync(saida as string, bytes);
    return { saida, bytes: bytes.length };
  }
  if (!ehJson(resposta)) throw new ErroDeUso(`a resposta é ${resposta.tipo}, não JSON: use --saida <arquivo>`);
  return JSON.parse(bytes.toString("utf8"));
}

function cabecalhosDeIdentidade(entrada: EntradaDoComando, deps: DepsDoCli) {
  const { ferramenta, sessao } = autorDe(entrada, deps);
  return { "X-Fabriquinha-Ferramenta": ferramenta, "X-Fabriquinha-Sessao": sessao };
}

async function chamarOperacao(
  { metodo, caminho, exige_confirmacao }: Operacao,
  filtros: readonly string[],
  entrada: EntradaDoComando,
  deps: DepsDoCli,
): Promise<unknown> {
  const { posicionais, opcoes } = entrada;
  const consulta = new URLSearchParams(
    filtros.flatMap((filtro) => {
      const valor = opcoes[filtro] as string | undefined;
      return valor === undefined ? [] : [[filtro, valor]];
    }),
  );
  const destino = `${caminhoComArgumentos(caminho, posicionais)}?${consulta.toString()}`;
  const confirmado = opcoes.confirmar !== undefined;
  const cabecalhos = {
    ...(metodo !== "GET" && cabecalhosDeIdentidade(entrada, deps)),
    ...(confirmado && { "X-Fabriquinha-Confirmar": "sim" }),
  };
  const dados = opcoes.dados as string | undefined;
  const resposta = await pedirAoServico(deps.raiz, destino, {
    metodo,
    cabecalhos,
    corpo: dados === undefined ? undefined : await lerJsonDoArquivo(dados, deps.stdin),
    orientacaoDoConflito: exige_confirmacao && !confirmado ? ORIENTACAO_DA_CONFIRMACAO : undefined,
  });
  return resultadoDe(resposta, opcoes);
}

function comandoDaOperacao(operacao: Operacao, soSchema: boolean): Comando {
  const { nome, descricao, caminho, consulta, corpo, exige_confirmacao } = operacao;
  const argumentos = [...caminho.matchAll(/:(\w+)/g)].map((achado) => String(achado[1]));
  const filtros = Object.keys(consulta?.properties ?? {});
  const options: ParseArgsOptionsConfig = {
    ...IDENTIDADE,
    schema: { type: "boolean" },
    saida: { type: "string" },
    ...(operacao.metodo === "GET" && { campos: { type: "string" } }),
    ...Object.fromEntries(filtros.map((filtro) => [filtro, { type: "string" as const }])),
    ...(corpo && { dados: { type: "string" } }),
    ...(exige_confirmacao && { confirmar: { type: "boolean" } }),
  };
  return {
    nome,
    posicionais: argumentos.map((argumento) => (soSchema ? `[${argumento}]` : `<${argumento}>`)),
    argumentos: { options },
    executar: soSchema
      ? () => Promise.resolve({ nome, descricao, argumentos, consulta, corpo, exige_confirmacao })
      : (entrada, deps) => chamarOperacao(operacao, filtros, entrada, deps),
  };
}

/** O comando que `args` chama no catálogo do serviço no ar: `operacoes` ou uma operação da API. */
export async function comandoDoCatalogo(args: readonly string[], raiz: string): Promise<Comando | undefined> {
  const { bytes } = await pedirAoServico(raiz, "/api/operacoes");
  const catalogo = CatalogoDeOperacoes.parse(JSON.parse(bytes.toString("utf8")));
  if (args[0] === "operacoes") return comandoQueListaAsOperacoes(catalogo);
  const operacao = catalogo.find((o) => o.nome.split(" ").every((palavra, i) => args[i] === palavra));
  return operacao && comandoDaOperacao(operacao, args.includes("--schema"));
}
