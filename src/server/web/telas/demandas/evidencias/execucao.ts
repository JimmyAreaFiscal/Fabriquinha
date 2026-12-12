import { compacto, custo, duracao, escapar, plural } from "../../../apresentacao/render.ts";
import {
  htmlDaLista,
  htmlDaPilula,
  htmlDaPilulaNeutra,
  htmlDaSecao,
  htmlDaTabela,
  htmlDoTextoMonoespacado,
  htmlDoConteudoDaEvidencia,
  htmlDoItemDoResumo,
  htmlDoTextoEmMarkdown,
} from "./componentes.ts";
import { renderizadorGenerico } from "./generico.ts";

interface ComandoRodado {
  comando: string;
  codigoSaida: number | null;
  estourou: boolean;
  duracaoMs: number;
  log: string;
}

interface LinhaDaMatriz extends ComandoRodado {
  nome: string;
  descricao: string;
}

interface ArquivoAlterado {
  caminho: string;
  status: "A" | "M" | "D" | "R";
  adicionadas: number | null;
  removidas: number | null;
  previsto: string | null;
}

interface IssueDoSonar {
  arquivo: string;
  linha?: number;
  regra: string;
  severidade: string;
  mensagem: string;
}

interface ConsumoDaRodada {
  execucoes: number;
  tokensEntrada: number;
  tokensSaida: number;
  tokensCacheLeitura: number;
  tokensCacheEscrita: number;
  custo: number;
  custoIncompleto: boolean;
}

interface ConsumoDoTicket extends ConsumoDaRodada {
  ticket: string;
  etapa: string;
}

const STATUS_DO_ARQUIVO: Record<ArquivoAlterado["status"], string> = {
  A: "adicionado",
  M: "modificado",
  D: "removido",
  R: "renomeado",
};

const comandoPassou = (comando: ComandoRodado): boolean => comando.codigoSaida === 0;

const htmlDoResultadoDoComando = (comando: ComandoRodado): string =>
  comando.estourou
    ? htmlDaPilula(false, "", "estourou o tempo")
    : htmlDaPilula(comandoPassou(comando), "passou", "falhou");

const htmlDasCelulasDoComando = (comando: ComandoRodado): string[] => [
  htmlDoTextoMonoespacado(comando.comando),
  htmlDoResultadoDoComando(comando),
  comando.codigoSaida === null ? "—" : String(comando.codigoSaida),
  escapar(duracao(comando.duracaoMs)),
  htmlDoTextoMonoespacado(comando.log),
];

const COLUNAS_DO_COMANDO = ["Comando", "Resultado", "Código", "Duração", "Log"];

const htmlDoResumoDosComandos = (comandos: readonly ComandoRodado[]): string[] => [
  htmlDaPilula(comandos.every(comandoPassou), "passou", "falhou"),
  htmlDoItemDoResumo(
    `${String(comandos.filter(comandoPassou).length)} de ${String(comandos.length)} comandos com código 0`,
  ),
];

export const renderizadorDaExecucaoDeTestes = (dados: unknown): string => {
  const { comandos } = dados as { comandos: ComandoRodado[] };
  return htmlDoConteudoDaEvidencia(htmlDoResumoDosComandos(comandos), [
    htmlDaTabela(COLUNAS_DO_COMANDO, comandos.map(htmlDasCelulasDoComando)),
  ]);
};

export const renderizadorDaMatrizFitness = (dados: unknown): string => {
  const { linhas } = dados as { linhas: LinhaDaMatriz[] };
  return htmlDoConteudoDaEvidencia(htmlDoResumoDosComandos(linhas), [
    htmlDaTabela(
      ["Fitness", "Descrição", ...COLUNAS_DO_COMANDO],
      linhas.map((linha) => [
        `<strong>${escapar(linha.nome)}</strong>`,
        htmlDoTextoEmMarkdown(linha.descricao),
        ...htmlDasCelulasDoComando(linha),
      ]),
    ),
  ]);
};

export const renderizadorDaExplicacaoDeFitness = (dados: unknown): string => {
  const { explicacoes } = dados as { explicacoes: { nome: string; explicacao: string }[] };
  return htmlDoConteudoDaEvidencia(
    [htmlDoItemDoResumo(plural(explicacoes.length, "fitness explicada", "fitness explicadas"))],
    [
      htmlDaTabela(
        ["Fitness", "Explicação"],
        explicacoes.map((item) => [`<strong>${escapar(item.nome)}</strong>`, htmlDoTextoEmMarkdown(item.explicacao)]),
      ),
    ],
  );
};

const somaDeLinhas = (linhas: readonly (number | null)[]): number =>
  linhas.reduce<number>((soma, quantidade) => soma + (quantidade ?? 0), 0);

const htmlDoPrevisto = (arquivo: ArquivoAlterado): string =>
  arquivo.previsto === null
    ? '<span class="pill pill-aguarda">não previsto</span>'
    : htmlDoTextoMonoespacado(arquivo.previsto);

const abreviarCommit = (sha: string): string => sha.slice(0, 7);

