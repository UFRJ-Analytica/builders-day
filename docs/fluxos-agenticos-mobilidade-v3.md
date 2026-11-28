# Fluxos agênticos para previsão de chegada e eventos de ônibus

Trilha Mobilidade · Builders Day Rio · Referência de comportamento dos agentes · **Versão 3**

> **O que muda nesta versão em relação à Versão 2** (decisões tomadas a partir de `fluxos-agenticos-vs-especificacao.md`)
>
> 1. **O operador humano volta**, como na especificação principal (P3): a IA de triagem sugere, uma pessoa do time decide se o evento é informado ao usuário.
> 2. **Baldeação entra no escopo** (D7 da especificação): a jornada passa a ser uma sequência de **pernas**, com até 3 km a pé, e rotas sem serviço no horário ficam de fora (P1).
> 3. **Os exemplos seguem a especificação**: origem = localização atual (placeholder), destino = endereço digitado, dentro da janela de dados (sábado, 10h às 11h10).
> 4. **O sistema guarda rotina e horários avulsos.** A recorrência deixa de ser descartada.
> 5. **Este documento é a referência forte do comportamento dos agentes.** Onde a especificação principal prevê "um agente com ferramentas", este documento prevalece, com os papéis e contratos da seção 4.
>
> Os demais pontos de `fluxos-agenticos-vs-especificacao.md` que não foram decididos continuam em aberto (seção 14).

---

## 1. Resumo executivo

- O fluxo junta quatro fontes: **intenção do usuário** (chat), **dados do usuário** (rotinas, horários avulsos e preferências guardados na plataforma), **previsão de chegada** e **eventos classificados**. Um agente cruza tudo e sugere rotas, inclusive com **uma baldeação**.
- Há **dois caminhos de saída** para o usuário. O **caminho de consulta** (fluxo "agora") responde direto, sem operador. O **caminho de alerta** (evento que vira aviso) passa por **triagem de IA e decisão do operador** antes de chegar a qualquer usuário.
- Recomendação: **Fluxo C, híbrido**. O chat configura a vigília da rota e um notificador a executa, dentro de uma máquina de estados da jornada **por perna**.
- O problema de **continuar avisando quem já embarcou** continua resolvido por **contrato de parada** e por um **guardião determinístico**. Com baldeação, o guardião passa a trabalhar **por perna**: embarcar na primeira perna silencia os avisos dela, mas não os da conexão.
- O operador reduz o risco de aviso falso, e o custo é **latência e dependência de uma pessoa**. A seção 6 define o que acontece quando não há decisão a tempo.

---

## 2. O que as pastas permitem fazer

| Pasta | Conteúdo | Papel no fluxo agêntico |
| --- | --- | --- |
| `referencias` | GTFS planejado, Anexo I, modelos de CSV de eventos e decisões | **Contrato de dados.** `modelo-eventos.csv` e `modelo-decisoes.csv` definem o que o detector e a triagem gravam. O GTFS dá rotas, pontos, pontos de baldeação e intervalos programados. |
| `exemplos` | 5 linhas (629, 557, 483, 867, 863), com GPS, pedidos, chegadas observadas e guia com comboios e buracos medidos | **Casos de teste.** Os guias servem de referência para conferir os eventos do detector. |
| `caso-adicional` | Linha 371, 8.055 registros de 28 veículos, 226 pedidos | **Demo ponta a ponta.** Pequeno o bastante para acompanhar um usuário do chat até o aviso. |
| `caso-principal` | Rede inteira em dois sábados (1,8 milhão de registros), 42.480 pedidos | **Prova de escala e nota de previsão.** O volume não cabe em uma chamada de modelo: o código calcula, o agente lê resumos. |
| `historico` | Três sábados, 3,6 milhões de registros, 222.870 chegadas observadas | **O que é normal.** Dá o tempo típico por trecho e o intervalo normal por linha. |

Limites dos dados que afetam o desenho:

- **Evento não é fato.** Os dados não trazem cancelamentos nem desvios confirmados pela SMTR. Todo evento é hipótese, com evidência e confiança.
- 22% dos registros não têm traçado válido e o `trip_id` quase nunca bate. O agente deve saber dizer "não sei" para veículos sem ligação confiável.
- Os casos principal e adicional trocaram datas e códigos de veículo. Aprenda por linha, trecho e horário.
- O GPS tem intervalo mediano de 10 s e registros atrasados. A regra de disponibilidade (`datetime` e `minuto_utc` anteriores a `feita_em`) vale também para o agente.
- **Os dados cobrem sábados, das 10h às 11h10 (Rio).** Tudo que o fluxo mostrar em demo cai nessa janela.
- Metas da Prefeitura: erro de até 2 min em 90% dos casos, alerta disponível em até 2 min e 85% de concordância entre IA e operador.

### Formato esperado do evento (referência)

Com base em `modelo-eventos.csv`: `id_evento`, `detectado_em`, `tipo`, `servico`, `id_veiculo` (quando houver), `stop_id` (quando houver), `descricao`, `evidencia`, `confianca`, `modelo_detector`. O contrato final (campos, escala de confiança e se o detector emite "evento desfeito") deve ser congelado antes da implementação.

---

## 3. Dados que o sistema guarda do usuário

O sistema guarda **três coisas**, sempre informadas pelo próprio usuário na conversa (nada vem pré-carregado):

| Dado | Exemplo | Usado por |
| --- | --- | --- |
| **Preferências** | Linhas preferidas ou evitadas, máximo de caminhada (até 3 km), canal (app, ou app e WhatsApp) | Contexto, Planejador |
| **Horários avulsos** | "Amanhã às 9h", "dia 05 às 10h30". Cada um vira uma vigília própria | Contexto, Notificador |
| **Rotinas** | "Todo sábado às 10h30, de onde estou para a Praça Tiradentes" | Contexto, Notificador |

**Regras da rotina.**

1. A rotina só é criada **com confirmação do usuário**, nunca inferida em silêncio. O sistema pode **sugerir**: "Você pediu esse trajeto 3 vezes neste horário. Quer salvar como rotina?".
2. Cada ocorrência da rotina vira uma **vigília independente**, com estado, prazo e contrato de parada próprios.
3. O usuário pode **pular** uma ocorrência ("hoje não"), **pausar** a rotina e **apagá-la**.
4. Se o usuário ignorar **três ocorrências seguidas**, o sistema pergunta uma vez se a rotina continua. Sem resposta, a rotina é pausada.
5. A rotina guarda **origem como "localização atual no momento"**, não um ponto fixo, a menos que o usuário informe um endereço de origem.

