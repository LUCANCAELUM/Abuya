import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CircleDot,
  FileCode2,
  FolderTree,
  Play,
  RefreshCw,
  RotateCcw,
  SkipForward,
  StepForward,
  Terminal,
  Wand2,
  X,
} from "lucide-react";
import { AbuyaCodeEditor, type EditorDiagnosticItem } from "./components/AbuyaCodeEditor";
import {
  PipelineInspector,
  type InspectorTab,
  type PipelineInspectionData,
} from "./components/PipelineInspector";
import {
  computeContinueIndex,
  computeStepIntoIndex,
  computeStepOutIndex,
  computeStepOverIndex,
  findPeakActiveStepIndex,
} from "./utils/runtimeInspectorHelpers";

interface WorkspaceFileNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: WorkspaceFileNode[];
}

const DEFAULT_SAMPLE = `// Chenro mar Abuya (.aby) - 100% Pure Dholuo Language
tich dupl_ler(n: Namba64) -> Namba64 !{ler} {
    dwoko n * 2;
}

tich __main__() -> Namba64 !{ler, lok, nyis} {
    chwech x: Namba64 = dupl_ler(21);
    nyiso x moloyo 10 {
        x = x + 5;
    } to {
        x = x + 1;
    }
    nyis "Duoko mar Abuya:", x;
    dwoko x;
}
`;

