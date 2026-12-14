import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fabricaDeBancosTemporarios,
  removerSkillsDeMetodoSemeadas,
} from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";
import { instalarSkillDaPasta, instalarSkillDoGit, type SkillEmbutida } from "../../../sessoes/publico.ts";
import {
  acrescentarAoPadraoGlobalDaEtapa,
  ajustarSkillDaEtapaNoProjeto,
  desfazerAjusteDaSkillNoProjeto,
  lerAtribuicaoGravadaDaEtapa,
  retirarDoPadraoGlobalDaEtapa,
} from "./atribuicao_de_skills.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

const EMBUTIDAS: SkillEmbutida[] = [{ nome: "artefato-plano", descricao: "Plano", sha256: "a".repeat(64) }];
const ORIGEM_GIT = {
  tipo: "git",
  url: "git@exemplo.com:time/skills.git",
  ref: "main",
  caminho: "skills/revisao-sql",
} as const;

function novoBanco() {
  const { banco } = abrirBancoTemporario();
  removerSkillsDeMetodoSemeadas(banco);
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('a', '/nao/existe/a', 'main', 'github', 'ka'), ('b', '/nao/existe/b', 'main', 'github', 'kb')`);
  return banco;
}

test("o padrão global da etapa acrescenta e retira skill instalada; a embutida declarada pela etapa não sai", () => {
  const banco = novoBanco();
  instalarSkillDoGit(banco, { nome: "revisao-sql", origem: ORIGEM_GIT, commitCongelado: null }, EMBUTIDAS);

  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");
  acrescentarAoPadraoGlobalDaEtapa(banco, "planejar", "revisao-sql");

  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "a"), {
    padraoGlobal: ["revisao-sql"],
    acrescimosDoProjeto: [],
    retiradasDoProjeto: [],
  });
  assert.throws(
    () => {
      acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "nao-instalada");
    },
    {
      name: "ErroDeInexistente",
      message: "skill nao-instalada não está instalada no catálogo",
    },
  );
  assert.throws(() => {
    acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "artefato-plano");
  }, ErroDeInexistente);

  assert.throws(
    () => {
      retirarDoPadraoGlobalDaEtapa(banco, "planejar", "artefato-plano");
    },
    {
      name: "ErroDeRegra",
      message: "artefato-plano é embutida e obrigatória na etapa planejar",
    },
  );
  retirarDoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "a").padraoGlobal, []);
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "planejar", "a").padraoGlobal, ["revisao-sql"]);
});

test("o ajuste do projeto acrescenta e retira por etapa sem afetar outro projeto, e a embutida da etapa não sai", () => {
  const banco = novoBanco();
  instalarSkillDoGit(banco, { nome: "revisao-sql", origem: ORIGEM_GIT, commitCongelado: null }, EMBUTIDAS);
  instalarSkillDaPasta(
    banco,
    { nome: "estilo-da-casa", origem: { tipo: "pasta", caminho: "/host/estilo" } },
    EMBUTIDAS,
  );
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");

  ajustarSkillDaEtapaNoProjeto(banco, { projeto: "a", etapa: "implementar", nome: "revisao-sql", acao: "retira" });
  ajustarSkillDaEtapaNoProjeto(banco, {
    projeto: "a",
    etapa: "implementar",
    nome: "estilo-da-casa",
    acao: "acrescenta",
  });

  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "a"), {
    padraoGlobal: ["revisao-sql"],
    acrescimosDoProjeto: ["estilo-da-casa"],
    retiradasDoProjeto: ["revisao-sql"],
  });
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "b"), {
    padraoGlobal: ["revisao-sql"],
    acrescimosDoProjeto: [],
    retiradasDoProjeto: [],
  });

  ajustarSkillDaEtapaNoProjeto(banco, { projeto: "a", etapa: "implementar", nome: "revisao-sql", acao: "acrescenta" });
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "a").retiradasDoProjeto, []);
  desfazerAjusteDaSkillNoProjeto(banco, { projeto: "a", etapa: "implementar", nome: "estilo-da-casa" });
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "a").acrescimosDoProjeto, ["revisao-sql"]);

  const antes = lerAtribuicaoGravadaDaEtapa(banco, "planejar", "a");
  assert.throws(
    () => {
      ajustarSkillDaEtapaNoProjeto(banco, { projeto: "a", etapa: "planejar", nome: "artefato-plano", acao: "retira" });
    },
    { name: "ErroDeRegra", message: "artefato-plano é embutida e obrigatória na etapa planejar" },
  );
  assert.throws(() => {
    ajustarSkillDaEtapaNoProjeto(banco, { projeto: "a", etapa: "planejar", nome: "nao-instalada", acao: "acrescenta" });
  }, ErroDeInexistente);
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "planejar", "a"), antes);
});