---

## 4. Elenco de agentes e contratos de comportamento

Esta seção é a **referência de comportamento** dos agentes. Cada agente tem uma função estreita. O que puder ser código puro deve ser código puro. Modelo de linguagem só entra onde há linguagem ou julgamento.

### 4.1 Papéis

| # | Agente | Entrada | Saída | Natureza |
| --- | --- | --- | --- | --- |
| 1 | **Intérprete de intenção** | Mensagem do usuário | Intenção estruturada: origem, destino (endereço), pares dia-horário, rotina ou avulso, preferências | LLM |
| 2 | **Contexto do usuário** | Intenção + preferências, rotinas e avulsos guardados | Intenção enriquecida e proposta de salvar rotina | Código + LLM leve |
| 3 | **Previsão (ETA)** | Veículo, ponto, GPS disponível | Chegada prevista com faixa e, acima de 20 min, aviso de menor precisão | Modelo / código |
| 4 | **Planejador de rotas** | Origem, destino, horários, preferências, ETAs, eventos ativos | Opções ordenadas (diretas e com **uma baldeação**, até 3 km a pé) com a justificativa | LLM com ferramentas determinísticas |
| 5 | **Correlação e relevância** | Evento aprovado + vigílias ativas | Usuários e pernas **afetados**, com o tamanho do impacto | Código |
| 6 | **Verificador de evento** | Evento + GPS e previsões mais recentes | Evento **confirmado, enfraquecido ou desfeito** e o motivo | Código + regras |
| 7 | **Triagem** | Evento verificado + contexto da linha | Confiança, recomendação (avisar ou não), texto sugerido e justificativa | LLM **diferente do detector** |
| 8 | **Operador** (humano) | Fila de eventos triados | Aceita, rejeita ou ajusta, com autor e hora | Pessoa do time |
| 9 | **Notificador** | Vigília + texto aprovado | Mensagem curta, nos canais escolhidos | Código + LLM só para redação |
| 10 | **Guardião da jornada** | Estado da jornada por perna + tentativa de envio | Permitir, suprimir ou adiar | **Código puro**, sem LLM |

> **Modelo diferente na triagem.** O detector de eventos (M2) é um modelo de classificação, e a triagem é um LLM. São modelos diferentes por construção, e cada decisão registra qual modelo triou. O mesmo modelo com outro prompt não atende ao pedido do desafio.

> **Princípio de divisão.** O agente **decide e explica**. O código **mede e garante**. O Planejador escolhe qual opção apresentar, mas quem calcula "o ônibus já passou pelo ponto do usuário" é código, com a projeção sobre o traçado de `CHEGADAS.md`.

### 4.2 Contratos de comportamento

Para cada agente: o que **sempre** faz, o que **nunca** faz e o que faz **quando falha**.

| Agente | Sempre | Nunca | Se falhar |
| --- | --- | --- | --- |
| **Intérprete** | Pede o que falta (destino, horário). Confirma o pedido antes de registrá-lo | Inventa um destino ou horário. Assume que "agora" e "amanhã" são a mesma coisa | Pergunta de novo, uma vez, e oferece exemplos |
| **Contexto** | Usa só o que o usuário já informou. Pede confirmação para salvar rotina | Cria rotina sem confirmação. Guarda dado que o usuário não informou | Segue sem contexto, tratando o pedido como avulso |
| **Previsão** | Devolve horário e faixa, e marca a precisão menor acima de 20 min | Usa registro de GPS indisponível em `feita_em`. Promete precisão que não tem | Retorna "sem previsão" explícito para veículo sem traçado |
| **Planejador** | Descarta rotas sem serviço no horário. Respeita o limite de caminhada. Cita os eventos ativos que pesaram | Mostra rota "não disponível". Passa de uma baldeação | Se não há rota viável, diz isso e sugere ajustar destino ou limite de caminhada |
| **Correlação** | Considera **perna e estado** de cada vigília | Marca como afetado quem não passa pelo trecho do evento | Na dúvida, não afeta o usuário |
| **Verificador** | Reconfere o evento com o GPS atual e registra o motivo | Confirma evento com dados mais antigos que o limite de latência definido | Marca como "não verificado" e a triagem recebe essa informação |
| **Triagem** | Dá confiança, recomendação, texto e justificativa, citando a evidência | Recomenda "avisar" sem evidência. Aprova ela mesma | Recomenda "não avisar" por padrão e sinaliza falha ao operador |
| **Operador** | Decide cada evento da fila, com registro | (humano) | Sem decisão no prazo, o evento **expira sem envio** (seção 6) |
| **Notificador** | Usa o texto aprovado e adapta só o tom e a perna do usuário | Muda o conteúdo factual do texto aprovado. Envia sem passar pelo Guardião | Reentrega uma vez. Se falhar de novo, registra e não insiste |
| **Guardião** | Confere o estado **da perna** antes de todo envio e registra o motivo de cada supressão | Chama modelo de linguagem. Libera envio na dúvida (exceto aviso de alto impacto) | Suprime e registra |

---

## 5. O papel do evento no fluxo

O evento entra como **dado**, em dois momentos distintos.

**1. Para o usuário que consulta (caminho de consulta, sem operador).** O Planejador lê os eventos **já aprovados** da linha antes de sugerir uma rota. Um buraco de intervalo na 371 faz o planejador pesar alternativas, e o texto diz "possível demora". O evento é um **fator de ranking**.

**2. Para o usuário em vigília (caminho de alerta, com operador).** O evento passa por verificação, triagem e decisão do operador. Só depois entra a correlação:

```
Evento ──► Verificador ──► Triagem (IA) ──► OPERADOR ──► Correlação ──► Guardião ──► Notificador
(M2)       (dados ainda    (sugere:        (aceita,      (quem é       (a perna      (texto
            sustentam?)     avisar? texto)  rejeita ou    afetado?)     permite?)     aprovado)
                                            ajusta)
```

Para o caminho de consulta, "evento aprovado" significa **o evento que o operador já decidiu informar**. Eventos ainda na fila não entram no ranking como fato, no máximo como "possível demora" com a confiança verificada.

