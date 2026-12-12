import { markdown, markdownEmLinha } from "../../../apresentacao/markdown.ts";
import { escapar, plural } from "../../../apresentacao/render.ts";

interface RodadaDoPlano {
  rodada_id: number;
  titulo: string;
  e2e: boolean;
  criterios: string[];
  arquivos_previstos: string[];
  depende: { rodada_id: number }[];
}

interface TicketDoPlano {
  ticket_id: number;
  rodada_id?: number;
  titulo: string;
  descricao: string;
  arquivos_previstos: string[];
  depende: { ticket_id: number }[];
}

interface DadosDoPlano {
  criterios: string[];
  arquivos_previstos: string[];
  rodadas: RodadaDoPlano[];
  tickets: TicketDoPlano[];
}

interface CriterioDaDemanda {
  id: string;
  dado: string;
  quando: string;
  entao: string;
}

interface ContextoDoPlano {
  criterios: readonly CriterioDaDemanda[];
}

interface PastaDaArvore {
  subpastas: Map<string, PastaDaArvore>;
  arquivos: string[];
}

/**
 * Ordem de execução: um item só vem depois das suas dependências, e entre os que já podem rodar vence o menor id.
 * Num ciclo (que o plano aceito não tem), o menor id restante segue, para nada sumir da tela.
 */
const ordenarPorDependencia = <T>(
  itens: readonly T[],
  idDoItem: (item: T) => number,
  idsDeQuemDepende: (item: T) => number[],
): T[] => {
  const restantes = [...itens].sort((a, b) => idDoItem(a) - idDoItem(b));
  const ordenados: T[] = [];
  const idsOrdenados = new Set<number>();
  while (restantes.length > 0) {
    const prontos = restantes.filter((item) => idsDeQuemDepende(item).every((id) => idsOrdenados.has(id)));
    const proximo = (prontos.length > 0 ? prontos : restantes)[0] as T;
    restantes.splice(restantes.indexOf(proximo), 1);
    ordenados.push(proximo);
    idsOrdenados.add(idDoItem(proximo));
  }
  return ordenados;
};

const montarArvoreDePastas = (caminhos: readonly string[]): PastaDaArvore => {
  const raiz: PastaDaArvore = { subpastas: new Map(), arquivos: [] };
  for (const caminho of caminhos) {
    const partes = caminho.split("/").slice(0, -1);
    const folha = caminho.slice(caminho.lastIndexOf("/") + 1);
    let pasta = raiz;
    for (const parte of partes) {
      const subpasta = pasta.subpastas.get(parte) ?? { subpastas: new Map(), arquivos: [] };
      pasta.subpastas.set(parte, subpasta);
      pasta = subpasta;
    }
    pasta.arquivos.push(folha);
  }
  return raiz;
};

const contarArquivosDaPasta = (pasta: PastaDaArvore): number =>
  pasta.arquivos.length + [...pasta.subpastas.values()].reduce((soma, sub) => soma + contarArquivosDaPasta(sub), 0);

const ordenarPorNome = <T>(entradas: [string, T][]): [string, T][] => entradas.sort(([a], [b]) => a.localeCompare(b));

const htmlDasPastasEArquivos = (pasta: PastaDaArvore): string => {
  const pastas = ordenarPorNome([...pasta.subpastas]).map(([nomeInicial, subpastaInicial]) => {
    let nome = `${nomeInicial}/`;
    let subpasta = subpastaInicial;
    while (subpasta.arquivos.length === 0 && subpasta.subpastas.size === 1) {
      const [[nomeDoFilho, filho]] = [...subpasta.subpastas] as [[string, PastaDaArvore]];
      nome += `${nomeDoFilho}/`;
      subpasta = filho;
    }
    return `<li><details open><summary><span class="mono">${escapar(nome)}</span><span class="ev-contagem">${String(contarArquivosDaPasta(subpasta))}</span></summary>${htmlDasPastasEArquivos(subpasta)}</details></li>`;
  });
  const arquivos = [...pasta.arquivos]
    .sort((a, b) => a.localeCompare(b))
    .map((nome) => `<li><span class="mono">${escapar(nome)}</span></li>`);
  return `<ul class="ev-arvore">${[...pastas, ...arquivos].join("")}</ul>`;
};

