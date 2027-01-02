/**
 * A faxina das demandas terminais, de ponta a ponta sobre a subida do serviço: a `saida/` some das demandas `concluida`
 * (CA-1), inclusive da que está abrigada atrás de um link (CA-5), sem comando manual e com o balanço no log do serviço
 * (CA-6); o vídeo anexado antes continua abrindo, porque vive em `arquivos/` (CA-4); o `log`, o `prompt.md` e os logs de
 * operação viram `.zst` e o chat mostra as mesmas marcas (I-368 CA-1, CA-2, CA-3 e CA-5); a demanda em andamento fica
 * intacta (I-368 CA-4).
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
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
import { comSessoesDoTicket, pastasDoProcesso, donoDoTicket } from "../../apoio-testes/sessoes_de_teste.ts";
import { modulosDoCicloDeTeste } from "../../apoio-testes/falsos/ambiente_falso.ts";
import { montarCicloDeVida } from "../../src/modulos/ciclo_de_vida/publico.ts";
import { submeterEvidencia } from "../../src/modulos/ciclo_de_vida/processo/aplicacao/submissao_de_evidencia.ts";
import { Endereco } from "../../src/modulos/ciclo_de_vida/etapas/publico.ts";
import { montarRepositorio } from "../../src/modulos/repositorio/publico.ts";
import { type Mensagem, montarSessoesDeAgente } from "../../src/modulos/sessoes/publico.ts";
import { emMarkdown } from "../../src/server/system/api/sessoes/markdown_da_conversa.ts";
import { lerTextoTalvezComprimido } from "../../src/shared/infra/texto_comprimido.ts";
import { PREFIXO_DA_RESPOSTA_AUTOMATICA } from "../../src/modulos/sessoes/conversa/publico.ts";
import { demandasDoCicloDeVida } from "../../src/server/system/banco_da_fabriquinha.ts";
import { createHash } from "node:crypto";

const abrirBanco = fabricaDeBancosTemporarios();
const INICIO = "2026-01-01T00:00:00.000Z";
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);

function abrirExecucao(banco: DatabaseSync, demanda: string, execucao: string): void {
  const ref = { demanda_id: demanda, ticket_id: 1 };
  comSessoesDoTicket(banco, ref, (x) => ({
    ...x,
    sessoes: [{ id: `s-${execucao}`, dono: donoDoTicket(ref), modo: "autonomo", conversa_referencia: "c" }],
    execucoes: [{ id: execucao, trabalho_id: `s-${execucao}`, inicio: INICIO, fim: INICIO, falha: false }],
  }));
}

const PROMPT = "prompt do pedido";
const LOG = `2026-01-01T00:00:00.000Z ${PREFIXO_DA_RESPOSTA_AUTOMATICA}${JSON.stringify({ chamada: "c1", ator: { tipo: "agente", trabalho_id: "e1" }, pergunta: "p", resposta: "r" })}\n`;

function preencherSaida(pasta: string, arquivos: Record<string, string | Buffer>): void {
  mkdirSync(join(pasta, "saida"), { recursive: true });
  writeFileSync(join(pasta, "prompt.md"), PROMPT);
  writeFileSync(join(pasta, "log"), LOG);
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

  const operacaoDaI1 = join(raiz, "execucoes", "encerramento-I-1.log");
  const operacaoDaI3 = join(raiz, "execucoes", "planejamento-I-3.log");
  writeFileSync(operacaoDaI1, LOG);
  writeFileSync(operacaoDaI3, LOG);
  const marcasDaI1 = () => {
    const conversa = montarSessoesDeAgente({ banco }).conversa("s-e1");
    return [
      conversa.marcaDa({ role: "user", content: PROMPT }),
      conversa.marcaDa({ role: "toolResult", toolName: "perguntar", toolCallId: "c1" }),
    ];
  };
  const marcasAntes = marcasDaI1();
  assert.deepEqual(marcasAntes[0], { promptDoPedido: true });
  assert.deepEqual(marcasAntes[1], {
    respostaDaPergunta: { respondidaPor: { tipo: "agente", trabalho_id: "e1" } },
  });

  const log: string[] = [];
  const ciclo = await subirOServico(banco, log);

  assert.equal(existsSync(join(saidaDaI1, "saida")), false);
  for (const arquivo of ["prompt.md", "log"]) {
    assert.equal(existsSync(join(saidaDaI1, arquivo)), false);
    assert.equal(existsSync(join(saidaDaI1, `${arquivo}.zst`)), true);
    assert.equal(existsSync(join(abrigo, arquivo)), false);
    assert.equal(existsSync(join(abrigo, `${arquivo}.zst`)), true);
    assert.equal(existsSync(join(pastasDoProcesso(raiz, "e3").dir, arquivo)), true);
  }
  assert.equal(existsSync(operacaoDaI1), false);
  assert.equal(existsSync(`${operacaoDaI1}.zst`), true);
  assert.equal(existsSync(operacaoDaI3), true);
  assert.deepEqual(marcasDaI1(), marcasAntes);
  assert.equal(existsSync(join(abrigo, "saida")), false);
  assert.equal(existsSync(pastasDoProcesso(raiz, "e2").dir), true);
  assert.equal(existsSync(join(pastasDoProcesso(raiz, "e3").dir, "saida", "tela.png")), true);
  assert.equal(log.length, 1);
  assert.match(log[0] ?? "", /^faxina das demandas terminais: 2 demandas limpas \(I-1, I-2\), -?\d+ bytes liberados$/);

  const anexo = ciclo.anexo(
    { demanda_id: "I-1", tipo: "comprovacao_criterios", ticket_id: 3 },
    createHash("sha256").update(WEBM).digest("hex"),
  );
  assert.deepEqual(anexo.conteudo, WEBM);

  const segundaSubida: string[] = [];
  await subirOServico(banco, segundaSubida);
  assert.deepEqual(segundaSubida, []);
});

test("na subida, o transcript da demanda terminal perde o base64 e o chat e o historico.md ficam idênticos; o da em andamento fica", async () => {
  const { banco, raiz } = abrirBanco();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "concluida"));
  abrirExecucao(banco, "I-1", "e1");
  gravarAgregadoPronto(banco, agregadoNoEstado("I-2", "em_execucao"));
  abrirExecucao(banco, "I-2", "e2");
  const imagem = Buffer.from("screenshot-do-transcript");
  const sha256 = createHash("sha256").update(imagem).digest("hex");
  const mensagens = [
    { type: "message", message: { role: "user", content: [{ type: "text", text: "veja a tela" }] } },
    {
      type: "message",
      message: {
        role: "toolResult",
        toolName: "ler",
        content: [
          { type: "text", text: "tela capturada" },
          { type: "image", data: imagem.toString("base64"), mimeType: "image/png" },
        ],
      },
    },
  ];
  const gravarTranscript = (sessao: string) => {
    const pasta = join(raiz, "sessoes", sessao);
    mkdirSync(pasta, { recursive: true });
    const arquivo = join(pasta, `2026-01-01T00-00-00-000Z_${sessao}.jsonl`);
    writeFileSync(arquivo, `${mensagens.map((m) => JSON.stringify(m)).join("\n")}\n{"type":"message","mess`);
    return arquivo;
  };
  const daTerminal = gravarTranscript("s-e1");
  const daEmAndamento = gravarTranscript("s-e2");
  const lerChatEHistorico = (sessao: string) => {
    const conversa = montarSessoesDeAgente({ banco }).conversa(sessao);
    const doChat = conversa.entradas.map((entrada) => (entrada as { message: Mensagem }).message);
    const historico = doChat.flatMap((m) => emMarkdown(m, conversa.promptsDoPedido)).join("\n\n");
    const semOConteudoDasImagens = JSON.stringify(doChat).replace(/"data":"[^"]*"/g, '"data":""');
    return { doChat: semOConteudoDasImagens, historico };
  };
  const antes = lerChatEHistorico("s-e1");
  assert.equal(antes.doChat.length > 0, true);

  const log: string[] = [];
  await subirOServico(banco, log);

  assert.equal(existsSync(daTerminal), false);
  assert.equal(existsSync(`${daTerminal}.zst`), true);
  const descomprimido = lerTextoTalvezComprimido(daTerminal) ?? "";
  assert.equal(descomprimido.includes(imagem.toString("base64")), false);
  assert.match(descomprimido, new RegExp(`"data":"fabriquinha-arquivo:${sha256}"`));
  assert.deepEqual(readFileSync(join(raiz, "arquivos", sha256.slice(0, 2), sha256)), imagem);
  assert.deepEqual(lerChatEHistorico("s-e1"), antes);
  assert.equal(existsSync(daEmAndamento), true);
  assert.equal((lerTextoTalvezComprimido(daEmAndamento) ?? "").includes(imagem.toString("base64")), true);
  assert.match(log[0] ?? "", /^faxina das demandas terminais: 1 demandas limpas \(I-1\), [1-9]\d* bytes liberados$/);
});
