import { ErroDeRegra } from "../../nucleo/erros.ts";
import { criarPosix } from "./posix.ts";
import { windows } from "./windows.ts";

export interface ComandoDoSistema {
  programa: string;
  argumentos: readonly string[];
  /** Verdadeiro quando os argumentos já vêm escapados para o `cmd.exe`: o `spawn` não pode requotá-los. */
  windowsVerbatimArguments?: boolean;
}

/** O que muda de um sistema operacional do host para outro; o Ambiente (host ou container) é independente dela. */
export interface Plataforma {
  /**
   * O processo lançado lidera um grupo novo, que `encerrarArvoreDeProcessos` alcança inteiro. No Windows, `detached`
   * tira o console do filho (o PowerShell falha ao ajustar a codificação e cada neto abre uma janela), e o taskkill já
   * alcança a árvore pelo PID: lá o filho nasce sem `detached`, com um console escondido.
   */
  readonly processoLideraGrupoProprio: boolean;
  /**
   * O identificador do processo lançado continua alcançando o que ele abriu depois que ele sai. No POSIX é o pgid, que
   * o sistema não reutiliza enquanto o grupo tem membros. No Windows é o PID, que o sistema reaproveita: sinalizá-lo
   * depois da saída pode encerrar a árvore de outro processo.
   */
  readonly identificadorSinalizavelDepoisDeSair: boolean;
  /**
   * O shell que roda um comando configurado pelo Auditor, com stderr junto do stdout. No POSIX as linhas saem na ordem
   * em que o comando escreve; no PowerShell o Windows não garante a ordem entre os dois. Erro de sintaxe do comando vai
   * para a saída e o código de saída é diferente de zero.
   */
  comandoDoShell(comando: string, env?: NodeJS.ProcessEnv): ComandoDoSistema;
  /** Encerra o processo `pid` e os descendentes dele; árvore que já acabou é ignorada. */
  encerrarArvoreDeProcessos(pid: number, sinal: NodeJS.Signals): void;
  /** Acha o executável de `nome` no PATH de `env` e devolve como o `spawn` deve lançá-lo; não achado, devolve `nome` como veio. */
  resolverExecutavel(nome: string, argumentos: readonly string[], env: NodeJS.ProcessEnv): ComandoDoSistema;
  comandoQueAbreUrl(url: string): ComandoDoSistema;
  /** Deixa o CLI do agente, já gravado em `destino`, executável pelo shell do sistema. */
  gravarLancadoresDoCliDoAgente(destino: string): void;
  /**
   * Deixa `caminho` (pasta ou arquivo) acessível só ao usuário que roda o serviço. No POSIX, `chmod` 0700 em pasta e 0600
   * em arquivo. No Windows, `icacls` sem herança, e o que nasce dentro da pasta herda a restrição. Falha vira `ErroDeRegra`.
   */
  restringirAoUsuario(caminho: string): void;
  /** Grava no disco a entrada de `caminho` (pasta) que acaba de ganhar um arquivo. O Windows não sincroniza pasta: não faz nada. */
  sincronizarDiretorio(caminho: string): void;
  /**
   * Abre `caminho` para leitura sem seguir link simbólico no último componente e sem esperar por um FIFO. Link vira um
   * erro com `code` `ELOOP`, como o `open(2)` com `O_NOFOLLOW`.
   */
  abrirArquivoSemSeguirLink(caminho: string): number;
  /** O caminho real do arquivo que `descritor` abriu: no Linux, o do próprio inode (`/proc/self/fd`); no Windows, o de `caminho`, se ele ainda for o mesmo arquivo do descritor (senão `ErroDeRegra`). */
  caminhoDoArquivoAberto(descritor: number, caminho: string): string;
  /**
   * Prepara um arquivo que não é regular e que `abrirArquivoSemSeguirLink` não pode esperar, e devolve o caminho dele. No
   * POSIX cria o FIFO `caminho`, sem escritor. O Windows não tem FIFO em pasta: devolve o dispositivo `NUL` da pasta de
   * `caminho`, que também não é arquivo regular, sem criar nada.
   */
  criarArquivoEspecialSemEscritor(caminho: string): string;
}

const PLATAFORMAS: Partial<Record<NodeJS.Platform, Plataforma>> = {
  linux: criarPosix("linux"),
  darwin: criarPosix("darwin"),
  win32: windows,
};

/** @testes os consumidores (processo.ts, AmbienteHostLocal, conferência do projeto, abrir) chegam nos tickets seguintes */
export function plataformaDoSistema(sistema: NodeJS.Platform = process.platform): Plataforma {
  const plataforma = PLATAFORMAS[sistema];
  if (plataforma === undefined) throw new ErroDeRegra(`a Fabriquinha não suporta o sistema ${sistema}`);
  return plataforma;
}
