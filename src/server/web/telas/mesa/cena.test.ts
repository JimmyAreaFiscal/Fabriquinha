import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alvoDaEntrega,
  alvoDoPlaneta,
  CenaDaConstelacao,
  estrelasDoFundo,
  LARGURA_DO_CEU,
  orbitaDaLua,
  POSICAO_DE_VOCE,
  type QuadroDaCena,
  xDaColuna,
  Y_DO_EIXO,
} from "./cena.ts";
import type { Constelacao, PlanetaDaDemanda } from "./constelacao.ts";

const COLUNAS = Array.from({ length: 11 }, (_, indice) => ({ rotulo: `Coluna ${String(indice)}`, gate: indice === 1 }));

const planeta = (resto: Partial<PlanetaDaDemanda> = {}): PlanetaDaDemanda => ({
  demanda: "I-1",
  projeto: "loja",
  titulo: "Busca",
  indiceDaColuna: 0,
  rotuloDaColuna: "Coluna 0",
  rotulosDasColunas: ["Coluna 0"],
  colunaQueAguardaVoce: undefined,
  etapasEmExecucao: [],
  luasExecutadas: 0,
  luasPorFazer: 0,
  bloqueios: [],
  ...resto,
});

const constelacao = (resto: Partial<Constelacao> = {}): Constelacao => ({
  colunas: COLUNAS,
  planetas: [],
  etapasTrabalhando: [],
  entregues: [],
  comAgente: 0,
  aguardamVoce: 0,
  entreguesNoMes: 0,
  ...resto,
});

const chaves = (itens: readonly { chave: string }[]): string[] => itens.map((item) => item.chave);
const linhaDe = (quadro: QuadroDaCena, chave: string) => quadro.linhas.find((linha) => linha.chave === chave);
const pontoDe = (quadro: QuadroDaCena, chave: string) => quadro.pontos.find((ponto) => ponto.chave === chave);
const planetaDe = (quadro: QuadroDaCena, chave: string) =>
  quadro.planetas.find((desenhado) => desenhado.chave === chave);

test("as colunas se espalham pela largura do céu e os planetas da mesma coluna descem até um limite", () => {
  assert.equal(xDaColuna(0, 11), 60);
  assert.equal(xDaColuna(10, 11), 1000);
  assert.equal(xDaColuna(0, 1), 60);
  assert.deepEqual(alvoDoPlaneta(0, 0, 11), { x: 60, y: 130 });
  assert.deepEqual(alvoDoPlaneta(1, 1, 11), { x: 154, y: 265 });
  assert.equal(alvoDoPlaneta(2, 9, 11).y, 430);
  const primeira = alvoDaEntrega(0);
  const trigesima = alvoDaEntrega(35);
  assert.ok(primeira.x > 1000 && trigesima.x > 1000 && trigesima.x < LARGURA_DO_CEU);
});

test("as luas enchem as órbitas de dentro para fora, com quatro lugares a mais em cada órbita", () => {
  assert.deepEqual(orbitaDaLua(0), { orbita: 0, lugar: 0, lugaresNaOrbita: 6 });
  assert.deepEqual(orbitaDaLua(5), { orbita: 0, lugar: 5, lugaresNaOrbita: 6 });
  assert.deepEqual(orbitaDaLua(6), { orbita: 1, lugar: 0, lugaresNaOrbita: 10 });
  assert.deepEqual(orbitaDaLua(15), { orbita: 1, lugar: 9, lugaresNaOrbita: 10 });
  assert.deepEqual(orbitaDaLua(29), { orbita: 2, lugar: 13, lugaresNaOrbita: 14 });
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
  assert.deepEqual(quadro.planetas, []);
  assert.deepEqual(quadro.polos, [
    { chave: "polo:voce", ...POSICAO_DE_VOCE, rotulo: "Você", classe: "polo polo-voce" },
  ]);
});

