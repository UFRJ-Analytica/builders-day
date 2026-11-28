# Fluxos agênticos para previsão de chegada e eventos de ônibus

Trilha Mobilidade · Builders Day Rio · Documento de opções de arquitetura de agentes e de UX · **Versão 2**

> **Premissas desta versão**
> 1. **Não há operador humano** na dinâmica do sistema. Toda decisão de avisar ou não avisar é automática.
> 2. Os **eventos já chegam prontos**, produzidos por um modelo de classificação externo (atraso, viagem que não saiu, desvio, comboio, buraco de intervalo). Os agentes consomem esses dados, não os geram.
> 3. O canal é um clone de WhatsApp. Detalhes técnicos de implementação ficam de fora.
>
> Base: pastas `exemplos`, `caso-principal`, `caso-adicional`, `historico` e `referencias`, e os documentos que as acompanham.

---

## 1. Resumo executivo

- O fluxo junta quatro fontes: **intenção do usuário** (chat), **dados do usuário** (perfil e trajetos), **previsão de chegada** e **eventos classificados**. Um agente cruza tudo e sugere rotas e ônibus.
- Sem operador, a segurança vem de **barreiras automáticas**: limiares de confiança, verificação do evento contra o GPS mais recente, redação proporcional à incerteza, limite de frequência e **retratação** quando um evento se desfaz. O usuário final passa a ser a fonte de feedback.
- Recomendação: **Fluxo C, híbrido**. O chat configura a "vigília" da rota e um notificador proativo a executa, sempre dentro de uma máquina de estados da jornada.
- O problema de **continuar avisando quem já embarcou** não se resolve com um agente mais esperto. Resolve-se com **contrato de parada** e um **guardião determinístico** que confere o estado da jornada antes de cada envio (seção 7).
- Consequência para o desafio: o Nível 3 do README pede um operador que aceita, rejeita ou ajusta. Esta versão **não cumpre esse item**. O registro das decisões automáticas (seção 9) preserva a trilha de auditoria, mas a concordância com humano não poderá ser medida.

---

## 2. O que as pastas permitem fazer

| Pasta | Conteúdo | Papel no fluxo agêntico |
| --- | --- | --- |
| `referencias` | GTFS planejado, Anexo I, modelos de CSV de eventos e decisões | **Contrato de dados.** `modelo-eventos.csv` é a referência do formato que o classificador entrega (tipo, linha, veículo, ponto, evidência, confiança). O GTFS dá rotas, pontos e intervalos programados. |
| `exemplos` | 5 linhas (629, 557, 483, 867, 863), cada uma com GPS, pedidos, chegadas observadas e guia com comboios e buracos medidos | **Casos de teste.** Os guias servem de referência para checar se os eventos do classificador coincidem com o que o GPS mostra. |
| `caso-adicional` | Linha 371, 8.055 registros de 28 veículos, 226 pedidos | **Demo ponta a ponta.** Pequeno o bastante para acompanhar um usuário fictício do chat até a notificação. |
| `caso-principal` | Rede inteira em dois sábados (1,8 milhão de registros), 42.480 pedidos | **Prova de escala e nota de previsão.** O volume não cabe em uma chamada de modelo: o código calcula, o agente lê resumos. |
| `historico` | Três sábados, 3,6 milhões de registros, 222.870 chegadas observadas | **O que é normal.** Dá o tempo típico por trecho e horário e o intervalo normal por linha, útil para dimensionar a incerteza da previsão e conferir eventos. |

Limites dos dados que afetam o desenho:

- **Evento não é fato.** Os dados não trazem cancelamentos nem desvios confirmados pela SMTR. Mesmo vindo de um classificador, o evento tem confiança menor que 1 e é tratado como **hipótese**.
- 22% dos registros não têm traçado válido e o `trip_id` quase nunca bate. O agente deve saber dizer "não sei" para veículos sem ligação confiável.
- Casos principal e adicional trocaram datas e códigos de veículo. Aprenda por linha, trecho e horário, não por veículo.
- O GPS tem intervalo mediano de 10 s e registros atrasados. A regra de disponibilidade (`datetime` e `minuto_utc` anteriores a `feita_em`) vale também para o agente.
- Metas da Prefeitura: erro de até 2 min em 90% dos casos e alerta em até 2 min. A linha de base fica entre 26% e 47%, e a regra de bolso (1,3 min por ponto) faz 46% no caso principal.

### Formato esperado do evento (referência)

Com base em `modelo-eventos.csv`, cada evento chega com: `id_evento`, `detectado_em`, `tipo`, `servico`, `id_veiculo` (quando houver), `stop_id` (quando houver), `descricao`, `evidencia`, `confianca`. O documento assume esse formato. Se o classificador entregar mais campos (por exemplo, duração estimada ou probabilidade por classe), eles entram na avaliação de relevância.

