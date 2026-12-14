import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALTURA_DO_CEU,
  alvoDaEntrega,
  alvosDosPlanetasLivres,
  CenaDaConstelacao,
  estrelasDoFundo,
  LARGURA_DO_CEU,
  POSICAO_DE_VOCE,
  type QuadroDaCena,
  xDaColuna,
} from "./cena.ts";
import type { Constelacao, PlanetaDaDemanda } from "./constelacao.ts";
import { sistemasDosPlanetas } from "./sistema/sistema.ts";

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
  orbita: undefined,
  nivel: 0,
  ...resto,
});

const constelacao = (resto: Partial<Constelacao> = {}): Constelacao => ({
  colunas: COLUNAS,
  planetas: [],
  etapasTrabalhando: [],
  entregues: [],
  comAgente: 0,
  aguardamVoce: 0,
  emOrbita: 0,
  entreguesNoMes: 0,
  previsaoDeTudoNoGate: { situacao: "nada_em_andamento" },
  ...resto,
});

const chaves = (itens: readonly { chave: string }[]): string[] => itens.map((item) => item.chave);
const linhaDe = (quadro: QuadroDaCena, chave: string) => quadro.linhas.find((linha) => linha.chave === chave);
const pontoDe = (quadro: QuadroDaCena, chave: string) => quadro.pontos.find((ponto) => ponto.chave === chave);
const planetaDe = (quadro: QuadroDaCena, chave: string) =>
  quadro.planetas.find((desenhado) => desenhado.chave === chave);
const planetaNoQuadro = (quadro: QuadroDaCena, demanda: string) => {
  const desenhado = planetaDe(quadro, `planeta:${demanda}`);
  assert.ok(desenhado, `o quadro não tem o planeta de ${demanda}`);
  return desenhado;
};
const alvosDe = (planetas: PlanetaDaDemanda[]) => alvosDosPlanetasLivres(planetas, sistemasDosPlanetas(planetas), 11);
/** A distância do satélite ao centro do planeta em raios da órbita: 1 quando ele está em cima dela. */
const distanciaEmRaiosDaOrbita = (quadro: QuadroDaCena, satelite: string, mestre: string, raioDaOrbita: number) =>
  Math.hypot(
    (planetaNoQuadro(quadro, satelite).x - planetaNoQuadro(quadro, mestre).x) / raioDaOrbita,
    (planetaNoQuadro(quadro, satelite).y - planetaNoQuadro(quadro, mestre).y) / (raioDaOrbita * 0.6),
  );
const pertoDe = (obtido: number, esperado: number, tolerancia = 1e-6): void => {
  assert.ok(Math.abs(obtido - esperado) < tolerancia, `${String(obtido)} não é perto de ${String(esperado)}`);
};
/** Um planeta livre com três luas, dois que giram em volta dele e um que gira em volta de um destes. */
const sistemaComDependentes = (): PlanetaDaDemanda[] => [
  planeta({ demanda: "I-1", indiceDaColuna: 2, luasExecutadas: 3 }),
  planeta({ demanda: "I-2", indiceDaColuna: 5, orbita: "I-1", nivel: 1, bloqueios: ["I-1"], luasPorFazer: 2 }),
  planeta({ demanda: "I-3", orbita: "I-2", nivel: 2, bloqueios: ["I-2"] }),
  planeta({
    demanda: "I-4",
    orbita: "I-1",
    nivel: 1,
    bloqueios: ["I-1", "I-3"],
    colunaQueAguardaVoce: "Coluna 0",
  }),
];

test("as colunas se espalham pela largura do céu e os planetas da mesma coluna descem até um limite", () => {
  assert.equal(xDaColuna(0, 11), 60);
  assert.equal(xDaColuna(10, 11), 1000);
  assert.equal(xDaColuna(0, 1), 60);
  const naMesmaColuna = alvosDe(
    Array.from({ length: 6 }, (_, ordem) => planeta({ demanda: `I-${String(ordem)}`, indiceDaColuna: 2 })),
  );
  assert.deepEqual(naMesmaColuna.get("I-0"), { x: 248, y: 130 });
  assert.deepEqual(naMesmaColuna.get("I-1"), { x: 248, y: 225 });
  assert.equal(naMesmaColuna.get("I-5")?.y, 430);
  assert.deepEqual(alvosDe([planeta({ indiceDaColuna: 1 })]).get("I-1"), { x: 154, y: 170 });
  const primeira = alvoDaEntrega(0);
  const trigesima = alvoDaEntrega(35);
  assert.ok(primeira.x > 1000 && trigesima.x > 1000 && trigesima.x < LARGURA_DO_CEU);
});

