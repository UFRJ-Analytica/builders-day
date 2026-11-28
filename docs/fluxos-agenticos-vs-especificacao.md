# Verificação: fluxos agênticos × Especificação do sistema

Comparação entre `fluxos-agenticos-mobilidade.md` (Versão 2 + seção 13) e `Especificação do sistema · Monitor Inteligente da Mobilidade.md`.

**Como ler.** Cada achado tem uma gravidade: **Alta** (muda o que será construído ou a nota), **Média** (gera retrabalho ou ambiguidade) e **Baixa** (ajuste de texto ou detalhe). "Spec" é a especificação, "Fluxos" é o documento de fluxos agênticos.

---

## 1. Resumo

O documento de fluxos conversa bem com a especificação no **núcleo**: o agente só chama ferramentas e nunca lê o GPS bruto, a ligação GPS→GTFS é por `shape_id`, evento é candidato e não fato, o canal WhatsApp é simulado, o tipo de ônibus não filtra nada e o escopo é a rota A→B.

As divergências importantes são de **escopo e de decisão**:

1. O Fluxos **remove o operador humano**, e a Spec **mantém** (P3). A Spec, porém, se contradiz sobre isso (D11 × P3).
2. O Fluxos propõe uma **camada proativa inteira** (vigília, máquina de estados, guardião, verificador, avaliador) que **não existe na Spec**. A Spec dá prioridade ao fluxo "agora" e trata horário marcado e outros eventos como bônus (D15).
3. O Fluxos usa **perfil e recorrência** (rotina diária, "você costuma sair às 8h"), e a Spec decidiu que **nada vem pré-carregado** (D4) e que as datas são **avulsas** (D8).
4. O Fluxos foi pensado com **vários agentes de IA**, e a Spec prevê **um agente com ferramentas** em um único modelo (D12).
5. Os horários dos exemplos do Fluxos (07h a 08h30) caem **fora da janela dos dados** (10h a 11h10 no Rio).
6. **Baldeação** está dentro do escopo da Spec (D7) e o Fluxos não a trata.

Há ainda lacunas **na própria Spec** que o Fluxos deixa visíveis, em especial o problema de continuar avisando quem já embarcou, que a Spec não menciona.

---

## 2. Onde os documentos estão alinhados

| Tema | Spec | Fluxos | Situação |
| --- | --- | --- | --- |
| Agente não lê GPS bruto | "o agente só chama ferramentas e nunca lê o GPS bruto" | Seção 10: o agente lê só o resumo e pede evidência por ferramenta | Alinhado |
| Ligação GPS e GTFS | `shape_id`, não `trip_id` (RF1.2) | Seção 10: junção por `shape_id` | Alinhado |
| Evento é candidato | Todo alerta sai com hora, linha, veículo, evidência e confiança | "Evento não é fato", confiança e redação proporcional | Alinhado (ver 3.12 para o detalhe) |
| Canal | WhatsApp só simulado (D9, D5) | Clone de WhatsApp | Alinhado |
| Tipo de ônibus | Desconsiderar (D3) | Não aparece | Alinhado |
| Aprender por linha, trecho e horário | Regra do desafio | Seção 2 | Alinhado |
| Horizonte da previsão | Aviso de menor precisão acima de 20 min (D14) | Fluxo D: previsão com 1 ou 2 h é pouco precisa | Alinhado na intenção, falta o aviso (ver 3.9) |
| Triagem por modelo diferente | Quem avalia não é o mesmo modelo que gerou | O Avaliador é distinto do classificador | Alinhado |
| Ordem de corte | M1 + M3 + M4 "agora" primeiro (D15) | Seção 13: corte de D e B primeiro | Parcial (ver 3.2) |

---

## 3. Inconsistências

### 3.1 Operador humano

**Gravidade: Alta**

