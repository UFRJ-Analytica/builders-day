# Um serviço só no Railway: o servidor Rust (backend/map-sdk) entrega a API,
# o motor do mapa (wasm, já compilado em backend/map-sdk/engine) e o frontend.

FROM node:22-slim AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json ./
COPY frontend/src ./src
RUN npm run build

FROM rust:1-slim-bookworm AS api
WORKDIR /app
COPY backend/map-sdk/Cargo.toml backend/map-sdk/Cargo.lock ./
COPY backend/map-sdk/src ./src
RUN cargo build --release --locked

FROM debian:bookworm-slim
WORKDIR /app
COPY --from=api /app/target/release/map-sdk /app/map-sdk
COPY backend/map-sdk/engine /app/engine
COPY backend/map-sdk/data /app/data
COPY --from=web /app/frontend/dist /app/web
# O wasm vai comprimido uma vez aqui; o servidor entrega o .gz pronto.
RUN gzip -9 -k -f /app/engine/gpui_maps_web_bg.wasm
ENV MAP_SDK_ENGINE=/app/engine \
    MAP_SDK_DATA=/app/data/bundle.json.gz \
    FRONTEND_DIST=/app/web
EXPOSE 8080
CMD ["/app/map-sdk", "serve"]
