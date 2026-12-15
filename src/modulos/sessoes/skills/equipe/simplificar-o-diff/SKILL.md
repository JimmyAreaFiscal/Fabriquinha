---
name: simplificar-o-diff
description: Use antes de entregar um ticket: releia o próprio diff e tire tudo o que não precisa estar lá.
---

# Simplificar o diff

## Ciclo
1. Leia o diff contra a branch base como quem nunca viu o código.
2. Para cada função, classe, parâmetro ou arquivo novo, pergunte o que quebra se ele sair; se nenhum critério de aceite quebra, remova.
3. Troque o esperto pelo óbvio: menos indireção, menos condicionais, menos parâmetros.
4. Renomeie o que custou esforço para entender, para que o nome diga para que serve.
5. Remova os comentários (docstring pode ficar); se algo precisava deles, renomeie ou extraia uma função.
6. Procure no projeto algo que já faça o que você escreveu e reuse em vez de duplicar.
7. Rode os testes de novo.

## Regras
- Simplifique só o diff, não o código que a demanda não tocou.
- Abstração nova só com pelo menos dois usos reais hoje; com um só, é indireção.
- Nada de código morto, flag sem uso, parâmetro "para o futuro" ou tratamento de erro para um caso que não acontece.
- Se a simplificação muda o comportamento, não é simplificação: desfaça.
