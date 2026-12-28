import type { DatabaseSync } from "node:sqlite";
import { ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";

type EstadoDoAmbiente = "alocado" | "sujo" | "eliminado";

export interface AmbienteGravado {
  id: string;
  nome_da_vaga: string;
  imagem: string;
  /** O número da vaga (`fabriquinha-slot-<n>`); nulo na que nasceu antes de o slot existir. */
  slot: number | null;
  /** A identidade da instalação do harness do host com que a vaga foi criada; nula na que nasceu antes dela existir. */
  instalacao_do_harness: string | null;
  estado: EstadoDoAmbiente;
  alocado_para: string | null;
  criado_em: string;
  liberado_em: string | null;
}

const COLUNAS_DO_AMBIENTE =
  "id, nome_da_vaga, imagem, slot, instalacao_do_harness, estado, alocado_para, criado_em, liberado_em";

const comoAmbiente = (linha: Record<string, unknown> | undefined): AmbienteGravado | undefined =>
  linha && ({ ...linha } as unknown as AmbienteGravado);

/** @testes o conjunto de Ambientes a usa na demanda I-286; hoje só o teste */
export function inserirAmbienteAlocado(
  banco: DatabaseSync,
  novo: Pick<AmbienteGravado, "id" | "nome_da_vaga" | "imagem" | "criado_em"> & {
    alocado_para: string;
    slot?: number | null;
    instalacao_do_harness?: string | null;
  },
): void {
  banco
    .prepare(
      "INSERT INTO ambiente (id, nome_da_vaga, imagem, slot, instalacao_do_harness, estado, alocado_para, criado_em) VALUES (?, ?, ?, ?, ?, 'alocado', ?, ?)",
    )
    .run(
      novo.id,
      novo.nome_da_vaga,
      novo.imagem,
      novo.slot ?? null,
      novo.instalacao_do_harness ?? null,
      novo.alocado_para,
      novo.criado_em,
    );
}

/** @testes o conjunto de Ambientes a usa na demanda I-286; hoje só o teste */
export function buscarAmbienteAlocadoPara(banco: DatabaseSync, alocadoPara: string): AmbienteGravado | undefined {
  return comoAmbiente(
    banco
      .prepare(`SELECT ${COLUNAS_DO_AMBIENTE} FROM ambiente WHERE estado = 'alocado' AND alocado_para = ?`)
      .get(alocadoPara),
  );
}

/**
 * Devolve o Ambiente ao conjunto no estado `estadoDepoisDaLiberacao`: a liberação grava `sujo` quando a eliminação da
 * vaga falha, e a gestão tenta eliminá-la de novo. Tira o Espaço dele e grava quando foi liberado.
 * @testes o conjunto de Ambientes a usa na demanda I-286; hoje só o teste
 */
export function liberarAmbiente(
  banco: DatabaseSync,
  id: string,
  estadoDepoisDaLiberacao: "sujo",
  liberadoEm: string,
): void {
  const { changes } = banco
    .prepare(
      "UPDATE ambiente SET estado = ?, alocado_para = NULL, liberado_em = ? WHERE id = ? AND estado <> 'eliminado'",
    )
    .run(estadoDepoisDaLiberacao, liberadoEm, id);
  if (changes === 0) throw new ErroDeInexistente(`o ambiente ${id} não existe`, "confira o id do ambiente");
}

/**
 * Reserva para eliminar o sujo `id`, num único UPDATE: o que um `alocar` já pegou não muda e devolve
 * `undefined`. Só quem reserva pode remover a vaga, então ela nunca some debaixo de um Espaço.
 */
export function reservarAmbienteParaEliminar(banco: DatabaseSync, id: string): AmbienteGravado | undefined {
  return comoAmbiente(
    banco
      .prepare(
        `UPDATE ambiente SET estado = 'eliminado', alocado_para = NULL
         WHERE id = ? AND estado = 'sujo'
         RETURNING ${COLUNAS_DO_AMBIENTE}`,
      )
      .get(id),
  );
}

/** @testes o conjunto de Ambientes a usa na demanda I-286; hoje só o teste */
export function eliminarAmbiente(banco: DatabaseSync, id: string): void {
  const { changes } = banco
    .prepare("UPDATE ambiente SET estado = 'eliminado', alocado_para = NULL WHERE id = ? AND estado <> 'eliminado'")
    .run(id);
  if (changes === 0) throw new ErroDeInexistente(`o ambiente ${id} não existe`, "confira o id do ambiente");
}

/**
 * O conjunto vivo, do mais antigo ao mais novo: os eliminados ficam gravados mas não entram.
 * @testes o conjunto de Ambientes a usa na demanda I-286; hoje só o teste
 */
export function listarAmbientes(banco: DatabaseSync): AmbienteGravado[] {
  return banco
    .prepare(`SELECT ${COLUNAS_DO_AMBIENTE} FROM ambiente WHERE estado <> 'eliminado' ORDER BY criado_em, rowid`)
    .all()
    .map((linha) => ({ ...linha }) as unknown as AmbienteGravado);
}

/**
 * O nome desta instância da Fabriquinha (`fab-3f9a`), gerado pela migração na primeira subida sobre o banco.
 * @testes o conjunto de sandboxes a usa nos tickets seguintes da demanda I-317; hoje só o teste
 */
export function lerNomeDaInstancia(banco: DatabaseSync): string {
  return (banco.prepare("SELECT nome FROM instancia_da_fabriquinha").get() as { nome: string }).nome;
}
