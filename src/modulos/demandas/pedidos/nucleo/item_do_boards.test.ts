import assert from "node:assert/strict";
import { test } from "node:test";
import { exigirItemDoBoardsAceito, exigirNumerosDoBoards } from "./item_do_boards.ts";

test("o azure-devops exige número e conta o repetido uma vez, na ordem; o github só aceita a lista vazia", () => {
  assert.deepEqual(exigirNumerosDoBoards("azure-devops", [7, 3, 7]), [7, 3]);
  assert.throws(() => exigirNumerosDoBoards("azure-devops", []), /informe ao menos um item/);
  assert.deepEqual(exigirNumerosDoBoards("github", []), []);
  assert.throws(() => exigirNumerosDoBoards("github", [7]), /só projeto no Azure DevOps/);
});

test("o item aceito sai sem o estado; o de outro tipo e o removido são recusados", () => {
  const item = { numero: 7, tipo: "Bug", titulo: "T", estado: "Done", link: "https://dev.azure.com/o/p/7" };
  const { estado: _, ...gravado } = item;
  assert.deepEqual(exigirItemDoBoardsAceito(item), gravado);
  assert.throws(() => exigirItemDoBoardsAceito({ ...item, tipo: "User Story" }), /é do tipo User Story/);
  assert.throws(() => exigirItemDoBoardsAceito({ ...item, estado: "Removed" }), /foi removido do Boards/);
});
