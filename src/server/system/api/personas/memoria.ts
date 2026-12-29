/**
 * As rotas da memória da persona: listar, ler, editar, ver o histórico e reverter o `memoria.md`, e listar as entradas
 * e os reprocessamentos. A regra é do subdomínio Memória; a rota só traduz o nome inválido e o corpo inválido em 400,
 * recusa criar e apagar arquivo e grava com origem `usuario`.
 */
import { z } from "zod";
import {
  ARQUIVO_DA_MEMORIA,
  editarArquivoDaMemoria,
  lerArquivoDaMemoria,
  lerHistoricoDoArquivoDaMemoria,
  listarEntradasDaPersona,
  listarMemoriaDaPersona,
  listarReprocessamentosDaPersona,
  nomeValidoDoArquivoDaMemoria,
  recusarPersonaDeletada,
  reverterArquivoDaMemoria,
} from "../../../../modulos/sessoes/publico.ts";
import { mensagem } from "../../../../shared/nucleo/erros.ts";
import {
  EdicaoDoArquivoDaMemoria,
  HistoricoDoArquivoDaMemoria,
  ListaDaMemoriaDaPersona,
  ListaDeEntradasDaMemoria,
  ListaDeReprocessamentosDaMemoria,
  ReversaoDoArquivoDaMemoria,
  VersaoDoArquivoDaMemoria,
} from "../contrato/personas.ts";
import { ErroHttp } from "../erros.ts";
import { IdDoCaminho, type Pedido, type Rota } from "../rotas.ts";

function responder400ParaNomeOuCorpoInvalido<T>(funcaoDaMemoria: () => T): T {
  try {
    return funcaoDaMemoria();
  } catch (erro) {
    if (erro instanceof z.ZodError) throw new ErroHttp(400, z.prettifyError(erro));
    throw erro;
  }
}

function nomeDoArquivoDoCaminho(nome: unknown): string {
  try {
    return nomeValidoDoArquivoDaMemoria(String(nome));
  } catch (erro) {
    throw new ErroHttp(400, mensagem(erro));
  }
}

function idDaPersonaQueAceitaMudanca(banco: Pedido["banco"], idDoCaminho: unknown): number {
  const id = IdDoCaminho.parse(idDoCaminho);
  recusarPersonaDeletada(banco, id);
  return id;
}

const responder400PorqueAMemoriaSoTemOMemoriaMd = (): never => {
  throw new ErroHttp(400, `a memória só tem o ${ARQUIVO_DA_MEMORIA}: não se cria nem se apaga outro arquivo`);
};

export const ROTAS_DA_MEMORIA_DAS_PERSONAS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/personas/:id/memoria",
    operacao: { nome: "persona memoria", descricao: "Arquivos da memória da persona" },
    tratar: ({ banco, params }) => listarMemoriaDaPersona(banco, IdDoCaminho.parse(params.id)),
    resposta: ListaDaMemoriaDaPersona,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/memoria",
    operacao: { foraDoCatalogo: "sempre responde 400: a memória não ganha arquivo novo" },
    tratar: responder400PorqueAMemoriaSoTemOMemoriaMd,
    resposta: VersaoDoArquivoDaMemoria,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id/memoria/entradas",
    operacao: { nome: "persona entradas-da-memoria", descricao: "Entradas que alimentam a memória da persona" },
    tratar: ({ banco, params }) => listarEntradasDaPersona(banco, IdDoCaminho.parse(params.id)),
    resposta: ListaDeEntradasDaMemoria,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id/memoria/reprocessamentos",
    operacao: { nome: "persona reprocessamentos", descricao: "Reprocessamentos da memória da persona" },
    tratar: ({ banco, params }) => listarReprocessamentosDaPersona(banco, IdDoCaminho.parse(params.id)),
    resposta: ListaDeReprocessamentosDaMemoria,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id/memoria/:arquivo",
    operacao: { nome: "persona ler-memoria", descricao: "Conteúdo de um arquivo da memória" },
    tratar: ({ banco, params }) =>
      lerArquivoDaMemoria(banco, IdDoCaminho.parse(params.id), nomeDoArquivoDoCaminho(params.arquivo)),
    resposta: VersaoDoArquivoDaMemoria,
  },
  {
    metodo: "PUT",
    caminho: "/api/personas/:id/memoria/:arquivo",
    operacao: {
      nome: "persona editar-memoria",
      descricao: "Grava o conteúdo de um arquivo da memória",
      corpo: EdicaoDoArquivoDaMemoria,
    },
    tratar: ({ banco, params, corpo, relogio }) =>
      responder400ParaNomeOuCorpoInvalido(() =>
        editarArquivoDaMemoria(
          banco,
          idDaPersonaQueAceitaMudanca(banco, params.id),
          nomeDoArquivoDoCaminho(params.arquivo),
          EdicaoDoArquivoDaMemoria.parse(corpo).conteudo,
          relogio.agora(),
        ),
      ),
    resposta: VersaoDoArquivoDaMemoria,
  },
  {
    metodo: "DELETE",
    caminho: "/api/personas/:id/memoria/:arquivo",
    operacao: { foraDoCatalogo: "sempre responde 400: a memória não perde arquivo" },
    tratar: responder400PorqueAMemoriaSoTemOMemoriaMd,
    resposta: VersaoDoArquivoDaMemoria,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id/memoria/:arquivo/historico",
    operacao: { nome: "persona historico-da-memoria", descricao: "Versões de um arquivo da memória" },
    tratar: ({ banco, params }) =>
      lerHistoricoDoArquivoDaMemoria(banco, IdDoCaminho.parse(params.id), nomeDoArquivoDoCaminho(params.arquivo)),
    resposta: HistoricoDoArquivoDaMemoria,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/memoria/:arquivo/reverter",
    operacao: {
      nome: "persona reverter-memoria",
      descricao: "Volta um arquivo da memória a uma versão anterior",
      corpo: ReversaoDoArquivoDaMemoria,
    },
    tratar: ({ banco, params, corpo, relogio }) =>
      responder400ParaNomeOuCorpoInvalido(() =>
        reverterArquivoDaMemoria(
          banco,
          idDaPersonaQueAceitaMudanca(banco, params.id),
          nomeDoArquivoDoCaminho(params.arquivo),
          ReversaoDoArquivoDaMemoria.parse(corpo).versao,
          relogio.agora(),
        ),
      ),
    resposta: VersaoDoArquivoDaMemoria,
  },
];
