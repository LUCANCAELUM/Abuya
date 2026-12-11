import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bell,
  Blocks,
  BookOpen,
  CheckCircle2,
  CircleDot,
  Command,
  Download,
  FileCode2,
  FlaskConical,
  FolderTree,
  GitBranch,
  Hammer,
  Keyboard,
  Loader2,
  Play,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  SkipForward,
  StepForward,
  TerminalSquare,
  Trash2,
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
import { BreadcrumbsBar } from "./components/BreadcrumbsBar";
import { CommandPalette, type PaletteCommand } from "./components/CommandPalette";
import { EducationalHub } from "./components/EducationalHub";
import { ExtensionsPanel } from "./components/ExtensionsPanel";
import { GitPanel } from "./components/GitPanel";
import { KeybindingModal } from "./components/KeybindingModal";
import {
  PipelineInspector,
  type InspectorTab,
  type PipelineInspectionData,
} from "./components/PipelineInspector";
import { SplitEditorPane } from "./components/SplitEditorPane";
import { StatusBar } from "./components/StatusBar";
import {
  DocsAndCoreSidebar,
  ExplorerSidebar,
  SearchReplaceSidebar,
  type SearchHitItem,
  type WorkspaceFileNode,
} from "./components/StudioSidebarPanels";
import { AbuyaLogo3D } from "./components/three/AbuyaLogo3D";
import keywordMap from "./language/keyword_map.json";
import {
  getEffectiveKey,
  loadKeybindings,
  matchesKeybinding,
  type KeybindingDef,
} from "./language/keybindingManager";
import {
  clampProgress,
  getStageForTick,
  type ExecutionAction,
} from "./language/buildProgress";
import type { TelemetrySamplePoint } from "./language/runtimeTelemetry";
import { detectDesktopOs, extractAbuyaSymbols, flattenWorkspaceFiles } from "./language/vscodeHelpers";
import {
  computeContinueIndex,
  computeStepIntoIndex,
  computeStepOutIndex,
  computeStepOverIndex,
  findPeakActiveStepIndex,
} from "./utils/runtimeInspectorHelpers";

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
  const [workspaceMode, setWorkspaceMode] = useState<"studio" | "playground">("studio");

  const [files, setFiles] = useState<WorkspaceFileNode[]>([]);
  const [openTabs, setOpenTabs] = useState<string[]>(["examples/abuya_independent.aby"]);
  const [activeFile, setActiveFile] = useState("examples/abuya_independent.aby");
  const [code, setCode] = useState(DEFAULT_SAMPLE);
  const [savedCode, setSavedCode] = useState(DEFAULT_SAMPLE);
  const [dirtyFiles, setDirtyFiles] = useState<Record<string, boolean>>({});
  const [newFilePrompt, setNewFilePrompt] = useState(false);
  const [newFilePath, setNewFilePath] = useState("examples/manyien.aby");

  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHitItem[]>([]);

  const [target, setTarget] = useState<BuildTarget>("bytecode");
  const [editorTheme, setEditorTheme] = useState("abuya-obsidian");
  const [wordWrap, setWordWrap] = useState(false);
  const [fontSize, setFontSize] = useState(14);
  const [splitOpen, setSplitOpen] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [gitBranch, setGitBranch] = useState("main");

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [palettePrefix, setPalettePrefix] = useState(">");

  const [notifications, setNotifications] = useState<Array<{ id: string; text: string; time: string }>>([]);
  const [activeToast, setActiveToast] = useState<string | null>(null);
  const [notificationsDrawerOpen, setNotificationsDrawerOpen] = useState(false);

  const [inspecting, setInspecting] = useState(false);
  const [execAction, setExecAction] = useState<ExecutionAction>("idle");
  const [execProgress, setExecProgress] = useState<number>(0);
  const [execStageLabel, setExecStageLabel] = useState<string>("");
  const execTimerRef = useRef<number | null>(null);
  const running = execAction !== "idle";
  const [inspection, setInspection] = useState<
    (PipelineInspectionData & { diagnostics?: EditorDiagnosticItem[] }) | null
  >(null);
  const [ndikDiagnostics, setNdikDiagnostics] = useState<EditorDiagnosticItem[]>([]);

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
  const [showKeybindingsModal, setShowKeybindingsModal] = useState(false);
  const [showEducationalHub, setShowEducationalHub] = useState(false);
  const [keybindings, setKeybindings] = useState<KeybindingDef[]>(() => loadKeybindings());

  const detectedOs = useMemo(() => detectDesktopOs(), []);
  const desktopPlatforms = useMemo(
    () => [
      { id: "windows", osName: "Windows", arch: "x64", label: "Windows (x64 Installer / Portable ZIP)" },
      { id: "macos", osName: "macOS", arch: "Universal", label: "macOS (Apple Silicon & Intel Universal Bundle)" },
      { id: "linux", osName: "Linux", arch: "x64", label: "Linux (x64 AppImage / Tarball)" },
    ],
    [],
  );
  const symbols = useMemo(() => extractAbuyaSymbols(code), [code]);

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

  const pushNotification = useCallback((text: string) => {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    setNotifications((prev) => [entry, ...prev].slice(0, 25));
    setActiveToast(text);
  }, []);

  useEffect(() => {
    if (!activeToast) return;
    const t = window.setTimeout(() => setActiveToast(null), 3800);
    return () => window.clearTimeout(t);
  }, [activeToast]);

  const refreshTree = useCallback(async () => {
    try {
      const [treeRes, wsRes] = await Promise.all([
        fetch("/api/ide/files"),
        fetch("/api/ide/workspace"),
      ]);
      if (treeRes.ok) {
        const treeJson = (await treeRes.json()) as { tree?: WorkspaceFileNode[] };
        setFiles(treeJson.tree ?? []);
      }
      if (wsRes.ok) {
        const wsJson = (await wsRes.json()) as { branch?: string };
        if (wsJson.branch) setGitBranch(wsJson.branch);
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
            setSavedCode(f.content);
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

  const handleOpenFile = useCallback(async (relPath: string, targetLine?: number, targetCol?: number) => {
    try {
      const resp = await fetch(`/api/ide/file?path=${encodeURIComponent(relPath)}`);
      if (!resp.ok) return;
      const data = (await resp.json()) as { content?: string };
      if (typeof data.content === "string") {
        setActiveFile(relPath);
        setOpenTabs((prev) => (prev.includes(relPath) ? prev : [...prev, relPath]));
        setBreakpoints([]);
        setNdikDiagnostics([]);
        setCode(data.content);
        setSavedCode(data.content);
        await inspectSource(data.content, relPath, []);
        if (targetLine) {
          setTimeout(() => editorHandleRef.current?.focusLine(targetLine, targetCol ?? 1), 60);
        }
      }
    } catch {
      // ignore
    }
  }, [inspectSource]);

  const handleCloseTab = (relPath: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const remaining = openTabs.filter((t) => t !== relPath);
    setOpenTabs(remaining);
    if (activeFile === relPath && remaining.length > 0) {
      void handleOpenFile(remaining[remaining.length - 1]);
    }
  };

  const handleSave = useCallback(async (pathOverride?: string, contentOverride?: string) => {
    const p = pathOverride ?? activeFile;
    const c = contentOverride ?? code;
    const r = await fetch("/api/ide/file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: p, content: c }),
    });
    if (r.ok) {
      setDirtyFiles((prev) => ({ ...prev, [p]: false }));
      if (p === activeFile) setSavedCode(c);
      setConsoleOutput((prev) => `${prev ? prev + "\n" : ""}[Saved] ${p}`);
      pushNotification(`Saved ${p}`);
      await refreshTree();
    }
  }, [activeFile, code, pushNotification, refreshTree]);

  const handleInsertSnippet = useCallback((snippet: string) => {
    setCode((prev) => `${prev.trimEnd()}\n\n${snippet}\n`);
    setDirtyFiles((prev) => ({ ...prev, [activeFile]: true }));
    pushNotification("Dholuo snippet inserted into active editor");
  }, [activeFile, pushNotification]);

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
    pushNotification(`Created ${rel}`);
    await refreshTree();
    await handleOpenFile(rel);
  };

  const handleRenameFile = async (oldPath: string, newPath: string) => {
    const res = await fetch("/api/ide/file", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ oldPath, newPath }),
    });
    if (res.ok) {
      setOpenTabs((prev) => prev.map((t) => (t === oldPath ? newPath : t)));
      if (activeFile === oldPath) setActiveFile(newPath);
      pushNotification(`Renamed ${oldPath} -> ${newPath}`);
      await refreshTree();
    }
  };

  const handleDeleteFile = async (rel: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await fetch(`/api/ide/file?path=${encodeURIComponent(rel)}`, { method: "DELETE" });
    setOpenTabs((prev) => prev.filter((t) => t !== rel));
    pushNotification(`Deleted ${rel}`);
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

  const handleRunSearch = async (query: string, opts: { matchCase: boolean; regex: boolean }) => {
    const resp = await fetch("/api/ide/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, matchCase: opts.matchCase, regex: opts.regex }),
    });
    if (resp.ok) {
      const json = await resp.json();
      setSearchHits(Array.isArray(json.results) ? json.results : []);
    }
  };

  const handleReplaceAll = async (opts: {
    query: string;
    replaceWith: string;
    matchCase: boolean;
    regex: boolean;
    pathOnly?: string;
  }) => {
    if (dirtyFiles[activeFile] && (!opts.pathOnly || opts.pathOnly === activeFile)) {
      await handleSave(activeFile, code);
    }
    const resp = await fetch("/api/ide/replace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: opts.query,
        replaceWith: opts.replaceWith,
        matchCase: opts.matchCase,
        regex: opts.regex,
        path: opts.pathOnly,
      }),
    });
    if (resp.ok) {
      const json = (await resp.json()) as { filesModified?: number; replacements?: number; modifiedPaths?: string[] };
      pushNotification(`Replaced ${json.replacements ?? 0} match(es) across ${json.filesModified ?? 0} file(s)`);
      if (json.modifiedPaths?.includes(activeFile)) {
        await handleOpenFile(activeFile);
      }
      await handleRunSearch(opts.query, { matchCase: opts.matchCase, regex: opts.regex });
    }
  };

  const handleNdikLint = useCallback(async () => {
    const resp = await fetch("/ndik", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (!resp.ok) return;
    const j = (await resp.json()) as {
      ok: boolean;
      errors: number;
      warnings: number;
      diagnostics?: Array<{ message: string; hint?: string; line: number; col: number; severity: "error" | "warning" }>;
    };
    const items: EditorDiagnosticItem[] = (j.diagnostics ?? []).map((d) => ({
      code: "NDIK",
      level: d.severity,
      message: d.message,
      hint: d.hint,
      span: { line: d.line, col: d.col },
    }));
    setNdikDiagnostics(items);
    setConsoleOpen(true);
    setConsoleTab(items.length > 0 ? "problems" : "output");
    setConsoleOutput(
      items.length === 0
        ? `[Ndik Dholuo Linter] Ber — 0 style/purity findings in ${activeFile}.`
        : items.map((d) => `L${d.span?.line ?? 1}:${d.span?.col ?? 1} ${d.message}`).join("\n"),
    );
    pushNotification(`Ndik Lint: ${j.errors} errors, ${j.warnings} warnings`);
  }, [activeFile, code, pushNotification]);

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

  const beginExecutionProgress = useCallback((action: Exclude<ExecutionAction, "idle">) => {
    if (execTimerRef.current !== null) {
      window.clearInterval(execTimerRef.current);
      execTimerRef.current = null;
    }
    let tick = 0;
    const initial = getStageForTick(action, tick);
    setExecAction(action);
    setExecProgress(initial.percent);
    setExecStageLabel(initial.label);

    execTimerRef.current = window.setInterval(() => {
      tick += 1;
      const next = getStageForTick(action, tick);
      setExecProgress(next.percent);
      setExecStageLabel(next.label);
    }, 170);
  }, []);

  const endExecutionProgress = useCallback(async () => {
    if (execTimerRef.current !== null) {
      window.clearInterval(execTimerRef.current);
      execTimerRef.current = null;
    }
    setExecProgress(100);
    setExecStageLabel("Done");
    await new Promise<void>((resolve) => window.setTimeout(resolve, 220));
    setExecAction("idle");
    setExecProgress(0);
    setExecStageLabel("");
  }, []);

  useEffect(() => {
    return () => {
      if (execTimerRef.current !== null) {
        window.clearInterval(execTimerRef.current);
      }
    };
  }, []);

  const handleRun = async () => {
    beginExecutionProgress("running");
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
      await endExecutionProgress();
    }
  };

  const handleBuildTarget = async () => {
    beginExecutionProgress("building");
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
      await endExecutionProgress();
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

  const flatFiles = useMemo(() => flattenWorkspaceFiles(files), [files]);

  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const getKey = (id: string) => {
      const b = keybindings.find((k) => k.id === id);
      return b ? getEffectiveKey(b) : undefined;
    };

    return [
      {
        id: "debug.run",
        label: "Ring (Run Program on Register VM)",
        category: "Run",
        shortcut: getKey("debug.run"),
        action: () => void handleRun(),
      },
      {
        id: "debug.build",
        label: "Ger (Build Target Bytecode & WASM)",
        category: "Build",
        shortcut: getKey("debug.build"),
        action: () => void handleBuildTarget(),
      },
      {
        id: "file.save",
        label: "Save File",
        category: "File",
        shortcut: getKey("file.save"),
        action: () => void handleSave(),
      },
      {
        id: "edit.format",
        label: "Gwedo (Format Code)",
        category: "Edit",
        shortcut: getKey("edit.format"),
        action: () => void handleFormat(),
      },
      {
        id: "workbench.keybindings",
        label: "Preferences: Open Keyboard Shortcuts (Gwedo Chochni)",
        category: "Preferences",
        shortcut: "Ctrl+K Ctrl+S",
        action: () => setShowKeybindingsModal(true),
      },
      {
        id: "debug.stepOver",
        label: "Step Over (Kadhi)",
        category: "Debug",
        shortcut: getKey("debug.stepOver"),
        action: () => handleStepOver(),
      },
      {
        id: "debug.stepInto",
        label: "Step Into (Donji)",
        category: "Debug",
        shortcut: getKey("debug.stepInto"),
        action: () => handleStepInto(),
      },
      {
        id: "debug.stepOut",
        label: "Step Out (Wogi)",
        category: "Debug",
        shortcut: getKey("debug.stepOut"),
        action: () => handleStepOut(),
      },
      {
        id: "debug.toggleBreakpoint",
        label: "Toggle Breakpoint (Chuongi)",
        category: "Debug",
        shortcut: getKey("debug.toggleBreakpoint"),
        action: () => handleToggleBreakpoint(cursorPos.line),
      },
      {
        id: "debug.restart",
        label: "Restart Debug Session (Chaki Kendo)",
        category: "Debug",
        shortcut: getKey("debug.restart"),
        action: () => handleRestartDebug(),
      },
      {
        id: "workbench.toggleZen",
        label: "View: Toggle Zen Mode",
        category: "View",
        shortcut: getKey("workbench.toggleZen"),
        action: () => setZenMode((z) => !z),
      },
      {
        id: "workbench.toggleSidebar",
        label: "View: Toggle Primary Sidebar",
        category: "View",
        shortcut: getKey("workbench.toggleSidebar"),
        action: () => setSidebarOpen((s) => !s),
      },
      {
        id: "workbench.toggleConsole",
        label: "View: Toggle Bottom Panel / Console",
        category: "View",
        shortcut: getKey("workbench.toggleConsole"),
        action: () => setConsoleTab((t) => (t ? t : "output")),
      },
      {
        id: "workbench.toggleInspector",
        label: "View: Toggle Pipeline Inspector",
        category: "View",
        shortcut: getKey("workbench.toggleInspector"),
        action: () => setShowInspector((i) => !i),
      },
      {
        id: "view.yathBio",
        label: "View: Yath Bioinformatics & Genomic Dotplot",
        category: "View",
        shortcut: getKey("view.yathBio"),
        action: () => {
          setShowInspector(true);
          setInspectorTab("bio");
        },
      },
      {
        id: "view.uiux",
        label: "View: UI/UX Prototyping & Tailwind Exporter",
        category: "View",
        shortcut: getKey("view.uiux"),
        action: () => {
          setShowInspector(true);
          setInspectorTab("uiux");
        },
      },
      {
        id: "view.playground",
        label: "View: Switch to Abuya Interactive Playground",
        category: "View",
        shortcut: getKey("view.playground"),
        action: () => setWorkspaceMode((m) => (m === "playground" ? "studio" : "playground")),
      },
      {
        id: "abuya.puonjruok",
        label: "Puonjruok: Yaw Kar Puonjruok (Open Educational Hub & Dholuo Docs)",
        category: "Help",
        shortcut: "Ctrl+H",
        action: () => setShowEducationalHub(true),
      },
    ];
  }, [
    keybindings,
    handleRun,
    handleBuildTarget,
    handleSave,
    handleFormat,
    handleStepOver,
    handleStepInto,
    handleStepOut,
    handleToggleBreakpoint,
    cursorPos.line,
    handleRestartDebug,
  ]);

  // Global Keyboard Shortcuts Listener
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (showKeybindingsModal || paletteOpen) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isInput = tag === "input" || tag === "textarea" || Boolean(target?.isContentEditable);

      for (const binding of keybindings) {
        const key = getEffectiveKey(binding);
        if (matchesKeybinding(key, e)) {
          if (isInput && !e.ctrlKey && !e.metaKey && !e.altKey && !key.startsWith("F")) {
            continue;
          }

          e.preventDefault();
          e.stopPropagation();

          switch (binding.id) {
            case "file.save":
              void handleSave();
              break;
            case "edit.format":
              void handleFormat();
              break;
            case "file.quickOpen":
              setPalettePrefix("");
              setPaletteOpen(true);
              break;
            case "workbench.commandPalette":
              setPalettePrefix(">");
              setPaletteOpen(true);
              break;
            case "workbench.gotoLine":
              setPalettePrefix(":");
              setPaletteOpen(true);
              break;
            case "workbench.gotoSymbol":
              setPalettePrefix("@");
              setPaletteOpen(true);
              break;
            case "debug.run":
              void handleRun();
              break;
            case "debug.build":
              void handleBuildTarget();
              break;
            case "debug.stepOver":
              handleStepOver();
              break;
            case "debug.stepInto":
              handleStepInto();
              break;
            case "debug.stepOut":
              handleStepOut();
              break;
            case "debug.toggleBreakpoint":
              handleToggleBreakpoint(cursorPos.line);
              break;
            case "debug.restart":
              handleRestartDebug();
              break;
            case "workbench.toggleZen":
              setZenMode((z) => !z);
              break;
            case "workbench.toggleSidebar":
              setSidebarOpen((s) => !s);
              break;
            case "workbench.toggleConsole":
              setConsoleTab((t) => (t ? t : "output"));
              break;
            case "workbench.toggleInspector":
              setShowInspector((i) => !i);
              break;
            case "view.yathBio":
              setShowInspector(true);
              setInspectorTab("bio");
              break;
            case "view.uiux":
              setShowInspector(true);
              setInspectorTab("uiux");
              break;
            case "view.playground":
              setWorkspaceMode((m) => (m === "playground" ? "studio" : "playground"));
              break;
          }
          return;
        }
      }
    };

    window.addEventListener("keydown", onGlobalKeyDown, true);
    return () => window.removeEventListener("keydown", onGlobalKeyDown, true);
  }, [
    keybindings,
    showKeybindingsModal,
    paletteOpen,
    handleSave,
    handleFormat,
    handleRun,
    handleBuildTarget,
    handleStepOver,
    handleStepInto,
    handleStepOut,
    handleToggleBreakpoint,
    cursorPos.line,
    handleRestartDebug,
  ]);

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
    setWorkspaceMode("studio");
    if (activityTab === tab && sidebarOpen && workspaceMode === "studio") {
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
            aria-busy={execAction === "running"}
            data-progress={execAction === "running" ? clampProgress(execProgress) : undefined}
            title={execAction === "running" ? `Ring: ${execStageLabel} (${clampProgress(execProgress)}%)` : "Compile & execute on Register VM (F5)"}
            className={`relative inline-flex shrink-0 items-center gap-1.5 overflow-hidden whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold transition-all duration-200 ${
              execAction === "running"
                ? "abuya-btn-pulsing-run bg-[#2DD4BF] text-[#0A0D12] cursor-wait"
                : running
                  ? "bg-[#2DD4BF]/50 text-[#0A0D12] cursor-not-allowed"
                  : "bg-[#2DD4BF] text-[#0A0D12] hover:bg-teal-300"
            }`}
          >
            {execAction === "running" ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Play size={12} />
            )}
            <span>
              {execAction === "running" ? `Ring · ${clampProgress(execProgress)}%` : "Ring (Run)"}
            </span>
            {execAction === "running" && (
              <span
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={clampProgress(execProgress)}
                className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden bg-[#0A0D12]/35"
              >
                <span
                  className="abuya-btn-progress-fill relative block h-full bg-[#090E17]"
                  style={{ width: `${clampProgress(execProgress)}%` }}
                >
                  <span className="abuya-btn-progress-shimmer absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/75 to-transparent" />
                </span>
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="toolbar-build"
            onClick={() => void handleBuildTarget()}
            disabled={running}
            aria-busy={execAction === "building"}
            data-progress={execAction === "building" ? clampProgress(execProgress) : undefined}
            title={execAction === "building" ? `Ger: ${execStageLabel} (${clampProgress(execProgress)}%)` : `Build ${target} target (Ctrl+Shift+B)`}
            className={`relative inline-flex shrink-0 items-center gap-1.5 overflow-hidden whitespace-nowrap rounded border px-2.5 py-1 text-xs transition-all duration-200 ${
              execAction === "building"
                ? "abuya-btn-pulsing-build border-sky-400/80 bg-[#101A28] text-sky-200 cursor-wait"
                : running
                  ? "border-[#1F242D] bg-[#161A21]/60 text-slate-500 cursor-not-allowed"
                  : "border-[#1F242D] bg-[#161A21] text-slate-200 hover:border-slate-600"
            }`}
          >
            {execAction === "building" ? (
              <Loader2 size={12} className="animate-spin text-sky-400" />
            ) : (
              <Hammer size={12} />
            )}
            <span>
              {execAction === "building" ? `Ger · ${clampProgress(execProgress)}%` : "Ger"}
            </span>
            {execAction === "building" && (
              <span
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={clampProgress(execProgress)}
                className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden bg-[#0A0D12]/70"
              >
                <span
                  className="abuya-btn-progress-fill relative block h-full bg-gradient-to-r from-[#38BDF8] via-[#2DD4BF] to-[#F59E0B]"
                  style={{ width: `${clampProgress(execProgress)}%` }}
                >
                  <span className="abuya-btn-progress-shimmer absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/80 to-transparent" />
                </span>
              </span>
            )}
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
            data-testid="toolbar-desktop-download"
            onClick={() => setShowInstallerModal(true)}
            title={`Download Abuya Studio Desktop for ${detectedOs.osName} (${detectedOs.arch})`}
            className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-xs text-slate-300 hover:border-sky-500/40 sm:inline-flex"
          >
            <Download size={12} />
            <span className="hidden lg:inline">Desktop ({detectedOs.osName})</span>
            <span className="lg:hidden">Desktop</span>
          </button>

          <button
            type="button"
            data-testid="toolbar-open-puonjruok"
            onClick={() => setShowEducationalHub(true)}
            title="Puonjruok — Open Educational Hub & Dholuo Language Documentation"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-2 py-1 text-xs font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/20 transition"
          >
            <BookOpen size={12} />
            <span className="hidden sm:inline">Puonjruok</span>
          </button>

          <button
            type="button"
            data-testid="toggle-playground-mode"
            onClick={() => setWorkspaceMode((m) => (m === "playground" ? "studio" : "playground"))}
            title="Switch between Abuya Studio IDE and Abuya Browser Playground"
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-2.5 py-1 text-xs font-medium transition ${
              workspaceMode === "playground"
                ? "border-[#2DD4BF]/60 bg-[#2DD4BF] text-[#0A0D12]"
                : "border-[#1F242D] bg-[#161A21] text-[#2DD4BF] hover:border-[#2DD4BF]/50"
            }`}
          >
            <TerminalSquare size={12} />
            <span>{workspaceMode === "playground" ? "Studio IDE" : "Playground"}</span>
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
        {!zenMode && (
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
              const active = workspaceMode === "studio" && sidebarOpen && activityTab === item.id;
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
            <button
              type="button"
              data-testid="activity-playground"
              onClick={() => setWorkspaceMode((m) => (m === "playground" ? "studio" : "playground"))}
              title="Abuya Interactive Playground (WASM, WebGPU, Nyis D3, Reference Guide)"
              className={`flex h-8 w-8 items-center justify-center rounded transition ${
                workspaceMode === "playground"
                  ? "bg-[#161A21] text-[#2DD4BF] ring-1 ring-[#2DD4BF]/40"
                  : "text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
              }`}
            >
              <TerminalSquare size={16} />
            </button>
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
        )}

        {workspaceMode === "playground" ? (
          <section
            data-testid="abuya-playground-view"
            className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#0A0D12]"
          >
            <div className="flex items-center justify-between border-b border-[#1F242D] bg-[#101318] px-3 py-1.5 text-xs">
              <div className="flex items-center gap-2 font-mono">
                <TerminalSquare size={13} className="text-[#2DD4BF]" />
                <span className="font-semibold text-[#2DD4BF]">ABUYA PLAYGROUND</span>
                <span className="text-slate-500">
                  Interactive Sandbox · WASM Browser · WebGPU · Nyis (D3) · Ndik · Reference Guide
                </span>
              </div>
              <button
                type="button"
                data-testid="playground-back-to-studio"
                onClick={() => setWorkspaceMode("studio")}
                className="rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-0.5 text-[11px] text-slate-200 hover:border-[#2DD4BF]/50 hover:text-[#2DD4BF]"
              >
                ← Return to Studio IDE
              </button>
            </div>
            <iframe
              data-testid="abuya-playground-frame"
              src="/playground"
              title="Abuya Interactive Playground"
              className="min-h-0 w-full flex-1 border-0 bg-white"
            />
          </section>
        ) : (
          <>
        {/* Collapsible Sidebar */}
        {!zenMode && sidebarOpen && (
          <aside className="hidden w-64 shrink-0 flex-col border-r border-[#1F242D] bg-[#101318] md:flex">
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => void handleUploadFiles(e)}
            />
            {activityTab === "explorer" && (
              <ExplorerSidebar
                files={files}
                openTabs={openTabs}
                activeFile={activeFile}
                dirtyFiles={dirtyFiles}
                symbols={symbols}
                newFilePrompt={newFilePrompt}
                newFilePath={newFilePath}
                onSetNewFilePrompt={setNewFilePrompt}
                onSetNewFilePath={setNewFilePath}
                onCreateNewFile={(e) => void handleCreateNewFile(e)}
                onOpenFile={(p, l, c) => void handleOpenFile(p, l, c)}
                onCloseTab={handleCloseTab}
                onDeleteFile={(p, e) => void handleDeleteFile(p, e)}
                onRenameFile={handleRenameFile}
                onRefreshTree={() => void refreshTree()}
                onUploadClick={() => uploadInputRef.current?.click()}
                onJumpToLine={(ln, col) => editorHandleRef.current?.focusLine(ln, col ?? 1)}
              />
            )}

            {activityTab === "search" && (
              <SearchReplaceSidebar
                query={searchQuery}
                onQueryChange={setSearchQuery}
                hits={searchHits}
                onRunSearch={handleRunSearch}
                onReplaceAll={handleReplaceAll}
                activeFile={activeFile}
                onOpenHit={(p, l, c) => void handleOpenFile(p, l, c)}
              />
            )}

            {activityTab === "git" && <GitPanel onRefreshWorkspace={() => void refreshTree()} />}

            {activityTab === "tests" && (
              <AbuyaTestExplorer onOpenFile={(p) => void handleOpenFile(p)} />
            )}

            {activityTab === "extensions" && (
              <ExtensionsPanel activeTheme={editorTheme} onSelectTheme={setEditorTheme} />
            )}

            {activityTab === "docs" && (
              <DocsAndCoreSidebar
                code={code}
                onOpenFile={(p) => void handleOpenFile(p)}
                onNotify={pushNotification}
                onInsertCode={handleInsertSnippet}
                onOpenEducationalHub={() => setShowEducationalHub(true)}
              />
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
                    <option value="abuya-lolwe-dusk">Nam Lolwe Dusk (Dholuo Highlighting)</option>
                    <option value="abuya-victoria-dusk">Victoria Dusk</option>
                    <option value="abuya-kisumu-solar">Kisumu Solar</option>
                  </select>
                </label>
                <label className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>Word Wrap (Alt+Z)</span>
                  <input
                    type="checkbox"
                    checked={wordWrap}
                    onChange={(e) => setWordWrap(e.target.checked)}
                    className="accent-[#2DD4BF]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Font Size ({fontSize}px)</span>
                  <input
                    type="range"
                    min={11}
                    max={22}
                    value={fontSize}
                    onChange={(e) => setFontSize(Number(e.target.value))}
                    className="w-full accent-[#2DD4BF]"
                  />
                </label>

                <div className="pt-2 border-t border-[#1F242D] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-300 uppercase tracking-wide">
                      Keyboard Shortcuts
                    </span>
                    <span className="rounded bg-[#161A21] px-1.5 py-0.5 font-mono text-[9px] text-[#2DD4BF]">
                      {keybindings.filter((b) => b.customKey && b.customKey !== b.defaultKey).length} custom
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Configure custom shortcuts for editing, debugging (Ring, Ger, Kadhi), and navigation.
                  </p>
                  <button
                    type="button"
                    data-testid="open-keybindings-btn"
                    onClick={() => setShowKeybindingsModal(true)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#1F242D] bg-[#161A21] py-2 font-mono text-[11px] font-semibold text-slate-200 hover:border-[#2DD4BF]/50 hover:text-[#2DD4BF] transition shadow-xs"
                  >
                    <Keyboard size={13} className="text-[#2DD4BF]" />
                    <span>Customize Keybindings...</span>
                  </button>
                </div>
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
          </>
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
            data-testid="desktop-installer-modal"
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

            <div
              data-testid="desktop-os-detected"
              className="rounded-lg border border-[#2DD4BF]/40 bg-[#2DD4BF]/10 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#2DD4BF]">
                  Auto-Detected Operating System
                </span>
                <span className="rounded bg-[#0A0D12] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                  {detectedOs.arch}
                </span>
              </div>
              <div className="text-sm font-semibold text-slate-100">
                {detectedOs.osName} Desktop &amp; CLI Bundle
              </div>
              <div className="text-[11px] text-slate-400">
                {detectedOs.installHint}
              </div>
              <a
                data-testid="desktop-download-recommended"
                href={`/api/ide/installer/download/${detectedOs.osId}?arch=${encodeURIComponent(detectedOs.arch)}`}
                onClick={() => pushNotification(`Downloading Abuya Studio Desktop for ${detectedOs.osName} (${detectedOs.arch})...`)}
                className="flex items-center justify-center gap-2 rounded bg-[#2DD4BF] px-3 py-2 text-xs font-bold text-[#0A0D12] transition hover:bg-teal-300"
              >
                <Download size={14} />
                <span>Download for {detectedOs.osName} ({detectedOs.arch})</span>
              </a>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                All Operating Systems
              </div>
              {desktopPlatforms.map((p) => {
                const isDetected = p.id === detectedOs.osId;
                return (
                  <a
                    key={p.id}
                    data-testid={`desktop-download-${p.id}`}
                    href={`/api/ide/installer/download/${p.id}?arch=${encodeURIComponent(p.arch)}`}
                    onClick={() => pushNotification(`Downloading Abuya Studio bundle for ${p.osName}...`)}
                    className={`flex items-center justify-between rounded border px-3 py-2 text-xs transition ${
                      isDetected
                        ? "border-[#2DD4BF]/40 bg-[#0A0D12] text-slate-100 hover:border-[#2DD4BF]"
                        : "border-[#1F242D] bg-[#0A0D12] text-slate-300 hover:border-slate-600"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span>{p.label}</span>
                      {isDetected && (
                        <span className="rounded bg-[#2DD4BF]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#2DD4BF]">
                          Recommended
                        </span>
                      )}
                    </span>
                    <Download size={14} className="shrink-0 text-[#2DD4BF]" />
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Keybindings Customizer Modal */}
      <KeybindingModal
        open={showKeybindingsModal}
        onClose={() => setShowKeybindingsModal(false)}
        bindings={keybindings}
        onBindingsChange={setKeybindings}
        onNotify={pushNotification}
      />

      {/* Educational Hub & Puonjruok Modal */}
      {showEducationalHub && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6"
          onClick={() => setShowEducationalHub(false)}
        >
          <div
            data-testid="educational-hub-modal"
            className="h-[90vh] w-full max-w-6xl rounded-2xl border border-[#1E293B] bg-[#090E17] shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <EducationalHub
              open={true}
              onClose={() => setShowEducationalHub(false)}
              onOpenFile={(p) => {
                setShowEducationalHub(false);
                void handleOpenFile(p);
              }}
              onInsertCode={(snip) => {
                setShowEducationalHub(false);
                handleInsertSnippet(snip);
              }}
            />
          </div>
        </div>
      )}

      {/* Quick Open & Command Palette */}
      <CommandPalette
        open={paletteOpen}
        initialPrefix={palettePrefix}
        onClose={() => setPaletteOpen(false)}
        commands={paletteCommands}
        files={flatFiles}
        symbols={symbols}
        onOpenFile={(path) => void handleOpenFile(path)}
        onJumpToLine={(line, col) => editorHandleRef.current?.focusLine(line, col ?? 1)}
      />
    </div>
  );
}

export default App;
