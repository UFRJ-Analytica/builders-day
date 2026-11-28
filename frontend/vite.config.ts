import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Em desenvolvimento o servidor Rust (backend/map-sdk) roda em :8080 e o Vite
// repassa /api e /engine para ele: o iframe do mapa fica na mesma origem do
// app, como em produção.
const alvo = process.env.MAP_SDK_URL ?? 'http://localhost:8080';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': alvo, '/engine': alvo } },
});