---

## 3. Elenco de agentes

Cada agente tem uma função estreita. O que puder ser código puro deve ser código puro. Modelo de linguagem só entra onde há linguagem ou julgamento.

| # | Agente | Entrada | Saída | Natureza |
| --- | --- | --- | --- | --- |
| 1 | **Intérprete de intenção** | Mensagem do usuário ("saio de Irajá para a Saens Peña às 8h") | Intenção estruturada: origem, destino, horário, preferências, recorrência | LLM |
| 2 | **Contexto do usuário** | Intenção + perfil (casa, trabalho, trajetos, horários, linhas habituais) | Intenção enriquecida e trajetos candidatos | Código + LLM leve |
| 3 | **Previsão (ETA)** | Veículo, ponto, GPS disponível | Chegada prevista com faixa (por exemplo 4 a 7 min) | Modelo / código |
| 4 | **Correlação de eventos** | Evento classificado + vigílias ativas | Lista de usuários e trajetos **afetados** por cada evento, com o tamanho do impacto | Código |
| 5 | **Verificador de evento** | Evento + GPS e previsões mais recentes | Evento **confirmado, enfraquecido ou desfeito** pelos dados atuais, e o motivo | Código + regras |
| 6 | **Avaliador de relevância** | Evento verificado + situação da vigília | Decisão automática: avisar, adiar ou ignorar, com texto sugerido e justificativa | LLM (distinto do classificador) + limiares |
| 7 | **Planejador de rotas** | Trajetos candidatos + ETAs + eventos verificados | Opções ordenadas (ônibus A em 4 min, B em 9 min com menos risco) e a justificativa | LLM com ferramentas determinísticas |
| 8 | **Notificador** | Vigília + decisão de avisar | Mensagem curta no WhatsApp | Código + LLM só para redação |
| 9 | **Guardião da jornada** | Estado da jornada + tentativa de envio | Permitir, suprimir ou adiar | **Código puro**, sem LLM |

Dois agentes são **novos em relação à versão anterior** e existem justamente porque não há operador: o **Verificador de evento** (5) e o **Avaliador de relevância** (6). Juntos ocupam o lugar que o humano ocuparia.

> **Por que o avaliador deve ser um modelo diferente do classificador.** O mesmo princípio do README para a triagem vale aqui. Um modelo que revisa a própria saída tende a concordar com ela. Se o time usar um LLM no avaliador, ele é diferente do classificador por construção. Registre em cada decisão qual foi usado.

### Princípio de divisão entre código e agente

O agente **decide e explica**. O código **mede e garante**. Exemplo: o planejador escolhe qual opção apresentar, mas quem calcula "o ônibus já passou pelo ponto do usuário" é código, com a mesma lógica de projeção sobre o traçado de `CHEGADAS.md`.

---

## 4. O papel do evento no fluxo

O evento entra como **dado**, em dois momentos distintos.

**1. Para o usuário que está planejando (fluxo de consulta).** O planejador lê os eventos ativos da linha antes de sugerir uma rota. Um buraco de intervalo ou atraso na 371 faz o planejador pesar alternativas. Aqui o evento é um **fator de ranking**, e o texto diz "possível demora".

**2. Para o usuário em vigília (fluxo proativo).** O evento dispara a correlação: quem tem trajeto afetado? A cadeia é a mesma, do evento ao aviso:

```
Evento classificado ──► Correlação ──► Verificador ──► Avaliador ──► Guardião ──► Notificador
 (modelo externo)       (quem é        (os dados       (vale        (o usuário    (texto curto)
                         afetado?)      ainda          avisar?)      ainda está
                                        sustentam?)                  esperando?)
```

### Como cada tipo de evento afeta o usuário

| Tipo de evento | Efeito no usuário | Ação típica do sistema |
| --- | --- | --- |
| **Buraco de intervalo** | Espera mais longa que o normal | Avisar com a nova faixa e oferecer alternativa |
| **Comboio** | Dois ônibus juntos, espera longa depois | Avisar **só se** houver buraco logo atrás. Comboio isolado não muda a espera |
| **Atraso** | O ônibus esperado chega depois do previsto | Atualizar a faixa de chegada. Avisar se a mudança passar de um limiar (por exemplo, 3 min) |
| **Viagem que não saiu** | O ônibus esperado pode não existir | Recomendar alternativa. Texto cuidadoso, pois é a hipótese de maior custo se errada |
| **Desvio de itinerário** | Pontos podem não ser atendidos | Avisar apenas usuários cujo ponto está no trecho afetado |

