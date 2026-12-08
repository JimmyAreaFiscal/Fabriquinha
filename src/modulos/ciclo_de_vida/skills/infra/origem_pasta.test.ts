import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { copiarSkillDaPasta, lerSkillDaPasta } from "./origem_pasta.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "fabriquinha-origem-pasta-")));
after(() => {
  rmSync(base, { recursive: true, force: true });
});

const skillMd = (cabecalho: string) => `---\n${cabecalho}\n---\n\n# Corpo\n`;
let contador = 0;
function criarPasta(arquivos: Record<string, string>): string {
  const pasta = join(base, `skill-${String(++contador)}`);
  for (const [caminho, conteudo] of Object.entries(arquivos)) {
    mkdirSync(join(pasta, caminho, ".."), { recursive: true });
    writeFileSync(join(pasta, caminho), conteudo);
  }
  return pasta;
}

test("lê nome, descrição e SHA-256 em hexadecimal", async () => {
  const pasta = criarPasta({ "SKILL.md": skillMd("name: estilo-da-casa\ndescription: Estilo da casa.") });
  const lida = await lerSkillDaPasta(pasta);
  assert.equal(lida.nome, "estilo-da-casa");
  assert.equal(lida.descricao, "Estilo da casa.");
  assert.match(lida.sha256, /^[0-9a-f]{64}$/);
});

test("o SHA-256 muda quando o SKILL.md ou outro arquivo da pasta muda, e não depende de .git nem de links", async () => {
  const pasta = criarPasta({
    "SKILL.md": skillMd("name: x\ndescription: y"),
    "referencias/guia.md": "guia",
    ".git/config": "a",
  });
  const inicial = (await lerSkillDaPasta(pasta)).sha256;
  writeFileSync(join(pasta, ".git/config"), "b");
  symlinkSync(join(pasta, "SKILL.md"), join(pasta, "atalho.md"));
  assert.equal((await lerSkillDaPasta(pasta)).sha256, inicial);
  writeFileSync(join(pasta, "referencias/guia.md"), "guia 2");
  const aposOutroArquivo = (await lerSkillDaPasta(pasta)).sha256;
  assert.notEqual(aposOutroArquivo, inicial);
  writeFileSync(join(pasta, "SKILL.md"), skillMd("name: x\ndescription: z"));
  assert.notEqual((await lerSkillDaPasta(pasta)).sha256, aposOutroArquivo);
});

test("pasta que não existe: 'pasta não encontrada: <caminho>'", async () => {
  const caminho = join(base, "nao-existe");
  await assert.rejects(lerSkillDaPasta(caminho), new ErroDeRegra(`pasta não encontrada: ${caminho}`));
});

test("caminho que é um arquivo, e não uma pasta, também é 'pasta não encontrada'", async () => {
  const pasta = criarPasta({ "arquivo.txt": "x" });
  const caminho = join(pasta, "arquivo.txt");
  await assert.rejects(lerSkillDaPasta(caminho), new ErroDeRegra(`pasta não encontrada: ${caminho}`));
});

test("pasta sem SKILL.md: 'SKILL.md não encontrado em <caminho>'", async () => {
  const pasta = criarPasta({ "outro.md": "x" });
  await assert.rejects(lerSkillDaPasta(pasta), new ErroDeRegra(`SKILL.md não encontrado em ${pasta}`));
});

test("falha que não é arquivo inexistente sobe como veio", async () => {
  const pasta = criarPasta({ "SKILL.md/arquivo": "x" });
  await assert.rejects(lerSkillDaPasta(pasta), (erro: unknown) => !(erro instanceof ErroDeRegra));
});

test("SKILL.md sem name ou sem description é recusado", async () => {
  const semNome = criarPasta({ "SKILL.md": skillMd("description: y") });
  await assert.rejects(lerSkillDaPasta(semNome), new ErroDeRegra("SKILL.md sem name"));
  const semDescricao = criarPasta({ "SKILL.md": skillMd("name: x") });
  await assert.rejects(lerSkillDaPasta(semDescricao), new ErroDeRegra("SKILL.md sem description"));
});

test("copia a pasta inteira e devolve o SHA-256 da cópia, igual ao da origem", async () => {
  const origem = criarPasta({
    "SKILL.md": skillMd("name: copiada\ndescription: y"),
    "scripts/rodar.sh": "echo oi",
    ".git/config": "ignorado",
  });
  const destino = join(base, "execucao", "skills", "copiada");
  const copiada = await copiarSkillDaPasta(origem, destino);
  assert.equal(copiada.nome, "copiada");
  assert.equal(copiada.sha256, (await lerSkillDaPasta(origem)).sha256);
  assert.equal(readFileSync(join(destino, "scripts/rodar.sh"), "utf8"), "echo oi");
  assert.throws(() => readFileSync(join(destino, ".git/config")));
});

test("copiar de novo recria o destino, sem sobra da cópia anterior", async () => {
  const origem = criarPasta({ "SKILL.md": skillMd("name: recriada\ndescription: y"), "velho.md": "v" });
  const destino = join(base, "execucao", "skills", "recriada");
  await copiarSkillDaPasta(origem, destino);
  rmSync(join(origem, "velho.md"));
  const segunda = await copiarSkillDaPasta(origem, destino);
  assert.equal(segunda.sha256, (await lerSkillDaPasta(origem)).sha256);
  assert.throws(() => readFileSync(join(destino, "velho.md")));
});

test("origem inválida não toca no destino", async () => {
  const destino = join(base, "execucao", "skills", "intacta");
  mkdirSync(destino, { recursive: true });
  writeFileSync(join(destino, "marca"), "x");
  await assert.rejects(copiarSkillDaPasta(join(base, "nao-existe"), destino), ErroDeRegra);
  assert.equal(readFileSync(join(destino, "marca"), "utf8"), "x");
});
