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
const regexCache = new Map<string, RegExp>();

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
  const cached = regexCache.get(template);
  if (cached) return cached;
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
  const compiled = new RegExp(rx);
  regexCache.set(template, compiled);
  return compiled;
}

const DHOLUO_PHRASE_FALLBACKS: Array<[RegExp, string]> = [
  [/\bend of file\b/g, "gik mar fayil"],
  [/\bend of line\b/g, "gik mar layn"],
  [/\bindentation change\b/g, "lokruok mar thuolo"],
  [/\bkeyword\b/g, "wach maduong'"],
  [/\bexpected\b/g, "ne idwaro"],
  [/\bfound\b/g, "oyudore"],
  [/\bunknown\b/g, "ok ong'ere"],
  [/\bsyntax\b/g, "chano mar ndiko"],
  [/\bruntime\b/g, "kinde mar ringo"],
  [/\bsemantic\b/g, "tiend ndiko"],
  [/\blexical\b/g, "kido mar weche"],
  [/\bassertion\b/g, "pim mar adier"],
  [/\bline\b/g, "layn"],
  [/\bof type\b/g, "mar kit"],
  [/\bhas no member\b/g, "onge gi e iye"],
  [/\bargument\(s\)\b/g, "gik"],
  [/\bneeds a number, got\b/g, "dwaro namba, to oyudo"],
  [/\bneeds a string, got\b/g, "dwaro wach, to oyudo"],
  [/\bneeds a non-empty list of numbers\b/g, "dwaro jolist mar namba ma ok nono"],
];

export function translate(msg: string, lang?: string | null): string {
  if (!lang || lang === "en") return msg;
  const catalog = loadCatalog();
  if (catalog) {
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
  }
  if (lang === "luo") {
    let out = msg;
    for (const [rx, rep] of DHOLUO_PHRASE_FALLBACKS) {
      out = out.replace(rx, rep);
    }
    return out;
  }
  return msg;
}

export function severityToDholuo(severity: string): string {
  if (severity === "warning") return "siem";
  if (severity === "error") return "ketho";
  return severity;
}

export function kindToDholuo(kind: string): string {
  switch (kind) {
    case "lexical":
      return "kido";
    case "syntax":
      return "chano";
    case "semantic":
      return "tiend";
    case "runtime":
      return "ringo";
    case "assertion":
      return "pim";
    case "timeout":
      return "kinde";
    default:
      return kind;
  }
}

export function hintToDholuo(hint: string): string {
  const exact: Record<string, string> = {
    "Verify the condition passed to test.assert(...) evaluates to 'adier'.":
      "Non ni pim mar test.assert(...) duoko 'adier'.",
    "Check for an infinite 'kinde' loop or long-running recursion.":
      "Non ka luor mar 'kinde' ok rum kata tich luongore nyaka chieng'.",
  };
  if (exact[hint]) return exact[hint];
  return hint
    .replace(/^Syntax:/, "Chik ndiko:")
    .replace(/^Abuya uses Dholuo-inspired keywords: use /, "Abuya tiyo gi Dholuo: ti gi ")
    .replace(/ instead of /g, " kar ")
    .replace(/^Declare variables with /, "Ket gi manyien gi ")
    .replace(/^Declare /, "Ket ")
    .replace(/^Replace leading tabs with 4 spaces per block level\.$/, "Ti gi thuolo 4 kar tab e chak blok.")
    .replace(/^Place /, "Ket ");
}