export const renderizadorDosArquivosAlterados = (dados: unknown): string => {
  const { base, head, arquivos, previstosNaoTocados } = dados as {
    base: string;
    head: string;
    arquivos: ArquivoAlterado[];
    previstosNaoTocados: string[];
  };
  const naoPrevistos = arquivos.filter((arquivo) => arquivo.previsto === null).length;
  const resumo = [
    htmlDoItemDoResumo(plural(arquivos.length, "arquivo", "arquivos")),
    htmlDoItemDoResumo(`+${String(somaDeLinhas(arquivos.map((a) => a.adicionadas)))}`),
    htmlDoItemDoResumo(`−${String(somaDeLinhas(arquivos.map((a) => a.removidas)))}`),
    htmlDoItemDoResumo(`${abreviarCommit(base)}..${abreviarCommit(head)}`),
    ...(naoPrevistos > 0
      ? [`<span class="pill pill-aguarda">${plural(naoPrevistos, "não previsto", "não previstos")}</span>`]
      : []),
  ];
  const tabela = htmlDaTabela(
    ["Arquivo", "Status", "Adicionadas", "Removidas", "Previsto"],
    arquivos.map((arquivo) => [
      htmlDoTextoMonoespacado(arquivo.caminho),
      htmlDaPilulaNeutra(STATUS_DO_ARQUIVO[arquivo.status]),
      arquivo.adicionadas === null ? "—" : `+${String(arquivo.adicionadas)}`,
      arquivo.removidas === null ? "—" : `−${String(arquivo.removidas)}`,
      htmlDoPrevisto(arquivo),
    ]),
  );
  return htmlDoConteudoDaEvidencia(resumo, [
    tabela,
    ...(previstosNaoTocados.length > 0
      ? [htmlDaSecao("Previstos e não tocados", htmlDaLista(previstosNaoTocados.map(htmlDoTextoMonoespacado)))]
      : []),
  ]);
};

const htmlDaLocalizacaoDaIssue = (issue: IssueDoSonar): string =>
  htmlDoTextoMonoespacado(issue.linha === undefined ? issue.arquivo : `${issue.arquivo}:${String(issue.linha)}`);

export const renderizadorDoRelatorioSonar = (dados: unknown): string => {
  const { chave_sonarqube, ceTaskId, arquivosAnalisados, issues } = dados as {
    chave_sonarqube: string;
    ceTaskId: string;
    arquivosAnalisados: string[];
    issues: IssueDoSonar[];
  };
  return htmlDoConteudoDaEvidencia(
    [
      htmlDaPilula(issues.length === 0, "aprovado", "reprovado"),
      htmlDoItemDoResumo(plural(issues.length, "issue aberta", "issues abertas")),
      htmlDoItemDoResumo(plural(arquivosAnalisados.length, "arquivo analisado", "arquivos analisados")),
      htmlDoItemDoResumo(`projeto ${chave_sonarqube}`),
      htmlDoItemDoResumo(`tarefa ${ceTaskId}`),
    ],
    [
      htmlDaSecao(
        "Issues",
        htmlDaTabela(
          ["Arquivo", "Regra", "Severidade", "Mensagem"],
          issues.map((issue) => [
            htmlDaLocalizacaoDaIssue(issue),
            htmlDoTextoMonoespacado(issue.regra),
            escapar(issue.severidade),
            htmlDoTextoEmMarkdown(issue.mensagem),
          ]),
        ),
      ),
      htmlDaSecao("Arquivos analisados", htmlDaLista(arquivosAnalisados.map(htmlDoTextoMonoespacado))),
    ],
  );
};

const dadosDeProdutividadeConferem = (
  dados: unknown,
): dados is { tickets: ConsumoDoTicket[]; total: ConsumoDaRodada } => {
  const { tickets, total } = dados as { tickets?: unknown; total?: unknown };
  return Array.isArray(tickets) && typeof total === "object" && total !== null;
};

const htmlDoCustoDaProdutividade = (consumo: ConsumoDaRodada): string =>
  consumo.custoIncompleto
    ? `≥ ${escapar(custo(consumo.custo))} <span class="muted">(incompleto)</span>`
    : escapar(custo(consumo.custo));

const htmlDasCelulasDoConsumo = (consumo: ConsumoDaRodada): string[] => [
  String(consumo.execucoes),
  compacto(consumo.tokensEntrada),
  compacto(consumo.tokensSaida),
  compacto(consumo.tokensCacheLeitura),
  compacto(consumo.tokensCacheEscrita),
  htmlDoCustoDaProdutividade(consumo),
];

export const renderizadorDaProdutividade = (dados: unknown): string => {
  if (!dadosDeProdutividadeConferem(dados)) return renderizadorGenerico(dados);
  const linhas = [
    ...dados.tickets.map((ticket) => [
      htmlDoTextoMonoespacado(ticket.ticket),
      escapar(ticket.etapa),
      ...htmlDasCelulasDoConsumo(ticket),
    ]),
    ["<strong>Total</strong>", "", ...htmlDasCelulasDoConsumo(dados.total)],
  ];
  return htmlDoConteudoDaEvidencia(
    [
      htmlDoItemDoResumo(plural(dados.tickets.length, "ticket", "tickets")),
      htmlDoItemDoResumo(plural(dados.total.execucoes, "execução", "execuções")),
      `<span class="ev-resumo-item">${htmlDoCustoDaProdutividade(dados.total)}</span>`,
    ],
    [
      htmlDaTabela(
        ["Ticket", "Etapa", "Execuções", "Entrada", "Saída", "Cache lido", "Cache escrito", "Custo"],
        linhas,
      ),
    ],
  );
};
