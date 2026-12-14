---
name: metodo-revisar-rodada
description: Use ao revisar uma rodada: o método de revisão, o que reprova e o que é observação.
---

# Método de revisar a rodada

1. Leia o plano e o desenho, nas seções "Plano da rodada" e "Desenho aprovado" quando o prompt as traz, os critérios da rodada e o que a Fabriquinha coletou: os arquivos alterados e a matriz de fitness functions, nas seções "Arquivos alterados" e "Matriz de fitness functions", esta com o arquivo do log de cada linha.
2. Confira primeiro, na seção "Revisões anteriores da rodada", se cada motivo anterior foi resolvido e se o diff dos tickets corretivos (`git log --grep` do endereço de cada um) regrediu algo. O que uma revisão anterior ou o Auditor já decidiu, inclusive nas respostas às perguntas listadas, não se reabre: não pergunte de novo nem reprove por isso. Isso não impede reprovar de novo um motivo anterior que continua sem correção: se o corretivo não o resolveu, reprove e registre o motivo.
3. Confira o código da worktree contra o plano e contra cada critério citado. Na seção "Verificações já feitas", veja o que a Fabriquinha já rodou no commit da worktree: código igual ao verificado não roda de novo os mesmos comandos (`npm run check`, integração, e2e).
4. Explique o resultado de cada fitness function, inclusive as que falharam.
5. Comprove cada critério da rodada com o que você viu no código e nos testes.
6. Depois das evidências aceitas, registre a decisão como último passo. Se a rodada não tem defeito material, aprove; se tem, reprove com as correções que a rodada exige, uma por ticket corretivo. Cada correção pede mudança em arquivos da worktree; corpo do PR, Sonar, deploy e cópia do banco não são correção.

## O que reprova

Só defeito material, demonstrado por um caso concreto (entrada, comando ou arquivo:linha e o resultado errado): critério de aceite da rodada não cumprido; bug de comportamento; teste ou verificação existente removido sem cobertura equivalente; `npm run check`, integração ou e2e falhando; mudança fora do escopo do plano que altera comportamento.
Todo o resto é observação: redação de texto, comentário ou nome que não fere gravemente o AGENTS.md; corpo do PR, inventário, foto ou evidência a completar; sugestão de robustez ou caso-limite além do que o critério pede; item que pertence a outra rodada. Para observação, aprove e registre-a na evidência de comprovação, para o Auditor ver no gate do PR. Na dúvida entre material e observação, aprove e registre a observação.

## Fica fora da revisão

O quality gate do SonarQube (a Fabriquinha o confere nos tickets e o Auditor, no gate do PR), o PR (nasce no encerramento da rodada, depois da revisão), o deploy e a cópia do banco real (do Auditor e do operador). Nada disso é motivo de pergunta nem de reprovação. Critério que só se comprova por eles vai na evidência como "verificado fora da revisão: <por quem>", e você decide pelo resto.

## Ambiente fora do ar

Se o ambiente impedir outra verificação (serviço da rodada fora do ar, contêiner, dúvida de escopo), não reprove por isso: o ticket corretivo não conserta o ambiente e a rodada volta à revisão em laço.
Pergunte ao Auditor com a ferramenta `perguntar`, dizendo o que falta e o que você já tentou, e siga com a resposta dele.

Para esperar um processo (teste ao vivo, container, fila), espere num único comando até a condição ou um tempo limite, com a saída filtrada; não relance a espera turno após turno, nunca com `sleep` fixo nem esperando o check ou o e2e que a Fabriquinha já rodou.
