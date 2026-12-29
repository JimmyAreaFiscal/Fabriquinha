/**
 * A aba Aprendizados de uma persona como funções puras: os `aprender` e os `refletir` dela, do mais recente para o mais
 * antigo, com a origem, a justificativa e o Desfazer. O DOM e a rede ficam em personas-montar.ts.
 */
import type { ListaDaMemoriaDaPersona, PaginaDeAprendizadosDaPersona } from "../../../system/api/contrato/personas.ts";
import { caminhoDaDemanda, caminhoDaSessao, diaMes, escapar, hora } from "../../apresentacao/render.ts";
import type { ModoDaAba } from "./memoria-da-persona.ts";

type ItemDeAprendizado = PaginaDeAprendizadosDaPersona["itens"][number];

/** O que a aba mostra: os itens já carregados, a última página lida e o erro da última ação. */
export interface AprendizadosCarregados {
  itens: PaginaDeAprendizadosDaPersona["itens"];
  pagina: number;
  tem_mais: boolean;
  erro?: string;
}

export const APRENDIZADOS_SEM_CARGA: AprendizadosCarregados = { itens: [], pagina: 0, tem_mais: false };

const ARQUIVO_DA_MEMORIA = "memoria.md";

function ligacaoDaOrigem({ demanda_id, sessao_da_conversa, ticket_id }: ItemDeAprendizado): string {
  if (sessao_da_conversa !== undefined)
    return `<a href="${caminhoDaSessao(sessao_da_conversa)}">conversa ${escapar(sessao_da_conversa)}</a>`;
  const demanda = String(demanda_id);
  const referencia = ticket_id === undefined ? demanda : `${demanda}.T${String(ticket_id)}`;
  return `<a href="${caminhoDaDemanda(demanda)}">${escapar(referencia)}</a>`;
}

function origemDoAprendizado(item: ItemDeAprendizado): string {
  const execucao = item.execucao_id === undefined ? "" : ` · execução ${escapar(item.execucao_id)}`;
  return `${ligacaoDaOrigem(item)}${execucao}`;
}

const instanteDoAprendizado = (em: string): string =>
  `<time datetime="${escapar(em)}">${diaMes(em)} ${hora(em)}</time>`;

function diferencaDaMemoria(anterior: string, atual: string): string {
  const linhasAnteriores = anterior.split("\n");
  const linhasAtuais = atual.split("\n");
  const removidas = linhasAnteriores.filter((linha) => !linhasAtuais.includes(linha));
  const acrescentadas = linhasAtuais.filter((linha) => !linhasAnteriores.includes(linha));
  const linhas = [
    ...removidas.map((linha) => `<del>- ${escapar(linha)}</del>`),
    ...acrescentadas.map((linha) => `<ins>+ ${escapar(linha)}</ins>`),
  ];
  return `<details><summary>Diferença para a versão anterior do ${ARQUIVO_DA_MEMORIA}</summary><pre>${linhas.join("\n")}</pre></details>`;
}

function itemDeAprender(
  item: Extract<ItemDeAprendizado, { tipo: "aprender" }>,
  versaoAtual: number | undefined,
  modo: ModoDaAba,
) {
  const desfazer =
    modo === "edicao" && item.versao === versaoAtual && item.conteudo_anterior !== undefined
      ? `<button type="button" class="btn btn-pequeno" data-aprendizado="desfazer-aprendizado" data-id="${String(item.versao)}">Desfazer</button>`
      : "";
  const diferenca = item.conteudo === undefined ? "" : diferencaDaMemoria(item.conteudo_anterior ?? "", item.conteudo);
  return `<li class="aprendizado-da-persona"><span class="pill pill-neutro">Aprender</span> ${instanteDoAprendizado(item.em)} ${origemDoAprendizado(item)}<p><strong>Aprendizado:</strong> ${escapar(item.aprendizado)}</p><p><strong>Justificativa:</strong> ${escapar(item.justificativa)}</p>${diferenca}${desfazer}</li>`;
}

const QUEM_ARQUIVOU_O_FATO: Record<string, string> = {
  usuario: "pelo usuário",
  compilacao: "por compilação",
  consolidacao: "pela consolidação",
};

function marcaDoFatoArquivado(arquivadoPor: string | undefined, id: number, modo: ModoDaAba): string {
  if (arquivadoPor === undefined)
    return modo === "somente-leitura"
      ? ""
      : `<button type="button" class="btn btn-pequeno" data-aprendizado="desfazer-fato" data-id="${String(id)}">Desfazer</button>`;
  return `<span class="pill pill-neutro">arquivado ${String(QUEM_ARQUIVOU_O_FATO[arquivadoPor])}</span>`;
}

function itemDeRefletir(item: Extract<ItemDeAprendizado, { tipo: "refletir" }>, modo: ModoDaAba) {
  const vezes = item.lembrancas === 1 ? "vez" : "vezes";
  return `<li class="aprendizado-da-persona"><span class="pill pill-neutro">Refletir</span> ${instanteDoAprendizado(item.em)} ${origemDoAprendizado(item)}<p><strong>Fato:</strong> ${escapar(item.fato)}</p><p><strong>Resultado:</strong> ${escapar(item.resultado)}</p><p><strong>Conclusão:</strong> ${escapar(item.conclusao)}</p><p><strong>Justificativa:</strong> ${escapar(item.justificativa)}</p><p class="muted">Lembrado ${String(item.lembrancas)} ${vezes}</p>${marcaDoFatoArquivado(item.arquivado_por, item.id, modo)}</li>`;
}

/** A aba Aprendizados: a lista, o erro da última ação e o botão Mostrar mais. */
export function abaDeAprendizados(
  aprendizados: AprendizadosCarregados,
  memoria: ListaDaMemoriaDaPersona,
  modo: ModoDaAba = "edicao",
): string {
  const versaoAtual = memoria.find(({ arquivo }) => arquivo === ARQUIVO_DA_MEMORIA)?.versao;
  const sobreODesfazer =
    modo === "edicao" ? "; desfazer arquiva o fato ou reverte o último aprendizado do memoria.md" : "";
  const explicacao = `<p class="explicacao-da-aba">O que a persona aprendeu ao fechar as demandas, com a origem e a justificativa${sobreODesfazer}</p>`;
  const erro =
    aprendizados.erro === undefined ? "" : `<p class="msg-erro" role="alert">${escapar(aprendizados.erro)}</p>`;
  if (aprendizados.itens.length === 0) return `${explicacao}${erro}<p class="muted">Nenhum aprendizado ainda.</p>`;
  const itens = aprendizados.itens.map((item) =>
    item.tipo === "aprender" ? itemDeAprender(item, versaoAtual, modo) : itemDeRefletir(item, modo),
  );
  const maisItens = aprendizados.tem_mais
    ? '<button type="button" class="btn" data-aprendizado="mais">Mostrar mais</button>'
    : "";
  return `${explicacao}${erro}<ul class="aprendizados-da-persona">${itens.join("")}</ul>${maisItens}`;
}
