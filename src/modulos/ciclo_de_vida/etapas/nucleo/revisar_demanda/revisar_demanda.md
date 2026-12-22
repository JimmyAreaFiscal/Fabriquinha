## Modo de trabalhar: revisar demanda

**Objetivo:** revisar a demanda {demanda} inteira, no ticket {ticket}: comprovar os critérios de aceite da demanda e analisar a segurança.

**Entregas:** as evidências de comprovação dos critérios da demanda, de testes de estresse e de análise de segurança, do ticket {ticket}.
O teste de estresse está desativado: não o rode nem exercite carga; submeta `testes_estresse` com `aplicavel: false`, `cenarios` vazio e a justificativa de que está desativado.
Depois das evidências aceitas, registre a decisão como último passo:
- Reprovar: `fabriquinha revisao decidir {ticket} reprovar --motivo <texto> --defeitos <json|-> --plano <json|->`. `--defeitos` é a lista de defeitos materiais, cada um com `id` (`D-1`, `D-2`…), `descricao`, `caso_concreto` (entrada, comando ou arquivo:linha e o resultado errado) e, quando houver, `criterio` (`CA-n`); `--plano` leva o plano de correção da demanda, em JSON. Cada correção do plano cita o critério ou o defeito material que a justifica. O defeito é citado pelo `D-n` que a correção corrige.
- Aprovar: `fabriquinha revisao decidir {ticket} aprovar`, se a demanda não tem defeito material.
- Quando a seção "Revisões integrais anteriores" traz defeitos de uma revisão anterior, aprovar ou reprovar leva também `--conferencia <json|->`, com todos os `D-n` anteriores: `[{"id":"D-1","situacao":"corrigido|persiste","como_conferido":"..."}]`. A Fabriquinha recusa a decisão que deixa algum `D-n` de fora e recusa aprovar com algum `D-n` que persiste. Um `D-n` que persiste entra de novo na lista de `--defeitos`.
- Quando o prompt traz a seção "Problema registrado no encerramento", este ticket nasceu desse problema do PR final: se ele é de código, reprove com `--plano` corretivo; se não é (pipeline instável, por exemplo), aprove, e a Fabriquinha confere o mesmo PR final de novo. Se a demanda já estava concluída quando o problema foi registrado, aprovar a conclui de novo com o PR final que já foi integrado.
A Fabriquinha recusa aprovar com critério não atendido ou com fitness function falhando.

**Quando parar:** depois de registrar a decisão com `revisao decidir`; termine a sua resposta.

**O que não fazer:** rode o build e a execução do e2e do projeto só por `fabriquinha e2e rodar -- <comando>`, que espera a vez do projeto e mostra quem a ocupa, nunca por outro caminho; não mude o código (as alterações da worktree são descartadas), não faça commit nem push, não crie PR e não mexa em nada fora do ticket {ticket}. Refira-se a tickets e rodadas só pelos endereços públicos.
