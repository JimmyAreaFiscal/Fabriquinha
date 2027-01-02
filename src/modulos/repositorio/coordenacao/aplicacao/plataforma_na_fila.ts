import { naFilaDoProjeto, type ProjetoDoRepositorio } from "../../git/publico.ts";
import { plataformaDaHospedagem } from "../../saas/publico.ts";

/**
 * A plataforma da hospedagem do projeto com cada chamada na fila git do projeto. A fila é por chamada e não envolve a
 * operação inteira: quem opera (`publicarPRDe`, `verificarPR`) segue com os seus próprios trechos na fila sem reentrar
 * nela, e a espera entre leituras não segura os outros comandos git do projeto.
 */
export function plataformaNaFila(
  raiz: string,
  projeto: Pick<ProjetoDoRepositorio, "nome" | "hospedagem">,
): ReturnType<typeof plataformaDaHospedagem> {
  const plataforma = plataformaDaHospedagem(projeto.hospedagem);
  const naFila = <T>(chamadaDaPlataforma: () => Promise<T>) => naFilaDoProjeto(raiz, projeto.nome, chamadaDaPlataforma);
  const { itemDoBoards, vincularItens } = plataforma;
  return {
    ...(itemDoBoards && { itemDoBoards: (repo, numero) => naFila(() => itemDoBoards(repo, numero)) }),
    ...(vincularItens && { vincularItens: (repo, id, numeros) => naFila(() => vincularItens(repo, id, numeros)) }),
    listar: (repo, branch) => naFila(() => plataforma.listar(repo, branch)),
    criar: (repo, base, branch, titulo, corpo) => naFila(() => plataforma.criar(repo, base, branch, titulo, corpo)),
    atualizar: (repo, pr, titulo, corpo) => naFila(() => plataforma.atualizar(repo, pr, titulo, corpo)),
    reabrir: (repo, id) => naFila(() => plataforma.reabrir(repo, id)),
    ler: (repo, id) => naFila(() => plataforma.ler(repo, id)),
    integrar: (repo, id) => naFila(() => plataforma.integrar(repo, id)),
    situacao: (repo, id) => naFila(() => plataforma.situacao(repo, id)),
    comentariosAbertos: (repo, id) => naFila(() => plataforma.comentariosAbertos(repo, id)),
    logDoCheckFalho: (repo, id, check) => naFila(() => plataforma.logDoCheckFalho(repo, id, check)),
    causaDoCheckFalho: (repo, id, check) => naFila(() => plataforma.causaDoCheckFalho(repo, id, check)),
    repetirChecks: (repo, id, checks) => naFila(() => plataforma.repetirChecks(repo, id, checks)),
    responderThread: (repo, id, thread, texto) => naFila(() => plataforma.responderThread(repo, id, thread, texto)),
    resolverThread: (repo, id, thread, desfecho) => naFila(() => plataforma.resolverThread(repo, id, thread, desfecho)),
  };
}
