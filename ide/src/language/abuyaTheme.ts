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

let monacoAbuyaRegistered = false;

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