---

## 5. Opções de fluxo

### Fluxo A. Chatbot sob demanda (pull)

O usuário pergunta e o sistema responde, já considerando eventos ativos. Nada é enviado por iniciativa do sistema.

```
Usuário ► Intérprete ► Contexto ► Planejador ◄── ETA + Eventos verificados
                                      │
                                      ▼
                             Resposta com 1 a 3 opções
```

- **Bom em:** simplicidade e zero risco de notificação indevida.
- **Ruim em:** o usuário precisa lembrar de perguntar de novo. Não aproveita o evento em tempo real.
- **Problema do embarque:** não existe, porque nada é enviado sem pedido.

### Fluxo B. Vigília proativa (push)

O usuário cadastra trajetos e horários uma vez. O sistema acompanha e avisa quando algo muda ou quando o ônibus está chegando.

```
Cadastro ► Vigília agendada ► (a cada ciclo) ETA + eventos correlacionados
                                       │
                              mudança relevante?
                                       │ sim
                                       ▼
                           Avaliador ► Guardião ► Notificador ► WhatsApp
```

- **Bom em:** valor sem esforço diário.
- **Ruim em:** sem conversa, o usuário não ajusta nada. Maior risco de spam e do problema do embarque.

### Fluxo C. Híbrido: chat configura, notificador executa (recomendado)

O chat serve para criar, ajustar e encerrar vigílias. Quando um evento verificado muda o cenário, o planejador recalcula e o usuário recebe uma **recomendação**, não só um alerta.

```
        ┌───────────── conversa ─────────────┐
Usuário ► Intérprete ► Contexto ► Planejador ─► cria/atualiza VIGÍLIA
   ▲                                              │
   │                                              ▼
   │                                   Estado da jornada (fonte única)
   │                                              ▲
   │   Evento ► Correlação ► Verificador ► Avaliador
   │                                              │
   └──── WhatsApp ◄── Notificador ◄── GUARDIÃO (confere estado)
         (respostas rápidas: "peguei", "não vou", "não procede")
```

- **Bom em:** melhor UX. A mesma conversa vale para configurar e reagir. As respostas do usuário alimentam o estado e funcionam como o **feedback que o operador daria**.
- **Ruim em:** mais peças, e a máquina de estados precisa estar certa.
- **Por que recomendamos:** é o único fluxo em que o problema do embarque tem solução estrutural.

### Fluxo D. Resumo do dia e planejamento (rotina)

Uma mensagem em horário fixo ("07h10: seu trajeto de hoje") com o plano e os eventos já conhecidos, e só então a vigília ativa na janela de saída.

- **Bom em:** previsível, baixa frequência de mensagens.
- **Ruim em:** a previsão com 1 ou 2 horas de antecedência é pouco precisa. Funciona melhor como porta de entrada do Fluxo C.

### Fluxo E. Alerta automático por evento (broadcast sem humano)

Substitui o antigo fluxo "com operador". O evento classificado passa por verificação e avaliação automáticas, e o texto vai para **todas as vigílias afetadas**.

```
Evento ► Verificador ► Avaliador (outro modelo) ► Guardião (por usuário) ► Notificador
                              │
                              └─► registro da decisão (auditável)
```

- **Bom em:** reação rápida (a meta é alerta em até 2 min) e sem gargalo humano.
- **Ruim em:** **o custo do erro é maior**. Um desvio falso chega a muitos usuários de uma vez. É o fluxo que mais depende das barreiras da seção 6.

### Comparação

| Critério | A. Chat | B. Vigília | **C. Híbrido** | D. Resumo | E. Automático |
| --- | --- | --- | --- | --- | --- |
| Valor sem esforço do usuário | Baixo | Alto | **Alto** | Médio | Alto |
| Risco de aviso indevido | Nenhum | Alto | **Controlado** | Baixo | **Alto sem barreiras** |
| Usa os eventos classificados | Como filtro | Sim | **Sim** | Pouco | **Sim** |
| Controle do usuário | Total | Baixo | **Alto** | Médio | Baixo |
| Esforço em 6,5 h | Baixo | Médio | **Médio-alto** | Baixo | Médio |
| Cobre a rubrica de Fluxo Agêntico | Parcial | Parcial | **Boa** | Parcial | Boa |

**Sugestão por camadas:** A como base (já demonstra previsão e eventos), C como fluxo principal e E como o motor de eventos dentro de C. B e D entram como partes de C.

---

## 6. Substituindo o operador: barreiras automáticas

Sem humano, a pergunta "esse alerta merece ser enviado?" precisa de resposta em camadas. Nenhuma é perfeita, juntas reduzem o erro.

