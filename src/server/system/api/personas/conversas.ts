/**
 * A rota que abre a conversa do usuário com a persona: devolve a sessão nova, que o chat existente mostra. A persona que
 * não existe é 404, sem abrir sessão.
 */
import { ConversaComPersonaAberta } from "../contrato/personas.ts";
import { IdDoCaminho, type Rota } from "../rotas.ts";

export const ROTAS_DAS_CONVERSAS_COM_PERSONAS: Rota[] = [
  {
    metodo: "POST",
    caminho: "/api/personas/:id/conversas",
    operacao: { nome: "persona conversar", descricao: "Abre uma conversa com a persona" },
    tratar: ({ cicloDeVida, params }) => {
      const { sessao_id } = cicloDeVida.conversarComPersona(IdDoCaminho.parse(params.id));
      return { sessao_id };
    },
    resposta: ConversaComPersonaAberta,
  },
];
