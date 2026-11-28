# Um serviço só no Railway: o FastAPI (backend/api.py) entrega a API (mapa, previsão,
# rotas e agente), o motor do mapa (wasm, já compilado em backend/map-sdk/engine),
# o frontend React e a simulação de WhatsApp.
# O servidor Rust (backend/map-sdk) fica só para regerar data/bundle.json.gz (`map-sdk ingest`).

FROM node:22-slim AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json ./
COPY frontend/src ./src
RUN npm run build

FROM node:22-slim AS zap
WORKDIR /app/whatsapp_interface
COPY whatsapp_interface/package.json whatsapp_interface/package-lock.json ./
RUN npm ci
COPY whatsapp_interface/index.html whatsapp_interface/vite.config.ts whatsapp_interface/tsconfig.json ./
COPY whatsapp_interface/src ./src
RUN npx vite build

FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend ./backend
RUN mkdir -p /app/entregas
COPY --from=web /app/frontend/dist ./frontend/dist
COPY --from=zap /app/whatsapp_interface/dist ./whatsapp_interface/dist
# O wasm vai comprimido uma vez aqui; o FastAPI entrega o .gz pronto.
RUN gzip -9 -k -f backend/map-sdk/engine/gpui_maps_web_bg.wasm
# Monta o cache da rede GTFS no build, para a partida caber no healthcheck.
RUN cd backend && python -c "from previsao.gtfs import carrega_rede; from previsao.extras import carrega_extras; carrega_extras(carrega_rede())"
WORKDIR /app/backend
ENV PYTHONUNBUFFERED=1
EXPOSE 8080
# OPENROUTER_API_KEY vem das variáveis do serviço no Railway.
CMD ["sh", "-c", "uvicorn api:app --host 0.0.0.0 --port ${PORT:-8080}"]
