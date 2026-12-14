---
name: diagnosticar-bug
description: Use ao corrigir um problema: reproduza como o usuário, ache a causa raiz e só então corrija.
---

# Diagnosticar bug

## Ciclo
1. Reproduza o problema do jeito mais próximo de como o usuário o encontrou (tela, CLI ou API) e anote os passos.
2. Se não reproduz, não corrija: registre o que tentou e peça os dados que faltam.
3. Transforme a reprodução num teste que falha, na menor camada que ainda mostra o problema.
4. Levante hipóteses e descarte uma por vez com evidência (log, depurador, bisect).
5. Pergunte "por quê?" até chegar ao ponto em que a correção fica óbvia: essa é a causa raiz.
6. Corrija na causa, não no sintoma, com a menor mudança.
7. Repita a reprodução original e confirme que o problema sumiu.

## Regras
- Uma hipótese por vez; duas mudanças juntas não provam nada.
- Não mude código "para ver se resolve".
- Se três tentativas de correção falharem, pare e reveja o entendimento do problema em vez de tentar a quarta.
- Se o mesmo defeito existir em outros lugares, cite-os sem corrigir fora do escopo.
- Na entrega, diga a causa raiz em uma frase.
