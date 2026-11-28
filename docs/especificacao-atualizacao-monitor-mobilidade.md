# Especificação de atualização · Monitor Inteligente da Mobilidade

Nov 28, 2026 · Atualização da `Especificação do sistema · Monitor Inteligente da Mobilidade.md`

## Propósito

Este documento descreve **o que muda na especificação atual** (a "Spec") para incorporar o fluxo agêntico definido em `fluxos-agenticos-mobilidade-v3.md` (o "Fluxos v3"). O objetivo da atualização é **melhorar o fluxo agêntico** do sistema.

**Relação entre os documentos.**

| Documento | Papel |
| --- | --- |
| Spec atual | Base do projeto: objetivo, módulos M1 a M4, regras do desafio, dados, decisões D1 a D15 e P1 a P3 |
| Fluxos v3 | **Referência forte** de como os agentes se comportam. Onde a Spec e o Fluxos v3 divergem sobre comportamento de agentes, **o Fluxos v3 prevalece** |
| Este documento | Lista as mudanças a aplicar na Spec, com requisitos novos e critérios de aceite |
| `fluxos-agenticos-vs-especificacao.md` | Origem das divergências tratadas aqui |

**Estado de cada mudança.**

- **[Decidido]**: decisão já tomada pelo responsável pelo documento de fluxos.
- **[Proposta]**: consequência necessária ou melhoria sugerida que ainda precisa de confirmação.

---

## 1. Resumo das mudanças

| # | Tema | Spec atual | Atualização | Estado |
| --- | --- | --- | --- | --- |
| 1 | Operador humano | P3: operador humano decide, IA de triagem sugere. D11 diz "outro agente de IA" | **Mantém P3.** Corrige D11 para ficar igual a P3. Define fila, prazo, ações e registro do operador (M6) | [Decidido] |
| 2 | Baldeação | "Fora do escopo" no início, mas D7 inclui | **Dentro do escopo**, com uma baldeação, até 3 km a pé, rotas sem serviço ficam de fora. Jornada em **pernas** (M3 e M5) | [Decidido] |
| 3 | Exemplos de fluxo | — | Exemplos seguem a Spec: A = localização atual (placeholder), B = endereço digitado, janela de sábado 10h às 11h10 | [Decidido] |
| 4 | Rotina e horários avulsos | D8: só datas avulsas, sem recorrência | **Altera D8.** O sistema guarda rotinas e horários avulsos. D4 continua valendo: tudo é informado pelo usuário na plataforma | [Decidido] |
| 5 | Comportamento dos agentes | "Um agente com ferramentas" (D12 e Componentes) | **Substitui** por um elenco de agentes com contratos de comportamento. O Fluxos v3 passa a ser a referência | [Decidido] |
| 6 | Parar de avisar quem já embarcou | Não existe | **Novo requisito** (M5): máquina de estados por perna, contrato de parada e Guardião | [Proposta, decorre de 5] |
| 7 | Envio proativo e vigília | M4 só responde | **Novo módulo M5** de acompanhamento e notificação | [Proposta, decorre de 5] |
| 8 | Prioridade e ordem de corte | D15 | **Revisada** para refletir M5 e M6 | [Proposta] |
| 9 | Itens em aberto da comparação | — | Seção 9 desta atualização | [Proposta] |

---

## 2. Escopo atualizado

**Objetivo (sem mudança de fundo).** O sistema avisa o passageiro quando passam os próximos ônibus que o levam de A a B, no horário que ele escolheu, e alerta sobre eventos na linha que afetam a viagem. Atende a trilha Prefeitura do Builders Day Rio (Desafio 10, SMTR).

**Dentro do escopo (alterações em negrito).**

- Previsão de chegada, detecção de eventos, recomendação A → B e agente conversacional (M1 a M4).
- **Rotas com uma baldeação, até 3 km a pé.**
- **Acompanhamento da jornada por perna, com aviso por iniciativa do sistema** (M5).
- **Triagem de IA e decisão de operador humano sobre os eventos que viram aviso** (M6).
- **Rotinas e horários avulsos guardados na plataforma.**
- Canal: app e, opcionalmente, WhatsApp simulado.

