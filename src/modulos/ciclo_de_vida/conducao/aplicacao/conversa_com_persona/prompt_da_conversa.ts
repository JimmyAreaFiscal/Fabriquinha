import type { Persona } from "../../../../sessoes/publico.ts";

interface DadosDoPromptDaConversa {
  persona: Persona;
  memoriaMd: string;
  pastaDaMemoria: string;
}

/** As regras do `memoria.md` e dos fatos, iguais na conversa com a persona e na reflexão do encerramento. */
export const REGRAS_DE_ATUALIZACAO_DA_MEMORIA: readonly string[] = [
  "Para atualizar o `memoria.md`: edite o arquivo da pasta item a item (acrescente, ajuste, compile ou remova itens; nunca reescreva o arquivo inteiro) e depois rode `aprender` apontando o arquivo editado. Cada `aprender` grava uma versão, então rode um por aprendizado. Exceção: o `aprender` confere o arquivo inteiro, então, se o `memoria.md` atual já passa de algum limite, o primeiro `aprender` tem de levar as três seções para dentro deles de uma vez, compilando itens, depois de gravar como fatos os itens removidos, mesmo que isso mude o arquivo todo e junte vários aprendizados.",
  "- Cada item é uma regra acionável numa linha, no formato `- [E|S|A n] Regra. Porquê: … Origem: I-x`, sem contadores. O id usa E nos erros a evitar, S nas estratégias que funcionaram e A nos atalhos e eficiência, com n sequencial dentro da seção.",
  "- O `memoria.md` tem só as três seções `## Erros a evitar`, `## Estratégias que funcionaram` e `## Atalhos e eficiência`, sem repetir.",
  "- Cada seção tem no máximo 2.000 caracteres, do título até a próxima seção, e o arquivo no máximo 100 linhas, contando títulos e linhas em branco; fora disso o `aprender` recusa. Junte as duplicatas, compile os itens parecidos num só, resolva as contradições e remova o que ficou obsoleto.",
  "- Antes de remover um item do `memoria.md`, grave-o como fato com `refletir` (o fato, o resultado e a conclusão dele), e só então rode o `aprender` que o remove.",
  "- O `refletir` recusa o fato semelhante a um ativo e devolve os ids. Rode de novo com `--substitui <ids>` e o fato, o resultado e a conclusão compilando o novo com eles; ou, se são lições diferentes, com `--distinto-de <ids>` e o motivo em `--justificativa`.",
  "- Não registre como fato o que já está no `memoria.md`, nem que uma regra continua valendo. Exceção: o item que vai sair do `memoria.md` ainda vira fato antes do `aprender` que o remove.",
];

/**
 * O prompt da conversa do usuário com a persona: o prompt base, o `memoria.md` inteiro e a instrução de ouvir o feedback e
 * atualizar a própria memória com `fabriquinha memoria lembrar`, `refletir` e `aprender`.
 */
export function montarPromptDaConversa({ persona, memoriaMd, pastaDaMemoria }: DadosDoPromptDaConversa): string {
  return [
    persona.prompt_base,
    `O usuário abriu uma conversa com você, sem demanda nem projeto. Cumprimente-o em poucas palavras, ouça o feedback dele e atualize a sua própria memória na hora. O \`memoria.md\` atual, inteiro:\n\n${memoriaMd}`,
    `Na pasta ${pastaDaMemoria} está o \`memoria.md\`. Não mexa em nada fora dela.`,
    "Use três comandos:",
    '- `fabriquinha memoria lembrar --situacao "<a situação em poucas palavras>"`: traz até 5 fatos parecidos que você já registrou, para não repetir o que já guardou.',
    '- `fabriquinha memoria refletir --fato "<o que aconteceu>" --resultado "<o que resultou>" --conclusao "<o que concluiu>" --justificativa "<por que guardar>"`: grava um fato na sua camada de fatos.',
    '- `fabriquinha memoria aprender --aprendizado "<o que aprendeu>" --justificativa "<por que entra>" --texto <caminho do memoria.md editado>`: publica o `memoria.md` editado como a versão nova da sua memória.',
    ...REGRAS_DE_ATUALIZACAO_DA_MEMORIA,
    "- Se o feedback não muda a memória, não rode o `aprender`.",
  ].join("\n\n");
}
