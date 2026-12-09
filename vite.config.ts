import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

// Oberfläche liegt in web/, gebaut wird nach web/dist (liefert der Server aus).
// Beim Entwickeln (npm run dev) leitet Vite /api und /ws an den Server auf Port 8585 weiter.
export default defineConfig({
  root: "web",
  plugins: [preact()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8585",
      "/ws": { target: "ws://localhost:8585", ws: true },
    },
  },
});