### Como cada tipo de evento afeta o usuário

| Tipo de evento | Efeito no usuário | Ação típica do sistema |
| --- | --- | --- |
| **Buraco de intervalo** | Espera mais longa que o normal | Avisar com a nova faixa e oferecer alternativa |
| **Comboio** | Dois ônibus juntos, espera longa depois | Avisar **só se** houver buraco logo atrás. Comboio isolado não muda a espera |
| **Atraso** | O ônibus esperado demora mais que o normal | Atualizar a faixa de chegada. Avisar se a mudança passar de um limiar |
| **Viagem que não saiu** | O ônibus esperado pode não existir | Recomendar alternativa, com texto cuidadoso |
| **Desvio de itinerário** | Pontos podem não ser atendidos | Avisar apenas usuários cujo ponto está no trecho afetado |
| **Qualquer tipo, em rota com baldeação** | Pode comprometer a **conexão** | Avaliar o efeito na conexão (seção 8.3), não só na perna atual |

---

## 6. O operador humano

Implementado como a especificação principal descreve (P3): **uma pessoa do time decide se o evento é informado ao usuário**, e a IA de triagem **sugere**.

### 6.1 O que o operador vê e faz

A tela do operador mostra, por evento: tipo, linha, veículo e ponto, **evidência**, **confiança do detector**, **confiança verificada**, **recomendação da IA** (avisar ou não avisar), **texto sugerido**, a justificativa e quantas vigílias seriam afetadas.

| Ação | Efeito |
| --- | --- |
| **Aceitar** | Segue a recomendação da IA. Se a recomendação era avisar, o texto sugerido vai adiante. Se era não avisar, nada é enviado |
| **Ajustar** | Informa o evento com o **texto editado** pelo operador (`texto_final`) |
| **Rejeitar** | **Nada é enviado**, qualquer que fosse a recomendação |

> **Convenção proposta, a confirmar.** Os valores `aceitou`, `rejeitou` e `ajustou` do `modelo-decisoes.csv` não têm definição formal nos dados do desafio. A convenção acima é a mais segura (rejeitar sempre significa silêncio). Para enviar algo que a IA recomendou não enviar, o operador usa **Ajustar**.

### 6.2 Fila e prazo

1. **Ordem da fila:** por **impacto** (vigílias afetadas) e **urgência** (tempo até o ônibus chegar), e não por ordem de chegada.
2. **Prazo de decisão:** cada evento tem um prazo curto, ligado à sua validade. Um buraco que só importa nos próximos 10 min não pode esperar 15.
3. **Sem decisão no prazo:** o evento **expira e não é enviado**. A decisão fica registrada como "sem decisão" no registro auxiliar. Evita aviso atrasado, que é pior do que silêncio.
4. **Eventos de confiança baixa** (abaixo do limiar mínimo) **não entram na fila**: ficam só no registro. Isso protege o tempo do operador.
5. **Eventos de alto impacto** (por exemplo, vários veículos com desvio) vão **ao topo da fila** e geram destaque visual.

### 6.3 Meta de 2 minutos e meta de concordância

- **Alerta em até 2 min** é medido até o **evento chegar à fila do operador**. O tempo até o usuário depende da decisão humana e deve ser registrado separadamente.
- **Concordância de 85%** é medida entre a recomendação da IA e a decisão do operador (aceitou conta como concordância; ajustou e rejeitou contam como discordância). Os dois valores ficam no `decisoes.csv`.

### 6.4 Retratação e feedback

- Se o Verificador marca um evento já informado como **desfeito**, o sistema envia uma **retratação em texto padrão** apenas para quem ainda aguarda. O painel do operador mostra a retratação e o operador pode **interrompê-la**. A retratação não exige aprovação prévia porque só desfaz uma mensagem que o operador já aprovou.
- O botão **"Não procede"** do usuário é sinal para o operador. Se um número mínimo de usuários marca o mesmo evento, ele **volta à fila** com destaque para reavaliação, e o operador pode decidir retratar.

---

## 7. Opções de fluxo

### Fluxo A. Chatbot sob demanda (pull), sem operador

O usuário informa origem e destino e recebe os próximos ônibus, as linhas possíveis (diretas ou com baldeação) e os alertas já aprovados. É o fluxo **"agora"** da especificação.

```
Usuário ► Intérprete ► Contexto ► Planejador ◄── ETA + Eventos aprovados
                                      │
                                      ▼
                         Resposta com 1 a 3 opções (com pernas)
```

- **Bom em:** simplicidade, sem risco de notificação indevida e sem depender do operador.
- **Ruim em:** o usuário precisa lembrar de perguntar de novo.
- **Problema do embarque:** não existe, porque nada é enviado sem pedido.

### Fluxo B. Vigília proativa (push)

O usuário cadastra trajetos (avulsos ou rotina) e o sistema acompanha, avisando quando o ônibus está chegando e quando um evento aprovado afeta a rota.

```
Cadastro ► Vigília agendada ► (a cada ciclo) ETA + eventos aprovados
                                       │
                              mudança relevante?
                                       │ sim
                                       ▼
                           Guardião ► Notificador ► canais
```

- **Bom em:** valor sem esforço diário.
- **Ruim em:** maior risco de spam e do problema do embarque.

### Fluxo C. Híbrido: chat configura, notificador executa (recomendado)

O chat serve para criar, ajustar e encerrar vigílias. Quando um evento aprovado muda o cenário, o planejador recalcula e o usuário recebe uma **recomendação**, não só um alerta.

```
        ┌───────────── conversa ─────────────┐
Usuário ► Intérprete ► Contexto ► Planejador ─► cria/atualiza VIGÍLIA (por pernas)
   ▲                                              │
   │                                              ▼
   │                                   Estado da jornada (fonte única)
   │                                              ▲
   │   Evento ► Verificador ► Triagem ► OPERADOR ► Correlação
   │                                              │
   └──── canais ◄── Notificador ◄── GUARDIÃO (confere a perna)
         (respostas rápidas: "peguei", "não vou", "não procede")
```

- **Bom em:** melhor UX. A mesma conversa configura e reage. As respostas do usuário alimentam o estado e o operador.
- **Ruim em:** mais peças, e a máquina de estados por perna precisa estar certa.
- **Por que recomendamos:** é o único fluxo em que o problema do embarque tem solução estrutural, inclusive com baldeação.

