import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { gravarCatalogoDePrecos } from "../../modelos/publico.ts";
import { montarSessoesDeAgente } from "./montagem_das_sessoes.ts";
import { precoDeSaidaDasExecucoes } from "./preco_de_saida_das_execucoes.ts";
import { comSessoesDoDono } from "./sessoes_do_dono.ts";

const TICKET = { tipo: "ticket", id: "I-1.T1", grupo: "I-1" };
const ANTES_DO_PRECO = "2026-01-01T00:00:00.000Z";
const PRIMEIRO_PRECO = "2026-02-01T00:00:00.000Z";
const SEGUNDO_PRECO = "2026-03-01T00:00:00.000Z";
const SONNET = { provedor: "anthropic", nome: "claude-sonnet-5-5" };
const precoDoSonnet = (usdPorMilhaoDeSaida: number) => ({
  modelo: SONNET,
  usd_por_milhao: { entrada: 2, saida: usdPorMilhaoDeSaida, cache_leitura: 0.1, cache_escrita: 2.5 },
  origem: "pi",
});

function bancoComExecucoesDeModelosDiferentes() {
  const { banco } = abrirBancoTemporario();
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('p', '/repo/p', 'main', 'github', 'k');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch) VALUES ('I-1', 'p', 't', 'funcionalidade', 'd', 'em_execucao', '${ANTES_DO_PRECO}', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda;
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'implementar', 'aberto', '${ANTES_DO_PRECO}');`);
  const comSonnet = { configuracao_agente: { modelo: SONNET } };
  comSessoesDoDono(banco, TICKET, (estado) => ({
    ...estado,
    sessoes: [{ dono: TICKET, id: "s1", modo: "autonomo", conversa_referencia: "s1" }],
    execucoes: [
      {
        id: "antes-do-preco",
        trabalho_id: "s1",
        inicio: ANTES_DO_PRECO,
        fim: ANTES_DO_PRECO,
        falha: false,
        ...comSonnet,
      },
      {
        id: "no-primeiro-preco",
        trabalho_id: "s1",
        inicio: PRIMEIRO_PRECO,
        fim: PRIMEIRO_PRECO,
        falha: false,
        ...comSonnet,
      },
      {
        id: "no-segundo-preco",
        trabalho_id: "s1",
        inicio: SEGUNDO_PRECO,
        fim: SEGUNDO_PRECO,
        falha: false,
        ...comSonnet,
      },
      { id: "sem-modelo", trabalho_id: "s1", inicio: SEGUNDO_PRECO, fim: SEGUNDO_PRECO, falha: false },
      {
        id: "modelo-fora-do-catalogo",
        trabalho_id: "s1",
        inicio: SEGUNDO_PRECO,
        fim: null,
        falha: false,
        configuracao_agente: { modelo: { provedor: "outro", nome: "modelo-sem-preco" } },
      },
    ],
  }));
  gravarCatalogoDePrecos(banco, [precoDoSonnet(10)], PRIMEIRO_PRECO);
  gravarCatalogoDePrecos(banco, [precoDoSonnet(12)], SEGUNDO_PRECO);
  return banco;
}

test("cada execução tem o preço de saída do modelo dela vigente quando começou; sem modelo ou sem preço, fica de fora", () => {
  const banco = bancoComExecucoesDeModelosDiferentes();
  const todasAsExecucoes = [
    "antes-do-preco",
    "no-primeiro-preco",
    "no-segundo-preco",
    "sem-modelo",
    "modelo-fora-do-catalogo",
    "inexistente",
  ];
  assert.deepEqual(
    precoDeSaidaDasExecucoes(banco, todasAsExecucoes),
    new Map([
      ["no-primeiro-preco", 10],
      ["no-segundo-preco", 12],
    ]),
  );
  assert.deepEqual(precoDeSaidaDasExecucoes(banco, ["no-segundo-preco"]), new Map([["no-segundo-preco", 12]]));
  assert.deepEqual(precoDeSaidaDasExecucoes(banco, []), new Map());
  assert.deepEqual(
    montarSessoesDeAgente({ banco }).precoDeSaidaDasExecucoes(["no-primeiro-preco"]),
    new Map([["no-primeiro-preco", 10]]),
  );
  banco.close();
});
