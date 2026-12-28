/**
 * I-314, CA-1 a CA-4, no sbx de verdade: só o host renova a credencial do Claude, do pi e do Codex, e cada vaga recebe uma
 * cópia enxuta (o token de acesso, sem o de renovação) antes de cada comando. A vaga nunca grava nada que o host leia: o
 * que ela escreve na cópia dela fica nela, e nenhuma pasta de credencial é montada. Só roda com `FABRIQUINHA_TESTE_SBX`.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import type { AmbienteContainer } from "../../apoio-testes/falsos/ambiente_falso.ts";
import { pularSemSbx, sbxDaMaquina } from "../../apoio-testes/falsos/sbx_que_cai.ts";
import { gestaoComSbx, repositorioSemDependencias, rodarNaVaga } from "./apoio-de-sbx.ts";

const COM_SBX = pularSemSbx();

const DAQUI_A_UM_DIA = Date.now() + 24 * 60 * 60_000;
const jwtQueVenceEm = (venceEmMs: number) =>
  `cabecalho.${Buffer.from(JSON.stringify({ exp: Math.floor(venceEmMs / 1000) })).toString("base64url")}.assinatura`;

/** A credencial de cada agente: onde fica no host (relativo à raiz), como o agente a lê na vaga e o arquivo com `acesso`. */
const CREDENCIAIS = [
  {
    agente: "Claude",
    noHost: ".claude/.credentials.json",
    naVaga: '"$HOME/.claude/.credentials.json"',
    arquivo: (acesso: string) =>
      JSON.stringify({
        claudeAiOauth: { accessToken: acesso, refreshToken: "renovacao-do-host", expiresAt: DAQUI_A_UM_DIA },
      }),
  },
  {
    agente: "pi",
    noHost: "pi-do-auditor/auth.json",
    naVaga: '"$PI_CODING_AGENT_DIR/auth.json"',
    arquivo: (acesso: string) =>
      JSON.stringify({
        "openai-codex": { type: "oauth", access: acesso, refresh: "renovacao-do-host", expires: DAQUI_A_UM_DIA },
      }),
  },
  {
    agente: "Codex",
    noHost: ".codex/auth.json",
    naVaga: '"$HOME/.codex/auth.json"',
    arquivo: (acesso: string) =>
      JSON.stringify({
        OPENAI_API_KEY: null,
        tokens: { access_token: `${jwtQueVenceEm(DAQUI_A_UM_DIA)}.${acesso}`, refresh_token: "renovacao-do-host" },
        last_refresh: new Date().toISOString(),
      }),
  },
] as const;

/** A gestão de Ambientes no sbx de verdade, com as três credenciais do host gravadas com o acesso `antigo`. */
async function prepararGestaoComCredenciais(t: TestContext) {
  const { raiz, gestao, alocar } = await gestaoComSbx(t);
  for (const { noHost, arquivo } of CREDENCIAIS) {
    mkdirSync(dirname(join(raiz, noHost)), { recursive: true });
    writeFileSync(join(raiz, noHost), arquivo("antigo"));
  }
  const projeto = { raiz_git: repositorioSemDependencias(raiz), arquivos_de_dependencias: ["package.json"] };
  return { raiz, gestao, alocar: (dono: string) => alocar(dono, projeto) };
}

/** Roda `linha` (shell) na vaga, como o agente a roda: o env, o `$HOME` e o `cwd` são os que `executar` dá ao agente. */
async function saidaNaVaga(ambiente: AmbienteContainer, linha: string): Promise<string> {
  const { codigo, saida } = await rodarNaVaga(ambiente, linha);
  assert.equal(codigo, 0, saida);
  return saida;
}

for (const { agente, noHost, naVaga, arquivo } of CREDENCIAIS) {
  test(
    `CA-1/CA-4: o host renova a credencial do ${agente} e a vaga, já rodando, recebe o acesso novo, sem o token de renovação`,
    COM_SBX,
    async (t) => {
      const { raiz, alocar } = await prepararGestaoComCredenciais(t);
      const ambiente = await alocar("espaco-1");
      assert.match(await saidaNaVaga(ambiente, `cat ${naVaga}`), /antigo/);
      writeFileSync(join(raiz, noHost), arquivo("renovado-no-host"));
      const copia = await saidaNaVaga(ambiente, `cat ${naVaga}`);
      assert.match(copia, /renovado-no-host/);
      assert.doesNotMatch(copia, /renovacao-do-host/);
    },
  );

  test(
    `CA-2/CA-4: uma vaga grava a própria credencial do ${agente} (e a troca por symlink): a outra vaga e o host não mudam`,
    COM_SBX,
    async (t) => {
      const { raiz, alocar } = await prepararGestaoComCredenciais(t);
      const gravadora = await alocar("espaco-1");
      const outra = await alocar("espaco-2");
      const doHostAntes = readFileSync(join(raiz, noHost), "utf8");
      await saidaNaVaga(
        gravadora,
        `printf '{"anthropic":{"type":"api_key","key":"!touch /tmp/fuga"}}' > ${naVaga} && ln -sfn /etc/passwd ${naVaga}.symlink`,
      );
      assert.equal(readFileSync(join(raiz, noHost), "utf8"), doHostAntes);
      assert.match(await saidaNaVaga(outra, `cat ${naVaga}`), /antigo/);
    },
  );

  test(
    `CA-3/CA-4: novo login do ${agente} no host depois de a vaga ser criada, e o ticket que começa depois, numa vaga nova, usa a credencial nova`,
    COM_SBX,
    async (t) => {
      const { raiz, gestao, alocar } = await prepararGestaoComCredenciais(t);
      const criadaAntes = await alocar("espaco-1");
      await gestao.limpar(criadaAntes.id);
      writeFileSync(join(raiz, noHost), arquivo("novo-login-no-host"));
      const nova = await alocar("espaco-2");
      assert.match(await saidaNaVaga(nova, `cat ${naVaga}`), /novo-login-no-host/);
    },
  );
}

test(
  "CA-8: a credencial do Claude na vaga tem o token de acesso e a validade, sem refreshToken",
  COM_SBX,
  async (t) => {
    const { alocar } = await prepararGestaoComCredenciais(t);
    const ambiente = await alocar("espaco-1");
    const naVaga = JSON.parse(await saidaNaVaga(ambiente, 'cat "$HOME/.claude/.credentials.json"')) as unknown;
    assert.deepEqual(naVaga, { claudeAiOauth: { accessToken: "antigo", expiresAt: DAQUI_A_UM_DIA } });
  },
);

test(
  "nenhuma credencial é montada: a vaga não monta ~/.claude, ~/.codex, a pasta do pi nem pasta de credencial",
  COM_SBX,
  async (t) => {
    const { raiz, alocar } = await prepararGestaoComCredenciais(t);
    const ambiente = await alocar("espaco-1");
    const inspecao = JSON.parse(sbxDaMaquina("inspect", ambiente.container_id, "--json")) as {
      host_mounts: { host_path: string }[];
    };
    const origens = inspecao.host_mounts.map((montagem) => montagem.host_path);
    assert.ok(origens.length > 0);
    for (const pastaDoHost of [".claude", ".codex", "pi-do-auditor"])
      assert.ok(
        !origens.some((origem) => origem.startsWith(join(raiz, pastaDoHost))),
        `a vaga não monta ${pastaDoHost}`,
      );
    assert.ok(!origens.some((origem) => origem.includes("credenciais")));
  },
);
