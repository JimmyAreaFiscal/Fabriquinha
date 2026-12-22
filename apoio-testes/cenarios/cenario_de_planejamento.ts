/**
 * O cenário do planejamento: banco real, git real em repositório temporário e pi falso mínimo, com a demanda I-1 (ticket
 * `planejar` e, se pedido, o plano submetido) e uma predecessora I-2.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { after } from "node:test";
import {
  AUDITOR,
  Endereco,
  ConducaoDePlanejar,
  decidirGate,
  type AgregadoDemanda,
  carregarDemanda,
} from "../ciclo_de_vida/ciclo_de_vida_internos.ts";
import { relogioDoSistema } from "../../src/shared/nucleo/relogio.ts";
import { comDemanda } from "../../src/modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import { anotar } from "../../src/shared/infra/registro.ts";
import { abrirBancoTemporario } from "../banco/banco_temporario.ts";
import { comPlanoSubmetido, gravarAgregadoPronto } from "./cenarios_de_demanda.ts";
import { esperarPreparacoesDaAprovacao } from "../../src/modulos/ciclo_de_vida/conducao/aplicacao/planejar/decisao_do_gate.ts";
import { limitarTempoDoPi } from "../falsos/limite_do_pi.ts";
import { instalarPiFalso } from "../falsos/pi_falso.ts";
import { criarRepositorioDeTeste } from "../repositorio_de_teste.ts";
import { reservadoPeloDespacho } from "../reserva_do_despacho.ts";
import { registrarDependencia, registrarProjeto } from "../demandas_de_teste.ts";
import { modulosDoCicloDeTeste } from "../falsos/ambiente_falso.ts";
import { carregarSessoesDoContexto } from "../sessoes_de_teste.ts";
import {
  comandoQueExecutaScriptEmNode,
  comandoQueSaiComCodigo,
} from "../../src/modulos/comandos_de_shell_para_teste.ts";

const em = "2026-01-01T00:00:00.000Z";
const temporario = mkdtempSync(join(tmpdir(), "fabriquinha-planejamento-"));
process.env.PI_CODING_AGENT_DIR = join(temporario, "pi-agent");
delete process.env.FABRIQUINHA_PORTA;

const abertos: DatabaseSync[] = [];
after(() => {
  for (const b of abertos) b.close();
});

export const CRITERIOS = ["CA-1", "CA-2"];
export const plano = (criterios = CRITERIOS) => ({
  demanda_id: "I-1",
  criterios,
  decisoes: [],
  rodadas: [1, 2].map((rodada_id) => ({
    demanda_id: "I-1",
    rodada_id,
    titulo: `r${String(rodada_id)}`,
    e2e: false,
    criterios: [criterios[0]],
    depende: rodada_id === 2 ? [{ demanda_id: "I-1", rodada_id: 1 }] : [],
  })),
  tickets: [1, 2].map((n) => ({
    demanda_id: "I-1",
    ticket_id: n,
    rodada_id: n,
    titulo: `t${String(n)}`,
    descricao: "d",
  })),
});

/** Preparação: marca `preparado`; com o arquivo `quebra` na raiz, falha só em rodadas/1. */
function preparacao(raiz: string): string {
  const script = join(raiz, "preparacao.cjs");
  writeFileSync(
    script,
    `const { existsSync, writeFileSync } = require("node:fs");
const { basename, join } = require("node:path");
if (existsSync(join(${JSON.stringify(raiz)}, "quebra")) && basename(process.cwd()) === "1") process.exit(1);
writeFileSync("preparado", "");
`,
  );
  return comandoQueExecutaScriptEmNode(script);
}

function demanda(id: string, estado: string, extra: object = {}) {
  return {
    id,
    projeto: "loja",
    titulo: "t",
    tipo: "funcionalidade",
    descricao: "d",
    estado,
    estado_alterado_em: em,
    criada_por: { tipo: "externo", ferramenta: "claude", sessao: "s1" },
    enviada: true,
    branch: `fabriquinha/${id}`,
    ...extra,
  };
}

