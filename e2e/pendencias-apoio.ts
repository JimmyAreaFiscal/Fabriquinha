/**
 * Apoio dos e2e das Pendências (CONCEITOS.md §11): um Projeto com uma Pendência de cada fase e de cada erro, com o
 * agendador desligado (o padrão), e a lista esperada na ordem de `desde`. Início, board, Projeto e chat leem este mesmo
 * cenário.
 */
import type { Page } from "@playwright/test";
import type { AgregadoDemanda, TipoPendencia } from "../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { abrirBancoDaFabriquinha } from "../src/server/system/banco_da_fabriquinha.ts";
import { gravarAgregadoPronto } from "../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { projeto } from "./apoio.ts";

/** Uma Pendência esperada: o endereço do item e o tipo. */
export interface PendenciaEsperada {
  item: string;
  tipo: TipoPendencia;
}

/** Na ordem de `desde`, que é a do Início: cada demanda do cenário parou um minuto depois da anterior. */
export const PENDENCIAS_ESPERADAS: readonly PendenciaEsperada[] = [
  { item: "I-301", tipo: "gate_humano" },
  { item: "I-302.T1", tipo: "item_bloqueado" },
  { item: "I-303.R1", tipo: "dialogo_do_agente" },
  { item: "I-304", tipo: "revisao_parada" },
  { item: "I-305", tipo: "acao_externa" },
  { item: "I-306.T1", tipo: "despacho_parado" },
  { item: "I-307", tipo: "gate_humano" },
  { item: "I-308.R1", tipo: "gate_humano" },
];

export type CorDaPendencia = "verde" | "amarela" | "vermelha";

/** O rótulo "<tipo> · <fase>" do cartão do Início e a cor que a fase (ou o erro) dá à Pendência. */
export interface AparenciaEsperada {
  rotulo: string;
  cor: CorDaPendencia;
}

const APARENCIA_POR_ITEM: Readonly<Record<string, AparenciaEsperada>> = {
  "I-301": { rotulo: "Gate · Planejamento", cor: "verde" },
  "I-302.T1": { rotulo: "Bloqueado · Desenvolvimento", cor: "vermelha" },
  "I-303.R1": { rotulo: "Diálogo do agente · Desenvolvimento", cor: "amarela" },
  "I-304": { rotulo: "Revisão parada · Encerramento", cor: "vermelha" },
  "I-305": { rotulo: "Ação externa · Encerramento", cor: "vermelha" },
  "I-306.T1": { rotulo: "Despacho parado · Desenvolvimento", cor: "vermelha" },
  "I-307": { rotulo: "Gate · Demanda", cor: "verde" },
  "I-308.R1": { rotulo: "Gate · Desenvolvimento", cor: "amarela" },
};

/** Verde nos gates da demanda e do planejamento, amarelo no desenvolvimento, vermelho nos erros e no encerramento. */
export function aparenciaDe(item: string): AparenciaEsperada {
  const aparencia = APARENCIA_POR_ITEM[item];
  if (aparencia === undefined) throw new Error(`o cenário das Pendências não tem o item ${item}`);
  return aparencia;
}

/** O token de cor do estilo.css que cada cor da Pendência usa. */
export const TOKEN_DA_COR: Readonly<Record<CorDaPendencia, string>> = {
  verde: "--ok-texto",
  amarela: "--aguarda-texto",
  vermelha: "--perigo",
};

/** O valor do token no tema aplicado, no formato que o navegador devolve para `color` (rgb). */
export const corDoToken = (pagina: Page, token: string): Promise<string> =>
  pagina.evaluate((nome) => {
    const sonda = document.createElement("span");
    sonda.style.color = `var(${nome})`;
    document.body.append(sonda);
    const cor = getComputedStyle(sonda).color;
    sonda.remove();
    return cor;
  }, token);

const instante = (minuto: number): string => `2026-10-11T12:0${String(minuto)}:00.000Z`;

function ticketDe(demanda_id: string, etapa: string, estado: string, minuto: number, rodada_id?: number) {
  return {
    demanda_id,
    ticket_id: 1,
    etapa,
    estado,
    estado_alterado_em: instante(minuto),
    criado_por: { tipo: "fabriquinha" },
    ...(rodada_id !== undefined && { rodada_id }),
  };
}

