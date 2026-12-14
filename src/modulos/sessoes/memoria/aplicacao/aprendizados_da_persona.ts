import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada, escrever } from "../../../../shared/armazenamento/banco.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { buscarPersona } from "../../personas/publico.ts";
import { arquivarFato, buscarEstadoDoFato, listarFatosDaPersona } from "../armazenamento/fatos.ts";
import { listarVersoesDoArquivoDaMemoria } from "../armazenamento/memoria.ts";
import { ARQUIVO_DA_MEMORIA } from "../nucleo/memoria.ts";

const LIMITE_DE_APRENDIZADOS = 50;

interface AprendizadoDaPersona {
  tipo: "aprender";
  id: number;
  versao: number;
  aprendizado: string;
  justificativa: string;
  demanda_id: string;
  ticket_id?: number;
  execucao_id?: string;
  em: string;
  conteudo_anterior?: string;
}

interface ReflexaoDaPersona {
  tipo: "refletir";
  id: number;
  fato: string;
  resultado: string;
  conclusao: string;
  justificativa: string;
  demanda_id: string;
  ticket_id?: number;
  execucao_id?: string;
  em: string;
  arquivado_por?: string;
  lembrancas: number;
}

interface PaginaDeAprendizadosDaPersona {
  itens: (AprendizadoDaPersona | ReflexaoDaPersona)[];
  pagina: number;
  tem_mais: boolean;
}

function ticketDaExecucao(banco: DatabaseSync, execucaoId: string): { ticket_id: number } | undefined {
  const tabelaDeExecucoes = instrucaoPreparada(
    banco,
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'execucao_sessao'",
  ).get();
  if (tabelaDeExecucoes === undefined) return undefined;
  const ticket = instrucaoPreparada(
    banco,
    `SELECT sessao.ticket_id FROM execucao_sessao
     JOIN sessao ON sessao.id = execucao_sessao.sessao_id
     WHERE execucao_sessao.id = ?`,
  ).get(execucaoId) as { ticket_id: number } | undefined;
  return ticket;
}

export function listarAprendizadosDaPersona(
  banco: DatabaseSync,
  personaId: number,
  pagina = 0,
): PaginaDeAprendizadosDaPersona {
  if (buscarPersona(banco, personaId) === undefined) {
    throw new ErroDeInexistente(`não existe a persona ${String(personaId)}`, "liste as personas");
  }
  if (!Number.isInteger(pagina) || pagina < 0) throw new ErroDeRegra("a página deve ser um inteiro não negativo");

  const versoes = listarVersoesDoArquivoDaMemoria(banco, personaId, ARQUIVO_DA_MEMORIA);
  const aprendizados: AprendizadoDaPersona[] = versoes.flatMap((versao, indice) => {
    if (versao.aprendizado === undefined || versao.justificativa === undefined || versao.referencia === undefined)
      return [];
    const anterior = versoes[indice - 1];
    return [
      {
        tipo: "aprender",
        id: versao.versao,
        versao: versao.versao,
        aprendizado: versao.aprendizado,
        justificativa: versao.justificativa,
        demanda_id: versao.referencia,
        ...(versao.execucao_id === undefined ? {} : { execucao_id: versao.execucao_id }),
        ...(versao.execucao_id === undefined ? {} : ticketDaExecucao(banco, versao.execucao_id)),
        em: versao.em,
        ...(anterior?.conteudo === undefined ? {} : { conteudo_anterior: anterior.conteudo }),
      },
    ];
  });
  const reflexoes: ReflexaoDaPersona[] = listarFatosDaPersona(banco, personaId).map((fato) => ({
    tipo: "refletir",
    ...fato,
  }));
  const todos = [...aprendizados, ...reflexoes].sort(
    (primeiro, segundo) => segundo.em.localeCompare(primeiro.em) || segundo.id - primeiro.id,
  );
  const inicio = pagina * LIMITE_DE_APRENDIZADOS;
  return {
    itens: todos.slice(inicio, inicio + LIMITE_DE_APRENDIZADOS),
    pagina,
    tem_mais: todos.length > inicio + LIMITE_DE_APRENDIZADOS,
  };
}

export function arquivarFatoPeloUsuario(
  banco: DatabaseSync,
  personaId: number,
  fatoId: number,
  instante: string,
): void {
  escrever(banco, () => {
    if (buscarPersona(banco, personaId) === undefined) {
      throw new ErroDeInexistente(`não existe a persona ${String(personaId)}`, "liste as personas");
    }
    const estado = buscarEstadoDoFato(banco, personaId, fatoId);
    if (estado === undefined) throw new ErroDeInexistente(`não existe o fato ${String(fatoId)} dessa persona`);
    if (estado.arquivado_por !== null || arquivarFato(banco, personaId, fatoId, instante) === 0) {
      throw new ErroDeRegra("o fato já está arquivado");
    }
  });
}