| | |
| --- | --- |
| **Spec** | P3: "um operador humano, pessoa do time, decide se o evento é informado ao usuário. A IA de triagem, modelo diferente do detector, sugere." |
| **Fluxos** | Premissa 1: não há operador. Toda decisão é automática. Seções 6, 9 e 12 tratam a lacuna. |
| **Problema** | Contradição direta com a decisão mais recente da Spec. A Spec também **se contradiz**: D11 diz "outro agente de IA" e P3 (que "surgiu dessas respostas") diz humano. |
| **Impacto** | O Nível 3 do desafio pede decisão humana registrada e mede concordância IA × operador. A versão sem operador não pontua esse item. |
| **Recomendação** | (1) Resolver D11 × P3 com a Luísa e registrar uma única decisão. (2) Se o operador sair de fato, atualizar a Spec e deixar a lacuna explícita no README do time. (3) Alternativa de baixo custo: manter o fluxo automático como padrão e acrescentar uma **tela de revisão opcional** (uma pessoa do time aceita ou rejeita eventos de confiança média), o que preserva o `decisoes.csv` com campos humanos. |

### 3.2 Camada proativa fora do escopo e da prioridade da Spec

**Gravidade: Alta**

| | |
| --- | --- |
| **Spec** | M4 prevê conversar, responder e enviar a informação (RF4.1 a RF4.4). D15: prioridade é M1 + M3 + M4 com o fluxo "agora"; horário marcado e outros eventos são **bônus**. Não há vigília, estado de jornada, guardião, verificador nem avaliador. |
| **Fluxos** | Recomenda o Fluxo C (vigília) com E (alerta automático) como motor. Nove agentes. |
| **Problema** | O fluxo recomendado depende justamente do que a Spec corta primeiro: eventos (M2), horário marcado e envio por iniciativa do sistema. Em 6,5 h, o Fluxos descreve mais do que a Spec comporta. |
| **Recomendação** | Reorganizar o Fluxos em **níveis de entrega** alinhados a D15: **mínimo** = camada A (consulta "agora" com M1 + M3 + M4); **bônus 1** = vigília simples com aviso de "ônibus chegando" e parada por `Peguei` e por passagem do ônibus; **bônus 2** = eventos (M2) e a cadeia Correlação → Verificador → Avaliador. Marcar na Spec o que for adotado. |

### 3.3 Detector de eventos: "modelo externo" × módulo M2

**Gravidade: Média**

| | |
| --- | --- |
| **Spec** | M2 é um **módulo construído pelo time** (RF2.1 a RF2.4), com formato de `modelo-eventos.csv`. |
| **Fluxos** | "Modelo de classificação externo", que entrega eventos prontos. |
| **Problema** | Os dois podem ser compatíveis se o classificador for o próprio M2. Mas o Fluxos o trata como fora do sistema, sem dono nem prazo, e supõe campos que talvez ele não entregue. |
| **Recomendação** | Dizer no Fluxos que o classificador **é o M2**, com a mesma interface. Congelar o contrato (campos, tipos, escala de confiança, frequência de emissão, se emite "evento desfeito") antes de implementar o Verificador e a retratação. |

### 3.4 Definição de atraso

**Gravidade: Média**

| | |
| --- | --- |
| **Spec** | D10 e P2: atraso é o **intervalo real entre ônibus maior que o intervalo programado** em `frequencies.txt` (485 das 494 linhas são por frequência). |
| **Fluxos** | Seção 4: atraso é "o ônibus esperado chega depois do previsto", com limiar de 3 min. |
| **Problema** | Duas definições diferentes. Pela definição da Spec, **atraso e buraco de intervalo se sobrepõem muito** (ambos são intervalo grande), e o Fluxos os trata como eventos distintos, com ações distintas. |
| **Recomendação** | Adotar a definição da Spec. Definir como o sistema evita **duas mensagens para o mesmo fato** (por exemplo, um evento de atraso e um de buraco na mesma linha e ponto, no mesmo intervalo de tempo). A correlação deve agrupar por linha, ponto e janela de tempo. |

### 3.5 Eventos sem definição na Spec

**Gravidade: Média**

