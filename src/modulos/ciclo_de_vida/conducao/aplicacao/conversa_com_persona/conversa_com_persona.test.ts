import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as dormir } from "node:timers/promises";
import { donoDaConversa } from "./dono_da_conversa.ts";
import { fabricaDeBancosTemporarios } from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import { INSTANTE_DO_CENARIO } from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { instalarPiFalso } from "../../../../../../apoio-testes/falsos/pi_falso.ts";
import { carregarSessoesDoDono, pastasDoProcesso } from "../../../../../../apoio-testes/sessoes_de_teste.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { buscarPersona, editarArquivoDaMemoria } from "../../../../sessoes/publico.ts";
import { conversarComPersona } from "./conversa_com_persona.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const DESENVOLVIMENTO = 1;
const relogio = relogioFixo(INSTANTE_DO_CENARIO);
const memoriaDe30Linhas = Array.from({ length: 30 }, (_, i) => `- [E ${String(i + 1)}] regra ${String(i + 1)}`).join(
  "\n",
);

test("CA-2: lança a sessão interativa nova da persona, sem demanda, ticket nem worktree, com o prompt da conversa", async () => {
  const { banco, raiz } = abrirBancoTemporario();
  const piFalso = instalarPiFalso(raiz).roteirizar([{ resposta: "", usuario: false }]);
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", memoriaDe30Linhas, INSTANTE_DO_CENARIO);
  const modulos = modulosDoCicloDeTeste(banco);
  const persona = buscarPersona(banco, DESENVOLVIMENTO);

  const { sessao_id, fim } = conversarComPersona(modulos, DESENVOLVIMENTO, relogio);
  while (piFalso.prompts().length === 0) await dormir(20);

  const { sessoes, execucoes } = carregarSessoesDoDono(banco, donoDaConversa(DESENVOLVIMENTO));
  assert.deepEqual(
    sessoes.map((sessao) => [sessao.id, sessao.modo, sessao.dono]),
    [[sessao_id, "interativo", { tipo: "persona", id: String(DESENVOLVIMENTO) }]],
  );
  const [execucao] = execucoes;
  assert.deepEqual(
    [execucao?.persona_id, execucao?.configuracao_agente],
    [DESENVOLVIMENTO, { modelo: persona?.modelo, effort: persona?.effort }],
  );
  const { dir } = pastasDoProcesso(raiz, execucao?.id ?? "");
  const [chamada] = piFalso.prompts();
  assert.equal(chamada?.cwd, dir);
  assert.deepEqual(readdirSync(join(dir, "memoria")), ["memoria.md"]);
  assert.ok(chamada.prompt.startsWith(persona?.prompt_base ?? ""));
  assert.ok(chamada.prompt.includes(`inteiro:\n\n${memoriaDe30Linhas}`));
  assert.match(
    chamada.prompt,
    /`fabriquinha memoria lembrar[\s\S]*`fabriquinha memoria refletir[\s\S]*`fabriquinha memoria aprender/,
  );

  await modulos.sessoes.encerrar(execucao?.id ?? "");
  await fim;
});

test("CA-7: a persona que não existe é recusada e nenhuma sessão é criada", () => {
  const { banco } = abrirBancoTemporario();
  assert.throws(() => conversarComPersona(modulosDoCicloDeTeste(banco), 999, relogio), {
    name: "ErroDeInexistente",
    message: "a persona não existe (confira a persona)",
  });
  assert.deepEqual(banco.prepare("SELECT id FROM trabalho_agentico").all(), []);
});
