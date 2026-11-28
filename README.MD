# Rio Mobility Bus

**Produção: <https://builders-day-production-9b4068f6.up.railway.app/>**

Mapa vivo dos ônibus do Rio, assistente no WhatsApp que avisa a hora de ir para o ponto e fila de triagem em que a operação da SMTR homologa cada alerta antes de ele chegar ao passageiro.

| | |
| --- | --- |
| **Time** | UFRJ Analytica |
| **Trilha** | Prefeitura do Rio · Monitor Inteligente da Mobilidade (Desafio 10, SMTR) |
| **Evento** | Builders Day Rio · 1565 × Taicor · 28/11/2026 |

## Integrantes

- Gustavo Felicidade da Costa · [LinkedIn](https://www.linkedin.com/in/gustavofelicidade/)
- Giovanni Faletti Almeida · [LinkedIn](https://www.linkedin.com/in/giovanni-faletti-almeida-976810348/)
- Luiz Antônio Ferreira Conti · [LinkedIn](https://www.linkedin.com/in/luiz-conti)
- Marcelo Henrique M R Borges · [LinkedIn](https://www.linkedin.com/in/marcelo-rieke-borges-0b7026307/)

---

## Problema

**Quem tem a dor.** Cerca de 3 milhões de passageiros por dia nos ônibus do Rio, e os mais de 200 servidores da SMTR que planejam, fiscalizam e atendem o público.

**Como se resolve hoje.** A SMTR publica o GTFS planejado e o GPS bruto dos veículos, mas não há previsão de chegada pública: o feed de *trip-updates* não existe. O passageiro espera no ponto sem saber quanto falta, olhando um horário de tabela que já não reflete a rua. Comboios, buracos de intervalo, desvios e viagens que não saíram só são apurados em D+1 ou H+3, e nada disso chega ao passageiro na hora.

**Quanto custa.** Tempo perdido no ponto, sobretudo à noite, em linhas de baixa frequência e em locais afastados. Para a gestão, eventos operacionais sem registro estruturado e sem comunicação ao público enquanto ainda podem ser contornados.

## Resumo da solução

1. **Previsão de chegada (Nível 1).** Projeta o GPS de cada ônibus no traçado da linha e soma os tempos típicos de cada trecho, aprendidos no histórico e corrigidos pela velocidade ao vivo. Acerta dentro de 2 minutos em **79,0%** dos 4.193 pedidos de teste, contra **~40%** da linha de base da SMTR. No horizonte de até 5 minutos, o acerto fica entre 94% e 98%.
2. **Detector de eventos (Nível 2).** A cada 30 s, sobre o GPS ao vivo, detecta atraso, desvio, buraco de intervalo, comboio e viagem que não saiu, guardando a evidência de cada um.
3. **Triagem com verificador humano (Nível 3).** Um agente avalia cada candidato a evento, calibra a confiança e sugere se vale avisar o público e com que texto. O operador da SMTR **aceita, ajusta ou rejeita**. Cada decisão vai para `entregas/decisoes.csv`, e o painel mede a concordância entre IA e operador (meta da Prefeitura: ≥ 85%).
4. **Passageiro.** Um assistente no WhatsApp (simulado) entende "quero ir de Copacabana para o Centro às 14h", planeja a viagem, abre uma **vigília** e avisa a hora de sair de casa. Se um alerta homologado afeta a rota, manda uma rota alternativa. Depois de "Já peguei", um guardião em código puro garante que nenhum aviso a mais seja enviado.
5. **Mapa.** O mapa vetorial roda em Rust compilado para WebAssembly, com seis estilos, 2D, 3D e globo. Mostra a frota ao vivo, os traçados das linhas, os pontos de parada, os indicadores por linha e um modo de seguir um ônibus em 3D.

---

## Como testar (jurados)

Abra <https://builders-day-production-9b4068f6.up.railway.app/>. Não precisa de login: os botões **Entrar** e **Cadastrar** funcionam sem conta, e o cadastro já vem preenchido com dados de exemplo.

**1. Passageiro no WhatsApp: planejar a viagem e receber o aviso**
1. Abra <https://builders-day-production-9b4068f6.up.railway.app/whatsapp/>.
2. Envie: `Quero ir de Copacabana para o Centro às 14h, prefiro a linha 557`.
3. **Confira:** o assistente pergunta o que falta, consulta a previsão e os eventos ativos, responde com as opções de ônibus e cria a vigília, mostrada na barra do topo.
4. Clique em **Simular vigília**. **Confira:** chega o aviso de chegada da 557, com os botões **[Já peguei]** e **[Não vou mais]**.

**2. Gestor: homologar um alerta, que chega ao passageiro com rota alternativa**
1. Em outra aba, abra a página inicial → **Gestor** → **Eventos**.
2. No card de **Desvio** da linha **557** (ou em **Simular desvio (557)**), leia a recomendação e o texto sugeridos pela IA e clique em **Aceitar IA** ou **Ajustar e Homologar**.
3. **Confira:** o indicador **Concordância IA × Operador** é atualizado na hora.
4. Volte à aba do WhatsApp. **Confira:** em poucos segundos chega o **alerta homologado pelo CCO** com a **rota alternativa** (por exemplo, a linha 550) e os botões **[Mudar para 550]**, **[Manter 557]** e **[Já peguei]**.

**3. Guardião anti-spam**
1. No WhatsApp, clique em **[Já peguei]**, depois em **Simular vigília** de novo.
2. **Confira:** nenhuma mensagem nova chega. A supressão fica registrada em `/api/vigilias`, no campo `suprimidas_guardiao` com o motivo `STATUS_EMBARCADO`.

**4. Mapa**
1. Na página inicial, escolha **Cliente** → **Entrar**.
2. **Confira:** os ônibus das linhas escolhidas andando no mapa, o ponto mais próximo de casa com o próximo ônibus e os indicadores no topo.
3. No painel da direita, troque estilo, 3D e camadas. Clique em um ônibus e em **Seguir este ônibus em 3D**.

**Para checar que é ao vivo:** <https://builders-day-production-9b4068f6.up.railway.app/api/saude> mostra o modo, a quantidade de veículos no feed GTFS-Realtime da Prefeitura, o instante da última atualização e os ciclos do detector.

---

## Arquitetura e abordagem

**Princípio:** o código determinístico mede, projeta e protege, e nunca alucina. Os agentes interpretam linguagem, julgam contexto e explicam. O humano decide o que vira alerta público.


## 2. Desenho Geral do Sistema (Arquitetura de Produção no Railway)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': { 'fontFamily': 'Inter, sans-serif', 'fontSize': '14px', 'lineColor': '#64748b'}}}%%
flowchart TB
    classDef user fill:#f1f5f9,stroke:#475569,stroke-width:2px,color:#0f172a
    classDef front fill:#eff6ff,stroke:#2563eb,stroke-width:2px,color:#1e3a8a
    classDef back fill:#eef2ff,stroke:#4f46e5,stroke-width:2px,color:#312e81
    classDef data fill:#f0fdf4,stroke:#16a34a,stroke-width:2px,color:#14532d
    classDef ai fill:#faf5ff,stroke:#9333ea,stroke-width:2px,color:#581c87
    classDef store fill:#fffbeb,stroke:#d97706,stroke-width:2px,color:#78350f

    subgraph Usuarios["Usuários"]
        PASS(["Passageiro<br/>(Cidadão)"]):::user
        GEST(["Gestor CCO<br/>(Verificador Humano)"]):::user
    end

    subgraph Frontends["Interfaces Web · Railway"]
        WEB["<b>Portal Web</b> (React + Vite)<br/>Mapa 3D · Alertas · Fila CCO"]:::front
        WAPP["<b>WhatsApp Simulado</b> (React + Vite)<br/>Chat · Vigília · Quick Replies"]:::front
    end

    subgraph Servicos["Backends · Railway"]
        RUST["<b>map-sdk</b> (Rust + Axum + Wasm)<br/>Motor de Mapa, Linhas e Frota"]:::back
        PY["<b>API Central</b> (Python + FastAPI)<br/>Chat · Rotas · Triagem · Vigílias"]:::back
    end

    subgraph Externos["Dados SMTR Rio & IA"]
        GTFS[("GTFS Planejado<br/>Shapes, Paradas, Frequências")]:::data
        GPS[("GPS Ao Vivo (GTFS-RT)<br/>ou Replay Histórico")]:::data
        LLM{{"OpenRouter LLM<br/>DeepSeek v4.1 Flash"}}:::ai
    end

    subgraph Persistencia["Estado & Auditoria"]
        DEC[("decisoes.csv<br/>Auditoria N3 · Meta >= 85%")]:::store
        VIG[("vigilias.json / usuarios.json<br/>Estado da Jornada")]:::store
    end

    PASS -->|Mapa & Alertas| WEB
    PASS -->|Chat & Push| WAPP
    GEST -->|Triagem CCO| WEB

    WEB -->|Proxy Mapa| RUST
    WEB -->|Proxy Triagem/Alertas| PY
    WAPP -->|Proxy Chat/Vigília| PY

    PY <--> GTFS
    PY <--> GPS
    PY <--> LLM
    PY --> DEC
    PY <--> VIG
```

---

## 3. Arquitetura de Agentes, Código Determinístico e Verificador Humano

> **Princípio Central:** *O código determinístico mede, projeta no traçado e protege (nunca alucina); os agentes de IA interpretam linguagem natural, julgam contexto e explicam; o humano detém a soberania de aprovação de alertas públicos.*

### 3.1 Fluxo de Triagem e Soberania Humana (CCO)

```mermaid
%%{init: {'theme': 'base', 'themeVariables': { 'fontFamily': 'Inter, sans-serif', 'fontSize': '14px', 'lineColor': '#64748b'}}}%%
flowchart LR
    classDef det fill:#eff6ff,stroke:#2563eb,stroke-width:2px,color:#1e3a8a
    classDef ai fill:#faf5ff,stroke:#9333ea,stroke-width:2px,color:#581c87
    classDef human fill:#ecfdf5,stroke:#059669,stroke-width:2.5px,color:#064e3b
    classDef store fill:#fffbeb,stroke:#d97706,stroke-width:2px,color:#78350f

    DET["<b>M2: Detector Contínuo (30s)</b><br/>Atraso · Desvio · Buraco · Comboio<br/><i>(Código Puro)</i>"]:::det
    AG_TRIA{{"<b>Agente de Triagem (N3)</b><br/>Calibra confiança, justifica<br/>e sugere texto <i>(LLM)</i>"}}:::ai
    VH{{"<b>Verificador Humano (CCO)</b><br/>Aceitar · Ajustar · Rejeitar<br/><i>(Restrito a Gestor · HTTP 403)</i>"}}:::human
    DEC[("entregas/decisoes.csv<br/>Auditoria N3")]:::store
    HOM["Eventos Homologados<br/><i>(Liberados para Agente M4 e Vigília)</i>"]:::det

    DET -->|Candidato + Evidência| AG_TRIA
    AG_TRIA -->|Recomendação + Texto| VH
    VH -->|Registra Decisão| DEC
    VH -->|Aprova Alerta Público| HOM
```

### 3.2 Fluxo Conversacional, Vigília Proativa e Guardião

```mermaid
%%{init: {'theme': 'base', 'themeVariables': { 'fontFamily': 'Inter, sans-serif', 'fontSize': '14px', 'lineColor': '#64748b'}}}%%
flowchart LR
    classDef det fill:#eff6ff,stroke:#2563eb,stroke-width:2px,color:#1e3a8a
    classDef ai fill:#faf5ff,stroke:#9333ea,stroke-width:2px,color:#581c87
    classDef guard fill:#fff7ed,stroke:#ea580c,stroke-width:2px,color:#7c2d12
    classDef out fill:#f1f5f9,stroke:#475569,stroke-width:2px,color:#0f172a

    PASS_IN(["Passageiro<br/>(Chat)"]):::out
    AG_CONV{{"<b>Agente Conversacional (M4)</b><br/>6 Tools: Geo, Rotas, Eventos,<br/>Preferências e Vigília <i>(LLM)</i>"}}:::ai

    subgraph Motores["Motores Determinísticos (Código Puro)"]
        ETA["<b>M1: Preditor ETA</b><br/>Traçado + Histórico + Tempo Real"]:::det
        ROT["<b>M3: Planejador A→B</b><br/>Diretas · 1 Baldeação · Filtros"]:::det
    end

    subgraph Protecao["Vigília & Proteção (Código Puro)"]
        MOT["<b>Motor de Vigília</b><br/>Planejada → Aguardando →<br/>Próximo → Embarcado"]:::guard
        GUARD{{"<b>Guardião Fail-Closed</b><br/>Bloqueia pós-embarque,<br/>TTL expirado e spam"}}:::guard
    end

    PASS_OUT(["WhatsApp do<br/>Passageiro"]):::out

    PASS_IN <--> AG_CONV
    AG_CONV <--> Motores
    AG_CONV -->|Cria/Atualiza Vigília| MOT
    MOT -.->|Consulta| Motores
    MOT -->|Validação obrigatória| GUARD
    GUARD -->|Push + Quick Replies| PASS_OUT
```
---
**Onde entra a decisão humana.** Nenhum alerta chega ao público sem passar pelo operador. O agente de triagem só recomenda. O operador aceita, ajusta o texto ou rejeita, e só gestores podem decidir (a API devolve HTTP 403 para os demais). Cada decisão é gravada no formato da SMTR, o que permite medir onde a IA erra.

**Como os agentes trabalham.** O agente conversacional decide sozinho quais ferramentas chamar e em que ordem: pergunta o horário quando falta, geocodifica, planeja, checa eventos e só então abre a vigília. A vigília é a manutenção do estado do passageiro, além do acompanhamento do atraso e informações de eventos que podem fazer sentido na comunicação ao passageiro. O agente de triagem recebe o evento com a evidência do GPS e devolve recomendação, confiança e texto, para revisão humana.

**Serviços no Railway** (cada um com seu `railway.json`, build pelo Railpack):

| Serviço | Pasta | O que faz |
| --- | --- | --- |
| frontend | `frontend/` | React + Vite. Serve o app e repassa `/api`, `/engine` e `/whatsapp` aos outros serviços, para o mapa ficar na mesma origem |
| map-sdk | `backend/map-sdk/` | Rust (axum). Entrega o motor do mapa em wasm (`/engine`) e as rotas de linhas, frota e indicadores |
| backend | `backend/` | FastAPI. Previsão, detector, rotas, agentes, triagem, vigílias, GPS ao vivo da Prefeitura (a cada 30 s) |
| whatsapp | `whatsapp_interface/` | WhatsApp simulado do passageiro |

**Como a IA foi usada para construir.** O time programou com assistentes de código (Claude Code, entre outros) para levantar a estrutura dos serviços, o ingestor GTFS/GPS em Rust, a integração do motor de mapa, as telas e as configurações de deploy. Os números de previsão foram medidos com o avaliador oficial do desafio. Detalhes em [docs/ARQUITETURA_E_VALIDACAO.md](docs/ARQUITETURA_E_VALIDACAO.md) e [SPEC.md](SPEC.md).

### Validação da previsão de chegada

Treino nos sábados 07 e 14/11 e teste nas 5 linhas resolvidas de 21/11, medido com `mobilidade/scripts/avaliar_previsao.py`.

| Linha | Pedidos | Linha de base | Nosso modelo |
| --- | --- | --- | --- |
| 629 | 1.158 | 45,2% | **79,4%** |
| 557 | 1.061 | 38,3% | **81,4%** |
| 483 | 708 | 26,1% | **63,6%** |
| 867 | 806 | 46,9% | **91,6%** |
| 863 | 460 | 42,6% | **74,1%** |
| **Total** | **4.193** | **~40%** | **79,0%** |

Arquivos de entrega: `entregas/previsoes-caso-principal.csv` (98,99% dos pedidos preenchidos) e `entregas/previsoes-caso-adicional.csv` (100%).

---

## O que veio pronto

Tudo que não foi escrito no dia:

- **Dados da organização:** GTFS estático, GPS histórico, chegadas observadas, pedidos de previsão e scripts de avaliação do desafio (pasta `mobilidade`). GPS ao vivo: feed GTFS-Realtime público da SMTR.
- **gpui-maps:** motor de mapa vetorial em Rust (WebGPU/WebGL2), compilado para WebAssembly em `backend/map-sdk/engine/`. O que foi feito no dia: a página, a ponte JS e a pele CSS do motor, o servidor Rust e o ingestor de dados.
- **Mapa base:** blocos do OpenFreeMap, dados do mapa © colaboradores do OpenStreetMap (ODbL), fontes Noto (OFL) e ícones Maki (CC0).
- **WhatsApp simulado:** a casca visual (moldura do aparelho, bolhas, conversa) foi adaptada de uma simulação de WhatsApp anterior. O agente de mobilidade, a vigília e as notificações foram feitos no dia.
- **Identidade visual:** cores e tipografia do portal da SMTR e do Manual de Marca Prefeitura Rio 2025. A fonte Outfit (Google Fonts) substitui a Cera Pro, que é paga.
- **Bibliotecas:** React, Vite, React Router, lucide-react, FastAPI, Uvicorn, Pydantic, NumPy, gtfs-realtime-bindings, axum, tokio, tower-http, serde, csv, zip e flate2.
- **Modelo de linguagem:** DeepSeek v4.1 Flash via OpenRouter.

## Vídeo demo

*(opcional, até 60 s)*

---

## Rodar localmente

São quatro processos. Cada pasta tem detalhes no próprio README.

```bash
# backend (FastAPI): agentes, previsão, triagem, GPS ao vivo, em :8000
cd backend
pip install -r requirements.txt
cp .env.example .env              # preencha OPENROUTER_API_KEY, ou use MODO_MOCK=1
uvicorn api:app --host 127.0.0.1 --port 8000

# map-sdk (Rust): motor do mapa e rotas do mapa, em :8080
cd backend/map-sdk && cargo run --release

# whatsapp, em :8090
cd whatsapp_interface && npm install && npm run build
PORT=8090 BACKEND_URL=http://127.0.0.1:8000 npm run start

# frontend, em :5173 (repassa /api, /engine e /whatsapp aos serviços acima)
cd frontend && npm install && npm run dev
```

Abra <http://localhost:5173>.

- **Sem chave de API:** `MODO_MOCK=1 uvicorn api:app --port 8000`. Teste ponta a ponta no terminal: `cd backend && python demo_mock.py`. Roteiro completo em [COMO_RODAR.md](COMO_RODAR.md).
- **Limite da Prefeitura:** quem compartilha o mesmo IP (o Wi-Fi do evento, por exemplo) divide o limite de 5 requisições por segundo. O backend consulta o GPS a cada 30 s. Para não somar consultas, use o modo replay: `REPLAY_GPS=<arquivo .jsonl.gz> REPLAY_INICIO=2026-11-21T13:20:00Z`.

## Deploy (Railway)

| Serviço | Root Directory | Config File | Variáveis |
| --- | --- | --- | --- |
| backend | `backend` | `/backend/railway.json` | `PORT=8080`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_REASONING` |
| map-sdk | `backend/map-sdk` | `/backend/map-sdk/railway.json` | `PORT=8080` |
| whatsapp | `whatsapp_interface` | `/whatsapp_interface/railway.json` | `PORT=8090`, `BACKEND_URL` |
| frontend | `frontend` | `/frontend/railway.json` | `MAP_SDK_URL`, `BACKEND_URL`, `WHATSAPP_URL` (endereços `*.railway.internal` dos outros serviços) |

- **Domínio público:** só o frontend precisa de um. O app conversa com o motor do mapa dentro de um iframe, o que exige a mesma origem, e por isso o frontend repassa as chamadas aos outros serviços.
- **Config File:** o caminho é absoluto a partir da raiz do repositório e não segue o Root Directory.

## API (principais rotas)

| Rota | Serviço | O que faz |
| --- | --- | --- |
| `POST /api/chat` | backend | conversa com o agente (`usuario_id`, `mensagem`, `lat`/`lon` opcionais) |
| `GET /api/rotas` | backend | rotas A→B com próximos ônibus |
| `GET /api/aovivo/veiculos` | backend | posição atual dos ônibus (GPS ao vivo) |
| `GET /api/aovivo/ponto/{stop_id}` | backend | próximas chegadas previstas no ponto |
| `GET /api/triagem` | backend | fila do verificador humano, com métricas de concordância |
| `POST /api/triagem/{id}/decidir` | backend | aceitar, ajustar ou rejeitar (só gestor) |
| `GET /api/vigilias` | backend | vigílias e supressões do guardião |
| `GET /api/saude` | backend | modo, veículos no feed, última atualização, ciclos do detector |
| `GET /api/linhas`, `/api/linhas/{servico}` | map-sdk | linhas, traçados, pontos e indicadores |
| `GET /api/frota`, `/api/rede.geojson` | map-sdk | frota da janela de replay e rede completa |
| `/engine/*` | map-sdk | motor do mapa (wasm) |

Mais rotas em [backend/readme.md](backend/readme.md) e [COMO_RODAR.md](COMO_RODAR.md).

## Regerar o motor do mapa e os dados

```bash
cd backend/map-sdk
# motor: precisa do checkout do gpui-maps, do alvo wasm32 e do wasm-bindgen-cli 0.2.127
GPUI_MAPS=~/Documents/kognilabs/gpui-maps ./scripts/build-engine.sh
# dados: precisa da pasta `mobilidade` do desafio e do comando `xz`
cargo run --release -- ingest <pasta mobilidade>
```

O erro `xcrun: unable to find utility "metal"` só aparece no build **nativo** do gpui-maps. O projeto usa o build web (wasm), que não precisa do Metal.

---

Fonte dos dados: **Secretaria Municipal de Transportes (SMTR), Prefeitura do Rio de Janeiro**.
