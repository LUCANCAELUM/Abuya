import type * as monacoNs from "monaco-editor";
import {
  ABUYA_BUILTINS,
  ABUYA_CONSTRUCTORS,
  ABUYA_EFFECT_KINDS,
  ABUYA_HOVER_DOCS,
  ABUYA_KEYWORDS,
  ABUYA_LITERALS,
  ABUYA_TYPES,
  ABUYA_WORD_OPERATORS,
  abuyaLanguageConfiguration,
  abuyaMonarchLanguage,
} from "./abuyaMonarch";
import keywordMap from "./keyword_map.json";

export const ABUYA_OBSIDIAN_THEME: monacoNs.editor.IStandaloneThemeData = {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "keyword", foreground: "C084FC", fontStyle: "bold" },
    { token: "keyword.operator", foreground: "38BDF8", fontStyle: "bold" },
    { token: "keyword.ownership", foreground: "2DD4BF", fontStyle: "bold" },
    { token: "annotation.effect", foreground: "38BDF8", fontStyle: "bold" },
    { token: "type.identifier", foreground: "FBBF24", fontStyle: "bold" },
    { token: "type.constructor", foreground: "F472B6", fontStyle: "bold" },
    { token: "entity.name.function", foreground: "60A5FA", fontStyle: "bold" },
    { token: "support.function", foreground: "2DD4BF" },
    { token: "support.module", foreground: "A78BFA" },
    { token: "constant.language", foreground: "34D399", fontStyle: "bold" },
    { token: "operator", foreground: "38BDF8" },
    { token: "string", foreground: "34D399" },
    { token: "string.quote", foreground: "10B981" },
    { token: "string.escape", foreground: "6EE7B7", fontStyle: "bold" },
    { token: "number", foreground: "F59E0B" },
    { token: "number.float", foreground: "FB923C" },
    { token: "comment", foreground: "64748B", fontStyle: "italic" },
    { token: "delimiter", foreground: "94A3B8" },
    { token: "identifier", foreground: "E2E8F0" },
    { token: "invalid.english", foreground: "F87171", fontStyle: "underline" },
    { token: "invalid.effect", foreground: "F87171", fontStyle: "underline" },
  ],
  colors: {
    "editor.background": "#0A0D12",
    "editor.foreground": "#E2E8F0",
    "editor.lineHighlightBackground": "#161A21",
    "editorCursor.foreground": "#2DD4BF",
    "editor.selectionBackground": "#2DD4BF33",
    "editorLineNumber.foreground": "#475569",
    "editorLineNumber.activeForeground": "#94A3B8",
    "editorIndentGuide.background1": "#1F242D",
    "editorIndentGuide.activeBackground1": "#334155",
  },
};

