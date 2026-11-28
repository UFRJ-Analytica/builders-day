/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

/* O motor local recusa Host/Origin diferentes do próprio, de propósito e sem
   CORS. Por isso o navegador chama caminhos relativos (/api/...) e o servidor
   do Vite encaminha, reescrevendo a origem. Só loopback é aceito: um alvo
   externo é erro de configuração, não um modo de uso. */
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost):(\d{4,5})$/;
const PORT = 5190;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const target = env.MOBILIDADE_API_TARGET ?? "http://127.0.0.1:8000";
  if (!LOOPBACK.test(target)) throw new Error(`Proxy permitido somente para loopback; recebido ${target}`);
  // Produção (`npm run start` no Railway): `vite preview` repassa /api ao
  // backend FastAPI pela rede privada. A regra de loopback acima vale só para
  // o servidor de desenvolvimento.
  const backend = env.BACKEND_URL ?? "http://127.0.0.1:8000";
  return {
    base: "./",
    preview: {
      host: true,
      allowedHosts: true,
      proxy: { "/api/": { target: backend, changeOrigin: true } },
    },
    plugins: [react()],
    server: {
      port: PORT,
      host: "127.0.0.1",
      proxy: {
        "/api/": {
          target,
          changeOrigin: true,
          configure(proxy) {
            (proxy as unknown as { on: (event: string, listener: (request: { setHeader: (name: string, value: string) => void }) => void) => void })
              .on("proxyReq", (proxyReq) => proxyReq.setHeader("origin", target));
          },
          bypass(req, res) {
            const allowed = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
            const origin = req.headers.origin;
            if (!allowed.includes(req.headers.host ?? "") || (origin && !allowed.some((h) => origin === `http://${h}`))) {
              res.statusCode = 403;
              res.end("Origem não permitida");
              return false;
            }
          },
        },
      },
    },
    test: { environment: "node", include: ["src/**/*.test.ts", "src/**/*.test.tsx"] },
  };
});