const rodadaDe = (demanda_id: string, estado: string, minuto: number) => ({
  demanda_id,
  rodada_id: 1,
  titulo: "rodada 1",
  estado,
  estado_alterado_em: instante(minuto),
  e2e: false,
  branch: `fabriquinha/${demanda_id}-1`,
});

function demandaParada(id: string, estado: string, minuto: number, resto: object = {}): AgregadoDemanda {
  return {
    demanda: {
      id,
      projeto: "loja",
      titulo: `Demanda ${id}`,
      tipo: "funcionalidade",
      descricao: "d",
      estado,
      estado_alterado_em: instante(minuto),
      criada_por: { tipo: "externo", ferramenta: "claude", sessao: id },
      enviada: true,
      branch: `fabriquinha/${id}`,
    },
    tickets: [],
    decisoes: [],
    evidencias: [],
    rodadas: [],
    dependencias_rodada: [],
    criterios_citados: [],
    dependencias_ticket: [],
    caminhos_ticket: [],
    arquivos_previstos_rodada: [],
    arquivos_previstos_demanda: [],
    versoes_plano: [],
    problemas: [],
    encerramentos_anteriores: [],
    tentativas: [],
    pull_requests: [],
    ...resto,
  } as unknown as AgregadoDemanda;
}

/**
 * O projeto `loja` com oito demandas, uma Pendência em cada: I-301 no gate do planejamento, I-302 com o T1 falho, I-303
 * com a R1 na sessão de ajustes sem sessão viva, I-304 com a revisão integral parada (tudo concluído há mais de 2 min),
 * I-305 com o PR final à espera do merge na plataforma, I-306 com o T1 aberto e elegível (o agendador está desligado),
 * I-307 no gate da demanda e I-308 com a R1 no gate do PR.
 */
export function semearPendencias(raiz: string): void {
  projeto(raiz);
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(banco, demandaParada("I-301", "gate_planejamento", 1));
  gravarAgregadoPronto(
    banco,
    demandaParada("I-302", "em_execucao", 2, {
      rodadas: [rodadaDe("I-302", "implementar", 2)],
      tickets: [ticketDe("I-302", "implementar", "falhou", 2, 1)],
    }),
  );
  gravarAgregadoPronto(
    banco,
    demandaParada("I-303", "em_execucao", 3, { rodadas: [rodadaDe("I-303", "ajustar_resultado", 3)] }),
  );
  gravarAgregadoPronto(
    banco,
    demandaParada("I-304", "em_execucao", 4, {
      rodadas: [rodadaDe("I-304", "concluida", 4)],
      tickets: [ticketDe("I-304", "implementar", "concluido", 4, 1)],
    }),
  );
  gravarAgregadoPronto(
    banco,
    demandaParada("I-305", "encerrar_demanda", 5, {
      rodadas: [rodadaDe("I-305", "concluida", 5)],
      tickets: [ticketDe("I-305", "encerrar_demanda", "aberto", 5)],
      encerramento: {
        demanda_id: "I-305",
        branch: "fabriquinha/I-305",
        base: "main",
        sha_verificado: "abc123",
        aguardando_merge_humano: true,
        limpeza_pendente: [],
      },
      pull_requests: [
        {
          numero: 12,
          url: "https://exemplo.com/pr/12",
          head: "abc123",
          estado: "aberto",
          atualizado_em: instante(5),
        },
      ],
    }),
  );
  gravarAgregadoPronto(
    banco,
    demandaParada("I-306", "em_execucao", 6, {
      rodadas: [rodadaDe("I-306", "implementar", 6)],
      tickets: [ticketDe("I-306", "implementar", "aberto", 6, 1)],
    }),
  );
  gravarAgregadoPronto(
    banco,
    demandaParada("I-307", "gate_demanda", 7, {
      tickets: [ticketDe("I-307", "entender_e_desenhar", "em_execucao", 7)],
    }),
  );
  gravarAgregadoPronto(
    banco,
    demandaParada("I-308", "em_execucao", 8, {
      rodadas: [rodadaDe("I-308", "gate_pr", 8)],
      tickets: [ticketDe("I-308", "encerrar_rodada", "em_execucao", 8, 1)],
      pull_requests: [
        {
          rodada_id: 1,
          numero: 13,
          url: "https://exemplo.com/pr/13",
          head: "abc123",
          estado: "aberto",
          atualizado_em: instante(8),
        },
      ],
    }),
  );
  banco.close();
}
