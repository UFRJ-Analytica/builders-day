# Especificação Funcional e Arquitetural: Monitor Inteligente da Mobilidade
## Sistema Agêntico de Notificação Proativa, Roteamento e Observabilidade Operacional com Governança Human-in-the-Loop (SMTR Rio)

> **Documento de Especificação Técnica e Funcional**  
> **Repositório:** `builders-day` · **Trilha Mobilidade (Desafio 10 SMTR)**  
> **Status:** Especificação Base com Verificador Humano Integrado e Pontos `[EM ABERTO]`  
> **Versão:** 2.0.0 — 28 de Novembro de 2026  

---

## 1. Visão Geral e Contexto de Negócio

### 1.1 O Problema da Cidade
Diariamente, cerca de **3 milhões de passageiros** utilizam o sistema de transporte público por ônibus no município do Rio de Janeiro. Uma das maiores fricções na experiência do cidadão carioca é a **incerteza do tempo de espera no ponto**:
- A Prefeitura do Rio (SMTR) possui os dados de planejamento geométrico e operacional via **GTFS** (`shapes.txt`, `stops.txt`, `frequencies.txt`).
- A cidade recebe telemetria contínua via **GPS** de mais de 4.000 veículos simultâneos a cada ~10–30 segundos.
- No entanto, essas duas fontes historicamente operam desconectadas em tempo real. O cidadão no ponto de ônibus consulta horários teóricos de tabela que frequentemente já não refletem a realidade operacional, enquanto eventos de tráfego, comboios, desvios ou quebras de viagem só são apurados retroativamente.

### 1.2 Objetivo do Produto e os Três Níveis da SMTR
Construir uma solução integrada de mobilidade inteligente centrada no cidadão e no gestor público, cumprindo os três níveis de maturidade estipulados pelo Desafio da SMTR:
1. **Nível 1 (Previsão de Chegada - ETA):** Capacidade preditiva de estimar o instante de chegada de um veículo a um ponto específico da sua linha com erro inferior a 2 minutos em 90% dos casos.
2. **Nível 2 (Detector de Eventos Operacionais):** Detecção minuto a minuto de anormalidades na rede (Atraso severo, Viagem que não saiu, Mudança de itinerário/desvio, Comboio e Buraco de intervalo) com evidências de telemetria auditáveis.
3. **Nível 3 (Agente de Triagem com Verificador Humano - Human-in-the-Loop):** Um segundo modelo de inteligência avalia cada alerta gerado, calibra o grau de confiança e recomenda se vale avisar o público e com que redação. **Um operador humano (Verificador CCO / Time) aceita, rejeita ou ajusta** a recomendação da IA, e cada decisão fica formalmente registrada para auditoria e medição da meta da Prefeitura (**$\ge 85\%$ de concordância entre IA e operador**).

### 1.3 Pilares da Experiência
1. **Comunicação Proativa e Conversacional:** Canal dinâmico (WhatsApp e Chat Web) conduzido por um **motor agêntico** que orienta o passageiro, vigia a viagem e o avisa no momento exato em que deve se dirigir ao ponto.
2. **Mitigação Homologada em Eventos Bloqueantes:** Capacidade agêntica de, após homologação humana do evento, calcular e propor instantaneamente uma rota alternativa viável antes que o passageiro fique retido no ponto.
3. **Observabilidade e Triagem na Web:** Interface Web robusta e de alta fidelidade visual (React + Rust/Wasm Map Engine) que provê mapa vetorial da frota em tempo real, painel de indicadores e a **Fila de Triagem Operacional** para o Verificador Humano.

