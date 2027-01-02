import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { modeloFalso } from "../../../../../apoio-testes/falsos/modelo_falso.ts";
import { refletirFato } from "./fatos_da_persona.ts";
import { MODELO_INDISPONIVEL } from "../nucleo/semelhanca.ts";
import { inserirVersaoDaMemoria } from "../armazenamento/memoria.ts";
import { aprenderNaMemoria, editarArquivoDaMemoria, lerArquivoDaMemoria } from "./memoria_da_persona.ts";
import {
  arquivarFatoPeloUsuario,
  desfazerAprendizadoDaPersona,
  listarAprendizadosDaPersona,
} from "./aprendizados_da_persona.ts";

const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};

const fato = (em: string) => ({
  persona_id: 1,
  fato: "a implantação falhou",
  resultado: "falha",
  conclusao: "rode os testes",
  justificativa: "o teste não foi executado",
  demanda_id: "I-10",
  em,
});

test("lista aprendizagens e fatos na ordem mais recente, com origem e diferença anterior", async () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, 1, "memoria.md", "memoria antiga", "2026-10-01T11:00:00.000Z");
  aprenderNaMemoria(banco, {
    persona_id: 1,
    aprendizado: "rodar os testes afetados",
    justificativa: "evita regressões",
    texto: "memoria atualizada",
    demanda_id: "I-10",
    execucao_id: "E-10",
    em: "2026-10-02T12:00:00.000Z",
  });
  await refletirFato(banco, modeloFalso(), fato("2026-10-01T12:00:00.000Z"));
  const pagina = listarAprendizadosDaPersona(banco, 1);
  assert.deepEqual(
    pagina.itens.map(({ tipo }) => tipo),
    ["aprender", "refletir"],
  );
  assert.deepEqual(pagina.itens[0], {
    tipo: "aprender",
    id: 2,
    versao: 2,
    aprendizado: "rodar os testes afetados",
    justificativa: "evita regressões",
    demanda_id: "I-10",
    execucao_id: "E-10",
    em: "2026-10-02T12:00:00.000Z",
    conteudo: "memoria atualizada",
    conteudo_anterior: "memoria antiga",
  });
  const reflexao = pagina.itens[1];
  assert.ok(reflexao?.tipo === "refletir");
  assert.equal(reflexao.lembrancas, 0);
  banco.close();
});

test("paginação devolve 50 itens e sinaliza se há mais", async () => {
  const banco = bancoEmMemoria();
  for (let numero = 0; numero < 51; numero++) {
    const em = new Date(Date.UTC(2026, 9, 1 + numero)).toISOString();
    await refletirFato(banco, MODELO_INDISPONIVEL, { ...fato(em), fato: `fato ${String(numero)}` });
  }
  const primeira = listarAprendizadosDaPersona(banco, 1);
  const segunda = listarAprendizadosDaPersona(banco, 1, 1);
  assert.deepEqual(
    [primeira.itens.length, primeira.tem_mais, segunda.itens.length, segunda.tem_mais],
    [50, true, 1, false],
  );
  assert.throws(() => listarAprendizadosDaPersona(banco, 1, -1), ErroDeRegra);
  banco.close();
});

