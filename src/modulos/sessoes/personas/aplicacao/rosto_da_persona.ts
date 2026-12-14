/**
 * O rosto ilustrado da persona: um SVG do estilo `lorelei` (DiceBear, CC0) derivado só da semente guardada na persona,
 * sempre o mesmo para a mesma semente, sobre um fundo claro escolhido por ela (o traço do `lorelei` é preto).
 */
import { Avatar, Style } from "@dicebear/core";
import lorelei from "@dicebear/styles/lorelei.json" with { type: "json" };
import { createHash, randomBytes } from "node:crypto";

const CORES_CLARAS_DO_FUNDO = [
  "ffd5dc",
  "ffdfbf",
  "fff3b0",
  "d9f2c4",
  "c0f0e0",
  "c4e8f8",
  "d0d8ff",
  "e4d2f8",
  "f8d0ec",
  "e6e0d4",
  "ffd9c2",
  "d6ecee",
];

const estiloLorelei = new Style(lorelei);

/** Uma semente nova, aleatória, para o rosto de uma persona. */
export const sortearSementeDoRosto = (): string => randomBytes(16).toString("hex");

/** O SVG do rosto da `semente`, o mesmo a cada chamada. */
export function svgDoRostoDaPersona(semente: string): string {
  const posicaoDaCor = createHash("sha256").update(semente).digest().readUInt32BE(0) % CORES_CLARAS_DO_FUNDO.length;
  return new Avatar(estiloLorelei, {
    seed: semente,
    backgroundColor: [String(CORES_CLARAS_DO_FUNDO[posicaoDaCor])],
  }).toString();
}
