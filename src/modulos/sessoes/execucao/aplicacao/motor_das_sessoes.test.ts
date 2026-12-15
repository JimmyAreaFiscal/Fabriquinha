import assert from "node:assert/strict";
import { test } from "node:test";
import type { Ambiente } from "../../../ambiente/publico.ts";
import type { Harness, LancamentoDoTicket } from "../../harness/publico.ts";
import { MotorDasSessoes } from "./motor_das_sessoes.ts";

const harnessQueRecusaComo = (nome: string): Harness =>
  ({
    lancar: () => {
      throw new Error(`recusado pelo ${nome}`);
    },
  }) as unknown as Harness;

const lancamento = (harness?: LancamentoDoTicket["harness"]): LancamentoDoTicket => ({
  tipo: "ticket",
  raiz: "raiz",
  sessao: "s-escolha",
  dir: "dir",
  skills: [],
  ferramentas: [],
  modelo: undefined,
  modo: "autonomo",
  repositorio: "repositorio",
  ...(harness && { harness }),
});

async function quemRodouO(lancamentoDoTicket: LancamentoDoTicket): Promise<string> {
  const motor = new MotorDasSessoes(harnessQueRecusaComo("pi"), harnessQueRecusaComo("claude-code"));
  const ambiente = {} as Ambiente;
  const recusa = await motor
    .lancarExecucao({
      execucao: { id: "e-escolha", sessao: "s-escolha", modo: "autonomo" },
      lancamento: lancamentoDoTicket,
      cwd: "cwd",
      ambiente,
      log: "log",
      prompt: undefined,
      limiteMin: 1,
      aoLancar: () => undefined,
    })
    .catch((erro: unknown) => erro);
  return (recusa as Error).message;
}

test("o harness do projeto no lançamento escolhe o adapter: claude-code roda o Claude Code, pi ou ausente rodam o pi", async () => {
  assert.equal(await quemRodouO(lancamento("claude-code")), "recusado pelo claude-code");
  assert.equal(await quemRodouO(lancamento("pi")), "recusado pelo pi");
  assert.equal(await quemRodouO(lancamento()), "recusado pelo pi");
});