test("o planeta com dependentes em volta afasta o vizinho de baixo, e quem gira em volta de outro não tem lugar na coluna", () => {
  const alvos = alvosDe([
    ...sistemaComDependentes(),
    planeta({ demanda: "I-5", indiceDaColuna: 2, luasExecutadas: 30 }),
    planeta({ demanda: "I-6", indiceDaColuna: 2 }),
  ]);
  assert.deepEqual([...alvos.keys()], ["I-1", "I-5", "I-6"]);
  assert.deepEqual(alvos.get("I-1"), { x: 248, y: 130 });
  const metadeDaAlturaDoSistemaComDependentes = 44 * 0.6 + 16;
  const metadeDaAlturaDoPlanetaCheioDeLuas = 38 * 0.6;
  const yDoSegundo = 130 + metadeDaAlturaDoSistemaComDependentes + metadeDaAlturaDoPlanetaCheioDeLuas + 34;
  pertoDe(alvos.get("I-5")?.y ?? 0, yDoSegundo);
  pertoDe(alvos.get("I-6")?.y ?? 0, yDoSegundo + 95);
});

test("o fundo tem sempre as mesmas estrelas, no céu e na faixa em volta dele, que brilha menos", () => {
  const fundo = estrelasDoFundo();
  assert.equal(fundo.length, 260);
  assert.deepEqual(fundo, estrelasDoFundo());
  assert.ok(
    fundo.every(
      ({ x, y }) => x >= -LARGURA_DO_CEU && x <= 2 * LARGURA_DO_CEU && y >= -ALTURA_DO_CEU && y <= 2 * ALTURA_DO_CEU,
    ),
  );
  const dentroDoCeu = fundo.filter((estrela) => !estrela.foraDoCeu);
  assert.ok(dentroDoCeu.length > 10 && dentroDoCeu.length < 100);
  assert.ok(dentroDoCeu.every(({ x, y }) => x >= 0 && x <= LARGURA_DO_CEU && y >= 0 && y <= 532));
  assert.match(fundo[0]?.duracao ?? "", /^\d\.\ds$/);
  assert.ok(fundo.every(({ espessura }) => espessura === 2 || espessura === 1.2));
});

