import type { Hospedagem } from "../git/publico.ts";
import { azureDevops } from "./infra/azure_devops.ts";
import { github } from "./infra/github.ts";
import type { PlataformaDePR } from "./nucleo/plataforma.ts";

export type { DesfechoDaThread, ItemDoBoards } from "./nucleo/plataforma.ts";

export { conferirProjeto } from "./infra/conferencia_do_projeto.ts";

const PLATAFORMAS: Readonly<Record<Hospedagem, PlataformaDePR>> = { github, "azure-devops": azureDevops };

export const plataformaDaHospedagem = (hospedagem: Hospedagem): PlataformaDePR => PLATAFORMAS[hospedagem];