| | |
| --- | --- |
| **Spec** | RF2.3: só comboio e buraco têm definição. "As demais definições estão em aberto." D15: outros eventos são bônus. |
| **Fluxos** | Trata os **cinco tipos** com limiares próprios (buraco e atraso 0,6; desvio e viagem que não saiu 0,8) e ações específicas. |
| **Problema** | Viagem que não saiu e desvio não têm definição nem dado de verificação (a Spec não tem gabarito; "ausência não é prova"). Os limiares da seção 6 são **sugestões sem base nos dados**. |
| **Recomendação** | Começar o fluxo com os três tipos definidos (atraso, buraco, comboio). Tratar desvio e viagem que não saiu como extensão e **não** enviá-los ao usuário até haver critério de verificação. Calibrar os limiares nos `exemplos` e no `historico` e registrá-los. |

### 3.6 Dados do usuário e recorrência

**Gravidade: Alta**

| | |
| --- | --- |
| **Spec** | D4: dados do usuário "definidos dentro da plataforma, durante o uso do app. Nada vem pré-carregado." D8: datas avulsas, **sem recorrência**. RF4.4 guarda perfil e preferências. |
| **Fluxos** | O agente "Contexto do usuário" usa casa, trabalho, trajetos habituais e horários. A camada B oferece "todos os dias úteis" e "Você costuma sair às 8h". O risco 2 prevê perfis sintéticos. |
| **Problema** | A recorrência contradiz D8. "Você costuma sair às 8h" exige histórico de uso que, pela D4, só existiria depois de várias interações, e a demo é de uma sessão. |
| **Recomendação** | Remover a recorrência da camada B (ou marcá-la como fora do escopo). Reescrever o agente de contexto como "lê as preferências que o próprio usuário já informou na conversa". Onde o Fluxos diz "perfil sintético", trocar por "dados informados na conversa". |

### 3.7 Entrada de origem e destino

**Gravidade: Média**

| | |
| --- | --- |
| **Spec** | D6: A é a **localização atual (placeholder)** e B é um **endereço digitado**, geocodificado. |
| **Fluxos** | Os exemplos usam nomes ("Irajá", "Praça Seca → Praça Tiradentes") e perguntas por ponto ("próximo 371 no Albano"). A camada de evidência 3 e o modo viagem dependem de **localização real**. |
| **Problema** | Se a localização de A é só um placeholder, não há como inferir embarque por localização e nem calcular a distância do usuário ao ponto. |
| **Recomendação** | No Fluxos, tratar a camada 3 e o modo viagem como **dependentes de localização simulada** e marcar como evolução. Ajustar os exemplos ao fluxo real: "Estou aqui (placeholder) e quero ir para [endereço]". |

### 3.8 Quando enviar a mensagem (distância do usuário ao ponto)

**Gravidade: Média**

| | |
| --- | --- |
| **Spec** | "Levar em consideração quando enviar a mensagem de previsão de chegada, com base na distância do usuário ao ponto, por exemplo." |
| **Fluxos** | O momento do envio é definido por TTL, ETA e prazo da vigília. **Não considera a distância do usuário ao ponto.** |
| **Problema** | Requisito explícito da Spec que o Fluxos não cobre. Esse é o requisito que **mais combina com o problema do embarque**: avisar quando o ônibus chega, mas só se o usuário ainda conseguir chegar ao ponto a tempo. |
| **Recomendação** | Acrescentar uma regra: `enviar quando ETA_do_ônibus − tempo_a_pé_do_usuário_até_o_ponto ≈ folga`. Se o usuário não consegue mais chegar a tempo, o estado vai para PERDEU antes de o ônibus passar. A distância vem do placeholder de localização (D6), então a regra precisa funcionar com um valor informado ou simulado. |

### 3.9 Incerteza da previsão

**Gravidade: Média**

| | |
| --- | --- |
| **Spec** | RF1.1 devolve **um horário previsto** de chegada. D14 pede aviso de menor precisão acima de 20 min. |
| **Fluxos** | Em toda parte, "chega entre 4 e 7 min" (faixa). Seção 2 fala em usar o histórico para dimensionar a incerteza. |
| **Problema** | A faixa não é uma saída do M1. Sem ela, as mensagens dos exemplos não podem ser geradas. O aviso de D14 não aparece no Fluxos. |
| **Recomendação** | Acrescentar ao M1 uma saída de faixa (por exemplo, quantis do erro por distância no tempo, medidos no `historico`). Incluir o aviso de D14 nas mensagens. A nota de previsão continua usando o horário único (`chegada_prevista`). |

