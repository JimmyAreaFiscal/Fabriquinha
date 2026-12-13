/**
 * Reporter do `node --test` que transforma cada teste reprovado em anotação do GitHub Actions. O log de um job só
 * abre para quem administra o repositório; as anotações do check-run são públicas e dizem qual teste falhou e por quê.
 * O GitHub mostra no máximo dez anotações de erro por passo: a primeira lista todos os testes reprovados, e as outras
 * trazem o erro dos primeiros. Os testes que começaram e não terminaram (arquivo morto por tempo) e os mais lentos saem
 * em avisos, para que estouro de tempo se explique sem o log. Se a suíte roda com cobertura, a primeira anotação lista
 * os arquivos com linha, ramo ou função sem cobrir, que é o que reprova a trava de 100% sem reprovar nenhum teste.
 */
import { relative } from "node:path";

interface ErroDoTeste {
  message?: string;
  stack?: string;
  failureType?: string;
  cause?: ErroDoTeste | string;
}

interface ArquivoDaCobertura {
  path: string;
  lines: { line: number; count: number }[];
  branches: { line: number; count: number }[];
  functions: { name: string; line: number; count: number }[];
}

interface EventoDeTeste {
  type: string;
  data: {
    name?: string;
    file?: string;
    details?: { error?: ErroDoTeste; duration_ms?: number };
    summary?: { workingDirectory: string; files: ArquivoDaCobertura[] };
  };
}

const LIMITE_DE_ANOTACOES_DO_GITHUB = 10;
const LIMITE_DE_CARACTERES_DA_MENSAGEM = 10000;
const LIMITE_DE_CARACTERES_DO_TITULO = 200;
const QUANTIDADE_DE_TESTES_LENTOS = 8;

function escaparParaComandoDoGithub(texto: string): string {
  return texto.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

function descreverErro(erro: ErroDoTeste | undefined): string {
  const causa = typeof erro?.cause === "object" ? erro.cause : erro;
  return causa?.stack ?? causa?.message ?? (typeof erro?.cause === "string" ? erro.cause : "sem detalhes");
}

function agruparEmFaixas(numeros: number[]): string {
  const faixas: [number, number][] = [];
  for (const numero of new Set(numeros)) {
    const ultima = faixas.at(-1);
    if (ultima !== undefined && ultima[1] + 1 === numero) ultima[1] = numero;
    else faixas.push([numero, numero]);
  }
  return faixas
    .map(([inicio, fim]) => (inicio === fim ? String(inicio) : `${String(inicio)}-${String(fim)}`))
    .join(",");
}

function descreverLacunasDaCobertura(arquivo: ArquivoDaCobertura, pasta: string): string | undefined {
  const linhas = arquivo.lines.filter((l) => l.count === 0).map((l) => l.line);
  const ramos = arquivo.branches.filter((b) => b.count === 0).map((b) => b.line);
  const funcoes = arquivo.functions.filter((f) => f.count === 0).map((f) => `${f.name}@${String(f.line)}`);
  if (linhas.length + ramos.length + funcoes.length === 0) return undefined;
  return `${relative(pasta, arquivo.path)} linhas: ${agruparEmFaixas(linhas)} ramos: ${agruparEmFaixas(ramos)} funções: ${funcoes.join(",")}`;
}

function montarAnotacao(titulo: string, mensagem: string, nivel = "error"): string {
  const tituloCurto = titulo.slice(0, LIMITE_DE_CARACTERES_DO_TITULO);
  const mensagemCurta = mensagem.slice(0, LIMITE_DE_CARACTERES_DA_MENSAGEM);
  return `::${nivel} title=${escaparParaComandoDoGithub(tituloCurto).replaceAll(",", "%2C").replaceAll(":", "%3A")}::${escaparParaComandoDoGithub(mensagemCurta)}\n`;
}

export default async function* reporterDeAnotacoesDoGithub(
  eventos: AsyncIterable<EventoDeTeste>,
): AsyncGenerator<string> {
  const reprovados: { nome: string; arquivo: string; detalhe: string }[] = [];
  const iniciados = new Set<string>();
  const duracoes: { descricao: string; ms: number }[] = [];
  const arquivosSemCobertura: string[] = [];
  for await (const evento of eventos) {
    const descricao = `${evento.data.file ?? "sem arquivo"} > ${evento.data.name ?? "sem nome"}`;
    if (evento.type === "test:start") iniciados.add(descricao);
    if (evento.type === "test:pass" || evento.type === "test:fail") {
      iniciados.delete(descricao);
      duracoes.push({ descricao, ms: evento.data.details?.duration_ms ?? 0 });
    }
    if (evento.type === "test:coverage" && evento.data.summary !== undefined) {
      const { files, workingDirectory } = evento.data.summary;
      for (const arquivo of files) {
        const lacunas = descreverLacunasDaCobertura(arquivo, workingDirectory);
        if (lacunas !== undefined) arquivosSemCobertura.push(lacunas);
      }
    }
    if (evento.type !== "test:fail") continue;
    if (evento.data.details?.error?.failureType === "subtestsFailed") continue;
    reprovados.push({
      nome: evento.data.name ?? "sem nome",
      arquivo: evento.data.file ?? "sem arquivo",
      detalhe: descreverErro(evento.data.details?.error),
    });
  }
  if (arquivosSemCobertura.length > 0)
    yield montarAnotacao(
      `${String(arquivosSemCobertura.length)} arquivos abaixo de 100% de cobertura`,
      arquivosSemCobertura.join("\n"),
    );
  if (reprovados.length === 0) return;
  if (iniciados.size > 0) yield montarAnotacao("testes que não terminaram", [...iniciados].join("\n"), "warning");
  const maisLentos = duracoes.toSorted((a, b) => b.ms - a.ms).slice(0, QUANTIDADE_DE_TESTES_LENTOS);
  yield montarAnotacao(
    "testes mais lentos",
    maisLentos.map((t) => `${String(Math.round(t.ms / 1000))}s ${t.descricao}`).join("\n"),
    "warning",
  );
  const lista = reprovados.map((r) => `${r.arquivo} > ${r.nome}`).join("\n");
  yield montarAnotacao(`${String(reprovados.length)} testes reprovados`, lista);
  for (const reprovado of reprovados.slice(0, LIMITE_DE_ANOTACOES_DO_GITHUB - 1)) {
    yield montarAnotacao(reprovado.nome, `${reprovado.arquivo}\n${reprovado.detalhe}`);
  }
}
