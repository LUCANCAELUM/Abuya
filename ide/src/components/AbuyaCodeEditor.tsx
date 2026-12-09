import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import * as monaco from "monaco-editor";
import {
  Columns2,
  FoldVertical,
  MousePointerClick,
  Search,
  UnfoldVertical,
  WrapText,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import { registerAbuyaMonacoLanguage } from "../language/abuyaTheme";

export interface EditorDiagnosticItem {
  code?: string;
  level?: "error" | "warning";
  message: string;
  hint?: string;
  span?: { line?: number; col?: number; graphemeStart?: number; graphemeEnd?: number };
}

export interface AbuyaCodeEditorHandle {
  focusLine: (line: number, col?: number) => void;
  foldAll: () => void;
  unfoldAll: () => void;
  addNextOccurrence: () => void;
  addCursorBelow: () => void;
  openFind: () => void;
  openReplace: () => void;
  triggerRename: () => void;
}

interface AbuyaCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  onRun?: () => void;
  diagnostics?: EditorDiagnosticItem[];
  onCursorChange?: (pos: { line: number; col: number }) => void;
  activeDebugLine?: number | null;
  breakpoints?: number[];
  onToggleBreakpoint?: (line: number) => void;
  theme?: string;
  showMinimap?: boolean;
  wordWrap?: boolean;
  onToggleWordWrap?: () => void;
  fontSize?: number;
  onFontSizeChange?: (next: number) => void;
  splitOpen?: boolean;
  onToggleSplit?: () => void;
}

