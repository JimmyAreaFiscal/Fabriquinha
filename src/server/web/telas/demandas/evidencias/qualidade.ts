import { escapar, plural } from "../../../apresentacao/render.ts";
import {
  htmlDaLista,
  htmlDaPilula,
  htmlDaSecao,
  htmlDaTabela,
  htmlDoTextoMonoespacado,
  htmlDoConteudoDaEvidencia,
  htmlDoItemDoResumo,
  htmlDoNaoAplicavel,
  htmlDoTextoEmMarkdown,
} from "./componentes.ts";

interface MedidaDeComplexidade {
  tempo: string;
  espaco: string;
}

interface FluxoDeComplexidade {
  nome: string;
  gatilho: string;
  situacao: "novo" | "alterado";
  antes?: MedidaDeComplexidade;
  depois: MedidaDeComplexidade;
}

interface CenarioDeEstresse {
  nome: string;
  objetivo: string;
  comando: string;
  resultado: "passou" | "quebrou";
  observado: string;
}

interface AchadoDeSeguranca {
  descricao: string;
  severidade: "baixa" | "media" | "alta" | "critica";
  arquivo?: string;
  recomendacao: string;
}

interface AmeacaDeSeguranca {
  descricao: string;
  mitigacao: string;
}

const htmlDaMedidaDeComplexidade = (medida: MedidaDeComplexidade | undefined): string =>
  medida === undefined
    ? "—"
    : `tempo ${htmlDoTextoMonoespacado(medida.tempo)}<br>espaço ${htmlDoTextoMonoespacado(medida.espaco)}`;

export const renderizadorDoRelatorioDeComplexidade = (dados: unknown): string => {
  const { variaveis, fluxos } = dados as {
    variaveis: { simbolo: string; significado: string }[];
    fluxos: FluxoDeComplexidade[];
  };
  return htmlDoConteudoDaEvidencia(
    [htmlDoItemDoResumo(plural(fluxos.length, "fluxo", "fluxos"))],
    [
      htmlDaSecao(
        "Fluxos",
        htmlDaTabela(
          ["Fluxo", "Gatilho", "Situação", "Antes", "Depois"],
          fluxos.map((fluxo) => [
            `<strong>${escapar(fluxo.nome)}</strong>`,
            htmlDoTextoEmMarkdown(fluxo.gatilho),
            escapar(fluxo.situacao),
            htmlDaMedidaDeComplexidade(fluxo.antes),
            htmlDaMedidaDeComplexidade(fluxo.depois),
          ]),
        ),
      ),
      htmlDaSecao(
        "Variáveis",
        htmlDaTabela(
          ["Símbolo", "Significado"],
          variaveis.map((variavel) => [
            htmlDoTextoMonoespacado(variavel.simbolo),
            htmlDoTextoEmMarkdown(variavel.significado),
          ]),
        ),
      ),
    ],
  );
};

const PILULA_DO_IMPACTO: Record<"baixo" | "medio" | "alto", string> = {
  baixo: "pill-ok",
  medio: "pill-aguarda",
  alto: "pill-falha",
};

export const renderizadorDoRelatorioDeImpactos = (dados: unknown): string => {
  const { impacto, novasDependencias, novosAcoplamentos, riscos } = dados as {
    impacto: "baixo" | "medio" | "alto";
    novasDependencias: { nome: string; motivo: string }[];
    novosAcoplamentos: { de: string; para: string; motivo: string }[];
    riscos: { descricao: string; mitigacao: string }[];
  };
  return htmlDoConteudoDaEvidencia(
    [`<span class="pill ${PILULA_DO_IMPACTO[impacto]}">impacto ${escapar(impacto)}</span>`],
    [
      htmlDaSecao(
        "Novas dependências",
        htmlDaTabela(
          ["Dependência", "Motivo"],
          novasDependencias.map((item) => [htmlDoTextoMonoespacado(item.nome), htmlDoTextoEmMarkdown(item.motivo)]),
        ),
      ),
      htmlDaSecao(
        "Novos acoplamentos",
        htmlDaTabela(
          ["De", "Para", "Motivo"],
          novosAcoplamentos.map((item) => [
            htmlDoTextoMonoespacado(item.de),
            htmlDoTextoMonoespacado(item.para),
            htmlDoTextoEmMarkdown(item.motivo),
          ]),
        ),
      ),
      htmlDaSecao(
        "Riscos",
        htmlDaTabela(
          ["Risco", "Mitigação"],
          riscos.map((risco) => [htmlDoTextoEmMarkdown(risco.descricao), htmlDoTextoEmMarkdown(risco.mitigacao)]),
        ),
      ),
    ],
  );
};