**Fora do escopo (alterações em negrito).**

- Integração real com a API oficial do WhatsApp.
- **Mais de uma baldeação.**
- **Rotas "não disponíveis" (P1 mantida).**
- Filtro por tipo de ônibus (D3 mantida).

> **Correção de texto na Spec.** A frase "Fora do escopo desta entrega ... rotas com baldeação" deve ser removida. Ela contradiz D7.

---

## 3. Fluxo do usuário atualizado

### 3.1 O que o usuário informa

| Item | Spec atual | Atualização |
| --- | --- | --- |
| Ponto A | Localização atual (placeholder, D6) | Sem mudança |
| Ponto B | Endereço digitado, geocodificado (D6) | Sem mudança |
| Pares dia-horário | Agora ou horário marcado, **datas avulsas** (D8) | **Avulsos e rotinas** (ver 3.2) |
| Preferências | Linha e outras | Linhas preferidas ou evitadas, máximo de caminhada (até 3 km), canal |
| Quando enviar a mensagem | "Com base na distância do usuário ao ponto" | Mantém, e passa a ser regra explícita do M5 (RF5.7) |

### 3.2 Rotinas e horários avulsos (altera D8)

- Um **horário avulso** ("amanhã às 10h30") vira uma vigília própria.
- Uma **rotina** ("todo sábado às 10h30") gera uma vigília a cada ocorrência.
- A rotina só é criada **com confirmação do usuário**. O sistema pode sugeri-la depois de repetições.
- O usuário pode **pular uma ocorrência, pausar e apagar** a rotina.
- Três ocorrências ignoradas seguidas levam a uma pergunta única e, sem resposta, à pausa da rotina.
- **D4 continua válida.** Nada vem pré-carregado, tudo é informado na conversa.

> **Observação sobre os dados.** Os dados de treino e demo cobrem **sábados**. Rotinas em outros dias são aceitas, e a previsão nelas depende da generalização prevista em D2.

### 3.3 Saída para o usuário

O usuário recebe os próximos ônibus no ponto mais próximo de A, as linhas possíveis (**diretas ou com uma baldeação**) e os alertas **aprovados** da rota. Quando há um horário marcado, vê primeiro uma **estimativa** (D1), que é trocada pela previsão ao vivo perto do horário.

---

## 4. Requisitos funcionais: mudanças por módulo

### M1. Modelo preditivo de chegada

Sem mudança de fundo. Acréscimos:

- **RF1.7 [Proposta]** Além do horário previsto, devolver uma **faixa** de chegada (por exemplo, quantis do erro medidos no `historico`, por distância no tempo). A nota de previsão continua usando o horário único.
- **RF1.8 [Proposta]** Acima de 20 min de horizonte, marcar a previsão com **aviso de menor precisão** (D14), em toda saída ao usuário.
- **RF1.9 [Proposta]** Fornecer uma função de **"o veículo já passou pelo ponto?"** em tempo real, sobre o GPS recente, com a mesma lógica de projeção de `CHEGADAS.md`. A versão atual do cálculo é um lote sobre arquivos.

### M2. Detector de eventos

- **RF2.5 [Proposta]** Congelar o **contrato de saída do evento**: `id_evento`, `detectado_em`, `tipo`, `servico`, `id_veiculo` (quando houver), `stop_id` (quando houver), `descricao`, `evidencia`, `confianca`, `modelo_detector`, e uma indicação de **evento desfeito** quando o evento deixar de valer.
- **RF2.6 [Proposta]** Adotar a definição de **atraso** de D10 e P2 (intervalo real maior que o programado em `frequencies.txt`) e definir como evitar **dois eventos para o mesmo fato** (atraso e buraco na mesma linha, ponto e janela de tempo).
- **RF2.7 [Proposta]** Os tipos **desvio** e **viagem que não saiu** continuam sem definição de verificação. Só devem chegar ao usuário quando houver critério (ver seção 9).
- **RF2.8** A meta de **alerta em até 2 min** passa a ser medida até o evento **entrar na fila do operador** (RF6.7). O tempo total até o usuário depende da decisão humana e é registrado à parte.

