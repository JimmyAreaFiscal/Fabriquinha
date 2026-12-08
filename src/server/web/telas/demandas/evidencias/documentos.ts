import { markdown } from "../../../apresentacao/markdown.ts";
import { escapar, plural } from "../../../apresentacao/render.ts";
import {
  htmlDaLista,
  htmlDaPilulaNeutra,
  htmlDaSecao,
  htmlDaTabela,
  htmlDoConteudoDaEvidencia,
  htmlDoItemDoResumo,
  htmlDoTextoEmMarkdown,
  htmlDoTextoMonoespacado,
} from "./componentes.ts";

interface ArquivoPrevistoNoDesenho {
  caminho: string;
  acao: "criar" | "alterar" | "remover";
  motivo: string;
}

interface TrechoDaAula {
  arquivo: string;
  inicio: number;
  fim: number;
  oQueFaz: string;
  porQue: string;
  decisaoDoDesenho: string;
  alternativaDescartada?: string;
}

const htmlDoTextoEmMarkdownDeBloco = (texto: string): string => `<div class="md ev-markdown">${markdown(texto)}</div>`;

const htmlDaSecaoDeListaEmMarkdown = (titulo: string, itens: readonly string[]): string =>
  htmlDaSecao(titulo, htmlDaLista(itens.map(htmlDoTextoEmMarkdown)));

const htmlDoEnderecoDoPr = (url: string): string =>
  /^https?:\/\//i.test(url)
    ? `<a class="link" href="${escapar(url)}" target="_blank" rel="noopener">${escapar(url)}</a>`
    : htmlDoTextoMonoespacado(url);

export const renderizadorDoDesenhoDeSolucao = (dados: unknown): string => {
  const { resumo, arquivosPrevistos, foraDeEscopo } = dados as {
    resumo: string;
    arquivosPrevistos: ArquivoPrevistoNoDesenho[];
    foraDeEscopo: string[];
  };
  return htmlDoConteudoDaEvidencia(
    [htmlDoItemDoResumo(plural(arquivosPrevistos.length, "arquivo previsto", "arquivos previstos"))],
    [
      htmlDaSecao("Resumo", htmlDoTextoEmMarkdownDeBloco(resumo)),
      htmlDaSecao(
        "Arquivos previstos",
        htmlDaTabela(
          ["Arquivo", "Ação", "Motivo"],
          arquivosPrevistos.map((arquivo) => [
            htmlDoTextoMonoespacado(arquivo.caminho),
            htmlDaPilulaNeutra(arquivo.acao),
            htmlDoTextoEmMarkdown(arquivo.motivo),
          ]),
        ),
      ),
      ...(foraDeEscopo.length > 0 ? [htmlDaSecaoDeListaEmMarkdown("Fora de escopo", foraDeEscopo)] : []),
    ],
  );
};

export const renderizadorDoPrAberto = (dados: unknown): string => {
  const { hospedagem, id, url, branch, base, head, corpoCompleto, condensado } = dados as {
    hospedagem: string;
    id: string;
    url: string;
    branch: string;
    base: string;
    head: string;
    corpoCompleto: string;
    condensado: boolean;
  };
  return htmlDoConteudoDaEvidencia(
    [
      htmlDaPilulaNeutra(hospedagem),
      htmlDoItemDoResumo(`PR ${id}`),
      htmlDoItemDoResumo(`${branch} → ${base}`),
      htmlDoItemDoResumo(`commit ${head.slice(0, 7)}`),
      ...(condensado ? [htmlDaPilulaNeutra("corpo condensado")] : []),
    ],
    [
      htmlDaSecao("Endereço", `<p>${htmlDoEnderecoDoPr(url)}</p>`),
      htmlDaSecao("Corpo do PR", htmlDoTextoEmMarkdownDeBloco(corpoCompleto)),
    ],
  );
};

export const renderizadorDaMensagemDoPr = (dados: unknown): string => {
  const { titulo, oQueMudou, decisoesNaoObvias, naoFeito, naoPrevistos, comoRevisar, naoVerificado, reversao } =
    dados as {
      titulo: string;
      oQueMudou: string;
      decisoesNaoObvias: string[];
      naoFeito: string[];
      naoPrevistos: { caminho: string; motivo: string }[];
      comoRevisar: string[];
      naoVerificado: string[];
      reversao?: string;
    };
  const listas: [string, readonly string[]][] = [
    ["Decisões não óbvias", decisoesNaoObvias],
    ["Não feito", naoFeito],
    ["Não verificado", naoVerificado],
  ];
  return htmlDoConteudoDaEvidencia(
    [`<strong>${escapar(titulo)}</strong>`],
    [
      htmlDaSecao("O que mudou", htmlDoTextoEmMarkdownDeBloco(oQueMudou)),
      htmlDaSecao("Como revisar", htmlDaLista(comoRevisar.map(htmlDoTextoEmMarkdown), true)),
      ...listas
        .filter(([, itens]) => itens.length > 0)
        .map(([titulo, itens]) => htmlDaSecaoDeListaEmMarkdown(titulo, itens)),
      ...(naoPrevistos.length > 0
        ? [
            htmlDaSecao(
              "Arquivos não previstos",
              htmlDaTabela(
                ["Arquivo", "Motivo"],
                naoPrevistos.map((item) => [htmlDoTextoMonoespacado(item.caminho), htmlDoTextoEmMarkdown(item.motivo)]),
              ),
            ),
          ]
        : []),
      ...(reversao === undefined ? [] : [htmlDaSecao("Reversão", htmlDoTextoEmMarkdownDeBloco(reversao))]),
    ],
  );
};

export const renderizadorDoPrototipo = (dados: unknown): string => {
  const { descricao, comoExecutar } = dados as { descricao: string; comoExecutar?: string };
  return htmlDoConteudoDaEvidencia(
    [],
    [
      htmlDaSecao("Descrição", htmlDoTextoEmMarkdownDeBloco(descricao)),
      ...(comoExecutar === undefined ? [] : [htmlDaSecao("Como executar", htmlDoTextoEmMarkdownDeBloco(comoExecutar))]),
    ],
  );
};

const htmlDoTrechoDaAula = (trecho: TrechoDaAula): string[] => [
  htmlDoTextoMonoespacado(`${trecho.arquivo}:${String(trecho.inicio)}-${String(trecho.fim)}`),
  htmlDoTextoEmMarkdown(trecho.oQueFaz),
  htmlDoTextoEmMarkdown(trecho.porQue),
  htmlDoTextoEmMarkdown(trecho.decisaoDoDesenho),
  trecho.alternativaDescartada === undefined ? "—" : htmlDoTextoEmMarkdown(trecho.alternativaDescartada),
];

export const renderizadorDaAulaDeCodigo = (dados: unknown): string => {
  const { trechos } = dados as { trechos: TrechoDaAula[] };
  return htmlDoConteudoDaEvidencia(
    [htmlDoItemDoResumo(plural(trechos.length, "trecho", "trechos"))],
    [
      htmlDaTabela(
        ["Trecho", "O que faz", "Por quê", "Decisão do desenho", "Alternativa descartada"],
        trechos.map(htmlDoTrechoDaAula),
      ),
    ],
  );
};

export const renderizadorDoVideoDeDemonstracao = (dados: unknown): string => {
  const { roteiro } = dados as { roteiro: string };
  return htmlDoConteudoDaEvidencia([], [htmlDaSecao("Roteiro", htmlDoTextoEmMarkdownDeBloco(roteiro))]);
};
