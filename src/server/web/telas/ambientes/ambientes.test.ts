import assert from "node:assert/strict";
import { test } from "node:test";
import type { AmbientesEmUso } from "../../../system/api/contrato/ambientes.ts";
import { paginaDeAmbientes } from "./ambientes.ts";

const IMAGEM_COM_HASH = `fabriquinha/loja:${"6564fb50".repeat(8)}`;

const ocupadoComAgente: AmbientesEmUso["containers"][number] = {
  id: "c1",
  slot: 1,
  imagem: IMAGEM_COM_HASH,
  estado: "alocado",
  medido: { cpus: 1.24, memoria_mb: 682 },
  projeto: "loja",
  demanda: "I-37",
  ticket: "I-37.T1",
  worktree: "loja/I-37/rodadas/1",
  caminho_completo_da_worktree: "/dados/worktrees/loja/I-37/rodadas/1",
  branch: "fabriquinha/I-37-1",
};
const livre: AmbientesEmUso["containers"][number] = {
  ...ocupadoComAgente,
  id: "c2",
  slot: 2,
  estado: "livre",
  medido: { cpus: 0, memoria_mb: 12 },
  projeto: null,
  demanda: null,
  ticket: null,
  worktree: null,
  caminho_completo_da_worktree: null,
  branch: null,
};

const paginaDoConjunto = (...containers: AmbientesEmUso["containers"]) =>
  paginaDeAmbientes({ tipo: "container", containers });

test("container com agente: o slot, rodando, CPU e memória em número grande e a demanda no rodapé com a worktree no title", () => {
  const html = paginaDoConjunto(ocupadoComAgente);
  assert.match(
    html,
    /<h1>Ambientes<\/h1><span class="muted">1 slot · 1 com agente rodando · atualiza a cada 5 s<\/span>/,
  );
  assert.ok(
    html.includes(
      '<article class="slot" data-container="c1"><div class="cabeca-do-slot"><h2>Slot 1</h2><span class="pill pill-rodando">rodando</span></div>' +
        '<div class="recursos-do-slot"><div class="recurso"><span class="recurso-rotulo">CPU</span><span class="recurso-medida"><strong>1,2</strong><span>CPUs</span></span></div>' +
        '<div class="recurso"><span class="recurso-rotulo">Memória</span><span class="recurso-medida"><strong>682</strong><span>MB</span></span></div></div>' +
        '<div class="rodape-do-slot"><a class="demanda-do-slot" href="/demandas/I-37" title="/dados/worktrees/loja/I-37/rodadas/1\nfabriquinha/I-37-1"><span class="id">I-37.T1</span><span class="corta">loja/I-37/rodadas/1</span></a></div></article>',
    ),
    html,
  );
});

test("a imagem aparece uma vez no topo, com a tag de hash encurtada e inteira no title; a curta sai inteira", () => {
  const html = paginaDoConjunto(ocupadoComAgente, livre);
  assert.equal(html.match(/class="imagem-dos-slots"/g)?.length, 1);
  assert.ok(html.includes(`<span class="imagem-dos-slots" title="${IMAGEM_COM_HASH}">imagem 6564fb50</span>`));
  assert.match(
    paginaDoConjunto({ ...livre, imagem: "node:22 <x>" }),
    /title="node:22 &#60;x&#62;">imagem node:22 &#60;x&#62;</,
  );
  assert.match(paginaDoConjunto({ ...livre, imagem: "sem-tag" }), />imagem sem-tag</);
});

test("container livre: o estado e o uso, e o rodapé diz que não há demanda", () => {
  const html = paginaDoConjunto(livre);
  assert.match(html, /<h2>Slot 2<\/h2><span class="pill pill-neutro">livre<\/span>/);
  assert.match(html, /<strong>0,0<\/strong><span>CPUs<\/span>.*<strong>12<\/strong><span>MB<\/span>/);
  assert.match(html, /<div class="rodape-do-slot"><span>Nenhuma demanda<\/span><\/div>/);
  assert.match(html, /1 slot · 0 com agente rodando/);
});

test("alocado entre um ticket e outro: parado, sem agente agora, a demanda no lugar do ticket e a memória em GB", () => {
  const html = paginaDoConjunto({
    ...ocupadoComAgente,
    ticket: null,
    worktree: null,
    caminho_completo_da_worktree: null,
    medido: { cpus: 1.8, memoria_mb: 1075 },
  });
  assert.match(html, /<span class="pill pill-neutro">parado<\/span>/);
  assert.match(html, /<strong>1,05<\/strong><span>GB<\/span>/);
  assert.match(
    html,
    /<span>Nenhum agente agora<\/span><a class="demanda-do-slot" href="\/demandas\/I-37" title="fabriquinha\/I-37-1"><span class="id">I-37<\/span><\/a>/,
  );
});

test("sujo vem em destaque; sem medida do docker, a caixa avisa; sem slot, o id do container nomeia a caixa", () => {
  assert.match(paginaDoConjunto({ ...livre, estado: "sujo" }), /<span class="pill pill-aguarda">sujo<\/span>/);
  assert.match(
    paginaDoConjunto({ ...livre, medido: null }),
    /<div class="recursos-do-slot"><p class="muted sem-medida">O docker não respondeu a medida agora\.<\/p><\/div>/,
  );
  assert.match(
    paginaDoConjunto({ ...livre, slot: null, id: "c<2>" }),
    /<h2><span class="mono">c&#60;2&#62;<\/span><\/h2>/,
  );
});

test("conjunto vazio e host_local explicam em vez de ficar sem nada", () => {
  assert.match(paginaDoConjunto(), /<span class="muted">atualiza a cada 5 s<\/span>.*Nenhum container no conjunto/);
  const html = paginaDeAmbientes({ tipo: "host_local", containers: [] });
  assert.match(
    html,
    /<h1>Ambientes<\/h1><\/div><\/div><p class="muted">O trabalho roda no host: não há containers\.<\/p>/,
  );
  assert.doesNotMatch(html, /class="slot"/);
});