### M3. Recomendação de viagem A → B (altera RF3.1 a RF3.4)

- **RF3.1 (alterado) [Decidido]** Encontrar o ponto mais próximo de A e as linhas que passam nele e seguem até um ponto próximo de B, **diretamente ou com uma baldeação**, pelo GTFS.
- **RF3.5 (novo) [Decidido]** O **total de caminhada** da rota (de A até o primeiro ponto, entre os pontos de baldeação e do último ponto até B) não pode passar de **3 km**. O limite pode ser reduzido por preferência do usuário.
- **RF3.6 (novo) [Decidido]** **Descartar opções sem serviço no horário** (P1). Não mostrar rotas não disponíveis.
- **RF3.7 (novo) [Decidido]** Representar cada rota como uma **sequência de pernas**: caminhada, perna 1, conexão e perna 2, com horário previsto de cada uma (M1).
- **RF3.8 (novo) [Proposta]** Para rotas com baldeação, calcular a **folga da conexão** (chegada prevista ao ponto de troca mais a caminhada, contra a chegada prevista do ônibus da perna 2) e exibi-la como risco.
- **RF3.9 (novo) [Proposta]** Quando um evento aprovado afeta uma perna, o ranking deve considerá-lo, citando-o na justificativa.
- **RF3.3 (alterado)** O ranking considera preferências e eventos **aprovados pelo operador**. Eventos ainda na fila só entram como "possível demora" e nunca como fato.

### M4. Agente conversacional (substitui o texto de "agente de IA com ferramentas") [Decidido]

O M4 passa a ser o **elenco de agentes** do Fluxos v3, seção 4. O comportamento de cada agente segue o **contrato** daquele documento (o que sempre faz, o que nunca faz e o que faz se falhar).

- **RF4.1 (alterado)** O **Intérprete** conversa em português para colher destino, pares dia-horário (avulso ou rotina) e preferências, e **confirma o pedido antes de registrá-lo**.
- **RF4.2 (alterado)** O **Planejador** responde com os próximos ônibus, as linhas possíveis (com pernas) e os alertas aprovados, chamando M1, M2 e M3 como ferramentas.
- **RF4.3 (alterado)** O **Notificador** entrega a mesma informação pelo app e, se o usuário quiser, pelo WhatsApp simulado, **a partir de um estado compartilhado**. As respostas rápidas funcionam nos dois canais e atualizam o mesmo estado.
- **RF4.4 (alterado)** O **Contexto** guarda preferências, horários avulsos e rotinas, **sempre informados pelo usuário**, e pede confirmação antes de salvar uma rotina.
- **RF4.5 (novo)** A conversa deve oferecer, em toda mensagem de acompanhamento, uma saída: `Peguei`, `Não vou`, `Não procede` ou `Parar`, conforme o caso.
- **RF4.6 (novo) [Proposta]** Ferramentas adicionais do agente: **registrar embarque** (com a perna), **consultar estado da jornada**, **listar próximos ônibus de uma linha**, **criar, pausar e apagar rotina**, **cancelar acompanhamento**. A lista da Spec (buscar ponto, listar linhas, prever chegada, listar eventos, salvar preferência) continua valendo.
- **RF4.7 (novo) [Proposta]** O modelo de linguagem de D12 continua sendo o padrão dos papéis de conversa. A **triagem** deve usar um modelo **diferente do detector**, e cada decisão registra qual foi usado. A configuração do modelo por papel deve ser possível, para tratar a latência do raciocínio ligado nas etapas críticas.

### M5. Acompanhamento da jornada e notificação (novo módulo) [Proposta, decorre da decisão 5]

Cada módulo usa a saída do anterior. O M5 usa M1, M2, M3 e M6.