if (typeof self !== "undefined" && !(self as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment) {
  (self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
    getWorker() {
      return new editorWorker();
    },
  };
}

export const AbuyaCodeEditor = React.forwardRef<AbuyaCodeEditorHandle, AbuyaCodeEditorProps>(
  (
    {
      value,
      onChange,
      onRun,
      diagnostics = [],
      onCursorChange,
      activeDebugLine = null,
      breakpoints = [],
      onToggleBreakpoint,
      theme = "abuya-obsidian",
      showMinimap = true,
      wordWrap = false,
      onToggleWordWrap,
      fontSize = 14,
      onFontSizeChange,
      splitOpen = false,
      onToggleSplit,
    },
    ref,
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
    const decorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
    const onChangeRef = useRef(onChange);
    const onRunRef = useRef(onRun);
    const onCursorRef = useRef(onCursorChange);
    const onToggleBreakpointRef = useRef(onToggleBreakpoint);
    const suppressChangeRef = useRef(false);
    const [cursorCount, setCursorCount] = useState(1);
    const [minimapEnabled, setMinimapEnabled] = useState(showMinimap);

    onChangeRef.current = onChange;
    onRunRef.current = onRun;
    onCursorRef.current = onCursorChange;
    onToggleBreakpointRef.current = onToggleBreakpoint;

    const foldAll = () => {
      editorRef.current?.getAction("editor.foldAll")?.run();
    };

    const unfoldAll = () => {
      editorRef.current?.getAction("editor.unfoldAll")?.run();
    };

    const addNextOccurrence = () => {
      editorRef.current?.focus();
      editorRef.current?.getAction("editor.action.addSelectionToNextFindMatch")?.run();
    };

    const addCursorBelow = () => {
      editorRef.current?.focus();
      editorRef.current?.getAction("editor.action.insertCursorBelow")?.run();
    };

    const openFind = () => {
      editorRef.current?.focus();
      editorRef.current?.getAction("actions.find")?.run();
    };

    const openReplace = () => {
      editorRef.current?.focus();
      editorRef.current?.getAction("editor.action.startFindReplaceAction")?.run();
    };

    const triggerRename = () => {
      editorRef.current?.focus();
      editorRef.current?.getAction("editor.action.rename")?.run();
    };

    useImperativeHandle(ref, () => ({
      focusLine: (line: number, col = 1) => {
        const ed = editorRef.current;
        if (!ed) return;
        ed.revealLineInCenter(line);
        ed.setPosition({ lineNumber: line, column: col });
        ed.focus();
      },
      foldAll,
      unfoldAll,
      addNextOccurrence,
      addCursorBelow,
      openFind,
      openReplace,
      triggerRename,
    }));

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;

      registerAbuyaMonacoLanguage(monaco);

      const instance = monaco.editor.create(el, {
        value,
        language: "abuya",
        theme,
        automaticLayout: true,
        glyphMargin: true,
        folding: true,
        foldingHighlight: true,
        showFoldingControls: "always",
        multiCursorModifier: "alt",
        fontSize: 14,
        lineHeight: 22,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        fontLigatures: true,
        tabSize: 4,
        insertSpaces: true,
        wordWrap: wordWrap ? "on" : "off",
        stickyScroll: { enabled: true },
        guides: { bracketPairs: true, indentation: true },
        minimap: {
          enabled: minimapEnabled,
          showSlider: "always",
          renderCharacters: true,
          maxColumn: 96,
        },
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        bracketPairColorization: { enabled: true },
        renderLineHighlight: "all",
        padding: { top: 10, bottom: 10 },
        suggestOnTriggerCharacters: true,
      });

      editorRef.current = instance;

      const changeSub = instance.onDidChangeModelContent(() => {
        if (suppressChangeRef.current) return;
        onChangeRef.current(instance.getValue());
      });

      const cursorSub = instance.onDidChangeCursorPosition((ev) => {
        onCursorRef.current?.({ line: ev.position.lineNumber, col: ev.position.column });
        setCursorCount(instance.getSelections()?.length ?? 1);
      });

      const selSub = instance.onDidChangeCursorSelection(() => {
        setCursorCount(instance.getSelections()?.length ?? 1);
      });

      const mouseSub = instance.onMouseDown((ev) => {
        const targetType = ev.target.type;
        const lineNumber = ev.target.position?.lineNumber;
        if (
          lineNumber &&
          (targetType === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN ||
            targetType === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS)
        ) {
          onToggleBreakpointRef.current?.(lineNumber);
        }
      });

      instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
        onRunRef.current?.();
      });

      instance.addCommand(monaco.KeyCode.F9, () => {
        const line = instance.getPosition()?.lineNumber;
        if (line) onToggleBreakpointRef.current?.(line);
      });

      return () => {
        changeSub.dispose();
        cursorSub.dispose();
        selSub.dispose();
        mouseSub.dispose();
        instance.dispose();
        editorRef.current = null;
      };
    }, []);

    useEffect(() => {
      monaco.editor.setTheme(theme);
    }, [theme]);

    useEffect(() => {
      editorRef.current?.updateOptions({
        minimap: { enabled: minimapEnabled, showSlider: "always", renderCharacters: true, maxColumn: 96 },
        wordWrap: wordWrap ? "on" : "off",
        fontSize,
        lineHeight: Math.round(fontSize * 1.55),
      });
    }, [minimapEnabled, wordWrap, fontSize]);

    useEffect(() => {
      const instance = editorRef.current;
      if (!instance) return;
      const current = instance.getValue();
      if (current !== value) {
        suppressChangeRef.current = true;
        const pos = instance.getPosition();
        instance.setValue(value);
        if (pos) {
          instance.setPosition(pos);
        }
        suppressChangeRef.current = false;
      }
    }, [value]);

    useEffect(() => {
      const instance = editorRef.current;
      const model = instance?.getModel();
      if (!model) return;
      const lineCount = model.getLineCount();

      const markers: monaco.editor.IMarkerData[] = diagnostics.map((d) => {
        const line = Math.min(Math.max(1, Number(d.span?.line) || 1), lineCount);
        const col = Math.max(1, Number(d.span?.col) || 1);
        const spanWidth = Math.max(
          1,
          (Number(d.span?.graphemeEnd) || col) - (Number(d.span?.graphemeStart) || col),
        );
        const maxCol = model.getLineMaxColumn(line);
        return {
          severity: d.level === "warning" ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Error,
          startLineNumber: line,
          startColumn: col,
          endLineNumber: line,
          endColumn: Math.min(maxCol, col + spanWidth),
          message: `${d.code ? `[${d.code}] ` : ""}${d.message}${d.hint ? `\nParo: ${d.hint}` : ""}`,
          source: "abuya",
        };
      });

      monaco.editor.setModelMarkers(model, "abuya", markers);
    }, [diagnostics]);

    useEffect(() => {
      const instance = editorRef.current;
      const model = instance?.getModel();
      if (!instance || !model) return;
      if (!decorationsRef.current) {
        decorationsRef.current = instance.createDecorationsCollection();
      }

      const lineCount = model.getLineCount();
      const decs: monaco.editor.IModelDeltaDecoration[] = [];

      for (const bpLine of breakpoints) {
        if (bpLine >= 1 && bpLine <= lineCount) {
          decs.push({
            range: new monaco.Range(bpLine, 1, bpLine, 1),
            options: {
              isWholeLine: true,
              className: "abuya-breakpoint-line",
              glyphMarginClassName: "abuya-breakpoint-glyph",
              glyphMarginHoverMessage: { value: `Breakpoint at line ${bpLine} (click to remove)` },
            },
          });
        }
      }

      if (typeof activeDebugLine === "number" && activeDebugLine >= 1 && activeDebugLine <= lineCount) {
        decs.push({
          range: new monaco.Range(activeDebugLine, 1, activeDebugLine, 1),
          options: {
            isWholeLine: true,
            className: "abuya-debug-active-line",
          },
        });
        instance.revealLineInCenterIfOutsideViewport(activeDebugLine);
      }

      decorationsRef.current.set(decs);
    }, [activeDebugLine, breakpoints]);

    return (
      <div className="flex h-full w-full flex-col overflow-hidden bg-[#0A0D12]">
        <div className="flex h-7 shrink-0 items-center justify-between border-b border-[#1F242D] bg-[#0F131A] px-2.5 text-[10px] font-mono text-slate-400">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="editor-fold-all"
              onClick={foldAll}
              title="Fold all functions, loops & conditional blocks"
              className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-1.5 py-0.5 hover:border-slate-600 hover:text-slate-200"
            >
              <FoldVertical size={10} />
              <span>Fold</span>
            </button>
            <button
              type="button"
              data-testid="editor-unfold-all"
              onClick={unfoldAll}
              title="Unfold all blocks"
              className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-1.5 py-0.5 hover:border-slate-600 hover:text-slate-200"
            >
              <UnfoldVertical size={10} />
              <span>Unfold</span>
            </button>
            <span className="h-3 w-px bg-[#1F242D]" />
            <button
              type="button"
              data-testid="editor-multicursor-next"
              onClick={addNextOccurrence}
              title="Add cursor to next occurrence (Ctrl/Cmd+D)"
              className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-1.5 py-0.5 hover:border-teal-500/40 hover:text-[#2DD4BF]"
            >
              <MousePointerClick size={10} />
              <span>+Next Match</span>
            </button>
            <button
              type="button"
              data-testid="editor-multicursor-below"
              onClick={addCursorBelow}
              title="Insert cursor below (Alt+Click)"
              className="rounded border border-[#1F242D] bg-[#161A21] px-1.5 py-0.5 hover:border-teal-500/40 hover:text-[#2DD4BF]"
            >
              <span>+Cursor Below</span>
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {cursorCount > 1 && (
              <span data-testid="editor-cursor-count" className="text-[#2DD4BF]">
                {cursorCount} cursors
              </span>
            )}
            <button
              type="button"
              data-testid="editor-find-replace"
              onClick={openReplace}
              title="Find & Replace in File (Ctrl+H)"
              className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-1.5 py-0.5 hover:border-slate-600 hover:text-slate-200"
            >
              <Search size={10} />
              <span className="hidden sm:inline">Find</span>
            </button>
            {onToggleWordWrap && (
              <button
                type="button"
                data-testid="editor-toggle-wordwrap"
                onClick={onToggleWordWrap}
                title="Toggle Word Wrap (Alt+Z)"
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 transition ${
                  wordWrap
                    ? "border-teal-500/40 bg-teal-500/10 text-[#2DD4BF]"
                    : "border-[#1F242D] bg-[#161A21] text-slate-400"
                }`}
              >
                <WrapText size={10} />
                <span className="hidden md:inline">Wrap</span>
              </button>
            )}
            {onFontSizeChange && (
              <div className="hidden items-center gap-0.5 sm:flex">
                <button
                  type="button"
                  onClick={() => onFontSizeChange(Math.max(11, fontSize - 1))}
                  title="Zoom Out"
                  className="rounded border border-[#1F242D] bg-[#161A21] p-0.5 hover:text-slate-200"
                >
                  <ZoomOut size={10} />
                </button>
                <button
                  type="button"
                  onClick={() => onFontSizeChange(Math.min(22, fontSize + 1))}
                  title="Zoom In"
                  className="rounded border border-[#1F242D] bg-[#161A21] p-0.5 hover:text-slate-200"
                >
                  <ZoomIn size={10} />
                </button>
              </div>
            )}
            <button
              type="button"
              data-testid="editor-toggle-minimap"
              onClick={() => setMinimapEnabled((v) => !v)}
              className={`rounded border px-1.5 py-0.5 transition ${
                minimapEnabled
                  ? "border-teal-500/40 bg-teal-500/10 text-[#2DD4BF]"
                  : "border-[#1F242D] bg-[#161A21] text-slate-400"
              }`}
            >
              Minimap {minimapEnabled ? "On" : "Off"}
            </button>
            {onToggleSplit && (
              <button
                type="button"
                data-testid="editor-toggle-split"
                onClick={onToggleSplit}
                title="Split Editor Right (Ctrl+\)"
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 transition ${
                  splitOpen
                    ? "border-sky-500/50 bg-sky-500/15 text-sky-300"
                    : "border-[#1F242D] bg-[#161A21] text-slate-400 hover:text-slate-200"
                }`}
              >
                <Columns2 size={10} />
                <span className="hidden sm:inline">Split</span>
              </button>
            )}
          </div>
        </div>
        <div
          ref={containerRef}
          data-testid="abuya-monaco-editor"
          className="min-h-0 flex-1 w-full overflow-hidden bg-[#0A0D12]"
        />
      </div>
    );
  },
);

AbuyaCodeEditor.displayName = "AbuyaCodeEditor";