### Fluxo D. Resumo do dia e rotina

Uma mensagem em horário da rotina ("Hoje também? Seu trajeto de sábado às 10h30") com o plano e os eventos já aprovados, e só então a vigília ativa na janela de saída.

- **Bom em:** previsível, baixa frequência. Agora tem base: a rotina é guardada.
- **Ruim em:** a previsão com muita antecedência é pouco precisa. A mensagem deve trazer o aviso de menor precisão (acima de 20 min) e a troca por previsão ao vivo perto do horário.

### Fluxo E. Alerta por evento, com operador

O evento classificado passa por verificação, **triagem de IA e decisão do operador**. O texto aprovado vai para **todas as vigílias afetadas**, filtradas pelo Guardião.

```
Evento ► Verificador ► Triagem (outro modelo) ► Operador ► decisoes.csv
                                                    │ avisar (aceitou ou ajustou)
                                                    ▼
                                    Correlação ► Guardião (por usuário e perna) ► Notificador
```

- **Bom em:** é o Nível 3 do desafio, com decisão humana registrada. Evita publicar desvio falso.
- **Ruim em:** latência e dependência de uma pessoa. O tratamento está na seção 6.2.

### Comparação

| Critério | A. Chat | B. Vigília | **C. Híbrido** | D. Rotina | E. Alerta |
| --- | --- | --- | --- | --- | --- |
| Valor sem esforço do usuário | Baixo | Alto | **Alto** | Médio | Alto |
| Risco de aviso indevido | Nenhum | Alto | **Controlado** | Baixo | **Baixo (operador)** |
| Usa os eventos classificados | Como filtro | Sim | **Sim** | Pouco | **Sim** |
| Depende do operador | Não | Parcial | **Parcial** | Não | **Sim** |
| Controle do usuário | Total | Baixo | **Alto** | Médio | Baixo |
| Cobre a rubrica de Fluxo Agêntico | Parcial | Parcial | **Boa** | Parcial | Boa |

**Sugestão por camadas:** A como base, C como fluxo principal e E como o motor de eventos dentro de C. B e D entram como partes de C.

---

## 8. Baldeação: a jornada em pernas

Uma rota pode ter **uma baldeação** (duas linhas), com **até 3 km a pé** no total. Rotas sem serviço no horário **ficam de fora**.

### 8.1 Estrutura

```
Jornada A ► B
  ├─ Caminhada 1: de A até o ponto de embarque da perna 1
  ├─ Perna 1: linha X, do ponto de embarque até o ponto de baldeação
  ├─ Conexão: caminhada curta entre os pontos de baldeação, se houver
  └─ Perna 2: linha Y, do ponto de baldeação até o ponto próximo de B
```

Rota **direta** é o caso de uma perna só. O Planejador compara rotas diretas e com baldeação e mostra o custo da baldeação (tempo de espera esperado na conexão e risco).

### 8.2 Estados

Cada **perna** tem seu ciclo, e a **jornada** tem um estado agregado.

```
Perna:   AGUARDANDO ─► ONIBUS_PROXIMO ─► EMBARCADO ─► CONCLUIDA
              │               │
              │               └──► PERDEU ──► (volta a AGUARDANDO no próximo ônibus)
              └──► CANCELADA / EXPIRADA
```

| Estado da jornada | Significado |
| --- | --- |
| PLANEJADA | Cadastrada, ainda fora da janela de acompanhamento |
| EM_ACOMPANHAMENTO | Alguma perna está AGUARDANDO, ONIBUS_PROXIMO ou PERDEU |
| EM_VIAGEM | Uma perna está EMBARCADA |
| CONCLUIDA | Última perna concluída (destino alcançado) |
| CANCELADA / EXPIRADA | Usuário parou ou o prazo passou |

| Estado da perna | Pode enviar? | Mensagem permitida |
| --- | --- | --- |
| AGUARDANDO | Sim | Previsões, eventos aprovados, alternativas |
| ONIBUS_PROXIMO | Sim | "Está chegando" e mudanças que afetem a decisão |
| PERDEU | Sim, uma vez | "Passou. O próximo vem em X" |
| EMBARCADO | **Não, para a própria perna** | Só o **aviso de desembarque** e avisos sobre a **conexão** (seção 8.3) |
| CONCLUIDA, CANCELADA, EXPIRADA | **Não** | Nenhuma |

### 8.3 Regras específicas de baldeação

1. **`Peguei` vale para uma perna.** A resposta encerra os avisos da perna atual, **não da jornada**. O sistema sabe qual é a perna ativa e confirma: "Peguei o 371. Aviso quando for hora de descer em [ponto de baldeação]."
2. **Conexão em risco.** Estando na perna 1, o sistema compara a chegada ao ponto de baldeação (mais a caminhada da conexão) com a chegada prevista do ônibus da perna 2. Se a folga ficar abaixo de um limiar, avisa. Esse é o **único aviso permitido durante a perna 1**, além do desembarque.
3. **Evento na perna 2 enquanto o usuário está na perna 1.** A Correlação considera a perna 2 como afetada. O Guardião deixa passar a mensagem **se** ela mudar a decisão (por exemplo, "desça em outro ponto" ou "a conexão pode falhar"). Eventos que só afetam a perna 1 ficam barrados.
4. **Conexão perdida.** O ônibus da perna 2 passou antes de o usuário chegar: a perna 2 vai para PERDEU, e o Planejador **replaneja a partir do ponto de baldeação**, com o limite de caminhada restante.
5. **Destino alcançado** significa a perna 2 CONCLUIDA (ou a única perna, em rota direta).
6. **Comboio e baldeação.** Se o usuário embarca em um ônibus de comboio na perna 1, os avisos do outro ônibus da mesma linha na perna 1 são descartados, mas a perna 2 continua monitorada.

---

## 9. Barreiras antes e depois do operador

Com o operador de volta, as barreiras automáticas deixam de **substituí-lo** e passam a **proteger o tempo dele** e a **conter o erro depois dele**.

### Antes do operador (reduzem a fila)