- **RF5.1** Criar uma **vigília** a partir de um pedido confirmado (avulso ou ocorrência de rotina), com o **estado de cada perna** e da jornada.
- **RF5.2** Manter a **máquina de estados por perna**: AGUARDANDO, ONIBUS_PROXIMO, PERDEU, EMBARCADO, CONCLUIDA, CANCELADA e EXPIRADA. A jornada tem os estados PLANEJADA, EM_ACOMPANHAMENTO, EM_VIAGEM, CONCLUIDA, CANCELADA e EXPIRADA.
- **RF5.3** Gravar o **contrato de parada** de cada vigília (embarque confirmado ou inferido, ônibus passou, prazo final, pedido do usuário e destino alcançado). O sistema **recusa vigília sem prazo**.
- **RF5.4** O **Guardião** (código, sem modelo de linguagem) confere, antes de **todo envio**: estado da perna, prazo, passagem do ônibus pelo ponto, validade da mensagem, validade do evento, aprovação do operador, deduplicação e pedido de parada. **Qualquer falha suprime o envio e registra o motivo.**
- **RF5.5** **Parar de avisar quem já embarcou.** O envio sobre uma perna **EMBARCADA** é suprimido, com duas exceções: o aviso de **desembarque** e o aviso de **conexão em risco**. Em rota com baldeação, `Peguei` vale para **uma perna**, e a outra perna continua acompanhada.
- **RF5.6** Detectar o embarque por camadas: confirmação do usuário, passagem do ônibus pelo ponto (RF1.9), distância do usuário ao ponto, validade do aviso, silêncio após o horário previsto (com **uma única pergunta**) e prazo da vigília.
- **RF5.7** Considerar a **distância do usuário ao ponto** para decidir **quando** enviar o aviso: enviar quando a chegada do ônibus menos o tempo do usuário até o ponto chegar a uma folga definida. Se o usuário não consegue mais chegar a tempo, a perna vai para PERDEU antes de o ônibus passar. A distância vem da localização atual (placeholder, D6), que pode ser informada ou simulada.
- **RF5.8** Tratar **conexão perdida**: se o ônibus da perna 2 passa antes de o usuário chegar, a perna 2 vai para PERDEU e o Planejador **replaneja a partir do ponto de baldeação**, respeitando o limite de caminhada restante.
- **RF5.9** **Retratação.** Se um evento já informado é desfeito, enviar uma retratação em texto padrão **apenas a quem ainda aguarda a perna afetada**. O painel do operador mostra a retratação e permite interrompê-la.
- **RF5.10** **Limite de frequência** por vigília e por hora, e intervalo mínimo entre mensagens do mesmo tipo.
- **RF5.11** Gerar **ocorrências de rotina**: criar a vigília do dia, perguntar antes de acompanhar, respeitar "hoje não" e pausar após três ocorrências ignoradas seguidas.
- **RF5.12** Tratar o **horário marcado** (D1): mostrar a estimativa e **trocá-la pela previsão ao vivo** perto do horário, com o aviso de D14 quando o horizonte passar de 20 min.
- **RF5.13** Executar um **ciclo periódico** que reavalia as vigílias ativas (previsão, passagem do ônibus, eventos aprovados, prazos).

### M6. Triagem e operador (novo módulo, implementa P3) [Decidido]

