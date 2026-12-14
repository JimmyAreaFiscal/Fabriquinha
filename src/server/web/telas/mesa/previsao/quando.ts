/**
 * Os textos de tempo da Mesa de Trabalho: o dia e a hora de um instante e a distância dele até agora, com dias quando
 * passa de um. Funções puras.
 */
import type { Instante } from "../../../../../shared/nucleo/primitivos.ts";
import { diaMes, duracao, hora } from "../../../apresentacao/render.ts";

const FORMATO_DO_DIA_DA_SEMANA = new Intl.DateTimeFormat("pt-BR", { weekday: "short" });
const MINUTO_MS = 60_000;
const HORA_MS = 60 * MINUTO_MS;

/** `qua. 16/12, 18:03`, no fuso do navegador. */
export const diaEHora = (instante: Instante): string =>
  `${FORMATO_DO_DIA_DA_SEMANA.format(Date.parse(instante))} ${diaMes(instante)}, ${hora(instante)}`;

/** `2 d 8 h` ou `3 d`; abaixo de um dia, `5 h 20 min` ou `34 min`, arredondado para minutos. */
/** @testes o teste confere a passagem de horas para dias */
export function duracaoComDias(ms: number): string {
  const horas = Math.round(ms / HORA_MS);
  if (horas < 24) return duracao(Math.round(ms / MINUTO_MS) * MINUTO_MS);
  const horasAlemDosDias = horas % 24;
  const dias = `${String(Math.floor(horas / 24))} d`;
  return horasAlemDosDias === 0 ? dias : `${dias} ${String(horasAlemDosDias)} h`;
}

/** `em 2 d 8 h` para o que vem, `há 30 min` para o que passou e `agora` a menos de um minuto. */
export function distanciaAteOInstante(instante: Instante, agora: number): string {
  const ms = Date.parse(instante) - agora;
  if (Math.abs(ms) < MINUTO_MS) return "agora";
  return ms > 0 ? `em ${duracaoComDias(ms)}` : `há ${duracaoComDias(-ms)}`;
}
