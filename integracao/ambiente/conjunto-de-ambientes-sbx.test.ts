/**
 * O ciclo da vaga no sbx de verdade, pela gestão de Ambientes: aloca, mede, limpa, reusa o slot, reconcilia e restringe a
 * rede, com um projeto mínimo. Só roda com `FABRIQUINHA_TESTE_SBX`.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { AmbienteContainer } from "../../apoio-testes/falsos/ambiente_falso.ts";
import { abrirSessaoNoSandbox, pularSemSbx, sbxDaMaquina, vagaNoSbx } from "../../apoio-testes/falsos/sbx_que_cai.ts";
import { abrigarNoAmbiente } from "../../src/modulos/ambiente/sandboxes/publico.ts";
import { PACOTE } from "../../src/shared/infra/isolamento_do_ambiente.ts";
import { gestaoComSbx, repositorioSemDependencias, rodarNaVaga } from "./apoio-de-sbx.ts";

const COM_SBX = pularSemSbx();

const projetoMinimo = (raiz: string) => ({
  raiz_git: repositorioSemDependencias(raiz),
  arquivos_de_dependencias: ["package.json"],
});

test("aloca, mede, limpa e reusa o slot numa vaga nova, com os limites da Configuração no sbx", COM_SBX, async (t) => {
  const { raiz, instancia, gestao, alocar } = await gestaoComSbx(t);
  const projeto = projetoMinimo(raiz);

  const alocado = await alocar("espaco-1", projeto);
  assert.equal(alocado.container_id, `${instancia}-slot-1`);
  const criada = vagaNoSbx(alocado.container_id);
  assert.equal(criada?.status, "running");
  assert.equal(criada.cpus, 1);
  assert.equal(criada.memory_mib, 1024);

  const [medido] = await gestao.listar();
  assert.equal(medido?.id, alocado.id);
  assert.ok(medido.medido && medido.medido.cpus >= 0 && medido.medido.memoria_mb > 0, JSON.stringify(medido));

  await gestao.limpar(alocado.id);
  assert.equal(vagaNoSbx(alocado.container_id), undefined);
  assert.deepEqual(await gestao.listar(), []);

  const novo = await alocar("espaco-2", projeto);
  assert.equal(novo.container_id, alocado.container_id);
  assert.notEqual(vagaNoSbx(novo.container_id)?.id, criada.id);
});

test(
  "CA-7: a vaga do slot reusado não traz a credencial, a sessão do pi nem os pids da anterior",
  COM_SBX,
  async (t) => {
    const { raiz, gestao, alocar } = await gestaoComSbx(t);
    const projeto = projetoMinimo(raiz);
    const primeira = await alocar("espaco-1", projeto);
    const deixarRastros = await rodarNaVaga(
      primeira,
      'mkdir -p "$HOME/.claude" "$HOME/.pi/agent/sessions/sobra" && echo rastro-da-anterior > "$HOME/.claude/.credentials.json"',
    );
    assert.equal(deixarRastros.codigo, 0, deixarRastros.saida);
    await gestao.limpar(primeira.id);

    const segunda = await alocar("espaco-2", projeto);

    assert.equal(segunda.container_id, primeira.container_id);
    const rastros = sbxDaMaquina(
      "exec",
      segunda.container_id,
      "sh",
      "-c",
      'grep -r rastro-da-anterior "$HOME/.claude" 2>/dev/null; find "$HOME/.pi/agent/sessions" /fabriquinha/pids -mindepth 1 2>/dev/null; true',
    );
    assert.equal(rastros, "");
  },
);

test(
  "a vaga roda o pi do host e o fabriquinha do pacote, e o sandbox criado fora da instância continua igual",
  COM_SBX,
  async (t) => {
    const { raiz, instancia, gestao, subirOServico, alocar } = await gestaoComSbx(t);
    const deFora = `${instancia}-de-fora`;
    sbxDaMaquina("--no-input", "create", "--name", deFora, "--cpus", "1", "--memory", "1024m", "shell");
    t.after(await abrirSessaoNoSandbox(deFora));
    const antes = vagaNoSbx(deFora);
    assert.equal(antes?.status, "running");

    const depoisDaSubida = await subirOServico();
    const alocado = await alocar("espaco", projetoMinimo(raiz), depoisDaSubida);

    const pi = await rodarNaVaga(alocado, "pi --version");
    assert.equal(pi.codigo, 0, pi.saida);
    assert.match(pi.saida, /\d+\.\d+\.\d+/);
    const cli = await rodarNaVaga(alocado, "command -v fabriquinha");
    assert.equal(cli.saida.trim(), join(PACOTE, "bin", "fabriquinha"));
    const outros = await rodarNaVaga(alocado, "for c in az claude codex; do command -v $c; done; true");
    assert.equal(outros.saida.trim(), "");

    await gestao.limpar(alocado.id);
    const depois = vagaNoSbx(deFora);
    assert.equal(depois?.id, antes.id);
    assert.equal(depois.status, "running");
  },
);

test(
  "I-315 CA-3: a vaga que parou é eliminada na reconciliação, as sessões do ocupante ficam no Espaço e ele recebe uma vaga nova",
  COM_SBX,
  async (t) => {
    const { banco, raiz, subirOServico, alocar } = await gestaoComSbx(t);
    const projeto = projetoMinimo(raiz);
    const antes = await alocar("espaco-1", projeto);
    const idNoSbx = vagaNoSbx(antes.container_id)?.id;
    mkdirSync(join(raiz, "sessoes", "s1"), { recursive: true });
    writeFileSync(join(raiz, "sessoes", "s1", "conversa.jsonl"), "conversa");
    abrigarNoAmbiente(raiz, antes.id, "sessoes", "s1");

    sbxDaMaquina("stop", antes.container_id);
    const depoisDaSubida = await subirOServico();

    assert.equal(vagaNoSbx(antes.container_id), undefined);
    assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(antes.id)?.estado, "eliminado");
    assert.equal(readlinkSync(join(raiz, "sessoes", "s1")), join(raiz, "espacos", "espaco-1", "sessoes", "s1"));
    assert.equal(readFileSync(join(raiz, "sessoes", "s1", "conversa.jsonl"), "utf8"), "conversa");

    const depois = await alocar("espaco-1", projeto, depoisDaSubida);
    assert.notEqual(depois.id, antes.id);
    const recriada = vagaNoSbx(depois.container_id);
    assert.notEqual(recriada?.id, idNoSbx);
    assert.equal(recriada?.status, "running");
    assert.equal(existsSync(join(raiz, "ambientes", antes.id, "sessoes", "s1")), false);
  },
);

/** O proxy da vaga responde 403 ao destino barrado, e o `curl` sai com 0: só o status diz se o pedido saiu. */
const statusHttpNaVaga = async (ambiente: AmbienteContainer, url: string): Promise<string> =>
  (await rodarNaVaga(ambiente, `curl -s -m 30 -o /dev/null -w "%{http_code}" ${url}`)).saida.trim();

