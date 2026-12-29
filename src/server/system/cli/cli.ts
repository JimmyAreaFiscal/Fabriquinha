/**
 * CLI `fabriquinha` (F7 §3): o serviço (`servidor`, `abrir`), a ferramenta externa (`demanda ...`) e as operações da API
 * do serviço no ar; com `FABRIQUINHA_EXECUCAO`, nenhum comando é alcançável, porque o agente fala com o serviço pelo
 * cliente empacotado. Converte a entrada, chama o comando e traduz o resultado em uma linha de JSON e o erro em uma linha
 * de texto. Nenhuma regra mora aqui; o que abre banco, serviço e navegador vem da composição pelos `DepsDoCli`.
 */
import { parseArgs } from "node:util";
import { ErroDeRegra, mensagem } from "../../../shared/nucleo/erros.ts";
import { type Comando, type DepsDoCli, type EntradaDoComando, ErroDeUso } from "./comando.ts";
import { COMANDOS_DEMANDA_EXTERNA } from "./demanda_externa/demanda_externa.ts";
import { urlDoServico } from "./operacoes/cliente.ts";
import { comandoDoCatalogo } from "./operacoes/operacoes.ts";

const COMANDOS_DO_SERVICO: readonly Comando[] = [
  {
    nome: "servidor",
    posicionais: [],
    argumentos: {},
    /** Ouve os sinais antes de escrever a porta: quem a lê já pode mandar o SIGTERM, que sem ouvinte mataria o processo. */
    async executar(_, deps) {
      const servico = await deps.iniciarServico();
      const parou = deps.parada();
      deps.stdout.write(`${JSON.stringify({ porta: servico.porta })}\n`);
      await parou;
      await servico.parar();
      deps.sair?.();
    },
  },
  {
    nome: "abrir",
    posicionais: [],
    argumentos: {},
    async executar(_, deps) {
      const url = urlDoServico(deps.raiz);
      try {
        await deps.abrirNoNavegador(url);
      } catch (error_) {
        throw new ErroDeRegra(
          `a Fabriquinha não conseguiu abrir o navegador: ${mensagem(error_)}`,
          `abra ${url} no navegador`,
        );
      }
      return { url };
    },
  },
];

const palavrasDe = (comando: Comando): readonly string[] => comando.nome.split(" ");

const uso = (c: Comando): string =>
  ["  fabriquinha", ...palavrasDe(c), ...c.posicionais, ...(c.opcoesDeUso ? [c.opcoesDeUso] : [])].join(" ");

const AJUDA_DA_API: readonly string[] = [
  "",
  "Operações da API, as mesmas da tela, com o serviço no ar (sem FABRIQUINHA_EXECUCAO):",
  "  fabriquinha operacoes [assunto]",
  "  fabriquinha <assunto> <acao> --schema",
  "  fabriquinha <assunto> <acao> [<argumento>]... [--<filtro> <v>]... [--dados <arquivo.json|->] [--confirmar] [--campos <a,b.c>] [--saida <arquivo>] [--ferramenta <f>] [--sessao <s>]",
];

/** A ajuda do serviço, da ferramenta externa e da API; com um grupo local conhecido (`demanda`, `servidor`...), só ele. */
function ajuda(grupo: string | undefined): string {
  const secoes: readonly (readonly [string, readonly Comando[]])[] = [
    ["Serviço:", COMANDOS_DO_SERVICO],
    ["Ferramenta externa, demandas (sem FABRIQUINHA_EXECUCAO):", COMANDOS_DEMANDA_EXTERNA],
  ];
  const doGrupo = (cs: readonly Comando[]) => cs.filter((c) => palavrasDe(c)[0] === grupo);
  const conhecido = secoes.some(([, cs]) => doGrupo(cs).length > 0);
  return [
    "Uso:",
    ...secoes.flatMap(([titulo, cs]) => {
      const escolhidos = conhecido ? doGrupo(cs) : cs;
      return escolhidos.length > 0 ? ["", titulo, ...escolhidos.map(uso)] : [];
    }),
    ...(conhecido ? [] : AJUDA_DA_API),
    "",
    "Com FABRIQUINHA_EXECUCAO, só os comandos do agente; sem ela, os do serviço, os de demanda, as operações da API e --help.",
    "IDs aceitam I-12 ou 12; --descricao e --dados leem de um arquivo, ou do stdin com -.",
    "",
  ].join("\n");
}

/**
 * Roda o comando de `args`: o das tabelas locais ou, sem ele, o do catálogo do serviço; com `FABRIQUINHA_EXECUCAO`,
 * nenhum é alcançável. Com o token do agente, o PATH chegou a este CLI em vez do empacotado, e a ajuda só confundiria.
 */
async function rodarComando(args: readonly string[], deps: DepsDoCli): Promise<unknown> {
  const achar = (tabela: readonly Comando[]) => tabela.find((c) => palavrasDe(c).every((p, i) => args[i] === p));
  const local = deps.env.FABRIQUINHA_EXECUCAO
    ? undefined
    : (achar(COMANDOS_DEMANDA_EXTERNA) ?? achar(COMANDOS_DO_SERVICO));
  if (!local && deps.env.FABRIQUINHA_TOKEN) {
    throw new ErroDeRegra(
      "o CLI do agente (pacote-pi/bin/fabriquinha) não foi gerado: reinicie o serviço da Fabriquinha",
    );
  }
  const podeEstarNoCatalogo = !deps.env.FABRIQUINHA_EXECUCAO && (args.length > 1 || args[0] === "operacoes");
  const comando = local ?? (podeEstarNoCatalogo ? await comandoDoCatalogo(args, deps.raiz) : undefined);
  if (!comando) throw new ErroDeUso(args.length === 0 ? "falta o comando" : `comando desconhecido: ${args.join(" ")}`);
  return comando.executar(entradaDe(comando, args.slice(palavrasDe(comando).length)), deps);
}

/** Os argumentos de `comando` lidos com `parseArgs` estrito (F7 §3.3). */
function entradaDe(comando: Comando, resto: readonly string[]): EntradaDoComando {
  let lidos;
  try {
    lidos = parseArgs({ ...comando.argumentos, args: resto, strict: true, allowPositionals: true });
  } catch (error_) {
    throw new ErroDeUso(mensagem(error_));
  }
  const { positionals: posicionais, values: opcoes } = lidos;
  const faltando = comando.posicionais[posicionais.length];
  if (faltando !== undefined && !faltando.startsWith("[")) throw new ErroDeUso(`falta ${faltando}`);
  if (posicionais.length > comando.posicionais.length) {
    throw new ErroDeUso(`argumento a mais: ${String(posicionais.at(-1))}`);
  }
  return { posicionais, opcoes };
}

/** Uma linha só: as linhas da mensagem do erro, sem recuo nem vazias. */
const umaLinha = (erro: unknown): string =>
  mensagem(erro)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ");

/** Roda `fabriquinha <args>` e devolve o código de saída: 0 sucesso, 1 erro, 2 uso inválido (F7 §3.3). */
export async function principal(args: readonly string[], deps: DepsDoCli): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    deps.stdout.write(ajuda(args[0]));
    return 0;
  }
  try {
    const resultado = await rodarComando(args, deps);
    if (resultado !== undefined) deps.stdout.write(`${JSON.stringify(resultado)}\n`);
    return 0;
  } catch (error_) {
    if (error_ instanceof ErroDeUso) {
      deps.stderr.write(`${error_.message}\n\n${ajuda(args[0])}`);
      return 2;
    }
    deps.stderr.write(`${umaLinha(error_)}\n`);
    return 1;
  }
}