| # | Barreira | O que faz |
| --- | --- | --- |
| 1 | **Limiar mínimo de confiança por tipo** | Eventos abaixo do mínimo não entram na fila. Exemplo inicial: buraco e atraso a partir de 0,6, desvio e viagem que não saiu a partir de 0,8. **Valores sem calibração**, a definir com `exemplos` e `historico` |
| 2 | **Verificação contra o GPS atual** | O Verificador descarta o que os dados já desmentem |
| 3 | **Corroboração** | Para os tipos de maior custo, exige segundo sinal (mais de um veículo, ou a previsão também piorando) |
| 4 | **Deduplicação de eventos** | Evita que atraso e buraco do mesmo fato virem duas decisões do operador |

### Depois do operador (contêm o erro)

| # | Barreira | O que faz |
| --- | --- | --- |
| 5 | **Relevância por usuário e perna** | Só envia a quem o evento afeta |
| 6 | **Guardião** | Confere estado da perna, prazo, validade, duplicidade e pedido de parada |
| 7 | **Limite de frequência** | Máximo de mensagens por hora e por vigília |
| 8 | **Redação proporcional à confiança** | O texto afirma o que mede quando a confiança é alta e usa "possível" quando é média. O operador pode ajustar |
| 9 | **Retratação** | Corrige quem ainda aguarda (seção 6.4) |
| 10 | **Feedback do usuário** | `Não procede` devolve o evento à fila |
| 11 | **Registro de cada decisão** | Toda decisão, inclusive "não avisar" e "sem decisão", fica gravada |

### Escalonamento do texto pela confiança

| Confiança verificada | Como o texto soa | Destino |
| --- | --- | --- |
| Alta (> 0,8) e corroborada | Afirma o que mede: "intervalo de 18 min, o normal é 7" | Fila do operador, prioridade normal |
| Média (0,6 a 0,8) | Usa "possível" e o número medido | Fila do operador |
| Baixa (< 0,6) | **Não vai para o usuário nem para a fila** | Só no registro |

---

## 10. O problema: como não avisar quem já embarcou

A raiz é que **o sistema não sabe com certeza em que ponto da jornada o usuário está**. A solução é montar camadas de evidência sobre um **estado único da jornada, por perna**, e fazer o envio depender dele.

### 10.1 Camadas de evidência para detectar o embarque

Da mais certa à mais barata. Use várias ao mesmo tempo.

| # | Camada | Como funciona | Certeza | Custo para o usuário |
| --- | --- | --- | --- | --- |
| 1 | **Confirmação explícita** | O usuário toca em `Peguei` (com a perna) ou escreve "já embarquei" | Máxima | Um toque |
| 2 | **O ônibus notificado passou pelo ponto** | Mesmo cálculo de `CHEGADAS.md`: o veículo ultrapassou a posição do ponto no traçado. O aviso "está chegando" **fica inválido** | Alta (vem dos dados) | Nenhum |
| 3 | **Distância do usuário ao ponto** | Se o usuário não consegue mais chegar ao ponto antes do ônibus, a perna vai para PERDEU antes de o ônibus passar | Média | Nenhum (usa a localização atual) |
| 4 | **Localização que acompanha o veículo** | Inferência de embarque, só com localização real | Alta | Exige opt-in e localização real |
| 5 | **Janela de validade (TTL)** | Cada aviso nasce com validade = limite superior do ETA + folga | Média | Nenhum |
| 6 | **Silêncio após o ETA** | Passado o ETA e sem resposta, para os avisos do mesmo ônibus e pergunta uma única vez "Conseguiu embarcar?" | Média | Uma pergunta |
| 7 | **Prazo total da vigília** | Expira no horário combinado ou no horário esperado de chegada ao destino | Garantia final | Nenhum |

A camada 2 é a que mais merece investimento: usa os dados que o time já tem e **não depende do usuário**. A camada 4 depende de localização real, e a especificação define a origem como localização atual **placeholder**, então ela fica como evolução.

### 10.2 Como os agentes aplicam isso

**Regra 1. Estado como fonte única da verdade.** Nenhum agente guarda memória própria sobre o usuário. Todos leem e escrevem o mesmo registro da jornada (estado de cada perna, ônibus acompanhado, última mensagem, validade). O Notificador escreve em um estado compartilhado, e as respostas rápidas funcionam em qualquer canal, atualizando o mesmo estado.

**Regra 2. Guardião antes de todo envio.**

```
Notificador propõe mensagem
        │
        ▼
GUARDIÃO confere, nesta ordem:
  1. O estado da PERNA permite envio? (ou é aviso de conexão ou desembarque?)
  2. A vigília ainda está dentro do prazo?
  3. O ônibus citado ainda não passou pelo ponto do usuário?
  4. A mensagem ainda está dentro da validade (TTL)?
  5. O evento citado ainda é válido? (o Verificador não o desfez)
  6. O evento foi aprovado pelo operador, e o texto é o aprovado?
  7. Já enviei algo parecido recentemente? (deduplicação e intervalo mínimo)
  8. O usuário pediu para parar?
        │
   todas ok ──► envia          qualquer falha ──► suprime e registra o motivo
```

Na dúvida, **suprime**. A exceção são avisos de **alto impacto** (linha interrompida), que podem ser enviados mesmo com estado incerto, com texto neutro ("Se ainda estiver no ponto, ..."), desde que aprovados pelo operador.

**Regra 3. Contrato de parada em toda vigília.** Ao criar a vigília, o sistema grava as condições de parada de **cada perna** e da **jornada**: embarque confirmado ou inferido, ônibus passou, prazo final, pedido do usuário e destino alcançado. O código recusa vigília sem prazo.

### 10.3 Casos difíceis

| Situação | Conduta |
| --- | --- |
| O usuário embarcou e **não** respondeu | Camadas 2, 5 e 6 encerram os avisos do ônibus. Uma pergunta única, sem insistir |
| O ônibus passou **sem parar** ou lotado | Perna em PERDEU. Uma mensagem com o próximo ônibus e opção de parar |
| Evento chega **depois** do embarque | O Guardião suprime. Se for de alto impacto e afetar a viagem em curso (ou a conexão), passa com texto neutro |
| Evento atinge **muitos** usuários ao mesmo tempo | O Guardião roda **por usuário e por perna** |
| Dois ônibus em comboio, o usuário pega o primeiro | `Peguei` encerra os avisos **daquela perna**, e o aviso do segundo é descartado |
| Usuário muda de ideia ("vou de 483") | A perna volta a AGUARDANDO com o novo ônibus. O anterior sai do acompanhamento |
| Conexão perdida | Perna 2 em PERDEU e replanejamento a partir do ponto de baldeação (8.3) |
| Rotina com ocorrência ignorada três vezes seguidas | Pergunta uma vez se a rotina continua. Sem resposta, pausa (seção 3) |
| Evento aprovado e depois **desfeito** | Retratação só para quem ainda aguarda a perna afetada |

