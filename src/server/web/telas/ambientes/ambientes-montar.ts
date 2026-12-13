/**
 * Ambientes (F7 §4.4) no DOM: junta `GET /api/ambientes` aos limites de `GET /api/ambiente` e às sessões ativas, e
 * desenha com `paginaDeAmbientes`. O app.ts a remonta a cada 5 s enquanto o Auditor está nela, e para ao sair.
 */
import { agoraNoNavegador } from "../../compartilhado/agora_no_navegador.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import type { AmbientesEmUso } from "../../../system/api/contrato/ambientes.ts";
import type { EstadoDoAmbiente } from "../../../system/api/contrato/configuracao.ts";
import type { SessaoDeDemanda } from "../../../system/api/contrato/sessoes/historico.ts";
import { api } from "../../dom.ts";
import { paginaDeAmbientes } from "./ambientes.ts";

export async function montarAmbientes(main: HTMLElement, _params: Parametros, signal: AbortSignal): Promise<void> {
  const [ambientesEmUso, { configuracao }, sessoesAtivas] = await Promise.all([
    api<AmbientesEmUso>("/api/ambientes", { signal }),
    api<EstadoDoAmbiente>("/api/ambiente", { signal }),
    api<SessaoDeDemanda[]>("/api/sessoes?escopo=ativas", { signal }),
  ]);
  main.innerHTML = paginaDeAmbientes(ambientesEmUso, {
    limite: { cpus: configuracao.cpus, memoria_mb: configuracao.memoria_maxima_mb },
    sessoesAtivas,
    agora: agoraNoNavegador(),
  });
}
