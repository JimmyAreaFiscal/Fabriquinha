import { ErroDeUso } from "../comando.ts";

type Caminho = readonly string[];
type Objeto = Readonly<Record<string, unknown>>;

/** Os valores de `valor`, com as listas abertas em qualquer profundidade e sem os nulos. */
function valoresPresentes(valor: unknown): unknown[] {
  if (Array.isArray(valor)) return valor.flatMap(valoresPresentes);
  return valor === null || valor === undefined ? [] : [valor];
}

function conferirCaminho(resposta: unknown, caminho: Caminho): void {
  let itens = valoresPresentes(resposta);
  for (const [nivel, campo] of caminho.entries()) {
    if (itens.length === 0) return;
    const objetos = itens.filter((item): item is Objeto => typeof item === "object");
    if (!objetos.some((objeto) => Object.hasOwn(objeto, campo))) {
      const disponiveis = [...new Set(objetos.flatMap((objeto) => Object.keys(objeto)))].join(", ");
      throw new ErroDeUso(
        `não existe o campo ${caminho.slice(0, nivel + 1).join(".")}; os disponíveis são: ${disponiveis || "nenhum"}`,
      );
    }
    itens = valoresPresentes(objetos.map((objeto) => objeto[campo]));
  }
}

function manterCaminhos(valor: unknown, caminhos: readonly Caminho[]): unknown {
  if (Array.isArray(valor)) return valor.map((item) => manterCaminhos(item, caminhos));
  if (typeof valor !== "object" || valor === null) return valor;
  return Object.fromEntries(
    Object.entries(valor).flatMap(([campo, conteudo]) => {
      const restos = caminhos.filter(([primeiro]) => primeiro === campo).map(([, ...resto]) => resto);
      if (restos.length === 0) return [];
      const inteiro = restos.some((resto) => resto.length === 0);
      return [[campo, inteiro ? conteudo : manterCaminhos(conteudo, restos)]];
    }),
  );
}

/** Só os `campos` (`a,b.c`) da resposta; em lista, de cada item. Campo que nenhum item tem é uso inválido. */
export function cortarCampos(resposta: unknown, campos: string): unknown {
  const caminhos = campos.split(",").map((campo) => campo.split("."));
  for (const caminho of caminhos) conferirCaminho(resposta, caminho);
  return manterCaminhos(resposta, caminhos);
}
