import type { ThreadMessageLike } from "@assistant-ui/react";
import type { DadosDoChatDaPersona, DadosDoChatDemanda } from "../../../system/api/contrato/sessoes/chat.ts";
import { markdown, markdownEmLinha } from "../../apresentacao/markdown.ts";
import { duracao, escapar, nomeDoModelo, plural } from "../../apresentacao/render.ts";

export type Dados = DadosDoChatDemanda | DadosDoChatDaPersona;
export type CabecalhoDaDemanda = Omit<DadosDoChatDemanda, "conversa">;
type CabecalhoDaPersona = Omit<DadosDoChatDaPersona, "conversa">;
export type Cabecalho = CabecalhoDaDemanda | CabecalhoDaPersona;
/** @testes tipo que o teste usa para montar a conversa */
export type Entrada = Dados["conversa"][number];
export type Dialogo = Dados["sessao"]["dialogos"][number];
type ExecucaoDoChat = Dados["execucoes"][number];

export const caminhoDaPaginaDaDemanda = (id: string): string => `/demandas/${encodeURIComponent(id)}`;

/** O começo do uuid da execução. */
export const rotuloDaExecucao = (id: string): string => `E-${id.slice(0, 8)}`;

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

const blocos = (mensagemDoPi: MensagemPi): Bloco[] =>
  typeof mensagemDoPi.content === "string"
    ? [{ type: "text", text: mensagemDoPi.content }]
    : (mensagemDoPi.content ?? []);

const textoDe = (mensagemDoPi: MensagemPi): string =>
  blocos(mensagemDoPi)
    .filter((b) => b.type === "text")
    .map((b) => String(b.text))
    .join("\n");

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

const sistema = (html: string): string => `<div class="sistema"><span>${html}</span></div>`;

/** As linhas do sistema de uma execução: quando começou e, se já terminou, como terminou e quanto durou. */
export function linhasDaExecucao(e: ExecucaoDoChat): (Item & { em: string })[] {
  const n = rotuloDaExecucao(e.id);
  const inicio = { chave: `inicio-${n}`, em: e.inicio, html: sistema(`Execução ${n} iniciada`) };
  if (e.fim == null) return [inicio];
  const porque = e.motivo === undefined ? "" : `: ${escapar(e.motivo)}`;
  const tempo = duracao(Date.parse(e.fim) - Date.parse(e.inicio));
  const fim = e.falha ? `Execução ${n} falhou${porque}` : `Execução ${n} encerrada · ${tempo}`;
  return [inicio, { chave: `fim-${n}`, em: e.fim, html: sistema(fim) }];
}

const esperaOTicketFalho = ({ pendencia }: Cabecalho["sessao"]): boolean =>
  pendencia?.tipo === "item_bloqueado" || pendencia?.tipo === "retomada_automatica";

/**
 * O erro da falha em destaque no fim da conversa (F7 §4.4, item 3): a última execução, o erro do ticket (C8) e o que
 * ficou. Nada fora da falha.
 */
export function erroDaFalha(c: Cabecalho): Item[] {
  const { sessao } = c;
  if (c.origem === "persona" || !esperaOTicketFalho(sessao)) return [];
  const e = rotuloDaExecucao(sessao.execucao);
  const { erro, ticket } = c;
  return [
    {
      chave: `falha-${e}`,
      html: `<div class="erro-bloco" role="alert"><strong>Execução ${e} falhou:</strong> ${escapar(String(erro).replace(/\.$/, ""))}. O ticket ${ticket} ficou <strong>falhou</strong>; o trabalho na worktree foi mantido.</div>`,
    },
  ];
}

/** A pergunta do diálogo aberto pelo agente, no texto da conversa: o título e, se houver, a explicação. */
export const linhaDoDialogo = (dialogoPendente: Dialogo): Item => ({
  chave: `dialogo-${String(dialogoPendente.id)}`,
  html:
    `<div class="pergunta-do-agente"><p class="pergunta-do-agente-titulo">${markdownEmLinha(String(dialogoPendente.title))}</p>` +
    `${typeof dialogoPendente.message === "string" ? `<div class="md">${markdown(dialogoPendente.message)}</div>` : ""}</div>`,
});

const ICONE_DO_PROMPT =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';