### 3.10 Baldeação e rotas não disponíveis

**Gravidade: Média**

| | |
| --- | --- |
| **Spec** | "Fora do escopo ... rotas com baldeação", mas D7 **inclui baldeação** (até 3 km a pé) e "mostrar também rotas não disponíveis". P1 reverte a última parte. A Spec, portanto, tem uma contradição interna. |
| **Fluxos** | Sem baldeação. A máquina de estados tem um embarque e um destino (EMBARCADO → CONCLUIDA). |
| **Problema** | Com baldeação, EMBARCADO não é um estado final: depois vem outra espera. Os estados, o Guardião e o contrato de parada precisam saber o que é "destino alcançado" em uma rota com duas pernas. |
| **Recomendação** | Resolver na Spec se a baldeação entra na entrega. Se entrar, modelar a jornada como **uma sequência de pernas**, cada uma com seu ciclo AGUARDANDO → EMBARCADO, e definir EMBARCADO na perna 1 como "aguardando a perna 2". |

### 3.11 Arquitetura de agentes e modelo de IA

**Gravidade: Alta**

| | |
| --- | --- |
| **Spec** | "Agente de IA: modelo de linguagem com ferramentas" (buscar ponto, listar linhas, prever chegada, listar eventos, salvar preferência). D12: **um modelo** (deepseek/deepseek-v4.1-flash-1017, via OpenRouter, com raciocínio ligado, `reasoning_details` devolvido sem alteração). |
| **Fluxos** | Nove agentes. Cinco usam LLM (Intérprete, Contexto, Avaliador, Planejador, Notificador). |
| **Problema** | (a) Cinco papéis de LLM em 6,5 h é muito. (b) Com o raciocínio ligado, cada chamada é lenta, o que pressiona a **meta de alerta em até 2 minutos** (RF2.4), já que a cadeia de evento passa por Verificador e Avaliador. (c) Com `reasoning_details` obrigatório no histórico, vários agentes com históricos diferentes complicam a conversa. (d) A exigência de "modelo diferente" da triagem não fica atendida se o Avaliador for o mesmo deepseek que conversa, **a menos que o detector seja não-LLM** (neste caso, atende). |
| **Recomendação** | Colapsar em **um agente conversacional** (Intérprete + Contexto + Planejador + Notificador, redigindo as mensagens) com ferramentas. Manter **Correlação, Verificador e Guardião como código**, expostos como ferramentas ou serviços. Deixar o Avaliador como o único segundo papel de LLM, e **registrar o modelo usado** em cada decisão. Considerar não usar raciocínio no caminho do alerta automático. |

### 3.12 Formato dos CSVs de entrega

**Gravidade: Média**

| | |
| --- | --- |
| **Spec** | Entregas em CSV nos formatos de `referencias/`: `eventos.csv` e `decisoes.csv` (com `decisao_humana`, `operador`, `decidido_em`, `texto_final`). |
| **Fluxos** | Seção 9: o `decisoes.csv` perde as colunas humanas e ganha novas (`confianca_verificada`, `usuarios_suprimidos`, `feedback_usuarios`). |
| **Problema** | Um arquivo com colunas diferentes do modelo pode não ser lido pelos jurados como esperado. |
| **Recomendação** | Gerar o `decisoes.csv` **no formato original** (deixando as colunas humanas vazias ou preenchidas pela revisão opcional da 3.1) e gravar os campos novos em **arquivo ou tabela separados**. Em `eventos.csv`, observar que `id_veiculo` e `stop_id` podem ser vazios (como no modelo) e que a Spec pede veículo no alerta. |

### 3.13 Horários dos exemplos fora da janela dos dados

**Gravidade: Média**

