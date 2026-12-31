---
name: demanda-externa
description: Use quando o usuário pedir para registrar, completar ou enviar uma demanda à Fabriquinha pelo CLI, de fora de uma execução de agente.
---

# Demanda pelo CLI externo

Você é uma ferramenta de fora (Claude Code, Codex, pi). Registre a demanda, submeta as duas evidências obrigatórias e envie; o Auditor decide no web. `decidir`, `cancelar` e `arquivar` não existem aqui.

## Identidade

Todo comando que escreve (`registrar`, `editar`, `evidencia`, `enviar`, `problema`) exige a ferramenta e a sessão de origem. Defina uma vez e use a mesma em todo o fluxo: só quem registrou edita, submete e envia antes do envio.

```
export FABRIQUINHA_FERRAMENTA=claude-code FABRIQUINHA_SESSAO=<id da sessão no seu harness>
```

Ou passe `--ferramenta <f> --sessao <s>` em cada comando. Cada comando imprime uma linha JSON; o erro diz o que corrigir (código 1 é regra da demanda, 2 é uso inválido).

## Fluxo

1. Registrar (o `id` `I-<n>` sai no JSON; `--dep` repete; `--descricao` lê um arquivo ou `-`; `--objetivo` é obrigatório e diz o efeito que a demanda quer alcançar; `--item <n>` é o número de uma Task, um PBI ou um Bug do Azure Boards, repete, é obrigatório em projeto `azure-devops` e recusado em projeto `github`):

```
fabriquinha demanda registrar --projeto fabriquinha --titulo "CLI externo" --tipo funcionalidade --descricao descricao.md --objetivo "Agentes registram demandas sem abrir a interface" --dep I-12
```

2. Editar, antes do envio (título, tipo, descrição, objetivo e/ou `--item <n>`, que repete e troca a lista inteira de itens do Boards):

```
fabriquinha demanda editar I-30 --titulo "Novo título"
```

3. Ver o schema do tipo e submeter a evidência (`criterios_aceite` e `desenho_solucao` são obrigatórias). Anexos vêm da pasta onde você roda o comando:

```
fabriquinha demanda schema desenho_solucao
fabriquinha demanda evidencia I-30 criterios_aceite --dados criterios.json
fabriquinha demanda evidencia I-30 desenho_solucao --dados desenho.json --arquivo desenho.html
```

`criterios.json`:

```json
{ "criterios": [{ "id": "CA-1", "dado": "um projeto", "quando": "eu registro", "entao": "recebo o I-<n>" }] }
```

Declarar o Uso das sessões externas (opcional; vale até a demanda terminar, repetir a mesma sessão não duplica):

```
fabriquinha demanda uso I-30 --dados custos.json
```

`custos.json` (omita `custo` se desconhecido, nunca ponha 0):

```json
{ "sessoes": [{ "ferramenta": "claude-code", "sessao": "S1", "linhas": [{ "provedor": "anthropic", "modelo": "opus", "tokens_entrada": 1000, "tokens_saida": 200, "tokens_cache_leitura": 0, "tokens_cache_escrita": 0 }] }] }
```

4. Enviar ao Auditor; faltando evidência, o erro lista quais são:

```
fabriquinha demanda enviar I-30
```

5. Ver a demanda, com dependências, evidências (e o SHA-256 dos anexos) e se já foi enviada:

```
fabriquinha demanda ver I-30
```

Depois do envio só `fabriquinha demanda uso` aceita nova submissão; o resto está congelado.

Com a demanda em `encerrar_demanda` e o PR final ainda sem integrar, registre o problema do encerramento (`--descricao` é obrigatória e lê um arquivo ou `-`); a demanda volta a `revisar_demanda`:

```
fabriquinha demanda problema I-30 --descricao problema.md
```