const htmlDaArvoreDeArquivos = (arquivosPrevistos: readonly string[]): string =>
  arquivosPrevistos.length === 0 ? "" : htmlDasPastasEArquivos(montarArvoreDePastas(arquivosPrevistos));

const htmlDosArquivosPrevistosEmDetalhes = (arquivosPrevistos: readonly string[]): string =>
  arquivosPrevistos.length === 0
    ? ""
    : `<details class="ev-arquivos"><summary>Arquivos previstos <span class="ev-contagem">${String(arquivosPrevistos.length)}</span></summary>${htmlDaArvoreDeArquivos(arquivosPrevistos)}</details>`;

const htmlDaDependencia = (prefixo: string, ids: readonly number[]): string =>
  ids.length === 0
    ? ""
    : `<span class="pill pill-neutro">depende de ${ids.map((id) => `${prefixo}${String(id)}`).join(", ")}</span>`;

interface PlanoSemPadroes {
  criterios: string[];
  arquivos_previstos?: string[];
  rodadas: (Omit<RodadaDoPlano, "criterios" | "arquivos_previstos" | "depende"> & Partial<RodadaDoPlano>)[];
  tickets: (Omit<TicketDoPlano, "arquivos_previstos" | "depende"> & Partial<TicketDoPlano>)[];
}

const comPadroesDoSchema = (dados: unknown): DadosDoPlano => {
  const bruto = dados as PlanoSemPadroes;
  return {
    arquivos_previstos: [],
    ...bruto,
    rodadas: bruto.rodadas.map((rodada) => ({ criterios: [], depende: [], arquivos_previstos: [], ...rodada })),
    tickets: bruto.tickets.map((ticket) => ({ depende: [], arquivos_previstos: [], ...ticket })),
  };
};

