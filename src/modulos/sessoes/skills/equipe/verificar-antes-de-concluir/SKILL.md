---
name: verificar-antes-de-concluir
description: Use antes de dizer que um ticket está pronto: rode as verificações e ligue cada critério a uma evidência.
---

# Verificar antes de concluir

## Ciclo
1. Depois da última mudança, rode os testes dos arquivos que o diff toca e dos módulos que os importam, mais a checagem de tipos, o lint, o formato e as fitness do projeto.
   A suíte inteira, o e2e completo e o Sonar ficam com a Fabriquinha, que roda tudo depois de você.
2. Ligue cada critério de aceite do ticket a uma evidência: o teste que o cobre ou a saída que o mostra.
3. Declare pronto com o comando e o resultado de cada verificação.

## Regras
- "Deve passar" não é evidência: só vale o que você rodou agora.
- Falha que não é sua (teste instável, lint antigo) se corrige ou se reporta; nunca se ignora.
- Não desligue, não pule e não afrouxe teste, regra de lint ou fitness para conseguir passar.
- Teste novo precisa rodar no CI: confira que o pipeline o alcança.
