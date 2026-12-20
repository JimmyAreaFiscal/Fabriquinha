import {
  MODULO_DAS_FACHADAS,
  QUALQUER_EXTERNO,
  type RegraDoModulo,
  type RegrasDoDominio,
  SO_NODE_SEM_SQLITE,
} from "../motor.ts";

const MODULO_CLIENTE_WEB = "web";
const MODULO_COMPARTILHADO_COM_O_NAVEGADOR = "web/compartilhado";
const MODULO_DO_CONTRATO = "contrato";
const MODULO_DA_API = "api";
const MODULO_DO_CLI = "cli";
const MODULO_DO_CLI_DO_AGENTE = "cli-agente";
const MODULO_DA_MONTAGEM = "montagem";

const pacoteDe = (alvo: string): string =>
  alvo
    .split("/")
    .slice(0, alvo.startsWith("@") ? 2 : 1)
    .join("/");
const PACOTES_DO_NAVEGADOR = new Set(["react-dom", "@assistant-ui/react", "markdown-it"]);

export const MATRIZ_DO_SERVIDOR: Record<string, RegraDoModulo> = {
  [MODULO_COMPARTILHADO_COM_O_NAVEGADOR]: { modulosPermitidos: [], externoPermitido: () => false },
  [MODULO_DO_CONTRATO]: {
    modulosPermitidos: ["nucleo", MODULO_DAS_FACHADAS],
    externoPermitido: (alvo) => alvo === "zod",
  },
  [MODULO_DA_API]: {
    modulosPermitidos: [
      "nucleo",
      "armazenamento",
      MODULO_COMPARTILHADO_COM_O_NAVEGADOR,
      MODULO_DO_CONTRATO,
      MODULO_DAS_FACHADAS,
    ],
    externoPermitido: QUALQUER_EXTERNO,
  },
  [MODULO_DO_CLI]: {
    modulosPermitidos: ["nucleo", MODULO_DO_CONTRATO, MODULO_DAS_FACHADAS],
    externoPermitido: QUALQUER_EXTERNO,
  },
  [MODULO_DO_CLI_DO_AGENTE]: { modulosPermitidos: [MODULO_DO_CONTRATO], externoPermitido: SO_NODE_SEM_SQLITE },
  [MODULO_CLIENTE_WEB]: {
    modulosPermitidos: [MODULO_COMPARTILHADO_COM_O_NAVEGADOR],
    modulosSoComoTipo: [MODULO_DO_CONTRATO, "nucleo", MODULO_DAS_FACHADAS],
    externoPermitido: (alvo) => PACOTES_DO_NAVEGADOR.has(pacoteDe(alvo)),
  },
  [MODULO_DA_MONTAGEM]: {
    modulosPermitidos: [
      "nucleo",
      "armazenamento",
      "infra",
      MODULO_DA_API,
      MODULO_DO_CLI,
      MODULO_COMPARTILHADO_COM_O_NAVEGADOR,
      MODULO_DO_CONTRATO,
      MODULO_CLIENTE_WEB,
      MODULO_DAS_FACHADAS,
    ],
    externoPermitido: QUALQUER_EXTERNO,
  },
};

export function moduloDoArquivoDoServidor(caminhoEmServer: string): string {
  const [primeiro, segundo, terceiro] = caminhoEmServer.split("/");
  if (primeiro === MODULO_CLIENTE_WEB)
    return segundo === "compartilhado" ? MODULO_COMPARTILHADO_COM_O_NAVEGADOR : MODULO_CLIENTE_WEB;
  if (primeiro !== "system") return primeiro ?? "";
  if (terceiro === undefined) return MODULO_DA_MONTAGEM;
  if (segundo === "api") return terceiro === "contrato" ? MODULO_DO_CONTRATO : MODULO_DA_API;
  if (segundo === "cli" && terceiro === "agente") return MODULO_DO_CLI_DO_AGENTE;
  if (segundo === "cli" && terceiro === "api_do_agente") return MODULO_DA_API;
  return segundo === "cli" ? MODULO_DO_CLI : (segundo ?? "");
}

/** A montagem injeta o relógio: `new Date(` é liberado nela (os arquivos direto em system/). */
export const PASTA_DA_MONTAGEM = "server/system";
/** O system inteiro (rotas, leituras das telas, comandos e montagem), que não toca tabela: lê pelas fachadas. */
export const PASTA_DO_SYSTEM = "server/system/";
/** A API das telas, que não fala SQL nem toca tabela: lê pelas fachadas. */
export const PASTA_DA_API = "server/system/api/";
/** A API do agente, que só alcança os casos de uso do agente. */
export const PASTA_DA_API_DO_AGENTE = "server/system/cli/api_do_agente/";

export const REGRAS_DO_SERVIDOR: RegrasDoDominio = {
  dependeDe: ["demandas", "ciclo_de_vida", "sessoes", "repositorio", "ambiente"],
  subdominios: {},
  processoDoHost: {
    pastasLiberadas: [],
    importamChildProcess: ["server/system/cli/agente/comandos.ts"],
    chamadoresDiretos: ["server/system/executar_fabriquinha.ts"],
  },
};
