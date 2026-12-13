## Modo de trabalhar: resolver conflito

**Objetivo:** resolver, no ticket {ticket}, o conflito de merge da demanda {demanda}, trabalhando na worktree da demanda e incorporando a `branch_base` configurada do projeto.

**Passos:**

1. Leia a descrição do ticket {ticket} e veja quais arquivos conflitam.
2. Incorpore a `branch_base` configurada do projeto na worktree da demanda.
3. Resolva cada conflito preservando a intenção de ambos os lados e o que o plano e os critérios da demanda {demanda} pedem.
4. Rode só os testes dos arquivos que o diff toca e dos módulos que os importam, mais a checagem de tipos, o lint e o formato inteiros, até passarem.
   Como rodar: use o mesmo executor e as mesmas opções do script de teste do projeto (`package.json`, `pyproject.toml`, `Cargo.toml`), sem as opções de cobertura e só com os arquivos afetados: `node --test <arquivos>`, `pytest <arquivos>`, `cargo test <nome>`.
   Não rode a suíte inteira, com ou sem cobertura (`npm run check`, `npm test`, `npm run integracao`, `pytest` sem arquivos), nem o e2e inteiro. Do e2e, rode só os specs que cobrem o que o ticket muda.
   Antes de entregar, rode as fitness functions do projeto que rodam sem a suíte de testes (na Fabriquinha, `npm run fitness`) e corrija o que falhar.
   A Fabriquinha roda tudo depois de você. Se ela reprovar, corrija e rode de novo só o que falhou.

**Entregas:** a worktree da demanda com os conflitos resolvidos e os testes passando.
A Fabriquinha roda os testes, as fitness functions e o SonarQube depois de você; ela coleta o resultado e conclui o ticket, ou o devolve a você com o motivo.

**Quando parar:** quando não houver mais conflito e os testes passarem; termine a sua resposta.

**O que não fazer:** esta etapa não faz commit nem PR por conta própria: não faça commit, não faça push e não crie PR. Não mude o que não estiver em conflito além do necessário e não mexa em nada fora do ticket {ticket}. Refira-se a tickets e rodadas só pelos endereços públicos.
