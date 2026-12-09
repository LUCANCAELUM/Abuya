import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  Blocks,
  BookOpen,
  CheckCircle2,
  CircleDot,
  Download,
  FileCode2,
  FilePlus,
  FlaskConical,
  FolderTree,
  GitBranch,
  Hammer,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  SkipForward,
  StepForward,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import {
  AbuyaCodeEditor,
  type AbuyaCodeEditorHandle,
  type EditorDiagnosticItem,
} from "./components/AbuyaCodeEditor";
import { AbuyaTestExplorer } from "./components/AbuyaTestExplorer";
import { BottomConsole, type ConsoleTab } from "./components/BottomConsole";
import { ExtensionsPanel } from "./components/ExtensionsPanel";
import { GitPanel } from "./components/GitPanel";
import {
  PipelineInspector,
  type InspectorTab,
  type PipelineInspectionData,
} from "./components/PipelineInspector";
import { AbuyaLogo3D } from "./components/three/AbuyaLogo3D";
import keywordMap from "./language/keyword_map.json";
import type { TelemetrySamplePoint } from "./language/runtimeTelemetry";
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

type ActivityTab = "explorer" | "search" | "git" | "tests" | "extensions" | "docs" | "settings";
type BuildTarget = "bytecode" | "wasm" | "llvm" | "c";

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
  const editorHandleRef = useRef<AbuyaCodeEditorHandle | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const [activityTab, setActivityTab] = useState<ActivityTab>("explorer");
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [files, setFiles] = useState<WorkspaceFileNode[]>([]);
  const [openTabs, setOpenTabs] = useState<string[]>(["examples/abuya_independent.aby"]);
  const [activeFile, setActiveFile] = useState("examples/abuya_independent.aby");
  const [code, setCode] = useState(DEFAULT_SAMPLE);
  const [dirtyFiles, setDirtyFiles] = useState<Record<string, boolean>>({});
  const [newFilePrompt, setNewFilePrompt] = useState(false);
  const [newFilePath, setNewFilePath] = useState("examples/manyien.aby");

  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<Array<{ path: string; line: number; col: number; snippet: string }>>([]);

  const [target, setTarget] = useState<BuildTarget>("bytecode");
  const [editorTheme, setEditorTheme] = useState("abuya-obsidian");
  const [inspecting, setInspecting] = useState(false);
  const [running, setRunning] = useState(false);
  const [inspection, setInspection] = useState<
    (PipelineInspectionData & { diagnostics?: EditorDiagnosticItem[] }) | null
  >(null);

  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [activeDebugLine, setActiveDebugLine] = useState<number | null>(null);
  const [breakpoints, setBreakpoints] = useState<number[]>([]);
  const [debugStepIdx, setDebugStepIdx] = useState<number>(0);

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("ast");
  const [showInspector, setShowInspector] = useState(true);

  const [consoleTab, setConsoleTab] = useState<ConsoleTab>("output");
  const [consoleOutput, setConsoleOutput] = useState<string>("Ready. Click Ring (Run) or Inspect.");
  const [telemetrySamples, setTelemetrySamples] = useState<TelemetrySamplePoint[]>([]);

  const [showLogoModal, setShowLogoModal] = useState(false);
  const [showInstallerModal, setShowInstallerModal] = useState(false);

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

  const refreshTree = useCallback(async () => {
    try {
      const treeRes = await fetch("/api/ide/files");
      if (treeRes.ok) {
        const treeJson = (await treeRes.json()) as { tree?: WorkspaceFileNode[] };
        setFiles(treeJson.tree ?? []);
      }
    } catch {
      // ignore
    }
  }, []);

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
        const json = (await resp.json()) as PipelineInspectionData & {
          diagnostics?: EditorDiagnosticItem[];
        };
        setInspection(json);
        const nextSnaps = json.runtimeTrace?.snapshots ?? [];
        setDebugStepIdx(pickInitialStep(nextSnaps, bps));
        const bio = json.execution?.appPreview?.bio;
        if (bio && (bio.sequences.length > 0 || bio.newickTree)) {
          setInspectorTab((prev) => (prev === "runtime" ? prev : "bio"));
        }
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
      await refreshTree();
      try {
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

  const handleOpenFile = async (relPath: string, targetLine?: number, targetCol?: number) => {
    try {
      const resp = await fetch(`/api/ide/file?path=${encodeURIComponent(relPath)}`);
      if (!resp.ok) return;
      const data = (await resp.json()) as { content?: string };
      if (typeof data.content === "string") {
        setActiveFile(relPath);
        setOpenTabs((prev) => (prev.includes(relPath) ? prev : [...prev, relPath]));
        setBreakpoints([]);
        setCode(data.content);
        await inspectSource(data.content, relPath, []);
        if (targetLine) {
          setTimeout(() => editorHandleRef.current?.focusLine(targetLine, targetCol ?? 1), 60);
        }
      }
    } catch {
      // ignore
    }
  };

  const handleCloseTab = (relPath: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const remaining = openTabs.filter((t) => t !== relPath);
    setOpenTabs(remaining);
    if (activeFile === relPath && remaining.length > 0) {
      void handleOpenFile(remaining[remaining.length - 1]);
    }
  };

  const handleSave = async (pathOverride?: string, contentOverride?: string) => {
    const p = pathOverride ?? activeFile;
    const c = contentOverride ?? code;
    const r = await fetch("/api/ide/file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: p, content: c }),
    });
    if (r.ok) {
      setDirtyFiles((prev) => ({ ...prev, [p]: false }));
      setConsoleOutput((prev) => `${prev ? prev + "\n" : ""}[Saved] ${p}`);
      await refreshTree();
    }
  };

  const handleCreateNewFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const rel = newFilePath.trim();
    if (!rel) return;
    const starter = `// ${rel}\ntich __main__() -> Namba64 !{ler, nyis} {\n    nyis "Ber, Abuya!";\n    dok 0;\n}\n`;
    await fetch("/api/ide/file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: rel, content: starter }),
    });
    setNewFilePrompt(false);
    await refreshTree();
    await handleOpenFile(rel);
  };

  const handleDeleteFile = async (rel: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await fetch(`/api/ide/file?path=${encodeURIComponent(rel)}`, { method: "DELETE" });
    setOpenTabs((prev) => prev.filter((t) => t !== rel));
    await refreshTree();
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const payload: Array<{ path: string; content: string }> = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      const text = await f.text();
      payload.push({ path: `examples/${f.name}`, content: text });
    }
    await fetch("/api/ide/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files: payload }),
    });
    await refreshTree();
    if (payload[0]) await handleOpenFile(payload[0].path);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await fetch("/api/ide/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: searchQuery }),
    });
    if (resp.ok) {
      const json = await resp.json();
      setSearchHits(Array.isArray(json.results) ? json.results : []);
    }
  };

  const streamTelemetryCli = async (command: "ring" | "ger" | "rang") => {
    setTelemetrySamples([]);
    try {
      const resp = await fetch("/api/ide/cli/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command, file: activeFile, target }),
      });
      if (!resp.body) return;
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const chunks = buf.split("\n\n");
        buf = chunks.pop() ?? "";
        for (const chunk of chunks) {
          const evMatch = /^event:\s*(\S+)/m.exec(chunk);
          const dataMatch = /^data:\s*(.+)$/m.exec(chunk);
          if (!evMatch || !dataMatch) continue;
          const evName = evMatch[1];
          const payload = JSON.parse(dataMatch[1]);
          if (evName === "telemetry") {
            setTelemetrySamples((prev) => [...prev.slice(-119), payload as TelemetrySamplePoint]);
          }
        }
      }
    } catch {
      // stream telemetry best-effort
    }
  };

  const handleRun = async () => {
    setRunning(true);
    try {
      if (dirtyFiles[activeFile]) {
        await handleSave(activeFile, code);
      }
      const [runResp] = await Promise.all([
        fetch("/api/abuya/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, target: "all", trace: true }),
        }),
        streamTelemetryCli("ring"),
      ]);
      const res = await runResp.json();
      if (!res.ok) {
        const diags = [
          ...(res.lexErrors || []),
          ...(res.parseErrors || []),
          ...(res.semanticDiagnostics || []),
        ]
          .map(
            (d: { code?: string; message?: string; span?: { line?: number; col?: number } }) =>
              `L${d.span?.line ?? 1}:${d.span?.col ?? 1} [${d.code ?? "ABY"}] ${d.message ?? "Error"}`,
          )
          .join("\n");
        setConsoleOutput(diags || res.execution?.error || "Compilation failed");
        setConsoleTab("problems");
      } else {
        const stdout = Array.isArray(res.execution?.stdout) ? res.execution.stdout.join("\n") : "";
        setConsoleOutput(stdout || `[Register VM OK · ${res.abycBytesLength ?? 0} bytes]`);
        const bio = res.execution?.appPreview?.bio;
        if (bio && (bio.sequences?.length > 0 || bio.newickTree)) {
          setShowInspector(true);
          setInspectorTab("bio");
        }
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

  const handleBuildTarget = async () => {
    setRunning(true);
    try {
      const resp = await fetch("/api/abuya/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, target: "all" }),
      });
      const res = await resp.json();
      if (!res.ok) {
        setConsoleOutput(res.execution?.error || "Build failed — inspect Problems tab");
        setConsoleTab("problems");
        return;
      }
      const header = `[Ger / Build target=${target}]`;
      if (target === "wasm") {
        setConsoleOutput(`${header}\n${res.wasmWat || "WASM binary emitted"}`);
      } else if (target === "llvm") {
        setConsoleOutput(`${header}\n${res.llvmIr || "LLVM IR emitted (native opt/clang DRAFT)"}`);
      } else {
        setConsoleOutput(`${header}\n${res.disassembly || `Bytecode ${res.abycBytesLength} bytes`}`);
      }
      setConsoleTab("output");
    } finally {
      setRunning(false);
    }
  };

  const handleFormat = async () => {
    const resp = await fetch("/api/ide/format", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, path: activeFile }),
    });
    const j = await resp.json();
    if (typeof j.formatted === "string") {
      setCode(j.formatted);
      setDirtyFiles((prev) => ({ ...prev, [activeFile]: true }));
      await inspectSource(j.formatted, activeFile, breakpoints);
    }
  };

  const handleApplyAutoFix = (diag: EditorDiagnosticItem, replacement: string) => {
    const lineIdx = Math.max(0, (diag.span?.line ?? 1) - 1);
    const lines = code.split("\n");
    const targetLine = lines[lineIdx];
    if (!targetLine) return;
    const m = /'([a-zA-Z_]+)'/.exec(diag.message);
    if (!m) return;
    const badWord = m[1];
    lines[lineIdx] = targetLine.replace(new RegExp(`\\b${badWord}\\b`), replacement);
    const nextCode = lines.join("\n");
    setCode(nextCode);
    void inspectSource(nextCode, activeFile, breakpoints);
  };

  const handleFixAllEnglish = () => {
    const kwFixes = (keywordMap.diagnostics?.keywords ?? {}) as Record<string, string>;
    let nextCode = code;
    for (const [eng, dho] of Object.entries(kwFixes)) {
      if (dho && !dho.includes(" ")) {
        nextCode = nextCode.replace(new RegExp(`\\b${eng}\\b`, "g"), dho);
      }
    }
    setCode(nextCode);
    void inspectSource(nextCode, activeFile, breakpoints);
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
          <div
            className={`group flex w-full items-center justify-between rounded pr-1 text-xs transition ${
              activeFile === node.path
                ? "bg-[#161A21] font-medium text-[#2DD4BF]"
                : "text-slate-300 hover:bg-[#161A21]/60"
            }`}
          >
            <button
              type="button"
              onClick={() => void handleOpenFile(node.path)}
              style={{ paddingLeft: `${depth * 10 + 8}px` }}
              className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
            >
              <FileCode2 size={12} className="shrink-0 opacity-75" />
              <span className="truncate">{node.name}</span>
            </button>
            <button
              type="button"
              onClick={(e) => void handleDeleteFile(node.path, e)}
              title={`Delete ${node.name}`}
              className="hidden shrink-0 rounded p-0.5 text-slate-500 hover:text-rose-400 group-hover:inline-flex"
            >
              <Trash2 size={11} />
            </button>
          </div>
        )}
      </div>
    ));

  const cursorHasBreakpoint = breakpoints.includes(cursorPos.line);
  const canStepForward = traceSnapshots.length > 0 && clampedStepIdx < traceSnapshots.length - 1;
  const canStepOut = canStepForward && (currentDebugSnap?.scopes.length ?? 0) > 1;
  const diagnostics = inspection?.diagnostics ?? [];

  const switchActivity = (tab: ActivityTab) => {
    if (activityTab === tab && sidebarOpen) {
      setSidebarOpen(false);
    } else {
      setActivityTab(tab);
      setSidebarOpen(true);
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0A0D12] text-slate-100">
      {/* Title Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#1F242D] bg-[#101318] px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <AbuyaLogo3D size={30} variant="header" onClick={() => setShowLogoModal(true)} />
          <span className="whitespace-nowrap font-mono text-sm font-bold tracking-wider text-[#2DD4BF]">
            ABUYA STUDIO
          </span>
          <span className="hidden border-l border-[#1F242D] pl-2.5 font-mono text-xs text-slate-400 sm:inline">
            {activeFile}
            {dirtyFiles[activeFile] ? " *" : ""}
          </span>
          <span className="hidden font-mono text-[11px] tabular-nums text-slate-500 lg:inline">
            Ln {cursorPos.line}, Col {cursorPos.col}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            aria-label="Compilation Target"
            value={target}
            onChange={(e) => setTarget(e.target.value as BuildTarget)}
            className="rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 font-mono text-[11px] text-slate-200 focus:border-[#2DD4BF]/50 focus:outline-none"
          >
            <option value="bytecode">.abyc VM</option>
            <option value="wasm">WebAssembly</option>
            <option value="llvm">LLVM IR</option>
            <option value="c">C99 Native</option>
          </select>

          <button
            type="button"
            data-testid="toolbar-run"
            onClick={() => void handleRun()}
            disabled={running}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded bg-[#2DD4BF] px-2.5 py-1 text-xs font-semibold text-[#0A0D12] transition hover:bg-teal-300 disabled:opacity-50"
          >
            <Play size={12} />
            <span>{running ? "Running..." : "Ring (Run)"}</span>
          </button>

          <button
            type="button"
            data-testid="toolbar-build"
            onClick={() => void handleBuildTarget()}
            disabled={running}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-xs text-slate-200 hover:border-slate-600"
          >
            <Hammer size={12} />
            <span>Ger</span>
          </button>

          <button
            type="button"
            data-testid="toolbar-check"
            onClick={() => void inspectSource(code, activeFile, breakpoints)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-xs text-slate-200 hover:border-slate-600"
          >
            <CheckCircle2 size={12} className={inspecting ? "animate-spin text-[#2DD4BF]" : "text-emerald-400"} />
            <span>Rang</span>
          </button>

          <button
            type="button"
            onClick={() => void handleFormat()}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-xs text-slate-200 hover:border-slate-600"
          >
            <Wand2 size={12} />
            <span>Chan</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            title="Save active file"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-xs text-slate-200 hover:border-slate-600"
          >
            <Save size={12} />
          </button>

          <button
            type="button"
            onClick={() => setShowInstallerModal(true)}
            title="Download Desktop Studio / CLI Bundle"
            className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-xs text-slate-300 hover:border-sky-500/40 xl:inline-flex"
          >
            <Download size={12} />
            <span>Desktop</span>
          </button>

          <button
            type="button"
            onClick={() => setShowInspector((v) => !v)}
            className="shrink-0 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-1 text-xs text-sky-300 hover:border-sky-500/40"
          >
            {showInspector ? "Hide Inspector" : "Show Inspector"}
          </button>
        </div>
      </header>

      {/* Main Workbench */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Activity Rail */}
        <nav
          aria-label="Studio Activity Rail"
          className="flex w-11 shrink-0 flex-col items-center justify-between border-r border-[#1F242D] bg-[#0D1016] py-2"
        >
          <div className="flex flex-col items-center gap-1.5">
            {(
              [
                { id: "explorer", icon: FolderTree, label: "Explorer" },
                { id: "search", icon: Search, label: "Search Workspace" },
                { id: "git", icon: GitBranch, label: "Source Control & GitHub Sync" },
                { id: "tests", icon: FlaskConical, label: "Test Runner & Explorer" },
                { id: "extensions", icon: Blocks, label: "Extensions & Themes" },
                { id: "docs", icon: BookOpen, label: "Dholuo Docs & Yath Bio" },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = sidebarOpen && activityTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`activity-${item.id}`}
                  onClick={() => switchActivity(item.id)}
                  title={item.label}
                  className={`flex h-8 w-8 items-center justify-center rounded transition ${
                    active
                      ? "bg-[#161A21] text-[#2DD4BF] ring-1 ring-[#2DD4BF]/40"
                      : "text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
                  }`}
                >
                  <Icon size={16} />
                </button>
              );
            })}
          </div>
          <button
            type="button"
            data-testid="activity-settings"
            onClick={() => switchActivity("settings")}
            title="Studio Settings"
            className={`flex h-8 w-8 items-center justify-center rounded transition ${
              sidebarOpen && activityTab === "settings"
                ? "bg-[#161A21] text-[#2DD4BF]"
                : "text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
            }`}
          >
            <Settings size={16} />
          </button>
        </nav>

        {/* Collapsible Sidebar */}
        {sidebarOpen && (
          <aside className="hidden w-60 shrink-0 flex-col border-r border-[#1F242D] bg-[#101318] md:flex">
            {activityTab === "explorer" && (
              <>
                <div className="flex items-center justify-between border-b border-[#1F242D] px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                  <span>Workspace</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setNewFilePrompt((v) => !v)}
                      title="New Abuya file"
                      className="rounded p-1 hover:bg-[#161A21] hover:text-[#2DD4BF]"
                    >
                      <FilePlus size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => uploadInputRef.current?.click()}
                      title="Upload files"
                      className="rounded p-1 hover:bg-[#161A21] hover:text-[#2DD4BF]"
                    >
                      <Upload size={12} />
                    </button>
                    <a
                      href="/api/ide/zip/export"
                      title="Download workspace ZIP"
                      className="rounded p-1 hover:bg-[#161A21] hover:text-[#2DD4BF]"
                    >
                      <Archive size={12} />
                    </a>
                    <button
                      type="button"
                      onClick={() => void refreshTree()}
                      title="Refresh files"
                      className="rounded p-1 hover:bg-[#161A21]"
                    >
                      <RefreshCw size={11} />
                    </button>
                  </div>
                </div>
                <input
                  ref={uploadInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleUploadFiles(e)}
                />
                {newFilePrompt && (
                  <form onSubmit={handleCreateNewFile} className="border-b border-[#1F242D] p-2 space-y-1">
                    <input
                      type="text"
                      value={newFilePath}
                      onChange={(e) => setNewFilePath(e.target.value)}
                      className="w-full rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 font-mono text-[11px] text-slate-200"
                    />
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setNewFilePrompt(false)}
                        className="rounded px-2 py-0.5 text-[10px] text-slate-400"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="rounded bg-[#2DD4BF] px-2 py-0.5 text-[10px] font-semibold text-[#0A0D12]"
                      >
                        Create
                      </button>
                    </div>
                  </form>
                )}
                <div className="min-h-0 flex-1 overflow-auto p-1.5">{renderTree(files)}</div>
              </>
            )}

            {activityTab === "search" && (
              <div className="flex h-full flex-col overflow-hidden">
                <div className="border-b border-[#1F242D] px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                  Workspace Search
                </div>
                <form onSubmit={handleSearch} className="border-b border-[#1F242D] p-2 flex gap-1">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search .aby / .abu..."
                    className="min-w-0 flex-1 rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 font-mono text-[11px] text-slate-200"
                  />
                  <button
                    type="submit"
                    className="rounded bg-[#161A21] px-2 py-1 text-[11px] text-[#2DD4BF]"
                  >
                    Go
                  </button>
                </form>
                <div className="min-h-0 flex-1 overflow-auto p-1.5 space-y-1">
                  {searchHits.map((hit, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => void handleOpenFile(hit.path, hit.line, hit.col)}
                      className="block w-full rounded border border-[#1F242D]/60 bg-[#0A0D12] p-1.5 text-left hover:border-[#2DD4BF]/50"
                    >
                      <div className="truncate font-mono text-[10px] text-[#2DD4BF]">
                        {hit.path}:{hit.line}
                      </div>
                      <div className="truncate font-mono text-[10px] text-slate-400">{hit.snippet}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activityTab === "git" && <GitPanel onRefreshWorkspace={() => void refreshTree()} />}

            {activityTab === "tests" && (
              <AbuyaTestExplorer onOpenFile={(p) => void handleOpenFile(p)} />
            )}

            {activityTab === "extensions" && (
              <ExtensionsPanel activeTheme={editorTheme} onSelectTheme={setEditorTheme} />
            )}

            {activityTab === "docs" && (
              <div className="min-h-0 flex-1 overflow-auto p-3 space-y-3 text-xs">
                <div className="text-[11px] font-semibold tracking-wide text-[#2DD4BF] uppercase">
                  Abuya Dholuo & Yath Bio Guide
                </div>
                <div className="space-y-1.5 font-mono text-[11px] text-slate-300">
                  <div><strong className="text-purple-300">tich</strong> name(...) !&#123;ler&#125; — Function</div>
                  <div><strong className="text-purple-300">ket / chwech</strong> — Variable binding</div>
                  <div><strong className="text-purple-300">nyiso / ka ... to</strong> — Branch / Match</div>
                  <div><strong className="text-purple-300">kinde / kuom</strong> — Loops</div>
                  <div><strong className="text-purple-300">dok / dwoko</strong> — Return</div>
                  <div><strong className="text-purple-300">nyis</strong> — Print output</div>
                </div>
                <div className="border-t border-[#1F242D] pt-2 space-y-1.5 font-mono text-[10px] text-slate-300">
                  <div className="text-[#2DD4BF] font-semibold">core.yath (!&#123;yath&#125;)</div>
                  <div>yath_som_fasta(raw) — Parse FASTA</div>
                  <div>yath_gc(seq) — Compute GC%</div>
                  <div>yath_lok_rna(seq) — DNA→RNA</div>
                  <div>yath_kien_dna(seq) — RevComp</div>
                  <div>yath_pimo_nuk(a, b) — Nucleotide diffs</div>
                  <div>yath_p_bor(a, b) — p-distance</div>
                  <div>yath_nj(labels, mat) — NJ Newick tree</div>
                  <button
                    type="button"
                    onClick={() => void handleOpenFile("examples/yath_nech.aby")}
                    className="mt-1 w-full rounded bg-[#2DD4BF]/15 border border-[#2DD4BF]/40 px-2 py-1 text-[#2DD4BF] hover:bg-[#2DD4BF]/25"
                  >
                    Open examples/yath_nech.aby
                  </button>
                </div>
              </div>
            )}

            {activityTab === "settings" && (
              <div className="min-h-0 flex-1 overflow-auto p-3 space-y-3 text-xs">
                <div className="text-[11px] font-semibold tracking-wide text-slate-300 uppercase">
                  Studio Preferences
                </div>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Editor Theme</span>
                  <select
                    value={editorTheme}
                    onChange={(e) => setEditorTheme(e.target.value)}
                    className="w-full rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 font-mono text-[11px] text-slate-200"
                  >
                    <option value="abuya-obsidian">Abuya Obsidian</option>
                    <option value="abuya-victoria-dusk">Nam Lolwe Dusk</option>
                    <option value="abuya-kisumu-solar">Kisumu Solar</option>
                  </select>
                </label>
              </div>
            )}
          </aside>
        )}

        {/* Central Editor + Open File Tabs + Step Toolbar + Console */}
        <main className="flex min-w-0 flex-1 flex-col">
          {/* Open File Tabs */}
          <div className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto border-b border-[#1F242D] bg-[#0D1016] px-2">
            {openTabs.map((tabPath) => {
              const active = tabPath === activeFile;
              return (
                <div
                  key={tabPath}
                  onClick={() => void handleOpenFile(tabPath)}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-t border-x border-t px-2.5 py-1 font-mono text-[11px] transition ${
                    active
                      ? "border-[#1F242D] bg-[#0A0D12] text-[#2DD4BF]"
                      : "border-transparent bg-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <span>{tabPath.split("/").pop()}</span>
                  {dirtyFiles[tabPath] && <span className="text-amber-400">*</span>}
                  {openTabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => handleCloseTab(tabPath, e)}
                      className="text-slate-500 hover:text-rose-300"
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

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
                className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
              >
                <ArrowUpFromLine size={11} />
                <span>Step Out</span>
              </button>
            </div>

            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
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
              ref={editorHandleRef}
              value={code}
              onChange={(nextVal) => {
                setCode(nextVal);
                setDirtyFiles((prev) => ({ ...prev, [activeFile]: true }));
              }}
              onRun={() => void handleRun()}
              diagnostics={diagnostics}
              onCursorChange={setCursorPos}
              activeDebugLine={inspectorTab === "runtime" ? activeDebugLine : null}
              breakpoints={breakpoints}
              onToggleBreakpoint={handleToggleBreakpoint}
              theme={editorTheme}
              showMinimap={true}
            />
          </div>

          <BottomConsole
            activeTab={consoleTab}
            onTabChange={setConsoleTab}
            output={consoleOutput}
            diagnostics={diagnostics}
            telemetrySamples={telemetrySamples}
            running={running}
            onJumpToLine={(ln, col) => editorHandleRef.current?.focusLine(ln, col)}
            onApplyAutoFix={handleApplyAutoFix}
            onFixAllEnglish={handleFixAllEnglish}
          />
        </main>

        {/* Live Pipeline, Runtime & Yath Bio Inspector */}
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

      {/* 3D Logo Showcase Modal */}
      {showLogoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setShowLogoModal(false)}
        >
          <div
            className="flex flex-col items-center gap-4 rounded-xl border border-[#1F242D] bg-[#101318] p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <AbuyaLogo3D size={220} variant="showcase" />
            <div>
              <h2 className="font-mono text-base font-bold tracking-wider text-[#2DD4BF]">
                ABUYA STUDIO
              </h2>
              <p className="mt-1 max-w-xs text-xs text-slate-400">
                100% Pure Dholuo Compiled Programming Language · Register VM, C99 Native Runtime, WebAssembly &amp; Yath Bioinformatics.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowLogoModal(false)}
              className="rounded border border-[#1F242D] bg-[#161A21] px-4 py-1.5 text-xs text-slate-200 hover:border-[#2DD4BF]/50"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Desktop Studio Installer Modal */}
      {showInstallerModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setShowInstallerModal(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[#1F242D] bg-[#101318] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#1F242D] pb-2">
              <span className="font-mono text-sm font-bold text-[#2DD4BF]">
                Download Abuya Studio Desktop
              </span>
              <button
                type="button"
                onClick={() => setShowInstallerModal(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Download the Abuya Studio source, C99 runtime, and Electron wrapper bundle for your operating system:
            </p>
            <div className="space-y-2">
              {[
                { id: "linux", label: "Linux (x64 Bundle + C99 Runtime)" },
                { id: "macos", label: "macOS (Universal Bundle)" },
                { id: "windows", label: "Windows (Portable Bundle)" },
              ].map((p) => (
                <a
                  key={p.id}
                  href={`/api/ide/installer/download/${p.id}`}
                  className="flex items-center justify-between rounded border border-[#1F242D] bg-[#0A0D12] px-3 py-2 text-xs text-slate-200 hover:border-[#2DD4BF]/50"
                >
                  <span>{p.label}</span>
                  <Download size={14} className="text-[#2DD4BF]" />
                </a>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
