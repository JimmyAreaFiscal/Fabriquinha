import assert from "node:assert/strict";
import { test } from "node:test";
import { type EntradaDoGate } from "../../processo/publico.ts";
import { conferirDefeitosEConferencia } from "./conferencia_dos_defeitos.ts";

const DEFEITOS = [
  { id: "D-1", descricao: "falha", caso_concreto: "src/a.ts:1 devolve vazio", criterio: "CA-1" },
  { id: "D-2", descricao: "vaza", caso_concreto: "src/b.ts:2 imprime o token" },
];
const conferenciaDe = (...situacoes: ("corrigido" | "persiste")[]) =>
  situacoes.map((situacao, i) => ({ id: `D-${String(i + 1)}`, situacao, como_conferido: "rodei o caso" }));
const conferir = (entrada: object, idsDosDefeitosAnteriores: string[] = []) => {
  conferirDefeitosEConferencia(entrada as EntradaDoGate, {
    revisao: "a revisão da rodada",
    alvoDaReprovacao: "a rodada",
    idsDosDefeitosAnteriores,
  });
};

test("reprovar sem defeitos é recusado com o nome da revisão", () => {
  assert.throws(() => {
    conferir({ resultado: "reprovado", motivo: "m" });
  }, /reprovar a revisão da rodada exige --defeitos/);
});

test("aprovar com defeitos é recusado", () => {
  assert.throws(() => {
    conferir({ resultado: "aprovado", defeitos: DEFEITOS });
  }, /aprovar não leva --defeitos/);
});

test("reprovar com defeitos e sem reprovação anterior passa", () => {
  assert.doesNotThrow(() => {
    conferir({ resultado: "reprovado", motivo: "m", defeitos: DEFEITOS });
  });
});

test("aprovar sem reprovação anterior e sem conferência passa", () => {
  assert.doesNotThrow(() => {
    conferir({ resultado: "aprovado" });
  });
});

test("a conferência que não cita um defeito anterior é recusada", () => {
  assert.throws(() => {
    conferir({ resultado: "aprovado", conferencia: conferenciaDe("corrigido") }, ["D-1", "D-2"]);
  }, /a conferência não cita D-2/);
  assert.throws(() => {
    conferir({ resultado: "aprovado" }, ["D-1", "D-2"]);
  }, /a conferência não cita D-1, D-2/);
});

test("a conferência que cita defeito que a reprovação anterior não tem é recusada", () => {
  assert.throws(() => {
    conferir({ resultado: "aprovado", conferencia: conferenciaDe("corrigido", "corrigido") }, ["D-1"]);
  }, /a conferência cita D-2, que a reprovação anterior não tem \(confira só D-1\)/);
  assert.throws(() => {
    conferir({ resultado: "aprovado", conferencia: conferenciaDe("corrigido") });
  }, /confira só nenhum defeito/);
});

test("aprovar com defeito que persiste é recusado e reprovar com ele passa", () => {
  const conferencia = conferenciaDe("corrigido", "persiste");
  assert.throws(() => {
    conferir({ resultado: "aprovado", conferencia }, ["D-1", "D-2"]);
  }, /não aprova com D-2 que persiste \(reprove a rodada com os defeitos\)/);
  assert.doesNotThrow(() => {
    conferir({ resultado: "reprovado", motivo: "m", defeitos: DEFEITOS, conferencia }, ["D-1", "D-2"]);
  });
});

test("aprovar com todos os defeitos corrigidos passa", () => {
  assert.doesNotThrow(() => {
    conferir({ resultado: "aprovado", conferencia: conferenciaDe("corrigido", "corrigido") }, ["D-1", "D-2"]);
  });
});
