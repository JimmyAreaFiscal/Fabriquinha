import assert from "node:assert/strict";
import { test } from "node:test";
import { menuLateral } from "./menu.ts";

type EstadoDoMenu = Parameters<typeof menuLateral>[0];

const estado = (parcial: Partial<EstadoDoMenu> = {}): EstadoDoMenu => ({
  pagina: "inicio",
  projetoAtual: undefined,
  aguardando: 0,
  projetos: [],
  tema: "dark",
  ...parcial,
});

const itensMarcados = (html: string): string[] =>
  [...html.matchAll(/<a class="menu-item[^"]*" href="([^"]+)" aria-current="page">/g)].map(
    (capturasDoLink) => capturasDoLink[1] ?? "",
  );

test("o menu tem a marca, o Para você, a Mesa de Trabalho logo abaixo, os grupos e a Configuração, sem Demandas", () => {
  const html = menuLateral(estado({ projetos: ["aira-backend", "fabriquinha"] }));
  assert.match(html, /^<nav aria-label="Páginas">/);
  assert.match(
    html,
    /<span class="menu-marca"><img src="\/static\/marca\/fabriquinha-icone-escuro\.svg" width="24" height="24" alt=""><span>Fabriquinha<\/span><\/span>/,
  );
  assert.deepEqual(
    [...html.matchAll(/<a class="menu-item[^"]*" href="([^"]+)"/g)].map((capturasDoLink) => capturasDoLink[1]),
    [
      "/home",
      "/mesa",
      "/projects/aira-backend",
      "/projects/fabriquinha",
      "/personas",
      "/skills",
      "/metrics",
      "/uso",
      "/history",
      "/ambientes",
      "/config",
    ],
  );
  assert.deepEqual(
    [...html.matchAll(/<span class="menu-grupo">([^<]+)<\/span>/g)].map((capturasDoGrupo) => capturasDoGrupo[1]),
    ["Projetos", "Agentes", "Acompanhar"],
  );
  assert.match(
    html,
    /Métricas<\/span><\/a><a class="menu-item" href="\/uso"><svg[^>]*>.*?<\/svg><span class="menu-rotulo">Uso da Fabriquinha</,
  );
  assert.doesNotMatch(html, /Demandas|Auditoria/);
});

test("sem projetos cadastrados, o grupo Projetos some; o nome do projeto sai escapado e no caminho codificado", () => {
  assert.doesNotMatch(menuLateral(estado()), /Projetos/);
  assert.match(
    menuLateral(estado({ projetos: ["a b<i>"] })),
    /href="\/projects\/a%20b%3Ci%3E"><span class="menu-marca-do-projeto"><\/span><span class="menu-rotulo">a b&#60;i&#62;<\/span>/,
  );
});

test("o Para você mostra o que aguarda o Auditor só quando há", () => {
  assert.match(
    menuLateral(estado({ aguardando: 6 })),
    /<span class="menu-rotulo">Para você<\/span><span class="contador" title="o que aguarda você">6<\/span><\/a>/,
  );
  assert.doesNotMatch(menuLateral(estado({ aguardando: 0 })), /contador/);
});

test("o item da página atual fica marcado: a demanda no Para você, o projeto aberto nas páginas de projeto", () => {
  const projetos = ["loja", "outra"];
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "inicio" }))), ["/home"]);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "demanda" }))), ["/home"]);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "mesa" }))), ["/mesa"]);
  for (const pagina of ["projeto", "heatmap", "sdlc", "demandas"] as const) {
    assert.deepEqual(itensMarcados(menuLateral(estado({ pagina, projetoAtual: "loja", projetos }))), [
      "/projects/loja",
    ]);
  }
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "projeto", projetos }))), []);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "metricas", projetoAtual: "loja", projetos }))), [
    "/metrics",
  ]);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "uso" }))), ["/uso"]);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "persona" }))), ["/personas"]);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "skills" }))), ["/skills"]);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "historico" }))), ["/history"]);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "ambientes" }))), ["/ambientes"]);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "configuracao" }))), ["/config"]);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: "chat" }))), []);
  assert.deepEqual(itensMarcados(menuLateral(estado({ pagina: undefined }))), []);
});

test("o botão do tema tem rótulo e mostra a lua no escuro e o sol no claro, com o logo do tema", () => {
  const escuro = menuLateral(estado({ tema: "dark" }));
  const claro = menuLateral(estado({ tema: "light" }));
  for (const html of [escuro, claro]) {
    assert.match(
      html,
      /<button type="button" class="menu-tema" data-alternar-tema aria-label="Alternar tema claro e escuro" title="Alternar tema">/,
    );
  }
  assert.match(escuro, /<path d="M21 12\.8A9/);
  assert.doesNotMatch(escuro, /<circle cx="12" cy="12" r="4"/);
  assert.match(claro, /<circle cx="12" cy="12" r="4" fill="currentColor"\/>/);
  assert.doesNotMatch(claro, /<path d="M21 12\.8A9/);
  assert.match(claro, /fabriquinha-icone-claro\.svg/);
});