| # | Barreira | O que faz | Substitui no operador |
| --- | --- | --- | --- |
| 1 | **Limiar de confiança por tipo** | Cada tipo tem um mínimo para chegar ao usuário. Exemplo: buraco e atraso a partir de 0,6. Desvio e viagem que não saiu a partir de 0,8, por custarem mais se errados | Triagem de "vale ou não vale" |
| 2 | **Verificação contra o GPS atual** | O Verificador reconfere o evento com os últimos registros disponíveis. Um buraco detectado há 3 min que já fechou é descartado | Olhar o painel antes de aprovar |
| 3 | **Corroboração** | Para os tipos de maior custo, exige segundo sinal: mais de um veículo, ou a previsão de chegada também piorando | Segunda opinião |
| 4 | **Relevância para o usuário** | Só envia se o evento muda algo para ele (mudança de espera acima de um limiar, ponto afetado, alternativa melhor existe) | Julgamento de "importa para o público?" |
| 5 | **Redação proporcional à confiança** | Texto afirma o que mede quando a confiança é alta, usa "possível" quando média, e a confiança baixa **não vira mensagem** | Ajuste do texto |
| 6 | **Limite de frequência** | Máximo de mensagens por hora e por vigília, e intervalo mínimo entre mensagens do mesmo tipo | Contenção de volume |
| 7 | **Retratação automática** | Se um evento avisado é desfeito pelos dados, o sistema envia uma correção curta ("o intervalo normalizou") ou, se o usuário já saiu do ponto, não envia nada | Correção posterior |
| 8 | **Feedback do usuário** | Botão `Não procede` na mensagem. Se vários usuários marcam o mesmo evento, o limiar daquele tipo sobe e o evento é retratado | Aceitar, rejeitar ou ajustar |
| 9 | **Registro de cada decisão** | Toda decisão (incluindo as de **não** avisar) fica gravada com o evento, a justificativa e o modelo usado | Trilha de auditoria |

### Escalonamento do texto pela confiança

| Confiança do evento (após verificação) | Como o texto soa | Destino |
| --- | --- | --- |
| Alta (> 0,8) e corroborada | Afirma o que mede: "intervalo de 18 min, o normal é 7" | Usuários afetados |
| Média (0,6 a 0,8) | Usa "possível" e o número medido | Usuários afetados, com a barreira 4 mais rígida |
| Baixa (< 0,6) | **Não vai para o usuário** | Fica só no registro |

### Efeito no custo do erro

Sem operador, **erros chegam ao usuário sem filtro humano**. Por isso, o sistema deve **errar para o lado do silêncio** nos eventos de maior custo e **errar para o lado do aviso** só nos de baixo custo e alta urgência. A tabela de limiares da barreira 1 deve ser decisão consciente do time e documentada.

---

## 7. O problema: como não avisar quem já embarcou

A raiz é que **o sistema não sabe com certeza em que ponto da jornada o usuário está**. A solução é montar camadas de evidência sobre um **estado único da jornada** e fazer o envio depender dele. Esta seção segue válida sem operador, e ganha peso porque o fluxo de evento (E) pode atingir muitos usuários ao mesmo tempo.

### 7.1 Máquina de estados da jornada

```
PLANEJADA ─► AGUARDANDO ─► ONIBUS_PROXIMO ─► EMBARCADO ─► CONCLUIDA
                │                 │
                │                 ├──► PERDEU ──► (volta a AGUARDANDO com o próximo ônibus)
                │
                └─────────────────┴──► CANCELADA / EXPIRADA
```

| Estado | Pode enviar? | Tipo de mensagem permitida |
| --- | --- | --- |
| PLANEJADA | Não | Só a confirmação do cadastro |
| AGUARDANDO | Sim | Previsões, eventos relevantes, alternativas |
| ONIBUS_PROXIMO | Sim | "Está chegando" e mudanças que afetem a decisão |
| PERDEU | Sim, uma vez | "Passou. O próximo vem em X" |
| EMBARCADO | **Não** | Nenhuma (ou o "modo viagem", opcional) |
| CONCLUIDA, CANCELADA, EXPIRADA | **Não** | Nenhuma |

### 7.2 Camadas de evidência para detectar o embarque

Da mais certa à mais barata. Use várias ao mesmo tempo.

