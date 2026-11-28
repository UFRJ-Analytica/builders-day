# Especificação do sistema · Monitor Inteligente da Mobilidade

28/11/2026 · Luísa · versão viva: https://claude.ai/artifact/1UYgLebYmtKWYfwzGMWk9u

## Objetivo e escopo

O sistema avisa o passageiro quando passam os próximos ônibus que o levam de um ponto A a um ponto B, no horário que ele escolheu, e alerta sobre eventos na linha que afetam essa viagem. Ele atende a trilha Prefeitura do Builders Day Rio ("Monitor Inteligente da Mobilidade", Desafio 10, SMTR).

**Usuário principal.** O passageiro de ônibus municipal do Rio, que hoje não tem no ponto nenhuma informação de chegada.

**Ordem de construção definida pela Luísa.**

1. Modelo preditivo de tempo de chegada, construído com os dados do repositório do desafio (histórico de GPS, chegadas observadas e GTFS).
2. Análises sobre esse modelo: previsão de chegada por ponto e detecção de eventos (atraso, buraco de intervalo, comboio e outros).
3. Aplicativo com chatbot: o usuário registra A, B e horários, e recebe previsões, linhas possíveis e alertas, no app e opcionalmente por WhatsApp.

**Fora do escopo desta entrega**, salvo decisão contrária: integração real com a API oficial do WhatsApp (já existe uma interface web que simula a conversa) e rotas com baldeação (ver dúvidas).

## Regras do desafio que o sistema precisa cumprir

A entrega fecha hoje às 17h30 (horário de São Paulo) e precisa de repositório público e deploy público funcionando.

| Regra | O que significa para o sistema |
| --- | --- |
| Repositório público no GitHub, primeiro commit depois das 10h | Já atendido: commit inicial às 10h06 de 28/11 |
| Deploy público funcionando, só localhost desclassifica | Backend e frontend hospedados com link aberto ao jurado |
| Produto testado pelo jurado no próprio computador | Fluxo de uso descrito no README, com exemplo pronto |
| Fluxo agêntico vale 20 pontos na rubrica | O chatbot precisa ser um agente de IA de verdade no fluxo, não só um formulário |
| Meta de previsão da Prefeitura: erro de até 2 min em 90% dos casos | Referência, não nota de corte. Baseline faz 41,4% no caso principal e a regra de bolso faz 46,0% |
| Previsão só usa o GPS disponível em `feita_em` | Registro com `datetime` anterior e recebido em minuto anterior ao instante da previsão |
| Proibido descobrir as datas reais ou buscar as chegadas do caso principal na API | O modelo aprende por linha, trecho e horário, nunca por veículo |
| Evento é candidato, não fato | Todo alerta sai com hora, linha, veículo, evidência e grau de confiança |
| Triagem por "modelo diferente" (Nível 3, opcional) | Quem avalia o alerta não pode ser o mesmo modelo que o gerou; o mesmo modelo com outro prompt não vale |
| Entregas opcionais em CSV | `previsoes-caso-principal.csv`, `previsoes-caso-adicional.csv`, `eventos.csv`, `decisoes.csv` nos formatos de `referencias/` |
| Fonte dos dados | Citar "SMTR, Prefeitura do Rio de Janeiro" |

## Fluxo do usuário

O usuário registra um interesse de viagem de A até B e recebe os próximos ônibus no ponto mais próximo de A, as linhas possíveis e os alertas da rota.

```mermaid
flowchart LR
    A[Usuário conversa com o agente] --> B[Agente colhe A, B, horários e preferências]
    B --> C[Pedido confirmado e salvo]
    C --> D{Para agora?}
    D -- sim --> E["Busca linhas, previsões (M1, M3) e eventos (M2)"]
    D -- não --> F["Espera até perto do horário (D1)"]
    F --> E
    E --> G[Resposta no app e no WhatsApp, se ele quiser]
```

Um pedido pode ter mais de um par dia-horário; cada par segue o ramo "agora" ou o ramo "marcado". O que acontece no ramo marcado depende da dúvida D1.

**O que o usuário informa**