### 10.4 Modo viagem (opcional, sob consentimento)

Após o embarque, o usuário pode **escolher** receber pouco: "desça no ponto X em cerca de 6 min" e avisos de desvio que afetem o trajeto. Padrão desligado. Com baldeação, o aviso de desembarque no ponto de troca é o mais útil.

---

## 11. Jornada do usuário (UX)

### 11.1 Princípios

1. **Uma mensagem, uma ação.** No máximo duas respostas rápidas por notificação.
2. **Mostre a incerteza.** "Chega entre 4 e 7 min" é mais honesto que "5 min". Acima de 20 min, avise que a precisão é menor.
3. **Dê saída em toda mensagem.** Sempre há um jeito de dizer "já peguei", "não vou mais", "não procede" ou "parar".
4. **Silêncio é um recurso.** Se nada mudou, não mande nada.
5. **Mostre o horário simulado** quando a demo rodar sobre arquivos. A janela de dados é sábado, 10h às 11h10.

### 11.2 Conversa de configuração (fluxo "agora")

Segue a especificação: **origem = localização atual (placeholder)** e **destino = endereço digitado**.

```
[10:32 simulado · sábado]
Usuário: Quero ir para a Praça Tiradentes
Bot:     Entendi. Saindo de onde você está agora (localização de teste) para Praça Tiradentes.
         Vou procurar ônibus a partir do ponto mais próximo. Isso mesmo?
         [Sim]  [Mudar destino]
Usuário: Sim
Bot:     Encontrei 2 opções:
         1. Direto: linha 371, ponto Albano. Próximo ônibus entre 4 e 7 min.
         2. Com 1 baldeação (ilustrativa): linha 483 e depois outra linha, 6 min a pé no total.
         Quer que eu acompanhe a opção 1 e te avise?
         [Acompanhar]  [Só a previsão agora]
Usuário: Acompanhar
Bot:     Combinado. Acompanho até as 11:10 e paro quando você embarcar.
         Para parar antes, é só responder "parar".
```

O contrato de parada é combinado com o usuário desde o início.

### 11.3 Conversa com horário marcado e rotina

```
[10:35 simulado · sábado]
Usuário: Amanhã às 10h30 também preciso ir para a Praça Tiradentes
Bot:     Anotei amanhã às 10h30. Hoje tenho só uma estimativa (acima de 20 min de antecedência
         a precisão é menor) e troco pela previsão ao vivo perto do horário.
         Você pediu esse trajeto neste horário 3 vezes. Quer salvar como rotina de sábado?
         [Salvar rotina]  [Só amanhã]
```

Na semana seguinte, 20 minutos antes do horário:

```
Bot: Bom dia. Hoje é sábado: seu trajeto das 10h30 para a Praça Tiradentes.
     [Acompanhar]  [Hoje não]  [Pausar rotina]
```

### 11.4 Mensagens durante a vigília

| Situação | Mensagem | Respostas rápidas |
| --- | --- | --- |
| Ônibus chegando | "O 371 está a 3 pontos de você, chega entre 4 e 6 min." | `Peguei` · `Não vou` |
| Buraco de intervalo (aprovado) | "Possível demora na 371: o intervalo está acima do normal. Há outro ônibus a caminho, entre 9 e 12 min." | `OK` · `Ver alternativas` · `Não procede` |
| Alternativa melhor | "O 483 passa em 5 min e chega perto do seu destino. A 371 deve demorar mais." | `Vou de 483` · `Ficar na 371` |
| Ônibus passou | "O 371 passou pelo seu ponto agora. O próximo vem entre 8 e 11 min." | `Esperar` · `Parar` |
| Conexão em risco | "A conexão no ponto [T] está apertada: o seu ônibus chega 1 min antes do seguinte." | `OK` · `Ver alternativas` |
| Hora de descer | "Desça no ponto [T] em cerca de 3 min. O próximo ônibus da linha seguinte vem em 6 min." | `OK` |
| Retratação | "Atualização: o intervalo da 371 voltou ao normal. Próximo ônibus em 5 min." | `OK` |
| Encerramento | "Parei de acompanhar. Se precisar, é só chamar." | nenhuma |

---

## 12. Registro de decisões

### 12.1 `decisoes.csv` no formato original

O arquivo de entrega usa o formato de `referencias/modelo-decisoes.csv`, **sem alterar colunas**:

`id_evento, avaliado_em, modelo_triagem, confianca_triagem, recomendacao, texto_sugerido, justificativa, decisao_humana, operador, decidido_em, texto_final`

### 12.2 Registro auxiliar (separado)

Dados que o formato original não comporta ficam em outra tabela ou arquivo:

| Campo | Conteúdo |
| --- | --- |
| `id_evento` | Chave para o `decisoes.csv` |
| `confianca_detector` e `confianca_verificada` | Antes e depois da checagem contra o GPS atual |
| `entrou_na_fila_em` e `decidido_em` | Para medir a latência do operador |
| `situacao` | `decidido`, `expirou_sem_decisao` ou `fora_da_fila_confianca_baixa` |
| `usuarios_alcancados` e `usuarios_suprimidos` | Quantos receberam e quantos o Guardião barrou, com o motivo por usuário e perna |
| `feedback_usuarios` | Contagem de `Não procede` e `Foi útil` |
| `retratado_em` | Hora da retratação, se houve |

Métricas sugeridas: **concordância IA × operador** (meta de 85%), **latência do operador**, **taxa de expiração sem decisão**, **taxa de retratação**, **taxa de "não procede"** e **taxa de supressão do Guardião**.

---

## 13. Divisão entre código e agente com dados volumosos

O caso principal tem 1,8 milhão de registros e o README avisa que não cabe em uma chamada de modelo.