export function App() {
  const [files, setFiles] = useState<WorkspaceFileNode[]>([]);
  const [activeFile, setActiveFile] = useState("examples/abuya_independent.aby");
  const [code, setCode] = useState(DEFAULT_SAMPLE);
  const [inspecting, setInspecting] = useState(false);
  const [running, setRunning] = useState(false);
  const [inspection, setInspection] = useState<(PipelineInspectionData & { diagnostics?: EditorDiagnosticItem[] }) | null>(null);
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [activeDebugLine, setActiveDebugLine] = useState<number | null>(null);
  const [breakpoints, setBreakpoints] = useState<number[]>([]);
  const [debugStepIdx, setDebugStepIdx] = useState<number>(0);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("ast");
  const [consoleOutput, setConsoleOutput] = useState<string>("Ready. Click Ring (Run) or Inspect.");
  const [showInspector, setShowInspector] = useState(true);

  const traceSnapshots = useMemo(() => inspection?.runtimeTrace?.snapshots ?? [], [inspection]);
  const clampedStepIdx =
    traceSnapshots.length > 0 ? Math.min(Math.max(0, debugStepIdx), traceSnapshots.length - 1) : 0;
  const currentDebugSnap = traceSnapshots[clampedStepIdx] ?? null;

  const pickInitialStep = useCallback(
    (snaps: typeof traceSnapshots, bps: number[]): number => {
      if (snaps.length === 0) return 0;
      if (bps.length > 0) {
        const bpSet = new Set(bps);
        const firstHit = snaps.findIndex((s) => bpSet.has(s.line));
        if (firstHit >= 0) return firstHit;
      }
      return findPeakActiveStepIndex(snaps);
    },
    [],
  );

  const inspectSource = useCallback(
    async (sourceText: string, fileLabel: string, bps: number[] = breakpoints) => {
      setInspecting(true);
      try {
        const resp = await fetch("/api/ide/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: sourceText, mode: "auto", title: `${fileLabel} AST` }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = (await resp.json()) as PipelineInspectionData;
        setInspection(json);
        const nextSnaps = json.runtimeTrace?.snapshots ?? [];
        setDebugStepIdx(pickInitialStep(nextSnaps, bps));
      } catch (err) {
        setConsoleOutput(err instanceof Error ? err.message : "Failed to inspect source");
      } finally {
        setInspecting(false);
      }
    },
    [breakpoints, pickInitialStep],
  );

  useEffect(() => {
    void (async () => {
      try {
        const treeRes = await fetch("/api/ide/files");
        if (treeRes.ok) {
          const treeJson = (await treeRes.json()) as { tree?: WorkspaceFileNode[] };
          setFiles(treeJson.tree ?? []);
        }
        const fileRes = await fetch(`/api/ide/file?path=${encodeURIComponent("examples/abuya_independent.aby")}`);
        if (fileRes.ok) {
          const f = (await fileRes.json()) as { content?: string };
          if (typeof f.content === "string" && f.content.trim().length > 0) {
            setCode(f.content);
            await inspectSource(f.content, "examples/abuya_independent.aby", []);
            return;
          }
        }
      } catch {
        // fallback to default sample
      }
      await inspectSource(DEFAULT_SAMPLE, "main.aby", []);
    })();
  }, []);

  const handleOpenFile = async (relPath: string) => {
    try {
      const resp = await fetch(`/api/ide/file?path=${encodeURIComponent(relPath)}`);
      if (!resp.ok) return;
      const data = (await resp.json()) as { content?: string };
      if (typeof data.content === "string") {
        setActiveFile(relPath);
        setBreakpoints([]);
        setCode(data.content);
        await inspectSource(data.content, relPath, []);
      }
    } catch {
      // ignore load error
    }
  };

  const handleRun = async () => {
    setRunning(true);
    try {
      const resp = await fetch("/api/abuya/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, target: "all", trace: true }),
      });
      const res = await resp.json();
      if (!res.ok) {
        const diags = [
          ...(res.lexErrors || []),
          ...(res.parseErrors || []),
          ...(res.semanticDiagnostics || []),
        ]
          .map((d: { code?: string; message?: string; span?: { line?: number; col?: number } }) =>
            `L${d.span?.line ?? 1}:${d.span?.col ?? 1} [${d.code ?? "ABY"}] ${d.message ?? "Error"}`,
          )
          .join("\n");
        setConsoleOutput(diags || res.execution?.error || "Compilation failed");
      } else {
        const stdout = Array.isArray(res.execution?.stdout) ? res.execution.stdout.join("\n") : "";
        setConsoleOutput(stdout || `[Register VM OK · ${res.abycBytesLength ?? 0} bytes]`);
      }
      await inspectSource(code, activeFile, breakpoints);
      if (breakpoints.length > 0) {
        setShowInspector(true);
        setInspectorTab("runtime");
      }
    } finally {
      setRunning(false);
    }
  };

  const handleFormat = async () => {
    const resp = await fetch("/api/abuya/format", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const j = await resp.json();
    if (typeof j.formatted === "string") {
      setCode(j.formatted);
      await inspectSource(j.formatted, activeFile, breakpoints);
    }
  };

  const handleToggleBreakpoint = useCallback((line: number) => {
    setBreakpoints((prev) =>
      prev.includes(line) ? prev.filter((l) => l !== line) : [...prev, line].sort((a, b) => a - b),
    );
  }, []);

  const handleClearBreakpoints = useCallback(() => {
    setBreakpoints([]);
  }, []);

  const ensureRuntimeVisible = useCallback(() => {
    setShowInspector(true);
    setInspectorTab("runtime");
  }, []);

  const handleRestartDebug = useCallback(() => {
    ensureRuntimeVisible();
    setDebugStepIdx(0);
  }, [ensureRuntimeVisible]);

  const handleContinue = useCallback(() => {
    ensureRuntimeVisible();
    setDebugStepIdx((prev) => computeContinueIndex(traceSnapshots, prev, breakpoints));
  }, [breakpoints, ensureRuntimeVisible, traceSnapshots]);

  const handleStepOver = useCallback(() => {
    ensureRuntimeVisible();
    setDebugStepIdx((prev) => computeStepOverIndex(traceSnapshots, prev, breakpoints));
  }, [breakpoints, ensureRuntimeVisible, traceSnapshots]);

  const handleStepInto = useCallback(() => {
    ensureRuntimeVisible();
    setDebugStepIdx((prev) => computeStepIntoIndex(traceSnapshots, prev));
  }, [ensureRuntimeVisible, traceSnapshots]);

  const handleStepOut = useCallback(() => {
    ensureRuntimeVisible();
    setDebugStepIdx((prev) => computeStepOutIndex(traceSnapshots, prev, breakpoints));
  }, [breakpoints, ensureRuntimeVisible, traceSnapshots]);

  const renderTree = (nodes: WorkspaceFileNode[], depth = 0): React.ReactNode =>
    nodes.map((node) => (
      <div key={node.path}>
        {node.type === "dir" ? (
          <div>
            <div
              className="px-2 py-1 text-[11px] font-semibold text-slate-400"
              style={{ paddingLeft: `${depth * 10 + 8}px` }}
            >
              {node.name}/
            </div>
            {node.children ? renderTree(node.children, depth + 1) : null}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void handleOpenFile(node.path)}
            style={{ paddingLeft: `${depth * 10 + 8}px` }}
            className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs transition ${
              activeFile === node.path
                ? "bg-[#161A21] font-medium text-[#2DD4BF]"
                : "text-slate-300 hover:bg-[#161A21]/60"
            }`}
          >
            <FileCode2 size={12} className="shrink-0 opacity-75" />
            <span className="truncate">{node.name}</span>
          </button>
        )}
      </div>
    ));

  const cursorHasBreakpoint = breakpoints.includes(cursorPos.line);
  const canStepForward = traceSnapshots.length > 0 && clampedStepIdx < traceSnapshots.length - 1;
  const canStepOut = canStepForward && (currentDebugSnap?.scopes.length ?? 0) > 1;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0A0D12] text-slate-100">
      {/* Title Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-[#1F242D] bg-[#101318] px-4">
        <div className="flex items-center gap-3">
          <span className="font-mono text-sm font-bold tracking-wider text-[#2DD4BF]">ABUYA STUDIO</span>
          <span className="border-l border-[#1F242D] pl-3 font-mono text-xs text-slate-400">
            {activeFile}
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            Ln {cursorPos.line}, Col {cursorPos.col}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={running}
            className="inline-flex items-center gap-1.5 rounded bg-[#2DD4BF] px-3 py-1 text-xs font-semibold text-[#0A0D12] transition hover:bg-teal-300 disabled:opacity-50"
          >
            <Play size={12} />
            <span>{running ? "Running..." : "Ring (Run)"}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleFormat()}
            className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-1 text-xs text-slate-200 hover:border-slate-600"
          >
            <Wand2 size={12} />
            <span>Chan</span>
          </button>
          <button
            type="button"
            onClick={() => void inspectSource(code, activeFile, breakpoints)}
            className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-1 text-xs text-slate-200 hover:border-slate-600"
          >
            <RefreshCw size={12} className={inspecting ? "animate-spin" : ""} />
            <span>Inspect</span>
          </button>
          <button
            type="button"
            onClick={() => setShowInspector((v) => !v)}
            className="rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-1 text-xs text-sky-300 hover:border-sky-500/40"
          >
            {showInspector ? "Hide Inspector" : "Show Inspector"}
          </button>
          <a
            href="/legacy"
            className="rounded border border-[#1F242D] px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200"
          >
            Playground
          </a>
        </div>
      </header>

      {/* Main Workbench */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Sidebar */}
        <aside className="hidden w-56 shrink-0 flex-col border-r border-[#1F242D] bg-[#101318] md:flex">
          <div className="flex items-center gap-1.5 border-b border-[#1F242D] px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
            <FolderTree size={13} />
            <span>Workspace</span>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-1.5">{renderTree(files)}</div>
        </aside>

        {/* Central Editor + Debug Bar + Console */}
        <main className="flex min-w-0 flex-1 flex-col">
          {/* Editor Step & Breakpoint Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F242D] bg-[#101318] px-3 py-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="editor-toggle-breakpoint"
                onClick={() => handleToggleBreakpoint(cursorPos.line)}
                title="Toggle Breakpoint at cursor line (F9 or click line gutter)"
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-2 py-1 font-mono text-[11px] transition ${
                  cursorHasBreakpoint
                    ? "border-rose-500/50 bg-rose-500/15 text-rose-200"
                    : "border-[#1F242D] bg-[#161A21] text-slate-300 hover:border-slate-600"
                }`}
              >
                <CircleDot size={12} className={cursorHasBreakpoint ? "text-rose-400" : "text-slate-400"} />
                <span>Breakpoint Ln {cursorPos.line}</span>
              </button>

              <span className="h-4 w-px bg-[#1F242D]" />

              <button
                type="button"
                data-testid="editor-debug-start"
                onClick={handleRestartDebug}
                disabled={traceSnapshots.length === 0}
                title="Start step-by-step trace from first instruction"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
              >
                <RotateCcw size={11} />
                <span>Start</span>
              </button>
              <button
                type="button"
                data-testid="editor-debug-continue"
                onClick={handleContinue}
                disabled={!canStepForward}
                title="Continue to next breakpoint"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-[#2DD4BF] hover:border-teal-500/40 disabled:opacity-40"
              >
                <SkipForward size={11} />
                <span>Continue</span>
              </button>
              <button
                type="button"
                data-testid="editor-debug-step-over"
                onClick={handleStepOver}
                disabled={!canStepForward}
                title="Step Over (next line in current scope)"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
              >
                <StepForward size={11} />
                <span>Step Over</span>
              </button>
              <button
                type="button"
                data-testid="editor-debug-step-into"
                onClick={handleStepInto}
                disabled={!canStepForward}
                title="Step Into (enter called function)"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
              >
                <ArrowDownToLine size={11} />
                <span>Step Into</span>
              </button>
              <button
                type="button"
                data-testid="editor-debug-step-out"
                onClick={handleStepOut}
                disabled={!canStepOut}
                title="Step Out (return to caller)"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
              >
                <ArrowUpFromLine size={11} />
                <span>Step Out</span>
              </button>
            </div>

            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
              {breakpoints.length > 0 && (
                <div className="flex items-center gap-1">
                  {breakpoints.slice(0, 4).map((bp) => (
                    <span
                      key={bp}
                      className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#0A0D12] px-1.5 py-0.5 text-[10px] text-rose-300"
                    >
                      <span>Ln {bp}</span>
                      <button
                        type="button"
                        onClick={() => handleToggleBreakpoint(bp)}
                        aria-label={`Remove breakpoint ${bp}`}
                        className="text-slate-500 hover:text-rose-200"
                      >
                        <X size={9} />
                      </button>
                    </span>
                  ))}
                  {breakpoints.length > 4 && (
                    <span className="text-[10px] text-slate-500">+{breakpoints.length - 4}</span>
                  )}
                </div>
              )}

              {currentDebugSnap ? (
                <span className="text-slate-400">
                  <span className="text-[#2DD4BF]">Step {currentDebugSnap.step}</span>
                  <span className="text-slate-600">/{traceSnapshots.length}</span>
                  <span className="mx-1 text-slate-600">·</span>
                  <span>{currentDebugSnap.fnName}</span>
                  <span className="mx-1 text-slate-600">·</span>
                  <span>Ln {currentDebugSnap.line}</span>
                </span>
              ) : (
                <span className="text-slate-500">Gutter click / F9 toggles breakpoint</span>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            <AbuyaCodeEditor
              value={code}
              onChange={setCode}
              onRun={() => void handleRun()}
              diagnostics={inspection?.diagnostics ?? []}
              onCursorChange={setCursorPos}
              activeDebugLine={inspectorTab === "runtime" ? activeDebugLine : null}
              breakpoints={breakpoints}
              onToggleBreakpoint={handleToggleBreakpoint}
            />
          </div>
          <div className="flex h-40 shrink-0 flex-col border-t border-[#1F242D] bg-[#101318]">
            <div className="flex items-center gap-1.5 border-b border-[#1F242D] px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
              <Terminal size={12} className="text-[#2DD4BF]" />
              <span>Console Output</span>
            </div>
            <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs whitespace-pre-wrap text-slate-300">
              {consoleOutput}
            </pre>
          </div>
        </main>

        {/* Live Pipeline & Runtime Inspector */}
        {showInspector && (
          <div className="w-[380px] shrink-0 lg:w-[440px]">
            <PipelineInspector
              fileName={activeFile}
              loading={inspecting}
              data={inspection}
              onRunProgram={() => void handleRun()}
              onActiveLineChange={setActiveDebugLine}
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              stepIdx={clampedStepIdx}
              onStepIdxChange={setDebugStepIdx}
              breakpoints={breakpoints}
              onToggleBreakpoint={handleToggleBreakpoint}
              onClearBreakpoints={handleClearBreakpoints}
              onStepOver={handleStepOver}
              onStepInto={handleStepInto}
              onStepOut={handleStepOut}
              onContinue={handleContinue}
              onRestart={handleRestartDebug}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
