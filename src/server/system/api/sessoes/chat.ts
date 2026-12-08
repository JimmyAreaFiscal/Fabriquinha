import type { DatabaseSync } from "node:sqlite";
import type { CicloDeVida } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { GestaoDeDemandas } from "../../../../modulos/demandas/publico.ts";
import { classificarRespostaAPergunta, gravarEventoDeInteracao } from "../../../../modulos/interacao/publico.ts";
import { ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";
import { abrirChatDemanda, type ChatDemanda, exportarHistoricoDemanda } from "./consulta_chat.ts";
import { DadosDoChatDemanda, NovaMensagemDoChat, RespostaDoDialogo } from "../contrato/sessoes/chat.ts";
import { SemCorpoEmJson, type Rota } from "../rotas.ts";
import { abrirFluxoSse } from "../sse.ts";

/** O erro da sessão que não é de nenhuma demanda. */
const naoExiste = (sessao: string): ErroDeInexistente =>
  new ErroDeInexistente(`a sessão ${sessao} não existe`, "confira o endereço do chat");

/** A sessão da demanda aberta, ou 404. */
function chatDa(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  sessao: string,
): ChatDemanda {
  const chat = abrirChatDemanda(banco, cicloDeVida, gestaoDeDemandas, sessao);
  if (!chat) throw naoExiste(sessao);
  return chat;
}

export const ROTAS_DO_CHAT: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/sessoes/:sessao",
    resposta: DadosDoChatDemanda,
    tratar: ({ banco, cicloDeVida, demandas, params }) => {
      const chat = chatDa(banco, cicloDeVida, demandas, String(params.sessao));
      return { ...chat.cabecalho, conversa: chat.conversa };
    },
  },
  {
    metodo: "GET",
    caminho: "/api/sessoes/:sessao/eventos",
    fluxoSse: true,
    tratar: ({ banco, cicloDeVida, demandas, params, resposta }) => {
      const chat = chatDa(banco, cicloDeVida, demandas, String(params.sessao));
      abrirFluxoSse(resposta, { type: "chat", ...chat.cabecalho, conversa: chat.conversa }, (escrever) =>
        chat.assinar(escrever),
      );
    },
  },
  {
    metodo: "POST",
    caminho: "/api/sessoes/:sessao/mensagens",
    resposta: SemCorpoEmJson,
    tratar: ({ banco, cicloDeVida, demandas, relogio, params, corpo }) => {
      const { texto, modo } = NovaMensagemDoChat.parse(corpo);
      const sessao = String(params.sessao);
      if (!cicloDeVida.mandar(sessao, texto, modo)) throw naoExiste(sessao);
      const chat = chatDa(banco, cicloDeVida, demandas, sessao);
      gravarEventoDeInteracao(banco, {
        tipo: "mensagem_livre",
        sessao,
        etapa: chat.cabecalho.etapa,
        projeto: chat.cabecalho.sessao.projeto,
        demanda: chat.cabecalho.demanda,
        instante: relogio.agora(),
      });
    },
  },
  {
    metodo: "GET",
    caminho: "/api/sessoes/:sessao/historico.md",
    resposta: SemCorpoEmJson,
    tratar: ({ banco, cicloDeVida, params, resposta }) => {
      const sessao = String(params.sessao);
      const historico = exportarHistoricoDemanda(banco, cicloDeVida, sessao);
      if (!historico) throw naoExiste(sessao);
      resposta
        .writeHead(200, {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="${historico.nome}"`,
        })
        .end(historico.markdown);
    },
  },
  {
    metodo: "POST",
    caminho: "/api/sessoes/:sessao/dialogos/:id",
    resposta: SemCorpoEmJson,
    tratar: ({ banco, cicloDeVida, demandas, relogio, params, corpo }) => {
      const resposta = RespostaDoDialogo.parse(corpo);
      const sessao = String(params.sessao);
      const chat = chatDa(banco, cicloDeVida, demandas, sessao);
      const dialogo = chat.cabecalho.sessao.dialogos.find((pendente) => pendente.id === String(params.id));
      cicloDeVida.responder(sessao, String(params.id), resposta);
      if (dialogo?.pergunta && "value" in resposta) {
        const opcoes = dialogo.options ?? [];
        const recomendada =
          dialogo.recommendedOption === undefined ? null : (opcoes[dialogo.recommendedOption] ?? null);
        let escolhidas = [resposta.value];
        if (dialogo.multiSelect) {
          try {
            const selecao = JSON.parse(resposta.value) as unknown;
            if (Array.isArray(selecao) && selecao.every((opcao): opcao is string => typeof opcao === "string")) {
              escolhidas = selecao;
            }
          } catch {
            escolhidas = [resposta.value];
          }
        }
        gravarEventoDeInteracao(banco, {
          tipo: "resposta_a_pergunta",
          sessao,
          etapa: chat.cabecalho.etapa,
          projeto: chat.cabecalho.sessao.projeto,
          demanda: chat.cabecalho.demanda,
          instante: relogio.agora(),
          pergunta: dialogo.title ?? "",
          recomendada,
          tipoDeResposta: classificarRespostaAPergunta({ opcoes, recomendada, escolhidas }),
        });
      }
    },
  },
  {
    metodo: "POST",
    caminho: "/api/sessoes/:sessao/abortar",
    resposta: SemCorpoEmJson,
    tratar: ({ cicloDeVida, params }) => {
      const sessao = String(params.sessao);
      if (!cicloDeVida.abortar(sessao)) throw naoExiste(sessao);
    },
  },
];
