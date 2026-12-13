/**
 * A memória da persona: criar, editar, apagar e reverter arquivos de tema, cada mudança uma versão nova, e ler os
 * arquivos atuais e o histórico. O instante das mudanças chega de quem pede, que é o dono do relógio.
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
  ConteudoDoArquivoDaMemoria,
  nomeValidoDoArquivoDaMemoria,
  versaoAtualDoArquivo,
  versaoExistenteDoArquivo,
  type ArquivoAtualDaMemoria,
  type VersaoDaMemoria,
} from "../nucleo/memoria.ts";

function recusarPersonaInexistente(banco: DatabaseSync, personaId: number): void {
  if (buscarPersona(banco, personaId) === undefined) {
    throw new ErroDeInexistente(`não existe a persona ${String(personaId)}`, "liste as personas");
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

/** Cria o arquivo `arquivo` com `conteudo`; recusa o nome fora do formato e o arquivo que já existe. */
/** @testes a produção chega com a API e a entrega ao agente nos próximos tickets; os testes exercitam o caso de uso direto */
export function criarArquivoDaMemoria(
  banco: DatabaseSync,
  personaId: number,
  arquivo: string,
  conteudo: unknown,
  instante: string,
): VersaoDaMemoria {
  const texto = ConteudoDoArquivoDaMemoria.parse(conteudo);
  return escrever(banco, () => {
    const versoes = versoesDoArquivoDaPersona(banco, personaId, arquivo);
    if (versaoAtualDoArquivo(versoes)?.conteudo !== undefined) {
      throw new ErroDeRegra(
        `o arquivo ${arquivo} já existe na memória da persona`,
        "edite o arquivo em vez de criá-lo",
      );
    }
    return inserirVersaoDaMemoria(banco, {
      persona_id: personaId,
      arquivo,
      conteudo: texto,
      origem: "usuario",
      em: instante,
    });
  });
}

/** Troca o conteúdo do arquivo que existe, numa versão nova. */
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
    versaoAtivaDoArquivo(versoesDoArquivoDaPersona(banco, personaId, arquivo), arquivo);
    return inserirVersaoDaMemoria(banco, {
      persona_id: personaId,
      arquivo,
      conteudo: texto,
      origem: "usuario",
      em: instante,
    });
  });
}

/** Apaga o arquivo que existe, gravando uma versão sem conteúdo; o histórico segue e a versão pode ser revertida. */
/** @testes a produção chega com a API e a entrega ao agente nos próximos tickets; os testes exercitam o caso de uso direto */
export function apagarArquivoDaMemoria(
  banco: DatabaseSync,
  personaId: number,
  arquivo: string,
  instante: string,
): VersaoDaMemoria {
  return escrever(banco, () => {
    versaoAtivaDoArquivo(versoesDoArquivoDaPersona(banco, personaId, arquivo), arquivo);
    return inserirVersaoDaMemoria(banco, { persona_id: personaId, arquivo, origem: "usuario", em: instante });
  });
}

/** Grava uma versão nova com o conteúdo da `versao` pedida, de origem `reversao`; a versão inexistente é ErroDeInexistente. */
/** @testes a produção chega com a API e a entrega ao agente nos próximos tickets; os testes exercitam o caso de uso direto */
export function reverterArquivoDaMemoria(
  banco: DatabaseSync,
  personaId: number,
  arquivo: string,
  versao: number,
  instante: string,
): VersaoDaMemoria {
  return escrever(banco, () => {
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
