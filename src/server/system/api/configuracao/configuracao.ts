/**
 * Rotas da Configuração (F7 §4.2): a configuração do F4 §3 com o estado do agendador, os projetos com o cadastro
 * (C19), o modelo e o effort de cada etapa, e os modelos do pi para os seletores.
 */
import type { z } from "zod";
import { Configuracao } from "../../../../modulos/ciclo_de_vida/publico.ts";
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
import { idsDasDemandasDoProjeto, ORIENTACAO_PROJETO_INEXISTENTE } from "../projeto/consulta_projeto.ts";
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
    operacao: { nome: "servico ver", descricao: "Configuração do serviço e estado do agendador" },
    tratar: ({ cicloDeVida }) => consultarEstadoDaConfiguracao(cicloDeVida),
    resposta: EstadoDaConfiguracao,
  },
  {
    metodo: "POST",
    caminho: "/api/configuracao",
    operacao: {
      nome: "servico configurar",
      descricao: "Grava a configuração do serviço inteira",
      corpo: Configuracao,
    },
    tratar: ({ cicloDeVida, corpo }) => {
      cicloDeVida.configurar(corpo);
      return consultarEstadoDaConfiguracao(cicloDeVida);
    },
    resposta: EstadoDaConfiguracao,
  },
  {
    metodo: "GET",
    caminho: "/api/ambiente",
    operacao: { nome: "ambiente ver", descricao: "Configuração dos ambientes de execução e o estado deles" },
    tratar: ({ banco, ambientes }) => consultarEstadoDoAmbiente(banco, ambientes.gestao),
    resposta: EstadoDoAmbiente,
  },
  {
    metodo: "POST",
    caminho: "/api/ambiente",
    operacao: {
      nome: "ambiente configurar",
      descricao: "Grava a configuração dos ambientes de execução",
      corpo: ConfiguracaoDoAmbiente,
    },
    tratar: ({ banco, ambientes, corpo }) => {
      ambientes.configurar(ConfiguracaoDoAmbiente.parse(corpo));
      return consultarEstadoDoAmbiente(banco, ambientes.gestao);
    },
    resposta: EstadoDoAmbiente,
  },
  {
    metodo: "DELETE",
    caminho: "/api/ambiente/:id",
    operacao: {
      nome: "ambiente eliminar",
      descricao: "Elimina um ambiente de execução",
      confirmacao: ({ params }) => `o ambiente ${String(params.id)} será eliminado`,
    },
    resposta: SemCorpoEmJson,
    tratar: ({ ambientes, params }) => ambientes.gestao.deletar(String(params.id)),
  },
  {
    metodo: "GET",
    caminho: "/api/projetos",
    operacao: { nome: "projeto listar", descricao: "Projetos cadastrados" },
    tratar: ({ demandas }) => consultarProjetosCadastrados(demandas),
    resposta: ProjetosCadastrados,
  },
  {
    metodo: "GET",
    caminho: "/api/projetos/:nome",
    operacao: { nome: "projeto ver", descricao: "Cadastro de um projeto" },
    tratar: ({ demandas, params }) => consultarProjetoCadastrado(demandas, String(params.nome)),
    resposta: ProjetoCadastrado,
  },
  {
    metodo: "GET",
    caminho: "/api/modelos",
    operacao: { nome: "modelo listar", descricao: "Modelos disponíveis no pi" },
    tratar: ({ banco }) => montarSessoesDeAgente({ banco }).modelos(),
    resposta: ModelosDoPi,
  },
  {
    metodo: "POST",
    caminho: "/api/projetos",
    operacao: { nome: "projeto criar", descricao: "Cadastra um projeto", corpo: FormularioDoProjeto },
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
    operacao: {
      nome: "projeto editar",
      descricao: "Edita o cadastro de um projeto",
      corpo: FormularioDeEdicaoDoProjeto,
    },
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
    operacao: {
      nome: "projeto remover",
      descricao: "Remove o projeto e as demandas dele",
      confirmacao: ({ demandas, params }) => {
        const { nome } = demandas.projeto(String(params.nome), ORIENTACAO_PROJETO_INEXISTENTE);
        const removidas = idsDasDemandasDoProjeto(demandas, nome).join(", ") || "nenhuma";
        return `o projeto ${nome} será removido, com estas demandas: ${removidas}`;
      },
    },
    tratar: async ({ banco, cicloDeVida, demandas, params }) => {
      const { avisos } = await removerProjetoComOQueDependeDele(banco, cicloDeVida, demandas, String(params.nome));
      return { avisos };
    },
    resposta: ProjetoRemovido,
  },
];
