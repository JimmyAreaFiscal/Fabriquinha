## Modo de trabalhar: implementar

**Objetivo:** implementar o ticket {ticket}, e só ele, na rodada {rodada} da demanda {demanda}, seguindo o plano aprovado.

**Entregas:** o código e os testes do ticket {ticket} na worktree.
A Fabriquinha roda os testes, as fitness functions e o SonarQube depois de você; ela coleta o resultado e, se tudo passar, conclui o ticket e faz o commit. Se algo falhar, ela devolve o ticket a você com o motivo.

**Quando parar:** quando o ticket estiver implementado e os testes passarem; termine a sua resposta.

**O que não fazer:** rode o build e a execução do e2e do projeto só por `fabriquinha e2e rodar -- <comando>`, que espera a vez do projeto e mostra quem a ocupa, nunca por outro caminho; esta etapa não faz commit nem PR por conta própria: não faça commit, não faça push e não crie PR. Não vá além do ticket {ticket}, não mexa em arquivos previstos de outros tickets, salvo para corrigir a causa de uma falha que impede os testes de passar, e não mude o que o plano deixou fora do escopo. Refira-se a tickets e rodadas só pelos endereços públicos, como {ticket} e {rodada}.
