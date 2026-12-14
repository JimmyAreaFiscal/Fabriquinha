---
name: tdd
description: Use ao implementar ou corrigir comportamento: primeiro o teste que falha, depois o mínimo para passar, depois simplificar.
---

# TDD

## Quando usar
Em todo ticket que muda comportamento.
Mudança só estrutural (renomear, mover, extrair) não pede teste novo: os existentes continuam verdes.

## Ciclo
1. Escolha um critério de aceite, ou o bug, e escreva um teste que o descreva pela interface pública, na camada de teste que o AGENTS.md do projeto indica.
2. Rode e veja o teste falhar pelo motivo certo; teste que passa de primeira não prova nada.
3. Escreva o mínimo para passar.
4. Com o teste verde, simplifique: nomes, duplicação e partes que sobraram.
5. Repita para o próximo critério.

## Regras
- Teste comportamento, não implementação: mock só nas fronteiras externas (rede, relógio, LLM).
- O nome do teste diz o comportamento esperado.
- Em bug, o teste que reproduz vem antes da correção e fica no projeto.
- Antes de mudar código sem cobertura, escreva um teste que fixe o comportamento atual.
- Rode os testes dos arquivos afetados a cada passo; a suíte inteira é da Fabriquinha.
- Se o ticket pede arrumação e comportamento novo, faça a arrumação primeiro, com os testes verdes, e só depois o comportamento.
