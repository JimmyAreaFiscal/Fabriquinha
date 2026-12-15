import type { DatabaseSync } from "node:sqlite";
import type { CicloDeVida } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { GestaoDeDemandas } from "../../../../modulos/demandas/publico.ts";
import { classificarRespostaAPergunta, gravarEventoDeInteracao } from "../../../../modulos/interacao/publico.ts";
import { montarSessoesDeAgente } from "../../../../modulos/sessoes/publico.ts";
import { z } from "zod";
import { encontrado, ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import {
  abrirChatDaPersona,
  abrirChatDemanda,
  type ChatDaPersona,
  type ChatDemanda,
  exportarHistoricoDaPersona,
  exportarHistoricoDemanda,
  lerSessaoParaMedicao,
} from "./consulta_chat.ts";
import { DadosDoChat, NovaMensagemDoChat, RespostaDoDialogo } from "../contrato/sessoes/chat.ts";
import { SemCorpoEmJson, type Rota } from "../rotas.ts";
import { abrirFluxoSse } from "../sse.ts";

/** O erro da sessão que não é de nenhuma demanda. */
const naoExiste = (sessao: string): ErroDeInexistente =>
  new ErroDeInexistente(`a sessão ${sessao} não existe`, "confira o endereço do chat");

/** O erro do diálogo que já foi respondido ou nunca existiu na sessão: 404, sem dizer que a sessão não existe. */
const dialogoNaoPendente = (sessao: string, idDoDialogo: string): ErroDeInexistente =>
  new ErroDeInexistente(`o diálogo ${idDoDialogo} não está pendente na sessão ${sessao}`, "atualize o chat");

/** A sessão da demanda ou da conversa com a persona aberta, ou 404. */
function chatDa(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  sessao: string,
): ChatDemanda | ChatDaPersona {
  const chat =
    abrirChatDemanda(banco, cicloDeVida, gestaoDeDemandas, sessao) ?? abrirChatDaPersona(banco, cicloDeVida, sessao);
  if (!chat) throw naoExiste(sessao);
  return chat;
}

/** O pi vivo da conversa com a persona: a execução e os diálogos pendentes; a conversa que terminou é só leitura. */
function conversaVivaDaPersona(banco: DatabaseSync, sessao: string) {
  const sessoes = montarSessoesDeAgente({ banco });
  const { situacao } = encontrado(
    sessoes.conversaComPersona(sessao),
    `a sessão ${sessao} não existe`,
    "confira o endereço do chat",
  );
  if (!situacao)
    throw new ErroDeRegra("a conversa terminou e não aceita mais ações", "abra outra conversa pela página da persona");
  return { sessoes, execucao: String(situacao.execucao), dialogos: situacao.dialogos };
}

/** A medição nunca quebra nem atrasa a ação do chat: a falha vai só para o log do serviço. */
function executarMedicaoSemPropagarFalha<T>(tipoDoEvento: string, medicao: () => T): T | undefined {
  try {
    return medicao();
  } catch (erro) {
    console.error(`falha ao medir o evento ${tipoDoEvento} da interação do Auditor`, erro);
    return undefined;
  }
}

/** As opções que o Auditor marcou: a lista do JSON na pergunta de múltipla escolha, ou o próprio valor. */
function opcoesEscolhidas(valor: string, multiSelect: boolean | undefined): string[] {
  if (!multiSelect) return [valor];
  try {
    return z.array(z.string()).parse(JSON.parse(valor));
  } catch {
    return [valor];
  }
}

export const ROTAS_DO_CHAT: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/sessoes/:sessao",
    resposta: DadosDoChat,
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
    tratar: ({ banco, cicloDeVida, relogio, params, corpo }) => {
      const { texto, modo } = NovaMensagemDoChat.parse(corpo);
      const sessao = String(params.sessao);
      if (!cicloDeVida.mandar(sessao, texto, modo)) {
        const { sessoes, execucao } = conversaVivaDaPersona(banco, sessao);
        sessoes.mandar(execucao, { type: modo, message: texto });
        return;
      }
      executarMedicaoSemPropagarFalha("mensagem_livre", () => {
        const medicao = encontrado(
          lerSessaoParaMedicao(banco, cicloDeVida, sessao, relogio),
          `a sessão ${sessao} não existe`,
          "confira o endereço do chat",
        );
        gravarEventoDeInteracao(banco, {
          tipo: "mensagem_livre",
          sessao,
          etapa: medicao.etapa,
          projeto: medicao.projeto,
          demanda: medicao.demanda,
          instante: relogio.agora(),
        });
      });
    },
  },
  {
    metodo: "GET",
    caminho: "/api/sessoes/:sessao/historico.md",
    resposta: SemCorpoEmJson,
    tratar: ({ banco, cicloDeVida, params, resposta }) => {
      const sessao = String(params.sessao);
      const historico =
        exportarHistoricoDemanda(banco, cicloDeVida, sessao) ?? exportarHistoricoDaPersona(banco, sessao);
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
    tratar: ({ banco, cicloDeVida, relogio, params, corpo }) => {
      const resposta = RespostaDoDialogo.parse(corpo);
      const sessao = String(params.sessao);
      const idDoDialogo = String(params.id);
      const medicao = executarMedicaoSemPropagarFalha("resposta_a_pergunta", () =>
        lerSessaoParaMedicao(banco, cicloDeVida, sessao, relogio),
      );
      const dialogo = medicao?.dialogos.find((pendente) => pendente.id === idDoDialogo);
      if (medicao && !dialogo) throw dialogoNaoPendente(sessao, idDoDialogo);
      if (!cicloDeVida.responder(sessao, idDoDialogo, resposta)) {
        const { sessoes, execucao, dialogos } = conversaVivaDaPersona(banco, sessao);
        if (!dialogos.some((pendente) => pendente.id === idDoDialogo)) throw dialogoNaoPendente(sessao, idDoDialogo);
        sessoes.responder(execucao, idDoDialogo, resposta);
        return;
      }
      if (!medicao || !dialogo?.pergunta || !("value" in resposta)) return;
      const { etapa, projeto, demanda } = medicao;
      const valor = resposta.value;
      executarMedicaoSemPropagarFalha("resposta_a_pergunta", () => {
        const opcoes = dialogo.options ?? [];
        const recomendada =
          dialogo.recommendedOption === undefined ? null : (opcoes[dialogo.recommendedOption] ?? null);
        gravarEventoDeInteracao(banco, {
          tipo: "resposta_a_pergunta",
          sessao,
          etapa,
          projeto,
          demanda,
          instante: relogio.agora(),
          pergunta: dialogo.title ?? "",
          recomendada,
          tipoDeResposta: classificarRespostaAPergunta({
            opcoes,
            recomendada,
            escolhidas: opcoesEscolhidas(valor, dialogo.multiSelect),
          }),
        });
      });
    },
  },
  {
    metodo: "POST",
    caminho: "/api/sessoes/:sessao/abortar",
    resposta: SemCorpoEmJson,
    tratar: ({ banco, cicloDeVida, params }) => {
      const sessao = String(params.sessao);
      if (cicloDeVida.abortar(sessao)) return;
      const { sessoes, execucao } = conversaVivaDaPersona(banco, sessao);
      sessoes.abortar(execucao);
    },
  },
  {
    metodo: "POST",
    caminho: "/api/sessoes/:sessao/encerrar",
    resposta: SemCorpoEmJson,
    tratar: async ({ banco, params }) => {
      const { sessoes, execucao } = conversaVivaDaPersona(banco, String(params.sessao));
      await sessoes.encerrar(execucao);
    },
  },
];