export const ABUYA_LOLWE_DUSK_THEME: monacoNs.editor.IStandaloneThemeData = {
  base: "vs-dark",
  inherit: true,
  rules: [
    // Tailored Lolwe-Dusk palette specifically highlighting authentic Dholuo language keywords:
    // Core function declaration & return keywords ('tich', 'dok', 'dwoko') in Sunset Coral
    { token: "keyword.dholuo.function", foreground: "F43F5E", fontStyle: "bold" },
    // Coroutine & yield stream keywords ('miyo', 'chiw') in Radiant Sunset Gold
    { token: "keyword.dholuo.yield", foreground: "F59E0B", fontStyle: "bold" },
    // Control flow & branch keywords ('ka', 'to', 'nyis', 'pimo', 'kinde') in Twilight Amethyst
    { token: "keyword.dholuo.control", foreground: "C084FC", fontStyle: "bold" },
    // Variable binding keywords ('ket', 'chik', 'chwech') in Lake Turquoise
    { token: "keyword.dholuo.binding", foreground: "2DD4BF", fontStyle: "bold" },
    // Type & structural keywords ('kido', 'chik_tich', 'kel') in Luminous Sky Blue
    { token: "keyword.dholuo.structure", foreground: "38BDF8", fontStyle: "bold" },
    // Fallback general keywords in Twilight Indigo
    { token: "keyword", foreground: "818CF8", fontStyle: "bold" },
    { token: "keyword.operator", foreground: "38BDF8", fontStyle: "bold" },
    { token: "keyword.ownership", foreground: "2DD4BF", fontStyle: "bold" },
    { token: "annotation.effect", foreground: "38BDF8", fontStyle: "bold" },
    { token: "type.identifier", foreground: "FBBF24", fontStyle: "bold" },
    { token: "type.constructor", foreground: "F472B6", fontStyle: "bold" },
    { token: "entity.name.function", foreground: "67E8F9", fontStyle: "bold" },
    { token: "support.function", foreground: "34D399" },
    { token: "support.module", foreground: "A78BFA" },
    { token: "constant.language", foreground: "38BDF8", fontStyle: "bold" },
    { token: "operator", foreground: "38BDF8" },
    { token: "string", foreground: "A7F3D0" },
    { token: "string.quote", foreground: "34D399" },
    { token: "string.escape", foreground: "6EE7B7", fontStyle: "bold" },
    { token: "number", foreground: "F59E0B" },
    { token: "number.float", foreground: "FB923C" },
    { token: "comment", foreground: "64748B", fontStyle: "italic" },
    { token: "delimiter", foreground: "94A3B8" },
    { token: "identifier", foreground: "E0E7FF" },
    { token: "invalid.english", foreground: "EF4444", fontStyle: "underline" },
    { token: "invalid.effect", foreground: "EF4444", fontStyle: "underline" },
  ],
  colors: {
    "editor.background": "#090E17",
    "editor.foreground": "#E0E7FF",
    "editor.lineHighlightBackground": "#131C31",
    "editorCursor.foreground": "#38BDF8",
    "editor.selectionBackground": "#38BDF838",
    "editorLineNumber.foreground": "#475569",
    "editorLineNumber.activeForeground": "#38BDF8",
    "editorIndentGuide.background1": "#1E293B",
    "editorIndentGuide.activeBackground1": "#38BDF855",
  },
};

export const ABUYA_VICTORIA_DUSK_THEME: monacoNs.editor.IStandaloneThemeData = ABUYA_LOLWE_DUSK_THEME;

export const ABUYA_KISUMU_SOLAR_THEME: monacoNs.editor.IStandaloneThemeData = {
  ...ABUYA_OBSIDIAN_THEME,
  colors: {
    ...ABUYA_OBSIDIAN_THEME.colors,
    "editor.background": "#120F0A",
    "editor.lineHighlightBackground": "#1D1710",
    "editorCursor.foreground": "#F59E0B",
    "editor.selectionBackground": "#F59E0B33",
  },
};

let monacoAbuyaRegistered = false;

export function computeAbuyaFoldingRanges(
  model: monacoNs.editor.ITextModel,
  monaco: typeof monacoNs,
): monacoNs.languages.FoldingRange[] {
  const ranges: monacoNs.languages.FoldingRange[] = [];
  const stack: Array<{ line: number; kind?: monacoNs.languages.FoldingRangeKind }> = [];
  const lineCount = model.getLineCount();

  for (let ln = 1; ln <= lineCount; ln++) {
    const raw = model.getLineContent(ln);
    const trimmed = raw.trim();
    const isCommentBlock = trimmed.startsWith("//") || trimmed.startsWith("#");
    const isFnOrBlock =
      /^(?:tich|miyo|kido|kido_gik|kido_kit|ka|nyiso|pimo|to|to_ka|kinde|kuom|kendo)\b/.test(trimmed);

    let inStr = false;
    let esc = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        continue;
      }
      if (ch === "/" && raw[i + 1] === "/") break;
      if (ch === "#") break;
      if (ch === "{") {
        stack.push({
          line: ln,
          kind: isCommentBlock
            ? monaco.languages.FoldingRangeKind.Comment
            : isFnOrBlock
              ? monaco.languages.FoldingRangeKind.Region
              : undefined,
        });
      } else if (ch === "}") {
        const open = stack.pop();
        if (open && ln > open.line) {
          ranges.push({
            start: open.line,
            end: ln,
            kind: open.kind,
          });
        }
      }
    }
  }
  return ranges;
}

