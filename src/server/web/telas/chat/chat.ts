// Chat da sessão de ticket da demanda (F7 §4.4; F4 §5.4; D09): a barra de estado, a conversa do JSONL com as linhas
// do sistema e o erro da falha, as peças que chegam ao vivo e o envio conforme o estado, como funções puras que
// devolvem HTML. O texto de agente passa sempre pelo `markdown-it` com `html: false`; o resto, por `escapar`.
import type { ThreadMessageLike } from "@assistant-ui/react";
import type { DadosDoChatDemanda } from "../../../system/api/contrato/sessoes/chat.ts";
import { markdown, markdownEmLinha } from "../../apresentacao/markdown.ts";
import { escapar, MODO_DA_SESSAO, nomeDoModelo, plural, rotuloDoModelo } from "../../apresentacao/render.ts";
import { rotuloDaEtapa } from "../../apresentacao/etapas.ts";
import { ROTULO_DO_TIPO_DE_PENDENCIA } from "../inicio/inicio.ts";

export type Dados = DadosDoChatDemanda;
export type Cabecalho = Omit<Dados, "conversa">;
/** @testes tipo que o teste usa para montar a conversa */
export type Entrada = Dados["conversa"][number];
export type Dialogo = Dados["sessao"]["dialogos"][number];
type ExecucaoDoChat = Dados["execucoes"][number];

const caminhoDaPaginaDaDemanda = (id: string): string => `/demandas/${encodeURIComponent(id)}`;

/** O começo do uuid da execução. */
const rotuloDaExecucao = (id: string): string => `E-${id.slice(0, 8)}`;

/** Um bloco do `content` de uma mensagem do pi. */
export interface Bloco {
  type?: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  arguments?: unknown;
}

/** Uma mensagem do pi (usuário, agente ou resultado de ferramenta), como vem no JSONL e no `message_end`. */
export interface MensagemPi {
  role?: string;
  content?: string | Bloco[];
  toolCallId?: string;
  isError?: boolean;
  stopReason?: string;
  errorMessage?: string;
  provider?: string;
  model?: string;
  timestamp?: number;
}

/** Um pedaço da conversa com a chave que o identifica, para o que chega ao vivo não repetir o que já está na tela. */
export interface Item {
  chave: string;
  html: string;
}

export const blocos = (m: MensagemPi): Bloco[] =>
  typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content ?? []);

export const textoDe = (m: MensagemPi): string =>
  blocos(m)
    .filter((b) => b.type === "text")
    .map((b) => String(b.text))
    .join("\n");

/** O estado da sessão (F4 §5.2) como etiqueta: azul rodando, âmbar aguardando, vermelho na falha. */
/** @testes função pura da tela, testada sem montar o DOM */
export function etiquetaDoEstado({
  estado,
  pendencia,
  dialogos,
}: Pick<Cabecalho["sessao"], "estado" | "pendencia" | "dialogos">): string {
  if (estado === "rodando") return '<span class="pill pill-rodando">rodando</span>';
  if (estado === "terminada") return '<span class="pill pill-neutro">terminada</span>';
  const tipo = pendencia?.tipo;
  const classe = tipo === "item_bloqueado" ? "pill-falha" : "pill-aguarda";
  // No chat, a conversa e o bloqueio têm o nome de sempre; o diálogo aberto, o do agente; o resto, o da tabela de tipos.
  const marca =
    tipo === "item_bloqueado"
      ? "falha"
      : tipo === "dialogo_do_agente"
        ? dialogos.length > 0
          ? "diálogo"
          : "conversa"
        : tipo
          ? ROTULO_DO_TIPO_DE_PENDENCIA[tipo].marca
          : "";
  return `<span class="pill ${classe}">aguarda você · ${marca}</span>`;
}

