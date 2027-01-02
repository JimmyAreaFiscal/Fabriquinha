import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { HarnessPi } from "../../apoio-testes/sessoes_de_teste.ts";
import { PACOTE } from "../../src/shared/infra/isolamento_do_ambiente.ts";
import { CATALOGO_DE_ETAPAS } from "../../src/modulos/ciclo_de_vida/etapas/publico.ts";
import { skillsEmbutidasDaEtapa } from "../../src/modulos/ciclo_de_vida/etapas/publico.ts";
import { MotorDasSessoes } from "../../apoio-testes/sessoes_de_teste.ts";

delete process.env.FABRIQUINHA_PI;
const harness = new HarnessPi();
const dir = mkdtempSync(join(tmpdir(), "fabriquinha-fumaca-pi-"));
const configuracaoDoPiDoAuditorNaMaquina = join(userInfo().homedir, ".pi", "agent");
after(() => {
  rmSync(dir, { recursive: true, force: true });
});

const FERRAMENTAS_DE_SUBAGENTES = ["Agent", "get_subagent_result", "SubagentWorkflow", "steer_subagent"];

const SONDA = `import { writeFileSync } from "node:fs";
export default (pi) => {
  for (const name of ${JSON.stringify(FERRAMENTAS_DE_SUBAGENTES)})
    pi.registerTool({
      name,
      label: name,
      description: name,
      promptSnippet: name,
      promptGuidelines: [],
      parameters: { type: "object", properties: {} },
      execute: async () => ({ content: [{ type: "text", text: name }] }),
    });
  pi.on("session_start", (_evento, ctx) => {
    writeFileSync(process.env.FABRIQUINHA_SONDA, ctx.getSystemPrompt());
    writeFileSync(process.env.FABRIQUINHA_SONDA + ".ferramentas", JSON.stringify(pi.getActiveTools()));
    ctx.shutdown();
  });
};
`;

const sonda = join(dir, "sonda.js");
writeFileSync(sonda, SONDA);

for (const etapa of ["planejar", "revisar_rodada", "encerrar_rodada", "revisar_demanda"] as const) {
  test(`o pi das execuções de ${etapa} carrega a guarda, a pergunta e as skills da etapa com a configuração do Auditor`, (t) => {
    const prompt = join(dir, `prompt-${etapa}.md`);
    const args = harness.argumentos({
      raiz: dir,
      sessao: `fumaca-${etapa}`,
      skills: skillsEmbutidasDaEtapa(etapa).map((skill) => join(PACOTE, "skills", skill)),
      ferramentas: CATALOGO_DE_ETAPAS[etapa].capacidades.ferramentas,
      modelo: undefined,
      confianca: undefined,
      modo: "autonomo",
    });
    const pi = spawnSync(harness.binarioPi(), [...args, "-e", sonda], {
      cwd: dir,
      env: {
        ...harness.variaveisDeAmbiente(dir),
        PI_CODING_AGENT_DIR: configuracaoDoPiDoAuditorNaMaquina,
        PI_TIMING: "1",
        FABRIQUINHA_SONDA: prompt,
      },
      input: "",
      encoding: "utf8",
      timeout: 30_000,
    });
    assert.equal(pi.status, 0, pi.stderr);
    const fabrica = / factory: \d+ms$/;
    const extensoes = pi.stderr
      .split("\n")
      .filter((linha) => fabrica.test(linha))
      .map((linha) => linha.replace(fabrica, "").trim());
    for (const extensao of extensoes) t.diagnostic(`extensão carregada: ${extensao}`);
    for (const extensao of ["guarda.ts", "pergunta.ts"])
      assert.ok(extensoes.includes(join(PACOTE, "extensions", extensao)), pi.stderr);
    const sistema = readFileSync(prompt, "utf8");
    assert.ok(sistema.includes(`<cwd>\n${dir}\n</cwd>`), sistema);
    for (const skill of skillsEmbutidasDaEtapa(etapa)) {
      assert.ok(sistema.includes(`<name>${skill}</name>`), skill);
      assert.ok(sistema.includes(`<location>${join(PACOTE, "skills", skill, "SKILL.md")}</location>`), skill);
    }
    const ativas = JSON.parse(readFileSync(`${prompt}.ferramentas`, "utf8")) as string[];
    const declaradas = CATALOGO_DE_ETAPAS[etapa].capacidades.ferramentas;
    for (const ferramenta of declaradas) assert.ok(ativas.includes(ferramenta), `${ferramenta} em ${ativas.join()}`);
    for (const ferramenta of FERRAMENTAS_DE_SUBAGENTES)
      assert.equal(ativas.includes(ferramenta), declaradas.includes(ferramenta), `${ferramenta} em ${ativas.join()}`);
  });
}

test("a consulta do condutor, sem ferramentas, roda sem as credenciais de hospedagem e do Sonar, e devolve o que o pi respondeu", async () => {
  const credenciais = ["GH_TOKEN", "GITHUB_TOKEN", "AZURE_DEVOPS_EXT_PAT", "SYSTEM_ACCESSTOKEN", "SONAR_TOKEN"];
  const piQueImprimeOAmbiente = join(dir, "pi-ambiente");
  writeFileSync(
    piQueImprimeOAmbiente,
    '#!/usr/bin/env node\nprocess.stdout.write(Object.keys(process.env).join("\\n"));\n',
  );
  chmodSync(piQueImprimeOAmbiente, 0o755);
  const antes = { ...process.env };
  for (const nome of credenciais) process.env[nome] = "segredo";
  process.env.FABRIQUINHA_PI = piQueImprimeOAmbiente;
  try {
    const nomes = (await new MotorDasSessoes().consultar("oi", undefined, 30_000))?.saida.split("\n") ?? [];
    assert.ok(nomes.includes("PATH"), "a consulta devolve o texto do pi");
    for (const nome of credenciais) assert.ok(!nomes.includes(nome), nome);
  } finally {
    for (const nome of credenciais) Reflect.deleteProperty(process.env, nome);
    if (antes.FABRIQUINHA_PI === undefined) delete process.env.FABRIQUINHA_PI;
    else process.env.FABRIQUINHA_PI = antes.FABRIQUINHA_PI;
  }
});
