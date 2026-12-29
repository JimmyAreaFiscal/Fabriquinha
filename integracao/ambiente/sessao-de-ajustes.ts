import { AUDITOR, decidirGate, Endereco } from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { modulosDoCicloDeTeste } from "../../apoio-testes/falsos/ambiente_falso.ts";
import type { PassoPi, PiFalso } from "../../apoio-testes/falsos/pi_falso.ts";
import { carregarSessoesDoContexto } from "../../apoio-testes/sessoes_de_teste.ts";
import { atual, demandaEmExecucao, despacho, encerrar, revisar } from "../apoio-execucao.ts";
import { ciclo, esperar } from "../apoio.ts";
import type { Cenario } from "../apoio.ts";

/** Reprova o PR da rodada, o que abre a sessão de ajustes: a conversa em que o pi fica vivo na vaga com o Auditor. */
export async function abrirSessaoDeAjustes(c: Cenario, pi: PiFalso, passos: PassoPi[]) {
  const id = await demandaEmExecucao(c, [{ tickets: 1 }]);
  pi.roteirizar([{ escreve: { "feature.txt": "linha\n" }, uso: null }]);
  await ciclo(c, despacho());
  await revisar(c, id, { resultado: "aprovado" });
  await encerrar(c, id);
  pi.roteirizar(passos);
  await decidirGate(
    modulosDoCicloDeTeste(c.banco),
    "gate_pr",
    Endereco.daRodada(id, 1),
    { resultado: "reprovado", motivo: "o PR mistura duas mudanças" },
    AUDITOR,
  );
  const ticket = { demanda_id: id, ticket_id: atual(c, id, "ajustar_resultado").ticket_id };
  await esperar(() => carregarSessoesDoContexto(c.banco, ticket).sessoes.length === 1, "a sessão de ajustes");
  const [sessao] = carregarSessoesDoContexto(c.banco, ticket).sessoes;
  if (!sessao) throw new Error("a sessão de ajustes não abriu");
  return { id, ticket, sessao: sessao.id };
}