/** A primeira linha com texto do prompt, sem as marcas de título do Markdown. */
const primeiraLinha = (texto: string): string =>
  texto
    .split("\n")
    .map((linha) => linha.replace(/^#+\s*/, "").trim())
    .find(Boolean) ?? "";

/** O prompt que a Fabriquinha montou (F4 §6.3), recolhido num balão à direita que abre o texto inteiro. */
/** @testes função pura da tela, testada sem montar o DOM */
export const promptDaFabriquinha = (chave: string, texto: string): Item => ({
  chave: `prompt-${chave}`,
  html:
    `<details class="prompt-da-fabriquinha"><summary>${ICONE_DO_PROMPT}<span class="prompt-da-fabriquinha-rotulo">` +
    `<span class="prompt-da-fabriquinha-titulo">Prompt da Fabriquinha</span>` +
    `<span class="prompt-da-fabriquinha-resumo">${escapar(primeiraLinha(texto))}</span></span></summary>` +
    `<div class="md">${markdown(texto)}</div></details>`,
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
/** @testes função pura da tela, testada sem montar o DOM */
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

const partesDaMensagem = (mensagemDaThread: ThreadMessageLike): readonly Parte[] =>
  typeof mensagemDaThread.content === "string"
    ? [{ type: "text", text: mensagemDaThread.content }]
    : mensagemDaThread.content;

/**
 * As mensagens do agente seguidas numa só, com o id da primeira: as chamadas de ferramenta de várias voltas do pi ficam
 * juntas e a tela as resume numa linha. A marca de fluxo, quando a última a traz, vale para a mensagem junta.
 */
export function juntarMensagensDoAgente(mensagens: readonly ThreadMessageLike[]): ThreadMessageLike[] {
  const juntas: ThreadMessageLike[] = [];
  for (const atual of mensagens) {
    const anterior = juntas.at(-1);
    if (anterior?.role !== "assistant" || atual.role !== "assistant") {
      juntas.push(atual);
      continue;
    }
    juntas[juntas.length - 1] = {
      ...anterior,
      content: [...partesDaMensagem(anterior), ...partesDaMensagem(atual)],
      ...(atual.metadata && { metadata: atual.metadata }),
    };
  }
  return juntas;
}

/** A chave de uma mensagem: o papel e o instante dela no pi, que o JSONL e o `message_end` repetem. */
export const chaveDa = (mensagemDoPi: MensagemPi): string =>
  `${String(mensagemDoPi.role)}-${String(mensagemDoPi.timestamp)}`;

/** O prompt montado pela Fabriquinha como balão recolhido; a mensagem do pi, como o assistant-ui a desenha. */
export const mensagemDaConversa = (
  mensagemDoPi: MensagemPi,
  fabriquinha: boolean | undefined,
  resultados?: ReadonlyMap<string, MensagemPi>,
): ThreadMessageLike[] =>
  fabriquinha
    ? [doSistema(promptDaFabriquinha(chaveDa(mensagemDoPi), textoDe(mensagemDoPi)))]
    : mensagem(mensagemDoPi, resultados);

/**
 * A conversa inteira (F7 §4.4, item 2): o prompt da Fabriquinha recolhido, as mensagens do JSONL e as linhas das
 * execuções, por instante, com as do agente seguidas juntas, e no fim o erro da falha e as perguntas abertas.
 */
export function conversa(c: Cabecalho, entradas: readonly Entrada[]): ThreadMessageLike[] {
  const mensagens = entradas.flatMap((e) =>
    e.type === "message" ? [{ em: String(e.timestamp), m: e.message as MensagemPi, fabriquinha: e.fabriquinha }] : [],
  );
  const resultados = new Map(
    mensagens
      .filter(({ m: mensagemDoPi }) => mensagemDoPi.role === "toolResult")
      .map(({ m: mensagemDoPi }) => [String(mensagemDoPi.toolCallId), mensagemDoPi] as const),
  );
  const itens = [
    ...mensagens.map(({ em, m: mensagemDoPi, fabriquinha }) => ({
      em,
      lista: mensagemDaConversa(mensagemDoPi, fabriquinha, resultados),
    })),
    ...c.execucoes
      .flatMap(linhasDaExecucao)
      .map((linhaDaExecucao) => ({ em: linhaDaExecucao.em, lista: [doSistema(linhaDaExecucao)] })),
  ].toSorted((a, b) => a.em.localeCompare(b.em));
  return juntarMensagensDoAgente([
    ...itens.flatMap(({ lista }) => lista),
    ...erroDaFalha(c).map(doSistema),
    ...c.sessao.dialogos.map(linhaDoDialogo).map(doSistema),
  ]);
}

/** A mensagem do agente chegando em fluxo, marcada em `metadata.custom.emFluxo`: o componente põe o cursor no fim. */
export const emFluxo = (texto: string, raciocinio: string): ThreadMessageLike => ({
  id: "fluxo",
  role: "assistant",
  content: [
    ...(raciocinio ? [{ type: "reasoning" as const, text: raciocinio }] : []),
    { type: "text" as const, text: texto },
  ],
  metadata: { custom: { emFluxo: true } },
});

/** O Markdown do texto com o cursor piscando no fim, dentro do último parágrafo. */
export function comCursor(html: string): string {
  return html.endsWith("</p>\n")
    ? `${html.slice(0, -"</p>\n".length)}<span class="cursor"></span></p>`
    : `${html}<span class="cursor"></span>`;
}

export type ModoEnvio = "steer" | "follow_up";

const DICA_DO_MODO: Record<ModoEnvio, string> = {
  steer: "Interrompe e redireciona agora",
  follow_up: "Entrega quando o agente terminar o passo",
};

const dicaDeTecla = (texto: string): string => (texto ? `<span class="dica-tecla">${texto}</span>` : "");

const BOTAO_DE_ENVIAR = (rotulo: string, dica: string): string =>
  `<button class="botao-redondo botao-de-enviar" aria-label="${rotulo}" title="${dica}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>`;

const BOTAO_DE_ABORTAR =
  '<button type="button" class="botao-redondo botao-de-abortar" data-abortar aria-label="Abortar o agente" title="Abortar o agente"><span aria-hidden="true"></span></button>';

const numeroDaOpcao = (posicao: number): string => `<span class="opcao-numero">${String(posicao + 1)}</span>`;

/** O rótulo da opção com a descrição embaixo, se houver, e o selo da recomendada. */
function textoDaOpcao(rotulo: string, descricao: string | undefined, recomendada: boolean): string {
  const textoDaDescricao = descricao ? `<span class="opcao-descricao">${escapar(descricao)}</span>` : "";
  const selo = recomendada ? '<span class="opcao-recomendada">Recomendada</span>' : "";
  return `<span class="opcao-texto"><span class="opcao-rotulo">${escapar(rotulo)}</span>${textoDaDescricao}</span>${selo}`;
}

/** Os itens numerados do `select`, sem nada pré-marcado: botões de um clique ou, na múltipla escolha, caixas. */
function opcoesDoSelect(dialogo: Dialogo): string {
  const descricoes = (dialogo.descricoes ?? []) as (string | undefined)[];
  const opcoes = ((dialogo.options ?? []) as string[]).map((rotulo, posicao) => {
    const conteudo = `${numeroDaOpcao(posicao)}${textoDaOpcao(rotulo, descricoes[posicao], posicao === dialogo.recommendedOption)}`;
    return dialogo.multiSelect
      ? `<label class="opcao"><input type="checkbox" name="opcao" value="${escapar(rotulo)}">${conteudo}</label>`
      : `<button type="button" class="opcao" data-opcao="${escapar(rotulo)}">${conteudo}</button>`;
  });
  return `<div class="opcoes" role="group" aria-label="Opções">${opcoes.join("")}</div>`;
}

/** O Sim e o Não do `confirm`, com o Sim marcado. */
const OPCOES_DO_CONFIRM =
  '<div class="opcoes" role="radiogroup" aria-label="Opções">' +
  `<label class="opcao"><input type="radio" name="valor" value="sim" checked>${numeroDaOpcao(0)}${textoDaOpcao("Sim", undefined, false)}</label>` +
  `<label class="opcao"><input type="radio" name="valor" value="nao">${numeroDaOpcao(1)}${textoDaOpcao("Não", undefined, false)}</label></div>`;

/** O campo da caixa do diálogo, conforme o método: a outra resposta da `perguntar`, o texto ou a área de texto. */
function campoDoDialogo(dialogo: Dialogo): string {
  if (dialogo.method === "select") {
    const obrigatorio = dialogo.multiSelect ? "" : " required";
    return dialogo.pergunta
      ? `<textarea name="outro" rows="2" aria-label="Outros" placeholder="Ou escreva outra resposta…"${obrigatorio}></textarea>`
      : "";
  }
  if (dialogo.method === "input")
    return `<input name="valor" aria-label="Resposta" placeholder="${escapar(dialogo.placeholder ?? "")}" autocomplete="off">`;
  if (dialogo.method === "editor")
    return `<textarea name="valor" rows="6" aria-label="Resposta">${escapar(dialogo.prefill ?? "")}</textarea>`;
  if (dialogo.method === "confirm") return "";
  return `<p class="muted">A Fabriquinha não sabe responder a este pedido (${escapar(dialogo.method)}); cancele para o agente seguir.</p>`;
}

const METODOS_CONHECIDOS = new Set(["select", "confirm", "input", "editor"]);

/**
 * O pedido do agente (F4 §5.4) como a caixa de mensagem: as opções numeradas logo acima e, na caixa, o campo do método,
 * Cancelar e Responder. No `select` de escolha única o clique já responde, e Responder só vale para a outra resposta.
 */
function dialogo(dialogoPendente: Dialogo): string {
  const select = dialogoPendente.method === "select";
  const opcoes = select
    ? opcoesDoSelect(dialogoPendente)
    : dialogoPendente.method === "confirm"
      ? OPCOES_DO_CONFIRM
      : "";
  const soCliques = select && !dialogoPendente.multiSelect && !dialogoPendente.pergunta;
  const responder =
    METODOS_CONHECIDOS.has(String(dialogoPendente.method)) && !soCliques
      ? BOTAO_DE_ENVIAR("Responder", "Responder")
      : "";
  const dica = select
    ? dialogoPendente.pergunta
      ? "Escolha uma opção ou escreva outra resposta"
      : "Escolha uma das opções"
    : "";
  return (
    `<form class="dialogo-ext" data-dialogo="${escapar(dialogoPendente.id)}" data-metodo="${escapar(dialogoPendente.method)}"${select && dialogoPendente.multiSelect ? " data-multipla" : ""}>` +
    `${opcoes}<div class="caixa-de-mensagem">${campoDoDialogo(dialogoPendente)}<div class="linha-1">${dicaDeTecla(dica)}` +
    `<button type="button" class="btn btn-fantasma btn-pequeno" data-cancelar>Cancelar</button>${responder}</div></div></form>`
  );
}

/** O corpo de `POST /api/sessoes/:sessao/dialogos/:id` para o valor escolhido no formulário do diálogo. */
export const respostaDoDialogo = (
  metodo: string,
  valorRespondido: string,
): { valor: string } | { confirmado: boolean } =>
  metodo === "confirm" ? { confirmado: valorRespondido === "sim" } : { valor: valorRespondido };

/** O `valor` do `select`: a outra resposta na escolha única, o JSON da lista (marcadas, depois a outra) na múltipla; `undefined` sem escolha. */
export function valorDoSelect(multipla: boolean, marcadas: readonly string[], outro: string): string | undefined {
  const texto = outro.trim();
  if (!multipla) return texto || undefined;
  const escolhidas = texto ? [...marcadas, texto] : [...marcadas];
  return escolhidas.length > 0 ? JSON.stringify(escolhidas) : undefined;
}

const avisoDaSessao = (texto: string): string => `<p class="aviso-da-sessao">${texto}</p>`;

/**
 * A área de envio (F7 §4.4, item 3), conforme o estado: rodando, redirecionar ou enfileirar e abortar; diálogo, o
 * formulário dele; conversa, enviar; na falha e no gate, o aviso de decidir na página da demanda; terminada, só leitura.
 */
export type Envio = { html: string } | { placeholder: string; linha: string };

export function envio(c: Cabecalho, modo: ModoEnvio): Envio {
  const { sessao } = c;
  const [pendente] = sessao.dialogos;
  if (pendente) return { html: dialogo(pendente) };
  if (sessao.estado === "terminada")
    return { html: avisoDaSessao("Sessão terminada. A conversa fica só para leitura.") };
  if (esperaOTicketFalho(sessao)) {
    return {
      html: avisoDaSessao("O ticket falhou; reabra-o na página da demanda, com a instrução para a próxima tentativa."),
    };
  }
  if (sessao.pendencia?.tipo === "gate_humano") {
    return { html: avisoDaSessao(`${escapar(sessao.pendencia.motivo)}; decida na página da demanda.`) };
  }
  const enviar = BOTAO_DE_ENVIAR("Enviar", "Enviar (Enter)");
  if (sessao.estado !== "rodando") {
    return {
      placeholder: "Responda ao agente",
      linha: `${dicaDeTecla("Enter envia · Shift+Enter quebra linha")}${enviar}`,
    };
  }
  const botaoDoModo = (modoDoBotao: ModoEnvio, rotulo: string) =>
    `<button type="button" data-modo="${modoDoBotao}" aria-pressed="${String(modo === modoDoBotao)}" title="${DICA_DO_MODO[modoDoBotao]}">${rotulo}</button>`;
  return {
    placeholder: "Mensagem para o agente enquanto ele trabalha",
    linha:
      `<div class="segmentado" role="group" aria-label="Como enviar">${botaoDoModo("steer", "Redirecionar")}${botaoDoModo("follow_up", "Enfileirar")}</div>` +
      `${dicaDeTecla(DICA_DO_MODO[modo])}${BOTAO_DE_ABORTAR}${enviar}`,
  };
}
