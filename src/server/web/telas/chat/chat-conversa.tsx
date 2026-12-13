import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  MessagePrimitive,
  type TextMessagePartProps,
  type ThreadMessageLike,
  ThreadPrimitive,
  useAuiEvent,
  useAuiState,
  useExternalStoreRuntime,
  useThreadViewport,
} from "@assistant-ui/react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { markdown } from "../../apresentacao/markdown.ts";
import { gruposDaMensagem, type ParteDaMensagem, type PassoDaAtividade, resumoDaAtividade } from "./chat-atividade.ts";
import { comCursor, corpoDaFerramenta, type Envio } from "./chat.ts";

interface PropsDaConversa {
  mensagens: readonly ThreadMessageLike[];
  envio: Envio;
  /** Envia o texto do compositor; se falhar, o texto volta ao campo. */
  aoEnviar: (texto: string) => Promise<void>;
  /** Chamado quando o Auditor tenta enviar o campo vazio ou só com espaços; sem ele, o envio vazio segue calado. */
  aoVazio?: () => void;
}

const html = (h: string) => ({ __html: h });

const useNoFluxo = () =>
  useAuiState((estadoDoAssistente) => estadoDoAssistente.message.metadata.custom.emFluxo === true);

function TextoDoAgente({ texto, comOCursor }: Readonly<{ texto: string; comOCursor: boolean }>) {
  return (
    <div
      className="texto-do-agente md"
      dangerouslySetInnerHTML={html(comOCursor ? comCursor(markdown(texto)) : markdown(texto))}
    />
  );
}

/** O raciocínio numa linha, que abre o texto inteiro. */
function Raciocinio({ texto }: Readonly<{ texto: string }>) {
  return (
    <details className="pensando">
      <summary>
        <span className="nome-f">pensou</span>
        <span className="args">{texto}</span>
      </summary>
    </details>
  );
}

/** O `open` dos `<details>` fica com o navegador: o que chega troca só o conteúdo. */
function Atividade({ passos, emFluxo }: Readonly<{ passos: readonly PassoDaAtividade[]; emFluxo: boolean }>) {
  const { texto, comErro } = resumoDaAtividade(passos, emFluxo);
  return (
    <details className="atividade">
      <summary>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="m8 9 3 3-3 3M13 15h3" />
          <rect x="3" y="4" width="18" height="16" rx="2" />
        </svg>
        <span>{texto}</span>
        {comErro > 0 && <span className="erros-da-atividade">· {comErro} com erro</span>}
        <svg
          className="seta-da-atividade"
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          aria-hidden
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </summary>
      <div className="passos-da-atividade">
        {passos.map((passo, posicao) =>
          passo.tipo === "raciocinio" ? (
            <Raciocinio key={`raciocinio-${String(posicao)}`} texto={passo.texto} />
          ) : (
            <details
              key={String(passo.chamada.id)}
              className="ferramenta"
              data-chamada={passo.chamada.id}
              dangerouslySetInnerHTML={html(corpoDaFerramenta(passo.chamada, passo.resultado))}
            />
          ),
        )}
      </div>
    </details>
  );
}

const TextoDoAuditor = ({ text }: TextMessagePartProps) => (
  <div className="balao md" dangerouslySetInnerHTML={html(markdown(text))} />
);

const PARTES_DO_AUDITOR = { Text: TextoDoAuditor };

const DoAuditor = () => (
  <MessagePrimitive.Root className="msg voce">
    <MessagePrimitive.Parts components={PARTES_DO_AUDITOR} />
  </MessagePrimitive.Root>
);