/** O modelo da última resposta do agente na conversa, ou o padrão do pi enquanto ele não respondeu. */
function modeloDaConversa(conversa: readonly unknown[]): string {
  const resposta = (conversa as Entrada[])
    .map((e) => e.message as MensagemPi | undefined)
    .findLast((m) => m?.role === "assistant");
  return resposta?.model
    ? nomeDoModelo({ provedor: String(resposta.provider), nome: resposta.model })
    : "modelo padrão do pi";
}

/** O modelo da sessão: o fixado na execução, senão o da última resposta do agente, senão o padrão do pi. */
export const modeloDe = (c: Cabecalho, conversa: readonly Entrada[]): string =>
  c.sessao.modelo ? nomeDoModelo(c.sessao.modelo) : modeloDaConversa(conversa);

/** **Exportar histórico** (F4 §6.8): o Markdown da sessão, baixado. */
const exportar = (sessao: string, classe: string, rotulo = "Exportar"): string =>
  `<a class="${classe}" href="/api/sessoes/${encodeURIComponent(sessao)}/historico.md" download>${rotulo}</a>`;

/** As Pendências da demanda que o servidor mandou no cabeçalho: tipo pelo rótulo da tabela, item e motivo. */
function pendenciasDaDemandaNaBarra({ pendencias }: Pick<Cabecalho, "pendencias">): string {
  if (pendencias.length === 0) return "";
  const itens = pendencias.map(
    (p) =>
      `<span class="pendencia-do-chat" data-tipo="${p.tipo}" data-item="${escapar(p.item)}">` +
      `<span class="tag">${ROTULO_DO_TIPO_DE_PENDENCIA[p.tipo].titulo}</span> <span class="id">${escapar(p.item)}</span> ` +
      `<span class="muted">${escapar(p.motivo)}</span></span>`,
  );
  return `<span class="muted">Aguarda você:</span>${itens.join("")}`;
}

/** A barra de estado (D09): demanda, rodada se houver, ticket, etapa e modo, estado, modelo, execução e Exportar. */
export function barraDeEstado(c: Cabecalho, modelo: string): string {
  const { sessao, demanda, rodada, ticket, etapa: e } = c;
  return (
    `<div class="estado-sessao">` +
    `<a class="demanda" href="${caminhoDaPaginaDaDemanda(demanda)}"><span class="id">${escapar(demanda)}</span></a>` +
    (rodada === undefined ? "" : `<span class="sep">│</span><span class="id">${escapar(rodada)}</span>`) +
    `<span class="sep">│</span><span class="id">${escapar(ticket)}</span>` +
    `<span class="muted">${escapar(rotuloDaEtapa(e))} · ${MODO_DA_SESSAO[sessao.modo]}</span>${etiquetaDoEstado(sessao)}` +
    rotuloDoModelo(modelo) +
    pendenciasDaDemandaNaBarra(c) +
    `<div class="direita"><span class="muted pequeno">${rotuloDaExecucao(sessao.execucao)}</span>` +
    `${exportar(sessao.sessao, "link")}</div></div>`
  );
}

const sistema = (html: string): string => `<div class="sistema">${html}</div>`;

/** As linhas do sistema de uma execução: quando começou e, se já terminou, como terminou. */
export function linhasDaExecucao(e: ExecucaoDoChat): (Item & { em: string })[] {
  const n = rotuloDaExecucao(e.id);
  const inicio = { chave: `inicio-${n}`, em: e.inicio, html: sistema(`Execução ${n} iniciada`) };
  if (e.fim == null) return [inicio];
  const porque = e.motivo === undefined ? "" : `: ${escapar(e.motivo)}`;
  const fim = e.falha ? `Execução ${n} falhou${porque}` : `Execução ${n} encerrada`;
  return [inicio, { chave: `fim-${n}`, em: e.fim, html: sistema(fim) }];
}

/**
 * O erro da falha em destaque no fim da conversa (F7 §4.4, item 3): a última execução, o erro do ticket (C8) e o que
 * ficou. Nada fora da falha.
 */