### 1.4 Premissas de Arquitetura e Desacoplamento
- **Modelos de Previsão de Chegada (ETA) e Detecção de Eventos:** Estão **abstraídos** nesta especificação como serviços/APIs de contrato bem definido. Seus algoritmos analíticos, heurísticas de projeção ortogonal e limiares de confiança são especificados e governados em módulos dedicados (ex: [backend/DEFINICAO_EVENTOS.md](file:///C:/Users/nb1_l/Documents/Giovanni/analytica/builders_day/builders-day/backend/DEFINICAO_EVENTOS.md)).
- **Pontos em Aberto:** Detalhes de implementação específicos, parâmetros estendidos de preferências do usuário e provedores de infraestrutura estão formalmente assinalados como `[EM ABERTO]` para refinamento progressivo.

---

## 2. Atores do Sistema e Canais de Acesso

```mermaid
flowchart TD
    subgraph Atores["Atores do Sistema"]
        P["Passageiro / Cidadão"]
        VH["Verificador Humano (Operador CCO / Time)"]
    end

    subgraph Canais["Canais de Interação"]
        WAPP["WhatsApp (Clone / Interface Conversacional)"]
        WEB_P["Web App: Visão Passageiro (Mapa + Rotas)"]
        WEB_CCO["Web App: Painel CCO (Mapa + Fila de Triagem de Eventos)"]
    end

    subgraph Camada_Triagem["Governança de Alertas (Nível 3)"]
        TRIA_AGENT["Agente de Triagem Inteligente (Modelo B)"]
        FILA_CCO["Fila de Decisões Humanas"]
        LOG_DEC["decisoes.csv (Auditável SMTR)"]
    end

    subgraph Core["Plataforma Central de Vigília"]
        AGENT_ORQ["Motor Agêntico (Conversação & Vigília)"]
        GUARD["Guardião Determinístico da Jornada"]
        ROUTER["Planejador de Rotas"]
        MAP_SRV["Servidor de Mapa & Telemetria (Rust Map-SDK)"]
    end

    subgraph Servicos_Abstratos["Módulos Abstraídos (Contratos de Integração)"]
        ETA_MOD["Serviço de Previsão de Chegada (ETA Engine)"]
        EVT_MOD["Serviço Detector de Eventos Operacionais (Nível 2)"]
    end

    P -->|Conversa & Notificações| WAPP
    P -->|Busca Visual & Acompanhamento| WEB_P
    VH -->|Revisão, Ajuste e Aprovação| WEB_CCO

    WEB_CCO <--> FILA_CCO
    EVT_MOD -->|Candidatos a Evento| TRIA_AGENT
    TRIA_AGENT -->|Recomendação + Minuta de Texto| FILA_CCO
    FILA_CCO -->|Decisão: Aceitou / Rejeitou / Ajustou| LOG_DEC
    FILA_CCO -->|Evento Homologado + Texto Final| AGENT_ORQ

    WAPP <--> AGENT_ORQ
    WEB_P <--> ROUTER
    WEB_P <--> MAP_SRV
    WEB_CCO <--> MAP_SRV

    AGENT_ORQ --> GUARD
    AGENT_ORQ <--> ROUTER
    AGENT_ORQ <--> ETA_MOD
    GUARD -->|Notificação Segura| WAPP
```

### 2.1 Atores
1. **Passageiro / Cidadão:** 
   - Usuário diário do transporte público que necessita saber quando seu ônibus vai passar, qual linha atende melhor às suas preferências e como reagir caso ocorra um bloqueio no itinerário.
2. **Verificador Humano (Operador do CCO / SMTR / Time):**
   - Agente humano responsável pela governança de alertas. Avalia as recomendações emitidas pela IA de Triagem, chancela a divulgação pública e ajusta a comunicação para garantir que nenhuma mensagem enganosa ou alarmista atinja a população.

### 2.2 Canais de Acesso
1. **Canal Conversacional (WhatsApp / Chat Web):**
   - Canal de atrito zero para o passageiro. Focado em mensagens curtas, claras e proativas com botões de resposta rápida (`Quick Replies`).
2. **Interface Web Robustecida (Visão Dual):**
   - Construída sobre tecnologia de alta performance (frontend React/Vite com engine de mapa vetorial em Rust/Wasm), provendo:
     - *Modo Passageiro:* Busca de itinerários, seleção de pontos em mapa e acompanhamento ao vivo do ônibus na linha.
     - *Modo Gestor / CCO:* Visão macro da cidade com os mais de 4.000 ônibus renderizados, filtros por linha, estatísticas de velocidade, intervalo (headway) e a **Fila de Triagem Operacional (Human-in-the-Loop)**.

---

## 3. Especificação dos Três Fluxos de Negócio Principais

```mermaid
sequenceDiagram
    autonumber
    actor U as Passageiro
    participant CA as Agente Conversacional
    participant MA as Agente de Monitoramento (Vigília)
    participant RT as Planejador de Rotas
    participant ETA as Motor de ETA (Abstraído)
    participant EVT as Motor de Eventos (Nível 2)
    participant TA as Agente de Triagem (Nível 3)
    actor VH as Verificador Humano (CCO)
    participant LOG as decisoes.csv
    participant GD as Guardião da Jornada

    Note over U,CA: FLUXO 1: Definição de Viagem e Preferências
    U->>CA: "Vou de Copacabana para Rio das Pedras hoje às 14h, prefiro a linha 557"
    CA->>RT: Consultar itinerários (Origem, Destino, Horário: 14h, Pref: Linha 557)
    RT-->>CA: Itinerário selecionado (Parada Embarque P1, Linha 557, Parada Desembarque)
    CA->>U: "Combinado! Saída às 14h via Linha 557. Quer que eu vigie sua viagem?"
    U->>CA: [Sim, ativar vigília]
    CA->>MA: Criar Vigília (Estado: PLANEJADA, Partida: 14h00, Linha: 557, Ponto: P1)

    Note over MA,GD: FLUXO 2: Notificação Proativa de Chegada (T - 15 min)
    MA->>ETA: Consultar previsão de chegada da Linha 557 no ponto P1
    ETA-->>MA: Chegada estimada entre 14h08 e 14h12 (veículo C30075)
    MA->>GD: Validar autorização de envio (Estado: AGUARDANDO, Ponto não ultrapassado)
    GD-->>MA: Envio Autorizado
    MA->>U: "Seu ônibus Linha 557 chega entre 14h08 e 14h12 no seu ponto. Hora de ir!" [Peguei] [Não vou]

    Note over EVT,LOG: FLUXO 3: Detecção, Triagem e Decisão Humana (Nível 3)
    EVT-->>TA: Alerta Candidato: Linha 557 em Desvio Crítico (Ponto P1 fora do trajeto)
    TA->>TA: Avaliar confiança analítica (0.82) e redigir texto sugerido
    TA->>VH: Apresentar Card na Fila de Triagem Web (Recomendação: AVISAR)
    VH->>LOG: Decisão Humana: "ajustou" (Operador edita texto e homologa desvio)
    
    Note over MA,U: FLUXO 3: Mitigação e Rota Alternativa ao Passageiro
    VH-->>MA: Evento Homologado + Texto Final Aprovado
    MA->>RT: Buscar rota de contingência para o destino do passageiro
    RT-->>MA: Rota Alternativa: Caminhar 200m até P2 e pegar Linha 550 (ETA: 14h15)
    MA->>GD: Validar autorização de envio (Usuário ainda aguardando no ponto)
    GD-->>MA: Envio Autorizado
    MA->>U: "Alerta CCO: Linha 557 com desvio em São Conrado. Sugestão: pegue a 550 no ponto da Rua X em 7 min. Deseja mudar?" [Mudar de Rota] [Manter]
    U->>MA: [Mudar de Rota]
    MA->>MA: Atualizar Vigília para Linha 550 no ponto P2
```

---

### 3.1 Fluxo 1: Comunicação de Entrada, Destino, Horário e Preferências

#### 3.1.1 Entrada de Dados pelo Passageiro
O passageiro fornece, via linguagem natural (no WhatsApp/chat) ou formulário (na Web):
1. **Origem:** Endereço, ponto de referência ou geolocalização atual.
2. **Destino:** Ponto de interesse ou endereço de chegada.
3. **Horário de Partida Desejado:** Horário em que o passageiro planeja sair de casa ou do trabalho (ex: "quero sair às 14h00").
4. **Preferências do Usuário:**
   - **Preferência de Linha (Definida):** O usuário pode indicar linhas prediletas (ex: "prefiro pegar o 557").
   - **Outras Preferências:** `[EM ABERTO]` (ver Seção 6 para parâmetros candidatos).

#### 3.1.2 Processamento do Sistema
1. O **Intérprete Conversacional** higieniza a mensagem e extrai as entidades estruturadas.
2. O sistema aciona o módulo de roteamento para associar a origem e destino aos pontos de parada oficiais do GTFS (`stops.txt`) mais convenientes, priorizando a linha declarada na preferência.
3. O sistema calcula a janela de deslocamento a pé da origem até o ponto de embarque.
4. O sistema apresenta o resumo ao usuário e solicita o consentimento para ativar a **Vigília da Viagem**.
5. Uma vez confirmado, o estado da jornada nasce como `PLANEJADA`.

---

### 3.2 Fluxo 2: Comunicação Proativa da Previsão de Chegada (Cenário Regular)

#### 3.2.1 Regra de Disparo Temporal (Gatilho)
O sistema não sobrecarrega o usuário com avisos imediatos se a viagem for programada para horas à frente. O gatilho de notificação proativa atua com antecedência inteligente calculada pela fórmula:

$$T_{\text{disparo}} = T_{\text{partida\_desejada}} - T_{\text{caminhada\_ponto}} - \Delta_{\text{antecedencia}}$$

- Por padrão, a janela de notificação antecipada ($\Delta_{\text{antecedencia}}$) é de **15 minutos** (configurável pelo passageiro).
- Ao atingir $T_{\text{disparo}}$, o estado da vigília transiciona para `AGUARDANDO`.

#### 3.2.2 Consulta e Redação do Alerta
1. O sistema consulta a interface do **Serviço de Previsão de Chegada (ETA)** para a linha e ponto combinados.
2. O retorno inclui o instante previsto com faixa de incerteza (ex: "entre 14h08 e 14h12").
3. A mensagem é formatada de forma concisa e humanizada, orientando o usuário a iniciar seu deslocamento.
4. São anexados botões de ação rápida: `[Peguei]` e `[Não vou mais]`.

#### 3.2.3 Resolução do "Problema do Embarque" (Anti-Spam)
Para impedir que o sistema continue enviando alertas para quem já está dentro do coletivo:
- **Camada 1 (Confirmação Explícita):** O usuário clica em `[Peguei]`. O estado da jornada muda imediatamente para `EMBARCADO`, suspendendo novos alertas de espera.
- **Camada 2 (Detecção Física pelo Traçado):** Se o usuário não respondeu, o sistema monitora a telemetria do veículo notificado. Assim que o ônibus cruza a coordenada da parada ao longo do traçado geométrico (`CHEGADAS.md`), a vigília invalida avisos de chegada.
- **Camada 3 (Janela TTL):** Toda notificação possui um tempo de vida útil (Time To Live). Expirado o TTL, mensagens enfileiradas são descartadas.

---

### 3.3 Fluxo 3 (Alternativo): Detecção, Governança Human-in-the-Loop e Rota Alternativa

O fluxo alternativo trata anomalias na malha que impactem a viagem planejada. Ele combina a **triagem algorítmica (Nível 3)**, a **validação soberana do Verificador Humano** e a **mitigação pró-ativa de rotas**.

#### 3.3.1 Ingestão e Classificação de Impacto do Evento
O Detector de Eventos (Nível 2) sinaliza anomalias. O **Agente de Triagem (Nível 3 / Modelo B)** avalia a ocorrência:

| Categoria do Evento | Critério de Classificação | Severidade | Ação da IA de Triagem | Decisão do Verificador Humano |
| :--- | :--- | :--- | :--- | :--- |
| **Evento Bloqueante** | Desvio de itinerário que suprima o ponto de embarque/desembarque do usuário; ou viagem programada cancelada no terminal. | **Alta** | Recomenda `avisar`, gera minuta de alerta e identifica pontos suprimidos. | Revisa traçado no mapa e **Aceita** ou **Ajusta** texto para disparo imediato. |
| **Atraso Crítico / Buraco** | Retenção severa ou intervalo superior a $2\times$ a mediana que adie a chegada em $>10$ a $15\text{ min}$. | **Média** | Recomenda `avisar` com nova faixa temporal de chegada. | **Aceita** recomendação ou **Rejeita** se souber de viatura extra a caminho. |
| **Comboio** | Dois veículos operando juntos sem comprometer o tempo de espera do passageiro imediato. | **Baixa** | Recomenda `nao_avisar` ao público geral. | **Aceita** recomendação padrão (mantido apenas para controle CCO). |

#### 3.3.2 O Circuito de Decisão do Verificador Humano (CCO)
1. O alerta é apresentado na **Fila de Triagem Web** com: linha, tipo de evento, confiança, mapa do desvio e texto sugerido pela IA.
2. O **Verificador Humano** tem três comandos imediatos:
   - `Aceitar`: Concorda com a recomendação e texto da IA (`decisao_humana = "aceitou"`).
   - `Ajustar`: Homologa o aviso, mas edita o texto ou altera o direcionamento (`decisao_humana = "ajustou"`, grava `texto_final`).
   - `Rejeitar`: Conclui que o evento é falso positivo ou irrelevante (`decisao_humana = "rejeitou"`).
3. **Registro Imediato:** A decisão é persistida no arquivo `decisoes.csv` no formato oficial da SMTR.
4. **Política de Fallback por Timeout (Emergência):** Se o operador não atuar em até **90 segundos** em um evento bloqueante crítico com confiança $\ge 0.85$, o sistema aciona o despacho preventivo com a marcação `decisao_humana = "timeout_auto"`, impedindo que o cidadão fique desamparado na rua.

#### 3.3.3 Proposição de Rota Alternativa ao Passageiro
1. Uma vez homologado o evento bloqueante ou atraso crítico (`avisar` ou `ajustou`), o **Agente de Monitoramento e Vigília** correlaciona as vigílias ativas cujos pontos de embarque ou desembarque foram afetados.
2. O **Planejador de Rotas** calcula opções de contingência:
   - *Alternativa 1:* Linha direta compartilhando o mesmo corredor.
   - *Alternativa 2:* Caminhada curta até parada próxima com linha ativa.
   - *Alternativa 3:* Integração modal (ex: Metrô/BRT).
3. O Agente redige a mensagem utilizando o `texto_final` aprovado pelo humano:
   > *"Alerta Operacional CCO: A Linha 557 teve alteração de itinerário e não atenderá sua parada. Sugerimos a Linha 550 com embarque na Parada B (250m de distância) com chegada prevista em 8 minutos."*
4. O passageiro interage via botões de ação:
   - `[Aceitar Rota Alternativa]`: A vigília é atualizada para a nova linha/parada com acompanhamento contínuo.
   - `[Manter Viagem Original]`: O sistema registra a preferência e silencia notificações secundárias.

---

## 4. Arquitetura Agêntica e Divisão de Responsabilidades

```mermaid
classDiagram
    class VerificadorHumano {
        +String operador_id
        +String nome
        +revisarAlerta(DecisaoTriagem alerta)
        +aceitar(id_evento)
        +rejeitar(id_evento, motivo)
        +ajustar(id_evento, novo_texto)
    }

    class AgenteTriagem {
        +String modelo_triagem
        +avaliarEvento(EventoOperacional evt) DecisaoTriagem
        +calcularConfiancaTriagem(EventoOperacional evt) Float
        +sugerirTextoAviso(EventoOperacional evt) String
    }

    class DecisaoTriagem {
        +String id_evento
        +DateTime avaliado_em
        +String recomendacao
        +String texto_sugerido
        +String justificativa
        +String decisao_humana
        +String texto_final
        +DateTime decidido_em
    }

    class GuardiaoJornada {
        +validarEnvio(VigiliaViagem vigilia, Mensagem msg) Boolean
        -verificarEstadoPermite(EstadoJornada estado) Boolean
        -verificarOnibusPassou(String veiculo_id, String stop_id) Boolean
        -verificarAntiSpam(String usuario_id) Boolean
    }

    class AgenteMonitoramento {
        +cicloVerificacaoVigilias()
        +processarEventoHomologado(DecisaoTriagem decisao)
        +proporRotaAlternativa(VigiliaViagem vigilia) Itinerario
    }

    AgenteTriagem --> DecisaoTriagem
    VerificadorHumano --> DecisaoTriagem : homologa
    DecisaoTriagem --> AgenteMonitoramento : alimenta
    AgenteMonitoramento --> GuardiaoJornada : valida envio
```

### 4.1 Papéis do Elenco Agêntico e do Verificador Humano

| Componente | Natureza | Responsabilidade Principal | Ferramentas / Interfaces |
| :--- | :--- | :--- | :--- |
| **Agente Conversacional** | LLM (Prompt de Intenção) | Atendimento em linguagem natural via WhatsApp/Web, extração semântica de entidades de viagem e preferências. | `buscar_paradas()`, `consultar_linhas()` |
| **Agente de Triagem (Nível 3)** | LLM / Heurística (Modelo B) | Atua como copiloto do CCO: analisa candidatos a eventos, avalia a confiança de telemetria e sugere conduta e redação. | `carregar_parametros_config()`, `avaliar_historico_linha()` |
| **Verificador Humano** | **Pessoa (Time / CCO)** | **Soberania Decisória:** Aceita, rejeita ou ajusta alertas. Garante a conformidade da comunicação pública. | **Painel Web CCO:** Fila de cards, mapa comparativo, editor de texto. |
| **Agente de Monitoramento & Vigília** | Agente Reativo / Raciocínio | Acompanha o ciclo de vida das vigílias ativas e orquestra a proposição de rotas alternativas em caso de eventos aprovados. | `obter_eta()`, `calcular_rota_contingencia()` |
| **Guardião da Jornada** | **Código Puro (Sem LLM)** | **Proteção Fail-Closed:** Impede spam, notificações pós-embarque ou envio de alertas expirados. | Regras booleanas, cálculo de projeção ortogonal no traçado. |

---

## 5. Contratos Abstratos de Serviços Externos

### 5.1 Contrato: Serviço de Previsão de Chegada (ETA Engine)
- **Descrição:** Serviço analítico/preditivo que estima o instante de chegada de um veículo ou linha em uma determinada parada.
```typescript
interface PedidoPrevisao {
  feita_em: string;        // ISO-8601 UTC (ex: "2026-11-28T14:00:00Z")
  linha: string;           // Código da linha (ex: "557")
  id_veiculo?: string;     // Identificador do veículo (opcional)
  stop_id: string;         // Identificador do ponto de parada GTFS
}

interface RespostaPrevisao {
  chegada_prevista: string; // ISO-8601 UTC estimado
  janela_minutos: {
    min: number;            // Limite inferior (ex: 4 minutos)
    max: number;            // Limite superior (ex: 7 minutos)
  };
  confianca: number;        // Grau de confiança (0.00 a 1.00)
  veiculo_atribuido: string;// Veículo estimado (ex: "C30075")
}
```

### 5.2 Contrato: Serviço de Detecção de Eventos Operacionais (Nível 2)
- **Descrição:** Motor analítico minuto a minuto que sinaliza anormalidades na malha viária (baseado na especificação de 5 eventos da SMTR: Comboio, Buraco de Intervalo, Mudança de Itinerário, Atraso e Viagem que não Saiu).
```typescript
interface EventoOperacional {
  id_evento: string;        // UUID do evento
  detectado_em: string;     // ISO-8601 UTC
  tipo: "comboio" | "buraco" | "desvio" | "atraso" | "viagem_nao_saiu";
  servico: string;          // Linha afetada (ex: "557")
  id_veiculo?: string;      // Veículo causador/associado
  stop_id?: string;         // Ponto de referência inicial do evento
  descricao: string;        // Descrição sumarizada
  evidencia: string;        // Evidência de telemetria auditável
  confianca: number;        // Grau de confiança analítico (0.00 a 1.00)
  trecho_afetado?: {
    stop_ids_suprimidos: string[]; // Pontos que deixam de ser atendidos no desvio
    duracao_estimada_min?: number;
  };
}
```

---

## 6. Pontos Formalmente Deixados em Aberto `[EM ABERTO]`

### 6.1 `[EM ABERTO]` Catálogo Estendido de Preferências do Usuário
- **Atualmente Definido:** Preferência por **Linha de ônibus específica**.
- **Itens em Aberto para Expansão:**
  1. *Acessibilidade Motora:* Priorizar veículos com elevador para PCD e piso baixo.
  2. *Conforto Térmico:* Exigência estrita de ar-condicionado em operação.
  3. *Tolerância a Caminhada:* Limite máximo de deslocamento a pé (ex: 300m vs 800m).
  4. *Aversão a Baldeação:* Preferência por viagem direta mais lenta vs viagem rápida com 1 integração.

### 6.2 `[EM ABERTO]` Parâmetros Finos de Tolerância para Contingência de Rota
- **Atualmente Definido:** Supressão de parada gera contingência imediata; atrasos expressivos geram sugestão de rota.
- **Itens em Aberto:**
  1. O limiar exato em minutos de atraso adicional que dispara o recálculo automático de rota alternativa (ex: threshold fixo de 12 min vs proporcional a 50% do tempo de viagem).
  2. Política de apresentação de rotas alternativas pagas/intermodais (ex: sugerir metrô ou trem caso o ônibus atrase mais de 20 minutos).

### 6.3 `[EM ABERTO]` Mecanismo de Mensageria e Conexão de Produção no WhatsApp
- **Atualmente Definido:** Interface simulada / clone de WhatsApp com duas pontas (Cliente e Business) rodando em Web/React (`whatsapp_interface/`).
- **Itens em Aberto:**
  1. Seleção do provedor final de API em produção (Meta Cloud API oficial vs Twilio vs Z-API).
  2. Protocolo de autenticação e identificação de usuário anônimo (vincular vigília ao MSISDN/telefone do usuário ou token temporário de sessão).

### 6.4 `[EM ABERTO]` Persistência e Sincronização de Estado de Vigílias em Alta Escala
- **Atualmente Definido:** Máquina de estados em memória / sessão local para testes do hackathon.
- **Itens em Aberto:**
  1. Escolha do barramento de estado distribuído para milhões de vigílias (Redis Streams vs PostgreSQL com triggers espaciais PostGIS).
  2. Estratégia de reidratação de vigílias em caso de reinicialização dos containers de backend.

---

## 7. Interface Web: Painel do Passageiro & Fila de Triagem do Gestor (CCO)

A interface Web desenvolvida em React/TypeScript com motor Rust/Wasm cumpre um papel fundamental de visualização e controle operacional:

### 7.1 Visão Passageiro
- **Seleção Interativa:** Busca visual de itinerários clicando diretamente no mapa vetorial.
- **Rastreamento Visual do Ônibus:** Renderização em tempo real do veículo aproximando-se da parada.
- **Deep Link WhatsApp:** Botão para transferir a rota planejada diretamente para a vigília do WhatsApp.

### 7.2 Visão Gestor / Verificador Humano (CCO)
- **Fila de Triagem Operacional (Human-in-the-Loop):**
  - Painel com cards dos eventos candidatos pendentes de revisão.
  - Informações de suporte: linha, tipo de anomalia, evidência de GPS, confiança calculada e minuta de texto gerada pela IA.
  - Visualização gráfica simultânea: traçado oficial em azul e pings do veículo fora do trajeto em vermelho.
  - Controles de ação rápida:
    - Botão `[Aceitar]`: Homologa o envio em 1 clique.
    - Botão `[Ajustar]`: Permite ao operador editar a mensagem antes de despachá-la aos passageiros.
    - Botão `[Rejeitar]`: Descarta o alerta e registra a justificativa operacional.
- **Indicador de Concordância em Tempo Real:** Exibe o percentual cumulativo de concordância entre o operador e a IA, monitorando o cumprimento da meta de 85% da Prefeitura.

---

## 8. Trilha de Auditoria Oficial (`decisoes.csv`) e Métricas de Sucesso

### 8.1 Registro Auditável Oficial (`decisoes.csv`)
Toda decisão humana de triagem é registrada rigorosamente no formato de [modelo-decisoes.csv](file:///C:/Users/nb1_l/Documents/Giovanni/analytica/builders_day/builders-day-rio/mobilidade/referencias/modelo-decisoes.csv):

```csv
id_evento,avaliado_em,modelo_triagem,confianca_triagem,recomendacao,texto_sugerido,justificativa,decisao_humana,operador,decidido_em,texto_final
```

| Campo | Tipo | Descrição |
| :--- | :--- | :--- |
| `id_evento` | String | Identificador do evento gerado pelo detector Nível 2. |
| `avaliado_em` | ISO-8601 UTC | Instante em que a IA de triagem processou o evento. |
| `modelo_triagem` | String | Identificador do modelo avaliador (diferente do detector, ex: `gemini-2.5-flash`). |
| `confianca_triagem` | Float (0.00-1.00) | Grau de certeza atribuído pelo modelo de triagem. |
| `recomendacao` | Enum | `avisar` ou `nao_avisar`. |
| `texto_sugerido` | String | Minuta de texto proposta pela IA para o público. |
| `justificativa` | String | Argumentação analítica baseada nas políticas de envio. |
| `decisao_humana` | Enum | **`aceitou`**, **`rejeitou`** ou **`ajustou`** (ou `timeout_auto`). |
| `operador` | String | Nome ou identificação da pessoa do time/CCO que decidiu. |
| `decidido_em` | ISO-8601 UTC | Instante em que o operador clicou no botão de decisão. |
| `texto_final` | String | Texto efetivamente chancelado que será despachado aos passageiros. |

### 8.2 Métricas de Impacto no Negócio e Avaliação do Desafio
1. **Taxa de Concordância Homem-Máquina (Meta SMTR $\ge 85\%$):**
   $$\text{Concordância} = \frac{N_{\text{aceitou}}}{N_{\text{total\_avaliados}}} \times 100\%$$
2. **Tempo de Resposta de Alerta (Meta SMTR $\le 2$ minutos):**
   Tempo transcorrido entre a ocorrência física da anomalia no GPS e a aprovação humana final do alerta.
3. **Eficácia de Contingência:**
   Percentual de passageiros retidos por eventos bloqueantes que optaram por rotas alternativas sugeridas e completaram sua viagem.
4. **Precisão Anti-Spam do Guardião:**
   Percentual de mensagens indevidas suprimidas após o embarque do passageiro (meta: 0% de spam).
