import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    cors: true,
    // Let a tunnel hostname (cloudflared / ngrok) reach the dev server
    allowedHosts: true,
    proxy: {
      // Browser calls /ollama/... on the same origin; Vite forwards to local Ollama.
      // That way one public tunnel to port 5174 carries both the app and the model.
      "/ollama": {
        target: "http://localhost:11434",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/ollama/, ""),
        configure: (proxy) => {
          // Ollama rejects unknown browser origins; the proxy call is server-side, so drop it
          proxy.on("proxyReq", (proxyReq) => proxyReq.removeHeader("origin"));
        },
      },
    },
  },
});