export function erroDaFalha(c: Cabecalho): Item[] {
  const { sessao } = c;
  if (sessao.pendencia?.tipo !== "item_bloqueado") return [];
  const e = rotuloDaExecucao(sessao.execucao);
  const { erro, ticket } = c;
  return [
    {
      chave: `falha-${e}`,
      html: `<div class="erro-bloco" role="alert"><strong>Execução ${e} falhou:</strong> ${escapar(String(erro).replace(/\.$/, ""))}. O ticket ${ticket} ficou <strong>falhou</strong>; o trabalho na worktree foi mantido.</div>`,
    },
  ];
}

/** Uma linha por diálogo de extensão aberto pelo agente. */
export const linhaDoDialogo = (d: Dialogo): Item => ({
  chave: `dialogo-${String(d.id)}`,
  html: sistema(`o agente abriu um diálogo: ${markdownEmLinha(String(d.title))}`),
});

/** O que a chamada recebeu, numa linha: o comando, o caminho ou os argumentos em JSON. */
function argumentos(args: unknown): string {
  const a = (args ?? {}) as Record<string, unknown>;
  for (const campo of ["command", "path"]) if (typeof a[campo] === "string") return a[campo];
  return JSON.stringify(a);
}

/** Linhas a partir das quais a saída da ferramenta rola e ganha **ver tudo**. */
const LINHAS_VISIVEIS = 10;

/** O resumo do resultado de uma ferramenta: ✓ ou ✗ com o número de linhas da saída. */
function resumoDoResultado(resultado: MensagemPi): { ok: boolean; resumo: string; linhas: number } {
  const texto = textoDe(resultado);
  const linhas = texto === "" ? 0 : texto.split("\n").length;
  const quantas = linhas === 0 ? "sem saída" : plural(linhas, "linha", "linhas");
  const ok = !resultado.isError;
  return { ok, resumo: `${ok ? "✓" : "✗"} ${quantas}`, linhas };
}

/**
 * Uma chamada de ferramenta, recolhível: nome, argumentos e o resumo do resultado (✓ ou ✗ com o número de linhas), e a
 * saída em fonte monoespaçada, com **ver tudo** quando passa de algumas linhas. Sem resultado ainda, diz que espera.
 */
export function corpoDaFerramenta(chamada: Bloco, resultado?: MensagemPi): string {
  let resumo = '<span class="res neutro">sem resultado ainda</span>';
  let saida = "";
  if (resultado) {
    const texto = textoDe(resultado);
    const r = resumoDoResultado(resultado);
    const { linhas } = r;
    resumo = `<span class="res ${r.ok ? "ok" : "nok"}">${r.resumo}</span>`;
    const ver =
      linhas > LINHAS_VISIVEIS ? '<button type="button" class="link ver" data-ver-tudo>ver tudo</button>' : "";
    saida = linhas === 0 ? "" : `<pre>${escapar(texto)}</pre>${ver}`;
  }
  return `<summary><span class="nome-f">${escapar(chamada.name)}</span><span class="args">${escapar(argumentos(chamada.arguments))}</span>${resumo}</summary>${saida}`;
}

/** A chamada recolhível inteira, como a prévia do Histórico a desenha; no chat, o `<details>` é do componente. */
export const ferramenta = (chamada: Bloco, resultado?: MensagemPi): string =>
  `<details class="ferramenta" data-chamada="${escapar(chamada.id)}">${corpoDaFerramenta(chamada, resultado)}</details>`;

type Parte = Exclude<ThreadMessageLike["content"], string>[number];

/** Uma linha do sistema como mensagem do assistant-ui: o HTML, já escapado, vai em `metadata.custom.html`. */
export const doSistema = ({ chave, html }: Item): ThreadMessageLike => ({
  id: chave,
  role: "system",
  content: [{ type: "text", text: "" }],
  metadata: { custom: { html } },
});

const PAROU: Record<string, string> = { aborted: "o agente foi interrompido", error: "o agente parou com erro" };

