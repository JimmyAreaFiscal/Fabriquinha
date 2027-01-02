import { registrarEventoDeInteracao } from "../../src/modulos/ciclo_de_vida/publico.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, fotografar, test } from "../apoio.ts";
import { linhaDoArtefatoNoUso } from "../metricas-apoio.ts";

const USD_POR_MILHAO_DE_TOKENS_DE_SAIDA = 10;
const CARACTERES_DO_PLANO = 400_000;
const CARACTERES_DO_INVOLUCRO_JSON = '{"texto":""}'.length;

/**
 * loja: I-1 com o planejamento (US$ 8, um plano de 400 mil caracteres que o Auditor abriu) e a implementação (US$ 40);
 * site: I-2 com a implementação (US$ 5). O modelo das execuções custa US$ 10 por milhão de tokens de saída.
 */
function semearUsoDeDoisProjetos(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  const agora = new Date().toISOString();
  const projeto = (nome: string) =>
    `INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('${nome}', '/nao/existe/${nome}', 'main', 'github', '${nome}');`;
  const demanda = (id: string, nome: string) =>
    `INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('${id}', '${nome}', 'Demanda ${id}', 'funcionalidade', 'd', 'em_execucao', '${agora}', 'f', 's', 1, 'fabriquinha/${id}');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch)
      SELECT id, estado, estado_alterado_em, branch FROM demanda WHERE id = '${id}';`;
  const ticket = (demandaId: string, ticketId: number, etapa: string) =>
    `INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('${demandaId}', ${String(ticketId)}, '${etapa}', 'aberto', '${agora}');`;
  const execucao = (id: string, demandaId: string, ticketId: number, custo: number) =>
    `INSERT INTO trabalho_agentico VALUES ('s-${id}', 'ticket', '${demandaId}.T${String(ticketId)}', '${demandaId}', 'autonomo', 'conversa-${id}');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha, modelo_provedor, modelo_nome)
      VALUES ('${id}', 's-${id}', '${agora}', '${agora}', 0, 'e2e', 'modelo-do-uso');
    INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita, custo)
      VALUES ('${id}', 'e2e', 'modelo-do-uso', 1000, 500, 0, 0, ${String(custo)});`;
  banco.exec(`
    INSERT INTO preco_do_modelo (modelo_provedor, modelo_nome, usd_por_milhao_entrada, usd_por_milhao_saida, usd_por_milhao_cache_leitura, usd_por_milhao_cache_escrita, origem, vigente_de)
      VALUES ('e2e', 'modelo-do-uso', 2, ${String(USD_POR_MILHAO_DE_TOKENS_DE_SAIDA)}, 0.2, 2.5, 'e2e', '2026-01-01T00:00:00.000Z');
    ${projeto("loja")}
    ${projeto("site")}
    ${demanda("I-1", "loja")}
    ${demanda("I-2", "site")}
    ${ticket("I-1", 1, "planejar")}
    ${ticket("I-1", 2, "implementar")}
    ${ticket("I-2", 1, "implementar")}
    ${execucao("x-plano", "I-1", 1, 8)}
    ${execucao("x-loja", "I-1", 2, 40)}
    ${execucao("x-site", "I-2", 1, 5)}
    INSERT INTO evidencia_demanda (id, demanda_id, tipo, dados, em, autor_tipo, autor_trabalho_id)
      VALUES ('plano-I-1', 'I-1', 'plano',
        json_object('texto', printf('%.*c', ${String(CARACTERES_DO_PLANO - CARACTERES_DO_INVOLUCRO_JSON)}, 'x')),
        '${agora}', 'agente', 'x-plano');
  `);
  registrarEventoDeInteracao(banco, {
    tipo: "abertura_de_artefato",
    projeto: "loja",
    demanda: "I-1",
    instante: new Date().toISOString(),
    tipoDeArtefato: "plano",
    classe: "dados",
  });
  banco.close();
}

test("o Uso da Fabriquinha põe o custo de cada etapa ao lado do que o Auditor abriu dela, com o custo de escrever cada artefato", async ({
  pagina,
  fabriquinha,
}, info) => {
  semearUsoDeDoisProjetos(fabriquinha.raiz);
  await pagina.reload();
  await pagina.getByRole("navigation", { name: "Páginas" }).getByRole("link", { name: "Uso da Fabriquinha" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/uso`);
  await expect(pagina).toHaveTitle("Uso da Fabriquinha · Fabriquinha");
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Uso da Fabriquinha");

  const resumoDoPeriodo = pagina.getByRole("region", { name: "Resumo do período" });
  await expect(resumoDoPeriodo).toContainText(/Custo do período\s*US\$ 53,00\s*3 execuções/);
  await expect(resumoDoPeriodo).toContainText(/O que você abriu delas\s*1\s*de 1\s*100% dos artefatos que entregaram/);
  await expect(resumoDoPeriodo).toContainText(/Etapas sem nada aberto\s*0\s*de 1/);

  const etapa = (nome: string) => pagina.locator(`details[data-etapa="${nome}"]`);
  await expect(etapa("planejar").locator("summary")).toHaveText(
    /Planejar\s*aprovação do planejamento\s*1 execução · entregou 1 artefato\s*US\$ 8,00\s*1 de 1/,
  );
  await expect(etapa("implementar").locator("summary")).toHaveText(
    /Implementar\s*2 execuções · não entregou artefato\s*US\$ 45,00\s*nada a abrir/,
  );
  await expect(await linhaDoArtefatoNoUso(pagina, "planejar", "plano")).toHaveText(
    /Plano\s*escrito pelo agente\s*1 de 1\s*0 de 1\s*≈ US\$ 1,00\s*100,0 mil tokens/,
  );

  await fotografar(pagina, info, "uso-da-fabriquinha-fluxo");

  const etapasNaOrdemDaPagina = () =>
    pagina.locator("details[data-etapa]").evaluateAll((etapas) => etapas.map((daLista) => daLista.dataset.etapa));
  expect((await etapasNaOrdemDaPagina()).slice(0, 3)).toEqual(["entender_e_desenhar", "planejar", "implementar"]);
  await pagina.getByRole("button", { name: "Maior custo primeiro" }).click();
  await expect(pagina.getByRole("button", { name: "Maior custo primeiro" })).toHaveAttribute("aria-pressed", "true");
  expect((await etapasNaOrdemDaPagina()).slice(0, 2)).toEqual(["implementar", "planejar"]);
  await expect(etapa("planejar")).toHaveAttribute("open", "");

  await pagina.getByLabel("Projeto").selectOption("site");
  await expect(etapa("implementar").locator("summary")).toHaveText(/Implementar\s*1 execução.*US\$ 5,00/s);
  await expect(etapa("planejar").locator("summary")).toHaveText(
    /Planejar\s*aprovação do planejamento\s*sem execução no período · não entregou artefato\s*sem custo\s*nada a abrir/,
  );
  await expect(etapa("planejar")).toHaveAttribute("open", "");
  await expect(resumoDoPeriodo).toContainText(/Custo do período\s*US\$ 5,00\s*1 execução/);
});
