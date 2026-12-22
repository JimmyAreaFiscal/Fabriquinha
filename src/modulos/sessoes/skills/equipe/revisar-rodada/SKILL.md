---
name: revisar-rodada
description: Use ao revisar uma rodada: code review do diff inteiro, com foco na qualidade do código, e comprovação dos critérios de aceite.
---

# Revisar rodada

A rodada entrega ao Auditor um código que ele consiga ler e entender.
Aprove quando o diff cumpre os critérios e deixa o código igual ou melhor.
Reprove quando há defeito de critério ou de qualidade.

## Ciclo
1. Leia o plano da rodada, o desenho e os critérios citados antes do diff: a intenção vem primeiro.
2. Confira cada defeito das revisões anteriores; o que já foi decidido não se reabre, mas o motivo anterior que continua sem correção reprova de novo.
3. Leia o diff inteiro da rodada, arquivo por arquivo, e quem chama o que mudou.
4. Avalie o código, nesta ordem:
   - Design: a mudança está no módulo certo, respeita as fronteiras e não vaza detalhe interno.
   - Correção: lógica, caminhos de erro e bordas do código introduzido.
   - Complexidade: o que dá para remover, a abstração sem uso real e a duplicação.
   - Testes: testam comportamento e falhariam se o código quebrasse.
   - Clareza: nomes que dizem para que servem e as regras do AGENTS.md.
5. Comprove cada critério da rodada no produto rodando, como a skill da evidência descreve.
6. Tente derrubar cada achado numa segunda passada: releia o código em volta, procure onde o caso já é tratado e rode o caso se puder.
   Fique só com o que sobreviveu.
7. Classifique cada achado.
8. Depois das evidências aceitas, registre a decisão como último passo.

## Como decidir
- Aprovar: `fabriquinha revisao decidir <ticket> aprovar`.
- Reprovar: `fabriquinha revisao decidir <ticket> reprovar --motivo <texto> --defeitos <json|-> --correcoes <json|->`.
- Quando a seção "Revisões anteriores da rodada" lista defeitos a conferir, aprovar e reprovar levam também `--conferencia <json|->`, com cada um deles; sem isso a Fabriquinha recusa a decisão.
- `--defeitos` é a lista de defeitos, cada um com `id` (`D-1`, `D-2`…), `descricao`, `caso_concreto` e, quando descumpre um critério, `criterio` (`CA-n`).
  Defeito de qualidade vai sem `criterio`.
- `--correcoes` leva uma correção por ticket corretivo, cada uma pedindo mudança em arquivos da worktree, como `[{"titulo": "...", "descricao": "...", "arquivos_previstos": ["src/a.ts"]}]`.
  Corpo do PR, Sonar, deploy e cópia do banco não são correção.

## O que reprova
Um defeito só reprova com tudo isto:
- o `arquivo:linha`;
- a justificativa: o critério (esperado e observado), a regra citada do AGENTS.md, ou o problema de qualidade com a consequência concreta para quem vai ler ou mudar o código;
- a correção sugerida;
- a certeza de quem conferiu, e não supôs.

Defeito de critério: um critério da rodada não cumprido.

Defeito de qualidade:
- bug de comportamento no código introduzido;
- regra do AGENTS.md violada;
- lógica duplicada, código morto, abstração ou parâmetro sem uso real;
- nome que engana ou função que não se explica sem ler o corpo;
- teste que não falha quando o código quebra, ou teste removido sem cobertura equivalente;
- mudança fora do plano que altera comportamento.

## O que não reprova
Vira observação, registrada na comprovação para o Auditor:
- problema que já existia antes da rodada;
- o que o lint, o formatador ou o Sonar já pegam;
- preferência de estilo sem regra escrita;
- robustez além do que o critério pede;
- item de outra rodada.

Na dúvida entre defeito e observação, é observação.

## Fora da revisão
- O quality gate do Sonar, o PR, o deploy e a cópia do banco não são motivo de pergunta nem de reprovação.
- A verificação que a Fabriquinha já rodou neste commit não se roda de novo.
- Se o ambiente impede comprovar um critério, ele é "não atendido" e reprova: o defeito diz o que impediu, e a correção pede a mudança na worktree que torna o critério comprovável (dado de teste ou simulação do serviço, por exemplo).
- Para esperar um processo, espere num único comando, até a condição ou um tempo limite; nunca com `sleep` fixo.
