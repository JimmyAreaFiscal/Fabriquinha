import assert from "node:assert/strict";
import { test } from "node:test";
import type { SistemaDoPlaneta } from "../sistema/sistema.ts";
import {
  caixaDaVista,
  CameraDoCeu,
  escalaDosRotulos,
  type PalcoDoCeu,
  ZOOM_MAXIMO,
  ZOOM_MINIMO,
  zoomParaEnquadrar,
  zoomQueEncheAAlturaDoPalco,
} from "./camera.ts";

const palco = (resto: Partial<PalcoDoCeu> = {}): PalcoDoCeu => ({
  largura: 1200,
  altura: 600,
  cobertoADireita: 0,
  cobertoEmbaixo: 0,
  ...resto,
});

const sistema = (resto: Partial<SistemaDoPlaneta> = {}): SistemaDoPlaneta => ({
  nivel: 0,
  raio: 8,
  satelites: [],
  mostraLuas: false,
  raioComLuas: 8,
  raioDaOrbitaDosSatelites: 0,
  extensao: 8,
  metadeDaAltura: 8,
  ...resto,
});

const quaseIgual = (obtido: number, esperado: number, tolerancia = 0.01): void => {
  assert.ok(Math.abs(obtido - esperado) < tolerancia, `${String(obtido)} não é perto de ${String(esperado)}`);
};

const avancarAteAssentar = (
  camera: CameraDoCeu,
  planetaSeguido: { x: number; y: number } | undefined,
  noPalco = palco(),
) => {
  for (let quadro = 0; quadro < 400; quadro += 1) camera.avancar(16, planetaSeguido, noPalco);
};

test("a vista vira o viewBox do SVG; os rótulos crescem menos que o zoom e têm o mesmo tamanho em qualquer palco", () => {
  assert.equal(caixaDaVista({ zoom: 1, centro: { x: 600, y: 300 } }), "0.000 0.000 1200.000 600.000");
  assert.equal(caixaDaVista({ zoom: 2, centro: { x: 450, y: 225 } }), "150.000 75.000 600.000 300.000");
  const palcoDeReferencia = palco({ largura: 1080, altura: 540 });
  assert.equal(escalaDosRotulos(1, palcoDeReferencia), 1);
  quaseIgual(escalaDosRotulos(10, palcoDeReferencia), 7.943);
  quaseIgual(escalaDosRotulos(1, palco({ largura: 360, altura: 450 })), 1 / 3);
  quaseIgual(escalaDosRotulos(1, palco({ largura: 2160, altura: 1080 })), 2);
  assert.equal(escalaDosRotulos(1, palco({ largura: 0, altura: 0 })), 1);
});

test("o enquadramento aproxima até o sistema do planeta caber: sozinho fica grande, com luas e dependentes, menor", () => {
  quaseIgual(zoomParaEnquadrar(sistema(), palco()), 15.24);
  quaseIgual(zoomParaEnquadrar(sistema({ nivel: 1, raio: 5 }), palco()), 14.78);
  quaseIgual(zoomParaEnquadrar(sistema({ mostraLuas: true, raioComLuas: 28, extensao: 28 }), palco()), 9.99);
  quaseIgual(zoomParaEnquadrar(sistema({ satelites: ["I-2"], extensao: 60 }), palco()), 5.74);
});

test("o enquadramento usa só a parte do palco que o painel não cobre e fica entre o zoom mínimo e o máximo", () => {
  quaseIgual(zoomParaEnquadrar(sistema({ satelites: ["I-2"], extensao: 60 }), palco({ cobertoADireita: 900 })), 2.28);
  quaseIgual(zoomParaEnquadrar(sistema({ satelites: ["I-2"], extensao: 60 }), palco({ cobertoEmbaixo: 300 })), 2.57);
  assert.equal(zoomParaEnquadrar(sistema({ raio: 1 }), palco()), ZOOM_MAXIMO);
  assert.equal(zoomParaEnquadrar(sistema(), palco({ cobertoEmbaixo: 580 })), ZOOM_MINIMO);
});

test("a câmera começa solta no céu inteiro, e os quadros não a movem", () => {
  const camera = new CameraDoCeu();
  camera.avancar(16, { x: 10, y: 10 }, palco());
  assert.deepEqual(camera.vista(), { zoom: 1, centro: { x: 600, y: 300 } });
  assert.equal(camera.estaSeguindo(), false);
});

test("ampliar mantém no lugar o ponto do céu debaixo do cursor e respeita os limites do zoom", () => {
  const camera = new CameraDoCeu();
  camera.ampliar(2, { x: 300, y: 150 });
  assert.deepEqual(camera.vista(), { zoom: 2, centro: { x: 450, y: 225 } });
  camera.ampliar(2);
  assert.deepEqual(camera.vista(), { zoom: 4, centro: { x: 450, y: 225 } });
  camera.ampliar(1000);
  assert.equal(camera.vista().zoom, ZOOM_MAXIMO);
  camera.ampliar(0.000001, { x: 0, y: 0 });
  assert.deepEqual(camera.vista(), { zoom: ZOOM_MINIMO, centro: { x: 600, y: 300 } });
});

test("o arraste move a vista sem sair do céu", () => {
  const camera = new CameraDoCeu();
  camera.ampliar(2);
  camera.arrastarPara({ x: 500, y: 200 });
  assert.deepEqual(camera.vista().centro, { x: 500, y: 200 });
  camera.arrastarPara({ x: -50, y: 9000 });
  assert.deepEqual(camera.vista().centro, { x: 300, y: 450 });
});

