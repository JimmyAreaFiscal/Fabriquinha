/**
 * As rotas da memória da persona: listar, ler, criar, editar, apagar, ver o histórico e reverter um arquivo de tema, e
 * listar as entradas e os reprocessamentos. A regra é do subdomínio Memória; a rota só traduz o nome inválido e o corpo
 * inválido em 400 e grava com origem `usuario`.
 */
import { z } from "zod";
import {
  apagarArquivoDaMemoria,
  criarArquivoDaMemoria,
  editarArquivoDaMemoria,
  lerArquivoDaMemoria,
  lerHistoricoDoArquivoDaMemoria,
  listarEntradasDaPersona,
  listarMemoriaDaPersona,
  listarReprocessamentosDaPersona,
  nomeValidoDoArquivoDaMemoria,
  reverterArquivoDaMemoria,
} from "../../../../modulos/sessoes/publico.ts";
import { mensagem } from "../../../../shared/nucleo/erros.ts";
import {
  EdicaoDoArquivoDaMemoria,
  HistoricoDoArquivoDaMemoria,
  ListaDaMemoriaDaPersona,
  ListaDeEntradasDaMemoria,
  ListaDeReprocessamentosDaMemoria,
  NovoArquivoDaMemoria,
  ReversaoDoArquivoDaMemoria,
  VersaoDoArquivoDaMemoria,
} from "../contrato/personas.ts";
import { ErroHttp } from "../erros.ts";
import { IdDoCaminho, type Rota } from "../rotas.ts";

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

export const ROTAS_DA_MEMORIA_DAS_PERSONAS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/personas/:id/memoria",
    tratar: ({ banco, params }) => listarMemoriaDaPersona(banco, IdDoCaminho.parse(params.id)),
    resposta: ListaDaMemoriaDaPersona,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/memoria",
    tratar: ({ banco, params, corpo, relogio }) =>
      responder400ParaNomeOuCorpoInvalido(() => {
        const { arquivo, conteudo } = NovoArquivoDaMemoria.parse(corpo);
        nomeDoArquivoDoCaminho(arquivo);
        return criarArquivoDaMemoria(banco, IdDoCaminho.parse(params.id), arquivo, conteudo, relogio.agora());
      }),
    resposta: VersaoDoArquivoDaMemoria,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id/memoria/entradas",
    tratar: ({ banco, params }) => listarEntradasDaPersona(banco, IdDoCaminho.parse(params.id)),
    resposta: ListaDeEntradasDaMemoria,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id/memoria/reprocessamentos",
    tratar: ({ banco, params }) => listarReprocessamentosDaPersona(banco, IdDoCaminho.parse(params.id)),
    resposta: ListaDeReprocessamentosDaMemoria,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id/memoria/:arquivo",
    tratar: ({ banco, params }) =>
      lerArquivoDaMemoria(banco, IdDoCaminho.parse(params.id), nomeDoArquivoDoCaminho(params.arquivo)),
    resposta: VersaoDoArquivoDaMemoria,
  },
  {
    metodo: "PUT",
    caminho: "/api/personas/:id/memoria/:arquivo",
    tratar: ({ banco, params, corpo, relogio }) =>
      responder400ParaNomeOuCorpoInvalido(() =>
        editarArquivoDaMemoria(
          banco,
          IdDoCaminho.parse(params.id),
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
    tratar: ({ banco, params, relogio }) =>
      apagarArquivoDaMemoria(
        banco,
        IdDoCaminho.parse(params.id),
        nomeDoArquivoDoCaminho(params.arquivo),
        relogio.agora(),
      ),
    resposta: VersaoDoArquivoDaMemoria,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id/memoria/:arquivo/historico",
    tratar: ({ banco, params }) =>
      lerHistoricoDoArquivoDaMemoria(banco, IdDoCaminho.parse(params.id), nomeDoArquivoDoCaminho(params.arquivo)),
    resposta: HistoricoDoArquivoDaMemoria,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/memoria/:arquivo/reverter",
    tratar: ({ banco, params, corpo, relogio }) =>
      responder400ParaNomeOuCorpoInvalido(() =>
        reverterArquivoDaMemoria(
          banco,
          IdDoCaminho.parse(params.id),
          nomeDoArquivoDoCaminho(params.arquivo),
          ReversaoDoArquivoDaMemoria.parse(corpo).versao,
          relogio.agora(),
        ),
      ),
    resposta: VersaoDoArquivoDaMemoria,
  },
];
