import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alvoDaEntrega,
  alvoDaEstrela,
  CenaDaConstelacao,
  estrelasDoFundo,
  LARGURA_DO_CEU,
  POSICAO_DE_VOCE,
  type QuadroDaCena,
  xDaColuna,
  Y_DO_EIXO,
} from "./cena.ts";
import type { Constelacao, EstrelaDaDemanda } from "./constelacao.ts";

const COLUNAS = Array.from({ length: 11 }, (_, indice) => ({ rotulo: `Coluna ${String(indice)}`, gate: indice === 1 }));

const estrela = (resto: Partial<EstrelaDaDemanda> = {}): EstrelaDaDemanda => ({
  ref: "I-1",
  demanda: "I-1",
  projeto: "loja",
  titulo: "Busca",
  indiceDaColuna: 0,
  rotuloDaColuna: "Coluna 0",
  aguardaVoce: false,
  etapaEmExecucao: undefined,
  tamanhoDoRastro: 0,
  bloqueios: [],
  ...resto,
});

const constelacao = (resto: Partial<Constelacao> = {}): Constelacao => ({
  colunas: COLUNAS,
  estrelas: [],
  etapasTrabalhando: [],
  entregues: [],
  comAgente: 0,
  aguardamVoce: 0,
  entreguesNoMes: 0,
  ...resto,
});

const chaves = (itens: readonly { chave: string }[]): string[] => itens.map((item) => item.chave);
const linhaDe = (quadro: QuadroDaCena, chave: string) => quadro.linhas.find((linha) => linha.chave === chave);
const estrelaDe = (quadro: QuadroDaCena, chave: string) =>
  quadro.estrelas.find((desenhada) => desenhada.chave === chave);

test("as colunas se espalham pela largura do céu e as estrelas da mesma coluna descem até um limite", () => {
  assert.equal(xDaColuna(0, 11), 60);
  assert.equal(xDaColuna(10, 11), 1000);
  assert.equal(xDaColuna(0, 1), 60);
  assert.deepEqual(alvoDaEstrela(0, 0, 11), { x: 60, y: 130 });
  assert.deepEqual(alvoDaEstrela(1, 1, 11), { x: 154, y: 265 });
  assert.equal(alvoDaEstrela(2, 9, 11).y, 430);
  const primeira = alvoDaEntrega(0);
  const trigesima = alvoDaEntrega(35);
  assert.ok(primeira.x > 1000 && trigesima.x > 1000 && trigesima.x < LARGURA_DO_CEU);
});

test("o fundo tem sempre as mesmas estrelas, acima do eixo das colunas", () => {
  const fundo = estrelasDoFundo();
  assert.equal(fundo.length, 70);
  assert.deepEqual(fundo, estrelasDoFundo());
  assert.ok(fundo.every(({ x, y }) => x >= 0 && x <= LARGURA_DO_CEU && y >= 0 && y < Y_DO_EIXO));
  assert.match(fundo[0]?.duracao ?? "", /^\d\.\ds$/);
});

test("sem leitura, o quadro só tem o polo Você, apagado", () => {
  const quadro = new CenaDaConstelacao().quadro(0);
  assert.deepEqual(quadro.linhas, []);
  assert.deepEqual(quadro.estrelas, []);
  assert.deepEqual(quadro.polos, [
    { chave: "polo:voce", ...POSICAO_DE_VOCE, rotulo: "Você", classe: "polo polo-voce" },
  ]);
});

test("a primeira leitura desenha estrelas, rastros, entregas, polos e ligações, sem brilho de nascimento", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(
    constelacao({
      estrelas: [
        estrela({ ref: "I-1", demanda: "I-1", indiceDaColuna: 1, aguardaVoce: true, tamanhoDoRastro: 1 }),
        estrela({
          ref: "I-2.R1",
          demanda: "I-2",
          indiceDaColuna: 4,
          etapaEmExecucao: "implementar",
          tamanhoDoRastro: 3,
          bloqueios: ["I-1", "I-99"],
          titulo: "Um título bem comprido que não cabe inteiro no rótulo da estrela",
        }),
        estrela({ ref: "I-3", demanda: "I-3", indiceDaColuna: 4 }),
      ],
      etapasTrabalhando: [
        { etapa: "implementar", rotulo: "Implementação" },
        { etapa: "planejar", rotulo: "Planejamento" },
      ],
      entregues: ["I-10", "I-11", "I-12", "I-13"],
      aguardamVoce: 1,
    }),
    1000,
  );
  cena.assentar(1000);
  const quadro = cena.quadro(1000);
  assert.deepEqual(chaves(quadro.estrelas), ["estrela:I-1", "estrela:I-2.R1", "estrela:I-3"]);
  assert.deepEqual(chaves(quadro.pontos), [
    "entrega:I-10",
    "entrega:I-11",
    "entrega:I-12",
    "entrega:I-13",
    "rastro:I-1:0",
    "rastro:I-2.R1:0",
    "rastro:I-2.R1:1",
    "rastro:I-2.R1:2",
  ]);
  assert.deepEqual(chaves(quadro.polos), ["polo:implementar", "polo:planejar", "polo:voce"]);
  assert.equal(quadro.polos.at(-1)?.classe, "polo polo-voce polo-ativo");
  assert.ok(linhaDe(quadro, "entrega:I-11:anterior"));
  assert.ok(linhaDe(quadro, "entrega:I-13:atalho"));
  assert.equal(linhaDe(quadro, "entrega:I-10:anterior"), undefined);
  assert.equal(linhaDe(quadro, "I-1:voce")?.classe, "linha-voce");
  assert.deepEqual(
    [linhaDe(quadro, "I-1:voce")?.x2, linhaDe(quadro, "I-1:voce")?.y2],
    [POSICAO_DE_VOCE.x, POSICAO_DE_VOCE.y],
  );
  assert.equal(linhaDe(quadro, "I-2.R1:agente")?.classe, "linha-agente");
  assert.equal(linhaDe(quadro, "I-3:agente"), undefined);
  assert.ok(linhaDe(quadro, "I-2.R1:bloqueio:I-1"));
  assert.equal(linhaDe(quadro, "I-2.R1:bloqueio:I-99"), undefined);
  const aguardando = estrelaDe(quadro, "estrela:I-1");
  assert.equal(aguardando?.classe, "estrela estrela-aguarda");
  assert.equal(aguardando.raio, 6);
  assert.equal(aguardando.href, "/demandas/I-1");
  assert.equal(aguardando.descricao, "I-1 · Busca · loja · Coluna 0 · aguarda você");
  const comprida = estrelaDe(quadro, "estrela:I-2.R1");
  assert.equal(comprida?.rotulo, "I-2.R1 Um título bem comprido que nã…");
  assert.equal(comprida.classe, "estrela");
  assert.equal(comprida.href, "/demandas/I-2");
  assert.ok(Math.abs(comprida.x - xDaColuna(4, 11)) < 20);
  assert.ok(quadro.pontos.every((ponto) => ponto.raio < 3));
});

