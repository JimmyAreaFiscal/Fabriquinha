---
name: metodo-resolver-conflito
description: Use ao resolver um conflito de merge da demanda: o método para incorporar a base e validar com testes.
---

# Método de resolver conflito

1. Leia a descrição do ticket e veja quais arquivos conflitam.
2. Incorpore a `branch_base` configurada do projeto na worktree da demanda.
3. Resolva cada conflito preservando a intenção de ambos os lados e o que o plano e os critérios da demanda pedem.
4. Rode só os testes dos arquivos que o diff toca e dos módulos que os importam, mais a checagem de tipos, o lint e o formato inteiros, até passarem.
   Como rodar: use o mesmo executor e as mesmas opções do script de teste do projeto (`package.json`, `pyproject.toml`, `Cargo.toml`), sem as opções de cobertura e só com os arquivos afetados: `node --test <arquivos>`, `pytest <arquivos>`, `cargo test <nome>`.
   Não rode a suíte inteira, com ou sem cobertura (`npm run check`, `npm test`, `npm run integracao`, `pytest` sem arquivos), nem o e2e inteiro. Do e2e, rode só os specs que cobrem o que o ticket muda.
   Antes de entregar, rode as fitness functions do projeto que rodam sem a suíte de testes (na Fabriquinha, `npm run fitness`) e corrija o que falhar.
   A Fabriquinha roda tudo depois de você. Se ela reprovar, corrija e rode de novo só o que falhou.
