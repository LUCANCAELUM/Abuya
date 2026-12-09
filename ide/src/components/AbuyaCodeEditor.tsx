import React, { useEffect, useRef } from "react";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import { registerAbuyaMonacoLanguage } from "../language/abuyaTheme";

export interface EditorDiagnosticItem {
  code?: string;
  level?: "error" | "warning";
  message: string;
  hint?: string;
  span?: { line?: number; col?: number; graphemeStart?: number; graphemeEnd?: number };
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
}

if (typeof self !== "undefined" && !(self as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment) {
  (self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
    getWorker() {
      return new editorWorker();
    },
  };
}

export const AbuyaCodeEditor: React.FC<AbuyaCodeEditorProps> = ({
  value,
  onChange,
  onRun,
  diagnostics = [],
  onCursorChange,
  activeDebugLine = null,
  breakpoints = [],
  onToggleBreakpoint,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const decorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const onChangeRef = useRef(onChange);
  const onRunRef = useRef(onRun);
  const onCursorRef = useRef(onCursorChange);
  const onToggleBreakpointRef = useRef(onToggleBreakpoint);
  const suppressChangeRef = useRef(false);

  onChangeRef.current = onChange;
  onRunRef.current = onRun;
  onCursorRef.current = onCursorChange;
  onToggleBreakpointRef.current = onToggleBreakpoint;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    registerAbuyaMonacoLanguage(monaco);

    const instance = monaco.editor.create(el, {
      value,
      language: "abuya",
      theme: "abuya-obsidian",
      automaticLayout: true,
      glyphMargin: true,
      fontSize: 14,
      lineHeight: 22,
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      fontLigatures: true,
      tabSize: 4,
      insertSpaces: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      bracketPairColorization: { enabled: true },
      renderLineHighlight: "all",
      padding: { top: 12, bottom: 12 },
      suggestOnTriggerCharacters: true,
    });

    editorRef.current = instance;

    const changeSub = instance.onDidChangeModelContent(() => {
      if (suppressChangeRef.current) return;
      onChangeRef.current(instance.getValue());
    });

    const cursorSub = instance.onDidChangeCursorPosition((ev) => {
      onCursorRef.current?.({ line: ev.position.lineNumber, col: ev.position.column });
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
      mouseSub.dispose();
      instance.dispose();
      editorRef.current = null;
    };
  }, []);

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
    <div
      ref={containerRef}
      data-testid="abuya-monaco-editor"
      className="h-full w-full overflow-hidden bg-[#0A0D12]"
    />
  );
};
