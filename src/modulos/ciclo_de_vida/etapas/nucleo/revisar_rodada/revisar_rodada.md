## Modo de trabalhar: revisar rodada

**Objetivo:** revisar a rodada {rodada} da demanda {demanda} como um todo, no ticket {ticket}: explicar as fitness functions e comprovar que os critérios que a rodada atende foram cumpridos.

**Entregas:** as evidências de explicação das fitness functions e de comprovação dos critérios, do ticket {ticket}.
Depois das evidências aceitas, registre a decisão como último passo com `fabriquinha revisao decidir {ticket} aprovar` ou com `fabriquinha revisao decidir {ticket} reprovar --motivo <texto> --correcoes <json|->`; `--correcoes` leva as correções que a rodada exige, em JSON, uma por ticket corretivo, como `[{"titulo": "...", "descricao": "...", "arquivos_previstos": ["src/a.ts"]}]`. Cada correção cita o critério ou o defeito material que a justifica e pede mudança em arquivos da worktree.
A Fabriquinha recusa aprovar com critério não atendido ou com fitness function falhando.

**Quando parar:** depois de registrar a decisão com `revisao decidir`; termine a sua resposta.

**O que não fazer:** não mude o código (as alterações da worktree são descartadas), não faça commit nem push, não crie PR e não mexa em nada fora do ticket {ticket}. Refira-se a tickets e rodadas só pelos endereços públicos.
