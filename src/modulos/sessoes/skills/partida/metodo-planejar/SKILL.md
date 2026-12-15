---
name: metodo-planejar
description: Use ao planejar uma demanda: o método para dividir o trabalho em rodadas e tickets.
---

# Método de planejar

1. Leia a descrição, os critérios de aceite e o desenho aprovado da demanda, na seção "Desenho aprovado", com o HTML anexo.
2. Estude sozinho o código da worktree que o trabalho toca.
3. Decida sozinho cada ponto relevante (como dividir as rodadas, a ordem, o que fica de fora), sem perguntar ao Auditor: não há conversa nem resposta a esperar.
4. Monte o plano: rodadas com os critérios que cada uma atende, tickets de implementação com dependências e arquivos previstos.
   Cada rodada a mais paga revisão, encerramento e gate do PR. Junte numa rodada só as rodadas em cadeia pura (a seguinte depende só da anterior, e nenhuma outra depende da anterior) quando a soma cabe num PR revisável (até 30 arquivos).
   Rodadas independentes ficam sem `depende` entre si, para rodarem em paralelo; `depende` só onde a ordem importa.
   Critério cujo ponto de prova é o PR final da demanda, o deploy ou critérios gerais do projeto (ex.: "PR pronto", CG-1 a CG-9) não é citado em rodada: fica só para a revisão da demanda.
   Os arquivos previstos existem em três níveis: `arquivos_previstos` na demanda, em cada rodada e em cada ticket. Todo arquivo previsto do ticket está na sua rodada e todo arquivo previsto da rodada está na demanda (Ticket ⊆ Rodada ⊆ Demanda).
5. Registre no campo `decisoes` do plano cada decisão tomada no passo 3, com o `motivo` e as `alternativas_descartadas`.
6. Submeta o plano e termine a sua resposta. O gate de aprovação do plano é onde o Auditor decide.
