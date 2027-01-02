/** A rota das métricas por persona chamada como o servidor a chama, contra um banco de verdade. */
import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { registrarProjeto } from "../../../../../apoio-testes/demandas_de_teste.ts";
import { montarRepositorio } from "../../../../modulos/repositorio/publico.ts";
import { relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import { casar } from "../../../web/compartilhado/caminhos.ts";
import { montarCicloDeVidaDoBanco, montarDemandasDoBanco } from "../../banco_da_fabriquinha.ts";
import type { MetricasPorPersona } from "../contrato/metricas.ts";
import { traduzir } from "../erros.ts";
import type { AmbientesDoServico } from "../rotas.ts";
import { ROTAS } from "../servidor.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const [DESENVOLVIMENTO, REVISAO, ENCERRAMENTO] = [1, 2, 3];
const JANEIRO = "2026-01-15T12:00:00.000Z";

let banco: DatabaseSync;
beforeEach(() => {
  banco = abrirBancoTemporario().banco;
  registrarProjeto(banco, {
    nome: "loja",
    raiz_git: "/repos/loja",
    branch_base: "main",
    hospedagem: "github",
    chave_sonarqube: "loja",
  });
});

async function chamar(endereco: string): Promise<unknown> {
  const url = new URL(endereco, "http://x");
  for (const rota of ROTAS) {
    const params = rota.metodo === "GET" ? casar(rota.caminho, url.pathname) : undefined;
    if (!params) continue;
    let valor: unknown;
    try {
      valor = await rota.tratar({
        banco,
        cicloDeVida: montarCicloDeVidaDoBanco(banco),
        ambientes: undefined as unknown as AmbientesDoServico,
        demandas: montarDemandasDoBanco(banco),
        repositorio: montarRepositorio({ banco }),
        relogio: relogioDoSistema,
        params,
        query: url.searchParams,
        corpo: undefined,
        cabecalhos: {},
        resposta: undefined as unknown as ServerResponse,
      });
    } catch (erro) {
      return traduzir(erro);
    }
    assert.ok(rota.resposta);
    rota.resposta.parse(JSON.parse(JSON.stringify(valor)));
    return valor;
  }
  throw new Error(`GET ${endereco} não existe`);
}

/** I-1 com a rodada 1: planejar (1), implementar (2), encerrar_rodada (3) e revisar_rodada (4), tudo em janeiro de 2026. */
function demandaDaRodadaAtribuida(): void {
  banco.exec(`INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch) VALUES ('I-1', 'loja', 'Título', 'problema', 'd', 'em_execucao', '${JANEIRO}', 'f', 's', 1, 'b-I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda WHERE estado IS NOT NULL AND id NOT IN (SELECT demanda_id FROM processo_demanda);
    INSERT INTO rodada VALUES ('I-1', 1, 'r', 'implementar', '${JANEIRO}', 0, 'b1');`);
  for (const [ticket, etapa, rodada] of [
    [1, "planejar", "NULL"],
    [2, "implementar", "1"],
    [3, "encerrar_rodada", "1"],
    [4, "revisar_rodada", "1"],
  ] as const)
    banco.exec(`INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em, rodada_id)
      VALUES ('I-1', ${String(ticket)}, '${etapa}', 'concluido', '${JANEIRO}', ${rodada})`);
  for (const [execucao, ticket, persona] of [
    ["x1", 1, DESENVOLVIMENTO],
    ["x2", 2, DESENVOLVIMENTO],
    ["x3", 4, REVISAO],
  ] as const) {
    banco.exec(`INSERT INTO trabalho_agentico VALUES ('s${execucao}', 'ticket', 'I-1.T${String(ticket)}', 'I-1', 'autonomo', 'conv');
      INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha, persona_id)
        VALUES ('${execucao}', 's${execucao}', '${JANEIRO}', '${JANEIRO}', 0, ${String(persona)});
      INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita, custo)
        VALUES ('${execucao}', 'p', 'm', 10, 1, 0, 0, 2);`);
  }
  banco.exec(`INSERT INTO tentativa (demanda_id, ticket_id, numero, processo_id, inicio, resultado_tipo, motivo)
      VALUES ('I-1', 2, 1, 'x2', '${JANEIRO}', 'reprovacao', 'corrija');
    INSERT INTO tentativa (demanda_id, ticket_id, numero, processo_id, inicio, instrucao)
      VALUES ('I-1', 2, 2, 'x2', '${JANEIRO}', 'refaça');
    INSERT INTO decisao_ticket (demanda_id, ticket_id, decisao_id, gate, resultado, nota, motivo, por_tipo, em)
      VALUES ('I-1', 1, 1, 'gate_planejamento', 'reprovado', NULL, 'm', 'auditor', '${JANEIRO}'),
             ('I-1', 3, 1, 'gate_pr', 'aprovado', 4, NULL, 'auditor', '${JANEIRO}')`);
}

test("GET /api/metricas/personas: uma linha por persona cadastrada, com as métricas do período", async () => {
  demandaDaRodadaAtribuida();
  const linhas = (await chamar("/api/metricas/personas?de=2026-01&ate=2026-01")) as MetricasPorPersona;
  assert.deepEqual(
    linhas.map(({ persona_id, nome }) => [persona_id, nome]),
    [
      [DESENVOLVIMENTO, "Desenvolvimento"],
      [REVISAO, "Revisão"],
      [ENCERRAMENTO, "Encerramento"],
      [4, "Johnny Dev"],
      [5, "Ruth Tech Lead"],
      [6, "Amanda QA"],
      [7, "Montesquieu Revisor"],
      [8, "Fátima"],
    ],
  );
  const [desenvolvimento, revisao, encerramento] = linhas;
  assert.ok(desenvolvimento && revisao && encerramento);
  assert.deepEqual(
    [
      desenvolvimento.media_das_notas_do_pr,
      desenvolvimento.reprovacoes_no_planejamento,
      desenvolvimento.reprovacoes_tecnicas,
      desenvolvimento.devolucoes_do_auditor,
    ],
    [4, 1, 1, 1],
  );
  assert.deepEqual(desenvolvimento.uso.tokens, { entrada: 20, saida: 2, cacheLeitura: 0, cacheEscrita: 0, total: 22 });
  assert.deepEqual(desenvolvimento.uso.custo, { conhecido: 4, trabalhosSemCusto: 0, trabalhosComCustoEstimado: 0 });
  assert.equal(desenvolvimento.uso.textoDoCusto, "US$ 4,00");
  assert.deepEqual(
    [revisao.media_das_notas_do_pr, revisao.reprovacoes_no_planejamento, revisao.reprovacoes_tecnicas],
    [4, 0, 0],
  );
  assert.deepEqual(
    [encerramento.media_das_notas_do_pr, encerramento.prs_reprovados, encerramento.uso.execucoes],
    [null, 0, 0],
  );
});

test("GET /api/metricas/personas: fora do período, todas as personas voltam sem atuação", async () => {
  demandaDaRodadaAtribuida();
  const linhas = (await chamar("/api/metricas/personas?de=2026-02&ate=2026-02")) as MetricasPorPersona;
  assert.equal(linhas.length, 8);
  assert.ok(linhas.every(({ media_das_notas_do_pr, uso }) => media_das_notas_do_pr === null && uso.execucoes === 0));
});

test("GET /api/metricas/personas: 422 para o período inválido", async () => {
  const [status] = (await chamar("/api/metricas/personas?de=2026-03&ate=2026-01")) as [number, string];
  assert.equal(status, 422);
});
