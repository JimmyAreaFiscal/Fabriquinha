/**
 * O ciclo da vaga no sbx de verdade, pela gestão de Ambientes: aloca, mede, limpa, reusa o slot, reconcilia e restringe a
 * rede, com um projeto mínimo. Só roda com `FABRIQUINHA_TESTE_SBX`.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { AmbienteMicrovm } from "../../apoio-testes/falsos/ambiente_falso.ts";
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
  assert.equal(alocado.nome_da_vaga, `${instancia}-slot-1`);
  const criada = vagaNoSbx(alocado.nome_da_vaga);
  assert.equal(criada?.status, "running");
  assert.equal(criada.cpus, 1);
  assert.equal(criada.memory_mib, 1024);

  const [medido] = await gestao.listar();
  assert.equal(medido?.id, alocado.id);
  assert.ok(medido.medido && medido.medido.cpus >= 0 && medido.medido.memoria_mb > 0, JSON.stringify(medido));

  await gestao.limpar(alocado.id);
  assert.equal(vagaNoSbx(alocado.nome_da_vaga), undefined);
  assert.deepEqual(await gestao.listar(), []);

  const novo = await alocar("espaco-2", projeto);
  assert.equal(novo.nome_da_vaga, alocado.nome_da_vaga);
  assert.notEqual(vagaNoSbx(novo.nome_da_vaga)?.id, criada.id);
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

    assert.equal(segunda.nome_da_vaga, primeira.nome_da_vaga);
    const rastros = sbxDaMaquina(
      "exec",
      segunda.nome_da_vaga,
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
    const idNoSbx = vagaNoSbx(antes.nome_da_vaga)?.id;
    mkdirSync(join(raiz, "sessoes", "s1"), { recursive: true });
    writeFileSync(join(raiz, "sessoes", "s1", "conversa.jsonl"), "conversa");
    abrigarNoAmbiente(raiz, antes.id, "sessoes", "s1");

    sbxDaMaquina("stop", antes.nome_da_vaga);
    const depoisDaSubida = await subirOServico();

    assert.equal(vagaNoSbx(antes.nome_da_vaga), undefined);
    assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(antes.id)?.estado, "eliminado");
    assert.equal(readlinkSync(join(raiz, "sessoes", "s1")), join(raiz, "espacos", "espaco-1", "sessoes", "s1"));
    assert.equal(readFileSync(join(raiz, "sessoes", "s1", "conversa.jsonl"), "utf8"), "conversa");

    const depois = await alocar("espaco-1", projeto, depoisDaSubida);
    assert.notEqual(depois.id, antes.id);
    const recriada = vagaNoSbx(depois.nome_da_vaga);
    assert.notEqual(recriada?.id, idNoSbx);
    assert.equal(recriada?.status, "running");
    assert.equal(existsSync(join(raiz, "ambientes", antes.id, "sessoes", "s1")), false);
  },
);

const DESTINOS_DO_DOCKER_HUB = [
  "registry-1.docker.io:443",
  "auth.docker.io:443",
  "production.cloudflare.docker.com:443",
  "production.cloudfront.docker.com:443",
  "docker-images-prod.6aa30f8b08e16409b46e0173d6de2f56.r2.cloudflarestorage.com:443",
];

const SUBIR_STACK_COM_BUILD = `mkdir -p "$HOME/stack" && cd "$HOME/stack" &&
printf 'FROM alpine:3.21\\nRUN echo pronto > /pronto\\nCMD ["sleep","600"]\\n' > Dockerfile &&
printf 'services:\\n  app:\\n    build: {context: ., cache_from: [stack-app:latest]}\\n    image: stack-app:latest\\n' > compose.yml &&
docker compose up -d --build`;

interface AcessoNoRegistroDeRede {
  host: string;
  count: number;
}

function acessosAoDockerHub(vaga: string): Record<string, number> {
  const registro = JSON.parse(sbxDaMaquina("policy", "log", vaga, "--json", "--limit", "0")) as {
    allowed?: AcessoNoRegistroDeRede[];
    blocked?: AcessoNoRegistroDeRede[];
  };
  return Object.fromEntries(
    [...(registro.allowed ?? []), ...(registro.blocked ?? [])]
      .filter(({ host }) => DESTINOS_DO_DOCKER_HUB.includes(host))
      .map(({ host, count }) => [host, count]),
  );
}

test(
  "I-448 CA-3: a demanda seguinte do slot sobe o stack com build sem consultar o registro de imagens",
  COM_SBX,
  async (t) => {
    const { raiz, gestao, alocar } = await gestaoComSbx(t, { destinos_de_rede: DESTINOS_DO_DOCKER_HUB });
    const projeto = projetoMinimo(raiz);
    const primeira = await alocar("espaco-1", projeto);
    const subidaDaPrimeira = await rodarNaVaga(primeira, SUBIR_STACK_COM_BUILD);
    assert.equal(subidaDaPrimeira.codigo, 0, subidaDaPrimeira.saida);
    await gestao.limpar(primeira.id);
    const acessosDaPrimeira = acessosAoDockerHub(primeira.nome_da_vaga);
    assert.ok(acessosDaPrimeira["registry-1.docker.io:443"], JSON.stringify(acessosDaPrimeira));

    const segunda = await alocar("espaco-2", projeto);
    const subidaDaSegunda = await rodarNaVaga(segunda, SUBIR_STACK_COM_BUILD);

    assert.equal(subidaDaSegunda.codigo, 0, subidaDaSegunda.saida);
    assert.equal(segunda.nome_da_vaga, primeira.nome_da_vaga);
    assert.deepEqual(acessosAoDockerHub(segunda.nome_da_vaga), acessosDaPrimeira);
  },
);

/** O proxy da vaga responde 403 ao destino barrado, e o `curl` sai com 0: só o status diz se o pedido saiu. */
const statusHttpNaVaga = async (ambiente: AmbienteMicrovm, url: string): Promise<string> =>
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
    const registro = JSON.parse(sbxDaMaquina("policy", "log", fechada.nome_da_vaga, "--json")) as {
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
