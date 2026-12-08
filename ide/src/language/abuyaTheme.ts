import type * as monaco from "monaco-editor";

export interface CustomThemeDefinition {
  id: string;
  label: string;
  base: "vs-dark" | "vs" | "hc-black";
  isDark: boolean;
  variables: Record<string, string>;
  monacoRules: Array<{ token: string; foreground?: string; background?: string; fontStyle?: string }>;
  monacoColors: Record<string, string>;
  sourcePath?: string;
  removable?: boolean;
}

const customThemeRegistry = new Map<string, CustomThemeDefinition>();

export function registerCustomThemeDefinitions(themes: CustomThemeDefinition[]): void {
  customThemeRegistry.clear();
  for (const t of themes) {
    customThemeRegistry.set(t.id, t);
  }
  applyCustomThemesCss(themes);
}

export function getCustomThemeDefinition(themeId: string): CustomThemeDefinition | undefined {
  return customThemeRegistry.get(themeId);
}

export function isThemeDark(themeId: string): boolean {
  if (themeId === "daylight") return false;
  if (themeId === "obsidian" || themeId === "lolwe-dusk") return true;
  return customThemeRegistry.get(themeId)?.isDark ?? true;
}

export function resolveMonacoThemeId(themeId: string): string {
  if (themeId === "obsidian") return "abuya-obsidian";
  if (themeId === "lolwe-dusk") return "abuya-lolwe-dusk";
  if (themeId === "daylight") return "abuya-daylight";
  if (customThemeRegistry.has(themeId)) return `abuya-custom-${themeId}`;
  return "abuya-obsidian";
}

