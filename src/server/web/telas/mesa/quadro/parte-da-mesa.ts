/** O elemento da Mesa, do tipo pedido; faltar é defeito da própria página que mesa.ts desenhou. */
export function parteDaMesa<T extends Element>(raiz: ParentNode, seletor: string, tipo: abstract new () => T): T {
  const achado = raiz.querySelector(seletor);
  if (!(achado instanceof tipo)) throw new Error(`a Mesa de Trabalho não tem ${seletor}`);
  return achado;
}