test("sem leitura, o quadro só tem o polo Você, apagado", () => {
  const quadro = new CenaDaConstelacao().quadro(0);
  assert.deepEqual(quadro.linhas, []);
  assert.deepEqual(quadro.orbitas, []);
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
  assert.equal(aguardando.demanda, "I-1");
  assert.equal(aguardando.raioDoAlvoDoClique, 13);
  pertoDe(aguardando.raioDoAnelDaSelecao, 11.76);
  assert.equal(aguardando.rotulo, "I-1");
  assert.deepEqual([aguardando.xDoRotulo, aguardando.ancoraDoRotulo], [0, "middle"]);
  assert.equal(aguardando.descricao, "I-1 · Busca · loja · Coluna 1 · 1 ticket executado · aguarda você em Coluna 1");
  pertoDe(aguardando.yDoRotulo, 10.8 + 3 + 12);
  const comprido = planetaDe(quadro, "planeta:I-2");
  assert.equal(comprido?.rotulo, "I-2");
  assert.equal(comprido.classe, "planeta");
  assert.equal(
    comprido.descricao,
    "I-2 · Um título bem comprido que não cabe inteiro no rótulo do planeta · loja · Coluna 4 e Coluna 7 · 2 tickets executados e 1 por fazer",
  );
  assert.ok(Math.abs(comprido.x - xDaColuna(4, 11)) < 20);
  pertoDe(planetaDe(quadro, "planeta:I-3")?.yDoRotulo ?? 0, 10.4 + 3 + 12);
  assert.deepEqual(quadro.orbitas, []);
  assert.deepEqual(
    ["lua:I-2:0", "lua:I-2:2"].map((chave) => pontoDe(quadro, chave)?.opacidade),
    [1, 0.8],
  );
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

test("os dependentes giram em volta do planeta de que dependem, menores a cada nível e sem luas; o rótulo só aparece na seleção", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(constelacao({ planetas: sistemaComDependentes(), emOrbita: 3 }), 0);
  cena.assentar(0);
  const quadro = cena.quadro(0);
  assert.deepEqual(
    ["I-1", "I-2", "I-3", "I-4"].map((demanda) => planetaNoQuadro(quadro, demanda).raio),
    [8, 5, 3.5, 5],
  );
  assert.deepEqual(
    ["I-1", "I-2", "I-3", "I-4"].map((demanda) => planetaNoQuadro(quadro, demanda).classe),
    [
      "planeta",
      "planeta planeta-dependente",
      "planeta planeta-dependente",
      "planeta planeta-dependente planeta-aguarda",
    ],
  );
  assert.deepEqual(
    ["I-1", "I-2", "I-3", "I-4"].map((demanda) => planetaNoQuadro(quadro, demanda).rotulo),
    ["I-1", "", "", ""],
  );
  pertoDe(distanciaEmRaiosDaOrbita(quadro, "I-2", "I-1", 44), 1);
  pertoDe(distanciaEmRaiosDaOrbita(quadro, "I-4", "I-1", 44), 1);
  pertoDe(distanciaEmRaiosDaOrbita(quadro, "I-3", "I-2", 12.5), 1);
  const centro = planetaNoQuadro(quadro, "I-1");
  const anguloNaOrbita = (demanda: string): number =>
    Math.atan2((planetaNoQuadro(quadro, demanda).y - centro.y) / 0.6, planetaNoQuadro(quadro, demanda).x - centro.x);
  pertoDe(Math.abs(Math.cos(anguloNaOrbita("I-2") - anguloNaOrbita("I-4"))), 1);
  pertoDe(Math.cos(anguloNaOrbita("I-2") - anguloNaOrbita("I-4")), -1);
  assert.deepEqual(chaves(quadro.pontos), ["lua:I-1:0", "lua:I-1:1", "lua:I-1:2"]);
  assert.deepEqual(
    quadro.orbitas.map(({ chave, raioHorizontal, raioVertical }) => [chave, raioHorizontal, raioVertical]),
    [
      ["orbita:I-1", 44, 44 * 0.6],
      ["orbita:I-2", 12.5, 12.5 * 0.6],
    ],
  );
  assert.deepEqual([quadro.orbitas[0]?.x, quadro.orbitas[0]?.y], [centro.x, centro.y]);
  assert.equal(linhaDe(quadro, "I-2:bloqueio:I-1"), undefined);
  assert.equal(linhaDe(quadro, "I-4:bloqueio:I-1"), undefined);
  assert.equal(linhaDe(quadro, "I-4:bloqueio:I-3")?.classe, "linha-bloqueio");
  assert.equal(linhaDe(quadro, "I-4:voce")?.classe, "linha-voce");
  assert.equal(
    planetaNoQuadro(quadro, "I-2").descricao,
    "I-2 · Busca · loja · Coluna 0 · 2 tickets por fazer · em órbita de I-1",
  );
  assert.equal(
    planetaNoQuadro(quadro, "I-4").descricao,
    "I-4 · Busca · loja · Coluna 0 · sem tickets · em órbita de I-1 · aguarda você em Coluna 0",
  );
  assert.equal(cena.corpos().length, 1);
});

test("os dependentes giram com o tempo, os de dentro mais depressa, e a cena diz onde cada planeta está e o sistema dele", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(constelacao({ planetas: sistemaComDependentes() }), 0);
  cena.assentar(0);
  const anguloEmVoltaDoMestre = (agora: number, satelite: string, mestre: string): number => {
    const quadro = cena.quadro(agora);
    return Math.atan2(
      (planetaNoQuadro(quadro, satelite).y - planetaNoQuadro(quadro, mestre).y) / 0.6,
      planetaNoQuadro(quadro, satelite).x - planetaNoQuadro(quadro, mestre).x,
    );
  };
  const giro = (satelite: string, mestre: string): number =>
    anguloEmVoltaDoMestre(1000, satelite, mestre) - anguloEmVoltaDoMestre(0, satelite, mestre);
  pertoDe(giro("I-2", "I-1"), 0.35);
  pertoDe(giro("I-3", "I-2"), 1.1);
  const ondeEsta = cena.posicaoDoPlaneta("I-3", 1000);
  assert.deepEqual(
    [ondeEsta?.x, ondeEsta?.y],
    [planetaNoQuadro(cena.quadro(1000), "I-3").x, planetaNoQuadro(cena.quadro(1000), "I-3").y],
  );
  assert.equal(cena.posicaoDoPlaneta("I-99", 1000), undefined);
  assert.deepEqual(cena.sistemaDoPlaneta("I-1")?.satelites, ["I-2", "I-4"]);
  assert.equal(cena.sistemaDoPlaneta("I-99"), undefined);
});

