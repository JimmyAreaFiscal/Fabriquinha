import { escapar, plural } from "../../../apresentacao/render.ts";
import {
  htmlDaPilula,
  htmlDaTabela,
  htmlDoTextoMonoespacado,
  htmlDoConteudoDaEvidencia,
  htmlDoItemDoResumo,
  htmlDoTextoEmMarkdown,
} from "./componentes.ts";

interface CriterioDeAceite {
  id: string;
  dado: string;
  quando: string;
  entao: string;
}

interface CriterioComprovado {
  id: string;
  atendido: boolean;
  comoVerificado: string;
  arquivos: string[];
}

const htmlDoIdDoCriterio = (id: string): string => `<span class="ev-id mono">${escapar(id)}</span>`;

export const renderizadorDosCriteriosDeAceite = (dados: unknown): string => {
  const { criterios } = dados as { criterios: CriterioDeAceite[] };
  return htmlDoConteudoDaEvidencia(
    [htmlDoItemDoResumo(plural(criterios.length, "critério", "critérios"))],
    [
      htmlDaTabela(
        ["Critério", "Dado", "Quando", "Então"],
        criterios.map((criterio) => [
          htmlDoIdDoCriterio(criterio.id),
          htmlDoTextoEmMarkdown(criterio.dado),
          htmlDoTextoEmMarkdown(criterio.quando),
          htmlDoTextoEmMarkdown(criterio.entao),
        ]),
      ),
    ],
  );
};

export const renderizadorDaComprovacaoDeCriterios = (dados: unknown): string => {
  const { criterios } = dados as { criterios: CriterioComprovado[] };
  const atendidos = criterios.filter((criterio) => criterio.atendido).length;
  return htmlDoConteudoDaEvidencia(
    [
      htmlDaPilula(atendidos === criterios.length, "aprovado", "reprovado"),
      htmlDoItemDoResumo(`${String(atendidos)} de ${String(criterios.length)} atendidos`),
    ],
    [
      htmlDaTabela(
        ["Critério", "Resultado", "Como foi verificado", "Arquivos"],
        criterios.map((criterio) => [
          htmlDoIdDoCriterio(criterio.id),
          htmlDaPilula(criterio.atendido, "atendido", "não atendido"),
          htmlDoTextoEmMarkdown(criterio.comoVerificado),
          criterio.arquivos.map(htmlDoTextoMonoespacado).join("<br>"),
        ]),
      ),
    ],
  );
};
