---
name: operar-fabriquinha
description: Opera a Fabriquinha pelo terminal, como na tela - projetos, demandas, rodadas, sessões, personas, skills, métricas, ambiente e configuração. Use quando o usuário pedir para consultar, criar, alterar, configurar, decidir, cancelar, arquivar ou remover algo na Fabriquinha. Para registrar uma necessidade nova, use registrar-necessidade.
---

# Operar a Fabriquinha pelo terminal

A CLI `fabriquinha` faz o que a tela faz, **exceto aprovar o PR de uma rodada**.
As operações falam com o serviço no ar.
Se o comando disser que o serviço não está rodando ou não respondeu, peça ao usuário para subi-lo com `fabriquinha servidor`, ou suba-o em segundo plano se ele pedir.

## Descubra antes de chamar

```bash
fabriquinha operacoes
fabriquinha operacoes persona
fabriquinha projeto criar --schema
```

`operacoes [assunto]` lista o nome e a descrição de cada operação.
`<operação> --schema` mostra os argumentos, os filtros de consulta, o corpo (JSON Schema) e se exige confirmação.

Os argumentos vão na ordem, cada filtro vira uma opção e o corpo vem de um arquivo ou do stdin:

```bash
fabriquinha projeto ver loja
fabriquinha metricas ver --de 2026-12 --ate 2026-12
fabriquinha persona alterar 1 --dados persona.json
```

A saída é uma linha JSON.
Código 1 é recusa (a mensagem diz o que corrigir); código 2 é uso inválido.
Depois de gravar, confira o efeito com a consulta correspondente.

## Corte a resposta

As métricas, o Início (`inicio ver`) e a página da demanda (`demanda pagina`) passam de 100 mil caracteres.
Não os imprima inteiros.

- `--campos a,b.c` mantém só esses campos; em lista, vale para cada item. Só em consulta.
- `--saida <arquivo>` grava a resposta e imprime o caminho e o tamanho; depois leia só o que precisar, com `jq`. Só em consulta. Resposta que não é JSON (anexo, histórico da sessão, rosto) exige `--saida`.

Para descobrir os campos de um nível, peça um que não existe (`--campos '?'`, `--campos 'total.?'`): o erro lista os disponíveis.

```bash
fabriquinha metricas ver --de 2026-12 --ate 2026-12 --campos mes,total
```

## Identifique-se

Toda operação que grava exige a ferramenta e a sessão, que aparecem no histórico.
Defina uma vez:

```bash
export FABRIQUINHA_FERRAMENTA=claude-code FABRIQUINHA_SESSAO="$CLAUDE_CODE_SESSION_ID"
```

Fora do Claude Code, use o nome da sua ferramenta e o id da sua sessão, ou passe `--ferramenta` e `--sessao`.

## Confirmação: peça o aval do usuário

O que apaga ou não tem volta exige `--confirmar`.
**Nunca use `--confirmar` sem o aval explícito do usuário para aquele alvo.**
O pedido inicial ("remova o projeto X") não é o aval.

1. Rode o comando **sem** `--confirmar`: ele sai com código 1 e diz o que será afetado, sem mudar nada.
2. Diga ao usuário o que será afetado, com os nomes e os ids, e pergunte se pode.
3. Só depois de um "sim", repita com `--confirmar`.

Cada alvo precisa do próprio aval.
Sem resposta, ou sem usuário para responder, não confirme.

## Aprovar o PR é só na tela

Não tente aprovar o PR de uma rodada, nem pela CLI nem por outro caminho (API, `gh`, `az`, navegador).
Quando um PR esperar aprovação, diga ao usuário para aprová-lo na tela (`fabriquinha abrir`).
