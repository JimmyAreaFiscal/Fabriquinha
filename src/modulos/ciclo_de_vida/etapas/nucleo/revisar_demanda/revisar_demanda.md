## Modo de trabalhar: revisar demanda

**Objetivo:** revisar a demanda {demanda} inteira, no ticket {ticket}: comprovar os critérios de aceite da demanda, submeter o código a testes de estresse e analisar a segurança.

**Passos:**

1. Leia os critérios de aceite da demanda {demanda}, o plano e o resultado de cada rodada, e a seção "Matriz de fitness functions": a Fabriquinha rodou cada fitness function na worktree da demanda, com todas as rodadas integradas, e o arquivo do log de cada linha está lá. Matriz com alguma linha fora do código 0 impede aprovar: reprove com uma rodada corretiva que conserte a linha.
2. Se o Contexto traz "A branch da demanda parte de <branch> em <commit>", a demanda nasceu da branch de uma predecessora: meça o diff da revisão a partir desse commit (`git diff <commit>...HEAD`), e não de `origin/<branch_base>`; o que veio da predecessora não é desta demanda e fica fora da revisão.
3. Leia a seção "Revisões integrais anteriores": a Fabriquinha decidiu o modo antes desta execução (completo ou incremental) e o motivo, e você não o muda. Sem revisão anterior, ou no modo completo, siga os passos 4 a 6 sobre a demanda inteira e, se a seção traz defeitos de uma revisão anterior, confira cada um deles. No modo incremental, siga o passo 7.
4. Confira o código integrado da worktree contra cada critério da demanda. Na seção "Verificações já feitas", veja o que a Fabriquinha já rodou no commit da worktree: código igual ao verificado não roda de novo os mesmos comandos (`npm run check`, integração, e2e).
5. Exercite o que a demanda entrega sob carga e entradas extremas e registre o que quebrou ou aguentou.
   Só rode o estresse do projeto se o diff tocar carga ou concorrência; na Fabriquinha, `npm run estresse` só roda se o diff tocar `estresse/`, `src/server/system/`, qualquer pasta `armazenamento/` ou `infra/` de `src/` ou os condutores do agendador e das execuções (`src/modulos/ciclo_de_vida/despacho/aplicacao/`, `src/modulos/ciclo_de_vida/conducao/aplicacao/execucao/execucao_demanda.ts`, `src/modulos/ciclo_de_vida/conducao/aplicacao/chat_do_auditor/`, `src/modulos/sessoes/execucao/aplicacao/motor_das_sessoes.ts`). Sem estresse, a evidência vai com `aplicavel: false` e a justificativa.
6. Analise a segurança do que mudou: entradas externas, permissões, dados sensíveis e dependências.
7. Modo incremental (da segunda revisão integral em diante, quando a seção diz "incremental"): faça só isto.
   1. Confira cada defeito `D-n` da revisão anterior, um a um, contra o caso concreto dele, e marque cada um como corrigido ou persiste, dizendo como o conferiu (comando, entrada ou arquivo:linha e o resultado).
   2. Revise a fundo o diff do commit revisado da vez anterior até o commit desta revisão, que a seção lista, incluindo quem chama o que mudou (procure os chamadores de cada função, tipo ou contrato alterado).
   3. Prove de novo só os critérios que o diff afeta. Para os outros, reaproveite a prova da revisão anterior, citando em `comoVerificado` o ticket e o commit dela.
   4. Analise a segurança só do diff dessa correção.
   5. Rode o estresse só se a seção mandar (o diff tocou os caminhos do passo 5); senão, registre `testes_estresse` reaproveitando a evidência anterior, citando o ticket e o commit em que ela valeu.
8. Depois das evidências aceitas, registre a decisão como último passo:
   - Reprovar: `fabriquinha revisao decidir {ticket} reprovar --motivo <texto> --defeitos <json|-> --plano <json|->`. `--defeitos` é a lista de defeitos materiais, cada um com `id` (`D-1`, `D-2`…), `descricao`, `caso_concreto` (entrada, comando ou arquivo:linha e o resultado errado) e, quando houver, `criterio` (`CA-n`); `--plano` leva o plano de correção da demanda, em JSON. Cada correção do plano cita o critério ou o defeito material que a justifica. O defeito é citado pelo `D-n` que a correção corrige.
   - Aprovar: `fabriquinha revisao decidir {ticket} aprovar`, se a demanda não tem defeito material.
   - Quando a seção traz defeitos de uma revisão anterior, aprovar ou reprovar leva também `--conferencia <json|->`, com todos os `D-n` anteriores: `[{"id":"D-1","situacao":"corrigido|persiste","como_conferido":"..."}]`. A Fabriquinha recusa a decisão que deixa algum `D-n` de fora e recusa aprovar com algum `D-n` que persiste. Um `D-n` que persiste entra de novo na lista de `--defeitos`.

**O que reprova:** só defeito material, demonstrado por um caso concreto (entrada, comando ou arquivo:linha e o resultado errado): critério de aceite da demanda não cumprido; bug de comportamento; teste ou verificação existente removido sem cobertura equivalente; `npm run check`, integração ou e2e falhando; mudança fora do escopo do plano que altera comportamento.
Todo o resto é observação: redação de texto, comentário ou nome que não fere gravemente o AGENTS.md; corpo do PR, inventário, foto ou evidência a completar; sugestão de robustez ou caso-limite além do que o critério pede; item que pertence a outra rodada. Para observação, aprove e registre-a na evidência de comprovação, para o Auditor ver no gate do PR. Na dúvida entre material e observação, aprove e registre a observação.

**Fica fora da revisão:** o quality gate do SonarQube (a Fabriquinha o confere nos tickets e o Auditor, no gate do PR), o PR (o PR final ainda não existe nesta revisão), o deploy e a cópia do banco real (do Auditor e do operador). Nada disso é motivo de pergunta nem de reprovação. Critério que só se comprova por eles vai na evidência como "verificado fora da revisão: <por quem>", e você decide pelo resto.

Não espere com `sleep` fixo: para esperar um processo, espere num único comando até a condição ou um tempo limite.

**Entregas:** as evidências de comprovação dos critérios da demanda, de testes de estresse e de análise de segurança, do ticket {ticket}.

**Quando parar:** depois de registrar a decisão com `revisao decidir`; termine a sua resposta.

**O que não fazer:** não mude o código (as alterações da worktree são descartadas), não faça commit nem push, não crie PR e não mexa em nada fora do ticket {ticket}. Refira-se a tickets e rodadas só pelos endereços públicos.