| Camada | O que faz | Quem faz |
| --- | --- | --- |
| Limpeza e junção | Remove duplicados e relógios errados, liga GPS ao GTFS por `shape_id` | Código |
| Posição ao longo do traçado | Projeta cada veículo no traçado e acompanha o avanço | Código |
| Previsão | Estima a chegada com faixa a partir do histórico por trecho e horário | Modelo |
| Busca de rotas | Pontos próximos, linhas, uma baldeação, limite de caminhada | Código (GTFS) |
| Eventos | Classificação por modelo | Detector (M2) |
| Verificação e correlação | Reconfere o evento e liga a usuários e pernas | Código |
| Triagem | Lê o resumo do evento e sugere | LLM |
| Decisão de aviso | Aceita, rejeita ou ajusta | Operador |
| Redação e escolha de opções | Texto ao usuário e ranking de opções | LLM com ferramentas |
| Conferência de envio | Guardião | Código |

O agente nunca lê o GPS bruto. Lê o **resumo** e pode pedir mais evidência por ferramenta (por exemplo, "passagens deste ponto na última hora").

---

## 14. Exemplo das camadas de fluxos

Os exemplos usam a **linha 371** (Praça Seca → Praça Tiradentes), o **caso adicional** e a janela de dados (**sábado, 10h às 11h10, horário simulado**). Origem = localização atual (placeholder). Destino = endereço digitado. Os números de GPS, os veículos e os eventos são **inventados**, e a linha 483 e o ponto de baldeação são **ilustrativos**, não conferidos contra o GTFS.

### Camada A: consulta sob demanda (a base)

```
[10:32 simulado]
Usuário: Quero ir para a Praça Tiradentes
Bot:     Saindo de onde você está agora, o ponto mais próximo é o Albano.
         O próximo 371 chega entre 4 e 7 min.
         Atenção: há um possível intervalo longo depois dele (cerca de 25 min até o seguinte).
         [Acompanhar]  [Ver alternativas]
```

Por trás disso:
1. O **Intérprete** extrai o destino (endereço) e pares dia-horário ("agora").
2. O **Planejador** acha o ponto mais próximo de A e as linhas até perto de B.
3. A **Previsão** devolve o veículo SA-00412 a 4 a 7 min.
4. Há um evento de buraco **ainda na fila do operador**, com confiança verificada de 0,78. Por isso o texto diz "possível" e não afirma.
5. O botão "Ver alternativas" aparece por causa do evento.

A camada A já entrega previsão, rota (inclusive com baldeação) e uso de evento. É a demo mínima se o resto não ficar pronto.

### Camada C: o fluxo principal

O usuário toca em "Acompanhar" e a camada A vira uma **vigília**. O sistema grava:

| Campo | Valor |
| --- | --- |
| Jornada | Origem (localização atual) → Praça Tiradentes |
| Perna 1 | Linha 371, ponto Albano → perto de Praça Tiradentes |
| Estado da perna 1 | AGUARDANDO |
| Ônibus acompanhado | SA-00412 |
| Prazo | 11:10 |
| Condições de parada | embarque, ônibus passou, prazo, "parar", destino alcançado |

### Camada E: evento entra, operador decide, usuário recebe

**Evento recebido às 10:56:**
`buraco · linha 371 · ponto Albano · confiança 0,78 · "intervalo de 31 min, mediana da última hora 9 min"`

**Passo 1, Verificador.** Reconfere com o GPS até 10:56. O intervalo continua aberto e o SA-01877, que fecharia o buraco, ainda está a 8 pontos. Evento **confirmado**. Confiança verificada: 0,82.

**Passo 2, Triagem (IA, modelo diferente do detector).** Recomenda **avisar**, com texto sugerido: "Depois do próximo 371, o seguinte só deve passar em cerca de 25 min." Justificativa: "Intervalo é mais de 3 vezes a mediana e há veículo a caminho com posição recente."

**Passo 3, Operador.** Vê o evento, a evidência e o texto na tela. **Ajusta** o texto ("Depois do próximo 371 (chega em até 6 min), o seguinte só deve passar em cerca de 25 min. Se puder, não perca este.") e confirma às 10:57. O registro fica no `decisoes.csv` com `decisao_humana = ajustou`.

**Passo 4, Correlação.** Vigílias que usam a 371 no Albano: Ana, Bruno e Carla.

**Passo 5, Guardião.**

| Usuário | Situação | Resultado |
| --- | --- | --- |
| **Ana** | Perna 1 AGUARDANDO, o SA-00412 chega em 5 min, mas o seguinte só em 25 min | **Recebe** |
| **Bruno** | AGUARDANDO, mas o ônibus dele é o SA-01877, que chega depois do buraco | **Não afetado**, nada é enviado |
| **Carla** | Tocou em `Peguei` às 10:54, perna 1 EMBARCADA | **Guardião barra** |

**Mensagem que a Ana recebe:**

```
[10:57 simulado]
Bot: Atenção: depois do próximo 371 (chega em até 6 min), o seguinte
     só deve passar em cerca de 25 min. Se puder, não perca este.
     [Peguei]  [Ver alternativas]  [Não procede]
```

**Registro auxiliar:**

```
id_evento: ev-0001
confianca_detector: 0,78 → verificada: 0,82
entrou_na_fila_em: 10:56:20   decidido_em: 10:57:05
situacao: decidido
usuarios_alcancados: 1 (Ana)
usuarios_suprimidos: 2
   Bruno: não afetado
   Carla: perna EMBARCADA
```

### Quando o operador não decide a tempo

Um segundo evento, de comboio isolado, entra na fila às 10:58 com prazo de decisão curto e o operador não responde. Às 11:03 ele **expira**: nada é enviado a ninguém, e o registro auxiliar mostra `situacao: expirou_sem_decisao`.

### Retratação

Às 11:04 o SA-01877 acelera e o buraco fecha. O Verificador marca o evento como **desfeito**.

| Usuário | Estado agora | O que acontece |
| --- | --- | --- |
| Ana | Ainda AGUARDANDO (perdeu o primeiro ônibus) | Recebe a retratação padrão: "Atualização: o intervalo da 371 voltou ao normal. Próximo ônibus em 5 min." O operador vê no painel e pode interromper |
| Carla | Perna EMBARCADA | **Nada.** O Guardião suprime |

### Baldeação (ilustrativa)

Outro usuário, o Diego, escolheu a opção com baldeação: linha 371 até um ponto de troca e depois a linha 483.

```
[10:40 simulado]
Bot: Você está na 371. Aviso quando for hora de descer no ponto de troca.
```

