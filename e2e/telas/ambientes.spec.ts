import type { TestInfo } from "@playwright/test";
import { inserirAmbienteAlocado, liberarAmbiente } from "../../apoio-testes/falsos/ambiente_falso.ts";
import {
  gravarAgregadoPronto,
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { lerNomeDaInstancia } from "../../src/modulos/ambiente/sandboxes/publico.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { salvarConfiguracaoDoAmbiente } from "../../src/shared/armazenamento/configuracao_do_ambiente.ts";
import { ConfiguracaoDoAmbiente } from "../../src/shared/nucleo/configuracao_do_ambiente.ts";
import { expect, fotografar, projeto, test } from "../apoio.ts";

/** A imagem como o serviço a nomeia: a pasta do Kit, pelo hash inteiro, longa o bastante para esticar a página. */
const IMAGEM_DO_SANDBOX = `/dados/fabriquinha/kits/${"6564fb5059c9ecead213e4a502ce546b".repeat(2)}`;

test("pelo menu, a caixa da vaga ocupada traz o nome da vaga, o estado, o uso contra o limite, a sessão ativa e a demanda, a do sujo vem sem demanda, e a imagem sai uma vez no topo (CA-1, CA-3)", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  const { sbxFalso, raiz } = fabriquinha;
  projeto(raiz);
  const banco = abrirBancoDaFabriquinha(raiz);
  const ocupado = sbxFalso.semearSandbox({
    nome: `${lerNomeDaInstancia(banco)}-slot-1`,
    uso: { cpus: 0.375, memoria_mb: 300 },
  });
  const sujo = sbxFalso.semearSandbox({
    nome: `${lerNomeDaInstancia(banco)}-slot-2`,
    uso: { cpus: 0, memoria_mb: 12 },
  });
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-12", "em_execucao", {
      tickets: [montarTicket("I-12", 3, "implementar", { rodada_id: 1, estado: "em_execucao" })],
      rodadas: [montarRodada("I-12", 1, "implementar")],
    }),
  );
  for (const [id, nome_da_vaga, slot, alocado_para] of [
    ["amb-1", ocupado.nome, 1, "I-12.R1"],
    ["amb-2", sujo.nome, 2, "I-7"],
  ] as const)
    inserirAmbienteAlocado(banco, {
      id,
      nome_da_vaga,
      imagem: IMAGEM_DO_SANDBOX,
      slot,
      alocado_para,
      criado_em: "2026-11-09T12:00:00.000Z",
    });
  liberarAmbiente(banco, "amb-2", "sujo", "2026-11-09T13:00:00.000Z");
  salvarConfiguracaoDoAmbiente(banco, ConfiguracaoDoAmbiente.parse({ tipo: "microvm" }));
  banco.exec(`
    INSERT INTO trabalho_agentico VALUES ('s-i12-t3', 'ticket', 'I-12.T3', 'I-12', 'autonomo', 'c1');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha, grupo_processo) VALUES ('x1', 's-i12-t3', '${new Date(Date.now() - 15 * 60_000).toISOString()}', NULL, 0, 4242);
  `);
  banco.close();

  await pagina.getByRole("navigation", { name: "Páginas" }).getByRole("link", { name: "Ambientes" }).click();

  await expect(pagina.locator(".cabeca-dos-ambientes .muted")).toHaveText(
    "2 slots · 1 com agente rodando · cada slot tem 2 CPUs e 2 GB · atualiza a cada 5 s",
  );
  const imagem = pagina.locator(".imagem-dos-slots");
  await expect(imagem).toHaveCount(1);
  await expect(imagem).toHaveText("imagem 6564fb50");
  await expect(imagem).toHaveAttribute("title", IMAGEM_DO_SANDBOX);

  const caixaDoOcupado = pagina.locator('article[data-vaga="amb-1"]');
  await expect(caixaDoOcupado.locator("h2")).toHaveText(ocupado.nome);
  await expect(caixaDoOcupado.locator(".pill")).toHaveText("rodando");
  await expect(caixaDoOcupado.locator(".recurso")).toHaveText([
    "CPU0,4de 2 CPUs19% do limite",
    "Memória300MB de 2 GB15% do limite",
  ]);
  await expect(caixaDoOcupado.locator(".barra-recurso > span").first()).toHaveAttribute("style", "width: 19%");
  await expect(caixaDoOcupado.locator(".etapa-do-slot")).toHaveText("Implementação");
  const linkDaSessao = caixaDoOcupado.locator(".sessao-do-slot a");
  await expect(linkDaSessao).toHaveText(/^há 1[56]\u00a0min →$/);
  await expect(linkDaSessao).toHaveAttribute("href", "/sessions/s-i12-t3");
  const demandaDoOcupado = caixaDoOcupado.locator(".demanda-do-slot");
  await expect(demandaDoOcupado).toHaveText("I-12.T3demanda I-12");
  await expect(demandaDoOcupado).toHaveAttribute(
    "title",
    `demanda I-12\n${raiz}/worktrees/loja/I-12/rodadas/1\nfabriquinha/I-12-1`,
  );
  await expect(demandaDoOcupado).toHaveAttribute("href", "/demandas/I-12");

  const caixaDoSujo = pagina.locator('article[data-vaga="amb-2"]');
  await expect(caixaDoSujo.locator("h2")).toHaveText(sujo.nome);
  await expect(caixaDoSujo.locator(".pill")).toHaveText("sujo");
  await expect(caixaDoSujo.locator(".recurso")).toHaveText([
    "CPU0,0de 2 CPUs0% do limite",
    "Memória12MB de 2 GB1% do limite",
  ]);
  await expect(caixaDoSujo.locator(".rodape-do-slot")).toHaveText("Nenhuma demanda");

  const botaoDoTema = pagina.getByRole("button", { name: "Alternar tema claro e escuro" });
  for (const tema of ["escuro", "claro"]) {
    for (const largura of [1440, 1024, 375]) {
      await pagina.setViewportSize({ width: largura, height: 700 });
      expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(caixaDoOcupado).toBeInViewport();
      for (const caixa of [caixaDoOcupado, caixaDoSujo])
        for (const elemento of [caixa, caixa.locator("h2")])
          expect(await elemento.evaluate((no) => no.scrollWidth <= no.clientWidth)).toBe(true);
      await fotografar(pagina, info, `ambientes-${tema}-${String(largura)}`);
    }
    await botaoDoTema.click();
  }
});

