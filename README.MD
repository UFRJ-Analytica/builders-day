# Monitor da Mobilidade · Builders Day Rio

Mapa vivo dos ônibus do Rio (Desafio 10 da SMTR): frontend React com a identidade da Prefeitura e um SDK de mapa em Rust.

```
frontend/            React + Vite (landing gestor/cliente, login, cadastro, app com mapa)
backend/map-sdk/     SDK de mapa em Rust
  src/               servidor (axum): /api, /engine, e o frontend compilado
  src/ingest.rs      GTFS + GPS do desafio -> data/bundle.json.gz
  engine/            motor gpui-maps compilado para wasm (commitado; vai direto no deploy)
  shell/             a ponte (JS) e a pele (CSS) da página do motor
  data/              bundle.json.gz: 494 linhas, 4.072 veículos, chegadas e eventos
whatsapp_interface/  mock do WhatsApp (próxima etapa)
```

## Rodar

```bash
# 1. servidor Rust (API + motor do mapa) em :8080
cd backend/map-sdk && cargo run --release

# 2. frontend em :5173 (repassa /api e /engine para :8080)
cd frontend && npm install && npm run dev
```

Ou tudo em uma porta só, como em produção: `cd frontend && npm run build`, depois `cargo run --release` em `backend/map-sdk` e abra http://localhost:8080.

## Deploy (Railway)

Um serviço só, pelo `Dockerfile` da raiz (`railway.json` já aponta para ele e para o healthcheck `/api/health`). O contêiner compila o frontend e o servidor; o motor wasm e os dados já estão no repositório, então o deploy não depende do checkout do gpui-maps nem de toolchain wasm.

```bash
railway init && railway up
```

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

## API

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

Os dados são de sábado, 21/11/2026, 10h–11h30. O "tempo real" do mapa é o replay dessa janela.
