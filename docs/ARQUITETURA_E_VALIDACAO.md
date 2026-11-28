# Validação do Modelo Preditivo & Arquitetura de Agentes — Monitor Inteligente da Mobilidade

> Documento técnico de apoio para avaliação e apresentação (Builders Day Rio · Desafio 10 SMTR).  
> Todos os números abaixo foram medidos diretamente com o avaliador oficial `builders-day-rio/mobilidade/scripts/avaliar_previsao.py`.

---

## 1. Dados de Validação do Modelo de Chegada (M1 — ETA)

### 1.1 Protocolo Honesto (Zero Vazamento)
- **Treino:** apenas os sábados **07/11** e **14/11** (`tempos_val.json`).
- **Teste (fora da amostra):** as **5 linhas resolvidas de 21/11** (`629`, `557`, `483`, `867`, `863`), totalizando **4.193 chegadas observadas**, respeitando estritamente o corte temporal (`datetime < feita_em` e `minuto_utc < feita_em`).
- **Métrica oficial da Prefeitura:** percentual de previsões com erro absoluto **$\le 2$ minutos**.

### 1.2 Resultado Oficial (Modelo vs. Baseline SMTR)

| Linha | Pedidos (`n`) | Baseline SMTR | **Nosso Modelo** | Ganho | Erro Mediano | Acerto `< 5 min` | Acerto `5–10 min` | Acerto `10–20 min` |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **629** (Irajá – Saens Peña) | 1.158 | 45,2% | **79,4%** | +34,2 p.p. | 0,88 min | **94%** | 73% | 66% |
| **557** (Rio das Pedras – Copacabana) | 1.061 | 38,3% | **81,4%** | +43,1 p.p. | 0,88 min | **97%** | 89% | 66% |
| **483** (Penha – General Osório) | 708 | 26,1% | **63,6%** | +37,5 p.p. | 1,32 min | **94%** | 71% | 37% |
| **867** (Barra de Guaratiba – Campo Grande) | 806 | 46,9% | **91,6%** | +44,7 p.p. | 0,49 min | **98%** | 92% | 76% |
| **863** (Rio das Pedras – Barra da Tijuca) | 460 | 42,6% | **74,1%** | +31,5 p.p. | 1,08 min | **96%** | 73% | 56% |
| **TOTAL PONDERADO** | **4.193** | **~39,9%** | **79,0%** | **+39,1 p.p.** | **~0,88 min** | **94–98%** | **71–92%** | **37–76%** |

> **Destaque para o Pitch:** No horizonte mais crítico para o passageiro (**`< 5 min`**, quando ele está decidindo se sai de casa para o ponto), o modelo atinge **94% a 98% de acerto dentro de 2 minutos** em todas as 5 linhas — **superando a meta de 90% da Prefeitura**.

---

### 1.3 Generalização em Dados Genéricos (*Cold-Start* — Sem Histórico do Trecho ou da Linha)

Para responder *"o quão bem ele funciona em dados genéricos / linhas nunca vistas / fora da janela de treino?"*, rodamos o mesmo modelo **zerando completamente `trechos` e `vel_shape`** (usando apenas `vel_global` + projeção ortogonal no traçado GTFS + fator dinâmico de velocidade ao vivo):

| Linha | Baseline SMTR | **Modo Genérico (Cold-Start)** | **Modelo Completo (`tempos_val.json`)** | Erro Mediano (Genérico) |
| :---: | :---: | :---: | :---: | :---: |
| **629** | 45,2% | **76,4%** (+31,2 p.p.) | 79,4% | 0,93 min |
| **557** | 38,3% | **52,6%** (+14,3 p.p.) | 81,4% | 1,88 min |
| **483** | 26,1% | **46,0%** (+19,9 p.p.) | 63,6% | 2,41 min |
| **867** | 46,9% | **63,3%** (+16,4 p.p.) | 91,6% | 1,43 min |
| **863** | 42,6% | **46,1%** (+3,5 p.p.) | 74,1% | 2,35 min |
| **TOTAL** | **~39,9%** | **59,4% (+19,5 p.p.)** | **79,0% (+39,1 p.p.)** | — |

