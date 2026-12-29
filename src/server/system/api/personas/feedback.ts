/**
 * As rotas do feedback do usuário à persona autora de um artefato da demanda: registrar, trocar o texto, apagar e
 * listar. A persona autora é a que a página da demanda mostra no artefato; o artefato sem persona (anterior à
 * atribuição) é recusado com 400. A regra do texto e da entrada pendente é do subdomínio Memória.
 */
import {
  apagarFeedbackPendente,
  editarFeedbackPendente,
  listarEntradasDaPersona,
  recusarPersonaDeletada,
  registrarFeedbackDaPersona,
} from "../../../../modulos/sessoes/publico.ts";
import { ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";
import type { PaginaDaDemanda } from "../contrato/demanda.ts";
import {
  EdicaoDoFeedbackDaPersona,
  EntradaDaMemoriaDaPersona,
  ListaDeEntradasDaMemoria,
  NovoFeedbackDaPersona,
} from "../contrato/personas.ts";
import { consultarDemanda } from "../demandas/leituras/demanda.ts";
import { ErroHttp } from "../erros.ts";
import { IdDoCaminho, type Rota, SemCorpoEmJson } from "../rotas.ts";
import { responderCorpoInvalidoCom400 } from "./personas.ts";

type TipoDeArtefato = NovoFeedbackDaPersona["artefato_tipo"];

interface ArtefatoDaPagina {
  id: string;
  persona: PaginaDaDemanda["commits"][number]["persona"];
}

const ROTULO_DO_ARTEFATO: Record<TipoDeArtefato, string> = {
  commit: "o commit",
  decisao: "a decisão",
  evidencia: "a evidência",
  resposta: "a resposta automática",
};

function artefatosDaPagina(pagina: PaginaDaDemanda, tipo: TipoDeArtefato): ArtefatoDaPagina[] {
  switch (tipo) {
    case "commit":
      return pagina.commits.map(({ sha, persona }) => ({ id: sha, persona }));
    case "decisao":
      return pagina.decisoes.map(({ ticket, em, persona }) => ({ id: `${ticket}@${em}`, persona }));
    case "evidencia":
      return pagina.evidencias.map(({ tipo: tipoDaEvidencia, em, persona }) => ({
        id: `${tipoDaEvidencia}@${em}`,
        persona,
      }));
    case "resposta":
      return pagina.respostas_automaticas.map(({ execucao, em, persona }) => ({ id: `${execucao}@${em}`, persona }));
  }
}

export const ROTAS_DO_FEEDBACK_DAS_PERSONAS: Rota[] = [
  {
    metodo: "POST",
    caminho: "/api/personas/feedback",
    operacao: {
      nome: "feedback registrar",
      descricao: "Registra feedback à persona autora de um artefato",
      corpo: NovoFeedbackDaPersona,
    },
    tratar: ({ banco, cicloDeVida, demandas, corpo, relogio }) =>
      responderCorpoInvalidoCom400(() => {
        const { demanda_id, artefato_tipo, artefato_id, texto } = NovoFeedbackDaPersona.parse(corpo);
        const nomeDoArtefato = `${ROTULO_DO_ARTEFATO[artefato_tipo]} ${artefato_id}`;
        const artefato = artefatosDaPagina(
          consultarDemanda(banco, cicloDeVida, demandas, demanda_id, relogio),
          artefato_tipo,
        ).find(({ id }) => id === artefato_id);
        if (artefato === undefined) {
          throw new ErroDeInexistente(
            `não existe ${nomeDoArtefato} na demanda ${demanda_id}`,
            "recarregue a página da demanda",
          );
        }
        if (artefato.persona === null) {
          throw new ErroHttp(
            400,
            `${nomeDoArtefato} não tem persona autora (é anterior à atribuição por persona); o feedback só vale para o que uma persona fez`,
          );
        }
        recusarPersonaDeletada(banco, artefato.persona.id);
        return registrarFeedbackDaPersona(banco, {
          persona_id: artefato.persona.id,
          texto,
          demanda_id,
          artefato_tipo,
          artefato_id,
          em: relogio.agora(),
        });
      }),
    resposta: EntradaDaMemoriaDaPersona,
  },
  {
    metodo: "PATCH",
    caminho: "/api/personas/feedback/:id",
    operacao: {
      nome: "feedback editar",
      descricao: "Troca o texto de um feedback pendente",
      corpo: EdicaoDoFeedbackDaPersona,
    },
    tratar: ({ banco, params, corpo }) => {
      responderCorpoInvalidoCom400(() => {
        editarFeedbackPendente(banco, IdDoCaminho.parse(params.id), EdicaoDoFeedbackDaPersona.parse(corpo).texto);
      });
    },
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "DELETE",
    caminho: "/api/personas/feedback/:id",
    operacao: {
      nome: "feedback apagar",
      descricao: "Apaga um feedback pendente",
      confirmacao: ({ params }) => `o feedback ${String(params.id)} será apagado`,
    },
    tratar: ({ banco, params }) => {
      apagarFeedbackPendente(banco, IdDoCaminho.parse(params.id));
    },
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id/feedback",
    operacao: { nome: "persona feedback", descricao: "Feedbacks dados à persona" },
    tratar: ({ banco, params }) =>
      listarEntradasDaPersona(banco, IdDoCaminho.parse(params.id)).filter(({ fonte }) => fonte === "feedback"),
    resposta: ListaDeEntradasDaMemoria,
  },
];