/** A chamada de ferramenta como parte do assistant-ui; o bloco do pi e o resultado vão inteiros em `artifact`. */
const parteDaChamada = (b: Bloco, resultado?: MensagemPi): Parte => ({
  type: "tool-call",
  toolCallId: String(b.id),
  toolName: String(b.name),
  artifact: { chamada: b, resultado },
});

/**
 * Uma mensagem do pi como mensagens do assistant-ui: a do Auditor, e a do agente com o raciocínio, o texto e as
 * chamadas na ordem em que vieram, mais a linha do sistema quando ele parou. O resultado de uma ferramenta não aparece
 * sozinho: ele completa a chamada (`resultados`, por id).
 */
export function mensagem(m: MensagemPi, resultados: ReadonlyMap<string, MensagemPi> = new Map()): ThreadMessageLike[] {
  const id = chaveDa(m);
  if (m.role === "user") return [{ id, role: "user", content: [{ type: "text", text: textoDe(m) }] }];
  if (m.role !== "assistant") return [];
  const content = blocos(m).flatMap((b): Parte[] => {
    if (b.type === "thinking") return [{ type: "reasoning", text: String(b.thinking) }];
    if (b.type === "toolCall") return [parteDaChamada(b, resultados.get(String(b.id)))];
    return b.type === "text" && b.text?.trim() ? [{ type: "text", text: b.text }] : [];
  });
  const parou = PAROU[String(m.stopReason)];
  return [
    ...(content.length > 0 ? [{ id, role: "assistant" as const, content }] : []),
    ...(parou
      ? [
          doSistema({
            chave: `${id}-parou`,
            html: sistema(escapar([parou, m.errorMessage].filter(Boolean).join(": "))),
          }),
        ]
      : []),
  ];
}

/** A mensagem do agente com o resultado da ferramenta na chamada dele; outra mensagem fica como está. */
export function comResultado(m: ThreadMessageLike, resultado: MensagemPi): ThreadMessageLike {
  if (typeof m.content === "string") return m;
  const content = m.content.map((p) =>
    p.type === "tool-call" && p.toolCallId === resultado.toolCallId
      ? parteDaChamada((p.artifact as { chamada: Bloco }).chamada, resultado)
      : p,
  );
  return { ...m, content };
}

/** A chave de uma mensagem: o papel e o instante dela no pi, que o JSONL e o `message_end` repetem. */
export const chaveDa = (m: MensagemPi): string => `${String(m.role)}-${String(m.timestamp)}`;

/**
 * A conversa inteira (F7 §4.4, item 2): as mensagens do JSONL e as linhas das execuções, por instante, e no fim o
 * erro da falha e os diálogos abertos. O prompt montado pela Fabriquinha não aparece.
 */
export function conversa(c: Cabecalho, entradas: readonly Entrada[]): ThreadMessageLike[] {
  const mensagens = entradas.flatMap((e) =>
    e.type === "message" ? [{ em: String(e.timestamp), m: e.message as MensagemPi, fabriquinha: e.fabriquinha }] : [],
  );
  const resultados = new Map(
    mensagens.filter(({ m }) => m.role === "toolResult").map(({ m }) => [String(m.toolCallId), m] as const),
  );
  const itens = [
    ...mensagens.map(({ em, m, fabriquinha }) => ({ em, lista: fabriquinha ? [] : mensagem(m, resultados) })),
    ...c.execucoes.flatMap(linhasDaExecucao).map((l) => ({ em: l.em, lista: [doSistema(l)] })),
  ].toSorted((a, b) => a.em.localeCompare(b.em));
  return [
    ...itens.flatMap(({ lista }) => lista),
    ...erroDaFalha(c).map(doSistema),
    ...c.sessao.dialogos.map(linhaDoDialogo).map(doSistema),
  ];
}

/** A mensagem do agente chegando em fluxo: id `fluxo`, que o componente desenha com o cursor no fim do texto. */
export const emFluxo = (texto: string, raciocinio: string): ThreadMessageLike => ({
  id: "fluxo",
  role: "assistant",
  content: [
    ...(raciocinio ? [{ type: "reasoning" as const, text: raciocinio }] : []),
    { type: "text" as const, text: texto },
  ],
});

