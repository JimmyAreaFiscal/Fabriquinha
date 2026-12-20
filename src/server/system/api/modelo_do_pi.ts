/**
 * A conferência do modelo que um corpo traz com o que `pi --list-models` lista: a rota recusa com 400 o par fora da lista,
 * e o corpo sem modelo passa.
 */
import { montarSessoesDeAgente, type Modelo } from "../../../modulos/sessoes/publico.ts";
import { ErroDeRegra, mensagem } from "../../../shared/nucleo/erros.ts";
import { ErroHttp } from "./erros.ts";
import type { Pedido } from "./rotas.ts";

/**
 * Recusa o par provedor/modelo que não está entre os `modelos` que o harness das Sessões conhece.
 * @testes os testes de harness_pi_modelos.test.ts conferem com o harness do teste; a rota a usa por recusarModeloForaDoPi
 */
export async function conferirModeloNaLista(modelos: Promise<Modelo[]>, { provedor, nome }: Modelo): Promise<void> {
  if (!(await modelos).some((m) => m.provedor === provedor && m.nome === nome)) {
    throw new ErroDeRegra(
      `o modelo ${provedor}/${nome} não existe no pi`,
      "escolha um par listado por pi --list-models",
    );
  }
}

/** Recusa com 400 cada um dos `modelos` ausentes de `pi --list-models`; a lista só é pedida ao pi se há modelo a conferir. */
export async function recusarModeloForaDoPi(
  banco: Pedido["banco"],
  modelos: readonly (Modelo | undefined)[],
): Promise<void> {
  const aConferir = modelos.filter((modelo) => modelo !== undefined);
  if (aConferir.length === 0) return;
  const listados = montarSessoesDeAgente({ banco }).modelos();
  await listados;
  for (const modelo of aConferir) {
    try {
      await conferirModeloNaLista(listados, modelo);
    } catch (erro) {
      throw new ErroHttp(400, mensagem(erro));
    }
  }
}