test("a primeira leitura desenha planetas, luas, entregas, polos e ligações, sem brilho de nascimento", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(
    constelacao({
      planetas: [
        planeta({
          demanda: "I-1",
          indiceDaColuna: 1,
          rotulosDasColunas: ["Coluna 1"],
          colunaQueAguardaVoce: "Coluna 1",
          etapasEmExecucao: ["planejar"],
          luasExecutadas: 1,
        }),
        planeta({
          demanda: "I-2",
          indiceDaColuna: 4,
          rotulosDasColunas: ["Coluna 4", "Coluna 7"],
          etapasEmExecucao: ["implementar", "revisar_rodada"],
          luasExecutadas: 2,
          luasPorFazer: 1,
          bloqueios: ["I-1", "I-99"],
          titulo: "Um título bem comprido que não cabe inteiro no rótulo do planeta",
        }),
        planeta({ demanda: "I-3", indiceDaColuna: 4 }),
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
  assert.deepEqual(chaves(quadro.planetas), ["planeta:I-1", "planeta:I-2", "planeta:I-3"]);
  assert.deepEqual(chaves(quadro.pontos), [
    "entrega:I-10",
    "entrega:I-11",
    "entrega:I-12",
    "entrega:I-13",
    "lua:I-1:0",
    "lua:I-2:0",
    "lua:I-2:1",
    "lua:I-2:2",
  ]);
  assert.deepEqual(
    ["lua:I-2:0", "lua:I-2:1", "lua:I-2:2"].map((chave) => pontoDe(quadro, chave)?.classe),
    ["lua", "lua", "lua lua-por-fazer"],
  );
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
  assert.equal(linhaDe(quadro, "I-1:agente:planejar")?.classe, "linha-agente");
  assert.equal(linhaDe(quadro, "I-2:agente:implementar")?.classe, "linha-agente");
  assert.equal(linhaDe(quadro, "I-2:agente:revisar_rodada"), undefined);
  assert.equal(linhaDe(quadro, "I-2:voce"), undefined);
  assert.ok(linhaDe(quadro, "I-2:bloqueio:I-1"));
  assert.equal(linhaDe(quadro, "I-2:bloqueio:I-99"), undefined);
  const aguardando = planetaDe(quadro, "planeta:I-1");
  assert.equal(aguardando?.classe, "planeta planeta-aguarda");
  assert.equal(aguardando.raio, 8);
  assert.equal(aguardando.href, "/demandas/I-1");
  assert.equal(aguardando.descricao, "I-1 · Busca · loja · Coluna 1 · 1 ticket executado · aguarda você em Coluna 1");
  assert.ok(Math.abs(aguardando.yDoRotulo + 16.8) < 1e-9);
  const comprido = planetaDe(quadro, "planeta:I-2");
  assert.equal(comprido?.rotulo, "I-2 Um título bem comprido que nã…");
  assert.equal(comprido.classe, "planeta");
  assert.equal(comprido.href, "/demandas/I-2");
  assert.equal(
    comprido.descricao,
    "I-2 · Um título bem comprido que não cabe inteiro no rótulo do planeta · loja · Coluna 4 e Coluna 7 · 2 tickets executados e 1 por fazer",
  );
  assert.ok(Math.abs(comprido.x - xDaColuna(4, 11)) < 20);
  assert.equal(planetaDe(quadro, "planeta:I-3")?.yDoRotulo, -14);
  assert.equal(planetaDe(quadro, "planeta:I-3")?.descricao, "I-3 · Busca · loja · Coluna 0 · sem tickets");
  const lua = pontoDe(quadro, "lua:I-1:0");
  const distanciaNaElipse = Math.hypot(((lua?.x ?? 0) - aguardando.x) / 18, ((lua?.y ?? 0) - aguardando.y) / 10.8);
  assert.ok(Math.abs(distanciaNaElipse - 1) < 1e-9);
  assert.ok(quadro.pontos.every((ponto) => ponto.raio < 3));
});

test("as luas giram em volta do planeta com o tempo, as de fora mais devagar", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(constelacao({ planetas: [planeta({ luasExecutadas: 7 })] }), 0);
  const anguloDaLua = (quadro: QuadroDaCena, posicao: number): number => {
    const centro = quadro.planetas[0];
    const lua = pontoDe(quadro, `lua:I-1:${String(posicao)}`);
    return Math.atan2(((lua?.y ?? 0) - (centro?.y ?? 0)) / 0.6, (lua?.x ?? 0) - (centro?.x ?? 0));
  };
  const giro = (posicao: number): number =>
    anguloDaLua(cena.quadro(500), posicao) - anguloDaLua(cena.quadro(0), posicao);
  assert.ok(giro(0) > 0.4);
  assert.ok(giro(6) > 0.2 && giro(6) < giro(0));
});

test("o polo de uma Etapa sem planeta ligado fica no meio das colunas", () => {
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

test("na leitura seguinte a lua nova brilha, o planeta que anda segue o mesmo corpo e o concluído voa para as entregas", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(
    constelacao({
      planetas: [
        planeta({ demanda: "I-1", indiceDaColuna: 3, luasExecutadas: 3 }),
        planeta({ demanda: "I-2", indiceDaColuna: 9, luasExecutadas: 2 }),
      ],
      entregues: ["I-0"],
    }),
    0,
  );
  cena.assentar(0);
  const antes = cena.quadro(0);
  const ondeEstavaI1 = planetaDe(antes, "planeta:I-1");
  const ondeEstavaI2 = planetaDe(antes, "planeta:I-2");
  cena.sincronizar(
    constelacao({
      planetas: [
        planeta({ demanda: "I-1", indiceDaColuna: 4, luasExecutadas: 3, luasPorFazer: 1 }),
        planeta({ demanda: "I-4", indiceDaColuna: 0, luasPorFazer: 2 }),
      ],
      entregues: ["I-0", "I-2"],
    }),
    5000,
  );
  const depois = cena.quadro(5000);
  assert.deepEqual(chaves(depois.planetas), ["planeta:I-1", "planeta:I-4"]);
  const andou = planetaDe(depois, "planeta:I-1");
  assert.deepEqual([andou?.x, andou?.y], [ondeEstavaI1?.x, ondeEstavaI1?.y]);
  assert.equal(andou?.raio, 8);
  assert.equal(pontoDe(depois, "lua:I-1:2")?.raio, 2.8);
  assert.ok((pontoDe(depois, "lua:I-1:3")?.raio ?? 0) > 2.8);
  const entrega = pontoDe(depois, "entrega:I-2");
  assert.deepEqual([entrega?.x, entrega?.y], [ondeEstavaI2?.x, ondeEstavaI2?.y]);
  assert.ok((entrega?.raio ?? 0) > 2.2);
  const novoSemOrigem = planetaDe(depois, "planeta:I-4");
  assert.deepEqual([novoSemOrigem?.x, novoSemOrigem?.y], [20, 160]);
  assert.ok((novoSemOrigem?.raio ?? 0) > 8);
  assert.match(novoSemOrigem?.descricao ?? "", / · 2 tickets por fazer$/);
  assert.equal(cena.corpos().length, 2 + 2);
  assert.equal(pontoDe(cena.quadro(9000), "lua:I-1:3")?.raio, 2.8);
});

test("as luas somem com os tickets que saem da conta, e a cena avança a física passo a passo", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(constelacao({ planetas: [planeta({ indiceDaColuna: 5, luasExecutadas: 5 })] }), 0);
  cena.sincronizar(constelacao({ planetas: [planeta({ indiceDaColuna: 2, luasExecutadas: 2 })] }), 100);
  assert.equal(cena.quadro(100).pontos.length, 2);
  assert.match(cena.quadro(100).planetas[0]?.descricao ?? "", / · 2 tickets executados$/);
  assert.equal(cena.corpos().length, 1);
  const antes = cena.quadro(100).planetas[0]?.x ?? 0;
  cena.avancar(140);
  assert.notEqual(cena.quadro(140).planetas[0]?.x, antes);
});
