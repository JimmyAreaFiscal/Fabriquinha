/**
 * A memória da persona: editar e reverter o `memoria.md`, cada mudança uma versão nova, e ler os arquivos atuais e o
 * histórico, inclusive o dos arquivos de tema antigos. O instante das mudanças chega de quem pede, que é o dono do relógio.
 */
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { buscarPersona } from "../../personas/publico.ts";
import {
  inserirVersaoDaMemoria,
  listarVersoesAtuaisDaMemoria,
  listarVersoesDoArquivoDaMemoria,
} from "../armazenamento/memoria.ts";
import {
  ARQUIVO_DA_MEMORIA,
  ConteudoDoArquivoDaMemoria,
  NovoAprendizado,
  nomeValidoDoArquivoDaMemoria,
  versaoAtualDoArquivo,
  versaoExistenteDoArquivo,
  type ArquivoAtualDaMemoria,
  textoDentroDosLimitesDaMemoria,
  type VersaoDaMemoria,
} from "../nucleo/memoria.ts";

function recusarPersonaInexistente(banco: DatabaseSync, personaId: number): void {
  if (buscarPersona(banco, personaId) === undefined) {
    throw new ErroDeInexistente(`não existe a persona ${String(personaId)}`, "liste as personas");
  }
}

function recusarArquivoQueNaoEOMemoria(arquivo: string): void {
  if (arquivo !== ARQUIVO_DA_MEMORIA) {
    throw new ErroDeRegra(
      `a memória só tem o ${ARQUIVO_DA_MEMORIA}, e não o ${arquivo}`,
      `use o ${ARQUIVO_DA_MEMORIA}`,
    );
  }
}

function versoesDoArquivoDaPersona(banco: DatabaseSync, personaId: number, arquivo: string): VersaoDaMemoria[] {
  recusarPersonaInexistente(banco, personaId);
  nomeValidoDoArquivoDaMemoria(arquivo);
  return listarVersoesDoArquivoDaMemoria(banco, personaId, arquivo);
}

function versaoAtivaDoArquivo(versoes: readonly VersaoDaMemoria[], arquivo: string): VersaoDaMemoria {
  const atual = versaoAtualDoArquivo(versoes);
  if (atual?.conteudo === undefined) {
    throw new ErroDeInexistente(
      `não existe o arquivo ${arquivo} na memória da persona`,
      "liste os arquivos da memória",
    );
  }
  return atual;
}

/** Troca o conteúdo do `memoria.md` numa versão nova; a primeira edição cria o arquivo. Outro arquivo ou texto fora dos limites é ErroDeRegra. */
/** @testes a produção chega com a API e a entrega ao agente nos próximos tickets; os testes exercitam o caso de uso direto */
export function editarArquivoDaMemoria(
  banco: DatabaseSync,
  personaId: number,
  arquivo: string,
  conteudo: unknown,
  instante: string,
): VersaoDaMemoria {
  const texto = ConteudoDoArquivoDaMemoria.parse(conteudo);
  return escrever(banco, () => {
    recusarPersonaInexistente(banco, personaId);
    recusarArquivoQueNaoEOMemoria(arquivo);
    textoDentroDosLimitesDaMemoria(texto);
    return inserirVersaoDaMemoria(banco, {
      persona_id: personaId,
      arquivo,
      conteudo: texto,
      origem: "usuario",
      em: instante,
    });
  });
}

interface PedidoDeAprendizado {
  persona_id: number;
  aprendizado: unknown;
  justificativa: unknown;
  texto: unknown;
  execucao_id: string;
  em: string;
}

type PedidoDeAprendizadoDaDemanda = PedidoDeAprendizado & { demanda_id: string };
type PedidoDeAprendizadoDaConversa = PedidoDeAprendizado & { sessao_da_conversa: string };

/**
 * Publica o `texto` como a versão nova do `memoria.md`, com o aprendizado, a justificativa e a origem: `reprocessamento`
 * com a demanda, ou `conversa` com a sessão. Texto fora dos limites é ErroDeRegra, sem gravar; a versão atual fora deles
 * não barra o texto novo dentro deles.
 * @testes o canal do agente que chama o aprenderNaMemoria chega na rodada seguinte
 */
