import fs from "node:fs";
import path from "node:path";

const CATALOG_PATH = path.resolve(process.cwd(), "terminology", "messages.json");

interface MessageEntry {
  en: string;
  translation: string | null;
}

interface MessageCatalog {
  languages?: Record<string, MessageEntry[]>;
}

let cachedCatalog: MessageCatalog | null | undefined;

function loadCatalog(): MessageCatalog | null {
  if (cachedCatalog !== undefined) return cachedCatalog;
  try {
    cachedCatalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf-8")) as MessageCatalog;
  } catch {
    cachedCatalog = null;
  }
  return cachedCatalog;
}

function compileTemplate(template: string): RegExp {
  const parts = template.split(/\{(\d+)\}/);
  let rx = "^";
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) {
      rx += parts[i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else {
      rx += "(.+?)";
    }
  }
  rx += "$";
  return new RegExp(rx);
}

export function translate(msg: string, lang?: string | null): string {
  if (!lang || lang === "en") return msg;
  const catalog = loadCatalog();
  if (!catalog) return msg;
  const entries = catalog.languages?.[lang] ?? [];
  for (const e of entries) {
    if (!e.translation) continue;
    const m = compileTemplate(e.en).exec(msg);
    if (m) {
      let out = e.translation;
      for (let i = 1; i < m.length; i++) {
        out = out.replaceAll(`{${i - 1}}`, m[i]);
      }
      return out;
    }
  }
  return msg;
}
