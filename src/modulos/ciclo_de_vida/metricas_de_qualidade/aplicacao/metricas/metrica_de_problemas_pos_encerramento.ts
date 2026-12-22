import { etapaDoPapel } from "../../../etapas/publico.ts";
import { problemasEmLote, type ProblemaDaDemanda } from "../../../processo/publico.ts";
import { porUnidadeDeCodigo } from "../../../../../shared/nucleo/primitivos.ts";
import { noPeriodo } from "../../nucleo/metrica.ts";
import { type FatoDatado, MetricaDoSdlc } from "../calculo_de_metrica.ts";
import { type EscopoDosFatos, ticketsDoEscopo } from "../leitura_dos_fatos.ts";

interface ProblemaDatado extends FatoDatado {
  passo: ProblemaDaDemanda["passo"];
}

/**
 * Os problemas registrados no período, as demandas que tiveram problema (no instante do primeiro) e as demandas que
 * entraram em `encerrar_demanda` (no instante do primeiro ticket): cada demanda conta uma vez, para a soma dos meses não
 * contar duas vezes a mesma demanda.
 */
interface FatosDosProblemasPosEncerramento {
  problemas: ProblemaDatado[];
  demandasComProblema: FatoDatado[];
  demandasEncerradas: FatoDatado[];
}

const primeiroDeCadaDemanda = <Fato extends FatoDatado>(fatos: Fato[]): Fato[] => {
  const primeiros = new Map<string, Fato>();
  for (const fato of fatos.toSorted((a, b) => porUnidadeDeCodigo(a.em, b.em)))
    if (!primeiros.has(fato.demanda_id)) primeiros.set(fato.demanda_id, fato);
  return [...primeiros.values()];
};

/**
 * Os problemas registrados depois do encerramento da demanda, a taxa de demandas com problema entre as que entraram em
 * `encerrar_demanda` no período (percentual de 0 a 100, `null` sem nenhuma) e a quebra por passo do problema.
 */
export class MetricaDeProblemasPosEncerramento extends MetricaDoSdlc<
  "problemas_pos_encerramento",
  FatosDosProblemasPosEncerramento,
  {
    problemas: number;
    demandas: number;
    demandasEncerradas: number;
    taxa: number | null;
    causas: Record<ProblemaDaDemanda["passo"], number>;
  }
> {
  readonly definicao = {
    tipo: "problemas_pos_encerramento",
    rotulo: "Problemas pós-encerramento",
    fonte: "Problemas registrados nas demandas e tickets de encerramento",
  } as const;

  /** O ticket novo não grava `criado_em`: o instante de entrada em `encerrar_demanda` cai na última mudança de estado. */
  protected lerFatos(escopo: EscopoDosFatos): FatosDosProblemasPosEncerramento {
    const problemas = problemasEmLote(escopo.banco, { demandas: escopo.demandas, periodo: escopo.periodo }).map(
      ({ demanda_id, registrado_em, passo }) => ({ demanda_id, em: registrado_em, passo }),
    );
    const etapaDoEncerramento = etapaDoPapel("integra_a_demanda");
    const encerramentos = ticketsDoEscopo(escopo)
      .filter((ticket) => ticket.etapa === etapaDoEncerramento)
      .map((ticket) => ({ demanda_id: ticket.demanda_id, em: ticket.criado_em ?? ticket.estado_alterado_em }))
      .filter(({ em }) => noPeriodo(em, escopo.periodo));
    return {
      problemas,
      demandasComProblema: primeiroDeCadaDemanda(problemas),
      demandasEncerradas: primeiroDeCadaDemanda(encerramentos),
    };
  }

  formula({ problemas, demandasComProblema, demandasEncerradas }: FatosDosProblemasPosEncerramento) {
    const causaDe = (passo: ProblemaDaDemanda["passo"]) =>
      problemas.filter((problema) => problema.passo === passo).length;
    return {
      problemas: problemas.length,
      demandas: demandasComProblema.length,
      demandasEncerradas: demandasEncerradas.length,
      taxa:
        demandasEncerradas.length === 0
          ? null
          : Math.round((100 * demandasComProblema.length) / demandasEncerradas.length),
      causas: {
        check_final: causaDe("check_final"),
        integracao: causaDe("integracao"),
        limpeza: causaDe("limpeza"),
        manual: causaDe("manual"),
      },
    };
  }
}
