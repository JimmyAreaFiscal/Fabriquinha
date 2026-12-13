import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventoDeVisitaMedido } from "./medicao.ts";
import { gerarIdDaVisita, iniciarVisitas } from "./visitas.ts";

type Ouvinte = (evento: { target: unknown }) => void;

function ambienteDeTeste(alturaDaPagina: number) {
  const ouvintes = new Map<string, Ouvinte>();
  const medidos: EventoDeVisitaMedido[] = [];
  let ids = 0;
  const janela = {
    innerHeight: 800,
    scrollY: 0,
    addEventListener: (tipo: string, ouvinte: Ouvinte) => void ouvintes.set(tipo, ouvinte),
  };
  const documento = { documentElement: { scrollHeight: alturaDaPagina } };
  const abrirVisita = iniciarVisitas({
    janela: janela as never,
    documento,
    medir: (evento) => void medidos.push(evento),
    gerarIdDaVisita: () => `v${String(++ids)}`,
  });
  return {
    abrirVisita,
    medidos,
    janela,
    documento,
    clicar: (alvo: unknown) => ouvintes.get("click")?.({ target: alvo }),
    rolar: () => ouvintes.get("scroll")?.({ target: null }),
  };
}

const elemento = (...seletores: string[]) => ({
  closest: () => ({ matches: (seletor: string) => seletores.includes(seletor) }),
});
const foraDeElementoInterativo = { closest: () => null };
const desenhada = Promise.resolve();

test("cada página desenhada abre uma visita nova, com o projeto ou a demanda da URL", async () => {
  const ambiente = ambienteDeTeste(5000);
  ambiente.abrirVisita({ pagina: "metricas" }, desenhada);
  ambiente.abrirVisita({ pagina: "heatmap", projeto: "loja" }, desenhada);
  ambiente.abrirVisita({ pagina: "demanda", demanda: "I-1" }, desenhada);
  await desenhada;
  assert.deepEqual(JSON.parse(JSON.stringify(ambiente.medidos)), [
    { tipo: "visita_de_tela", pagina: "metricas", visita: "v1" },
    { tipo: "visita_de_tela", pagina: "heatmap", visita: "v2", projeto: "loja" },
    { tipo: "visita_de_tela", pagina: "demanda", visita: "v3", demanda: "I-1" },
  ]);
});

test("o clique em botão, link, chip e aba conta na visita corrente só pelo tipo do elemento", () => {
  const ambiente = ambienteDeTeste(5000);
  ambiente.clicar(elemento("button"));
  ambiente.abrirVisita({ pagina: "demanda", demanda: "I-1" }, new Promise(() => undefined));
  ambiente.clicar(elemento("button"));
  ambiente.clicar(elemento("a"));
  ambiente.clicar(elemento("a", ".dm-chip"));
  ambiente.clicar(elemento("a", "[role=tab], .abas a"));
  ambiente.clicar(foraDeElementoInterativo);
  ambiente.clicar(null);
  ambiente.clicar({});
  const cliques = ambiente.medidos.filter((evento) => evento.tipo === "clique_na_visita");
  assert.deepEqual(
    cliques.map((clique) => clique.elemento),
    ["botao", "link", "chip", "aba"],
  );
  assert.ok(cliques.every((clique) => clique.visita === "v1" && clique.demanda === "I-1"));
});

test("a página mais alta que a janela só fica rolada até o fim quando chega ao fim, uma vez só", async () => {
  const ambiente = ambienteDeTeste(2000);
  ambiente.rolar();
  ambiente.abrirVisita({ pagina: "inicio" }, desenhada);
  await desenhada;
  ambiente.rolar();
  ambiente.janela.scrollY = 600;
  ambiente.rolar();
  assert.equal(ambiente.medidos.filter((evento) => evento.tipo === "fim_da_visita").length, 0);
  ambiente.janela.scrollY = 1200;
  ambiente.rolar();
  ambiente.rolar();
  assert.deepEqual(
    ambiente.medidos.filter((evento) => evento.tipo === "fim_da_visita").map((evento) => evento.visita),
    ["v1"],
  );
});

test("a página que cabe na janela fica rolada até o fim quando termina de desenhar, mesmo se o desenho falhar", async () => {
  const ambiente = ambienteDeTeste(700);
  const falhou = Promise.reject(new Error("api fora"));
  ambiente.abrirVisita({ pagina: "metricas" }, desenhada);
  ambiente.abrirVisita({ pagina: "historico" }, falhou);
  await falhou.catch(() => undefined);
  await desenhada;
  const fins = ambiente.medidos.filter((evento) => evento.tipo === "fim_da_visita");
  assert.deepEqual(
    fins.map((evento) => evento.visita),
    ["v2"],
  );
});

test("a visita trocada antes do desenho terminar não marca fim com a página nova", async () => {
  const ambiente = ambienteDeTeste(700);
  let terminar: () => void = () => undefined;
  ambiente.abrirVisita({ pagina: "metricas" }, new Promise<void>((resolver) => (terminar = resolver)));
  ambiente.abrirVisita({ pagina: "historico" }, new Promise(() => undefined));
  terminar();
  await desenhada;
  assert.equal(ambiente.medidos.filter((evento) => evento.tipo === "fim_da_visita").length, 0);
});

test("gerarIdDaVisita gera ids diferentes de 16 caracteres hexadecimais", () => {
  const id = gerarIdDaVisita();
  assert.match(id, /^[0-9a-f]{16}$/);
  assert.notEqual(id, gerarIdDaVisita());
});
