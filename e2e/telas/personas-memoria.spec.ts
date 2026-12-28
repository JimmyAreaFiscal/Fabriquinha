/**
 * Memória da persona em /personas/:id (I-348, I-386): o `memoria.md` único, editar, histórico e reverter, sem criar
 * nem apagar arquivo, o link da origem reprocessamento e as entradas pendentes.
 */
import { gravarAgregadoPronto, montarAgregadoDemanda } from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { editarArquivoDaMemoria, registrarEntradaDaMemoria } from "../../src/modulos/sessoes/publico.ts";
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

const semearMemoriaNaVersaoDois = (fabriquinha: Fabriquinha): void => {
  semear(fabriquinha, (banco) => {
    editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", `${PRIMEIRA_LINHA}\nsegunda linha`, EM);
    editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", `${PRIMEIRA_LINHA}\nterceira linha`, EM);
  });
};

test("a seção Memória lista o arquivo com primeira linha, versão, origem e instante (CA-1)", async ({
  pagina,
  fabriquinha,
}) => {
  semearMemoriaNaVersaoDois(fabriquinha);
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  const linha = pagina.locator("table.tabela-memoria tbody tr");
  await expect(linha).toHaveCount(1);
  await expect(linha).toContainText("memoria.md");
  await expect(linha).toContainText(PRIMEIRA_LINHA);
  await expect(linha.locator("td").nth(2)).toHaveText("2");
  await expect(linha.locator("td").nth(3)).toHaveText("usuario");
  await expect(linha.locator("time")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
});

test("salvar cria a versão 3 de origem usuario e reverter a versão 1 cria a 4 de origem reversao (CA-2, CA-5)", async ({
  pagina,
  fabriquinha,
}) => {
  semearMemoriaNaVersaoDois(fabriquinha);
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  await pagina.getByRole("button", { name: "memoria.md" }).click();
  await pagina.getByLabel("Conteúdo de memoria.md").fill("texto novo da versão 3");
  await pagina.getByRole("button", { name: "Salvar" }).click();

  const linha = pagina.locator("table.tabela-memoria tbody tr");
  await expect(linha.locator("td").nth(2)).toHaveText("3");
  await expect(linha.locator("td").nth(3)).toHaveText("usuario");
  const lida = await pagina.request.get(
    `${fabriquinha.base}/api/personas/${String(DESENVOLVIMENTO)}/memoria/memoria.md`,
  );
  expect(await lida.json()).toMatchObject({ versao: 3, conteudo: "texto novo da versão 3" });

  const versoes = pagina.locator(".historico-da-memoria > li");
  await expect(versoes).toHaveCount(3);
  await expect(versoes.first().getByRole("button", { name: "Reverter" })).toHaveCount(0);
  await versoes.last().getByRole("button", { name: "Reverter" }).click();

  await expect(linha.locator("td").nth(2)).toHaveText("4");
  await expect(linha.locator("td").nth(3)).toContainText("reversao");
  await expect(pagina.getByLabel("Conteúdo de memoria.md")).toHaveValue(`${PRIMEIRA_LINHA}\nsegunda linha`);
  await expect(pagina.locator(".historico-da-memoria > li").first()).toContainText("versão 4");
});

const recusasDosLimites = [
  {
    criterio: "CA-9",
    conteudo: `## Erros a evitar\n${"a".repeat(1983)}`,
    motivo: '"## Erros a evitar" em 1 caractere',
  },
  { criterio: "CA-10", conteudo: "linha\n".repeat(101), motivo: "passou 1 linha do limite de 100" },
];

for (const { criterio, conteudo, motivo } of recusasDosLimites) {
  test(`salvar acima do limite mostra o erro no editor e mantém a versão (${criterio})`, async ({
    pagina,
    fabriquinha,
  }) => {
    semearMemoriaNaVersaoDois(fabriquinha);
    await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
    await pagina.getByRole("button", { name: "memoria.md" }).click();
    await pagina.getByLabel("Conteúdo de memoria.md").fill(conteudo);
    await pagina.getByRole("button", { name: "Salvar" }).click();

    await expect(pagina.locator("#memoria-editar-conteudo-erro")).toContainText(motivo);
    await expect(pagina.getByLabel("Conteúdo de memoria.md")).toHaveValue(conteudo);
    await expect(pagina.locator("table.tabela-memoria tbody tr td").nth(2)).toHaveText("2");
    await expect(pagina.locator(".historico-da-memoria > li")).toHaveCount(2);
  });
}

test("a tela mostra só o memoria.md para editar, sem Novo arquivo nem Apagar (CA-8)", async ({
  pagina,
  fabriquinha,
}) => {
  semearMemoriaNaVersaoDois(fabriquinha);
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  await expect(pagina.locator("table.tabela-memoria tbody tr")).toHaveCount(1);
  await pagina.getByRole("button", { name: "memoria.md" }).click();
  await expect(pagina.getByLabel("Conteúdo de memoria.md")).toBeVisible();
  await expect(pagina.locator(".historico-da-memoria > li")).toHaveCount(2);
  await expect(pagina.getByRole("button", { name: "Reverter" })).toHaveCount(1);
  await expect(pagina.getByText("Novo arquivo")).toHaveCount(0);
  await expect(pagina.getByRole("button", { name: "Apagar" })).toHaveCount(0);
});

test("a versão de origem reprocessamento leva à página da demanda (CA-6)", async ({ pagina, fabriquinha }) => {
  semear(fabriquinha, (banco) => {
    editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", PRIMEIRA_LINHA, EM);
    banco
      .prepare(
        `INSERT INTO versao_memoria_persona (persona_id, arquivo, versao, conteudo, origem, referencia, em)
         VALUES (?, 'memoria.md', 2, 'reprocessado', 'reprocessamento', 'I-12', ?)`,
      )
      .run(DESENVOLVIMENTO, EM);
    gravarAgregadoPronto(banco, montarAgregadoDemanda("I-12", "concluida"));
  });
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  await pagina.getByRole("button", { name: "memoria.md" }).click();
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