| | |
| --- | --- |
| **Spec e dados** | Os arquivos de GPS cobrem **10h às 11h10** (Rio), e os pedidos são feitos às **11h10**. O modelo de eventos de referência está em torno de 14h UTC (11h Rio). |
| **Fluxos** | Os exemplos da seção 13 e da conversa 8.2 usam **07h10 a 08h30**. A camada B fala em "todos os dias úteis". |
| **Problema** | Na demo sobre o caso adicional, os horários do roteiro não existem. A Spec (D2) já avisa que o modelo é treinado em sábado de manhã. |
| **Recomendação** | Reescrever os exemplos e o plano de demonstração dentro de 10h a 11h10 (ou deixar claro que o horário é do relógio simulado e mapeado para essa janela). Retirar "dias úteis" dos exemplos. |

### 3.14 Estimativa para horário marcado

**Gravidade: Baixa**

| | |
| --- | --- |
| **Spec** | D1: para um horário marcado, mostrar **uma estimativa** pela frequência do GTFS e tempos típicos, e **trocar pela previsão ao vivo** perto do horário. |
| **Fluxos** | A conversa 8.2 cadastra "amanhã às 8h" e a vigília começa 20 min antes, sem a fase de estimativa. |
| **Problema** | Falta a mensagem de "estimativa" e a regra de troca. |
| **Recomendação** | Acrescentar o estado "ESTIMADA" (ou um rótulo no estado PLANEJADA) e a regra de transição para previsão ao vivo. |

### 3.15 Canal único no Fluxos

**Gravidade: Baixa**

| | |
| --- | --- |
| **Spec** | "Canal: só app, ou app e WhatsApp." RF4.3 envia pelos dois. |
| **Fluxos** | O Notificador envia só pelo "WhatsApp". |
| **Recomendação** | Dizer que o Notificador escreve em **um estado compartilhado** e entrega nos canais escolhidos. As respostas rápidas (`Peguei`, `Não procede`) devem funcionar nos dois, atualizando o mesmo estado. |

---

## 4. Informações que faltam no Fluxos

| # | O que falta | Por que importa | Gravidade |
| --- | --- | --- | --- |
| F1 | **Detecção de "o ônibus passou pelo ponto" em tempo real.** O cálculo de `CHEGADAS.md` (script com `numpy`) é um lote sobre arquivos | É a camada de evidência mais valorizada (7.2, camada 2) e a base do Guardião. Precisa de uma versão incremental sobre o GPS recente | Alta |
| F2 | **Quem executa o ciclo da vigília.** Não há um agendador ou laço que reavalia as vigílias a cada minuto | A meta de alerta em 2 min depende disso. A Spec também não prevê isso nos componentes | Alta |
| F3 | **Previsão do "ônibus seguinte".** Os exemplos dizem "o seguinte só passa em 25 min", mas o M1 prevê um veículo por vez | Precisa de uma função que liste os próximos veículos e suas faixas (RF3.2 cobre em parte) | Média |
| F4 | **Frequência de atualização e latência do GPS.** O GPS chega com atraso (regra de `minuto_utc`) | A cadeia Verificador → Avaliador pode confirmar com dados ainda incompletos. Falta dizer quanto atraso é aceitável | Média |
| F5 | **Mapeamento entre "vigília" e "pedido".** A Spec usa pedido, par dia-horário, ramos "agora" e "marcado" | Vocabulário diferente para a mesma coisa gera divergência entre quem lê a Spec e quem lê o Fluxos | Baixa |
| F6 | **Painel de mensagens suprimidas, botões de resposta rápida e relógio simulado** | A Spec (D5) descreve a interface como "só uma simulação que mostra as mensagens". Os botões e o painel não estão previstos e o frontend é da Luísa | Média |
| F7 | **Armazenamento do estado da jornada, dos feedbacks e do registro de decisões** | A Spec lista só "pedidos, horários marcados e preferências" | Média |
| F8 | **Privacidade e retenção** | Fluxos propõe apagar ao encerrar, a Spec não diz nada. Há localização e endereço digitado | Baixa |
| F9 | **Como os limiares de confiança foram escolhidos** | Valores como 0,6 e 0,8 não têm base. Precisam de calibração com o histórico | Média |
| F10 | **Tratamento de falha dos serviços** (geocodificação do endereço, OpenRouter fora do ar, GPS sem dados) | Em demo pública, uma falha silenciosa é pior que uma mensagem de erro clara | Baixa |

