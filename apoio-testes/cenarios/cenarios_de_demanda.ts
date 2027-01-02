/** Agregados de demanda prontos em cada estado do Ciclo de Vida, para os testes que partem de uma demanda já avançada. */
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  type AgregadoDemanda,
  type EvidenciaDemanda,
  type Ator,
  CICLO_DA_DEMANDA,
  type EstadoDemanda,
  gravarDemandaNova,
} from "../ciclo_de_vida/ciclo_de_vida_internos.ts";
import { validarPlano } from "../../src/modulos/ciclo_de_vida/processo/nucleo/transicoes/transicoes_demanda.ts";
import { type Pedido, Projeto } from "../../src/modulos/demandas/publico.ts";
import { escrever, novoId } from "../../src/shared/armazenamento/banco.ts";
import { ErroDeRegra } from "../../src/shared/nucleo/erros.ts";
import { garantirWorktreeDemanda } from "../repositorio_de_teste.ts";
import { abrirBancoTemporario } from "../banco/banco_temporario.ts";
import { instalarPiFalso } from "../falsos/pi_falso.ts";
import { criarRepositorioDeTeste } from "../repositorio_de_teste.ts";
import { AmbienteHostLocal } from "../falsos/ambiente_falso.ts";
import { gravarPedidoNovo, gravarProjeto } from "../demandas_de_teste.ts";
import { comandoQueSaiComCodigo } from "../../src/modulos/comandos_de_shell_para_teste.ts";

const ambiente = new AmbienteHostLocal();

export const INSTANTE_DO_CENARIO = "2026-01-01T00:00:00.000Z";

/**
 * O agregado com a evidência já aceita, para preparar estado sem passar pelo Avaliador (`dados` fica como vier); a do
 * mesmo tipo e dono sai. Quem testa a regra de submissão usa `submeterEvidencia` ou o `AvaliadorDeEvidencia`.
 */
export function comEvidencia(
  ag: AgregadoDemanda,
  entrada: Pick<EvidenciaDemanda, "tipo" | "dados"> & Partial<Pick<EvidenciaDemanda, "rodada_id" | "ticket_id">>,
  autor: Ator = ag.demanda.criada_por,
  em: string = INSTANTE_DO_CENARIO,
): AgregadoDemanda {
  const { tipo, dados, rodada_id, ticket_id } = entrada;
  const nova = {
    demanda_id: ag.demanda.id,
    tipo,
    dados,
    autor,
    em,
    ...(rodada_id !== undefined && { rodada_id }),
    ...(ticket_id !== undefined && { ticket_id }),
  } as EvidenciaDemanda;
  const mesmoDono = (e: EvidenciaDemanda) => e.tipo === tipo && e.rodada_id === rodada_id && e.ticket_id === ticket_id;
  return { ...ag, evidencias: [...ag.evidencias.filter((e) => !mesmoDono(e)), nova] };
}

/** O plano validado pelo `planejar` vira evidência do ticket de planejamento, e a demanda vai a `gate_planejamento`. */
export function comPlanoSubmetido(ag: AgregadoDemanda, entrada: unknown, agente: Ator, em: string): AgregadoDemanda {
  const { plano, ticket } = validarPlano(ag, entrada, agente);
  const comPlano = comEvidencia(ag, { tipo: "plano", dados: plano, ticket_id: ticket.ticket_id }, agente, em);
  return { ...comPlano, demanda: CICLO_DA_DEMANDA.mudar(ag.demanda, "gate_planejamento", em) };
}

/** O ticket aberto da `etapa`; `extra` sobrescreve qualquer campo. */
export const montarTicket = (demanda_id: string, ticket_id: number, etapa: string, extra: object = {}) => ({
  demanda_id,
  ticket_id,
  etapa,
  estado: "aberto",
  estado_alterado_em: INSTANTE_DO_CENARIO,
  criado_por: { tipo: "fabriquinha" },
  ...extra,
});

export const montarRodada = (demanda_id: string, rodada_id: number, estado: string) => ({
  demanda_id,
  rodada_id,
  titulo: `rodada ${String(rodada_id)}`,
  estado,
  estado_alterado_em: "2026-01-01T00:00:00.000Z",
  e2e: false,
  branch: `fabriquinha/${demanda_id}-${String(rodada_id)}`,
});