- Ponto A (origem) e ponto B (destino); o formato da entrada está em aberto (D6).
- Um ou mais pares dia-horário: agora, ou um horário marcado, como amanhã às 9h.
- Preferências: linha, tipo do ônibus (D3) e outras.
- Levar em consideração quando enviar a mensagem de previsão de chegada, com base na distância do usuário ao ponto, por exemplo.
- Canal: só app, ou app e WhatsApp.

## Requisitos funcionais por módulo

São quatro módulos, construídos nesta ordem; cada um usa a saída do anterior.

### M1. Modelo preditivo de chegada

- **RF1.1** Para um veículo, um ponto à frente no seu traçado e um instante T, devolver o horário previsto de chegada.
- **RF1.2** Ligar o GPS ao GTFS pelo `shape_id` (bate em 78% dos registros), e não pelo `trip_id` (só 16%).
- **RF1.3** Limpar o GPS: descartar repetidos, relógio errado (cerca de 3 h de diferença), registros antigos reenviados, posição fora do município e pontos a mais de 60 m do traçado.
- **RF1.4** Primeira versão: posição do veículo projetada no traçado mais a soma dos tempos típicos de cada trecho entre pontos, aprendidos nas 222.870 chegadas observadas dos três sábados do histórico.
- **RF1.5** Validar sem vazamento: os cinco exemplos são do dia 21/11, então os tempos típicos usados na validação vêm só de 07/11 e 14/11.
- **RF1.6** Medir com `avaliar_previsao.py` nos cinco exemplos e comparar com o baseline (26,1% a 46,9% por linha).

### M2. Detector de eventos

- **RF2.1** Detectar candidatos a evento por linha e sentido, cada um com hora, linha, veículo, evidência e confiança, no formato de `modelo-eventos.csv`.
- **RF2.2** Tipos citados pela Prefeitura: atraso, viagem que não saiu, mudança de itinerário (desvio), comboio e buraco de intervalo.
- **RF2.3** Definições de referência dos guias do desafio: comboio é intervalo menor que 2 min entre passagens no mesmo ponto; buraco é intervalo maior que o dobro da mediana. As demais definições estão em aberto (ver dúvidas).
- **RF2.4** Meta da Prefeitura: alerta disponível em até 2 min.

### M3. Recomendação de viagem A → B

- **RF3.1** Encontrar o ponto mais próximo de A e as linhas que passam nele e seguem até um ponto próximo de B, pelo GTFS.
- **RF3.2** Para cada linha possível, listar os próximos ônibus e o horário previsto no ponto de A (M1).
- **RF3.3** Ordenar e filtrar as opções pelas preferências do usuário (linha, tipo de ônibus e outras) e pelos eventos ativos nas linhas e trechos da rota (M2).
- **RF3.4** Aceitar mais de um par dia-horário por pedido, para agora ou para um horário marcado (por exemplo, amanhã às 9h).

### M4. Agente conversacional (app e WhatsApp)

- **RF4.1** Conversar em português para colher A, B, horários e preferências, e confirmar o pedido antes de registrá-lo.
- **RF4.2** Responder com os próximos ônibus, linhas possíveis e alertas, chamando M1, M2 e M3 como ferramentas.
- **RF4.3** Enviar a mesma informação pelo app e, se o usuário quiser, pelo WhatsApp (hoje simulado na interface web).
- **RF4.4** Guardar perfil e preferências do usuário para personalizar as próximas respostas.

## Dados e arquitetura

O modelo é treinado offline com os arquivos do desafio e roda no backend sobre o GPS mais recente; o agente só chama ferramentas e nunca lê o GPS bruto, que passa de 1,8 milhão de registros.

| Fonte | Conteúdo | Uso |
| --- | --- | --- |
| `historico/` | 3 sábados (07, 14 e 21/11), 10h–11h30, 3,6 milhões de registros de GPS e 222.870 chegadas observadas | Tempos típicos por trecho, intervalos medianos por linha |
| `exemplos/` | 5 linhas (629, 557, 483, 867, 863) com saída conhecida | Validação do modelo |
| `caso-principal/`, `caso-adicional/` | GPS de dois sábados com datas e veículos trocados, 42.480 e 226 pedidos | CSVs opcionais de entrega |
| `referencias/gtfs_schedule.zip` | Linhas, pontos, traçados, frequências (485 das 494 linhas são por intervalo) | Rede, pontos de A e B, linhas possíveis |
| API de frota SMTR (`its.mobilidade.rio`) | GPS ao vivo, um minuto por consulta, até 5 req/s | Demo ao vivo no deploy |