test("o uso da vaga muda na tela em poucos segundos, sem recarregar e sem rolar de lado (CA-2)", async ({
  pagina,
  fabriquinha,
}) => {
  const { sbxFalso, raiz } = fabriquinha;
  const banco = abrirBancoDaFabriquinha(raiz);
  const ocupado = sbxFalso.semearSandbox({
    nome: `${lerNomeDaInstancia(banco)}-slot-1`,
    uso: { cpus: 0.375, memoria_mb: 300 },
  });
  inserirAmbienteAlocado(banco, {
    id: "amb-1",
    nome_da_vaga: ocupado.nome,
    imagem: IMAGEM_DO_SANDBOX,
    slot: 1,
    alocado_para: "I-12.R1",
    criado_em: "2026-11-09T12:00:00.000Z",
  });
  salvarConfiguracaoDoAmbiente(banco, ConfiguracaoDoAmbiente.parse({ tipo: "microvm" }));
  banco.close();
  await pagina.setViewportSize({ width: 375, height: 700 });
  await pagina.goto(`${fabriquinha.base}/ambientes`);
  const medidasDoOcupado = pagina.locator('article[data-vaga="amb-1"] .recurso-medida strong');
  await expect(medidasDoOcupado).toHaveText(["0,4", "300"]);
  await pagina.evaluate(() => {
    Object.assign(window, { marcaSemRecarregar: true });
  });

  sbxFalso.mudarUso(ocupado.nome, { cpus: 1.5, memoria_mb: 1024 });

  await expect(medidasDoOcupado).toHaveText(["1,5", "1,00"], { timeout: 15_000 });
  await expect(pagina.locator('article[data-vaga="amb-1"] .recurso')).toHaveText([
    "CPU1,5de 2 CPUs75% do limite",
    "Memória1,00GB de 2 GB50% do limite",
  ]);
  expect(await pagina.evaluate(() => "marcaSemRecarregar" in window)).toBe(true);
  expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("no host_local a tela diz que o trabalho roda no host e não há vagas (CA-4)", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  await pagina.goto(`${fabriquinha.base}/ambientes`);
  await expect(pagina.getByText("O trabalho roda no host: não há vagas.")).toBeVisible();
  await expect(pagina.locator("article.slot")).toHaveCount(0);
  await fotografar(pagina, info, "ambientes-host-local");
});
