# Monitor da Mobilidade · Builders Day Rio

Mapa vivo dos ônibus do Rio (Desafio 10 da SMTR): frontend React com a identidade da Prefeitura, um assistente de IA no WhatsApp (simulado) que diz quando passa o próximo ônibus de A até B, e um backend FastAPI com o modelo de previsão de chegada.

**Servidor único: FastAPI** (`backend/api.py`). Ele entrega a API do mapa (as mesmas rotas do antigo servidor Rust, lidas de `backend/map-sdk/data/bundle.json.gz`), a previsão de chegada, a busca de rotas, o agente conversacional, o motor do mapa (`/engine`), o frontend (`/`) e a simulação de WhatsApp (`/whatsapp/`). O código Rust de `backend/map-sdk` fica para regerar o bundle (`map-sdk ingest`).

Especificação: [docs/especificacao.md](docs/especificacao.md). Detalhes do backend: [backend/readme.md](backend/readme.md).

```
frontend/            React + Vite (landing gestor/cliente, login, cadastro, app com mapa)
whatsapp_interface/  simulação de WhatsApp: passageiro conversa com o assistente (POST /api/chat)
backend/api.py       servidor FastAPI (tudo em uma porta)
backend/mapa.py      rotas do mapa (/api/meta, /api/linhas, /api/frota, /api/eventos...)
backend/previsao/    modelo de chegada, GTFS, GPS ao vivo (GTFS-RT), rotas A→B, geocodificação
backend/agente/      agente (DeepSeek via OpenRouter) com ferramentas
backend/map-sdk/     SDK de mapa em Rust (gera o bundle; não roda no deploy)
  src/               servidor (axum): /api, /engine, e o frontend compilado
  src/ingest.rs      GTFS + GPS do desafio -> data/bundle.json.gz
  engine/            motor gpui-maps compilado para wasm (commitado; vai direto no deploy)
  shell/             a ponte (JS) e a pele (CSS) da página do motor
  data/              bundle.json.gz: 494 linhas, 4.072 veículos, chegadas e eventos
```

## Rodar

```bash
# 1. frontends (uma vez, ou a cada mudança)
cd frontend && npm install && npm run build && cd ..
cd whatsapp_interface && npm install && npx vite build && cd ..

# 2. servidor (API + mapa + frontends) em http://localhost:8000
cd backend
pip install -r requirements.txt
cp .env.example .env               # preencha OPENROUTER_API_KEY
uvicorn api:app --port 8000
```

Abra http://localhost:8000 (mapa) e http://localhost:8000/whatsapp/ (assistente).
Para desenvolver o frontend com recarga: `cd frontend && MAP_SDK_URL=http://localhost:8000 npm run dev`.

## Deploy (Railway)

Três serviços, cada um com o seu `railway.json` (Railpack):

| Serviço | Pasta | Início |
| --- | --- | --- |
| backend (FastAPI) | `backend/` | `uvicorn api:app --host :: --port $PORT` · defina `OPENROUTER_API_KEY` |
| map-sdk (Rust) | `backend/map-sdk/` | `./bin/map-sdk serve` |
| frontend (Vite) | `frontend/` | `npm run start`, repassando `/api/*` e `/engine` (ver `frontend/vite.config.ts`, `MAP_SDK_URL` e `BACKEND_URL`) |

O backend FastAPI também serve sozinho as rotas do mapa, o `/engine` e os frontends compilados (`frontend/dist`, `whatsapp_interface/dist`), útil para rodar tudo em uma porta localmente.

## Sobre o erro `xcrun: unable to find utility "metal"`

Ele aparece ao compilar o gpui-maps **nativo** (janela macOS, shaders Metal). Este projeto não passa por aí: o mapa roda no navegador (wasm, WebGPU com fallback WebGL2). Se quiser rodar os exemplos nativos do gpui-maps nesta máquina:

```bash
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
xcodebuild -downloadComponent MetalToolchain
```

## Regerar o motor e os dados

