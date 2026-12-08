import { renderizadorGenerico } from "./generico.ts";
import { renderizadorDoPlano } from "./plano.ts";

interface ContextoDaEvidencia {
  criterios: readonly { id: string; dado: string; quando: string; entao: string }[];
}

type Renderizador = (dados: unknown, contexto: ContextoDaEvidencia) => string;

const renderizadores: Partial<Record<string, Renderizador>> = { plano: renderizadorDoPlano };

export const despachoDaEvidencia = (
  tipo: string,
  dados: unknown,
  noFormato: boolean | undefined,
  contexto: ContextoDaEvidencia,
  renderizadoresPorTipo: Partial<Record<string, Renderizador>> = renderizadores,
): string => {
  const renderizador = noFormato === false ? undefined : renderizadoresPorTipo[tipo];
  return renderizador ? renderizador(dados, contexto) : renderizadorGenerico(dados);
};