test(
  "CA-3 e CA-5: a vaga não abre destino fora da lista, o registro do sbx o mostra bloqueado, e o destino acrescentado vale na vaga seguinte",
  COM_SBX,
  async (t) => {
    const { raiz, gestao, configuracao, alocar } = await gestaoComSbx(t, {
      destinos_de_rede: ["api.anthropic.com:443"],
    });
    const projeto = projetoMinimo(raiz);
    const fechada = await alocar("espaco-1", projeto);

    assert.equal(await statusHttpNaVaga(fechada, "https://example.com"), "403");
    assert.equal(await statusHttpNaVaga(fechada, "https://pypi.org"), "403");
    const registro = JSON.parse(sbxDaMaquina("policy", "log", fechada.container_id, "--json")) as {
      blocked: { host: string }[];
    };
    assert.ok(
      registro.blocked.some(({ host }) => host === "example.com:443"),
      JSON.stringify(registro),
    );

    configuracao.atual = { ...configuracao.atual, destinos_de_rede: ["api.anthropic.com:443", "pypi.org:443"] };
    await gestao.limpar(fechada.id);
    const comPypi = await alocar("espaco-2", projeto);

    assert.equal(await statusHttpNaVaga(comPypi, "https://pypi.org"), "200");
    assert.equal(await statusHttpNaVaga(comPypi, "https://example.com"), "403");
  },
);
