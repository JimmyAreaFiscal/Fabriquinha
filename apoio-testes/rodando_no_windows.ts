import { plataformaDoSistema } from "../src/shared/infra/plataforma/plataforma.ts";

/** O host dos testes é Windows: lá o processo lançado não lidera grupo próprio (ver `Plataforma.processoLideraGrupoProprio`). */
export const rodandoNoWindows = !plataformaDoSistema().processoLideraGrupoProprio;