**Leitura de Engenharia:**
1. **+19,5 p.p. de ganho vêm puramente da física e generalizam para qualquer linha/horário** (projeção ortogonal no traçado GTFS + limpeza de GPS + fator de velocidade ao vivo). Mesmo sem nunca ter visto a linha antes, o modelo bate o baseline em **5 de 5 linhas**.
2. **+19,6 p.p. adicionais** (de 59,4% → **79,0%**) vêm do aprendizado de tempos típicos por trecho (`tempos.json`).
3. **Fora da janela de sábado de manhã**, o sistema aplica automaticamente o fator de correção ao vivo da própria linha (`Planejador._fatores`), adaptando o tempo típico ao trânsito real do momento.

### 1.4 Cobertura dos Arquivos Oficiais de Entrega
- `entregas/previsoes-caso-principal.csv`: **42.052 / 42.480** pedidos preenchidos (**98,99%**)
- `entregas/previsoes-caso-adicional.csv`: **226 / 226** pedidos preenchidos (**100,00%**)

---

## 2. Desenho Geral do Sistema (Arquitetura de Produção no Railway)

```mermaid
flowchart TB
    subgraph Usuarios["Usuários"]
        PASS["Passageiro (Cidadão)"]
        GEST["Gestor / Verificador Humano (CCO)"]
    end

    subgraph Frontends["Interfaces Web (Railway · Railpack)"]
        WEB["Frontend React + Vite\n(Mapa 3D, Cadastro/Casa, Alertas, Fila CCO)"]
        WAPP["WhatsApp Simulado (React + Vite)\n(Chat, Barra de Vigília, Quick Replies)"]
    end

    subgraph Servicos["Backends (Railway · Railpack)"]
        RUST["map-sdk (Rust + Axum + Wasm)\n/engine/* · /api/linhas · /api/frota"]
        PY["Backend FastAPI (Python · api.py)\n/api/chat · /api/rotas · /api/triagem\n/api/vigilias · /api/notificacoes · /api/usuarios"]
    end

    subgraph Dados["Fontes de Dados (SMTR Rio)"]
        GTFS["GTFS Planejado\n(shapes, stops, frequencies)"]
        GPS["GPS Ao Vivo (GTFS-RT)\nou Replay Histórico"]
        LLM["OpenRouter LLM\n(DeepSeek v4.1 Flash)"]
    end

    subgraph Persistencia["Artefatos e Estado"]
        DEC["entregas/decisoes.csv\n(Auditoria Nível 3 · Meta >= 85%)"]
        VIG["vigilias.json & usuarios.json\n(Estado da Jornada + Casa)"]
    end

    PASS -->|Mapa, Casa, Alertas| WEB
    PASS -->|Chat & Notificações| WAPP
    GEST -->|Fila de Triagem CCO| WEB

    WEB -->|Proxy /api/linhas, /engine| RUST
    WEB -->|Proxy /api/triagem, /api/usuarios, /whatsapp| PY
    WAPP -->|Proxy /api/chat, /api/notificacoes, /api/vigilias| PY

    PY <--> GTFS
    PY <--> GPS
    PY <--> LLM
    PY --> DEC
    PY <--> VIG
```

---

## 3. Arquitetura de Agentes, Código Determinístico e Verificador Humano

> **Princípio Central:** *O código determinístico mede, projeta no traçado e protege (nunca alucina); os agentes de IA interpretam linguagem natural, julgam contexto e explicam; o humano detém a soberania de aprovação de alertas públicos.*