/** O Markdown do texto com o cursor piscando no fim, dentro do último parágrafo. */
export function comCursor(html: string): string {
  return html.endsWith("</p>\n")
    ? `${html.slice(0, -"</p>\n".length)}<span class="cursor"></span></p>`
    : `${html}<span class="cursor"></span>`;
}

export type ModoEnvio = "steer" | "follow_up";

const DICA = '<span class="dica-tecla">Enter envia · Shift+Enter quebra linha</span>';

/** Os itens numerados do `select`, sem nada pré-marcado: botões de um clique ou, na múltipla escolha, caixas; «Outros» no fim, na pergunta da `perguntar`. */
function itens(d: Dialogo): string {
  const descricoes = (d.descricoes ?? []) as (string | undefined)[];
  const lista = ((d.options ?? []) as string[]).map((rotulo, i) => {
    const seloRecomendada = i === d.recommendedOption ? ' <span class="opcao-recomendada">Recommended</span>' : "";
    const texto = `<span class="opcao-rotulo">${String(i + 1)}. ${escapar(rotulo)}${seloRecomendada}</span>`;
    const descricao = descricoes[i] ? `<span class="opcao-descricao">${escapar(descricoes[i])}</span>` : "";
    return d.multiSelect
      ? `<label class="opcao"><input type="checkbox" name="opcao" value="${escapar(rotulo)}"><span>${texto}${descricao}</span></label>`
      : `<button type="button" class="opcao" data-opcao="${escapar(rotulo)}">${texto}${descricao}</button>`;
  });
  if (d.pergunta) {
    lista.push(
      d.multiSelect
        ? '<label class="opcao"><input type="checkbox" data-outros><span class="opcao-rotulo">Outros</span></label>'
        : '<button type="button" class="opcao" data-outros><span class="opcao-rotulo">Outros</span></button>',
    );
  }
  const outro = d.pergunta
    ? '<textarea name="outro" rows="3" aria-label="Outros" required hidden disabled></textarea>'
    : "";
  return `<div class="opcoes" role="group" aria-label="Opções">${lista.join("")}</div>${outro}`;
}

/** O `valor` do `select`: o texto de «Outros» na escolha única, o JSON da lista (marcadas, depois «Outros») na múltipla; `undefined` sem escolha. */
export function valorDoSelect(multipla: boolean, marcadas: readonly string[], outro: string): string | undefined {
  const texto = outro.trim();
  if (!multipla) return texto || undefined;
  const lista = texto ? [...marcadas, texto] : [...marcadas];
  return lista.length > 0 ? JSON.stringify(lista) : undefined;
}

