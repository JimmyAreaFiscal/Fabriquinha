import assert from "node:assert/strict";
import { test } from "node:test";
import { ENDERECO_DOS_EVENTOS, type EventoDeArtefatoMedido, medirArtefato, medirVisita } from "./medicao.ts";

const abertura: EventoDeArtefatoMedido = {
  tipo: "abertura_de_artefato",
  demanda: "I-1",
  tipoDeArtefato: "desenho_solucao",
  anexo: "abc",
  classe: "html",
};

test("medirArtefato manda o evento em JSON ao endereço dos eventos, sem esperar", async () => {
  const enviados: { endereco: string; dados: BodyInit | null | undefined }[] = [];
  medirArtefato(abertura, {
    sendBeacon: (endereco, dados) => {
      enviados.push({ endereco: String(endereco), dados });
      return true;
    },
  });
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0]?.endereco, ENDERECO_DOS_EVENTOS);
  const blob = enviados[0].dados;
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, "application/json");
  assert.deepEqual(JSON.parse(await blob.text()), abertura);
});

test("medirArtefato não lança quando o sendBeacon falha ou não existe", () => {
  assert.doesNotThrow(() => {
    medirArtefato(abertura, {
      sendBeacon: () => {
        throw new Error("rede");
      },
    });
  });
  assert.doesNotThrow(() => {
    medirArtefato(abertura, {} as Pick<Navigator, "sendBeacon">);
  });
});

test("medirArtefato usa o navigator da página quando nenhum é passado", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const enviados: string[] = [];
  Object.defineProperty(globalThis, "navigator", {
    value: {
      sendBeacon: (endereco: string) => {
        enviados.push(endereco);
        return true;
      },
    },
    configurable: true,
  });
  try {
    medirArtefato(abertura);
  } finally {
    if (original) Object.defineProperty(globalThis, "navigator", original);
  }
  assert.deepEqual(enviados, [ENDERECO_DOS_EVENTOS]);
});

test("medirVisita manda o evento de visita em JSON ao mesmo endereço e não lança quando o envio falha", () => {
  const enviados: string[] = [];
  medirVisita(
    { tipo: "fim_da_visita", visita: "v1" },
    {
      sendBeacon: (endereco) => {
        enviados.push(String(endereco));
        return true;
      },
    },
  );
  assert.deepEqual(enviados, [ENDERECO_DOS_EVENTOS]);
  assert.doesNotThrow(() => {
    medirVisita({ tipo: "fim_da_visita", visita: "v1" }, {} as Pick<Navigator, "sendBeacon">);
  });
});
