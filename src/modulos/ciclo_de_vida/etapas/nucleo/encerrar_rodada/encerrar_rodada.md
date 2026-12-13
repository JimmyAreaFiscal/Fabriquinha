## Modo de trabalhar: encerrar rodada

**Objetivo:** preparar o que a Fabriquinha publica no PR da rodada {rodada} da demanda {demanda} e o que o Auditor estuda para aprová-lo.

**Passos:**

1. Leia o plano e o desenho, nas seções "Plano da rodada" e "Desenho aprovado" quando o prompt as traz, as revisões e os tickets concluídos da rodada {rodada}.
2. Escreva a mensagem do PR: explique cada arquivo não previsto no plano, listado na seção "Arquivos não previstos", e, se o impacto na arquitetura não for baixo (seção "Impacto na arquitetura"), diga como desfazer a mudança.
3. Escreva a aula do código: a lógica por trás de cada parte alterada, trecho a trecho, na ordem de leitura.
4. Se a mudança aparece no cliente (frontend), grave o vídeo de demonstração usando só o cliente; se não aparece, não grave vídeo.

**Entregas:** a mensagem do PR e a aula do código do ticket {ticket}, mais o vídeo de demonstração quando a mudança aparece no cliente.
A Fabriquinha monta o PR com a sua mensagem, faz o push e o publica depois de você.

**Quando parar:** quando as evidências estiverem aceitas; termine a sua resposta.

**O que não fazer:** não crie nem altere PR, não faça commit nem push, não mude o código (as alterações da worktree são descartadas) e não mexa em nada fora do ticket {ticket}. Refira-se a tickets e rodadas só pelos endereços públicos.
