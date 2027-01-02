export interface PRNaPlataforma {
  id: string;
  url: string;
  estado: "aberto" | "fechado" | "mergeado";
  corpo: string;
  base: string;
  deFork: boolean;
}

export type ChecksFalhos = readonly { nome: string; url?: string }[];

export type CausaDoCheckFalho =
  { tipo: "defeito" } | { tipo: "cancelado" } | { tipo: "servico_externo"; servico: string; mensagem: string };

export interface ComentarioAberto {
  id: string;
  autor: string;
  texto: string;
  arquivo?: string;
  linha?: number;
  url: string;
}

export interface SituacaoDoPR {
  conflito: "sim" | "nao" | "calculando";
  checks: { nome: string; estado: "aprovado" | "falho" | "andamento"; url?: string }[];
}

/** Um item do Azure Boards como está agora; `link` é a página dele. */
export interface ItemDoBoards {
  numero: number;
  tipo: string;
  titulo: string;
  estado: string;
  link: string;
}

/** Como a thread foi tratada: a plataforma a marca como corrigida ou como não corrigida. */
export type DesfechoDaThread = "corrigido" | "nao_corrigido";

interface LeituraNaPlataforma {
  estado: PRNaPlataforma["estado"];
  url: string;
  mergeadoEm?: string;
  mergeSha?: string;
}

/** Os comandos de PR de uma plataforma, rodados em `repo`, de onde o CLI descobre o repositório remoto. */
export interface PlataformaDePR {
  listar(repo: string, branch: string): Promise<PRNaPlataforma[]>;
  criar(
    repo: string,
    base: string,
    branch: string,
    titulo: string,
    corpo: string,
  ): Promise<{ id: string; url: string }>;
  atualizar(repo: string, pr: PRNaPlataforma, titulo: string, corpo: string): Promise<{ id: string; url: string }>;
  reabrir(repo: string, id: string): Promise<void>;
  ler(repo: string, id: string): Promise<LeituraNaPlataforma>;
  integrar(repo: string, id: string): Promise<void>;
  situacao(repo: string, id: string): Promise<SituacaoDoPR>;
  comentariosAbertos(repo: string, id: string): Promise<ComentarioAberto[]>;
  logDoCheckFalho(repo: string, id: string, check: ChecksFalhos[number]): Promise<string>;
  causaDoCheckFalho(repo: string, id: string, check: ChecksFalhos[number]): Promise<CausaDoCheckFalho>;
  /** Pede a execução dos `checks` de novo e devolve os que a plataforma permite identificar e repetiu. */
  repetirChecks(repo: string, id: string, checks: ChecksFalhos): Promise<ChecksFalhos>;
  /** Posta `texto` na thread `thread` do PR `id`. */
  responderThread(repo: string, id: string, thread: string, texto: string): Promise<void>;
  /** Resolve a thread `thread` do PR `id` com o `desfecho`. */
  resolverThread(repo: string, id: string, thread: string, desfecho: DesfechoDaThread): Promise<void>;
  /** O item `numero` do Azure Boards; só a plataforma do Azure DevOps tem a operação. */
  itemDoBoards?: (repo: string, numero: number) => Promise<ItemDoBoards>;
  /** Vincula ao PR `id` os itens `numeros` que faltam, sem mudar o estado deles; só a do Azure DevOps tem a operação. */
  vincularItens?: (repo: string, id: string, numeros: readonly number[]) => Promise<void>;
}
