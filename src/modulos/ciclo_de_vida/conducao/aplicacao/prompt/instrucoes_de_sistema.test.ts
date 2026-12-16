import assert from "node:assert/strict";
import { test } from "node:test";
import { instrucoesDeSistemaDoTicket } from "./instrucoes_de_sistema.ts";
import type { ContextoDoPrompt } from "./contexto_do_prompt.ts";

const persona = { nome: "Desenvolvimento", papel: "Implementa", prompt_base: "Seja direto." };
const contexto = (campos: Partial<ContextoDoPrompt> = {}) => campos as ContextoDoPrompt;

test("pede leitura por faixa, edit em vez de heredoc e exploração delegada ao Explore", () => {
  assert.match(instrucoesDeSistemaDoTicket(contexto()), /## Leitura e edição.*offset.*`edit`.*`Explore`/s);
});

test("proíbe kill por padrão de nome e ensina a encerrar pelo PID", () => {
  assert.match(
    instrucoesDeSistemaDoTicket(contexto()),
    /## Encerrar processos.*`pkill`, `killall`, `pgrep -f`.*`kill <PID>`.*`timeout`/s,
  );
});

test("CA-6: a persona recebe a seção do lembrar e nenhuma citação do registrar; sem persona, a seção não existe", () => {
  const comPersona = instrucoesDeSistemaDoTicket(contexto({ persona }));
  assert.match(comPersona, /## Lembrar de experiências anteriores\n\n.*fabriquinha memoria lembrar --situacao/);
  assert.doesNotMatch(comPersona, /memoria registrar|Aprendizado/);
  assert.doesNotMatch(instrucoesDeSistemaDoTicket(contexto()), /memoria lembrar/);
});