- **RF6.1** O **Verificador** reconfere cada evento com o GPS e as previsões mais recentes e o marca como **confirmado, enfraquecido ou desfeito**, registrando o motivo.
- **RF6.2** A **Triagem** (IA, **modelo diferente do detector**) dá a **confiança**, a **recomendação** (avisar ou não avisar), o **texto sugerido** e a **justificativa**, citando a evidência. Em falha, recomenda "não avisar" e sinaliza ao operador.
- **RF6.3** O **operador**, uma pessoa do time, **aceita, rejeita ou ajusta** cada evento na fila. A decisão grava autor e hora.
- **RF6.4** Convenção das ações **[Proposta, a confirmar]**: **aceitar** segue a recomendação da IA; **ajustar** informa o evento com o texto editado (`texto_final`); **rejeitar** não envia nada, qualquer que fosse a recomendação.
- **RF6.5** A **fila do operador** é ordenada por impacto (vigílias afetadas) e urgência (tempo até o ônibus chegar). Eventos de alto impacto vão ao topo, com destaque.
- **RF6.6** Cada evento tem um **prazo de decisão**. **Sem decisão no prazo, o evento expira e nada é enviado**, e a situação fica registrada.
- **RF6.7** Eventos com confiança abaixo do **limiar mínimo por tipo** não entram na fila e ficam só no registro. Os limiares iniciais (buraco e atraso a partir de 0,6, desvio e viagem que não saiu a partir de 0,8) são **sem calibração** e devem ser definidos com os `exemplos` e o `historico`.
- **RF6.8** O botão **"Não procede"** do usuário é um sinal para o operador. Um número mínimo de marcações no mesmo evento o **devolve à fila** para reavaliação.
- **RF6.9** Medir a **concordância IA × operador** (meta da Prefeitura: 85%). Aceitar conta como concordância, ajustar e rejeitar contam como discordância.
- **RF6.10** Gerar o `decisoes.csv` **no formato de `referencias/modelo-decisoes.csv`, sem alterar colunas**. Os dados adicionais ficam em registro auxiliar (seção 5.3).

---

## 5. Dados e arquitetura: mudanças

### 5.1 Componentes

| Componente | Spec atual | Atualização |
| --- | --- | --- |
| Backend Python | Carga do GTFS, modelo de chegada, detector, recomendação, API HTTP | **Acrescentar:** busca de rotas com baldeação, máquina de estados da jornada, Guardião, Verificador, fila de eventos e ciclo periódico de vigílias |
| Agente de IA | Modelo de linguagem com ferramentas | **Elenco de agentes** do Fluxos v3. Ferramentas ampliadas (RF4.6) |
| Frontend | Interface web que simula o WhatsApp | **Acrescentar:** botões de resposta rápida, **relógio simulado visível**, **tela do operador** (fila, detalhe, aceitar, ajustar, rejeitar) e **painel de mensagens suprimidas** |
| Armazenamento | Pedidos, horários marcados e preferências | **Acrescentar:** rotinas, vigílias, estado por perna, fila e decisões de eventos, feedback dos usuários e registro das supressões |
| Deploy público | A definir (D13) | Sem mudança. O código precisa de instruções de execução claras, inclusive para a tela do operador |

### 5.2 Fontes de dados

Sem mudança nas fontes. Acréscimos de uso:

- `referencias/gtfs_schedule.zip`: também fornece **pontos de baldeação**, **distâncias entre pontos** e **viagens com serviço no horário** para a busca de rotas.
- `exemplos/` e `historico/`: também servem para **calibrar os limiares** de confiança e para conferir os eventos do detector.
- **Janela dos dados:** sábados, das 10h às 11h10 (Rio). Toda demonstração e todo exemplo ficam dentro dela.

### 5.3 Registro de decisões

| Arquivo | Conteúdo |
| --- | --- |
| `decisoes.csv` (entrega) | Formato original de `referencias/modelo-decisoes.csv`: `id_evento, avaliado_em, modelo_triagem, confianca_triagem, recomendacao, texto_sugerido, justificativa, decisao_humana, operador, decidido_em, texto_final` |
| Registro auxiliar | `id_evento`, `confianca_detector`, `confianca_verificada`, `entrou_na_fila_em`, `decidido_em`, `situacao` (`decidido`, `expirou_sem_decisao`, `fora_da_fila_confianca_baixa`), `usuarios_alcancados`, `usuarios_suprimidos` (com motivo por usuário e perna), `feedback_usuarios`, `retratado_em` |
| `eventos.csv` (entrega) | Formato de `referencias/modelo-eventos.csv`. `id_veiculo` e `stop_id` podem ficar vazios, como no modelo |

---

## 6. Revisão das decisões da Spec