test("o planeta selecionado ganha o anel e o rótulo; o do dependente fica ao lado, do tamanho que o zoom pede", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(constelacao({ planetas: sistemaComDependentes() }), 0);
  cena.assentar(0);
  cena.selecionar("I-2");
  const comZoom = cena.quadro(0, 4);
  const dependente = planetaNoQuadro(comZoom, "I-2");
  assert.equal(dependente.classe, "planeta planeta-dependente planeta-selecionado");
  assert.equal(dependente.rotulo, "I-2");
  assert.equal(dependente.ancoraDoRotulo, "end");
  assert.ok(dependente.xDoRotulo < -5 && dependente.xDoRotulo > -9);
  pertoDe(dependente.raioDoAlvoDoClique, 5 + 5 / 4);
  assert.equal(planetaNoQuadro(comZoom, "I-1").classe, "planeta");
  pertoDe(planetaNoQuadro(comZoom, "I-1").yDoRotulo, 44 * 0.6 + 16 + 3 + 12 / 4);
  cena.selecionar("I-1");
  assert.equal(planetaNoQuadro(cena.quadro(0), "I-1").classe, "planeta planeta-selecionado");
  assert.equal(planetaNoQuadro(cena.quadro(0), "I-2").rotulo, "");
  cena.selecionar(undefined);
  assert.equal(planetaNoQuadro(cena.quadro(0), "I-1").classe, "planeta");
});

test("o dependente liberado voa em arco da órbita até a coluna dele, crescendo, e as luas aparecem aos poucos", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(constelacao({ planetas: sistemaComDependentes() }), 0);
  cena.assentar(0);
  const naOrbita = planetaNoQuadro(cena.quadro(1000), "I-2");
  const liberados = [
    planeta({ demanda: "I-2", indiceDaColuna: 5, luasPorFazer: 2 }),
    planeta({ demanda: "I-3", orbita: "I-2", nivel: 1, bloqueios: ["I-2"] }),
    planeta({ demanda: "I-4", orbita: "I-3", nivel: 2, bloqueios: ["I-3"], colunaQueAguardaVoce: "Coluna 0" }),
  ];
  cena.sincronizar(constelacao({ planetas: liberados, entregues: ["I-1"] }), 1000);
  const naPartida = planetaNoQuadro(cena.quadro(1000), "I-2");
  assert.deepEqual([naPartida.x, naPartida.y, naPartida.raio], [naOrbita.x, naOrbita.y, 5]);
  assert.equal(naPartida.classe, "planeta");
  assert.deepEqual(chaves(cena.quadro(1000).pontos), ["entrega:I-1"]);
  const destino = { x: xDaColuna(5, 11), y: 170 };
  for (let agora = 1040; agora <= 1840; agora += 40) cena.avancar(agora);
  const noMeio = planetaNoQuadro(cena.quadro(1840), "I-2");
  assert.ok(noMeio.x > naOrbita.x && noMeio.x < destino.x);
  assert.ok(noMeio.raio > 5 && noMeio.raio < 8);
  const yDaRetaNoMeio = naOrbita.y + ((destino.y - naOrbita.y) * (noMeio.x - naOrbita.x)) / (destino.x - naOrbita.x);
  assert.ok(noMeio.y < yDaRetaNoMeio - 10);
  const opacidadeNoMeio = pontoDe(cena.quadro(1840), "lua:I-2:0")?.opacidade ?? 0;
  assert.ok(opacidadeNoMeio > 0 && opacidadeNoMeio < 0.8);
  for (let agora = 1880; agora <= 9000; agora += 40) cena.avancar(agora);
  const noDestino = planetaNoQuadro(cena.quadro(9000), "I-2");
  pertoDe(noDestino.x, destino.x, 6);
  pertoDe(noDestino.y, destino.y, 6);
  pertoDe(noDestino.raio, 8, 0.01);
  pertoDe(planetaNoQuadro(cena.quadro(9000), "I-3").raio, 5, 0.01);
  pertoDe(planetaNoQuadro(cena.quadro(9000), "I-4").raio, 3.5, 0.01);
  pertoDe(distanciaEmRaiosDaOrbita(cena.quadro(9000), "I-3", "I-2", 18 + 10 + 16), 1, 0.01);
  pertoDe(pontoDe(cena.quadro(9000), "lua:I-2:0")?.opacidade ?? 0, 0.8, 0.01);
});

