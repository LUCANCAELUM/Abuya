import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as monaco from "monaco-editor";
import { registerAbuyaLanguage } from "../language/abuyaMonarch";
import { registerAbuyaThemes, resolveMonacoThemeId, syncCustomThemesToMonaco } from "../language/abuyaTheme";
import { computeDiagnosticFix } from "../language/autoFix";
import type { ParsedDiagnostic } from "../language/errorParser";
import { lspClient } from "../language/lspClient";
import {
  collapseToPrimaryCursor,
  computeAllOccurrenceSelections,
  computeCursorsAtLineEnds,
  computeNextOccurrenceSelection,
  computeVerticalCursorAddition,
  type CursorSelectionRange,
  type MultiCursorCommand,
} from "../language/multiCursor";
import { pluginManager } from "../state/pluginManager";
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
const diagnosticsByUriRegistry = new Map<string, ParsedDiagnostic[]>();
const lensEmitter = new monaco.Emitter<monaco.languages.CodeLensProvider>();
let onLensSelectCallback: ((fnName: string) => void) | null = null;
let onJumpToLocationCallback: ((filePath: string, line: number, col: number) => void) | null = null;
let lensCommandRegistered = false;

function mapLspKindToMonaco(kind: string): monaco.languages.CompletionItemKind {
  switch (kind) {
    case "function":
      return monaco.languages.CompletionItemKind.Function;
    case "type":
      return monaco.languages.CompletionItemKind.Class;
    case "constructor":
      return monaco.languages.CompletionItemKind.Constructor;
    case "variable":
      return monaco.languages.CompletionItemKind.Variable;
    case "effect":
      return monaco.languages.CompletionItemKind.Event;
    case "module":
      return monaco.languages.CompletionItemKind.Module;
    default:
      return monaco.languages.CompletionItemKind.Keyword;
  }
}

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
          const effectsLabel = fn.effects.length > 0 ? `!{${fn.effects.join(", ")}}` : "!{ler}";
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

    monaco.languages.registerCompletionItemProvider("abuya", {
      triggerCharacters: [".", "!", "@", "^", "&", ":"],
      async provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position);
        const range: monaco.IRange = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };
        const items = await lspClient.completion(
          model.uri.toString(),
          position.lineNumber,
          position.column,
          word.word,
        );
        return {
          suggestions: items.map((it, idx) => ({
            label: it.label,
            kind: mapLspKindToMonaco(it.kind),
            detail: it.detail,
            documentation: it.documentation,
            insertText: it.insertText ?? it.label,
            sortText:
              it.kind === "variable" || it.kind === "function" || it.kind === "constructor" || it.kind === "type"
                ? `0_${String(idx).padStart(4, "0")}`
                : `1_${String(idx).padStart(4, "0")}`,
            range,
          })),
        };
      },
    });

    monaco.languages.registerDefinitionProvider("abuya", {
      async provideDefinition(model, position) {
        const loc = await lspClient.definition(
          model.uri.toString(),
          position.lineNumber,
          position.column,
        );
        if (!loc) return null;
        return {
          uri: monaco.Uri.parse(loc.uri),
          range: new monaco.Range(
            loc.range.start.line + 1,
            loc.range.start.character + 1,
            loc.range.end.line + 1,
            loc.range.end.character + 1,
          ),
        };
      },
    });

    monaco.languages.registerHoverProvider("abuya", {
      async provideHover(model, position) {
        const hv = await lspClient.hover(
          model.uri.toString(),
          position.lineNumber,
          position.column,
        );
        if (!hv) return null;
        const word = model.getWordAtPosition(position);
        const range = word
          ? new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn)
          : new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column + 1);
        return {
          range,
          contents: [{ value: hv.contents }],
        };
      },
    });

    monaco.languages.registerCodeActionProvider("abuya", {
      provideCodeActions(model, range) {
        const diags = diagnosticsByUriRegistry.get(model.uri.toString()) ?? [];
        const code = model.getValue();
        const actions: monaco.languages.CodeAction[] = [];
        for (const d of diags) {
          if (d.line < range.startLineNumber - 1 || d.line > range.endLineNumber + 1) continue;
          const fix = computeDiagnosticFix(code, d);
          if (!fix) continue;
          actions.push({
            title: `Fix: ${fix.title} (${fix.dholuoTitle})`,
            kind: "quickfix",
            isPreferred: true,
            edit: {
              edits: [
                {
                  resource: model.uri,
                  versionId: model.getVersionId(),
                  textEdit: {
                    range: new monaco.Range(
                      fix.edit.startLine,
                      fix.edit.startCol,
                      fix.edit.endLine,
                      fix.edit.endCol,
                    ),
                    text: fix.edit.newText,
                  },
                },
              ],
            },
          });
        }
        return { actions, dispose: () => {} };
      },
    });

    monaco.editor.registerEditorOpener({
      openCodeEditor(source, resource, selectionOrPosition) {
        const currentUri = source.getModel()?.uri.toString();
        const targetUri = resource.toString();
        if (currentUri === targetUri) {
          return false;
        }
        const relPath = targetUri.replace(/^inmemory:\/\/workspace\//, "").replace(/^file:\/\/\//, "");
        let line = 1;
        let col = 1;
        if (selectionOrPosition) {
          if ("startLineNumber" in selectionOrPosition) {
            line = selectionOrPosition.startLineNumber;
            col = selectionOrPosition.startColumn;
          } else if ("lineNumber" in selectionOrPosition) {
            line = selectionOrPosition.lineNumber;
            col = selectionOrPosition.column;
          }
        }
        if (onJumpToLocationCallback) {
          onJumpToLocationCallback(relPath, line, col);
          return true;
        }
        return false;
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

export interface AbuyaEditorHandle {
  focus: () => void;
  runMultiCursorAction: (action: MultiCursorCommand) => number;
  getSelectionCount: () => number;
  getValue: () => string;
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
  onCursorChange: (line: number, col: number, cursorCount: number) => void;
  onFocusPane: () => void;
  onInspectFunction: (fnName: string) => void;
  onJumpToLocation?: (filePath: string, line: number, col: number) => void;
}

export const AbuyaEditor = forwardRef<AbuyaEditorHandle, AbuyaEditorProps>(({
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
  onJumpToLocation,
}, ref) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const gitDecorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const astDecorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const suppressChangeRef = useRef(false);
  const lspVersionRef = useRef(1);
  const lspSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const callbacksRef = useRef({
    onChange,
    onSave,
    onRun,
    onCursorChange,
    onFocusPane,
    onInspectFunction,
    onJumpToLocation,
  });
  callbacksRef.current = {
    onChange,
    onSave,
    onRun,
    onCursorChange,
    onFocusPane,
    onInspectFunction,
    onJumpToLocation,
  };

  useEffect(() => {
    onLensSelectCallback = (fnName) => callbacksRef.current.onInspectFunction(fnName);
    onJumpToLocationCallback = (targetPath, line, col) => callbacksRef.current.onJumpToLocation?.(targetPath, line, col);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        editorRef.current?.focus();
      },
      getSelectionCount: () => {
        return Math.max(1, editorRef.current?.getSelections()?.length ?? 1);
      },
      getValue: () => {
        return editorRef.current?.getModel()?.getValue() ?? "";
      },
      runMultiCursorAction: (action: MultiCursorCommand) => {
        const editor = editorRef.current;
        const model = editor?.getModel();
        if (!editor || !model) return 1;
        editor.focus();

        const text = model.getValue();
        const currentSelections: CursorSelectionRange[] = (editor.getSelections() ?? []).map((s) => ({
          selectionStartLineNumber: s.selectionStartLineNumber,
          selectionStartColumn: s.selectionStartColumn,
          positionLineNumber: s.positionLineNumber,
          positionColumn: s.positionColumn,
        }));

        let next: CursorSelectionRange[] = currentSelections;
        if (action === "addNextOccurrence") {
          next = computeNextOccurrenceSelection(text, currentSelections);
        } else if (action === "selectAllOccurrences") {
          next = computeAllOccurrenceSelections(text, currentSelections);
        } else if (action === "addCursorAbove") {
          next = computeVerticalCursorAddition(text, currentSelections, "above");
        } else if (action === "addCursorBelow") {
          next = computeVerticalCursorAddition(text, currentSelections, "below");
        } else if (action === "addCursorsToLineEnds") {
          next = computeCursorsAtLineEnds(text, currentSelections);
        } else if (action === "collapseCursors") {
          next = collapseToPrimaryCursor(currentSelections);
        }

        if (next.length > 0) {
          const monacoSels = next.map(
            (s) =>
              new monaco.Selection(
                s.selectionStartLineNumber,
                s.selectionStartColumn,
                s.positionLineNumber,
                s.positionColumn,
              ),
          );
          editor.setSelections(monacoSels);
          const tail = monacoSels[monacoSels.length - 1];
          editor.revealPositionInCenterIfOutsideViewport({
            lineNumber: tail.positionLineNumber,
            column: tail.positionColumn,
          });
          return monacoSels.length;
        }
        return Math.max(1, currentSelections.length);
      },
    }),
    [],
  );

  useEffect(() => {
    ensureMonacoSetup();
    const el = containerRef.current;
    if (!el) return;

    const monacoTheme = resolveMonacoThemeId(themeId);

    const uri = monaco.Uri.parse(`inmemory://workspace/${filePath}`);
    let model = monaco.editor.getModel(uri);
    if (!model) {
      model = monaco.editor.createModel(value, language, uri);
    } else if (model.getValue() !== value) {
      suppressChangeRef.current = true;
      model.setValue(value);
      suppressChangeRef.current = false;
    }

    if (language === "abuya") {
      lspVersionRef.current = 1;
      void lspClient.didOpen(uri.toString(), model.getValue(), 1);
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
      multiCursorModifier: "alt",
      multiCursorPaste: "spread",
      multiCursorLimit: 10000,
      columnSelection: false,
      selectionHighlight: true,
    });

    editorRef.current = editor;
    gitDecorationsRef.current = editor.createDecorationsCollection();
    astDecorationsRef.current = editor.createDecorationsCollection();

    const emitCursorState = () => {
      const pos = editor.getPosition();
      const selections = editor.getSelections();
      const count = selections && selections.length > 0 ? selections.length : 1;
      callbacksRef.current.onCursorChange(pos?.lineNumber ?? 1, pos?.column ?? 1, count);
    };

    const changeSub = editor.onDidChangeModelContent(() => {
      if (suppressChangeRef.current) return;
      const nextText = editor.getValue();
      callbacksRef.current.onChange(nextText);
      if (model && model.getLanguageId() === "abuya") {
        if (lspSyncTimerRef.current) clearTimeout(lspSyncTimerRef.current);
        lspSyncTimerRef.current = setTimeout(() => {
          lspVersionRef.current += 1;
          void lspClient.didChange(uri.toString(), nextText, lspVersionRef.current);
        }, 160);
      }
    });

    const cursorSub = editor.onDidChangeCursorPosition(() => {
      emitCursorState();
    });

    const selectionSub = editor.onDidChangeCursorSelection(() => {
      emitCursorState();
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

    emitCursorState();

    return () => {
      if (lspSyncTimerRef.current) clearTimeout(lspSyncTimerRef.current);
      changeSub.dispose();
      cursorSub.dispose();
      selectionSub.dispose();
      focusSub.dispose();
      editor.dispose();
      editorRef.current = null;
    };
  }, [filePath]);

  // Sync language & external value changes (e.g. Format or Auto-Fix)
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
      if (language === "abuya") {
        lspVersionRef.current += 1;
        void lspClient.didChange(model.uri.toString(), value, lspVersionRef.current);
      }
    }
  }, [value, language]);

  // Sync theme (core + dynamically installed custom themes)
  useEffect(() => {
    const applyTheme = () => {
      syncCustomThemesToMonaco(monaco);
      monaco.editor.setTheme(resolveMonacoThemeId(themeId));
    };
    applyTheme();
    const unsub = pluginManager.subscribe(applyTheme);
    return unsub;
  }, [themeId]);

  // Sync minimap
  useEffect(() => {
    editorRef.current?.updateOptions({ minimap: { enabled: minimapEnabled } });
  }, [minimapEnabled]);

  // Sync diagnostics squiggles + quick fix registry
  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    const fileDiags = diagnostics.filter((d) => {
      const df = d.file.replace(/^\.\//, "");
      const fp = filePath.replace(/^\.\//, "");
      return df === fp || df.endsWith(`/${fp}`) || d.file === "main.aby";
    });
    diagnosticsByUriRegistry.set(model.uri.toString(), fileDiags);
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
});

AbuyaEditor.displayName = "AbuyaEditor";