test("seguindo um planeta, a câmera chega ao zoom do enquadramento e o põe no centro da parte livre do palco", () => {
  const camera = new CameraDoCeu();
  camera.seguirPlaneta(4);
  assert.equal(camera.estaSeguindo(), true);
  camera.avancar(16, { x: 200, y: 100 }, palco({ cobertoADireita: 400 }));
  const noPrimeiroQuadro = camera.vista();
  assert.ok(noPrimeiroQuadro.zoom > 1 && noPrimeiroQuadro.zoom < 4);
  assert.ok(noPrimeiroQuadro.centro.x < 600 && noPrimeiroQuadro.centro.x > 250);
  avancarAteAssentar(camera, { x: 200, y: 100 }, palco({ cobertoADireita: 400 }));
  quaseIgual(camera.vista().zoom, 4);
  quaseIgual(camera.vista().centro.x, 250);
  quaseIgual(camera.vista().centro.y, 100);
  avancarAteAssentar(camera, { x: 200, y: 100 }, palco({ cobertoEmbaixo: 200 }));
  quaseIgual(camera.vista().centro.x, 200);
  quaseIgual(camera.vista().centro.y, 125);
});

test("seguindo, o zoom dos botões muda o zoom do acompanhamento; o planeta que some e o arraste soltam a câmera", () => {
  const camera = new CameraDoCeu();
  camera.seguirPlaneta(4);
  camera.ampliar(2, { x: 0, y: 0 });
  assert.equal(camera.estaSeguindo(), true);
  avancarAteAssentar(camera, { x: 10, y: 10 });
  quaseIgual(camera.vista().zoom, 8);
  quaseIgual(camera.vista().centro.x, 10);
  camera.avancar(16, undefined, palco());
  assert.equal(camera.estaSeguindo(), false);
  quaseIgual(camera.vista().centro.x, 75);
  quaseIgual(camera.vista().centro.y, 37.5);
  camera.seguirPlaneta(1000);
  camera.arrastarPara({ x: 600, y: 300 });
  assert.equal(camera.estaSeguindo(), false);
});

test("voltando, a câmera afasta até o céu inteiro e fica solta", () => {
  const camera = new CameraDoCeu();
  camera.ampliar(8, { x: 100, y: 100 });
  camera.voltarAoCeuInteiro();
  camera.avancar(16, undefined, palco());
  assert.ok(camera.vista().zoom < 8 && camera.vista().zoom > 1);
  avancarAteAssentar(camera, undefined);
  assert.deepEqual(camera.vista(), { zoom: 1, centro: { x: 600, y: 300 } });
  camera.ampliar(2);
  assert.equal(camera.vista().zoom, 2);
});

test("o zoom que enche a altura é 1 no palco da proporção do céu ou mais largo, e cresce no palco mais alto", () => {
  assert.equal(zoomQueEncheAAlturaDoPalco(palco()), 1);
  assert.equal(zoomQueEncheAAlturaDoPalco(palco({ largura: 1440, altura: 600 })), 1);
  assert.equal(zoomQueEncheAAlturaDoPalco(palco({ largura: 340, altura: 425 })), 2.5);
  assert.equal(zoomQueEncheAAlturaDoPalco(palco({ largura: 1, altura: 600 })), ZOOM_MAXIMO);
  assert.equal(zoomQueEncheAAlturaDoPalco(palco({ largura: 0, altura: 0 })), 1);
});

test("a câmera parada no repouso acompanha o zoom de repouso novo, e é para ele que ela volta", () => {
  const camera = new CameraDoCeu();
  camera.repousarEm(2.5);
  assert.deepEqual(camera.vista(), { zoom: 2.5, centro: { x: 600, y: 300 } });
  camera.repousarEm(1);
  assert.equal(camera.vista().zoom, 1);
  camera.repousarEm(2.5);
  camera.ampliar(2, { x: 300, y: 150 });
  camera.voltarAoCeuInteiro();
  avancarAteAssentar(camera, undefined);
  assert.deepEqual(camera.vista(), { zoom: 2.5, centro: { x: 600, y: 300 } });
  camera.repousarEm(1000);
  assert.equal(camera.vista().zoom, ZOOM_MAXIMO);
});

test("a câmera que o Auditor moveu, ou que segue um planeta, não muda com o zoom de repouso novo", () => {
  const ampliada = new CameraDoCeu();
  ampliada.ampliar(2);
  ampliada.repousarEm(3);
  assert.equal(ampliada.vista().zoom, 2);
  const arrastada = new CameraDoCeu();
  arrastada.repousarEm(2);
  arrastada.arrastarPara({ x: 500, y: 300 });
  arrastada.repousarEm(3);
  assert.deepEqual(arrastada.vista(), { zoom: 2, centro: { x: 500, y: 300 } });
  const arrastadaNaVertical = new CameraDoCeu();
  arrastadaNaVertical.repousarEm(2);
  arrastadaNaVertical.arrastarPara({ x: 600, y: 200 });
  arrastadaNaVertical.repousarEm(3);
  assert.equal(arrastadaNaVertical.vista().zoom, 2);
  const seguindo = new CameraDoCeu();
  seguindo.seguirPlaneta(4);
  seguindo.repousarEm(3);
  assert.equal(seguindo.vista().zoom, 1);
});