/** Uma demanda `estado` do projeto `loja`, sem rodadas nem tickets além dos de `resto`. */
export const montarAgregadoDemanda = (id: string, estado: string, resto: object = {}): AgregadoDemanda =>
  ({
    demanda: {
      id,
      projeto: "loja",
      titulo: `demanda ${id}`,
      tipo: "funcionalidade",
      descricao: "d",
      estado,
      estado_alterado_em: INSTANTE_DO_CENARIO,
      criada_por: { tipo: "externo", ferramenta: "claude", sessao: id },
      enviada: estado !== "entender_e_desenhar",
      branch: `fabriquinha/${id}`,
    },
    tickets: [],
    tentativas: [],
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
    pull_requests: [],
    ...resto,
  }) as unknown as AgregadoDemanda;

const concluido = { estado: "concluido" };

/**
 * A demanda `id` como o Ciclo de Vida a deixa em `estado`: T1 `demanda`, T2 `planejar`, T3 `implementar` da R1, T4
 * `revisar_demanda` e T5 `encerrar_demanda`, cada um aberto na sua estado e concluído nas seguintes; a R1 nasce em
 * `implementar` e fica `concluida` quando a revisão da demanda começa. Cancelada, tem o T5 cancelado.
 */
export function agregadoNoEstado(id: string, estado: EstadoDemanda): AgregadoDemanda {
  const indice = (f: EstadoDemanda) => ESTADOS_DO_CICLO.indexOf(f);
  const adiante = (limite: EstadoDemanda) => indice(estado) > indice(limite);
  const tickets = [
    montarTicket(
      id,
      1,
      "entender_e_desenhar",
      estado === "entender_e_desenhar" ? { estado: "em_execucao" } : concluido,
    ),
    ...(indice(estado) >= indice("planejar")
      ? [montarTicket(id, 2, "planejar", adiante("planejar") ? concluido : {})]
      : []),
    ...(indice(estado) >= indice("em_execucao")
      ? [montarTicket(id, 3, "implementar", { rodada_id: 1, ...(adiante("em_execucao") && concluido) })]
      : []),
    ...(indice(estado) >= indice("revisar_demanda")
      ? [montarTicket(id, 4, "revisar_demanda", adiante("revisar_demanda") ? concluido : {})]
      : []),
    ...(indice(estado) >= indice("encerrar_demanda")
      ? [
          montarTicket(
            id,
            5,
            "encerrar_demanda",
            estado === "cancelada" ? { estado: "cancelado" } : adiante("encerrar_demanda") ? concluido : {},
          ),
        ]
      : []),
  ];
  const rodadas =
    indice(estado) >= indice("em_execucao")
      ? [montarRodada(id, 1, adiante("em_execucao") ? "concluida" : "implementar")]
      : [];
  return montarAgregadoDemanda(id, estado, { tickets, rodadas });
}

/** A ordem do Ciclo de Vida; os estados terminais vêm por último, na ordem em que se alcançam a partir do encerramento. */
const ESTADOS_DO_CICLO: readonly EstadoDemanda[] = [
  "entender_e_desenhar",
  "gate_demanda",
  "planejar",
  "gate_planejamento",
  "em_execucao",
  "revisar_demanda",
  "encerrar_demanda",
  "concluida",
  "arquivada",
  "cancelada",
];

/**
 * I-1 em execução, como a revisão a encontra: R1 em `revisar_rodada` (implementar T1 concluído, revisar_rodada T2 aberto) e
 * o revisar_demanda T3 aberto. Com `integral`: em `revisar_demanda`, R1 concluída e o T2 concluído.
 */
export function agregadoEmRevisao({ integral = false } = {}): AgregadoDemanda {
  return montarAgregadoDemanda("I-1", integral ? "revisar_demanda" : "em_execucao", {
    rodadas: [montarRodada("I-1", 1, integral ? "concluida" : "revisar_rodada")],
    tickets: [
      montarTicket("I-1", 1, "implementar", { rodada_id: 1, ...concluido }),
      montarTicket("I-1", 2, "revisar_rodada", { rodada_id: 1, ...(integral && concluido) }),
      montarTicket("I-1", 3, "revisar_demanda"),
    ],
  });
}

/**
 * Em execução com a R1 concluída (T1, T2) e a R2 com o PR 7 aberto (T3 em execução, T4 encerrar_rodada concluído), o
 * T5 de planejamento concluído com uma decisão reprovada e outra aprovada do Auditor, e a evidência `comportamento` do T3.
 */
