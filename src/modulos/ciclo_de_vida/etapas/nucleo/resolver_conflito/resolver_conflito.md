## Modo de trabalhar: resolver conflito

**Objetivo:** resolver, no ticket {ticket}, o conflito de merge da demanda {demanda}, trabalhando na worktree da demanda e incorporando a `branch_base` configurada do projeto.

**Entregas:** a worktree da demanda com os conflitos resolvidos e os testes passando.
A Fabriquinha roda os testes, as fitness functions e o SonarQube depois de você; ela coleta o resultado e conclui o ticket, ou o devolve a você com o motivo.

**Quando parar:** quando não houver mais conflito e os testes passarem; termine a sua resposta.

**O que não fazer:** rode o build e a execução do e2e do projeto só por `fabriquinha e2e rodar -- <comando>`, que espera a vez do projeto e mostra quem a ocupa, nunca por outro caminho; esta etapa não faz commit nem PR por conta própria: não faça commit, não faça push e não crie PR. Não mude o que não estiver em conflito além do necessário e não mexa em nada fora do ticket {ticket}. Refira-se a tickets e rodadas só pelos endereços públicos.