/** O pedido do agente (F4 §5.4) com o formulário do método: lista de opções, Sim/Não, texto ou área de texto. */
function dialogo(d: Dialogo): string {
  const opcoes = (valores: [string, string][]) =>
    `<div class="opcoes" role="radiogroup" aria-label="Opções">${valores
      .map(
        ([valor, rotulo], i) =>
          `<label><input type="radio" name="valor" value="${escapar(valor)}"${i === 0 ? " checked" : ""}> ${escapar(rotulo)}</label>`,
      )
      .join("")}</div>`;
  const campos: Record<string, () => string> = {
    select: () => itens(d),
    confirm: () =>
      opcoes([
        ["sim", "Sim"],
        ["nao", "Não"],
      ]),
    input: () =>
      `<input name="valor" aria-label="Resposta" placeholder="${escapar(d.placeholder ?? "")}" autocomplete="off">`,
    editor: () => `<textarea name="valor" rows="6" aria-label="Resposta">${escapar(d.prefill ?? "")}</textarea>`,
  };
  const detalhe = typeof d.message === "string" ? `<div class="muted md">${markdown(d.message)}</div>` : "";
  const campo = campos[String(d.method)];
  // Só os 4 métodos chegam (P1 §2.1); outro, o Auditor só pode cancelar.
  const corpo = campo
    ? campo()
    : `<p class="muted">A Fabriquinha não sabe responder a este pedido (${escapar(d.method)}); cancele para o agente seguir.</p>`;
  const select = d.method === "select";
  // No select de escolha única o clique já responde: Responder só vale para «Outros», escondido até clicá-lo.
  const unica = select && !d.multiSelect;
  const escondido = unica ? " hidden data-responder-outros" : "";
  const responder =
    !campo || (unica && !d.pergunta) ? "" : `<button class="btn btn-primario"${escondido}>Responder</button>`;
  return (
    `<form class="dialogo-ext" data-dialogo="${escapar(d.id)}" data-metodo="${escapar(d.method)}"${select && d.multiSelect ? " data-multipla" : ""}>` +
    `<span class="rotulo">O agente pergunta</span><div>${markdownEmLinha(String(d.title))}</div>${detalhe}${corpo}` +
    `<div class="botoes"><button type="button" class="btn" data-cancelar>Cancelar</button>${responder}</div></form>`
  );
}

/** O corpo de `POST /api/sessoes/:sessao/dialogos/:id` para o valor escolhido no formulário do diálogo. */
export const respostaDoDialogo = (metodo: string, valor: string): { valor: string } | { confirmado: boolean } =>
  metodo === "confirm" ? { confirmado: valor === "sim" } : { valor };

const fim = (texto: string, botoes = ""): string =>
  `<div class="fim">${texto}${botoes && '<div class="botoes">' + botoes + "</div>"}</div>`;

/**
 * A área de envio (F7 §4.4, item 3), conforme o estado: rodando, redirecionar ou enfileirar e abortar; diálogo, o
 * formulário dele; conversa, enviar; na falha e no gate, o caminho para a página da demanda; terminada, só o aviso.
 */
export type Envio = { html: string } | { placeholder: string; linha: string };

export function envio(c: Cabecalho, modo: ModoEnvio): Envio {
  const { sessao } = c;
  const paginaDaDemanda = (aviso: string): Envio => ({
    html: fim(aviso, `<a class="btn btn-primario" href="${caminhoDaPaginaDaDemanda(c.demanda)}">Abrir a demanda</a>`),
  });
  const [pendente] = sessao.dialogos;
  if (pendente) return { html: dialogo(pendente) };
  if (sessao.estado === "terminada") {
    return {
      html: fim(
        "Sessão terminada; a conversa fica só para leitura.",
        exportar(sessao.sessao, "btn", "Exportar histórico"),
      ),
    };
  }
  if (sessao.pendencia?.tipo === "item_bloqueado") {
    return paginaDaDemanda("O ticket falhou; reabra-o na página da demanda, com a instrução para a próxima tentativa.");
  }
  if (sessao.pendencia?.tipo === "gate_humano") {
    return paginaDaDemanda(`${escapar(sessao.pendencia.motivo)}; decida na página da demanda.`);
  }
  const rodando = sessao.estado === "rodando";
  const segmento = rodando
    ? '<div class="segmento" role="group" aria-label="Como enviar">' +
      `<button type="button" data-modo="steer" aria-pressed="${String(modo === "steer")}" title="Interrompe e redireciona agora">Redirecionar</button>` +
      `<button type="button" data-modo="follow_up" aria-pressed="${String(modo === "follow_up")}" title="Entrega quando o agente terminar o passo">Enfileirar</button></div>`
    : "";
  const abortar = rodando ? '<button type="button" class="btn btn-perigo" data-abortar>Abortar</button>' : "";
  return {
    placeholder: rodando ? "Mensagem para o agente enquanto ele trabalha" : "Responda ao agente",
    linha: `${segmento}${DICA}<div class="direita">${abortar}<button class="btn btn-primario">Enviar</button></div>`,
  };
}