/** Projeto `loja`, demanda I-1 no estado dado com o ticket `planejar` (e o plano, se submetido) e uma predecessora I-2. */
export function cenarioDePlanejamento({
  estado = "planejar",
  estadoDoTicket = "aberto",
  comPlano = false,
  predecessora = "concluida",
} = {}) {
  const c = criarRepositorioDeTeste();
  const { banco } = abrirBancoTemporario(c.raiz);
  abertos.push(banco);
  registrarProjeto(banco, {
    nome: "loja",
    branch_base: "integracao",
    chave_sonarqube: "k",
    raiz_git: c.repo,
    hospedagem: "github",
    etapas: [],
    verificacoes: {
      preparacao: [preparacao(c.raiz)],
      fitness: [{ nome: "f", comando: comandoQueSaiComCodigo(0), descricao: "d" }],
      linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: comandoQueSaiComCodigo(0) }],
    },
  });
  const base = {
    tentativas: [],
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
  };
  gravarAgregadoPronto(banco, {
    demanda: demanda("I-2", predecessora),
    tickets: [],
    decisoes: [],
    evidencias: [],
    ...base,
  } as unknown as AgregadoDemanda);
  gravarAgregadoPronto(banco, {
    demanda: demanda("I-1", estado, { enviada: false }),
    tickets: [
      {
        demanda_id: "I-1",
        ticket_id: 1,
        etapa: "planejar",
        estado: estadoDoTicket,
        estado_alterado_em: em,
        criado_por: { tipo: "fabriquinha" },
      },
    ],
    decisoes: [],
    evidencias: [
      {
        demanda_id: "I-1",
        tipo: "criterios_aceite",
        autor: { tipo: "externo", ferramenta: "claude", sessao: "s1" },
        dados: { criterios: CRITERIOS.map((id) => ({ id, dado: "d", quando: "q", entao: "e" })) },
        em,
      },
      ...(comPlano
        ? [
            {
              demanda_id: "I-1",
              ticket_id: 1,
              tipo: "plano",
              autor: { tipo: "agente", trabalho_id: "1" },
              dados: plano(),
              em,
            },
          ]
        : []),
    ],
    ...base,
  } as unknown as AgregadoDemanda);
  registrarDependencia(banco, "I-1", "I-2");
  banco.exec("UPDATE demanda SET enviada = 1 WHERE id = 'I-1'");
  const piFalso = instalarPiFalso(c.dir);
  return {
    c,
    banco,
    piFalso,
    prompts: () => piFalso.prompts().map((entrada) => entrada.prompt),
    sessoes: () => carregarSessoesDoContexto(banco, { demanda_id: "I-1", ticket_id: 1 }),
    status: () => carregarDemanda(banco, "I-1").tickets[0]?.estado,
  };
}

export const agente = { tipo: "agente", trabalho_id: "1" } as const;
const APROVACAO_SEM_NOTA = { resultado: "aprovado" };
/** Decide o gate e responde como o serviço: a preparação dos Espaços segue solta. */
export const aprovarGateDoPlanejamentoSemEsperar = (banco: DatabaseSync, entrada: unknown = APROVACAO_SEM_NOTA) =>
  decidirGate(modulosDoCicloDeTeste(banco), "gate_planejamento", Endereco.daDemanda("I-1"), entrada, AUDITOR);
/** Decide o gate e espera a preparação dos Espaços terminar. */
export const aprovarGateDoPlanejamento = async (banco: DatabaseSync, entrada: unknown = APROVACAO_SEM_NOTA) => {
  const decidido = await aprovarGateDoPlanejamentoSemEsperar(banco, entrada);
  await esperarPreparacoesDaAprovacao();
  return decidido;
};
export const reprovarGateDoPlanejamento = (banco: DatabaseSync, motivo: string) =>
  aprovarGateDoPlanejamento(banco, { resultado: "reprovado", motivo });
export const proporPlanoDoAgente = (banco: DatabaseSync, demandaId: string, planoEntrada: unknown) =>
  comDemanda(banco, demandaId, (ag) => comPlanoSubmetido(ag, planoEntrada, agente, new Date().toISOString()));

/** Conduz o `planejar` da demanda I-1 até o fim da execução, com a ociosidade do pi limitada a `minutos`. */
export async function planejar(banco: DatabaseSync, minutos: number): Promise<void> {
  limitarTempoDoPi(banco, minutos);
  await new ConducaoDePlanejar({
    ...modulosDoCicloDeTeste(banco),
    relogio: relogioDoSistema,
    registro: anotar,
  }).conduzir(reservadoPeloDespacho(banco, Endereco.doTicket("I-1", 1)));
}