export const renderizadorDoPlano = (dados: unknown, contexto: ContextoDoPlano): string => {
  const plano = comPadroesDoSchema(dados);
  const rodadas = ordenarPorDependencia(
    plano.rodadas,
    (rodada) => rodada.rodada_id,
    (rodada) => rodada.depende.map((alvo) => alvo.rodada_id),
  );
  const enunciadoPorCriterio = new Map(
    contexto.criterios.map((c) => [c.id, `Dado ${c.dado}, quando ${c.quando}, então ${c.entao}`]),
  );
  const htmlDoEnunciado = (criterio: string): string => {
    const enunciado = enunciadoPorCriterio.get(criterio);
    return enunciado === undefined
      ? '<span class="muted">critério ausente na demanda</span>'
      : `<span class="md">${markdownEmLinha(enunciado)}</span>`;
  };
  const htmlDoEnunciadoDaMatriz = (criterio: string): string => {
    const enunciado = enunciadoPorCriterio.get(criterio);
    return enunciado === undefined
      ? '<span class="muted">critério ausente na demanda</span>'
      : `<span class="ev-enunciado md" title="${escapar(enunciado)}">${markdownEmLinha(enunciado)}</span>`;
  };
  const rodadasDoCriterio = (criterio: string): RodadaDoPlano[] =>
    rodadas.filter((rodada) => rodada.criterios.includes(criterio));
  const criteriosSemRodada = plano.criterios.filter((criterio) => rodadasDoCriterio(criterio).length === 0);

  const htmlDoTicket = (ticket: TicketDoPlano): string =>
    `<li class="ev-ticket"><div class="ev-cabeca"><span class="ev-id mono">T${String(ticket.ticket_id)}</span><strong>${escapar(ticket.titulo)}</strong>${htmlDaDependencia(
      "T",
      ticket.depende.map((alvo) => alvo.ticket_id),
    )}</div><div class="md">${markdown(ticket.descricao)}</div>${htmlDosArquivosPrevistosEmDetalhes(ticket.arquivos_previstos)}</li>`;

  const htmlDaRodada = (rodada: RodadaDoPlano): string => {
    const tickets = ordenarPorDependencia(
      plano.tickets.filter((ticket) => ticket.rodada_id === rodada.rodada_id),
      (ticket) => ticket.ticket_id,
      (ticket) => ticket.depende.map((alvo) => alvo.ticket_id),
    );
    const criterios = rodada.criterios.map(
      (criterio) => `<li><span class="ev-id mono">${escapar(criterio)}</span>${htmlDoEnunciado(criterio)}</li>`,
    );
    return `<article class="ev-rodada"><div class="ev-cabeca"><span class="ev-id mono">R${String(rodada.rodada_id)}</span><strong>${escapar(rodada.titulo)}</strong>${rodada.e2e ? '<span class="pill pill-aguarda">E2E</span>' : ""}${htmlDaDependencia(
      "R",
      rodada.depende.map((alvo) => alvo.rodada_id),
    )}</div><ul class="ev-criterios">${criterios.join("")}</ul>${htmlDosArquivosPrevistosEmDetalhes(rodada.arquivos_previstos)}<ol class="ev-tickets">${tickets.map(htmlDoTicket).join("")}</ol></article>`;
  };

  const htmlDaLinhaDeCobertura = (criterio: string): string => {
    const dasRodadas = rodadasDoCriterio(criterio);
    const situacao =
      dasRodadas.length === 0
        ? '<span class="pill pill-falha">sem rodada</span>'
        : dasRodadas.length > 1
          ? `<span class="pill pill-neutro">${String(dasRodadas.length)} rodadas</span>`
          : "";
    const marcas = rodadas.map((rodada) => `<td class="ev-marca">${dasRodadas.includes(rodada) ? "●" : ""}</td>`);
    return `<tr${dasRodadas.length === 0 ? ' class="ev-sem-rodada"' : ""}><th scope="row"><div class="ev-criterio-matriz"><span class="ev-id mono">${escapar(criterio)}</span>${htmlDoEnunciadoDaMatriz(criterio)}</div></th>${marcas.join("")}<td>${situacao}</td></tr>`;
  };

  const resumo = [
    plural(plano.rodadas.length, "rodada", "rodadas"),
    plural(plano.tickets.length, "ticket", "tickets"),
    plural(plano.arquivos_previstos.length, "arquivo", "arquivos"),
    plural(plano.criterios.length, "critério", "critérios"),
  ].map((texto) => `<span class="ev-resumo-item">${texto}</span>`);
  const pilulasSemRodada = criteriosSemRodada.map(
    (criterio) => `<span class="pill pill-falha">${escapar(criterio)} sem rodada</span>`,
  );
  const aba = (nome: string, rotulo: string, selecionada: boolean): string =>
    `<button type="button" role="tab" class="ev-aba" data-aba="${nome}" aria-selected="${String(selecionada)}">${rotulo}</button>`;
  const arvoreDoPlano = htmlDaArvoreDeArquivos(plano.arquivos_previstos);

  return `<div class="ev-plano"><div class="ev-resumo">${resumo.join("")}${pilulasSemRodada.join("")}</div><div data-abas><div class="ev-abas" role="tablist">${aba("rodadas", "Rodadas", true)}${aba("cobertura", "Cobertura", false)}${aba("arquivos", `Arquivos (${String(plano.arquivos_previstos.length)})`, false)}</div><section role="tabpanel" data-painel="rodadas">${rodadas.map(htmlDaRodada).join("")}</section><section role="tabpanel" data-painel="cobertura" hidden><div class="ev-matriz"><table><thead><tr><th>Critério</th>${rodadas.map((rodada) => `<th class="ev-marca">R${String(rodada.rodada_id)}</th>`).join("")}<th></th></tr></thead><tbody>${plano.criterios.map(htmlDaLinhaDeCobertura).join("")}</tbody></table></div></section><section role="tabpanel" data-painel="arquivos" hidden>${arvoreDoPlano === "" ? '<p class="muted">Nenhum arquivo previsto.</p>' : arvoreDoPlano}</section></div></div>`;
};
