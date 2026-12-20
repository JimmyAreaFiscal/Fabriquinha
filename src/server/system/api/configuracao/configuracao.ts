/**
 * Rotas da Configuração (F7 §4.2): a configuração do F4 §3 com o estado do agendador, os projetos com o cadastro
 * (C19), o modelo e o effort de cada etapa, e os modelos do pi para os seletores.
 */
import type { z } from "zod";
import { montarSessoesDeAgente } from "../../../../modulos/sessoes/publico.ts";
import { ConfiguracaoDoAmbiente } from "../../../../shared/nucleo/configuracao_do_ambiente.ts";
import {
  consultarEstadoDaConfiguracao,
  consultarEstadoDoAmbiente,
  consultarProjetoCadastrado,
  consultarProjetosCadastrados,
  projetoComConfiguracoesDasEtapas,
} from "./consulta_configuracao.ts";
import {
  EstadoDaConfiguracao,
  EstadoDoAmbiente,
  FormularioDeEdicaoDoProjeto,
  FormularioDoProjeto,
  ModelosDoPi,
  ProjetosCadastrados,
  ProjetoCadastrado,
  ProjetoRemovido,
} from "../contrato/configuracao.ts";
import { removerProjetoComOQueDependeDele } from "./remocao_do_projeto.ts";
import { recusarModeloForaDoPi } from "../modelo_do_pi.ts";
import { SemCorpoEmJson, type Pedido, type Rota } from "../rotas.ts";

const recusarModelosDoFormularioForaDoPi = (
  banco: Pedido["banco"],
  {
    configuracoes,
    auditor_automatico,
  }: Pick<z.infer<typeof FormularioDoProjeto>, "configuracoes" | "auditor_automatico">,
): Promise<void> =>
  recusarModeloForaDoPi(banco, [
    ...Object.values(configuracoes).map((alocacao) => alocacao.modelo),
    auditor_automatico?.modelo,
  ]);

export const ROTAS_DA_CONFIGURACAO: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/configuracao",
    tratar: ({ cicloDeVida }) => consultarEstadoDaConfiguracao(cicloDeVida),
    resposta: EstadoDaConfiguracao,
  },
  {
    metodo: "POST",
    caminho: "/api/configuracao",
    tratar: ({ cicloDeVida, corpo }) => {
      cicloDeVida.configurar(corpo);
      return consultarEstadoDaConfiguracao(cicloDeVida);
    },
    resposta: EstadoDaConfiguracao,
  },
  {
    metodo: "GET",
    caminho: "/api/ambiente",
    tratar: ({ banco, ambientes }) => consultarEstadoDoAmbiente(banco, ambientes.gestao),
    resposta: EstadoDoAmbiente,
  },
  {
    metodo: "POST",
    caminho: "/api/ambiente",
    tratar: ({ banco, ambientes, corpo }) => {
      ambientes.configurar(ConfiguracaoDoAmbiente.parse(corpo));
      return consultarEstadoDoAmbiente(banco, ambientes.gestao);
    },
    resposta: EstadoDoAmbiente,
  },
  {
    metodo: "DELETE",
    caminho: "/api/ambiente/:id",
    resposta: SemCorpoEmJson,
    tratar: ({ ambientes, params }) => ambientes.gestao.deletar(String(params.id)),
  },
  {
    metodo: "GET",
    caminho: "/api/projetos",
    tratar: ({ demandas }) => consultarProjetosCadastrados(demandas),
    resposta: ProjetosCadastrados,
  },
  {
    metodo: "GET",
    caminho: "/api/projetos/:nome",
    tratar: ({ demandas, params }) => consultarProjetoCadastrado(demandas, String(params.nome)),
    resposta: ProjetoCadastrado,
  },
  {
    metodo: "GET",
    caminho: "/api/modelos",
    tratar: ({ banco }) => montarSessoesDeAgente({ banco }).modelos(),
    resposta: ModelosDoPi,
  },
  {
    metodo: "POST",
    caminho: "/api/projetos",
    tratar: async ({ banco, demandas, corpo }) => {
      const formulario = FormularioDoProjeto.parse(corpo);
      await recusarModelosDoFormularioForaDoPi(banco, formulario);
      return projetoComConfiguracoesDasEtapas(await demandas.cadastrarProjeto(formulario));
    },
    resposta: ProjetoCadastrado,
  },
  {
    metodo: "POST",
    caminho: "/api/projetos/:nome",
    tratar: async ({ banco, demandas, params, corpo }) => {
      const formulario = FormularioDeEdicaoDoProjeto.parse(corpo);
      await recusarModelosDoFormularioForaDoPi(banco, formulario);
      return projetoComConfiguracoesDasEtapas(
        await demandas.editarProjeto({ ...formulario, nome: String(params.nome) }),
      );
    },
    resposta: ProjetoCadastrado,
  },
  {
    metodo: "DELETE",
    caminho: "/api/projetos/:nome",
    tratar: async ({ banco, cicloDeVida, demandas, params }) => {
      const { avisos } = await removerProjetoComOQueDependeDele(banco, cicloDeVida, demandas, String(params.nome));
      return { avisos };
    },
    resposta: ProjetoRemovido,
  },
];