---

## 5. Lacunas da própria Spec que o Fluxos deixa visíveis

| # | Lacuna | Sugestão para a Spec |
| --- | --- | --- |
| S1 | **Não trata de quem já embarcou e continua recebendo aviso.** Era uma preocupação central do pedido original | Acrescentar um requisito em M4 (por exemplo, RF4.5): "o sistema deve parar de avisar quando o usuário embarcou, o ônibus passou ou a viagem expirou" e uma ferramenta de agente para registrar o embarque |
| S2 | **M4 não tem componente de envio proativo.** Só responde ao usuário | Declarar se o envio é por consulta ou por iniciativa do sistema, e em quais casos |
| S3 | **D11 e P3 contradizem-se** (agente de IA × pessoa) | Manter apenas a decisão vigente |
| S4 | **"Fora do escopo: baldeação" × D7 inclui baldeação** | Alinhar o escopo |
| S5 | **D7 "mostrar rotas não disponíveis" × P1 "desconsiderar"** | Manter só P1 e retirar o trecho antigo |
| S6 | **Saída de incerteza do M1** | Incluir faixa de previsão em RF1.1 |
| S7 | **Lista de ferramentas do agente incompleta** | Acrescentar: registrar embarque, consultar estado da jornada, listar próximos ônibus, cancelar acompanhamento |

---

## 6. Ajustes sugeridos, em ordem

**No Fluxos (documento de fluxos agênticos):**

1. Reorganizar as seções 5 e 13 em **níveis de entrega** alinhados a D15 (mínimo, bônus 1, bônus 2). *(3.2)*
2. Trocar "modelo externo" por "M2 (detector de eventos)" e congelar o contrato do evento. *(3.3)*
3. Adotar a definição de atraso da Spec e tratar a sobreposição com buraco. *(3.4)*
4. Remover recorrência e perfil pré-carregado dos exemplos e do agente de contexto. *(3.6)*
5. Reescrever os exemplos para o fluxo real (A = localização atual, B = endereço digitado) e dentro da janela 10h a 11h10. *(3.7, 3.13)*
6. Acrescentar a regra de envio por distância do usuário ao ponto. *(3.8)*
7. Colapsar os agentes de LLM em um agente com ferramentas e deixar o restante como código. *(3.11)*
8. Acrescentar saída de faixa e o aviso de D14. *(3.9)*
9. Definir o que muda na máquina de estados com baldeação, se ela entrar. *(3.10)*
10. Ajustar a seção 9 para manter o formato original do `decisoes.csv`. *(3.12)*

**Na Spec (para a Luísa decidir):**

1. Operador humano ou não, e corrigir D11 × P3. *(3.1, S3)*
2. Se a camada proativa e o requisito de parar de avisar entram na entrega. *(S1, S2)*
3. Corrigir as contradições internas sobre baldeação e rotas não disponíveis. *(S4, S5)*
4. Incluir faixa de previsão e novas ferramentas do agente. *(S6, S7)*

---

## 7. Decisões que dependem do time e da Luísa

1. **Operador:** manter o humano (como em P3), automatizar tudo ou ter revisão humana opcional?
2. **Escopo proativo:** o envio por iniciativa do sistema entra na entrega ou fica como bônus?
3. **Baldeação:** entra? Se sim, a jornada vira uma sequência de pernas.
4. **Tipos de evento no usuário:** só atraso, buraco e comboio, ou também desvio e viagem que não saiu (sem definição ainda)?
5. **Um agente ou vários:** colapsar em um agente conversacional com ferramentas?
6. **Localização:** o placeholder de D6 basta, ou a localização simulada precisa mover o usuário na demo?
7. **Faixa de previsão:** o M1 vai entregar faixa, além do horário único?