export const renderizadorDosTestesDeEstresse = (dados: unknown): string => {
  const { aplicavel, justificativa, cenarios } = dados as {
    aplicavel: boolean;
    justificativa?: string;
    cenarios: CenarioDeEstresse[];
  };
  if (!aplicavel) return htmlDoNaoAplicavel(justificativa);
  const quebrados = cenarios.filter((cenario) => cenario.resultado === "quebrou").length;
  return htmlDoConteudoDaEvidencia(
    [
      htmlDaPilula(quebrados === 0, "aprovado", "reprovado"),
      htmlDoItemDoResumo(`${String(cenarios.length - quebrados)} de ${String(cenarios.length)} cenários passaram`),
    ],
    [
      htmlDaTabela(
        ["Cenário", "Objetivo", "Comando", "Resultado", "Observado"],
        cenarios.map((cenario) => [
          `<strong>${escapar(cenario.nome)}</strong>`,
          htmlDoTextoEmMarkdown(cenario.objetivo),
          htmlDoTextoMonoespacado(cenario.comando),
          htmlDaPilula(cenario.resultado === "passou", "passou", "quebrou"),
          htmlDoTextoEmMarkdown(cenario.observado),
        ]),
      ),
    ],
  );
};

const PILULA_DA_SEVERIDADE: Record<AchadoDeSeguranca["severidade"], string> = {
  baixa: "pill-neutro",
  media: "pill-aguarda",
  alta: "pill-falha",
  critica: "pill-falha",
};

const severidadeReprova = (achado: AchadoDeSeguranca): boolean =>
  achado.severidade === "alta" || achado.severidade === "critica";

export const renderizadorDaAnaliseDeSeguranca = (dados: unknown): string => {
  const { aplicavel, justificativa, ameacas, achados } = dados as {
    aplicavel: boolean;
    justificativa?: string;
    ameacas: AmeacaDeSeguranca[];
    achados: AchadoDeSeguranca[];
  };
  if (!aplicavel) return htmlDoNaoAplicavel(justificativa);
  return htmlDoConteudoDaEvidencia(
    [
      htmlDaPilula(!achados.some(severidadeReprova), "aprovado", "reprovado"),
      htmlDoItemDoResumo(plural(ameacas.length, "ameaça", "ameaças")),
      htmlDoItemDoResumo(plural(achados.length, "achado", "achados")),
    ],
    [
      htmlDaSecao(
        "Ameaças",
        htmlDaTabela(
          ["Ameaça", "Mitigação"],
          ameacas.map((ameaca) => [htmlDoTextoEmMarkdown(ameaca.descricao), htmlDoTextoEmMarkdown(ameaca.mitigacao)]),
        ),
      ),
      htmlDaSecao(
        "Achados",
        htmlDaTabela(
          ["Severidade", "Achado", "Arquivo", "Recomendação"],
          achados.map((achado) => [
            `<span class="pill ${PILULA_DA_SEVERIDADE[achado.severidade]}">${escapar(achado.severidade)}</span>`,
            htmlDoTextoEmMarkdown(achado.descricao),
            achado.arquivo === undefined ? "—" : htmlDoTextoMonoespacado(achado.arquivo),
            htmlDoTextoEmMarkdown(achado.recomendacao),
          ]),
        ),
      ),
    ],
  );
};

export const renderizadorDoComportamento = (dados: unknown): string => {
  const { descricao, comoReproduzir } = dados as { descricao: string; comoReproduzir: string[] };
  return htmlDoConteudoDaEvidencia(
    [],
    [
      htmlDaSecao("Descrição", `<p>${htmlDoTextoEmMarkdown(descricao)}</p>`),
      htmlDaSecao("Como reproduzir", htmlDaLista(comoReproduzir.map(htmlDoTextoEmMarkdown), true)),
    ],
  );
};
