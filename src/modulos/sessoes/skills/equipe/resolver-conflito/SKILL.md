---
name: resolver-conflito
description: Use ao resolver conflito de merge: entenda a intenção de cada lado antes de escolher as linhas.
---

# Resolver conflito

## Ciclo
1. Para cada arquivo em conflito, leia o que cada lado mudou desde o ancestral comum (`git log` e `git diff` de cada lado), não só os marcadores.
2. Escreva em uma frase a intenção de cada lado.
3. Monte o resultado que cumpre as duas intenções; se elas se contradizem, a branch base prevalece e a demanda se adapta a ela.
4. Procure os conflitos que o Git não marca: nome renomeado ou movido na base que a demanda ainda usa, assinatura alterada, teste novo da base que a demanda quebra.
5. Rode as verificações como a skill `verificar-antes-de-concluir` descreve.

## Regras
- Nunca escolha um lado inteiro (`--ours`/`--theirs`) sem ter lido o outro.
- Não aproveite o conflito para refatorar: mude só o necessário para as duas intenções conviverem.
- Se adaptar a demanda à base quebra um critério de aceite, pare e reporte em vez de escolher.