export function aprenderNaMemoria(
  banco: DatabaseSync,
  pedido: PedidoDeAprendizadoDaDemanda | PedidoDeAprendizadoDaConversa,
): VersaoDaMemoria {
  const { aprendizado, justificativa, texto } = NovoAprendizado.parse(pedido);
  textoDentroDosLimitesDaMemoria(texto);
  const [origem, referencia] =
    "sessao_da_conversa" in pedido
      ? (["conversa", pedido.sessao_da_conversa] as const)
      : (["reprocessamento", pedido.demanda_id] as const);
  return escrever(banco, () => {
    recusarPersonaInexistente(banco, pedido.persona_id);
    return inserirVersaoDaMemoria(banco, {
      persona_id: pedido.persona_id,
      arquivo: ARQUIVO_DA_MEMORIA,
      conteudo: texto,
      origem,
      referencia,
      aprendizado,
      justificativa,
      execucao_id: pedido.execucao_id,
      em: pedido.em,
    });
  });
}

/** Grava uma versão nova do `memoria.md` com o conteúdo da `versao` pedida, de origem `reversao`; a versão inexistente é ErroDeInexistente. */
/** @testes a produção chega com a API e a entrega ao agente nos próximos tickets; os testes exercitam o caso de uso direto */
export function reverterArquivoDaMemoria(
  banco: DatabaseSync,
  personaId: number,
  arquivo: string,
  versao: number,
  instante: string,
): VersaoDaMemoria {
  return escrever(banco, () => {
    recusarArquivoQueNaoEOMemoria(arquivo);
    const versoes = versoesDoArquivoDaPersona(banco, personaId, arquivo);
    const alvo = versaoExistenteDoArquivo(versoes, arquivo, versao);
    return inserirVersaoDaMemoria(banco, {
      persona_id: personaId,
      arquivo,
      ...(alvo.conteudo === undefined ? {} : { conteudo: alvo.conteudo }),
      origem: "reversao",
      referencia: String(versao),
      em: instante,
    });
  });
}

/** Os arquivos da memória da persona na versão atual, por nome, sem os apagados. */
/** @testes a produção chega com a API e a entrega ao agente nos próximos tickets; os testes exercitam o caso de uso direto */
export function listarMemoriaDaPersona(banco: DatabaseSync, personaId: number): ArquivoAtualDaMemoria[] {
  recusarPersonaInexistente(banco, personaId);
  return listarVersoesAtuaisDaMemoria(banco, personaId).filter(
    (versao): versao is ArquivoAtualDaMemoria => versao.conteudo !== undefined,
  );
}

/** A versão atual do arquivo, ou ErroDeInexistente se ele não existe ou foi apagado. */
/** @testes a produção chega com a API e a entrega ao agente nos próximos tickets; os testes exercitam o caso de uso direto */
export function lerArquivoDaMemoria(banco: DatabaseSync, personaId: number, arquivo: string): VersaoDaMemoria {
  return versaoAtivaDoArquivo(versoesDoArquivoDaPersona(banco, personaId, arquivo), arquivo);
}

/** Todas as versões do arquivo, da mais antiga à mais recente, apagamentos inclusive; ErroDeInexistente se ele nunca existiu. */
/** @testes a produção chega com a API e a entrega ao agente nos próximos tickets; os testes exercitam o caso de uso direto */
export function lerHistoricoDoArquivoDaMemoria(
  banco: DatabaseSync,
  personaId: number,
  arquivo: string,
): VersaoDaMemoria[] {
  const versoes = versoesDoArquivoDaPersona(banco, personaId, arquivo);
  if (versoes.length === 0) {
    throw new ErroDeInexistente(
      `não existe o arquivo ${arquivo} na memória da persona`,
      "liste os arquivos da memória",
    );
  }
  return versoes;
}