export function agregadoComPullRequestAberto(id: string): AgregadoDemanda {
  const decisao = (decisao_id: number, resto: object) => ({
    demanda_id: id,
    ticket_id: 5,
    decisao_id,
    gate: "gate_planejamento",
    por: { tipo: "auditor" },
    em: INSTANTE_DO_CENARIO,
    ...resto,
  });
  return montarAgregadoDemanda(id, "em_execucao", {
    rodadas: [montarRodada(id, 1, "concluida"), montarRodada(id, 2, "gate_pr")],
    tickets: [
      montarTicket(id, 1, "implementar", { rodada_id: 1, ...concluido }),
      montarTicket(id, 2, "encerrar_rodada", { rodada_id: 1, ...concluido }),
      montarTicket(id, 3, "implementar", { rodada_id: 2, estado: "em_execucao", titulo: "implementa" }),
      montarTicket(id, 4, "encerrar_rodada", { rodada_id: 2, ...concluido }),
      montarTicket(id, 5, "planejar", concluido),
    ],
    decisoes: [
      decisao(1, { resultado: "reprovado", motivo: "refaça" }),
      decisao(2, { resultado: "aprovado", nota: 4 }),
    ],
    evidencias: [
      {
        demanda_id: id,
        ticket_id: 4,
        tipo: "pr_aberto",
        dados: { id: "7", url: "https://pr/7" },
        autor: { tipo: "fabriquinha" },
        em: INSTANTE_DO_CENARIO,
      },
      {
        demanda_id: id,
        ticket_id: 3,
        tipo: "comportamento",
        dados: { resumo: "ok" },
        autor: { tipo: "fabriquinha" },
        em: INSTANTE_DO_CENARIO,
      },
    ],
    pull_requests: [
      {
        rodada_id: 1,
        numero: 6,
        url: "https://pr/6",
        head: "abc",
        estado: "integrado",
        atualizado_em: INSTANTE_DO_CENARIO,
      },
      {
        rodada_id: 2,
        numero: 7,
        url: "https://pr/7",
        head: "abc",
        estado: "aberto",
        atualizado_em: INSTANTE_DO_CENARIO,
      },
    ],
  });
}

/** Cadastra o projeto `loja`, de que toda demanda de cenário depende. */
export function cadastrarProjetoLoja(banco: DatabaseSync, repo = "/repos/loja", branchBase = "main"): void {
  banco
    .prepare(
      `INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
       VALUES ('loja', ?, ?, 'github', 'k')`,
    )
    .run(repo, branchBase);
}

/** Abre (uma vez só) a execução do ticket e devolve o Agente dela: o `trabalho_id` é o `processo_do_trabalho.id`. */
export function abrirTrabalhoDoAgente(
  banco: DatabaseSync,
  ref: { demanda_id: string; ticket_id: number },
): Extract<Ator, { tipo: "agente" }> {
  const trabalho_id = `e-${ref.demanda_id}-T${String(ref.ticket_id)}`;
  banco
    .prepare(
      "INSERT OR IGNORE INTO trabalho_agentico (id, dono_tipo, dono_id, dono_grupo, modo, conversa_referencia) VALUES (?1, 'ticket', ?2 || '.T' || CAST(?3 AS INTEGER), ?2, 'autonomo', 'c')",
    )
    .run(`s-${trabalho_id}`, ref.demanda_id, ref.ticket_id);
  banco
    .prepare("INSERT OR IGNORE INTO processo_do_trabalho (id, trabalho_id, inicio, falha) VALUES (?, ?, ?, 0)")
    .run(trabalho_id, `s-${trabalho_id}`, INSTANTE_DO_CENARIO);
  return { tipo: "agente", trabalho_id };
}

/** A conversa aberta com a persona, sem demanda nem ticket: a sessão `s-e-conversa` e a execução `e-conversa`, dela. */
export function abrirConversaDoAgente(
  banco: DatabaseSync,
  persona_id: number,
): Extract<Ator, { tipo: "agente" }> & { sessao: string } {
  const trabalho_id = "e-conversa";
  const sessao = "s-e-conversa";
  banco
    .prepare(
      "INSERT INTO trabalho_agentico (id, dono_tipo, dono_id, modo, conversa_referencia) VALUES (?, 'persona', ?, 'interativo', 'c')",
    )
    .run(sessao, String(persona_id));
  banco
    .prepare("INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha, persona_id) VALUES (?, ?, ?, 0, ?)")
    .run(trabalho_id, sessao, INSTANTE_DO_CENARIO, persona_id);
  return { tipo: "agente", trabalho_id, sessao };
}

/**
 * O pedido que o agregado montado traz, na situação que o estado e o envio dele implicam, como a migração 51 a derivou
 * das linhas antigas e os fluxos a deixariam.
 */
function pedidoDoAgregado({ demanda }: AgregadoDemanda): Pedido {
  const { id, projeto, titulo, tipo, descricao, criada_por, enviada, estado } = demanda;
  const situacao =
    estado === "concluida" || estado === "arquivada"
      ? "concluido"
      : estado === "cancelada"
        ? "cancelado"
        : enviada
          ? "enviado"
          : "rascunho";
  return { id, projeto, titulo, tipo, descricao, criada_por, enviada, situacao };
}

