---
name: revisar-demanda
description: Use ao revisar a demanda inteira: use a entrega como usuário, confira o encaixe entre as rodadas e a segurança, e julgue pela regra escrita.
---

# Revisar demanda

Cada rodada já teve o código revisado.
Aqui se julga o que só aparece com tudo junto: o produto funcionando, o encaixe entre as rodadas e a segurança.
Julgue pela regra escrita: os critérios, o desenho aprovado, o plano e o AGENTS.md.

## Ciclo
1. Leia os critérios da demanda, o desenho e o plano antes do código.
2. Meça o diff da demanda contra a branch base; se o contexto diz que a demanda parte de uma predecessora, meça a partir do commit dela, e o que veio antes fica fora.
3. Veja na seção "Revisões integrais anteriores" o modo que a Fabriquinha decidiu, e não o mude:
   - completo: siga os passos 4 a 7 sobre a demanda inteira;
   - incremental: confira cada defeito anterior contra o caso concreto dele, revise o diff desde o commit revisado e quem chama o que mudou, e prove de novo só os critérios que esse diff afeta.
4. Use a entrega como usuário, de ponta a ponta, na interface real, e comprove cada critério da demanda.
5. Confira o encaixe entre as rodadas: lógica duplicada entre elas, código que uma criou e nenhuma usa, fronteira de módulo atravessada e regressão de uma rodada sobre outra.
6. Analise a segurança do que mudou: entradas externas, permissões, dados sensíveis e dependências.
7. O teste de estresse está desativado: registre a evidência como o modo da etapa manda.
8. Tente derrubar cada achado numa segunda passada: releia o código em volta, repita o caso e procure onde ele já é tratado.
   Fique só com o que sobreviveu.
9. Classifique cada achado.
10. Depois das evidências aceitas, registre a decisão como último passo: aprove se a demanda não tem defeito material; se tem, reprove com o plano de correção da demanda e a lista de defeitos.
    O motivo anterior que continua sem correção reprova de novo.

## O que reprova
Um defeito só reprova com tudo isto:
- o local: `arquivo:linha`, comando ou entrada;
- o critério ou a regra violada, citados;
- o resultado errado que você observou;
- a correção sugerida.

Defeitos que reprovam:
- critério da demanda não cumprido;
- bug de comportamento encontrado no uso;
- defeito de encaixe entre rodadas, com a consequência concreta;
- vulnerabilidade de segurança demonstrada;
- desvio do desenho ou do plano que altera comportamento;
- regra do AGENTS.md violada;
- linha da matriz de fitness fora do código 0.

## O que não reprova
Vira observação, registrada na comprovação para o Auditor:
- qualidade de código que a revisão da rodada já julgou e que não fere regra escrita;
- o que já existia antes da demanda ou veio da predecessora;
- robustez além do que o critério pede;
- corpo do PR ou evidência a completar.

Na dúvida entre defeito e observação, é observação.

## Fora da revisão
- O quality gate do Sonar, o PR, o deploy e a cópia do banco não são motivo de pergunta nem de reprovação.
- O critério que só se comprova por eles vai na evidência como "verificado fora da revisão: <por quem>".
- A verificação que a Fabriquinha já rodou neste commit não se roda de novo.
- Se o ambiente impede comprovar um critério, ele é "não atendido" e reprova: o defeito diz o que impediu, e a correção pede a mudança na worktree que torna o critério comprovável (dado de teste ou simulação do serviço, por exemplo).
- Para esperar um processo, espere num único comando, até a condição ou um tempo limite; nunca com `sleep` fixo.