```bash
cd backend/map-sdk
# motor: precisa do checkout do gpui-maps, do alvo wasm32 e do wasm-bindgen-cli 0.2.127
GPUI_MAPS=~/Documents/kognilabs/gpui-maps ./scripts/build-engine.sh
# dados: precisa da pasta `mobilidade` do desafio e do comando `xz`
cargo run --release -- ingest ~/Documents/kognilabs/analytica/builders-day-rio/mobilidade
```

## Arquitetura Agêntica, Verificador Humano e Roteiro de Teste

- **Especificação completa:** [SPEC.md](SPEC.md) · **Guia detalhado de execução e mocks:** [COMO_RODAR.md](COMO_RODAR.md) · **Planos incrementais:** [docs/planos/README.md](docs/planos/README.md)
- **Fluxos implementados:**
  1. **Fluxo 1 (Agente Conversacional — WhatsApp/Web):** Colhe origem, destino, horário de partida e preferências, consulta o modelo de ETA (`backend/previsao/`), checa eventos ativos (`consultar_eventos_ativos`) e ativa a **Vigília**.
  2. **Fluxo 2 (Vigília Proativa + Guardião Determinístico):** Dispara previsão de chegada com botões rápidos (`[Já peguei]`, `[Não vou mais]`). O **Guardião** (código puro, sem LLM) suprime qualquer aviso após o estado `EMBARCADO`.
  3. **Fluxo 3 (Nível 3 — Agente de Triagem + Verificador Humano CCO):** Na tela `/app/eventos`, o operador revisa candidatos dos 5 tipos de evento da SMTR avaliados pelo Modelo B (LLM), clica em `Aceitar`, `Ajustar` ou `Rejeitar`, grava em `entregas/decisoes.csv` (medindo concordância IA × Operador, meta ≥ 85%) e dispara automaticamente o alerta homologado + **rota alternativa** para passageiros impactados no `/whatsapp/`.

### Como testar rapidamente (Jurados / Local)
1. **Teste Mock E2E no terminal (sem chave de API):** `cd backend && py -3.11 demo_mock.py`
2. **Servidor unificado em Modo Mock:** `cd backend && MODO_MOCK=1 uvicorn api:app --host 0.0.0.0 --port 8000`
3. Abra `http://localhost:8000/whatsapp/` (crie vigília na linha `557` e clique em `Simular vigília`) e `http://localhost:8000/` → **Gestor → Eventos** (homologue o desvio da `557` e veja a rota alternativa `550` chegar no WhatsApp).

## API

Além das rotas abaixo: `POST /api/chat`, `GET /api/rotas`, `GET /api/geocodificar`, `GET /api/saude`, `GET /api/triagem`, `POST /api/triagem/{id}/avaliar`, `POST /api/triagem/{id}/decidir`, `GET /api/notificacoes/{uid}`, `POST /api/vigilias/{uid}/acao`, `POST /api/usuarios/{uid}/perfil` (ver `backend/readme.md` e `COMO_RODAR.md`).

| Rota | O que devolve |
| --- | --- |
| `GET /api/meta` | janela do replay, contagens, linhas em destaque |
| `GET /api/linhas` | todas as linhas com indicadores (veículos, velocidade, intervalo, comboios, buracos) |
| `GET /api/linhas/{servico}` | traçados e pontos de parada |
| `GET /api/linhas/{servico}/replay` | GPS em resolução cheia (linhas 483, 557, 629, 863, 867) |
| `GET /api/linhas/{servico}/chegadas` | chegadas observadas por ponto |
| `GET /api/rede.geojson` | a rede inteira, simplificada |
| `GET /api/frota` | os 4.072 veículos da janela, um ponto a cada ~45 s |
| `GET /api/eventos` | comboios e buracos de intervalo detectados |
| `POST /api/clientes` | guarda o cadastro (memória; POC) |

Os dados são de sábado, 21/11/2026, 10h–11h30. O "tempo real" do mapa é o replay dessa janela. Fonte dos dados: **SMTR, Prefeitura do Rio de Janeiro**.
