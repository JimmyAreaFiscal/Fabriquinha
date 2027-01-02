import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { hospedagemFalsa } from "../../../../../apoio-testes/falsos/hospedagem_falsa.ts";
import { criarRepositorioDeTeste, ocuparAFilaDoProjeto } from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { naFilaDoProjeto } from "../../git/publico.ts";
import { plataformaNaFila } from "./plataforma_na_fila.ts";

const temporario = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-plataforma-na-fila-")));
const hospedagem = hospedagemFalsa(temporario);
beforeEach(() => {
  hospedagem.zerar();
});
after(() => {
  rmSync(temporario, { recursive: true, force: true });
});

const esperarOsComandosQueEscaparem = () => new Promise((resolver) => setTimeout(resolver, 100));

test("nenhuma chamada da plataforma sai com a fila git ocupada; liberada, todas concluem e a fila segue utilizável", async () => {
  const { projeto, raiz, repo } = criarRepositorioDeTeste();
  hospedagem.abrirPr({
    head: "feature",
    base: "integracao",
    titulo: "t",
    corpo: "c",
    estado: "aberto",
    comentarios: [{ autor: "ana", texto: "revise" }],
  });
  const pr = { id: "1", url: "u", estado: "aberto", corpo: "c", base: "integracao", deFork: false } as const;
  const check = { nome: "ci", url: "https://github.com/org/loja/actions/runs/1/job/42" };
  const plataforma = plataformaNaFila(raiz, projeto);
  const liberar = await ocuparAFilaDoProjeto(raiz, projeto.nome);

  const chamadas = Promise.allSettled([
    plataforma.listar(repo, "feature"),
    plataforma.criar(repo, "integracao", "outra", "t", "c"),
    plataforma.atualizar(repo, pr, "t2", "c2"),
    plataforma.reabrir(repo, "1"),
    plataforma.ler(repo, "1"),
    plataforma.integrar(repo, "1"),
    plataforma.situacao(repo, "1"),
    plataforma.comentariosAbertos(repo, "1"),
    plataforma.logDoCheckFalho(repo, "1", check),
    plataforma.causaDoCheckFalho(repo, "1", check),
    plataforma.repetirChecks(repo, "1", [check]),
    plataforma.responderThread(repo, "1", "T1", "Corrigido no commit abc1234"),
    plataforma.resolverThread(repo, "1", "T1", "corrigido"),
  ]);
  await esperarOsComandosQueEscaparem();
  assert.deepEqual(hospedagem.chamadas(), []);

  await liberar();
  const resultados = await chamadas;
  assert.equal(resultados.length, 13);
  assert.deepEqual(
    hospedagem.chamadas().map(({ args }) => args.slice(0, 2).join(" ")),
    [
      "pr list",
      "pr create",
      "api repos/{owner}/{repo}/pulls/1",
      "pr reopen",
      "pr view",
      "pr merge",
      "pr view",
      "api graphql",
      "run view",
      "pr view",
      "run rerun",
      "api graphql",
      "api graphql",
    ],
  );
  assert.equal(await naFilaDoProjeto(raiz, projeto.nome, () => Promise.resolve("livre")), "livre");
  assert.equal((await plataforma.listar(repo, "feature")).length, 1);
});

test("o vínculo de itens espera a fila git, e só a plataforma do Azure DevOps o oferece", async () => {
  const { projeto, raiz, repo } = criarRepositorioDeTeste();
  hospedagem.abrirPr({ head: "feature", base: "integracao", titulo: "t", corpo: "c", estado: "aberto" });
  assert.equal(plataformaNaFila(raiz, projeto).vincularItens, undefined);
  const { vincularItens } = plataformaNaFila(raiz, { ...projeto, hospedagem: "azure-devops" });
  assert(vincularItens !== undefined);
  const liberar = await ocuparAFilaDoProjeto(raiz, projeto.nome);

  const vinculo = vincularItens(repo, "1", [42]);
  await esperarOsComandosQueEscaparem();
  assert.deepEqual(hospedagem.chamadas(), []);

  await liberar();
  await vinculo;
  assert.deepEqual(hospedagem.prs()[0]?.itens, [42]);
});

test("a leitura do item do Boards espera a fila git, e só a plataforma do Azure DevOps a oferece", async () => {
  const { projeto, raiz, repo } = criarRepositorioDeTeste();
  hospedagem.semearItem(42, { tipo: "Bug", titulo: "t", estado: "New" });
  assert.equal(plataformaNaFila(raiz, projeto).itemDoBoards, undefined);
  const { itemDoBoards } = plataformaNaFila(raiz, { ...projeto, hospedagem: "azure-devops" });
  assert(itemDoBoards !== undefined);
  const liberar = await ocuparAFilaDoProjeto(raiz, projeto.nome);

  const leitura = itemDoBoards(repo, 42);
  await esperarOsComandosQueEscaparem();
  assert.deepEqual(hospedagem.chamadas(), []);

  await liberar();
  assert.equal((await leitura).numero, 42);
});
