import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  // Относительные пути: сборка работает и из корня домена, и из подпапки
  // (например, https://user.github.io/repo/), и с локального диска.
  base: "./",
  plugins: [react(), tailwindcss(), viteSingleFile()],
  // Дев-сервер слушает все интерфейсы и принимает запросы с любого хоста,
  // чтобы сборку можно было открывать через туннели и превью-домены.
  server: { host: '0.0.0.0', allowedHosts: true },
  preview: { host: '0.0.0.0', allowedHosts: true },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@engine": path.resolve(__dirname, "src/engine/index.ts"),
    },
  },
});
