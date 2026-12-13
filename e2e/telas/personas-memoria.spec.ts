/**
 * Memória da persona em /personas/:id (I-348): lista, edita, cria, apaga e reverte arquivos, o link da origem
 * reprocessamento, as entradas pendentes e o erro da API ao lado do nome do arquivo.
 */
import { gravarAgregadoPronto, montarAgregadoDemanda } from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import {
  criarArquivoDaMemoria,
  editarArquivoDaMemoria,
  registrarEntradaDaMemoria,
} from "../../src/modulos/sessoes/publico.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, projeto, test, type Fabriquinha } from "../apoio.ts";

const DESENVOLVIMENTO = 1;
const EM = "2026-10-11T12:00:00.000Z";
const PRIMEIRA_LINHA = "Rodar o check antes de commitar";

const semear = (fabriquinha: Fabriquinha, preparar: (banco: ReturnType<typeof abrirBancoDaFabriquinha>) => void) => {
  projeto(fabriquinha.raiz);
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  preparar(banco);
  banco.close();
};

const semearTestesNaVersaoDois = (fabriquinha: Fabriquinha): void => {
  semear(fabriquinha, (banco) => {
    criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", `${PRIMEIRA_LINHA}\nsegunda linha`, EM);
    editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", `${PRIMEIRA_LINHA}\nterceira linha`, EM);
  });
};

