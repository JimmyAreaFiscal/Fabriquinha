import { z } from "zod";
import { consultarBoardDeDemandas } from "./leituras/board_de_demandas.ts";
import { consultarDemanda } from "./leituras/demanda.ts";
import { BoardDeDemandas, PaginaDaDemanda } from "../contrato/demanda.ts";
import { IdDoCaminho, SemCorpoEmJson, type Rota } from "../rotas.ts";

const DonoDoAnexo = z.object({
  tipo: z.string().min(1),
  rodada: IdDoCaminho.optional(),
  ticket: IdDoCaminho.optional(),
});

const ConsultaDoAnexo = DonoDoAnexo.extend({ medir: z.string().optional(), baixar: z.string().optional() });

/** RFC 5987: além do que o `encodeURIComponent` codifica, `'`, `(`, `)` e `*`, que não são attr-char. */
const rfc5987 = (texto: string): string =>
  encodeURIComponent(texto).replaceAll(/['()*]/g, (c) => `%${Number(c.codePointAt(0)).toString(16).toUpperCase()}`);

/**
 * O script que o HTML medido leva ao fim: avisa o `parent` uma vez, por `postMessage`, quando a rolagem chega ao fim ou
 * o conteúdo cabe sem rolar. A mensagem repete `MARCA_DO_FIM_DA_ROLAGEM` do web/compartilhado/medicao.ts.
 */
const SCRIPT_DO_FIM_DA_ROLAGEM = `<script>(function(){var avisado=false;function conferir(){var e=document.documentElement;if(avisado||Math.ceil(e.scrollTop)+e.clientHeight<e.scrollHeight-1)return;avisado=true;window.parent.postMessage("fabriquinha:fim-da-rolagem","*");}addEventListener("scroll",conferir,{passive:true});addEventListener("resize",conferir);addEventListener("load",conferir);if(document.readyState==="complete")conferir();})();</script>`;

/**
 * `GET /api/demandas/:id/anexos/:sha256`: o arquivo inteiro; o HTML roda numa origem opaca, sem alcançar a API. Com
 * `medir`, o HTML leva o script do fim da rolagem na resposta; o arquivo guardado e o download ficam como estão.
 */
function anexo({ cicloDeVida, params, query, resposta }: Parameters<Rota["tratar"]>[0]): void {
  const dono = DonoDoAnexo.parse(Object.fromEntries(query));
  const arquivo = cicloDeVida.anexo(
    { demanda_id: String(params.id), tipo: dono.tipo, rodada_id: dono.rodada, ticket_id: dono.ticket },
    String(params.sha256),
  );
  const medirFim = query.has("medir") && !query.has("baixar") && arquivo.mime.startsWith("text/html");
  resposta
    .writeHead(200, {
      "Content-Type": arquivo.mime,
      "Content-Security-Policy": "sandbox allow-scripts",
      ...(query.has("baixar") && { "Content-Disposition": `attachment; filename*=UTF-8''${rfc5987(arquivo.caminho)}` }),
    })
    .end(medirFim ? Buffer.concat([arquivo.conteudo, Buffer.from(SCRIPT_DO_FIM_DA_ROLAGEM)]) : arquivo.conteudo);
}

export const ROTAS_DAS_DEMANDAS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/demandas",
    operacao: { nome: "demanda listar", descricao: "Quadro das demandas" },
    tratar: ({ banco, cicloDeVida, demandas, relogio }) =>
      consultarBoardDeDemandas(banco, cicloDeVida, demandas, relogio),
    resposta: BoardDeDemandas,
  },
  {
    metodo: "GET",
    caminho: "/api/demandas/:id",
    operacao: { nome: "demanda pagina", descricao: "Tudo sobre uma demanda, como a página dela mostra" },
    tratar: ({ banco, cicloDeVida, demandas, params, relogio }) =>
      consultarDemanda(banco, cicloDeVida, demandas, String(params.id), relogio),
    resposta: PaginaDaDemanda,
  },
  {
    metodo: "GET",
    caminho: "/api/demandas/:id/anexos/:sha256",
    operacao: { nome: "demanda anexo", descricao: "Conteúdo de um anexo da demanda", consulta: ConsultaDoAnexo },
    tratar: anexo,
    resposta: SemCorpoEmJson,
  },
];