/** Grava o agregado novo e o pedido dele, numa unidade de trabalho: o pedido em Demandas, o processo no Ciclo de Vida. */
export const gravarDemandaComPedido = (banco: DatabaseSync, agregado: AgregadoDemanda): AgregadoDemanda =>
  escrever(banco, () => {
    gravarPedidoNovo(banco, pedidoDoAgregado(agregado));
    return gravarDemandaNova(banco, agregado);
  });

/**
 * Demanda nova, como o registro a cria: o ID da sequência das demandas, e `montar` monta o agregado com ele. Erro em
 * `montar`, no ID devolvido ou na gravação desfaz a transação, sequência incluída.
 */
export const criarDemandaNova = (banco: DatabaseSync, montar: (id: string) => AgregadoDemanda): AgregadoDemanda =>
  escrever(banco, () => {
    const id = `I-${String(novoId(banco, "demanda"))}`;
    const agregado = montar(id);
    if (agregado.demanda.id !== id) {
      throw new ErroDeRegra(
        `o agregado montado tem o ID ${agregado.demanda.id}, mas a sequência alocou ${id}`,
        `monte a demanda com o id recebido (${id})`,
      );
    }
    return gravarDemandaComPedido(banco, agregado);
  });

/**
 * Grava o agregado pronto com o ID que ele traz e devolve-o. A produção só grava demanda com o ID da sequência; aqui a
 * sequência é posta no ID anterior durante a gravação e volta ao que era, para o próximo ID alocado não mudar.
 */
export function gravarAgregadoPronto(banco: DatabaseSync, agregado: AgregadoDemanda): AgregadoDemanda {
  const numero = Number(agregado.demanda.id.replace("I-", ""));
  const anterior = banco.prepare("SELECT valor FROM sequencia WHERE nome = 'demanda'").get() as
    { valor: number } | undefined;
  banco
    .prepare(
      "INSERT INTO sequencia (nome, valor) VALUES ('demanda', ?) ON CONFLICT (nome) DO UPDATE SET valor = excluded.valor",
    )
    .run(numero - 1);
  try {
    return criarDemandaNova(banco, () => ({
      ...agregado,
      pull_requests: (agregado as Partial<AgregadoDemanda>).pull_requests ?? [],
    }));
  } finally {
    if (anterior) banco.prepare("UPDATE sequencia SET valor = ? WHERE nome = 'demanda'").run(anterior.valor);
    else banco.exec("DELETE FROM sequencia WHERE nome = 'demanda'");
  }
}

export const REF_RODADA = { demanda_id: "I-1", ticket_id: 2 };
export const REF_GLOBAL = { demanda_id: "I-1", ticket_id: 3 };

/** Os testes não precisam fechar o banco: o que sobrar é fechado ao fim do processo de teste, como os repositórios. */
const bancosDeRevisaoAbertos = new Set<() => void>();
process.on("exit", () => {
  for (const fechar of bancosDeRevisaoAbertos) fechar();
});

/**
 * Git real temporário, banco real e um pi falso que só registra onde rodou, com o projeto `loja` e a demanda I-1 de
 * {@link agregadoEmRevisao} (`integral` como lá), a worktree da demanda já criada.
 */
export async function cenarioRevisao({ integral = false } = {}) {
  const c = criarRepositorioDeTeste();
  process.env.PI_CODING_AGENT_DIR = join(c.dir, "pi-agent");
  delete process.env.FABRIQUINHA_PORTA;
  const { banco, fechar } = abrirBancoTemporario(c.raiz);
  bancosDeRevisaoAbertos.add(fechar);
  cadastrarProjetoLoja(banco, c.repo, "integracao");
  gravarProjeto(
    banco,
    Projeto.parse({
      nome: "loja",
      branch_base: "integracao",
      chave_sonarqube: "k",
      raiz_git: c.repo,
      hospedagem: "github",
      etapas: [],
      verificacoes: {
        preparacao: [comandoQueSaiComCodigo(0)],
        fitness: [{ nome: "f", comando: comandoQueSaiComCodigo(0), descricao: "d" }],
        linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: comandoQueSaiComCodigo(0) }],
      },
    }),
  );
  gravarAgregadoPronto(banco, agregadoEmRevisao({ integral }));
  await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, "I-1", c.log);
  const piFalso = instalarPiFalso(c.dir);
  return {
    c,
    banco,
    piFalso,
    /** As pastas em que o pi falso rodou. */
    pastas: () =>
      piFalso
        .registro()
        .filter((entrada) => entrada.evento === "inicio")
        .map((entrada) => entrada.cwd),
  };
}