test("a seção Memória lista o arquivo com primeira linha, versão, origem e instante (CA-1)", async ({
  pagina,
  fabriquinha,
}) => {
  semearTestesNaVersaoDois(fabriquinha);
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  const linha = pagina.locator("table.tabela-memoria tbody tr");
  await expect(linha).toHaveCount(1);
  await expect(linha).toContainText("testes.md");
  await expect(linha).toContainText(PRIMEIRA_LINHA);
  await expect(linha.locator("td").nth(2)).toHaveText("2");
  await expect(linha.locator("td").nth(3)).toHaveText("usuario");
  await expect(linha.locator("time")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
});

test("salvar cria a versão 3 de origem usuario e reverter a versão 1 cria a 4 de origem reversao (CA-2, CA-5)", async ({
  pagina,
  fabriquinha,
}) => {
  semearTestesNaVersaoDois(fabriquinha);
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  await pagina.getByRole("button", { name: "testes.md" }).click();
  await pagina.getByLabel("Conteúdo de testes.md").fill("texto novo da versão 3");
  await pagina.getByRole("button", { name: "Salvar" }).click();

  const linha = pagina.locator("table.tabela-memoria tbody tr");
  await expect(linha.locator("td").nth(2)).toHaveText("3");
  await expect(linha.locator("td").nth(3)).toHaveText("usuario");
  const lida = await pagina.request.get(
    `${fabriquinha.base}/api/personas/${String(DESENVOLVIMENTO)}/memoria/testes.md`,
  );
  expect(await lida.json()).toMatchObject({ versao: 3, conteudo: "texto novo da versão 3" });

  const versoes = pagina.locator(".historico-da-memoria > li");
  await expect(versoes).toHaveCount(3);
  await expect(versoes.first().getByRole("button", { name: "Reverter" })).toHaveCount(0);
  await versoes.last().getByRole("button", { name: "Reverter" }).click();

  await expect(linha.locator("td").nth(2)).toHaveText("4");
  await expect(linha.locator("td").nth(3)).toContainText("reversao");
  await expect(pagina.getByLabel("Conteúdo de testes.md")).toHaveValue(`${PRIMEIRA_LINHA}\nsegunda linha`);
  await expect(pagina.locator(".historico-da-memoria > li").first()).toContainText("versão 4");
});

test("o nome inválido mostra o erro da API ao lado do campo e nada é gravado; depois cria e apaga com confirmação (CA-3, CA-4, CA-9)", async ({
  pagina,
  fabriquinha,
}) => {
  semearTestesNaVersaoDois(fabriquinha);
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  const linhas = pagina.locator("table.tabela-memoria tbody tr");

  await pagina.getByLabel("Nome do arquivo novo").fill("Notas Gerais.md");
  await pagina.getByLabel("Conteúdo do arquivo novo").fill("anotações");
  await pagina.getByRole("button", { name: "Criar arquivo" }).click();
  const campoDoNome = pagina.locator(".campo", { has: pagina.getByLabel("Nome do arquivo novo") });
  await expect(campoDoNome.locator(".msg-erro")).not.toBeEmpty();
  await expect(pagina.getByLabel("Nome do arquivo novo")).toHaveAttribute("aria-invalid", "true");
  await expect(linhas).toHaveCount(1);
  await pagina.reload();
  await expect(linhas).toHaveCount(1);

  await pagina.getByLabel("Nome do arquivo novo").fill("commits.md");
  await pagina.getByLabel("Conteúdo do arquivo novo").fill("Mensagem no imperativo");
  await pagina.getByRole("button", { name: "Criar arquivo" }).click();
  await expect(linhas).toHaveCount(2);
  const commits = pagina.locator("table.tabela-memoria tbody tr", { hasText: "commits.md" });
  await expect(commits.locator("td").nth(2)).toHaveText("1");

  await commits.getByRole("button", { name: "commits.md" }).click();
  pagina.once("dialog", (dialogo) => {
    void dialogo.accept();
  });
  await pagina.getByRole("button", { name: "Apagar" }).click();
  await expect(linhas).toHaveCount(1);
  await expect(pagina.locator("table.tabela-memoria")).not.toContainText("commits.md");
});

test("a versão de origem reprocessamento leva à página da demanda (CA-6)", async ({ pagina, fabriquinha }) => {
  semear(fabriquinha, (banco) => {
    criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", PRIMEIRA_LINHA, EM);
    banco
      .prepare(
        `INSERT INTO versao_memoria_persona (persona_id, arquivo, versao, conteudo, origem, referencia, em)
         VALUES (?, 'testes.md', 2, 'reprocessado', 'reprocessamento', 'I-12', ?)`,
      )
      .run(DESENVOLVIMENTO, EM);
    gravarAgregadoPronto(banco, montarAgregadoDemanda("I-12", "concluida"));
  });
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  await pagina.getByRole("button", { name: "testes.md" }).click();
  await pagina.locator(".historico-da-memoria").getByRole("link", { name: "I-12" }).first().click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/demandas/I-12`);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("demanda I-12");
});

test("as entradas pendentes mostram fonte, texto, instante e o link para a origem (CA-7)", async ({
  pagina,
  fabriquinha,
}) => {
  semear(fabriquinha, (banco) => {
    registrarEntradaDaMemoria(banco, {
      persona_id: DESENVOLVIMENTO,
      fonte: "reprovacao_gate",
      texto: "faltou teste do caso vazio",
      demanda_id: "I-12",
      rodada_id: 1,
      em: EM,
    });
    registrarEntradaDaMemoria(banco, {
      persona_id: DESENVOLVIMENTO,
      fonte: "aprendizado",
      texto: "o lint roda antes do teste",
      demanda_id: "I-12",
      rodada_id: 1,
      ticket_id: 2,
      em: EM,
    });
  });
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  const pendentes = pagina.locator(".entradas-da-memoria > li");
  await expect(pendentes).toHaveCount(2);
  await expect(pendentes.nth(0)).toContainText("reprovacao_gate");
  await expect(pendentes.nth(0)).toContainText("faltou teste do caso vazio");
  await expect(pendentes.nth(0).locator("time")).toHaveAttribute("datetime", EM);
  await expect(pendentes.nth(0).getByRole("link", { name: "I-12.R1" })).toHaveAttribute(
    "href",
    "/demandas/I-12#I-12.R1",
  );
  await expect(pendentes.nth(1)).toContainText("aprendizado");
  await expect(pendentes.nth(1).getByRole("link", { name: "I-12.T2" })).toHaveAttribute(
    "href",
    "/demandas/I-12#I-12.T2",
  );
});
