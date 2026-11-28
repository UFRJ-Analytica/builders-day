import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// O app conversa com o motor do mapa dentro do iframe /engine/, e isso exige a
// MESMA origem. Por isso o frontend repassa as chamadas aos dois backends, em
// desenvolvimento (`vite`) e em produção (`vite preview`, no Railway):
//   map-sdk (Rust)     /engine e as rotas do mapa em /api
//   backend (FastAPI)  agente, rotas, geocodificação e /whatsapp
const alvo = (url: string) => ({ target: url, changeOrigin: true });
// changeOrigin: o Host vai com o domínio de destino. A rede privada não liga,
// mas uma URL pública do Railway só é roteada com o Host certo.
const mapa = alvo(process.env.MAP_SDK_URL ?? 'http://localhost:8080');
const backend = alvo(process.env.BACKEND_URL ?? 'http://localhost:8000');
// O WhatsApp simulado é outro serviço (whatsapp_interface), servido na raiz:
// /whatsapp/x daqui vira /x lá. Sem WHATSAPP_URL, cai no backend como antes.
const whatsapp = process.env.WHATSAPP_URL
  ? { ...alvo(process.env.WHATSAPP_URL), rewrite: (p: string) => p.replace(/^\/whatsapp/, '') || '/' }
  : backend;

// A primeira chave que casa vence: as do FastAPI vêm antes do /api genérico.
const proxy = {
  '/api/chat': backend,
  '/api/rotas': backend,
  '/api/geocodificar': backend,
  '/api/usuarios': backend,
  '/api/saude': backend,
  '/api/aovivo': backend,
  '/api/triagem': backend,
  '/api/vigilias': backend,
  '/api/notificacoes': backend,
  '/whatsapp': whatsapp,
  '/api': mapa,
  '/engine': mapa,
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { host: true, allowedHosts: true, proxy },
});