**Componentes previstos.**

- **Backend Python** (pasta `backend/`): carga do GTFS, modelo de chegada, detector de eventos, recomendação A → B, API HTTP para o frontend e para o agente.
- **Agente de IA**: modelo de linguagem com ferramentas (buscar ponto, listar linhas, prever chegada, listar eventos, salvar preferência).
- **Frontend** (pasta `frontend/`): a interface web que simula o WhatsApp.
- **Armazenamento**: pedidos, horários marcados e preferências de cada usuário.
- **Deploy público**: serviço e plataforma ainda a definir.

Os arquivos de dados grandes ficam fora do Git, numa pasta `data/` no `.gitignore`, como o próprio desafio recomenda.

## Inconsistências e dúvidas em aberto

D1 a D5 foram decididas pela Luísa em 28/11; D6 a D15 seguem em aberto e podem ser respondidas durante a construção.

**Decididas**

| Dúvida | Decisão | Efeito no sistema |
| --- | --- | --- |
| D1. Horário marcado | Mostrar uma estimativa e trocar pela previsão com GPS ao vivo | Estimativa antecipada pela frequência do GTFS e tempos típicos; perto do horário, previsão com M1 sobre o GPS ao vivo |
| D2. Demo fora da janela do treino | Generalizar o modelo de sábado de manhã para os outros horários | Os tempos típicos viram uma base; o GPS recente da própria linha corrige a velocidade no horário da consulta |
| D3. Tipo do ônibus | Desconsiderar; todos são ônibus paradores ou VLT | Preferências ficam por linha; sem filtro de tipo |
| D4. Dados do usuário | Definidos dentro da plataforma, durante o uso do app | O agente colhe e grava o perfil na conversa; nada vem pré-carregado |
| D5. Interface web | A Luísa vai subir no GitHub; é só uma simulação que mostra as mensagens entre agente e usuário | O backend expõe as mensagens do agente para essa tela; sem integração real com WhatsApp |

**Definições do produto**

- [ ] **D6. Entrada de A e B.** O usuário digita endereço, nome do ponto, envia localização ou clica no mapa? Endereço livre exige um serviço de geocodificação externo.
- [ ] **D7. "Ponto mais próximo de A até B".** Só linhas diretas, ou também rotas com baldeação? Qual a distância máxima a pé até o ponto?
- [ ] **D8. Vários pares dia-horário.** São datas avulsas, ou também recorrência ("todo dia útil às 8h")?
- [ ] **D9. WhatsApp.** Fica só a simulação na web, ou quer integração real (exige conta Meta ou Twilio e aprovação, difícil até 17h30)?
- [ ] **D10. Definição dos eventos.** Como 485 das 494 linhas são por frequência, não há horário de tabela por ponto. "Atraso" é em relação ao intervalo programado, ao tempo típico do histórico ou à previsão anterior? Quais eventos entram nesta entrega?
- [ ] **D11. Triagem (Nível 3).** Entra nesta entrega? Se entrar, quem da equipe é o operador e qual segundo modelo faz a triagem?
- [x] **D12. Modelo de IA e chaves.** Decidido: OpenRouter com um modelo DeepSeek. Chave em `OPENROUTER_API_KEY`, modelo em `OPENROUTER_MODEL`.
- [ ] **D13. Deploy.** Qual plataforma (Render, Railway, Fly, Vercel, outra) e quem cria as contas? Eu não crio contas nem faço deploy sem o seu ok.
- [ ] **D14. Horizonte da previsão.** O desafio mede até 20 min e 15 pontos à frente. Para um ônibus mais longe que isso, mostramos a previsão com aviso de menor precisão, ou só "próximo ônibus em mais de 20 min"?
- [ ] **D15. Prioridade até 17h30.** Se faltar tempo, qual a ordem de corte? Minha sugestão é garantir M1 + M3 + M4 com o fluxo "agora" e deixar horário marcado e eventos além de comboio e buraco como bônus.
