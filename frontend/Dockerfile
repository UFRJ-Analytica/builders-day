# Serviço "frontend" no Railway (Root Directory: frontend).
# Build do Vite + Caddy servindo o SPA e repassando /api e /engine para o
# backend pela rede privada. O repasse é obrigatório: o app fala com o motor
# do mapa dentro do iframe /engine/, e isso exige a MESMA origem.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src
RUN npm run build

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
