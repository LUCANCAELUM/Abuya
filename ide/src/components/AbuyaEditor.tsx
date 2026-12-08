import React, { useEffect, useRef } from "react";
import * as monaco from "monaco-editor";
import { registerAbuyaLanguage } from "../language/abuyaMonarch";
import { registerAbuyaThemes } from "../language/abuyaTheme";
import type { ParsedDiagnostic } from "../language/errorParser";
import type { FunctionLensMetric, GutterDiffHunk } from "../types";

// Configure Monaco web worker once for Vite
if (typeof self !== "undefined" && !(self as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment) {
  (self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
    getWorker() {
      return new Worker(new URL("monaco-editor/editor/editor.worker.js", import.meta.url), {
        type: "module",
      });
    },
  };
}

let monacoBootstrapped = false;
const lensRegistry = new Map<string, FunctionLensMetric[]>();
const lensEmitter = new monaco.Emitter<monaco.languages.CodeLensProvider>();
let onLensSelectCallback: ((fnName: string) => void) | null = null;
let lensCommandRegistered = false;

function ensureMonacoSetup() {
  if (!monacoBootstrapped) {
    monacoBootstrapped = true;
    registerAbuyaLanguage(monaco);
    registerAbuyaThemes(monaco);

    monaco.languages.registerCodeLensProvider("abuya", {
      onDidChange: lensEmitter.event,
      provideCodeLenses(model) {
        const key = model.uri.toString();
        const lenses = lensRegistry.get(key) ?? [];
        const items: monaco.languages.CodeLens[] = [];
        for (const fn of lenses) {
          const line = Math.max(1, Math.min(fn.line, model.getLineCount()));
          const effectsLabel = fn.effects.length > 0 ? `!{${fn.effects.join(", ")}}` : "!{pure}";
          const title = `${fn.isCoroutine ? "miyo" : "tich"} ${fn.name}  ·  ${fn.astNodes} AST  ·  ${fn.mirInstrs} MIR  ·  ${fn.bytecodeOps} ops  ·  ${fn.compileTimeMs}ms  ·  ${fn.memoryHint}  ·  ${effectsLabel}`;
          items.push({
            range: new monaco.Range(line, 1, line, 1),
            id: `abuya-lens-${fn.name}-${line}`,
            command: {
              id: "abuya.inspectFunction",
              title,
              arguments: [fn.name],
            },
          });
        }
        return { lenses: items, dispose: () => {} };
      },
    });
  }

  if (!lensCommandRegistered) {
    lensCommandRegistered = true;
    monaco.editor.registerCommand("abuya.inspectFunction", (_accessor, fnName: unknown) => {
      if (typeof fnName === "string") {
        onLensSelectCallback?.(fnName);
      }
    });
  }
}

interface AbuyaEditorProps {
  filePath: string;
  value: string;
  language: string;
  themeId: string;
  minimapEnabled: boolean;
  diagnostics: ParsedDiagnostic[];
  gitDiff: GutterDiffHunk;
  codeLenses: FunctionLensMetric[];
  highlightSpan: { line: number; col: number; length?: number; seq: number } | null;
  jumpTo: { line: number; col: number; seq: number } | null;
  onChange: (newValue: string) => void;
  onSave: () => void;
  onRun: () => void;
  onCursorChange: (line: number, col: number) => void;
  onFocusPane: () => void;
  onInspectFunction: (fnName: string) => void;
}

export const AbuyaEditor: React.FC<AbuyaEditorProps> = ({
  filePath,
  value,
  language,
  themeId,
  minimapEnabled,
  diagnostics,
  gitDiff,
  codeLenses,
  highlightSpan,
  jumpTo,
  onChange,
  onSave,
  onRun,
  onCursorChange,
  onFocusPane,
  onInspectFunction,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const gitDecorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const astDecorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const suppressChangeRef = useRef(false);

  const callbacksRef = useRef({ onChange, onSave, onRun, onCursorChange, onFocusPane, onInspectFunction });
  callbacksRef.current = { onChange, onSave, onRun, onCursorChange, onFocusPane, onInspectFunction };

  useEffect(() => {
    onLensSelectCallback = (fnName) => callbacksRef.current.onInspectFunction(fnName);
  }, []);

  useEffect(() => {
    ensureMonacoSetup();
    const el = containerRef.current;
    if (!el) return;

    const monacoTheme =
      themeId === "lolwe-dusk" ? "abuya-lolwe-dusk" : themeId === "daylight" ? "abuya-daylight" : "abuya-obsidian";

    const uri = monaco.Uri.parse(`inmemory://workspace/${filePath}`);
    let model = monaco.editor.getModel(uri);
    if (!model) {
      model = monaco.editor.createModel(value, language, uri);
    } else if (model.getValue() !== value) {
      suppressChangeRef.current = true;
      model.setValue(value);
      suppressChangeRef.current = false;
    }

    const editor = monaco.editor.create(el, {
      model,
      theme: monacoTheme,
      automaticLayout: true,
      fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: 13.5,
      lineHeight: 21,
      fontLigatures: true,
      smoothScrolling: true,
      cursorSmoothCaretAnimation: "on",
      cursorBlinking: "smooth",
      minimap: { enabled: minimapEnabled },
      scrollBeyondLastLine: false,
      renderLineHighlight: "line",
      tabSize: 4,
      insertSpaces: true,
      codeLens: true,
      codeLensFontFamily: "'DM Sans', sans-serif",
      codeLensFontSize: 11,
      padding: { top: 8, bottom: 16 },
      fixedOverflowWidgets: true,
    });

    editorRef.current = editor;
    gitDecorationsRef.current = editor.createDecorationsCollection();
    astDecorationsRef.current = editor.createDecorationsCollection();

    const changeSub = editor.onDidChangeModelContent(() => {
      if (suppressChangeRef.current) return;
      callbacksRef.current.onChange(editor.getValue());
    });

    const cursorSub = editor.onDidChangeCursorPosition((e) => {
      callbacksRef.current.onCursorChange(e.position.lineNumber, e.position.column);
    });

    const focusSub = editor.onDidFocusEditorText(() => {
      callbacksRef.current.onFocusPane();
    });

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      callbacksRef.current.onSave();
    });

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      callbacksRef.current.onRun();
    });

    return () => {
      changeSub.dispose();
      cursorSub.dispose();
      focusSub.dispose();
      editor.dispose();
      editorRef.current = null;
    };
  }, [filePath]);

  // Sync language & external value changes (e.g. Format or Search-Replace)
  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;
    if (model.getLanguageId() !== language) {
      monaco.editor.setModelLanguage(model, language);
    }
    if (model.getValue() !== value) {
      suppressChangeRef.current = true;
      const pos = editor.getPosition();
      model.setValue(value);
      if (pos) editor.setPosition(pos);
      suppressChangeRef.current = false;
    }
  }, [value, language]);

  // Sync theme
  useEffect(() => {
    const monacoTheme =
      themeId === "lolwe-dusk" ? "abuya-lolwe-dusk" : themeId === "daylight" ? "abuya-daylight" : "abuya-obsidian";
    monaco.editor.setTheme(monacoTheme);
  }, [themeId]);

  // Sync minimap
  useEffect(() => {
    editorRef.current?.updateOptions({ minimap: { enabled: minimapEnabled } });
  }, [minimapEnabled]);

  // Sync diagnostics squiggles
  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    const fileDiags = diagnostics.filter((d) => {
      const df = d.file.replace(/^\.\//, "");
      const fp = filePath.replace(/^\.\//, "");
      return df === fp || df.endsWith(`/${fp}`);
    });
    const markers: monaco.editor.IMarkerData[] = fileDiags.map((d) => ({
      startLineNumber: Math.max(1, d.line),
      startColumn: Math.max(1, d.col),
      endLineNumber: Math.max(1, d.line),
      endColumn: Math.max(2, d.col + 6),
      message: `[${d.code}] ${d.message}${d.hint ? `\nHint: ${d.hint}` : ""}`,
      severity:
        d.severity === "error"
          ? monaco.MarkerSeverity.Error
          : d.severity === "warning"
            ? monaco.MarkerSeverity.Warning
            : monaco.MarkerSeverity.Info,
    }));
    monaco.editor.setModelMarkers(model, "abuya", markers);
  }, [diagnostics, filePath]);

  // Sync Git gutter decorations
  useEffect(() => {
    const coll = gitDecorationsRef.current;
    const model = editorRef.current?.getModel();
    if (!coll || !model) return;
    const maxLine = model.getLineCount();
    const decs: monaco.editor.IModelDeltaDecoration[] = [];

    for (const ln of gitDiff.added) {
      if (ln >= 1 && ln <= maxLine) {
        decs.push({
          range: new monaco.Range(ln, 1, ln, 1),
          options: { isWholeLine: true, linesDecorationsClassName: "abuya-git-added" },
        });
      }
    }
    for (const ln of gitDiff.modified) {
      if (ln >= 1 && ln <= maxLine) {
        decs.push({
          range: new monaco.Range(ln, 1, ln, 1),
          options: { isWholeLine: true, linesDecorationsClassName: "abuya-git-modified" },
        });
      }
    }
    for (const ln of gitDiff.deleted) {
      if (ln >= 1 && ln <= maxLine) {
        decs.push({
          range: new monaco.Range(ln, 1, ln, 1),
          options: { isWholeLine: true, linesDecorationsClassName: "abuya-git-deleted" },
        });
      }
    }
    coll.set(decs);
  }, [gitDiff, value]);

  // Sync CodeLens metrics
  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    lensRegistry.set(model.uri.toString(), codeLenses);
    lensEmitter.fire({
      provideCodeLenses: () => ({ lenses: [], dispose: () => {} }),
    });
  }, [codeLenses, filePath]);

  // Handle AST / Token click-to-highlight span
  useEffect(() => {
    const editor = editorRef.current;
    const coll = astDecorationsRef.current;
    if (!editor || !coll) return;
    if (!highlightSpan) {
      coll.set([]);
      return;
    }
    const line = Math.max(1, highlightSpan.line);
    const col = Math.max(1, highlightSpan.col);
    const endCol = col + Math.max(1, highlightSpan.length ?? 6);
    coll.set([
      {
        range: new monaco.Range(line, col, line, endCol),
        options: { inlineClassName: "abuya-ast-highlight" },
      },
    ]);
    editor.revealLineInCenter(line);
  }, [highlightSpan]);

  // Handle jump-to-line/col (diagnostics, search, quick open)
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !jumpTo) return;
    const line = Math.max(1, jumpTo.line);
    const col = Math.max(1, jumpTo.col);
    editor.revealPositionInCenter({ lineNumber: line, column: col });
    editor.setPosition({ lineNumber: line, column: col });
    editor.focus();
  }, [jumpTo]);

  return <div ref={containerRef} className="w-full h-full" />;
};
