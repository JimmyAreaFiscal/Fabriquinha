---
name: metodo-implementar
description: Use ao implementar um ticket: o método para implementar e validar com testes.
---

# Método de implementar

1. Leia o plano e o desenho, nas seções "Plano da rodada" e "Desenho aprovado" quando o prompt as traz, a descrição do ticket e os critérios que a rodada atende.
2. Implemente com testes na worktree, só nos arquivos previstos do ticket.
3. Rode só os testes dos arquivos que o diff toca e dos módulos que os importam, mais a checagem de tipos, o lint e o formato inteiros, até passarem.
   Como rodar: use o mesmo executor e as mesmas opções do script de teste do projeto (`package.json`, `pyproject.toml`, `Cargo.toml`), sem as opções de cobertura e só com os arquivos afetados: `node --test <arquivos>`, `pytest <arquivos>`, `cargo test <nome>`.
   Não rode a suíte inteira, com ou sem cobertura (`npm run check`, `npm test`, `npm run integracao`, `pytest` sem arquivos), nem o e2e inteiro. Do e2e, rode só os specs que cobrem o que o ticket muda.
   Antes de entregar, rode as fitness functions do projeto que rodam sem a suíte de testes (na Fabriquinha, `npm run fitness`) e corrija o que falhar.
   A Fabriquinha roda tudo depois de você. Se ela reprovar, corrija e rode de novo só o que falhou.
   Docker, containers e deploy de teste estão liberados para isso; não peça permissão.
   Não rode o estresse do projeto nem exercite carga: o estresse está desativado por enquanto (na Fabriquinha, não rode `npm run estresse`).
   Se a falha vier de outro ticket ou do ambiente (contêiner órfão, porta ocupada, fixture que não limpa o que criou), corrija a causa mesmo fora dos arquivos previstos do ticket, só o necessário para passar, e diga na resposta o que corrigiu e por quê.