| Decisão | Efeito da atualização |
| --- | --- |
| D1. Horário marcado | **Mantém.** Detalhada em RF5.12 |
| D2. Demo fora da janela do treino | **Mantém.** Vale também para rotinas em outros dias |
| D3. Tipo do ônibus | **Mantém** |
| D4. Dados do usuário | **Mantém**, com acréscimo: rotinas também são informadas na plataforma, com confirmação |
| D5. Interface web | **Amplia:** botões, relógio simulado, tela do operador e painel de suprimidas |
| D6. Entrada de A e B | **Mantém.** A = localização atual (placeholder), B = endereço digitado |
| D7. Rotas | **Mantém**, com baldeação e até 3 km a pé. O trecho "mostrar também rotas não disponíveis" **é removido** (P1 prevalece) |
| D8. Vários pares dia-horário | **Altera:** de "datas avulsas, sem recorrência" para "avulsos e rotinas" |
| D9. WhatsApp | **Mantém:** só simulado |
| D10. Atraso | **Mantém** e detalha em RF2.6 |
| D11. Operador da triagem | **Corrige:** operador é **humano** (pessoa do time), igual a P3. A IA de triagem sugere |
| D12. Modelo de IA | **Mantém** como padrão dos papéis de conversa. A triagem usa modelo diferente do detector. Configuração por papel (RF4.7) |
| D13. Deploy | **Mantém** |
| D14. Horizonte | **Mantém** e detalha em RF1.8 |
| D15. Prioridade | **Revisada** na seção 7 |
| P1. Rota não disponível | **Mantém** (descartar) |
| P2. Atraso por frequência | **Mantém** |
| P3. Operador humano | **Mantém.** Detalhada em M6 |

---

## 7. Prioridade e ordem de corte (revisão de D15) [Proposta]

A Spec atual dá prioridade a **M1 + M3 + M4 com o fluxo "agora"**, deixando horário marcado e outros eventos como bônus. A atualização acrescenta M5 e M6. Ordem proposta:

| Ordem | Entrega | Justificativa |
| --- | --- | --- |
| 1 | M1 + M3 (rota **direta**) + M4 com o fluxo "agora" | Mínimo da Spec. Já demonstra previsão, rota e agente |
| 2 | **Baldeação** em M3 (RF3.5 a RF3.8) | Decidida no escopo. Depende só de M1 e do GTFS |
| 3 | **M5 básico:** vigília, estados, `Peguei`, Guardião e parada por passagem do ônibus | Resolve o problema do embarque. Sem M2, usa só "ônibus chegando" |
| 4 | **M2 + M6:** eventos, Verificador, Triagem e operador | Cumpre o Nível 3 e o fluxo de alerta |
| 5 | Aviso por **distância do usuário ao ponto** (RF5.7), retratação e feedback | Refinamento do M5 |
| 6 | **Rotinas** (RF5.11) e **horário marcado** (RF5.12) | Bônus, como na Spec atual |
| 7 | Modo viagem, localização real | Evolução |

**O que cai primeiro se faltar tempo:** 7, depois 6, depois 5. Os itens 1 a 4 formam a entrega mínima do fluxo agêntico atualizado.

---

## 8. Critérios de aceite

