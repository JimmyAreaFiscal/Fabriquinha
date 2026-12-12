import { renderizadorDaComprovacaoDeCriterios, renderizadorDosCriteriosDeAceite } from "./criterios.ts";
import {
  renderizadorDaAulaDeCodigo,
  renderizadorDaMensagemDoPr,
  renderizadorDoDesenhoDeSolucao,
  renderizadorDoPrAberto,
  renderizadorDoPrototipo,
  renderizadorDoVideoDeDemonstracao,
} from "./documentos.ts";
import {
  renderizadorDaExecucaoDeTestes,
  renderizadorDaExplicacaoDeFitness,
  renderizadorDaMatrizFitness,
  renderizadorDaProdutividade,
  renderizadorDoRelatorioSonar,
  renderizadorDosArquivosAlterados,
} from "./execucao.ts";
import { renderizadorGenerico } from "./generico.ts";
import { renderizadorDoPlano } from "./plano.ts";
import {
  renderizadorDaAnaliseDeSeguranca,
  renderizadorDoComportamento,
  renderizadorDoRelatorioDeComplexidade,
  renderizadorDoRelatorioDeImpactos,
  renderizadorDosTestesDeEstresse,
} from "./qualidade.ts";

interface ContextoDaEvidencia {
  criterios: readonly { id: string; dado: string; quando: string; entao: string }[];
}

type Renderizador = (dados: unknown, contexto: ContextoDaEvidencia) => string;

const renderizadores: Partial<Record<string, Renderizador>> = {
  plano: renderizadorDoPlano,
  criterios_aceite: renderizadorDosCriteriosDeAceite,
  comprovacao_criterios: renderizadorDaComprovacaoDeCriterios,
  arquivos_alterados: renderizadorDosArquivosAlterados,
  execucao_testes: renderizadorDaExecucaoDeTestes,
  matriz_fitness: renderizadorDaMatrizFitness,
  explicacao_fitness: renderizadorDaExplicacaoDeFitness,
  relatorio_sonar: renderizadorDoRelatorioSonar,
  relatorio_complexidade: renderizadorDoRelatorioDeComplexidade,
  relatorio_impactos_arquitetura: renderizadorDoRelatorioDeImpactos,
  testes_estresse: renderizadorDosTestesDeEstresse,
  analise_seguranca: renderizadorDaAnaliseDeSeguranca,
  relatorio_produtividade: renderizadorDaProdutividade,
  comportamento: renderizadorDoComportamento,
  desenho_solucao: renderizadorDoDesenhoDeSolucao,
  pr_aberto: renderizadorDoPrAberto,
  mensagem_pr: renderizadorDaMensagemDoPr,
  prototipo: renderizadorDoPrototipo,
  aula_codigo: renderizadorDaAulaDeCodigo,
  video_demonstracao: renderizadorDoVideoDeDemonstracao,
};

export const despachoDaEvidencia = (
  tipo: string,
  dados: unknown,
  noFormato: boolean | undefined,
  contexto: ContextoDaEvidencia,
  renderizadoresPorTipo: Partial<Record<string, Renderizador>> = renderizadores,
): string => {
  const renderizador = noFormato === true ? renderizadoresPorTipo[tipo] : undefined;
  return renderizador ? renderizador(dados, contexto) : renderizadorGenerico(dados);
};
