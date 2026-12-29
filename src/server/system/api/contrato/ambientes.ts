import { z } from "zod";
import { ConfiguracaoDoAmbiente } from "../../../../shared/nucleo/configuracao_do_ambiente.ts";

/** O contrato da rota da tela Ambientes (F7 §4.2): o que a resposta carrega. Só tipos e schemas. */

/** Uma vaga do conjunto e quem a ocupa; sem ocupante (suja, ou que o Ciclo de Vida não reconhece), os campos dele são `null`. */
const VagaEmUso = z.strictObject({
  id: z.string(),
  /** O nome da vaga no sbx (`<instância>-slot-<n>`), o que a tela mostra. */
  nome_da_vaga: z.string(),
  /** O número da vaga; `null` na que nasceu antes de o slot existir. */
  slot: z.number().nullable(),
  imagem: z.string(),
  estado: z.enum(["alocado", "sujo", "eliminado"]),
  /** O uso de CPU (em núcleos) e de memória medido agora; `null` quando o sbx não respondeu. */
  medido: z.strictObject({ cpus: z.number(), memoria_mb: z.number() }).nullable(),
  projeto: z.string().nullable(),
  demanda: z.string().nullable(),
  /** O ticket (ou os tickets) em execução no Espaço que ocupa a vaga; `null` entre um ticket e outro. */
  ticket: z.string().nullable(),
  /** A worktree relativa à pasta de worktrees do serviço (`loja/I-1/rodadas/1`), a que a tela mostra. */
  worktree: z.string().nullable(),
  /** O caminho absoluto da mesma worktree, para quem precisa abri-la. */
  caminho_completo_da_worktree: z.string().nullable(),
  branch: z.string().nullable(),
});

/** `GET /api/ambientes`: o tipo do Ambiente e, na `microvm`, o conjunto com o ocupante de cada um; no `host_local`, nenhum. */
export const AmbientesEmUso = z.strictObject({
  tipo: ConfiguracaoDoAmbiente.shape.tipo,
  vagas: z.array(VagaEmUso),
});
export type AmbientesEmUso = z.infer<typeof AmbientesEmUso>;