| # | Critério |
| --- | --- |
| CA1 | Dado A (localização atual) e B (endereço), o sistema devolve opções **diretas e com uma baldeação**, sem passar de 3 km a pé e **sem opções sem serviço no horário** |
| CA2 | Cada opção mostra suas **pernas**, a previsão de cada uma e, nas baldeações, a **folga da conexão** |
| CA3 | Um evento só chega ao usuário **depois de decisão do operador**, e a decisão aparece em `decisoes.csv` **no formato original** |
| CA4 | A triagem usa um **modelo diferente do detector**, e o modelo usado aparece em cada linha |
| CA5 | Evento sem decisão no prazo **não é enviado** e fica registrado como expirado |
| CA6 | Depois de `Peguei`, **nenhum aviso de espera** da mesma perna é enviado. O painel mostra a mensagem suprimida e o motivo |
| CA7 | Em baldeação, `Peguei` na perna 1 **não silencia** o aviso de conexão em risco nem o de desembarque |
| CA8 | Se o ônibus acompanhado passa pelo ponto do usuário, o aviso "está chegando" **deixa de ser enviado** mesmo sem resposta do usuário |
| CA9 | Se o usuário não responde após o horário previsto, recebe **uma única pergunta** e depois nada |
| CA10 | Evento desfeito gera **retratação** só para quem ainda aguarda a perna afetada |
| CA11 | O usuário consegue **criar, pular, pausar e apagar** uma rotina, e o sistema só cria rotina **com confirmação** |
| CA12 | Toda mensagem de acompanhamento traz uma **saída** para o usuário |
| CA13 | Todos os exemplos e a demo ficam **dentro da janela de dados** (sábado, 10h às 11h10), com o **relógio simulado visível** |
| CA14 | A concordância IA × operador é calculada e exibida |

---

## 9. Itens em aberto [Proposta]

Estes pontos vêm de `fluxos-agenticos-vs-especificacao.md` e **não foram decididos**. Cada um tem uma sugestão, mas precisa de confirmação.

| # | Ponto | Sugestão |
| --- | --- | --- |
| 1 | O detector de eventos é o próprio M2? | Sim. Congelar o contrato do evento (RF2.5) antes de construir Verificador e retratação |
| 2 | Definição de atraso e sobreposição com buraco | Usar P2 e deduplicar por linha, ponto e janela (RF2.6) |
| 3 | Tipos de evento enviados ao usuário no início | Começar com atraso, buraco e comboio. Desvio e viagem que não saiu ficam sem envio até haver critério de verificação |
| 4 | Faixa de previsão | Incluir no M1 (RF1.7) |
| 5 | Latência da cadeia de alerta com raciocínio ligado (D12) | Permitir desligar o raciocínio nas etapas críticas (RF4.7) |
| 6 | Convenção de aceitar, ajustar e rejeitar | Adotar a de RF6.4 e confirmar com quem avalia o desafio |
| 7 | Prazo de decisão do operador por tipo de evento | Definir valores curtos, ligados à validade do evento |
| 8 | Limiares de confiança por tipo | Calibrar com `exemplos` e `historico` (RF6.7) |
| 9 | Retratação sem aprovação prévia | Manter automática, com o operador podendo interromper (RF5.9) |
| 10 | Agendador do ciclo de vigílias | Incluir como parte do backend (RF5.13) |
| 11 | Privacidade e retenção | Guardar só o necessário e apagar ao encerrar a vigília ou a pedido do usuário. Definir o prazo de guarda das rotinas |
| 12 | Falhas de serviços (geocodificação, OpenRouter, GPS sem dados) | Mensagem clara ao usuário e registro, nunca falha silenciosa |

---

## 10. Riscos

| # | Risco | Mitigação |
| --- | --- | --- |
| 1 | Escopo maior que o tempo disponível | Seguir a ordem da seção 7 e cortar de baixo para cima |
| 2 | **Gargalo no operador** | Fila ordenada, prazo de decisão e expiração sem envio |
| 3 | Busca de rotas com baldeação pode ser pesada ou imprecisa | Começar por rotas diretas, depois uma baldeação. Limitar candidatos por distância |
| 4 | Estados por perna aumentam a complexidade | Implementar uma perna primeiro e estender |
| 5 | Qualidade do detector sem gabarito | Conferir contra os guias dos `exemplos` e o `historico` |
| 6 | Latência com raciocínio ligado | Configuração por papel (RF4.7) |
| 7 | Localização é placeholder | Tratar a localização como valor informado ou simulado. Detecção por localização real fica como evolução |
| 8 | Dados só de sábado | Avisar a menor precisão fora da janela (D2 e D14) |
| 9 | Dados pessoais (endereço, rotinas, localização) | Guardar o mínimo, apagar a pedido e ao fim da vigília |
