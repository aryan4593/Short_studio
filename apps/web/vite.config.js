import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const appDirectory = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  esbuild: { target: "es2022" },
  build: { target: "es2022" },
  envDir: resolve(appDirectory, "../.."),
  resolve: { alias: { "@": resolve(appDirectory, "src") } },
  plugins: [react(), tailwindcss()],
});
