/**
 * Rotas da configuração SDLC do projeto (comparacao-sdlc §7.1): lê e grava o `Projeto`, ao lado do cadastro do projeto
 * (`/api/projetos/:nome`).
 */
import { z } from "zod";
import { ProjetoConfigurado } from "../../../../modulos/demandas/publico.ts";
import { consultarConfiguracaoSdlc } from "./consulta_sdlc.ts";
import { ConfiguracaoSdlcDoProjeto } from "../contrato/sdlc.ts";
import type { Rota } from "../rotas.ts";

/** Troca a mensagem do zod por uma orientação; as regras do domínio (`custom`) já vêm em português e ficam. */
function orientar(issue: z.core.$ZodIssue): z.core.$ZodIssue {
  const campo = issue.path.at(-1);
  const message = (() => {
    if (issue.code === "invalid_value" && campo === "effort")
      return `use um valor do domínio: ${issue.values.join(", ")}`;
    if (campo === "codigo_falha") return "use um valor de 1 a 255";
    if (issue.code === "too_small" && issue.origin === "array") return "informe ao menos uma linha";
    return issue.code === "custom" ? issue.message : "preencha este campo";
  })();
  return { ...issue, message };
}

export const ROTAS_DA_CONFIGURACAO_SDLC: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/projetos/:nome/configuracao-sdlc",
    operacao: { nome: "projeto ver-sdlc", descricao: "Configuração do SDLC de um projeto" },
    tratar: ({ banco, demandas, params }) => consultarConfiguracaoSdlc(banco, demandas, String(params.nome)),
    resposta: ConfiguracaoSdlcDoProjeto,
  },
  {
    metodo: "POST",
    caminho: "/api/projetos/:nome/configuracao-sdlc",
    operacao: {
      nome: "projeto configurar-sdlc",
      descricao: "Grava a configuração do SDLC de um projeto",
      corpo: ProjetoConfigurado.omit({ nome: true }),
    },
    tratar: ({ demandas, params, corpo }) => {
      const nome = String(params.nome);
      demandas.projeto(nome);
      const lida = ProjetoConfigurado.safeParse({ ...(corpo as object), nome });
      if (!lida.success) throw new z.ZodError(lida.error.issues.map(orientar));
      return { configurada: true, configuracao: demandas.configurarSdlc(lida.data) };
    },
    resposta: ConfiguracaoSdlcDoProjeto,
  },
];