test("a demanda que passa a depender de outra voa da coluna para a órbita, encolhendo, e assentar encerra o voo", () => {
  const cena = new CenaDaConstelacao();
  const livres = [planeta({ demanda: "I-1", indiceDaColuna: 2 }), planeta({ demanda: "I-2", indiceDaColuna: 8 })];
  cena.sincronizar(constelacao({ planetas: livres }), 0);
  cena.assentar(0);
  const naColuna = planetaNoQuadro(cena.quadro(0), "I-2");
  const comDependencia = [
    planeta({ demanda: "I-1", indiceDaColuna: 2 }),
    planeta({ demanda: "I-2", indiceDaColuna: 8, orbita: "I-1", nivel: 1, bloqueios: ["I-1"] }),
  ];
  cena.sincronizar(constelacao({ planetas: comDependencia }), 100);
  assert.deepEqual(
    [planetaNoQuadro(cena.quadro(100), "I-2").x, planetaNoQuadro(cena.quadro(100), "I-2").y],
    [naColuna.x, naColuna.y],
  );
  assert.equal(cena.corpos().length, 1);
  cena.sincronizar(constelacao({ planetas: comDependencia }), 200);
  cena.avancar(240);
  assert.ok(planetaNoQuadro(cena.quadro(240), "I-2").x < naColuna.x);
  cena.assentar(240);
  const assentado = cena.quadro(240);
  pertoDe(distanciaEmRaiosDaOrbita(assentado, "I-2", "I-1", 8 + 10 + 5), 1);
  pertoDe(planetaNoQuadro(assentado, "I-2").raio, 5);
  assert.equal(assentado.orbitas.length, 1);
});

test("o dependente que nasce numa órbita que ainda vai abrir começa no centro do planeta, com o rótulo no lugar", () => {
  const cena = new CenaDaConstelacao();
  cena.sincronizar(constelacao({ planetas: [planeta({ demanda: "I-1" })] }), 0);
  cena.assentar(0);
  cena.sincronizar(
    constelacao({
      planetas: [planeta({ demanda: "I-1" }), planeta({ demanda: "I-2", orbita: "I-1", nivel: 1, bloqueios: ["I-1"] })],
    }),
    100,
  );
  const quadro = cena.quadro(100);
  assert.deepEqual(
    [planetaNoQuadro(quadro, "I-2").x, planetaNoQuadro(quadro, "I-2").y],
    [planetaNoQuadro(quadro, "I-1").x, planetaNoQuadro(quadro, "I-1").y],
  );
  assert.deepEqual([planetaNoQuadro(quadro, "I-2").xDoRotulo, planetaNoQuadro(quadro, "I-2").yDoRotulo], [0, 0]);
  assert.deepEqual(quadro.orbitas, []);
});
