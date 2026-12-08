import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";

export interface CustomThemeDefinition {
  id: string;
  label: string;
  base: "vs-dark" | "vs" | "hc-black";
  isDark: boolean;
  variables: Record<string, string>;
  monacoRules: Array<{ token: string; foreground?: string; background?: string; fontStyle?: string }>;
  monacoColors: Record<string, string>;
  sourcePath: string;
  removable: boolean;
}

export interface LoadedPluginEntry {
  manifest: Record<string, unknown>;
  code: string;
  sourcePath: string;
  removable: boolean;
}

export interface InstallResultSummary {
  ok: boolean;
  installedPlugins: Array<{ id: string; name: string; version: string }>;
  installedThemes: Array<{ id: string; label: string }>;
  message: string;
}

const MAX_REMOTE_BYTES = 10 * 1024 * 1024;

export function getUserExtensionDirs(): { baseDir: string; pluginDir: string; themeDir: string } {
  const baseDir = path.join(os.homedir(), ".abuya-ide");
  return {
    baseDir,
    pluginDir: path.join(baseDir, "plugins"),
    themeDir: path.join(baseDir, "themes"),
  };
}

export function sanitizeExtensionId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\.(zip|json|js|mjs|cjs)$/i, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return cleaned || `ext-${Date.now()}`;
}

function isZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05);
}

