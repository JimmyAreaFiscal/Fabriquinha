import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AmbientesEmUso } from "../../../system/api/contrato/ambientes.ts";
import type { SessaoDeDemanda } from "../../../system/api/contrato/sessoes/historico.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";
import { paginaDeAmbientes } from "./ambientes.ts";

type ContextoDosAmbientes = Parameters<typeof paginaDeAmbientes>[1];

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));

const IMAGEM_COM_HASH = `/dados/kits/${"6564fb50".repeat(8)}`;
const AGORA = Date.parse("2026-12-13T20:15:00.000Z");

const ocupadoComAgente: AmbientesEmUso["vagas"][number] = {
  id: "c1",
  nome_da_vaga: "fab-3f9a-slot-1",
  slot: 1,
  imagem: IMAGEM_COM_HASH,
  estado: "alocado",
  medido: { cpus: 1.24, memoria_mb: 682 },
  projeto: "loja",
  demanda: "I-37",
  ticket: "I-36.T9, I-37.T1",
  worktree: "loja/I-37/rodadas/1",
  caminho_completo_da_worktree: "/dados/worktrees/loja/I-37/rodadas/1",
  branch: "fabriquinha/I-37-1",
};
const sujo: AmbientesEmUso["vagas"][number] = {
  ...ocupadoComAgente,
  id: "c2",
  nome_da_vaga: "fab-3f9a-slot-2",
  slot: 2,
  estado: "sujo",
  medido: { cpus: 0, memoria_mb: 12 },
  projeto: null,
  demanda: null,
  ticket: null,
  worktree: null,
  caminho_completo_da_worktree: null,
  branch: null,
};

const sessaoAtiva: SessaoDeDemanda = {
  sessao: "s/1",
  projeto: "loja",
  demanda: "I-37",
  titulo: "A devolução <mostra> o que falhou",
  ticket: "I-37.T1",
  etapa: "implementar",
  modo: "autonomo",
  estado: "rodando",
  desde: "2026-12-13T20:10:00.000Z",
  inicio: "2026-12-13T20:00:00.000Z",
  resultado: "concluida",
};

const CONTEXTO: ContextoDosAmbientes = {
  limite: { cpus: 4, memoria_mb: 4096 },
  sessoesAtivas: [{ ...sessaoAtiva, ticket: "I-99.T1", sessao: "outra" }, sessaoAtiva],
  agora: AGORA,
};

const paginaDoConjunto = (...vagas: AmbientesEmUso["vagas"]) => paginaDeAmbientes({ tipo: "microvm", vagas }, CONTEXTO);

test("CA-5: a página Ambientes mostra a vaga pelo nome e não contém container", () => {
  const html = paginaDoConjunto(ocupadoComAgente, sujo);
  assert.match(html, /<h2 class="mono">fab-3f9a-slot-1<\/h2>/);
  assert.match(html, /<h2 class="mono">fab-3f9a-slot-2<\/h2>/);
  assert.doesNotMatch(html, /container/i);
});

test("vaga com agente: CPU e memória contra o limite com barra e porcentagem, a sessão ativa e a demanda com o título", () => {
  const html = paginaDoConjunto(ocupadoComAgente);
  assert.match(
    html,
    /<h1>Ambientes<\/h1><span class="muted">1 slot · 1 com agente rodando · cada slot tem 4 CPUs e 4 GB · atualiza a cada 5 s<\/span>/,
  );
  assert.equal(
    html.slice(html.indexOf("<article"), html.indexOf("</article>") + 10),
    '<article class="slot" data-vaga="c1"><div class="cabeca-do-slot"><h2 class="mono">fab-3f9a-slot-1</h2><span class="pill pill-rodando">rodando</span></div>' +
      '<div class="recursos-do-slot"><div class="recurso"><span class="recurso-rotulo">CPU</span><span class="recurso-medida"><strong>1,2</strong><span>de 4 CPUs</span></span><span class="barra-recurso"><span style="width: 31%"></span></span><span class="recurso-rotulo">31% do limite</span></div>' +
      '<div class="recurso"><span class="recurso-rotulo">Memória</span><span class="recurso-medida"><strong>682</strong><span>MB de 4 GB</span></span><span class="barra-recurso"><span style="width: 17%"></span></span><span class="recurso-rotulo">17% do limite</span></div></div>' +
      '<div class="rodape-do-slot"><span class="sessao-do-slot"><span class="etapa-do-slot">Implementação</span><a href="/sessions/s%2F1">há 15\u00a0min →</a></span>' +
      '<a class="demanda-do-slot" href="/demandas/I-37" title="A devolução &#60;mostra&#62; o que falhou\n/dados/worktrees/loja/I-37/rodadas/1\nfabriquinha/I-37-1"><span class="id">I-36.T9, I-37.T1</span><span class="corta">A devolução &#60;mostra&#62; o que falhou</span></a></div></article>',
  );
});

