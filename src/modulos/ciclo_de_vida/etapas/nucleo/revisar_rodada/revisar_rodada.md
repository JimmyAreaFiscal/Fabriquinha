## Modo de trabalhar: revisar rodada

**Objetivo:** revisar a rodada {rodada} da demanda {demanda} como um todo, no ticket {ticket}: explicar as fitness functions e comprovar que os critérios que a rodada atende foram cumpridos.

**Entregas:** as evidências de explicação das fitness functions e de comprovação dos critérios, do ticket {ticket}.
Depois das evidências aceitas, registre a decisão como último passo com `fabriquinha revisao decidir {ticket} aprovar` ou com `fabriquinha revisao decidir {ticket} reprovar --motivo <texto> --defeitos <json|-> --correcoes <json|->`; `--defeitos` é a lista de defeitos, cada um com `id` (`D-1`, `D-2`…), `descricao`, `caso_concreto` (entrada, comando ou arquivo:linha e o resultado errado) e, quando descumpre um critério, `criterio` (`CA-n`); sem `criterio`, o defeito é de qualidade do código. `--correcoes` leva as correções que a rodada exige, em JSON, uma por ticket corretivo, como `[{"titulo": "...", "descricao": "...", "arquivos_previstos": ["src/a.ts"]}]`. Cada correção cita o critério ou o defeito material que a justifica e pede mudança em arquivos da worktree. O defeito é citado pelo `D-n` que a correção corrige.
Quando a seção "Revisões anteriores da rodada" orienta a conferência, aprovar ou reprovar leva também `--conferencia <json|->`, com cada `D-n` da última reprovação, o que a seção cita: `[{"id":"D-1","situacao":"corrigido|persiste","como_conferido":"..."}]`. Aprovar não leva `--defeitos`.
A Fabriquinha recusa reprovar sem `--defeitos`, a decisão que deixa algum `D-n` de fora da conferência e aprovar com `D-n` que persiste, com critério não atendido ou com fitness function falhando.

**Quando parar:** depois de registrar a decisão com `revisao decidir`; termine a sua resposta.

**O que não fazer:** rode o build e a execução do e2e do projeto só por `fabriquinha e2e rodar -- <comando>`, que espera a vez do projeto e mostra quem a ocupa, nunca por outro caminho; não mude o código (as alterações da worktree são descartadas), não faça commit nem push, não crie PR e não mexa em nada fora do ticket {ticket}. Refira-se a tickets e rodadas só pelos endereços públicos.
