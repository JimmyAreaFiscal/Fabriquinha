/**
 * A faxina das saídas das demandas terminais, de ponta a ponta sobre a subida do serviço: a `saida/` some das demandas
 * `concluida` (CA-1), inclusive da que está abrigada atrás de um link (CA-5), sem comando manual e com o balanço no log
 * do serviço (CA-6); o vídeo anexado antes continua abrindo, porque vive em `arquivos/` (CA-4); a demanda em andamento
 * fica intacta.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../apoio-testes/banco/banco_temporario.ts";
import {
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { comSessoesDoContexto, pastasDoProcesso } from "../../apoio-testes/sessoes_de_teste.ts";
import { modulosDoCicloDeTeste } from "../../apoio-testes/falsos/ambiente_falso.ts";
import { montarCicloDeVida } from "../../src/modulos/ciclo_de_vida/publico.ts";
import { submeterEvidencia } from "../../src/modulos/ciclo_de_vida/processo/aplicacao/submissao_de_evidencia.ts";
import { Endereco } from "../../src/modulos/ciclo_de_vida/etapas/publico.ts";
import { montarRepositorio } from "../../src/modulos/repositorio/publico.ts";
import { montarSessoesDeAgente } from "../../src/modulos/sessoes/publico.ts";
import { demandasDoCicloDeVida } from "../../src/server/system/banco_da_fabriquinha.ts";
import { createHash } from "node:crypto";

const abrirBanco = fabricaDeBancosTemporarios();
const INICIO = "2026-01-01T00:00:00.000Z";
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);

function abrirExecucao(banco: DatabaseSync, demanda: string, execucao: string): void {
  const ref = { demanda_id: demanda, ticket_id: 1 };
  comSessoesDoContexto(banco, ref, (x) => ({
    ...x,
    sessoes: [{ id: `s-${execucao}`, ...ref, modo: "autonomo", conversa_referencia: "c" }],
    execucoes: [{ id: execucao, trabalho_id: `s-${execucao}`, inicio: INICIO, fim: INICIO, falha: false }],
  }));
}

function preencherSaida(pasta: string, arquivos: Record<string, string | Buffer>): void {
  mkdirSync(join(pasta, "saida"), { recursive: true });
  writeFileSync(join(pasta, "prompt.md"), "prompt");
  writeFileSync(join(pasta, "log"), "log");
  for (const [nome, conteudo] of Object.entries(arquivos)) writeFileSync(join(pasta, "saida", nome), conteudo);
}

async function subirOServico(banco: DatabaseSync, log: string[]) {
  const { ambientes } = modulosDoCicloDeTeste(banco);
  const ciclo = await montarCicloDeVida({
    banco,
    ambientes,
    demandas: demandasDoCicloDeVida,
    repositorio: montarRepositorio({ banco }),
    registrarErro: (texto) => log.push(String(texto)),
    subirSessoes: (subida) => montarSessoesDeAgente({ banco, ambientes, subida }),
  });
  await ciclo.parar();
  return ciclo;
}

test("na subida, a saida das demandas terminais antigas some, o vídeo anexado continua abrindo e a em andamento fica", async () => {
  const { banco, raiz } = abrirBanco();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-1", "em_execucao", {
      rodadas: [montarRodada("I-1", 1, "revisar_rodada")],
      tickets: [
        montarTicket("I-1", 1, "entender_e_desenhar", { estado: "concluido" }),
        montarTicket("I-1", 3, "revisar_rodada", { rodada_id: 1, estado: "em_execucao" }),
      ],
      criterios_citados: [{ demanda_id: "I-1", rodada_id: 1, criterio_id: "CA-1" }],
      evidencias: [
        {
          demanda_id: "I-1",
          tipo: "criterios_aceite",
          autor: { tipo: "externo", ferramenta: "claude", sessao: "I-1" },
          em: INICIO,
          dados: { criterios: [{ id: "CA-1", dado: "d", quando: "q", entao: "e" }] },
        },
      ],
    }),
  );
  abrirExecucao(banco, "I-1", "e1");
  const saidaDaI1 = pastasDoProcesso(raiz, "e1").dir;
  preencherSaida(saidaDaI1, { "tela.webm": WEBM, "lib.rlib": "binario" });
  const origens = { worktree: join(raiz, "worktrees"), saida: join(saidaDaI1, "saida"), fora: "da saída", copie: "" };
  const avaliacao = submeterEvidencia(
    banco,
    {
      tipo: "comprovacao_criterios",
      dono: Endereco.doTicket("I-1", 3),
      produtor: { tipo: "agente", trabalho_id: "e1" },
      dados: { criterios: [{ id: "CA-1", atendido: true, comoVerificado: "v", arquivos: ["tela.webm"] }] },
      anexos: [join(saidaDaI1, "saida", "tela.webm")],
    },
    { origens },
  );
  assert.equal(avaliacao.resultado, "aceita");
  banco.prepare("UPDATE ticket_demanda SET estado = 'concluido' WHERE demanda_id = 'I-1'").run();
  banco.prepare("UPDATE processo_demanda SET estado = 'concluida' WHERE demanda_id = 'I-1'").run();

  gravarAgregadoPronto(banco, agregadoNoEstado("I-2", "concluida"));
  abrirExecucao(banco, "I-2", "e2");
  const abrigo = join(raiz, "espacos", "loja", "execucoes", "E-e2");
  preencherSaida(abrigo, { "x.so": "1234" });
  symlinkSync(abrigo, pastasDoProcesso(raiz, "e2").dir);

  gravarAgregadoPronto(banco, agregadoNoEstado("I-3", "em_execucao"));
  abrirExecucao(banco, "I-3", "e3");
  preencherSaida(pastasDoProcesso(raiz, "e3").dir, { "tela.png": "12345" });

  const log: string[] = [];
  const ciclo = await subirOServico(banco, log);

  assert.equal(existsSync(join(saidaDaI1, "saida")), false);
  assert.equal(existsSync(join(saidaDaI1, "prompt.md")), true);
  assert.equal(existsSync(join(saidaDaI1, "log")), true);
  assert.equal(existsSync(join(abrigo, "saida")), false);
  assert.equal(existsSync(join(abrigo, "log")), true);
  assert.equal(existsSync(pastasDoProcesso(raiz, "e2").dir), true);
  assert.equal(existsSync(join(pastasDoProcesso(raiz, "e3").dir, "saida", "tela.png")), true);
  assert.deepEqual(log, ["faxina das demandas terminais: 2 demandas limpas (I-1, I-2), 17 bytes liberados"]);

  const anexo = ciclo.anexo(
    { demanda_id: "I-1", tipo: "comprovacao_criterios", ticket_id: 3 },
    createHash("sha256").update(WEBM).digest("hex"),
  );
  assert.deepEqual(anexo.conteudo, WEBM);

  const segundaSubida: string[] = [];
  await subirOServico(banco, segundaSubida);
  assert.deepEqual(segundaSubida, []);
});