test("o polo de uma Etapa sem estrela ligada fica no meio das colunas", () => {
  const cena = new CenaDaConstelacao();
  const soPlanejando = constelacao({ etapasTrabalhando: [{ etapa: "planejar", rotulo: "Planejamento" }] });
  cena.sincronizar(soPlanejando, 0);
  cena.assentar(0);
  const corpoDoPolo = cena.corpos()[0];
  cena.sincronizar(soPlanejando, 100);
  assert.equal(cena.corpos()[0], corpoDoPolo);
  const polo = cena.quadro(100).polos[0];
  assert.ok(Math.abs((polo?.x ?? 0) - 530) < 5);
});

test("na leitura seguinte o que nasce brilha, a estrela que vira rodada parte de onde estava e a concluída voa para as entregas", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(
    constelacao({
      estrelas: [
        estrela({ ref: "I-1", demanda: "I-1", indiceDaColuna: 3, tamanhoDoRastro: 3 }),
        estrela({ ref: "I-2", demanda: "I-2", indiceDaColuna: 9, tamanhoDoRastro: 2 }),
      ],
      entregues: ["I-0"],
    }),
    0,
  );
  cena.assentar(0);
  const antes = cena.quadro(0);
  const ondeEstavaI1 = estrelaDe(antes, "estrela:I-1");
  const ondeEstavaI2 = estrelaDe(antes, "estrela:I-2");
  cena.sincronizar(
    constelacao({
      estrelas: [
        estrela({ ref: "I-1.R1", demanda: "I-1", indiceDaColuna: 4, tamanhoDoRastro: 4 }),
        estrela({ ref: "I-4", demanda: "I-4", indiceDaColuna: 0, tamanhoDoRastro: 0 }),
      ],
      entregues: ["I-0", "I-2"],
    }),
    5000,
  );
  const depois = cena.quadro(5000);
  assert.deepEqual(chaves(depois.estrelas), ["estrela:I-1.R1", "estrela:I-4"]);
  const rodada = estrelaDe(depois, "estrela:I-1.R1");
  assert.deepEqual([rodada?.x, rodada?.y], [ondeEstavaI1?.x, ondeEstavaI1?.y]);
  assert.ok((rodada?.raio ?? 0) > 6);
  const entrega = depois.pontos.find((ponto) => ponto.chave === "entrega:I-2");
  assert.deepEqual([entrega?.x, entrega?.y], [ondeEstavaI2?.x, ondeEstavaI2?.y]);
  assert.ok((entrega?.raio ?? 0) > 2.2);
  const novaSemOrigem = estrelaDe(depois, "estrela:I-4");
  assert.deepEqual([novaSemOrigem?.x, novaSemOrigem?.y], [20, 160]);
  assert.equal(depois.pontos.filter((ponto) => ponto.chave.startsWith("rastro:I-1.R1")).length, 4);
  assert.equal(cena.corpos().length, 2 + 1 + 4 + 1);
  assert.ok((estrelaDe(cena.quadro(9000), "estrela:I-1.R1")?.raio ?? 0) === 6);
});

test("o rastro encolhe com a estrela, e a cena avança a física passo a passo", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(constelacao({ estrelas: [estrela({ indiceDaColuna: 5, tamanhoDoRastro: 5 })] }), 0);
  cena.sincronizar(constelacao({ estrelas: [estrela({ indiceDaColuna: 2, tamanhoDoRastro: 2 })] }), 100);
  assert.equal(cena.corpos().length, 3);
  const antes = cena.quadro(100).estrelas[0]?.x ?? 0;
  cena.avancar(140);
  assert.notEqual(cena.quadro(140).estrelas[0]?.x, antes);
});
