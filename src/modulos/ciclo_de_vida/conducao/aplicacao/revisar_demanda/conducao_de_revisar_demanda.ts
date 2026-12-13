import type { TicketDemanda } from "../../../processo/publico.ts";
import { juntarSecoes, secaoMatrizFitness, secaoVerificacoesJaFeitas } from "../prompt/secoes_do_prompt.ts";
import { secaoDoDesenhoAprovado, secaoDoPlanoDaDemanda } from "../prompt/secoes_do_plano.ts";
import type { ContextoDoPrompt } from "../prompt/contexto_do_prompt.ts";
import { DEFINICAO_DO_REVISAR_DEMANDA } from "../../../etapas/publico.ts";
import { ConducaoAgentica, type DepsDaConducao } from "../conducao_de_etapa/conducao_de_etapa.ts";
import { prepararRevisaoDemanda } from "./revisao_demanda.ts";

const secaoDoPromptDoRevisarDemanda = (contexto: ContextoDoPrompt): string =>
  juntarSecoes([
    secaoDoPlanoDaDemanda(contexto),
    secaoDoDesenhoAprovado(contexto),
    secaoMatrizFitness(contexto),
    secaoVerificacoesJaFeitas(contexto),
  ]);

export class ConducaoDeRevisarDemanda extends ConducaoAgentica {
  protected override readonly secaoDoPrompt = secaoDoPromptDoRevisarDemanda;

  constructor(deps: DepsDaConducao) {
    super(DEFINICAO_DO_REVISAR_DEMANDA, deps);
  }

  protected override prepararEspaco(ticket: TicketDemanda): ReturnType<typeof prepararRevisaoDemanda> {
    return prepararRevisaoDemanda(this.deps, ticket);
  }

  protected override aoConcluir(): Promise<void> {
    return Promise.resolve();
  }
}