| # | Camada | Como funciona | Certeza | Custo para o usuário |
| --- | --- | --- | --- | --- |
| 1 | **Confirmação explícita** | O usuário toca em `Peguei` ou escreve "já embarquei" | Máxima | Um toque |
| 2 | **O ônibus notificado passou pelo ponto** | Mesmo cálculo de `CHEGADAS.md`: o veículo ultrapassou a posição do ponto no traçado. Se passou, o aviso "está chegando" **fica inválido** | Alta (vem dos dados) | Nenhum |
| 3 | **Localização compartilhada** | Se a localização do usuário acompanha o veículo por alguns registros, infere embarque | Alta | Exige opt-in |
| 4 | **Janela de validade (TTL)** | Cada aviso nasce com validade = limite superior do ETA + folga. Depois disso é descartado | Média (nunca erra para o lado do spam) | Nenhum |
| 5 | **Silêncio após o ETA** | Passado o ETA e sem resposta, para os avisos do mesmo ônibus e pergunta uma única vez "Conseguiu embarcar?" | Média | Uma pergunta |
| 6 | **Prazo total da vigília** | Expira no horário combinado ou no horário esperado de chegada ao destino | Garantia final | Nenhum |

A camada 2 é a que mais merece investimento: usa os dados que o time já tem e **não depende do usuário**. Se o ônibus que ele esperava já passou, qualquer aviso sobre ele é inválido, tenha o usuário embarcado ou não.

### 7.3 Como os agentes aplicam isso

**Regra 1. Estado como fonte única da verdade.** Nenhum agente guarda memória própria sobre o usuário. Todos leem e escrevem o mesmo registro da jornada (estado, ônibus em acompanhamento, última mensagem, validade). Isso inclui o fluxo de evento: o Avaliador consulta o estado do usuário **antes** de propor aviso.

**Regra 2. Guardião antes de todo envio.**

```
Notificador propõe mensagem
        │
        ▼
GUARDIÃO confere, nesta ordem:
  1. Estado da jornada permite envio?
  2. A vigília ainda está dentro do prazo?
  3. O ônibus citado ainda não passou pelo ponto do usuário?
  4. A mensagem ainda está dentro da validade (TTL)?
  5. O evento citado ainda é válido? (o Verificador não o desfez)
  6. Já enviei algo parecido recentemente? (deduplicação e intervalo mínimo)
  7. O usuário pediu para parar?
        │
   todas ok ──► envia          qualquer falha ──► suprime e registra o motivo
```

Na dúvida, **suprime**. Perder um aviso de rotina custa menos do que incomodar quem já está no ônibus. A exceção são avisos de **alto impacto** (linha interrompida), que podem ser enviados com estado incerto, com texto neutro ("Se ainda estiver no ponto, ...").

**Regra 3. Contrato de parada em toda vigília.** Ao criar a vigília, o sistema grava as condições de parada: embarque confirmado ou inferido, ônibus passou, prazo final, pedido do usuário e destino alcançado. O código recusa vigília sem prazo.

### 7.4 Casos difíceis

| Situação | Conduta |
| --- | --- |
| O usuário embarcou e **não** respondeu | Camadas 2, 4 e 5 encerram os avisos do ônibus. Uma pergunta única, sem insistir |
| O ônibus passou **sem parar** ou lotado | Estado PERDEU. Uma mensagem com o próximo ônibus e opção de parar |
| Evento chega **depois** do embarque | O Guardião suprime. Se for de alto impacto e afetar a viagem em curso, vale o modo viagem |
| Evento atinge **muitos** usuários ao mesmo tempo | O Guardião roda **por usuário**. Cada um recebe só se o seu estado permitir |
| Dois ônibus em comboio, o usuário pega o primeiro | `Peguei` encerra o trajeto inteiro, e o aviso do segundo é descartado |
| Usuário muda de ideia ("vou de 483") | Estado volta a AGUARDANDO com o novo ônibus. O 371 sai do acompanhamento |
| Evento avisado é **desfeito** | Retratação curta só para quem ainda está AGUARDANDO. Quem embarcou não recebe nada |

### 7.5 Modo viagem (opcional, sob consentimento)

Após o embarque, o usuário pode **escolher** receber pouco, e só o que importa: "desça no ponto X em cerca de 6 min" e avisos de desvio que afetem o trajeto. Padrão desligado.

---

## 8. Jornada do usuário (UX)

### 8.1 Princípios

1. **Uma mensagem, uma ação.** No máximo duas respostas rápidas por notificação.
2. **Mostre a incerteza.** "Chega entre 4 e 7 min" é mais honesto que "5 min". Eventos entram como "possível" quando não há certeza.
3. **Dê saída em toda mensagem.** Sempre há um jeito de dizer "já peguei", "não vou mais", "não procede" ou "parar".
4. **Silêncio é um recurso.** Se nada mudou, não mande nada.
5. **Mostre o horário simulado** quando a demo rodar sobre arquivos.

### 8.2 Conversa de configuração