function escapeAttrValue(val: string): string {
  return val.replace(/["\\]/g, "");
}

export function applyCustomThemesCss(themes: CustomThemeDefinition[]): void {
  if (typeof document === "undefined") return;
  let styleEl = document.getElementById("abuya-custom-themes") as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "abuya-custom-themes";
    document.head.appendChild(styleEl);
  }
  const blocks: string[] = [];
  for (const t of themes) {
    const vars = Object.entries(t.variables || {})
      .filter(([k, v]) => k.startsWith("--") && typeof v === "string" && !/[;{}]/.test(v))
      .map(([k, v]) => `  ${k}: ${v};`)
      .join("\n");
    if (vars) {
      blocks.push(`[data-theme="${escapeAttrValue(t.id)}"] {\n${vars}\n}`);
    }
  }
  styleEl.textContent = blocks.join("\n\n");
}

export function syncCustomThemesToMonaco(m: typeof monaco): void {
  for (const t of customThemeRegistry.values()) {
    m.editor.defineTheme(`abuya-custom-${t.id}`, {
      base: t.base || "vs-dark",
      inherit: true,
      rules: t.monacoRules ?? [],
      colors: t.monacoColors ?? {},
    });
  }
}

export function registerAbuyaThemes(m: typeof monaco): void {
  m.editor.defineTheme("abuya-obsidian", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "C084FC", fontStyle: "bold" },
      { token: "keyword.operator", foreground: "F472B6", fontStyle: "bold" },
      { token: "operator.ownership", foreground: "2DD4BF", fontStyle: "bold" },
      { token: "annotation.effect", foreground: "38BDF8", fontStyle: "italic" },
      { token: "type.identifier", foreground: "FBBF24" },
      { token: "entity.name.function", foreground: "60A5FA" },
      { token: "support.function", foreground: "34D399" },
      { token: "constant.language", foreground: "FB923C", fontStyle: "bold" },
      { token: "string", foreground: "86EFAC" },
      { token: "string.quote", foreground: "86EFAC" },
      { token: "string.escape", foreground: "2DD4BF" },
      { token: "string.invalid", foreground: "EF4444" },
      { token: "number", foreground: "FDBA74" },
      { token: "number.float", foreground: "FDBA74" },
      { token: "operator", foreground: "949EAE" },
      { token: "delimiter", foreground: "949EAE" },
      { token: "comment", foreground: "5E6778", fontStyle: "italic" },
      { token: "identifier", foreground: "E6EAF0" },
      { token: "invalid", foreground: "EF4444", fontStyle: "underline" },
    ],
    colors: {
      "editor.background": "#0B0D10",
      "editor.foreground": "#E6EAF0",
      "editor.lineHighlightBackground": "#161A21",
      "editor.lineHighlightBorder": "#1F242D",
      "editorLineNumber.foreground": "#5E6778",
      "editorLineNumber.activeForeground": "#E6EAF0",
      "editorCursor.foreground": "#14B8A6",
      "editor.selectionBackground": "#14B8A633",
      "editor.inactiveSelectionBackground": "#14B8A61A",
      "editorIndentGuide.background1": "#1F242D",
      "editorIndentGuide.activeBackground1": "#2D3442",
      "editorGutter.background": "#0B0D10",
      "editorWidget.background": "#101318",
      "editorWidget.border": "#2D3442",
      "editorSuggestWidget.background": "#101318",
      "editorSuggestWidget.border": "#2D3442",
      "editorSuggestWidget.selectedBackground": "#1D222B",
      "editorHoverWidget.background": "#101318",
      "editorHoverWidget.border": "#2D3442",
      "editorCodeLens.foreground": "#5E6778",
      "scrollbarSlider.background": "#2D344266",
      "scrollbarSlider.hoverBackground": "#5E677888",
    },
  });

  m.editor.defineTheme("abuya-lolwe-dusk", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "7DD3FC", fontStyle: "bold" },
      { token: "keyword.operator", foreground: "F472B6", fontStyle: "bold" },
      { token: "operator.ownership", foreground: "34D399", fontStyle: "bold" },
      { token: "annotation.effect", foreground: "A78BFA", fontStyle: "italic" },
      { token: "type.identifier", foreground: "FCD34D" },
      { token: "entity.name.function", foreground: "93C5FD" },
      { token: "support.function", foreground: "2DD4BF" },
      { token: "constant.language", foreground: "FDBA74", fontStyle: "bold" },
      { token: "string", foreground: "6EE7B7" },
      { token: "number", foreground: "FDBA74" },
      { token: "comment", foreground: "657790", fontStyle: "italic" },
      { token: "identifier", foreground: "E8EEF6" },
      { token: "invalid", foreground: "F87171", fontStyle: "underline" },
    ],
    colors: {
      "editor.background": "#0C1118",
      "editor.foreground": "#E8EEF6",
      "editor.lineHighlightBackground": "#17202D",
      "editorLineNumber.foreground": "#657790",
      "editorLineNumber.activeForeground": "#E8EEF6",
      "editorCursor.foreground": "#38BDF8",
      "editor.selectionBackground": "#38BDF833",
      "editorIndentGuide.background1": "#222F42",
      "editorCodeLens.foreground": "#657790",
    },
  });

  m.editor.defineTheme("abuya-daylight", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "7C3AED", fontStyle: "bold" },
      { token: "keyword.operator", foreground: "BE185D", fontStyle: "bold" },
      { token: "operator.ownership", foreground: "0D9488", fontStyle: "bold" },
      { token: "annotation.effect", foreground: "0284C7", fontStyle: "italic" },
      { token: "type.identifier", foreground: "B45309" },
      { token: "entity.name.function", foreground: "1D4ED8" },
      { token: "support.function", foreground: "047857" },
      { token: "constant.language", foreground: "C2410C", fontStyle: "bold" },
      { token: "string", foreground: "15803D" },
      { token: "number", foreground: "C2410C" },
      { token: "comment", foreground: "6B7280", fontStyle: "italic" },
      { token: "identifier", foreground: "111827" },
      { token: "invalid", foreground: "DC2626", fontStyle: "underline" },
    ],
    colors: {
      "editor.background": "#FAFAFA",
      "editor.foreground": "#111827",
      "editor.lineHighlightBackground": "#F3F4F6",
      "editorLineNumber.foreground": "#6B7280",
      "editorLineNumber.activeForeground": "#111827",
      "editorCursor.foreground": "#0D9488",
      "editor.selectionBackground": "#0D948826",
      "editorCodeLens.foreground": "#6B7280",
    },
  });

  syncCustomThemesToMonaco(m);
}
