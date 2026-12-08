import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  root: path.resolve(import.meta.dirname, "ide"),
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@ide": path.resolve(import.meta.dirname, "ide/src"),
    },
  },
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/client"),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    hmr: false,
  },
});
