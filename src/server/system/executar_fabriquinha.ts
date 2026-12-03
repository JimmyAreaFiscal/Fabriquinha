import { join } from "node:path";
import { raizPadrao } from "../../shared/armazenamento/banco.ts";
import { abrirBancoDaFabriquinha, montarCicloDeVidaDoBanco, montarDemandasDoBanco } from "./banco_da_fabriquinha.ts";
import { type DepsDoCli } from "./cli/comando.ts";
import { principal } from "./cli/cli.ts";
import { mensagem } from "../../shared/nucleo/erros.ts";
import { relogioDoSistema } from "../../shared/nucleo/relogio.ts";
import { PACOTE } from "../../shared/infra/isolamento_do_ambiente.ts";
import { plataformaDoSistema } from "../../shared/infra/plataforma/plataforma.ts";
import { lancarSolto } from "../../shared/infra/processo.ts";
import { iniciarServico } from "./montagem.ts";

/** O processo visto pelo CLI; o ponto de entrada passa o real, os testes passam o seu. */
type ProcessoDoCli = Pick<DepsDoCli, "env" | "stdin" | "stdout" | "stderr" | "parada" | "sair">;

/** Roda `fabriquinha <args>` no `processo` e devolve o código de saída (F7 §3.3). */
export async function executarFabriquinha(args: readonly string[], processo: ProcessoDoCli): Promise<number> {
  let plataforma;
  try {
    plataforma = plataformaDoSistema();
  } catch (erro) {
    processo.stderr.write(`${mensagem(erro)}\n`);
    return 1;
  }
  const raiz = raizPadrao(processo.env);
  const relogio = relogioDoSistema;
  return principal(args, {
    ...processo,
    raiz,
    relogio,
    async comBanco(usar) {
      const banco = abrirBancoDaFabriquinha(raiz);
      try {
        return await usar(banco, montarDemandasDoBanco(banco), montarCicloDeVidaDoBanco(banco, { relogio }));
      } finally {
        banco.close();
      }
    },
    iniciarServico: () => iniciarServico(raiz, join(PACOTE, "bin")),
    abrirNoNavegador: (url) => {
      const { programa, argumentos, windowsVerbatimArguments } = plataforma.comandoQueAbreUrl(url);
      return lancarSolto(programa, argumentos, processo.env, windowsVerbatimArguments);
    },
  });
}