```
Usuário: Vou da Praça Seca para Praça Tiradentes amanhã às 8h
Bot:     Entendi. Saída por volta das 8h, de Praça Seca. A linha 371 serve esse trajeto.
         Quer que eu acompanhe e te avise?
         [Acompanhar]  [Só quero a previsão agora]
Usuário: Acompanhar
Bot:     Combinado. Começo a acompanhar às 7h40 e paro quando você embarcar ou às 8h30.
         Para parar antes, é só responder "parar".
```

O contrato de parada é combinado com o usuário desde o início.

### 8.3 Mensagens durante a vigília

| Situação | Mensagem | Respostas rápidas |
| --- | --- | --- |
| Ônibus chegando | "O 371 está a 3 pontos de você, chega entre 4 e 6 min." | `Peguei` · `Não vou` |
| Buraco de intervalo | "Possível demora na 371: o intervalo está acima do normal. Há outro ônibus a caminho, entre 9 e 12 min." | `OK` · `Ver alternativas` · `Não procede` |
| Alternativa melhor | "O 483 passa em 5 min e chega perto do seu destino. A 371 deve demorar mais." | `Vou de 483` · `Ficar na 371` |
| Ônibus passou | "O 371 passou pelo seu ponto agora. O próximo vem entre 8 e 11 min." | `Esperar` · `Parar` |
| Retratação | "Atualização: o intervalo da 371 voltou ao normal. Próximo ônibus em 5 min." | `OK` |
| Encerramento | "Parei de acompanhar. Se precisar, é só chamar." | nenhuma |

O botão `Não procede` é a principal fonte de aprendizado do sistema sem operador (seção 6, barreira 8).

---

## 9. Registro de decisões automáticas

Sem operador, o `modelo-decisoes.csv` perde as colunas de decisão humana. Sugestão de adaptação:

| Campo | Conteúdo |
| --- | --- |
| `id_evento`, `avaliado_em` | Como no modelo original |
| `modelo_avaliador` | Qual modelo avaliou (diferente do classificador) |
| `confianca_original` e `confianca_verificada` | Antes e depois da checagem contra o GPS atual |
| `decisao` | `avisar`, `adiar` ou `ignorar` |
| `justificativa` | Texto curto e a barreira que decidiu |
| `texto_enviado` | O texto final, se houve envio |
| `usuarios_alcancados` e `usuarios_suprimidos` | Quantos receberam e quantos o Guardião barrou, com o motivo |
| `feedback_usuarios` | Contagem de `Não procede` e `Foi útil` |

Isso preserva a auditabilidade e dá ao time uma métrica própria de qualidade no lugar da concordância com operador. Sugestão de métricas: **taxa de retratação** (avisos desfeitos), **taxa de "não procede"** e **taxa de supressão do Guardião**.

---

## 10. Divisão entre código e agente com dados volumosos

O caso principal tem 1,8 milhão de registros e o README avisa que não cabe em uma chamada de modelo.

| Camada | O que faz | Quem faz |
| --- | --- | --- |
| Limpeza e junção | Remove duplicados e relógios errados, liga GPS ao GTFS por `shape_id` | Código |
| Posição ao longo do traçado | Projeta cada veículo no traçado e acompanha o avanço | Código |
| Previsão | Estima a chegada com faixa a partir do histórico por trecho e horário | Modelo |
| Eventos | Classificação já pronta, recebida como dado | Modelo externo |
| Correlação e verificação | Liga evento a usuários e reconfere com o GPS atual | Código |
| Avaliação e redação | Lê o resumo do evento, decide se avisa e sugere texto | LLM |
| Escolha de opções | Combina ETAs, eventos e preferências | LLM com ferramentas |
| Conferência de envio | Guardião | Código |

O agente nunca lê o GPS bruto. Lê o **resumo** e pode pedir mais evidência por ferramenta (por exemplo, "passagens deste ponto na última hora").

---

## 11. Plano de demonstração

Usando o **caso adicional (linha 371)**:

1. O jurado abre o chat e cadastra um trajeto da linha 371 (horário simulado visível).
2. O relógio simulado avança e um evento classificado de buraco de intervalo entra.
3. O Verificador confirma com o GPS atual e o Avaliador decide avisar. O painel mostra a decisão e a justificativa.
4. O usuário recebe a recomendação com a faixa de chegada.
5. O usuário toca em `Peguei`. O relógio continua e **nenhuma mensagem nova chega**. O painel lista a mensagem suprimida e o motivo ("estado EMBARCADO").
6. Segunda vigília em que o usuário **não responde** e o ônibus passa: o sistema encerra os avisos sozinho.
7. Um evento é **desfeito** pelos dados: quem ainda aguarda recebe a retratação, quem embarcou não recebe nada.

