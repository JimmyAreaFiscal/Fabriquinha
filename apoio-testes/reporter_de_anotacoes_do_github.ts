/**
 * Reporter do `node --test` que transforma cada teste reprovado em anotação do GitHub Actions. O log de um job só
 * abre para quem administra o repositório; as anotações do check-run são públicas e dizem qual teste falhou e por quê.
 * O GitHub mostra no máximo dez anotações de erro por passo: a primeira lista todos os testes reprovados, e as outras
 * trazem o erro dos primeiros.
 */
interface ErroDoTeste {
  message?: string;
  stack?: string;
  failureType?: string;
  cause?: ErroDoTeste | string;
}

interface EventoDeTeste {
  type: string;
  data: { name?: string; file?: string; details?: { error?: ErroDoTeste } };
}

const LIMITE_DE_ANOTACOES_DO_GITHUB = 10;
const LIMITE_DE_CARACTERES_DA_MENSAGEM = 3000;
const LIMITE_DE_CARACTERES_DO_TITULO = 200;

function escaparParaComandoDoGithub(texto: string): string {
  return texto.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

function descreverErro(erro: ErroDoTeste | undefined): string {
  const causa = typeof erro?.cause === "object" ? erro.cause : erro;
  return causa?.stack ?? causa?.message ?? (typeof erro?.cause === "string" ? erro.cause : "sem detalhes");
}

function montarAnotacao(titulo: string, mensagem: string): string {
  const tituloCurto = titulo.slice(0, LIMITE_DE_CARACTERES_DO_TITULO);
  const mensagemCurta = mensagem.slice(0, LIMITE_DE_CARACTERES_DA_MENSAGEM);
  return `::error title=${escaparParaComandoDoGithub(tituloCurto).replaceAll(",", "%2C").replaceAll(":", "%3A")}::${escaparParaComandoDoGithub(mensagemCurta)}\n`;
}

export default async function* reporterDeAnotacoesDoGithub(
  eventos: AsyncIterable<EventoDeTeste>,
): AsyncGenerator<string> {
  const reprovados: { nome: string; arquivo: string; detalhe: string }[] = [];
  for await (const evento of eventos) {
    if (evento.type !== "test:fail") continue;
    if (evento.data.details?.error?.failureType === "subtestsFailed") continue;
    reprovados.push({
      nome: evento.data.name ?? "sem nome",
      arquivo: evento.data.file ?? "sem arquivo",
      detalhe: descreverErro(evento.data.details?.error),
    });
  }
  if (reprovados.length === 0) return;
  const lista = reprovados.map((r) => `${r.arquivo} > ${r.nome}`).join("\n");
  yield montarAnotacao(`${String(reprovados.length)} testes reprovados`, lista);
  for (const reprovado of reprovados.slice(0, LIMITE_DE_ANOTACOES_DO_GITHUB - 1)) {
    yield montarAnotacao(reprovado.nome, `${reprovado.arquivo}\n${reprovado.detalhe}`);
  }
}
