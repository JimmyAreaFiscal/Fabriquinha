/** Rotas do Início: o painel das demandas em andamento, o contador de pendências do menu e as recusas do Despacho, com o corpo conferido pelo contrato. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { cenarioDoInicio } from "../../../../../apoio-testes/cenarios/cenario_do_inicio.ts";
import { servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import {
  cicloDoDespacho,
  configuracao,
  despachoDasEtapas,
} from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { RecusasDoDespacho } from "../contrato/despacho.ts";
import { type DadosDoInicio, QuantidadeDePendencias } from "../contrato/inicio.ts";
import { ROTAS_DO_INICIO } from "./inicio.ts";
import {
  AmbienteHostLocal,
  gestaoQueSoUsa,
  modulosDoCicloDeTeste,
} from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { liberacaoDasDemandas } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import {
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { salvarConfiguracao } from "../../../../modulos/ciclo_de_vida/despacho/publico.ts";
import { retomarFalhaDeInfraestruturaDoTicket } from "../../../../modulos/ciclo_de_vida/processo/publico.ts";
import { apagarDesenvolvimentoDasDemandas } from "../../../../modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import { Endereco } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { relogioDoSistema, relogioFixo } from "../../../../shared/nucleo/relogio.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

function cenario() {
  const { banco } = abrirBancoTemporario();
  cenarioDoInicio(banco);
  return banco;
}

test("cada rota do Início declara o schema da resposta, e o corpo 200 o cumpre", async () => {
  const { pedir } = await servir(cenario());
  for (const rota of ROTAS_DO_INICIO) {
    assert.ok(rota.resposta, `${rota.metodo} ${rota.caminho} não declara o schema da resposta`);
    rota.resposta.parse((await pedir(rota.caminho)).json());
  }
});

test("GET /api/inicio responde com o mês corrente de todos os projetos", async () => {
  const { pedir } = await servir(cenario());
  const r = await pedir("/api/inicio");
  assert.equal(r.status, 200);
  const dados = r.json<DadosDoInicio>();
  const agora = new Date();
  assert.equal(dados.mes.mes, `${String(agora.getFullYear())}-${String(agora.getMonth() + 1).padStart(2, "0")}`);
  assert.equal(dados.mes.projeto, null);
  assert.equal(dados.aguarda.length, 10);
  assert.equal((await pedir("/api/inicio", { cookie: false })).status, 401);
});

test("GET /api/pendencias/quantidade conta o mesmo que o aguarda do Início", async () => {
  const { pedir } = await servir(cenario());
  assert.deepEqual(QuantidadeDePendencias.parse((await pedir("/api/pendencias/quantidade")).json()), {
    quantidade: (await pedir("/api/inicio")).json<DadosDoInicio>().aguarda.length,
  });
  assert.equal((await pedir("/api/pendencias/quantidade", { cookie: false })).status, 401);
});

test("GET /api/despacho devolve as recusas do último ciclo, com os endereços em texto", async () => {
  const banco = cenario();
  const { pedir } = await servir(banco);
  assert.deepEqual(RecusasDoDespacho.parse((await pedir("/api/despacho")).json()), { recusas: [] });
  await Promise.all(
    cicloDoDespacho(
      modulosDoCicloDeTeste(banco),
      configuracao(banco),
      despachoDasEtapas(),
      liberacaoDasDemandas(banco),
    ),
  );
  const { recusas } = RecusasDoDespacho.parse((await pedir("/api/despacho")).json());
  assert.deepEqual(
    recusas.find((r) => r.item === "I-303.T4"),
    { item: "I-303.T4", motivo: { tipo: "ocupado", por: "I-303.T5" } },
  );
  assert.equal((await pedir("/api/despacho", { cookie: false })).status, 401);
});

async function cicloComTicketFalhoPorInfraestrutura(falhouEm: string) {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  salvarConfiguracao(banco, { ...configuracao(banco), agendadorAtivo: true });
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-1", "em_execucao", {
      rodadas: [montarRodada("I-1", 1, "implementar")],
      tickets: [
        montarTicket("I-1", 1, "implementar", {
          rodada_id: 1,
          estado: "falhou",
          instrucao: "corrija",
          estado_alterado_em: falhouEm,
        }),
      ],
      tentativas: [
        {
          ticket: Endereco.doTicket("I-1", 1),
          numero: 1,
          inicio: falhouEm,
          fim: falhouEm,
          resultado: { tipo: "falha_infraestrutura", causa: "tempo_limite", motivo: "serviço fora do ar" },
        },
      ],
    }),
  );
  await Promise.all(
    cicloDoDespacho(
      modulosDoCicloDeTeste(banco),
      configuracao(banco),
      despachoDasEtapas(),
      liberacaoDasDemandas(banco),
      relogioFixo(falhouEm),
    ),
  );
  const { pedir } = await servir(banco);
  const recusas = async () => RecusasDoDespacho.parse((await pedir("/api/despacho")).json()).recusas;
  return { banco, recusas };
}

const recusaDeRetomada = (quando: object) => [
  { item: "I-1.T1", motivo: { tipo: "retomada_automatica", motivo: "serviço fora do ar", ...quando } },
];

test("GET /api/despacho diz quando o ticket falho volta sozinho, e o tira da lista depois de reaberto (CA-4, CA-13, CA-14)", async () => {
  const falhouEm = new Date().toISOString();
  const { banco, recusas } = await cicloComTicketFalhoPorInfraestrutura(falhouEm);
  const voltaEm = new Date(Date.parse(falhouEm) + 2 * 60_000).toISOString();
  assert.deepEqual(await recusas(), recusaDeRetomada({ volta_em: voltaEm }));
  salvarConfiguracao(banco, { ...configuracao(banco), agendadorAtivo: false });
  assert.deepEqual(await recusas(), recusaDeRetomada({ condicao: "despacho_religado" }));
  retomarFalhaDeInfraestruturaDoTicket(banco, { demanda_id: "I-1", ticket_id: 1 }, undefined, relogioDoSistema);
  assert.deepEqual(await recusas(), []);
});

test("GET /api/despacho troca o horário vencido pelo próximo ciclo e ignora a demanda removida (CA-9)", async () => {
  const { banco, recusas } = await cicloComTicketFalhoPorInfraestrutura(new Date(Date.now() - 3_600_000).toISOString());
  assert.deepEqual(await recusas(), recusaDeRetomada({ condicao: "proximo_ciclo" }));
  apagarDesenvolvimentoDasDemandas(banco, ["I-1"]);
  assert.deepEqual(await recusas(), []);
});

test("GET /api/despacho acrescenta um item por ocupante na fila de sandbox livre, só quando há fila (CA-6, CA-10)", async () => {
  const banco = cenario();
  const naFila = async (pedir: Awaited<ReturnType<typeof servir>>["pedir"]) =>
    RecusasDoDespacho.parse((await pedir("/api/despacho")).json()).recusas.filter(
      (r) => r.motivo.tipo === "aguarda_sandbox_livre",
    );
  assert.deepEqual(await naFila((await servir(banco)).pedir), []);
  const gestaoComFila = {
    ...gestaoQueSoUsa(new AmbienteHostLocal()),
    ocupantesNaFilaDeEspera: () => ["I-303.R4", "I-999.R1"],
  };
  assert.deepEqual(await naFila((await servir(banco, undefined, gestaoComFila)).pedir), [
    { item: "I-303.T5, I-303.T7", motivo: { tipo: "aguarda_sandbox_livre", posicao_na_fila: 1 } },
    { item: "I-999.R1", motivo: { tipo: "aguarda_sandbox_livre", posicao_na_fila: 2 } },
  ]);
});

test("GET /api/inicio: o custo do mês sai no texto do Uso somado, com ≥ e o aviso quando uma sessão não trouxe custo", async () => {
  const banco = cenario();
  const agoraIso = new Date().toISOString();
  banco.exec(`
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES
      ('xu1', 's-conversa', '${agoraIso}', '${agoraIso}', 0),
      ('xu2', 's-ajustes', '${agoraIso}', '${agoraIso}', 0);
    INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita, custo) VALUES ('xu1', 'p', 'm', 10, 1, 0, 0, 4.2), ('xu2', 'p', 'm', 5, 1, 0, 0, NULL);`);
  const { pedir } = await servir(banco);
  const { mes } = (await pedir("/api/inicio")).json<DadosDoInicio>();
  assert.equal(mes.total.textoDoCusto, "≥ US$ 4,20 (1 sessão sem custo)");
  assert.equal(mes.total.modelos[0]?.tokens_entrada, 15);
});

test("GET /api/inicio: o Uso declarado soma ao medido do mês, e a sessão declarada sem custo traz o ≥", async () => {
  const banco = cenario();
  const agoraIso = new Date().toISOString();
  banco.exec(`
    UPDATE processo_demanda SET estado_alterado_em = '${agoraIso}' WHERE demanda_id = 'I-300';
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('xu1', 's-conversa', '${agoraIso}', '${agoraIso}', 0);
    INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita, custo) VALUES ('xu1', 'p', 'm', 10, 1, 0, 0, 4.2);`);
  const declarar = (sessao: string, custo: string) => {
    banco.exec(`INSERT INTO uso_declarado VALUES ('claude', '${sessao}', 'I-300', json_array(json_object(
      'modelo', 'p/m', 'tokens_entrada', 5, 'tokens_saida', 1, 'tokens_cache_leitura', 0, 'tokens_cache_escrita', 0,
      'custo', ${custo}, 'chamadas', 0)))`);
  };
  declarar("d1", "1.8");
  const { pedir } = await servir(banco);
  const comCusto = (await pedir("/api/inicio")).json<DadosDoInicio>().mes.total;
  assert.equal(comCusto.textoDoCusto, "US$ 6,00");
  assert.equal(comCusto.modelos[0]?.tokens_entrada, 15);
  declarar("d2", "NULL");
  const totalComSessaoSemCusto = (await pedir("/api/inicio")).json<DadosDoInicio>().mes.total;
  assert.equal(totalComSessaoSemCusto.textoDoCusto, "≥ US$ 6,00 (1 sessão sem custo)");
});