Os passos 5 a 7 comprovam o controle de notificações sem humano. Vale ter um painel com as mensagens **suprimidas** e o porquê.

---

## 12. Riscos e perguntas em aberto

| # | Ponto | Observação |
| --- | --- | --- |
| 1 | **Nível 3 do desafio fica sem operador** | O README pede decisão humana registrada e mede 85% de concordância. Sem operador, esse item não é atendido. Deixar explícito no README do time |
| 2 | **Dados do usuário não existem nas pastas** | Criar perfis e trajetos sintéticos. Combinar o formato cedo |
| 3 | **Qualidade do classificador desconhecida** | Não há dados de eventos com gabarito. Medir contra os guias dos `exemplos` e contra o histórico antes de confiar |
| 4 | **Erro chega direto ao usuário** | Mitigado pelas barreiras da seção 6. A tabela de limiares precisa ser decidida e documentada |
| 5 | **Suprimir demais** | O Guardião fail-closed pode esconder aviso útil. Acompanhar a taxa de supressão |
| 6 | **Sem localização, o embarque é inferido** | As camadas 1, 2 e 4 funcionam sem localização. A 3 é extra sob consentimento |
| 7 | **Previsão perto da linha de base** | Se não passar de ~46% no caso principal, comunicar a faixa de incerteza e evitar promessas precisas |
| 8 | **Privacidade** | O estado da jornada e a localização são dados pessoais. Guardar só o necessário e apagar ao encerrar a vigília |

### Decisões que dependem do time

1. Adotar o **Fluxo C** como principal, com A e E como partes dele? (recomendado)
2. O Guardião será 100% código, sem LLM? (recomendado)
3. Quais os **limiares de confiança por tipo de evento** (seção 6)?
4. O que fazer com o Nível 3: assumir a lacuna ou simular o operador como parte da avaliação?
5. A localização compartilhada entra no escopo ou fica como evolução?
6. Qual a janela padrão de vigília (sugestão: começa 20 min antes da saída e termina 30 min depois do horário esperado)?
7. O modo viagem entra na demo?

---

## 13. Exemplo das camadas de fluxos

A sugestão por camadas é: **A** como base, **E** como motor de eventos e **C** como o fluxo que o usuário vê, com **B** e **D** dentro de C. Os exemplos abaixo usam a linha 371 (Praça Seca → Praça Tiradentes). Os horários são fictícios e os números do GPS e dos eventos são inventados.

### Camada A: consulta sob demanda (a base)

O usuário pergunta e recebe a resposta na hora, já considerando os eventos ativos. Nada é enviado por iniciativa do sistema.

```
[07:52 simulado]
Usuário: Quando passa o próximo 371 no ponto Albano?
Bot:     O próximo 371 chega ao Albano entre 4 e 7 min.
         Atenção: há um possível intervalo longo depois dele (cerca de 25 min até o seguinte).
         [Acompanhar esse trajeto]  [Ver alternativas]
```

Por trás disso:
1. O **Intérprete** extrai linha 371 e ponto Albano.
2. O agente de **Previsão** devolve o veículo SA-00412 a 4 a 7 min.
3. Existe um evento ativo de buraco de intervalo, com confiança verificada de 0,78.
4. O **Planejador** monta a resposta e, por causa do evento, oferece o botão "Ver alternativas".

A camada A já entrega previsão e uso de evento, e pode ser a demo mínima se o resto não ficar pronto.

### Camada C: o fluxo principal (chat configura, notificador executa)

O usuário clica em "Acompanhar" e a camada A vira uma **vigília**.

```
Usuário: Acompanhar
Bot:     Combinado. Acompanho até as 08:30 e paro quando você embarcar.
         Para parar antes, responda "parar".
```

O sistema grava o estado da jornada:

| Campo | Valor |
| --- | --- |
| Estado | AGUARDANDO |
| Trajeto | 371, ponto Albano, sentido Praça Tiradentes |
| Ônibus acompanhado | SA-00412 |
| Prazo | 08:30 |
| Condições de parada | embarque, ônibus passou, prazo, "parar", destino alcançado |

Ela fica ativa até uma das condições de parada acontecer.

### Camada E: evento entra e vira aviso

Aqui o evento do classificador vira (ou não) uma mensagem. O mesmo evento pode ter três destinos, conforme o usuário.

**Evento recebido às 07:56:**
`buraco · linha 371 · ponto Albano · confiança 0,78 · "intervalo de 31 min, mediana da última hora 9 min"`

**Passo 1, Correlação.** Vigílias que usam a 371 no Albano: Ana, Bruno e Carla.

