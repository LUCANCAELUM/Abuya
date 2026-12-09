import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ELECTRON_APP_CONFIG = {
  name: "Abuya Studio",
  preloadEntry: path.join(__dirname, "main.js"),
  defaultUrl: "http://127.0.0.1:3000",
} as const;