| Momento | Estado | O que acontece |
| --- | --- | --- |
| 10:41 | Perna 1 EMBARCADA | Diego toca em `Peguei` (perna 1). Avisos da perna 1 param |
| 10:49 | Perna 1 ainda EMBARCADA | Evento aprovado de atraso na 483 afeta a **perna 2**. O Guardião deixa passar: "A conexão pode falhar: a próxima 483 atrasou. Desça no ponto de troca e vou te dizer o próximo ônibus." |
| 10:52 | Perna 1 → CONCLUIDA, perna 2 AGUARDANDO | "Desça agora. O próximo 483 vem entre 4 e 6 min." |
| 10:58 | Perna 2 EMBARCADA | Fim dos avisos de espera. Só o aviso de desembarque |

Se o 483 tivesse passado antes de o Diego chegar ao ponto de troca, a **perna 2 iria para PERDEU** e o Planejador replanejaria a partir dali, respeitando o limite de caminhada restante.

### Vigília parando sozinha (o problema do embarque)

**Caso 1, com confirmação.** A Ana toca em `Peguei` às 11:01. A perna 1 vai para EMBARCADA e, em rota direta, a jornada vai para EM_VIAGEM. Qualquer evento novo da 371 é barrado.

**Caso 2, sem resposta.** O Bruno espera o SA-01877, mas não toca em nada. Às 11:06 o dado mostra que esse veículo **passou pelo ponto dele**, e o aviso de "está chegando" fica inválido.

```
[11:09 simulado, 3 min depois do ETA]
Bot: Conseguiu embarcar no 371?
     [Sim]  [Não, ainda espero]
```

- Se ele ignorar a pergunta, o sistema **não insiste**. Os avisos daquele ônibus param e a vigília expira no prazo.
- Se tocar em "Não, ainda espero", a perna vai para PERDEU e ele recebe o próximo ônibus uma vez.

### Rotina e horário avulso dentro de C

**Rotina.** O sistema guarda "todo sábado às 10h30". A cada sábado, cria a vigília do dia e pergunta antes de acompanhar (seção 11.3). Se o usuário ignora três sábados seguidos, a rotina é pausada depois de uma pergunta.

**Horário avulso.** "Amanhã às 10h30" vira uma vigília própria, que começa com a **estimativa** e passa para a previsão ao vivo perto do horário.

### Resumo de como as camadas se encaixam

| Camada | Papel | No exemplo |
| --- | --- | --- |
| A | Responde à pergunta, já com rotas e eventos | "Quero ir para a Praça Tiradentes" |
| D | Abre a vigília com o contexto da rotina | "Hoje é sábado: seu trajeto das 10h30" |
| B | Mantém o acompanhamento ativo | Vigília até as 11:10 |
| E | Transforma evento em aviso, com triagem e operador | Evento do buraco: Ana avisada, Bruno ignorado, Carla barrada |
| C | Liga tudo e dá controle ao usuário, por perna | `Peguei`, `Não procede`, conexão em risco |

Se algo precisar ser cortado por tempo, o que cai primeiro é D (a rotina), depois B. A, C e o Guardião formam o mínimo para a demo funcionar.

---

## 15. Riscos e perguntas em aberto

### Riscos

| # | Ponto | Observação |
| --- | --- | --- |
| 1 | **Gargalo no operador** | Uma pessoa decidindo pode não dar vazão. A fila ordenada, o prazo e a expiração sem envio limitam o dano |
| 2 | **Latência até o usuário** | A meta de 2 min vale até a fila do operador. O tempo total depende da decisão humana |
| 3 | **Convenção de aceitar, rejeitar e ajustar** | Proposta na seção 6.1. Precisa ser confirmada |
| 4 | **Qualidade do detector desconhecida** | Não há eventos com gabarito. Medir contra os guias dos `exemplos` e o `historico` |
| 5 | **Estados por perna aumentam a complexidade** | Cobrir primeiro o caso de uma perna e adicionar a baldeação em seguida |
| 6 | **Baldeação depende do GTFS** | Pontos de troca, caminhada entre pontos e viagens com serviço no horário vêm do GTFS. Verificar a viabilidade da busca de rotas |
| 7 | **Rotina com dados só de sábado** | O modelo e a demo cobrem sábados de manhã. Rotinas em outros dias funcionam, mas com previsão menos confiável |
| 8 | **Localização é placeholder** | Camadas 3 e 4 de detecção de embarque dependem de uma localização simulada ou real |
| 9 | **Suprimir demais** | O Guardião fail-closed pode esconder aviso útil. Acompanhar a taxa de supressão |
| 10 | **Privacidade** | Estado da jornada, endereço e rotinas são dados pessoais. Guardar só o necessário e apagar ao encerrar ou quando o usuário pedir |

### Itens ainda em aberto (da comparação com a especificação)

Estes pontos de `fluxos-agenticos-vs-especificacao.md` **não foram decididos** e continuam como proposta:

1. O detector de eventos é o próprio M2? Congelar o contrato do evento.
2. Definição de atraso: adotar a da especificação (intervalo real maior que o programado) e tratar a sobreposição com buraco.
3. Tipos de evento enviados ao usuário no início (só atraso, buraco e comboio?).
4. Regra de envio por distância do usuário ao ponto.
5. Faixa de previsão como saída do M1 e o aviso para mais de 20 min.
6. Estimativa para horário marcado e a troca por previsão ao vivo.
7. Detecção de passagem do ônibus em tempo real (versão incremental de `CHEGADAS.md`).
8. Agendador do ciclo das vigílias.
9. Interface do operador e o frontend: botões, painel de suprimidas, relógio simulado.
10. Latência do modelo com raciocínio ligado (D12) nas etapas de triagem e redação.

### Decisões que dependem do time

1. Adotar o **Fluxo C** como principal, com A e E como partes dele? (recomendado)
2. O Guardião será 100% código, sem LLM? (recomendado)
3. Confirmar a convenção de **aceitar, ajustar e rejeitar** (6.1).
4. Qual o **prazo de decisão** do operador por tipo de evento?
5. Quais os **limiares de confiança por tipo de evento**?
6. Qual a **janela padrão de vigília** (sugestão: começa 20 min antes da saída e termina 30 min depois do horário esperado)?
7. A retratação automática fica sem aprovação prévia do operador, como proposto?
8. O modo viagem entra na demo?
