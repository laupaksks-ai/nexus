import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const root = path.resolve(__dirname, "..");

export default defineConfig(({ command }) => ({
  root: __dirname,
  plugins: [react()],
  // In dev, Vite serves the compositions' assets itself; in production Express serves public/.
  publicDir: command === "serve" ? path.join(root, "public") : false,
  server: {
    port: 5179,
    fs: { allow: [root] },
    proxy: { "/api": "http://127.0.0.1:5178", "/exports": "http://127.0.0.1:5178" },
  },
  build: { outDir: path.join(__dirname, "dist"), emptyOutDir: true, chunkSizeWarningLimit: 4000 },
}));