**Passo 2, Verificador.** Reconfere com o GPS até 07:56. O intervalo continua aberto e o SA-01877, que fecharia o buraco, ainda está a 8 pontos. Evento **confirmado** e corroborado pela previsão, que também piorou. Confiança verificada: 0,82.

**Passo 3, Avaliador.** Avalia o impacto de cada um:

| Usuário | Situação | Decisão do Avaliador | Passa no Guardião? |
| --- | --- | --- | --- |
| **Ana** | AGUARDANDO, o SA-00412 chega em 5 min, mas o seguinte só em 25 min | Avisar, porque ela precisa saber que **não pode perder** o próximo | Sim, estado permite |
| **Bruno** | AGUARDANDO, mas o ônibus dele é o SA-01877, que chega depois do buraco | Ignorar, porque o evento não muda a espera dele | Não chega a ser proposto |
| **Carla** | Tocou em `Peguei` às 07:54 e está EMBARCADA | Seria avisar | **Guardião barra:** estado EMBARCADO |

**Mensagem que a Ana recebe:**

```
[07:56 simulado]
Bot: Atenção: depois do próximo 371 (chega entre 4 e 6 min), o seguinte
     só deve passar em cerca de 25 min. Se puder, não perca este.
     [Peguei]  [Ver alternativas]  [Não procede]
```

O texto afirma números porque a confiança é alta (0,82). Com confiança de 0,65, diria "possível demora".

**Registro da decisão (sem humano):**

```
id_evento: ev-0001
modelo_avaliador: modelo-b
confianca_original: 0,78 → verificada: 0,82
decisao: avisar
usuarios_alcancados: 1 (Ana)
usuarios_suprimidos: 2
   Bruno: não afetado
   Carla: estado EMBARCADO
```

### Retratação: o evento se desfaz

Às 08:04 o SA-01877 acelera e o buraco fecha. O Verificador marca o evento como **desfeito**.

| Usuário | Estado agora | O que acontece |
| --- | --- | --- |
| Ana | Ainda AGUARDANDO (perdeu o primeiro ônibus) | Recebe: "Atualização: o intervalo da 371 voltou ao normal. Próximo ônibus em 5 min." |
| Carla | EMBARCADA | **Nada.** O Guardião suprime |

### Vigília parando sozinha (o problema do embarque)

Dois usuários, a mesma vigília, finais diferentes.

**Caso 1, com confirmação.** A Ana toca em `Peguei` às 08:01. O estado vai para EMBARCADO. Qualquer evento novo da 371 é barrado. Fim da vigília.

**Caso 2, sem resposta.** O Bruno espera o SA-01877, mas não toca em nada. Às 08:09 o dado mostra que esse veículo **passou pelo ponto dele**, e o aviso de "está chegando" fica inválido.

```
[08:12 simulado, 3 min depois do ETA]
Bot: Conseguiu embarcar no 371?
     [Sim]  [Não, ainda espero]
```

- Se ele ignorar a pergunta, o sistema **não insiste**. Os avisos daquele ônibus param e a vigília expira às 08:30.
- Se tocar em "Não, ainda espero", o estado vai para PERDEU e ele recebe o próximo ônibus uma vez.

### Camadas B e D dentro de C

**B (vigília proativa)** é a própria vigília do exemplo: o usuário cadastra uma vez e o sistema acompanha. Para trajetos recorrentes, a vigília pode ser criada sozinha todo dia útil:

```
Bot: Você costuma sair às 8h de Praça Seca. Quer que eu acompanhe hoje também?
     [Sim, todos os dias úteis]  [Só hoje]  [Não]
```

**D (resumo do dia)** é a mensagem que **abre** a vigília:

```
[07:10]
Bot: Bom dia. Seu trajeto de hoje, 371 às 8h. Sem eventos ativos na linha agora.
     Começo a acompanhar às 07:40.
```

Se já houvesse um evento ativo, ele apareceria ali, e não como mensagem solta.

### Resumo de como as camadas se encaixam

| Camada | Papel | No exemplo |
| --- | --- | --- |
| A | Responde à pergunta, já com os eventos | "Quando passa o próximo 371?" |
| D | Abre a vigília com o contexto do dia | Mensagem das 07:10 |
| B | Mantém o acompanhamento ativo | Vigília até as 08:30 |
| E | Transforma evento em aviso, só para quem importa | Aviso para a Ana, Bruno ignorado, Carla barrada |
| C | Liga tudo e dá controle ao usuário | Respostas `Peguei`, `Não procede`, `Ver alternativas` |

Se algo precisar ser cortado por tempo, o que cai primeiro é D, depois B (a recorrência). A, C e o Guardião formam o mínimo para a demo funcionar.
