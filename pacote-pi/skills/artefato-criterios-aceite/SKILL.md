---
name: artefato-criterios-aceite
description: Use ao produzir a evidência `criterios_aceite` da Fabriquinha.
---

# Critérios de aceite

## Para que serve

O Auditor lê os critérios para aprovar a demanda: eles dizem o que "pronto" significa para ela.
Depois, os agentes da Fabriquinha recebem a demanda, os critérios e o desenho aprovado, sem a conversa do registro: o planejamento distribui os critérios entre as rodadas, a revisão de cada rodada comprova os dela e a revisão da demanda comprova todos.

Um critério é um **contrato verificável**: quem nunca viu a conversa executa o critério e chega a "atendido" ou "não atendido", sem interpretar.

## Como produzir

1. Liste cada resultado que o usuário espera, a partir da conversa e do comportamento registrado.
2. Para cada resultado, escreva o caminho feliz e pelo menos um caminho de erro: entrada inválida, falta de permissão, recurso ausente, falha externa.
3. Escreva cada critério no formato dado/quando/então, um comportamento observável por critério.
4. Leia cada critério como se fosse o agente da revisão: defina como você provaria com um print ou um vídeo.
   Reescreva o critério que não der para provar assim.
5. Numere `CA-1`, `CA-2`, … na ordem de leitura e confira o formato com o schema do tipo antes de submeter.

## Estrutura

Cada critério tem `id`, `dado`, `quando` e `entao`.
A Fabriquinha monta a frase "dado …, quando …, então …", então escreva cada campo como continuação dela, sem repetir a palavra-chave.

`dado`: o estado de partida, concreto.

- Bom: "um projeto com `branch_base` `main` e nenhuma demanda aberta".
- Fraco: "o sistema configurado".

`quando`: uma única ação, de quem age.

- Bom: "o Auditor clica em Reprovar sem motivo".
- Fraco: "o usuário usa a tela".

`entao`: o resultado observável e conferível: texto exato na tela, valor gravado, código de saída, arquivo criado.

- Bom: "a demanda passa para o planejamento e o botão some".
- Fraco: "funciona corretamente", "é rápido", "a experiência melhora".

Um número entra só com unidade e limite: "responde em até 2 s com 1.000 demandas".

Comandos e roteiros de verificação (`npm test`, `curl …`, passo a passo de terminal) não entram em `dado`, `quando` nem `entao`: descreva o resultado observável, e quem revisa escolhe como comprová-lo.

### Mudança de mais de 30 arquivos

Um PR que altera mais de 30 arquivos é difícil de analisar. Estime quantos arquivos a mudança pedida altera, testes incluídos.

- Acima de 30, divida a mudança em demandas separadas, cada uma com até 30 arquivos: esta fica com uma parte, e cada parte que sai é registrada como outra demanda.
  A demanda que precisa do que outra entrega a declara com `--dep` ao registrar: `fabriquinha demanda registrar ... --dep I-<n>` (o `--dep` repete, um por demanda de que ela depende).
  Cada demanda leva a descrição completa para quem não viu a conversa e só os critérios da parte dela.
  Arquivo que duas partes precisam tocar fica numa só; a outra depende dela pelo `--dep`.
- Com 30 ou menos, não divida.

## Antes de submeter

- [ ] Cada `entao` é verificável por quem não participou da conversa, com print ou vídeo.
- [ ] Cada critério tem um só `quando` e um só resultado; o que tiver "e também" vira dois critérios.
- [ ] Todo resultado esperado tem pelo menos um caminho de erro coberto.
- [ ] Os critérios descrevem o comportamento visto de fora; a solução interna fica para o desenho.
- [ ] Os termos são os do produto e do código (nomes de tela, comando, campo), os mesmos da conversa com o usuário.
- [ ] O usuário reconhece nos critérios tudo o que pediu, e só o que pediu.
- [ ] O critério que só se cumpre com o que outra demanda entrega (código, dado, ambiente) tem essa demanda declarada com `--dep`; se ela ainda não existe, o critério sai desta demanda e vai para a outra.
- [ ] Se a mudança passa de 30 arquivos, ela está dividida em demandas separadas, ligadas por `--dep`; se não passa, é uma só.