function normalizeHexColor(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  if (/^rgba?\(/i.test(trimmed)) return trimmed;
  return null;
}

function hexNoHash(color: string | undefined): string | undefined {
  if (!color || !color.startsWith("#")) return undefined;
  return color.slice(1, 7);
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  if (h.length < 6) return `rgba(20, 184, 166, ${alpha})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return `rgba(20, 184, 166, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function shiftHexColor(hex: string, delta: number): string {
  const clean = hex.replace("#", "");
  if (clean.length < 6) return hex;
  const r = Math.min(255, Math.max(0, parseInt(clean.slice(0, 2), 16) + delta));
  const g = Math.min(255, Math.max(0, parseInt(clean.slice(2, 4), 16) + delta));
  const b = Math.min(255, Math.max(0, parseInt(clean.slice(4, 6), 16) + delta));
  if ([r, g, b].some(Number.isNaN)) return hex;
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

export function stripJsonComments(text: string): string {
  let out = "";
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inStr) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i++;
      continue;
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, "$1");
}

function isLikelyThemeJson(obj: Record<string, unknown>): boolean {
  if (!obj || typeof obj !== "object") return false;
  if (obj.variables && typeof obj.variables === "object") return true;
  if (obj.colors && typeof obj.colors === "object") return true;
  if (Array.isArray(obj.tokenColors) || Array.isArray(obj.monacoRules)) return true;
  if (typeof obj.type === "string" && ["dark", "light", "hc"].includes(obj.type) && (obj.colors || obj.tokenColors)) {
    return true;
  }
  return false;
}

export function normalizeThemeDefinition(
  raw: Record<string, unknown>,
  fallbackName: string,
  sourcePath = "",
  removable = true,
): CustomThemeDefinition {
  const label =
    (typeof raw.label === "string" && raw.label.trim()) ||
    (typeof raw.name === "string" && raw.name.trim()) ||
    fallbackName;
  const id = sanitizeExtensionId(typeof raw.id === "string" && raw.id.trim() ? raw.id : label);

  const rawColors = (raw.colors && typeof raw.colors === "object" ? raw.colors : {}) as Record<string, unknown>;
  const rawVars = (raw.variables && typeof raw.variables === "object" ? raw.variables : {}) as Record<string, unknown>;

  const inferredLight =
    raw.isDark === false ||
    raw.base === "vs" ||
    raw.uiTheme === "vs" ||
    raw.type === "light" ||
    label.toLowerCase().includes("light") ||
    label.toLowerCase().includes("daylight");

  const base: "vs-dark" | "vs" | "hc-black" =
    raw.base === "vs" || raw.base === "vs-dark" || raw.base === "hc-black"
      ? raw.base
      : raw.type === "hc" || raw.uiTheme === "hc-black"
        ? "hc-black"
        : inferredLight
          ? "vs"
          : "vs-dark";
  const isDark = base !== "vs";

  const bgCanvas =
    normalizeHexColor(rawVars["--bg-canvas"]) ||
    normalizeHexColor(rawColors["editor.background"]) ||
    (isDark ? "#0b0d10" : "#fafafa");

  const bgSurface1 =
    normalizeHexColor(rawVars["--bg-surface-1"]) ||
    normalizeHexColor(rawColors["sideBar.background"]) ||
    normalizeHexColor(rawColors["activityBar.background"]) ||
    shiftHexColor(bgCanvas, isDark ? 8 : -7);

  const bgSurface2 =
    normalizeHexColor(rawVars["--bg-surface-2"]) ||
    normalizeHexColor(rawColors["editorGroupHeader.tabsBackground"]) ||
    normalizeHexColor(rawColors["tab.inactiveBackground"]) ||
    normalizeHexColor(rawColors["input.background"]) ||
    shiftHexColor(bgSurface1, isDark ? 8 : -7);

  const bgSurface3 =
    normalizeHexColor(rawVars["--bg-surface-3"]) ||
    normalizeHexColor(rawColors["list.hoverBackground"]) ||
    normalizeHexColor(rawColors["dropdown.background"]) ||
    shiftHexColor(bgSurface2, isDark ? 10 : -10);

  const borderHairline =
    normalizeHexColor(rawVars["--border-hairline"]) ||
    normalizeHexColor(rawColors["sideBar.border"]) ||
    normalizeHexColor(rawColors["panel.border"]) ||
    normalizeHexColor(rawColors["editorGroup.border"]) ||
    (isDark ? "#1f242d" : "#e4e6eb");

  const borderStrong =
    normalizeHexColor(rawVars["--border-strong"]) ||
    normalizeHexColor(rawColors["focusBorder"]) ||
    normalizeHexColor(rawColors["input.border"]) ||
    (isDark ? "#2d3442" : "#cbd2dc");

  const textPrimary =
    normalizeHexColor(rawVars["--text-primary"]) ||
    normalizeHexColor(rawColors["editor.foreground"]) ||
    normalizeHexColor(rawColors["foreground"]) ||
    (isDark ? "#e6eaf0" : "#111827");

  const textSecondary =
    normalizeHexColor(rawVars["--text-secondary"]) ||
    normalizeHexColor(rawColors["sideBar.foreground"]) ||
    normalizeHexColor(rawColors["tab.inactiveForeground"]) ||
    (isDark ? "#9aa9be" : "#4b5563");

  const textMuted =
    normalizeHexColor(rawVars["--text-muted"]) ||
    normalizeHexColor(rawColors["editorLineNumber.foreground"]) ||
    normalizeHexColor(rawColors["descriptionForeground"]) ||
    (isDark ? "#6b7280" : "#6b7280");

  const accentPrimary =
    normalizeHexColor(rawVars["--accent-primary"]) ||
    normalizeHexColor(rawColors["button.background"]) ||
    normalizeHexColor(rawColors["activityBarBadge.background"]) ||
    normalizeHexColor(rawColors["textLink.foreground"]) ||
    normalizeHexColor(rawColors["focusBorder"]) ||
    (isDark ? "#14b8a6" : "#0d9488");

  const accentHover =
    normalizeHexColor(rawVars["--accent-hover"]) ||
    normalizeHexColor(rawColors["button.hoverBackground"]) ||
    normalizeHexColor(rawColors["textLink.activeForeground"]) ||
    (accentPrimary.startsWith("#") ? shiftHexColor(accentPrimary, isDark ? 20 : -18) : accentPrimary);

  const accentSubtle =
    (typeof rawVars["--accent-subtle"] === "string" && rawVars["--accent-subtle"]) ||
    (accentPrimary.startsWith("#") ? hexToRgba(accentPrimary, isDark ? 0.16 : 0.11) : "rgba(20,184,166,0.14)");

  const statusOk =
    normalizeHexColor(rawVars["--status-ok"]) ||
    normalizeHexColor(rawColors["gitDecoration.addedResourceForeground"]) ||
    normalizeHexColor(rawColors["terminal.ansiGreen"]) ||
    (isDark ? "#22c55e" : "#16a34a");

  const statusWarn =
    normalizeHexColor(rawVars["--status-warn"]) ||
    normalizeHexColor(rawColors["editorWarning.foreground"]) ||
    normalizeHexColor(rawColors["terminal.ansiYellow"]) ||
    (isDark ? "#eab308" : "#d97706");

  const statusError =
    normalizeHexColor(rawVars["--status-error"]) ||
    normalizeHexColor(rawColors["editorError.foreground"]) ||
    normalizeHexColor(rawColors["terminal.ansiRed"]) ||
    (isDark ? "#ef4444" : "#dc2626");

  const variables: Record<string, string> = {
    "--bg-canvas": bgCanvas,
    "--bg-surface-1": bgSurface1,
    "--bg-surface-2": bgSurface2,
    "--bg-surface-3": bgSurface3,
    "--border-hairline": borderHairline,
    "--border-strong": borderStrong,
    "--text-primary": textPrimary,
    "--text-secondary": textSecondary,
    "--text-muted": textMuted,
    "--accent-primary": accentPrimary,
    "--accent-hover": accentHover,
    "--accent-subtle": accentSubtle,
    "--status-ok": statusOk,
    "--status-warn": statusWarn,
    "--status-error": statusError,
  };

  // Build Monaco rules (direct monacoRules OR mapped from VS Code tokenColors)
  const monacoRules: CustomThemeDefinition["monacoRules"] = [];
  if (Array.isArray(raw.monacoRules)) {
    for (const r of raw.monacoRules) {
      if (r && typeof r === "object" && typeof (r as { token?: unknown }).token === "string") {
        const rr = r as { token: string; foreground?: string; background?: string; fontStyle?: string };
        monacoRules.push({
          token: rr.token,
          foreground: rr.foreground ? rr.foreground.replace(/^#/, "") : undefined,
          background: rr.background ? rr.background.replace(/^#/, "") : undefined,
          fontStyle: rr.fontStyle,
        });
      }
    }
  } else if (Array.isArray(raw.tokenColors)) {
    const scopeMap: Array<[RegExp, string]> = [
      [/\bkeyword\.operator\b/i, "keyword.operator"],
      [/\bkeyword\b/i, "keyword"],
      [/\bstorage\b/i, "operator.ownership"],
      [/\bentity\.name\.function\b/i, "entity.name.function"],
      [/\bsupport\.function\b/i, "support.function"],
      [/\bentity\.name\.type\b|\bsupport\.type\b/i, "type.identifier"],
      [/\bconstant\.language\b/i, "constant.language"],
      [/\bconstant\.numeric\b/i, "number"],
      [/\bstring\b/i, "string"],
      [/\bcomment\b/i, "comment"],
      [/\bvariable\b/i, "identifier"],
      [/\binvalid\b/i, "invalid"],
    ];
    const seen = new Set<string>();
    for (const item of raw.tokenColors) {
      if (!item || typeof item !== "object") continue;
      const tc = item as {
        scope?: string | string[];
        settings?: { foreground?: string; fontStyle?: string };
      };
      const fg = hexNoHash(tc.settings?.foreground);
      if (!fg) continue;
      const scopes = Array.isArray(tc.scope)
        ? tc.scope
        : typeof tc.scope === "string"
          ? tc.scope.split(",").map((s) => s.trim())
          : [];
      for (const s of scopes) {
        for (const [re, monacoTok] of scopeMap) {
          if (re.test(s) && !seen.has(monacoTok)) {
            seen.add(monacoTok);
            monacoRules.push({
              token: monacoTok,
              foreground: fg,
              fontStyle: tc.settings?.fontStyle,
            });
          }
        }
      }
    }
  }

  if (monacoRules.length === 0) {
    monacoRules.push(
      { token: "keyword", foreground: hexNoHash(accentPrimary) ?? "C084FC", fontStyle: "bold" },
      { token: "string", foreground: hexNoHash(statusOk) ?? "86EFAC" },
      { token: "comment", foreground: hexNoHash(textMuted) ?? "5E6778", fontStyle: "italic" },
      { token: "identifier", foreground: hexNoHash(textPrimary) ?? "E6EAF0" },
    );
  }

  const monacoColors: Record<string, string> = {};
  if (raw.monacoColors && typeof raw.monacoColors === "object") {
    for (const [k, v] of Object.entries(raw.monacoColors as Record<string, unknown>)) {
      if (typeof v === "string") monacoColors[k] = v;
    }
  }
  for (const [k, v] of Object.entries(rawColors)) {
    if (typeof v === "string" && (k.startsWith("editor") || k.startsWith("scrollbar"))) {
      monacoColors[k] = v;
    }
  }
  if (!monacoColors["editor.background"]) monacoColors["editor.background"] = bgCanvas;
  if (!monacoColors["editor.foreground"]) monacoColors["editor.foreground"] = textPrimary;
  if (!monacoColors["editor.lineHighlightBackground"]) monacoColors["editor.lineHighlightBackground"] = bgSurface2;
  if (!monacoColors["editorLineNumber.foreground"]) monacoColors["editorLineNumber.foreground"] = textMuted;
  if (!monacoColors["editorLineNumber.activeForeground"]) monacoColors["editorLineNumber.activeForeground"] = textPrimary;
  if (!monacoColors["editorCursor.foreground"]) monacoColors["editorCursor.foreground"] = accentPrimary;
  if (!monacoColors["editorGutter.background"]) monacoColors["editorGutter.background"] = bgCanvas;

  return {
    id,
    label,
    base,
    isDark,
    variables,
    monacoRules,
    monacoColors,
    sourcePath,
    removable,
  };
}

function parsePluginJsMetadata(code: string, fallbackName: string): {
  id: string;
  name: string;
  version: string;
  description: string;
} {
  const nameMatch = /\/\/\s*@name\s+(.+)/i.exec(code);
  const verMatch = /\/\/\s*@version\s+(.+)/i.exec(code);
  const descMatch = /\/\/\s*@description\s+(.+)/i.exec(code);
  const idMatch = /\/\/\s*@id\s+(.+)/i.exec(code);
  const baseName = fallbackName.replace(/\.(js|mjs|cjs)$/i, "");
  const id = sanitizeExtensionId(idMatch?.[1] ?? baseName);
  return {
    id,
    name: nameMatch?.[1]?.trim() || baseName,
    version: verMatch?.[1]?.trim() || "1.0.0",
    description: descMatch?.[1]?.trim() || `Installed Abuya plugin (${fallbackName})`,
  };
}

export function assertSafeArchiveEntry(relPath: string): string {
  const clean = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const norm = path.posix.normalize(clean);
  if (!norm || norm === "." || norm.startsWith("..") || path.posix.isAbsolute(norm)) {
    throw new Error(`Unsafe archive entry path rejected: ${relPath}`);
  }
  return norm;
}

export function loadAllExtensions(rootDir: string): {
  pluginDir: string;
  themeDir: string;
  plugins: LoadedPluginEntry[];
  themes: CustomThemeDefinition[];
} {
  const { pluginDir, themeDir } = getUserExtensionDirs();
  try {
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.mkdirSync(themeDir, { recursive: true });
    const entries = fs.readdirSync(pluginDir, { withFileTypes: true });
    const bundledSampleDir = path.join(rootDir, "ide", "plugins", "sample-complexity-lens");
    if (entries.length === 0 && fs.existsSync(bundledSampleDir)) {
      const targetSample = path.join(pluginDir, "sample-complexity-lens");
      fs.mkdirSync(targetSample, { recursive: true });
      for (const f of ["manifest.json", "index.js"]) {
        const srcFile = path.join(bundledSampleDir, f);
        if (fs.existsSync(srcFile)) {
          fs.copyFileSync(srcFile, path.join(targetSample, f));
        }
      }
    }
  } catch {
    // Fallback if homedir is read-only
  }

  const plugins: LoadedPluginEntry[] = [];
  const seenPluginIds = new Set<string>();

  const scanPluginDir = (dirPath: string, removable: boolean) => {
    if (!fs.existsSync(dirPath)) return;
    for (const ent of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const manifestPath = path.join(dirPath, ent.name, "manifest.json");
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as Record<string, unknown>;
        const id = sanitizeExtensionId(typeof manifest.id === "string" ? manifest.id : ent.name);
        if (seenPluginIds.has(id)) continue;
        const mainRel = typeof manifest.main === "string" ? manifest.main : "index.js";
        const mainPath = path.resolve(dirPath, ent.name, mainRel);
        const dirRoot = path.resolve(dirPath, ent.name);
        if (!mainPath.startsWith(dirRoot) || !fs.existsSync(mainPath)) continue;
        const code = fs.readFileSync(mainPath, "utf-8");
        seenPluginIds.add(id);
        plugins.push({
          manifest: { ...manifest, id },
          code,
          sourcePath: mainPath,
          removable,
        });
      } catch {
        // Ignore malformed plugin
      }
    }
  };

  scanPluginDir(pluginDir, true);
  scanPluginDir(path.join(rootDir, "ide", "plugins"), false);

  const themes: CustomThemeDefinition[] = [];
  const seenThemeIds = new Set<string>();
  const scanThemeDir = (dirPath: string, removable: boolean) => {
    if (!fs.existsSync(dirPath)) return;
    for (const ent of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (!ent.isFile() || !ent.name.toLowerCase().endsWith(".json")) continue;
      const filePath = path.join(dirPath, ent.name);
      try {
        const raw = JSON.parse(stripJsonComments(fs.readFileSync(filePath, "utf-8"))) as Record<string, unknown>;
        const normalized = normalizeThemeDefinition(raw, ent.name.replace(/\.json$/i, ""), filePath, removable);
        if (seenThemeIds.has(normalized.id)) continue;
        seenThemeIds.add(normalized.id);
        themes.push(normalized);
      } catch {
        // Ignore malformed theme
      }
    }
  };

  scanThemeDir(themeDir, true);
  scanThemeDir(path.join(rootDir, "ide", "themes"), false);

  return { pluginDir, themeDir, plugins, themes };
}

function saveCustomTheme(themeDir: string, theme: CustomThemeDefinition): void {
  fs.mkdirSync(themeDir, { recursive: true });
  const targetPath = path.join(themeDir, `${theme.id}.json`);
  const toSave = { ...theme, sourcePath: targetPath, removable: true };
  fs.writeFileSync(targetPath, JSON.stringify(toSave, null, 2), "utf-8");
}

function savePluginFiles(
  pluginDir: string,
  id: string,
  manifest: Record<string, unknown>,
  files: Array<{ relPath: string; content: Buffer }>,
): void {
  const safeId = sanitizeExtensionId(id);
  const destRoot = path.join(pluginDir, safeId);
  fs.rmSync(destRoot, { recursive: true, force: true });
  fs.mkdirSync(destRoot, { recursive: true });

  for (const f of files) {
    const safeRel = assertSafeArchiveEntry(f.relPath);
    const abs = path.resolve(destRoot, safeRel);
    if (!abs.startsWith(path.resolve(destRoot) + path.sep) && abs !== path.resolve(destRoot)) {
      throw new Error(`Unsafe plugin file path: ${f.relPath}`);
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.content);
  }
  fs.writeFileSync(path.join(destRoot, "manifest.json"), JSON.stringify({ ...manifest, id: safeId }, null, 2), "utf-8");
}

async function installZipBuffer(
  zipBuf: Buffer,
  archiveName: string,
  preferredKind: "auto" | "plugin" | "theme",
): Promise<InstallResultSummary> {
  const { pluginDir, themeDir } = getUserExtensionDirs();
  const zip = await JSZip.loadAsync(zipBuf);
  const entries: Array<{ relPath: string; content: Buffer }> = [];

  for (const [entryName, zipEntry] of Object.entries(zip.files)) {
    if (zipEntry.dir) continue;
    if (entryName.includes("__MACOSX") || entryName.endsWith(".DS_Store")) continue;
    const safeRel = assertSafeArchiveEntry(entryName);
    const content = await zipEntry.async("nodebuffer");
    entries.push({ relPath: safeRel, content });
  }

  if (entries.length === 0) {
    throw new Error("Archive contains no files.");
  }

  // Strip shared single top-level directory if present
  const firstSegments = new Set(entries.map((e) => e.relPath.split("/")[0]));
  const normalizedEntries =
    firstSegments.size === 1 && entries.every((e) => e.relPath.includes("/"))
      ? entries.map((e) => ({ relPath: e.relPath.split("/").slice(1).join("/"), content: e.content }))
      : entries;

  const installedPlugins: InstallResultSummary["installedPlugins"] = [];
  const installedThemes: InstallResultSummary["installedThemes"] = [];

  // 1. Check if VS Code extension package.json contributes themes
  const pkgEntry = normalizedEntries.find((e) => e.relPath === "package.json");
  if (pkgEntry) {
    try {
      const pkg = JSON.parse(stripJsonComments(pkgEntry.content.toString("utf-8"))) as {
        contributes?: { themes?: Array<{ label?: string; path?: string; uiTheme?: string }> };
      };
      const themeDefs = pkg.contributes?.themes ?? [];
      for (const td of themeDefs) {
        if (!td.path) continue;
        const cleanThemePath = td.path.replace(/^\.\//, "");
        const matched = normalizedEntries.find(
          (e) => e.relPath === cleanThemePath || e.relPath.endsWith(`/${cleanThemePath}`),
        );
        if (matched) {
          const parsedTheme = JSON.parse(stripJsonComments(matched.content.toString("utf-8"))) as Record<string, unknown>;
          const normalized = normalizeThemeDefinition(
            { ...parsedTheme, label: td.label ?? parsedTheme.name, uiTheme: td.uiTheme ?? parsedTheme.uiTheme },
            sanitizeExtensionId(td.label || cleanThemePath),
          );
          saveCustomTheme(themeDir, normalized);
          installedThemes.push({ id: normalized.id, label: normalized.label });
        }
      }
    } catch {
      // continue to general handlers
    }
  }

  // 2. Check for Abuya / VS Code theme .json files when preferredKind !== "plugin" and not already extracted
  if (installedThemes.length === 0 && preferredKind !== "plugin") {
    for (const e of normalizedEntries) {
      if (!e.relPath.toLowerCase().endsWith(".json") || e.relPath === "manifest.json" || e.relPath === "package.json") {
        continue;
      }
      try {
        const parsed = JSON.parse(stripJsonComments(e.content.toString("utf-8"))) as Record<string, unknown>;
        if (isLikelyThemeJson(parsed)) {
          const baseName = path.basename(e.relPath, ".json");
          const normalized = normalizeThemeDefinition(parsed, baseName);
          saveCustomTheme(themeDir, normalized);
          installedThemes.push({ id: normalized.id, label: normalized.label });
        }
      } catch {
        // ignore invalid json
      }
    }
  }

  // 3. Check for Abuya plugin manifest + JS entry OR standalone JS file
  const manifestEntry = normalizedEntries.find((e) => e.relPath === "manifest.json");
  const jsEntries = normalizedEntries.filter((e) => /\.(js|mjs)$/i.test(e.relPath));

  if (preferredKind !== "theme" && (manifestEntry || jsEntries.length > 0)) {
    if (manifestEntry) {
      const manifest = JSON.parse(stripJsonComments(manifestEntry.content.toString("utf-8"))) as Record<string, unknown>;
      const id = sanitizeExtensionId(typeof manifest.id === "string" ? manifest.id : archiveName);
      const name = typeof manifest.name === "string" ? manifest.name : id;
      const version = typeof manifest.version === "string" ? manifest.version : "1.0.0";
      savePluginFiles(pluginDir, id, manifest, normalizedEntries.filter((e) => e.relPath !== "manifest.json"));
      installedPlugins.push({ id, name, version });
    } else if (installedThemes.length === 0) {
      const mainJs = normalizedEntries.find((e) => e.relPath === "index.js") ?? jsEntries[0];
      const meta = parsePluginJsMetadata(mainJs.content.toString("utf-8"), archiveName);
      const manifest = {
        id: meta.id,
        name: meta.name,
        version: meta.version,
        description: meta.description,
        main: mainJs.relPath,
      };
      savePluginFiles(pluginDir, meta.id, manifest, normalizedEntries);
      installedPlugins.push({ id: meta.id, name: meta.name, version: meta.version });
    }
  }

  if (installedPlugins.length === 0 && installedThemes.length === 0) {
    throw new Error("Could not find a valid Abuya plugin (.js / manifest.json) or theme (.json) inside the zip archive.");
  }

  const parts: string[] = [];
  if (installedPlugins.length > 0) parts.push(`${installedPlugins.length} plugin(s)`);
  if (installedThemes.length > 0) parts.push(`${installedThemes.length} theme(s)`);

  return {
    ok: true,
    installedPlugins,
    installedThemes,
    message: `Installed ${parts.join(" and ")} from ${archiveName}`,
  };
}

export async function installLocalUploadedExtensions(
  files: Array<{ name: string; base64: string }>,
  preferredKind: "auto" | "plugin" | "theme" = "auto",
): Promise<InstallResultSummary> {
  if (!files || files.length === 0) {
    throw new Error("No files selected.");
  }

  const { pluginDir, themeDir } = getUserExtensionDirs();
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.mkdirSync(themeDir, { recursive: true });

  const installedPlugins: InstallResultSummary["installedPlugins"] = [];
  const installedThemes: InstallResultSummary["installedThemes"] = [];

  // Check if user multi-selected a plugin bundle (`manifest.json` + `.js` files together)
  const manifestUpload = files.find((f) => path.basename(f.name).toLowerCase() === "manifest.json");
  const jsUploads = files.filter((f) => /\.(js|mjs)$/i.test(f.name));
  if (files.length > 1 && manifestUpload && jsUploads.length > 0 && preferredKind !== "theme") {
    const manifest = JSON.parse(
      stripJsonComments(Buffer.from(manifestUpload.base64, "base64").toString("utf-8")),
    ) as Record<string, unknown>;
    const id = sanitizeExtensionId(typeof manifest.id === "string" ? manifest.id : jsUploads[0].name);
    const name = typeof manifest.name === "string" ? manifest.name : id;
    const version = typeof manifest.version === "string" ? manifest.version : "1.0.0";
    const otherFiles = files
      .filter((f) => path.basename(f.name).toLowerCase() !== "manifest.json")
      .map((f) => ({
        relPath: path.basename(f.name),
        content: Buffer.from(f.base64, "base64"),
      }));
    savePluginFiles(pluginDir, id, manifest, otherFiles);
    installedPlugins.push({ id, name, version });
    return {
      ok: true,
      installedPlugins,
      installedThemes,
      message: `Installed plugin "${name}" v${version} from local files.`,
    };
  }

  for (const f of files) {
    const buf = Buffer.from(f.base64, "base64");
    const lower = f.name.toLowerCase();

    if (lower.endsWith(".zip") || isZipBuffer(buf)) {
      const zipRes = await installZipBuffer(buf, path.basename(f.name), preferredKind);
      installedPlugins.push(...zipRes.installedPlugins);
      installedThemes.push(...zipRes.installedThemes);
      continue;
    }

    if (lower.endsWith(".json")) {
      const parsed = JSON.parse(stripJsonComments(buf.toString("utf-8"))) as Record<string, unknown>;
      if (isLikelyThemeJson(parsed)) {
        const normalized = normalizeThemeDefinition(parsed, path.basename(f.name, ".json"));
        saveCustomTheme(themeDir, normalized);
        installedThemes.push({ id: normalized.id, label: normalized.label });
        continue;
      }
      throw new Error(`JSON file "${f.name}" is not a recognized Abuya or VS Code color theme.`);
    }

    if (lower.endsWith(".js") || lower.endsWith(".mjs")) {
      const code = buf.toString("utf-8");
      const meta = parsePluginJsMetadata(code, path.basename(f.name));
      const manifest = {
        id: meta.id,
        name: meta.name,
        version: meta.version,
        description: meta.description,
        main: "index.js",
      };
      savePluginFiles(pluginDir, meta.id, manifest, [{ relPath: "index.js", content: buf }]);
      installedPlugins.push({ id: meta.id, name: meta.name, version: meta.version });
      continue;
    }

    throw new Error(`Unsupported extension file type: ${f.name} (expected .zip, .json theme, or .js plugin)`);
  }

  const parts: string[] = [];
  if (installedPlugins.length > 0) parts.push(`${installedPlugins.length} plugin(s)`);
  if (installedThemes.length > 0) parts.push(`${installedThemes.length} theme(s)`);

  return {
    ok: true,
    installedPlugins,
    installedThemes,
    message: `Installed ${parts.join(" and ")} from your laptop.`,
  };
}

export function normalizeRemoteExtensionUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid URL. Please provide an http:// or https:// link.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported.");
  }
  // Auto-convert GitHub blob URLs to raw file URLs
  if (parsed.hostname === "github.com") {
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length >= 5 && parts[2] === "blob") {
      const [owner, repo, , branch, ...rest] = parts;
      return new URL(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rest.join("/")}`);
    }
  }
  return parsed;
}

export async function installExtensionFromUrl(
  rawUrl: string,
  preferredKind: "auto" | "plugin" | "theme" = "auto",
): Promise<InstallResultSummary> {
  const url = normalizeRemoteExtensionUrl(rawUrl);
  const response = await fetch(url.toString(), {
    headers: {
      "User-Agent": "Abuya-Studio/1.0",
      Accept: "application/zip, application/json, application/javascript, text/javascript, */*",
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`Download failed (${response.status} ${response.statusText}) from ${url.hostname}`);
  }

  const arrayBuf = await response.arrayBuffer();
  if (arrayBuf.byteLength > MAX_REMOTE_BYTES) {
    throw new Error(`Download exceeds maximum 10 MB limit.`);
  }
  const buf = Buffer.from(arrayBuf);
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  const baseName = path.posix.basename(url.pathname) || "remote-extension";
  const lowerName = baseName.toLowerCase();

  const { pluginDir, themeDir } = getUserExtensionDirs();
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.mkdirSync(themeDir, { recursive: true });

  // 1. Archive (.zip)
  if (isZipBuffer(buf) || lowerName.endsWith(".zip") || contentType.includes("application/zip")) {
    return installZipBuffer(buf, baseName, preferredKind);
  }

  // 2. JSON (theme or plugin manifest.json)
  const text = buf.toString("utf-8").trim();
  const looksJson =
    lowerName.endsWith(".json") ||
    contentType.includes("json") ||
    text.startsWith("{");

  if (looksJson) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(stripJsonComments(text)) as Record<string, unknown>;
    } catch {
      parsed = {};
    }

    if (Object.keys(parsed).length > 0) {
      if (isLikelyThemeJson(parsed)) {
        const normalized = normalizeThemeDefinition(parsed, baseName.replace(/\.json$/i, "") || "remote-theme");
        saveCustomTheme(themeDir, normalized);
        return {
          ok: true,
          installedPlugins: [],
          installedThemes: [{ id: normalized.id, label: normalized.label }],
          message: `Downloaded and installed theme "${normalized.label}" from ${url.hostname}.`,
        };
      }

      // If URL points to a plugin's manifest.json, fetch sibling entry JS automatically
      if (typeof parsed.id === "string" && (typeof parsed.main === "string" || lowerName === "manifest.json")) {
        const mainRel = typeof parsed.main === "string" ? parsed.main : "index.js";
        const mainUrl = new URL(mainRel, url);
        const jsResp = await fetch(mainUrl.toString(), { signal: AbortSignal.timeout(15000) });
        if (!jsResp.ok) {
          throw new Error(`Found plugin manifest at ${url.pathname} but failed to download entry file ${mainRel}`);
        }
        const jsBuf = Buffer.from(await jsResp.arrayBuffer());
        const id = sanitizeExtensionId(parsed.id);
        const name = typeof parsed.name === "string" ? parsed.name : id;
        const version = typeof parsed.version === "string" ? parsed.version : "1.0.0";
        savePluginFiles(pluginDir, id, parsed, [{ relPath: path.posix.basename(mainRel) || "index.js", content: jsBuf }]);
        return {
          ok: true,
          installedPlugins: [{ id, name, version }],
          installedThemes: [],
          message: `Downloaded and installed plugin "${name}" v${version} from ${url.hostname}.`,
        };
      }
    }
  }

  // 3. JavaScript plugin file (.js / .mjs)
  const looksJs =
    lowerName.endsWith(".js") ||
    lowerName.endsWith(".mjs") ||
    contentType.includes("javascript") ||
    /\bexport\s+(async\s+)?function\s+activate\b/.test(text);

  if (looksJs) {
    const meta = parsePluginJsMetadata(text, baseName.endsWith(".js") ? baseName : `${baseName}.js`);
    const manifest = {
      id: meta.id,
      name: meta.name,
      version: meta.version,
      description: `${meta.description} (${url.hostname})`,
      main: "index.js",
    };
    savePluginFiles(pluginDir, meta.id, manifest, [{ relPath: "index.js", content: buf }]);
    return {
      ok: true,
      installedPlugins: [{ id: meta.id, name: meta.name, version: meta.version }],
      installedThemes: [],
      message: `Downloaded and installed plugin "${meta.name}" v${meta.version} from ${url.hostname}.`,
    };
  }

  throw new Error(
    `Could not recognize remote file from ${url.hostname} as an Abuya plugin (.js/.zip) or color theme (.json/.zip).`,
  );
}

export function uninstallUserPlugin(rawId: string): boolean {
  const { pluginDir } = getUserExtensionDirs();
  const safeId = sanitizeExtensionId(rawId);
  const target = path.resolve(pluginDir, safeId);
  const base = path.resolve(pluginDir);
  if (!target.startsWith(base + path.sep) || !fs.existsSync(target)) {
    return false;
  }
  fs.rmSync(target, { recursive: true, force: true });
  return true;
}

export function uninstallUserTheme(rawId: string): boolean {
  const { themeDir } = getUserExtensionDirs();
  const safeId = sanitizeExtensionId(rawId);
  const target = path.resolve(themeDir, `${safeId}.json`);
  const base = path.resolve(themeDir);
  if (!target.startsWith(base + path.sep) || !fs.existsSync(target)) {
    return false;
  }
  fs.rmSync(target, { force: true });
  return true;
}
