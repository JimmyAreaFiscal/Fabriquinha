import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { encontrado, existe } from "../../../../../shared/nucleo/erros.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import {
  ARQUIVO_DA_MEMORIA,
  buscarPersona,
  entregarMemoriaDaPersona,
  type ExecucaoAberta,
  type Persona,
  type PreparoDoLancamento,
} from "../../../../sessoes/publico.ts";
import { limitesDasSessoes } from "../limites_das_sessoes.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";
import { montarPromptDaConversa } from "./prompt_da_conversa.ts";

function prepararConversa(modulos: ModulosDoCiclo, persona: Persona, { dir, sessao }: ExecucaoAberta) {
  const { banco, ambientes } = modulos;
  for (const subpasta of ["saida", "vazio"]) mkdirSync(join(dir, subpasta), { recursive: true });
  const memoriaMd = existe(
    entregarMemoriaDaPersona(banco, persona.id, dir, true).find(({ nome }) => nome === ARQUIVO_DA_MEMORIA),
    "a memória da persona veio sem o memoria.md",
    "confira a entrega da memória",
  ).conteudo;
  const ambiente = ambientes.ambienteDo();
  ambiente.abrigarProcesso(dir, sessao.id);
  const preparo: PreparoDoLancamento = {
    lancamento: {
      tipo: "ticket",
      raiz: raizDo(banco),
      sessao: sessao.id,
      dir,
      skills: [],
      ferramentas: ["read", "bash", "edit", "write"],
      modelo: persona.modelo,
      effort: persona.effort,
      modo: "interativo",
      repositorio: dir,
    },
    cwd: dir,
    ambiente,
    prompt: montarPromptDaConversa({
      persona,
      memoriaMd,
      pastaDaMemoria: ambiente.caminhoNoAmbiente(join(dir, "memoria")),
    }),
  };
  return Promise.resolve(preparo);
}

/**
 * Lança a sessão interativa nova da conversa do usuário com a persona, sem demanda, ticket nem worktree: a pasta da
 * execução só tem o `memoria/`. Roda com o modelo e o effort da persona; persona que não existe é ErroDeInexistente, sem
 * abrir sessão. Devolve a sessão aberta e o `fim` da execução.
 */
export function conversarComPersona(
  modulos: ModulosDoCiclo,
  personaId: number,
  relogio: Relogio,
): { sessao_id: string; fim: Promise<void> } {
  const { banco, sessoes } = modulos;
  const persona = encontrado(buscarPersona(banco, personaId), "a persona não existe", "confira a persona");
  const lancada = sessoes.lancar({
    contexto: { persona_id: persona.id },
    modo: "interativo",
    configuracao_agente: { modelo: persona.modelo, effort: persona.effort },
    persona_id: persona.id,
    limiteMin: limitesDasSessoes().ociosidadeMin(banco),
    relogio,
    aoAbrir: () => undefined,
    preparar: (aberta) => prepararConversa(modulos, persona, aberta),
    aoEncerrar: () => Promise.resolve(),
  });
  return { sessao_id: lancada.sessao.id, fim: lancada.fim.then(() => undefined) };
}