test("resolve o dono da execução gravada no banco migrado", () => {
  const banco = bancoEmMemoria();
  const instante = "2026-10-01T12:00:00.000Z";
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube) VALUES ('p', '/repo/p', 'main', 'github', 'k');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('I-10', 'p', 't', 'funcionalidade', 'd', 'em_execucao', '${instante}', 'f', 's', 1, 'fabriquinha/I-10');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em) VALUES ('I-10', 7, 'implementar', 'aberto', '${instante}');
    INSERT INTO trabalho_agentico VALUES ('S-1', 'ticket', 'I-10.T7', 'I-10', 'autonomo', 'c');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('E-1', 'S-1', '${instante}', '${instante}', 0);`);
  aprenderNaMemoria(banco, {
    persona_id: 1,
    aprendizado: "um aprendizado",
    justificativa: "uma justificativa",
    texto: "uma memória",
    demanda_id: "I-10",
    execucao_id: "E-1",
    em: "2026-10-01T12:00:00.000Z",
  });
  aprenderNaMemoria(banco, {
    persona_id: 1,
    aprendizado: "outro aprendizado",
    justificativa: "outra justificativa",
    texto: "outra memória",
    demanda_id: "I-11",
    execucao_id: "E-2",
    em: "2026-10-02T12:00:00.000Z",
  });
  inserirVersaoDaMemoria(banco, {
    persona_id: 1,
    arquivo: "memoria.md",
    conteudo: "memória sem execução",
    origem: "reprocessamento",
    referencia: "I-12",
    aprendizado: "sem execução",
    justificativa: "origem antiga",
    em: "2026-10-03T12:00:00.000Z",
  });
  const itens = listarAprendizadosDaPersona(banco, 1).itens;
  assert.deepEqual(
    itens.map((item) => (item.tipo === "aprender" ? item.dono_da_execucao?.id : undefined)),
    [undefined, undefined, "I-10.T7"],
  );
  banco.close();
});

test("arquiva fato pelo usuário e recusa repetir ou arquivar fato inexistente", async () => {
  const banco = bancoEmMemoria();
  const fatoId = await refletirFato(banco, modeloFalso(), fato("2026-10-01T12:00:00.000Z"));
  arquivarFatoPeloUsuario(banco, 1, fatoId, "2026-10-03T12:00:00.000Z");
  const arquivado = listarAprendizadosDaPersona(banco, 1).itens[0];
  assert.ok(arquivado?.tipo === "refletir");
  assert.equal(arquivado.arquivado_por, "usuario");
  assert.throws(() => {
    arquivarFatoPeloUsuario(banco, 1, fatoId, "2026-10-04T12:00:00.000Z");
  }, /já está arquivado/);
  assert.throws(() => {
    arquivarFatoPeloUsuario(banco, 1, 99, "2026-10-04T12:00:00.000Z");
  }, ErroDeInexistente);
  assert.throws(() => {
    arquivarFatoPeloUsuario(banco, 99, fatoId, "2026-10-04T12:00:00.000Z");
  }, ErroDeInexistente);
  assert.throws(() => listarAprendizadosDaPersona(banco, 99), ErroDeInexistente);
  banco.close();
});

test("o aprender que apagou o memoria.md vem sem conteúdo", () => {
  const banco = bancoEmMemoria();
  inserirVersaoDaMemoria(banco, {
    persona_id: 1,
    arquivo: "memoria.md",
    origem: "reprocessamento",
    referencia: "I-12",
    aprendizado: "apagar",
    justificativa: "ficou obsoleto",
    em: "2026-10-03T12:00:00.000Z",
  });
  const aprendizado = listarAprendizadosDaPersona(banco, 1).itens[0];
  assert.ok(aprendizado?.tipo === "aprender");
  assert.equal("conteudo" in aprendizado, false);
  banco.close();
});

const aprenderNaVersao = (banco: DatabaseSync, texto: string, em: string) =>
  aprenderNaMemoria(banco, {
    persona_id: 1,
    aprendizado: "rodar os testes afetados",
    justificativa: "evita regressões",
    texto,
    demanda_id: "I-10",
    execucao_id: "E-10",
    em,
  });

test("desfaz o aprender da versão atual gravando a versão anterior como reversão (CA-5)", () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, 1, "memoria.md", "versão 1", "2026-10-01T10:00:00.000Z");
  editarArquivoDaMemoria(banco, 1, "memoria.md", "versão 2", "2026-10-01T11:00:00.000Z");
  aprenderNaVersao(banco, "versão 3", "2026-10-01T12:00:00.000Z");
  desfazerAprendizadoDaPersona(banco, 1, 3, "2026-10-01T13:00:00.000Z");
  const atual = lerArquivoDaMemoria(banco, 1, "memoria.md");
  assert.deepEqual([atual.versao, atual.conteudo, atual.origem], [4, "versão 2", "reversao"]);
  banco.close();
});

test("recusa desfazer o aprender que já não é a versão atual e deixa o memoria.md intacto (CA-6)", () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, 1, "memoria.md", "versão 1", "2026-10-01T10:00:00.000Z");
  aprenderNaVersao(banco, "versão 2", "2026-10-01T11:00:00.000Z");
  aprenderNaVersao(banco, "versão 3", "2026-10-01T12:00:00.000Z");
  assert.throws(() => {
    desfazerAprendizadoDaPersona(banco, 1, 2, "2026-10-01T13:00:00.000Z");
  }, new ErroDeRegra("o aprendizado já não é a versão atual do memoria.md"));
  assert.equal(lerArquivoDaMemoria(banco, 1, "memoria.md").versao, 3);
  banco.close();
});

test("recusa desfazer a versão atual que não é de um aprender, o aprender sem versão anterior e persona sem memória", () => {
  const banco = bancoEmMemoria();
  assert.throws(() => {
    desfazerAprendizadoDaPersona(banco, 1, 1, "2026-10-01T13:00:00.000Z");
  }, ErroDeRegra);
  assert.throws(() => {
    desfazerAprendizadoDaPersona(banco, 99, 1, "2026-10-01T13:00:00.000Z");
  }, ErroDeInexistente);
  aprenderNaVersao(banco, "versão 1", "2026-10-01T10:00:00.000Z");
  assert.throws(() => {
    desfazerAprendizadoDaPersona(banco, 1, 1, "2026-10-01T13:00:00.000Z");
  }, new ErroDeRegra("o aprendizado não tem versão anterior do memoria.md para restaurar"));
  editarArquivoDaMemoria(banco, 1, "memoria.md", "versão 2", "2026-10-01T11:00:00.000Z");
  assert.throws(() => {
    desfazerAprendizadoDaPersona(banco, 1, 2, "2026-10-01T13:00:00.000Z");
  }, ErroDeRegra);
  assert.equal(lerArquivoDaMemoria(banco, 1, "memoria.md").versao, 2);
  banco.close();
});

test("lista o aprender e o refletir da conversa com a sessão no lugar da demanda (CA-3, CA-4)", async () => {
  const banco = bancoEmMemoria();
  const instante = "2026-10-01T12:00:00.000Z";
  banco.exec(`INSERT INTO trabalho_agentico VALUES ('S-9', 'persona', '1', NULL, 'interativo', 'c');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('E-9', 'S-9', '${instante}', '${instante}', 0);`);
  aprenderNaMemoria(banco, {
    persona_id: 1,
    aprendizado: "ouvir o feedback",
    justificativa: "o usuário pediu",
    texto: "memória da conversa",
    sessao_da_conversa: "S-9",
    execucao_id: "E-9",
    em: "2026-10-02T12:00:00.000Z",
  });
  await refletirFato(banco, modeloFalso(), { ...fato(instante), demanda_id: "conversa:S-9" });
  const [aprender, refletir] = listarAprendizadosDaPersona(banco, 1).itens;
  assert.deepEqual(aprender, {
    tipo: "aprender",
    id: 1,
    versao: 1,
    aprendizado: "ouvir o feedback",
    justificativa: "o usuário pediu",
    sessao_da_conversa: "S-9",
    execucao_id: "E-9",
    dono_da_execucao: { tipo: "persona", id: "1" },
    em: "2026-10-02T12:00:00.000Z",
    conteudo: "memória da conversa",
  });
  assert.ok(refletir?.tipo === "refletir");
  assert.equal(refletir.sessao_da_conversa, "S-9");
  assert.equal(refletir.demanda_id, undefined);
  banco.close();
});