```mermaid
flowchart LR
    subgraph Deterministico_N1_N2["Camada Determinística (Código Puro · Sem LLM)"]
        ETA["M1: Preditor ETA\n(shape_id + tempos típicos + fator ao vivo)"]
        ROT["M3: Planejador A->B\n(diretas, 1 baldeação, linhas_evitadas)"]
        DET["M2: Detector Contínuo (30s)\n(atraso, desvio, buraco, comboio, nao_saiu)"]
    end

    subgraph Agentes_IA["Camada Agêntica (LLM + Tools · OpenRouter DeepSeek)"]
        AG_CONV["Agente Conversacional (M4)\n6 Tools: geocodificar, planejar_viagem,\nconsultar_eventos_ativos, salvar_preferencias,\nregistrar_pedido, atualizar_status_vigilia"]
        AG_TRIA["Agente de Triagem (Nível 3 · Modelo B)\nAvalia candidato, calibra confiança,\nescreve justificativa e texto_sugerido"]
    end

    subgraph Humano["Human-in-the-Loop (Soberania CCO)"]
        VH["Verificador Humano (Gestor)\nAceitar | Ajustar | Rejeitar\n(HTTP 403 se não for gestor)"]
    end

    subgraph Protecao_Push["Vigília Proativa & Guardião (Código Puro)"]
        MOT["Motor de Vigília\n(PLANEJADA -> AGUARDANDO ->\nONIBUS_PROXIMO -> EMBARCADO)"]
        GUARD["Guardião Determinístico\n(Fail-Closed: bloqueia pós-embarque,\nTTL expirado e cooldown anti-spam)"]
    end

    DET -->|Candidato + Evidência| AG_TRIA
    AG_TRIA -->|Recomendação + Texto| VH
    VH -->|Grava entregas/decisoes.csv| MOT
    VH -->|Eventos Homologados| AG_CONV

    AG_CONV <--> ETA
    AG_CONV <--> ROT
    AG_CONV -->|Cria/Atualiza Vigília| MOT

    MOT <--> ETA
    MOT <--> ROT
    MOT -->|Valida antes de todo envio| GUARD
    GUARD -->|Notificação + Quick Replies| PASS_OUT["WhatsApp do Passageiro"]
```

---

## 4. Ciclo Ponta a Ponta (Fluxos 1, 2 e 3 + Guardião)

```mermaid
sequenceDiagram
    actor P as Passageiro (WhatsApp)
    participant AC as Agente Conversacional
    participant MV as Motor de Vigília
    participant DC as Detector Contínuo (30s)
    participant AT as Agente de Triagem (Modelo B)
    actor G as Gestor CCO (Web)
    participant GD as Guardião (Código Puro)

    Note over P,AC: FLUXO 1 — Intenção, Horário (sempre perguntado) e Casa
    P->>AC: "Quero ir para o Centro"
    AC->>P: "Para qual horário você quer sair?"
    P->>AC: "Às 14h, prefiro o 557"
    AC->>MV: Planeja rota (usando Casa) + ativa Vigília (Linha 557 · AGUARDANDO)

    Note over MV,GD: FLUXO 2 — Aviso Proativo de Chegada
    MV->>GD: Validar envio de ETA (estado=AGUARDANDO)
    GD-->>MV: AUTORIZADO
    MV->>P: "Linha 557 chega entre 4 e 7 min" [Já peguei] [Não vou mais]

    Note over DC,G: FLUXO 3 — Evento Ao Vivo + Verificador Humano + Rota Alternativa
    DC->>AT: Detecta DESVIO ao vivo na 557 (>100m do shape)
    AT->>G: Card na Fila CCO (Recomendação: AVISAR + texto sugerido)
    G->>MV: Clica [Aceitar / Ajustar] -> grava entregas/decisoes.csv
    MV->>GD: Recalcula rota excluindo 557 (Linha 550) e valida envio
    GD-->>MV: AUTORIZADO
    MV->>P: "Alerta CCO: desvio na 557. Sugestão: Linha 550" [Mudar para 550] [Já peguei]

    Note over P,GD: PROTEÇÃO ANTI-SPAM (Problema do Embarque)
    P->>MV: Clica [Já peguei] -> estado = EMBARCADO
    MV->>GD: Nova tentativa de envio
    GD-->>MV: SUPRIMIDO (STATUS_EMBARCADO) — registrado em log auditável
```