test("acima do limite a barra fica cheia e marcada; limites quebrados e em MB saem por extenso", () => {
  const html = paginaDeAmbientes(
    { tipo: "microvm", vagas: [{ ...ocupadoComAgente, medido: { cpus: 3, memoria_mb: 1075 } }] },
    { ...CONTEXTO, limite: { cpus: 2.5, memoria_mb: 1000 } },
  );
  assert.match(
    html,
    /<span>de 2,5 CPUs<\/span><\/span><span class="barra-recurso acima-do-limite"><span style="width: 100%"><\/span><\/span><span class="recurso-rotulo">120% do limite/,
  );
  assert.match(html, /<strong>1,05<\/strong><span>GB de 1\.000 MB<\/span>.*108% do limite/);
  assert.match(html, /cada slot tem 2,5 CPUs e 1\.000 MB/);
});

test("ticket rodando sem sessão ativa na lista: o rodapé só traz a demanda, com a worktree no lugar do título", () => {
  const html = paginaDeAmbientes({ tipo: "microvm", vagas: [ocupadoComAgente] }, { ...CONTEXTO, sessoesAtivas: [] });
  assert.match(
    html,
    /<div class="rodape-do-slot"><a class="demanda-do-slot" href="\/demandas\/I-37" title="\/dados\/worktrees\/loja\/I-37\/rodadas\/1\nfabriquinha\/I-37-1"><span class="id">I-36\.T9, I-37\.T1<\/span><span class="corta">loja\/I-37\/rodadas\/1<\/span><\/a><\/div>/,
  );
});

test("a imagem aparece uma vez no topo, com o hash do Kit encurtado e o caminho inteiro no title; a sem hash sai inteira", () => {
  const html = paginaDoConjunto(ocupadoComAgente, sujo);
  assert.equal(html.match(/class="imagem-dos-slots"/g)?.length, 1);
  assert.ok(html.includes(`<span class="imagem-dos-slots" title="${IMAGEM_COM_HASH}">imagem 6564fb50</span>`));
  assert.match(
    paginaDoConjunto({ ...sujo, imagem: "node:22 <x>" }),
    /title="node:22 &#60;x&#62;">imagem node:22 &#60;x&#62;</,
  );
  assert.match(paginaDoConjunto({ ...sujo, imagem: "sem-tag" }), />imagem sem-tag</);
});

test("vaga suja: o estado em destaque e o uso contra o limite, e o rodapé diz que não há demanda", () => {
  const html = paginaDoConjunto(sujo);
  assert.match(html, /<h2 class="mono">fab-3f9a-slot-2<\/h2><span class="pill pill-aguarda">sujo<\/span>/);
  assert.doesNotMatch(html, /livre/);
  assert.match(
    html,
    /<strong>0,0<\/strong><span>de 4 CPUs<\/span>.*0% do limite.*<strong>12<\/strong><span>MB de 4 GB<\/span>/,
  );
  assert.match(html, /<div class="rodape-do-slot"><span>Nenhuma demanda<\/span><\/div>/);
  assert.match(html, /1 slot · 0 com agente rodando/);
});

test("alocado entre um ticket e outro: parado, sem agente agora e a demanda no lugar do ticket", () => {
  const html = paginaDoConjunto({
    ...ocupadoComAgente,
    ticket: null,
    worktree: null,
    caminho_completo_da_worktree: null,
  });
  assert.match(html, /<span class="pill pill-neutro">parado<\/span>/);
  assert.match(
    html,
    /<span>Nenhum agente agora<\/span><a class="demanda-do-slot" href="\/demandas\/I-37" title="fabriquinha\/I-37-1"><span class="id">I-37<\/span><\/a>/,
  );
});

test("sem medida do docker, a caixa avisa; sem slot, o nome da vaga continua na caixa, escapado", () => {
  assert.match(
    paginaDoConjunto({ ...sujo, medido: null }),
    /<div class="recursos-do-slot"><p class="muted sem-medida">O sbx não respondeu a medida agora\.<\/p><\/div>/,
  );
  assert.match(
    paginaDoConjunto({ ...sujo, slot: null, nome_da_vaga: "vaga<2>" }),
    /<h2 class="mono">vaga&#60;2&#62;<\/h2>/,
  );
});

test("conjunto vazio e host_local explicam em vez de ficar sem nada", () => {
  assert.match(paginaDoConjunto(), /<span class="muted">atualiza a cada 5 s<\/span>.*Nenhuma vaga no conjunto/);
  const html = paginaDeAmbientes({ tipo: "host_local", vagas: [] }, CONTEXTO);
  assert.match(html, /<h1>Ambientes<\/h1><\/div><\/div><p class="muted">O trabalho roda no host: não há vagas\.<\/p>/);
  assert.doesNotMatch(html, /class="slot"/);
});