/** A mensagem do agente: o texto corrido e, entre os textos, cada atividade recolhida numa linha. */
function DoAgente() {
  const partes = useAuiState((estadoDoAssistente) => estadoDoAssistente.message.content) as readonly ParteDaMensagem[];
  const noFluxo = useNoFluxo();
  const grupos = gruposDaMensagem(partes);
  return (
    <MessagePrimitive.Root className={noFluxo ? "msg agente fluxo" : "msg agente"}>
      {grupos.map((grupoDaMensagem, posicao) => {
        const ultimoNoFluxo = noFluxo && posicao === grupos.length - 1;
        return grupoDaMensagem.tipo === "texto" ? (
          <TextoDoAgente key={grupoDaMensagem.chave} texto={grupoDaMensagem.texto} comOCursor={ultimoNoFluxo} />
        ) : (
          <Atividade key={grupoDaMensagem.chave} passos={grupoDaMensagem.passos} emFluxo={ultimoNoFluxo} />
        );
      })}
    </MessagePrimitive.Root>
  );
}

function DoSistema() {
  const h = useAuiState((s) => String(s.message.metadata.custom.html));
  return <MessagePrimitive.Root dangerouslySetInnerHTML={html(h)} />;
}

/** O envio do Auditor leva a lista ao fim, para ele ver a própria mensagem e o que vier depois. */
function RolarAoEnviar() {
  const rolar = useThreadViewport((v) => v.scrollToBottom);
  useAuiEvent("composer.send", () => {
    rolar();
  });
  return null;
}

const PAPEIS = { user: DoAuditor, assistant: DoAgente, system: DoSistema };

function DaMensagem({ papel }: Readonly<{ papel: keyof typeof PAPEIS }>) {
  const Mensagem = PAPEIS[papel];
  return <Mensagem />;
}

function Conversa({ mensagens, envio, aoEnviar, aoVazio }: Readonly<PropsDaConversa>) {
  // ponytail: sem `isRunning`: o assistant-ui bloqueia o Enter enquanto roda, e o Auditor redireciona o agente rodando.
  const runtime = useExternalStoreRuntime({
    messages: mensagens,
    convertMessage: (m: ThreadMessageLike) => m,
    onNew: async ({ content }) => {
      const texto = content
        .flatMap((p) => (p.type === "text" ? [p.text] : []))
        .join("\n")
        .trim();
      try {
        await aoEnviar(texto);
      } catch {
        runtime.thread.composer.setText(texto);
      }
    },
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root className="coluna-conversa">
        <ThreadPrimitive.Viewport className="conversa" data-conversa aria-live="polite">
          <ThreadPrimitive.Messages>{({ message }) => <DaMensagem papel={message.role} />}</ThreadPrimitive.Messages>
          <RolarAoEnviar />
        </ThreadPrimitive.Viewport>
        <div className="area-envio">
          {"html" in envio ? (
            <div className="envio-fixo" dangerouslySetInnerHTML={html(envio.html)} />
          ) : (
            <ComposerPrimitive.Root
              className="caixa-de-mensagem"
              data-envio
              onSubmit={() => {
                if (aoVazio && !runtime.thread.composer.getState().text.trim()) aoVazio();
              }}
              onKeyDown={(e) => {
                if (aoVazio && e.key === "Enter" && !e.shiftKey && !runtime.thread.composer.getState().text.trim())
                  aoVazio();
              }}
            >
              <ComposerPrimitive.Input name="texto" rows={2} aria-label="Mensagem" placeholder={envio.placeholder} />
              <div className="linha-1" dangerouslySetInnerHTML={html(envio.linha)} />
            </ComposerPrimitive.Root>
          )}
        </div>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

const raizes = new WeakMap<Element, Root>();

/** Desenha (ou redesenha) a conversa em `alvo`, já no DOM ao voltar; o React só troca o que mudou. */
export function desenharConversa(alvo: Element, props: PropsDaConversa): void {
  let raiz = raizes.get(alvo);
  if (!raiz) {
    raiz = createRoot(alvo);
    raizes.set(alvo, raiz);
  }
  const conversa = <Conversa {...props} />;
  flushSync(() => {
    raiz.render(conversa);
  });
}

/** Desmonta a conversa ao sair da página. */
export function desmontarConversa(alvo: Element): void {
  raizes.get(alvo)?.unmount();
  raizes.delete(alvo);
}
