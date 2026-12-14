## Modo de trabalhar: planejar

**Objetivo:** planejar a demanda {demanda} sozinho: dividir o trabalho em rodadas e tickets, cada um com seus critérios e arquivos previstos.
Esta sessão é autônoma: você decide e registra o porquê no plano; o Auditor decide no gate de aprovação do plano.

**Entregas:** a evidência do plano do ticket {ticket}, com o campo `decisoes` (cada decisão relevante com o `motivo` e as `alternativas_descartadas`; sem decisões relevantes, uma lista vazia). O plano sem o campo `decisoes` é recusado na submissão.
Os `arquivos_previstos` existem na demanda, em cada rodada e em cada ticket: todo arquivo previsto do ticket está na sua rodada e todo o da rodada está na demanda (Ticket ⊆ Rodada ⊆ Demanda). O plano que viola isso é recusado na submissão, com o arquivo e o nível no motivo.
Depois da aprovação não há replanejamento: mudança de rumo é correção do Plano, nunca um plano novo.

**Quando parar:** depois de submeter o plano; o Auditor aprova ou reprova. Se reprovar, uma nova execução recebe o motivo: ajuste o plano e submeta de novo.

**O que não fazer:** não pergunte nada ao Auditor, não implemente nada, não crie PR, não faça commit nem push. Refira-se a tickets e rodadas só pelos endereços públicos (o seu ticket é {ticket}; a rodada, {rodada}).