export function registerAbuyaMonacoLanguage(monaco: typeof monacoNs): void {
  if (monacoAbuyaRegistered) return;
  monacoAbuyaRegistered = true;

  monaco.languages.register({
    id: "abuya",
    extensions: [".aby", ".abu"],
    aliases: ["Abuya", "Dholuo", "abuya"],
  });

  monaco.languages.setLanguageConfiguration("abuya", abuyaLanguageConfiguration);
  monaco.languages.setMonarchTokensProvider("abuya", abuyaMonarchLanguage);
  monaco.editor.defineTheme("abuya-obsidian", ABUYA_OBSIDIAN_THEME);
  monaco.editor.defineTheme("abuya-victoria-dusk", ABUYA_VICTORIA_DUSK_THEME);
  monaco.editor.defineTheme("abuya-lolwe-dusk", ABUYA_LOLWE_DUSK_THEME);
  monaco.editor.defineTheme("lolwe-dusk", ABUYA_LOLWE_DUSK_THEME);
  monaco.editor.defineTheme("abuya-kisumu-solar", ABUYA_KISUMU_SOLAR_THEME);

  monaco.languages.registerFoldingRangeProvider("abuya", {
    provideFoldingRanges(model) {
      return computeAbuyaFoldingRanges(model, monaco);
    },
  });

  const englishKwMap = (keywordMap.diagnostics?.keywords ?? {}) as Record<string, string>;
  monaco.languages.registerCodeActionProvider("abuya", {
    provideCodeActions(model, _range, context) {
      const actions: monacoNs.languages.CodeAction[] = [];
      for (const marker of context.markers) {
        const token = model.getValueInRange({
          startLineNumber: marker.startLineNumber,
          startColumn: marker.startColumn,
          endLineNumber: marker.endLineNumber,
          endColumn: marker.endColumn,
        });
        const replacement = englishKwMap[token];
        if (replacement) {
          actions.push({
            title: `Replace '${token}' with Dholuo '${replacement}'`,
            kind: "quickfix",
            diagnostics: [marker],
            isPreferred: true,
            edit: {
              edits: [
                {
                  resource: model.uri,
                  versionId: model.getVersionId(),
                  textEdit: {
                    range: {
                      startLineNumber: marker.startLineNumber,
                      startColumn: marker.startColumn,
                      endLineNumber: marker.endLineNumber,
                      endColumn: marker.endColumn,
                    },
                    text: replacement,
                  },
                },
              ],
            },
          });
        }
      }
      return { actions, dispose: () => {} };
    },
  });

  monaco.languages.registerHoverProvider("abuya", {
    provideHover(model, position) {
      const word = model.getWordAtPosition(position);
      if (!word) return null;
      const entry = ABUYA_HOVER_DOCS[word.word];
      if (!entry) return null;
      return {
        range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
        contents: [{ value: `**${entry.title}**` }, { value: entry.body }],
      };
    },
  });

  monaco.languages.registerCompletionItemProvider("abuya", {
    triggerCharacters: [".", "!", "{"],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range: monacoNs.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const suggestions: monacoNs.languages.CompletionItem[] = [
        ...ABUYA_KEYWORDS.map((kw) => ({
          label: kw,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: kw,
          detail: "Dholuo keyword",
          range,
        })),
        ...ABUYA_TYPES.map((ty) => ({
          label: ty,
          kind: monaco.languages.CompletionItemKind.TypeParameter,
          insertText: ty,
          detail: "Abuya Dholuo type",
          range,
        })),
        ...ABUYA_WORD_OPERATORS.map((op) => ({
          label: op,
          kind: monaco.languages.CompletionItemKind.Operator,
          insertText: op,
          detail: "Dholuo operator",
          range,
        })),
        ...ABUYA_CONSTRUCTORS.map((ctor) => ({
          label: ctor,
          kind: monaco.languages.CompletionItemKind.Constructor,
          insertText: ctor,
          detail: "Algebraic constructor",
          range,
        })),
        ...ABUYA_LITERALS.map((lit) => ({
          label: lit,
          kind: monaco.languages.CompletionItemKind.Constant,
          insertText: lit,
          detail: "Dholuo literal",
          range,
        })),
        ...ABUYA_BUILTINS.map((fn) => ({
          label: fn,
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: `${fn}($1)`,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: "Abuya builtin / stdlib",
          range,
        })),
        ...ABUYA_EFFECT_KINDS.map((eff) => ({
          label: `!{${eff}}`,
          kind: monaco.languages.CompletionItemKind.Property,
          insertText: `!{${eff}}`,
          detail: `Effect annotation (${eff})`,
          range,
        })),
      ];

      return { suggestions };
    },
  });
}
