/**
 * O docker que cai: um executável `docker` à frente no PATH que repassa tudo ao docker que já estava lá (o de verdade, ou o
 * falso) e, enquanto `parar` não for desfeito por `religar`, falha como o cliente sem o daemon: "Cannot connect to the Docker
 * daemon", código 1. Serve às provas com containers reais, que não têm como derrubar o Docker da máquina.
 * A listagem do conjunto (`docker ps` com o rótulo `fabriquinha.ambiente`) só mostra os containers que o teste `incluir`: a
 * conferência da subida elimina como órfão o que o banco do teste não conhece, e entre eles estariam os do serviço que roda
 * na máquina.
 */
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { instalarProgramaFalsoEmNode } from "../../src/modulos/programa_falso_para_teste.ts";

export interface DockerQueCai {
  /** O docker deixa de responder: todo comando falha com "Cannot connect to the Docker daemon" e código 1. */
  parar: () => void;
  /** O docker volta a responder; os containers continuam como estavam. */
  religar: () => void;
  /** Deixa a listagem do conjunto mostrar o container `containerId`. */
  incluir: (containerId: string) => void;
  /** Devolve o PATH de antes da instalação. */
  desinstalar: () => void;
}

const SCRIPT_DO_DOCKER = String.raw`import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
const pastaDoEstado = join(dirname(process.argv[1]), "..");
const argumentos = process.argv.slice(2);
if (existsSync(join(pastaDoEstado, "parado"))) {
  process.stderr.write("Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n");
  process.exit(1);
}
const env = { ...process.env, PATH: __PATH_DE_ANTES__ };
const listaOConjunto = argumentos[0] === "ps" && argumentos.some((argumento) => argumento.includes("label=fabriquinha.ambiente"));
const dockerDeTras = spawnSync("docker", argumentos, { env, encoding: "utf8", stdio: [listaOConjunto ? "ignore" : "inherit", listaOConjunto ? "pipe" : "inherit", "inherit"] });
const codigo = dockerDeTras.status ?? 1;
if (!listaOConjunto || codigo !== 0) process.exit(codigo);
const incluidos = readFileSync(join(pastaDoEstado, "incluidos"), "utf8").split("\n").filter(Boolean);
for (const linha of dockerDeTras.stdout.split("\n")) {
  const id = linha.split("\t")[0];
  if (id && incluidos.some((incluido) => incluido.startsWith(id))) process.stdout.write(linha + "\n");
}
`;

/** Instala o docker que cai à frente no PATH, com o estado em `dir` (uma pasta nova); o docker que estava no PATH segue atrás dele. */
export function instalarDockerQueCai(dir: string): DockerQueCai {
  const bin = join(dir, "bin");
  const pathDeAntes = process.env.PATH;
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(dir, "incluidos"), "");
  instalarProgramaFalsoEmNode(
    bin,
    "docker",
    SCRIPT_DO_DOCKER.replace("__PATH_DE_ANTES__", JSON.stringify(pathDeAntes ?? "")),
  );
  process.env.PATH = `${bin}${delimiter}${pathDeAntes ?? ""}`;
  return {
    parar: () => {
      writeFileSync(join(dir, "parado"), "");
    },
    religar: () => {
      rmSync(join(dir, "parado"), { force: true });
    },
    incluir: (containerId) => {
      appendFileSync(join(dir, "incluidos"), `${containerId}\n`);
    },
    desinstalar: () => {
      if (pathDeAntes === undefined) Reflect.deleteProperty(process.env, "PATH");
      else process.env.PATH = pathDeAntes;
    },
  };
}
