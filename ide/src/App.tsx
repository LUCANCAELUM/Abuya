import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TitleBar } from "./components/TitleBar";
import { ActivityRail, type SidebarTab } from "./components/ActivityRail";
import { FileExplorer } from "./components/FileExplorer";
import { GlobalSearch } from "./components/GlobalSearch";
import { GitPanel } from "./components/GitPanel";
import { PluginPanel } from "./components/PluginPanel";
import { EditorSplitView } from "./components/EditorSplitView";
import { PipelineInspector } from "./components/PipelineInspector";
import { BottomConsole, type BottomTab } from "./components/BottomConsole";
import { CommandPalette, type PaletteCommand } from "./components/CommandPalette";
import { StatusBar } from "./components/StatusBar";
import { SettingsPanel } from "./components/SettingsPanel";
import { EducationalHub } from "./components/EducationalHub";
import { PlaygroundView } from "./components/PlaygroundView";
import { AbuyaLogoShowcaseModal } from "./components/AbuyaLogoShowcaseModal";
import { PWAInstallModal } from "./components/PWAInstallModal";
import type { AbuyaLogoFinish, AbuyaTelemetryStatus } from "./components/three/abuyaLogoGeometry";
import {
  parseCompilerStderr,
  type ParsedDiagnostic,
  tUi,
  getCommandTranslation,
} from "./language/errorParser";
import { pluginManager, type PluginHostSnapshot } from "./state/pluginManager";
import {
  DEFAULT_COMMAND_SHORTCUTS,
  loadKeybindingOverrides,
  matchesShortcut,
  resolveCommandShortcut,
  saveKeybindingOverrides,
} from "./state/keybindings";
import type {
  AbuyaTomlInfo,
  CompileTargetOption,
  EditorGroupState,
  FileTreeNode,
  FunctionLensMetric,
  GitStatusPayload,
  GutterDiffHunk,
  InspectResult,
  OpenBuffer,
  ThemeId,
} from "./types";

function flattenFiles(nodes: FileTreeNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.type === "file") out.push(n.path);
    else if (n.children) flattenFiles(n.children, out);
  }
  return out;
}

function detectLanguage(filePath: string): string {
  if (filePath.endsWith(".aby") || filePath.endsWith(".abu")) return "abuya";
  if (filePath.endsWith(".ts") || filePath.endsWith(".tsx")) return "typescript";
  if (filePath.endsWith(".js") || filePath.endsWith(".jsx")) return "javascript";
  if (filePath.endsWith(".json")) return "json";
  if (filePath.endsWith(".md")) return "markdown";
  if (filePath.endsWith(".css")) return "css";
  if (filePath.endsWith(".html")) return "html";
  return "plaintext";
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return window.btoa(binary);
}

export const App: React.FC = () => {
  const [rootName, setRootName] = useState("abuya");
  const [abuyaToml, setAbuyaToml] = useState<AbuyaTomlInfo | null>(null);
  const [tree, setTree] = useState<FileTreeNode[]>([]);
  const [gitStatus, setGitStatus] = useState<GitStatusPayload>({
    gitAvailable: false,
    branch: "local-snapshot",
    changes: [],
  });

  const [buffers, setBuffers] = useState<Record<string, OpenBuffer>>({});
  const [groups, setGroups] = useState<EditorGroupState[]>([
    { id: "primary", tabs: [], activeTab: null },
  ]);
  const [activeGroupId, setActiveGroupId] = useState("primary");

  const [sidebarTab, setSidebarTab] = useState<SidebarTab | null>("explorer");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [bottomOpen, setBottomOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<BottomTab>("output");
  const [minimapEnabled, setMinimapEnabled] = useState(false);
  const [target, setTarget] = useState<CompileTargetOption>("vm");
  const [themeId, setThemeId] = useState<ThemeId>("obsidian");
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [isBusy, setIsBusy] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState<"commands" | "files">("commands");

  const [inspectResult, setInspectResult] = useState<InspectResult | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [codeLensesByPath, setCodeLensesByPath] = useState<Record<string, FunctionLensMetric[]>>({});
  const [cliDiagnostics, setCliDiagnostics] = useState<ParsedDiagnostic[]>([]);
  const [pluginDiagnostics, setPluginDiagnostics] = useState<ParsedDiagnostic[]>([]);
  const [gitDiffs, setGitDiffs] = useState<Record<string, GutterDiffHunk>>({});
  const [highlightSpan, setHighlightSpan] = useState<{
    path: string;
    line: number;
    col: number;
    length?: number;
    seq: number;
  } | null>(null);
  const [jumpTo, setJumpTo] = useState<{ path: string; line: number; col: number; seq: number } | null>(null);
  const [focusedFunction, setFocusedFunction] = useState<string | null>(null);
  const [playgroundOpen, setPlaygroundOpen] = useState(false);
  const [playgroundInspect, setPlaygroundInspect] = useState<{
    result: InspectResult | null;
    path: string;
    loading: boolean;
  }>({ result: null, path: "playground.aby", loading: false });
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [logoFinish, setLogoFinish] = useState<AbuyaLogoFinish>("obsidian-teal");
  const [keybindingOverrides, setKeybindingOverrides] = useState<Record<string, string>>(() =>
    loadKeybindingOverrides(),
  );
  const [revealFolderRequest, setRevealFolderRequest] = useState<{ path: string; seq: number } | null>(null);

  const [buildLogs, setBuildLogs] = useState<
    Array<{ id: string; text: string; kind: "stdout" | "stderr" | "cmd" | "info" }>
  >([]);
  const [pluginSnapshot, setPluginSnapshot] = useState<PluginHostSnapshot>(() => pluginManager.getSnapshot());

  const seqRef = useRef(1);
  const revealSeqRef = useRef(1);
  const isRecordingShortcutRef = useRef(false);
  const localOpenInputRef = useRef<HTMLInputElement | null>(null);
  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? groups[0];
  const activeFilePath = activeGroup?.activeTab ?? null;
  const activeBuffer = activeFilePath ? buffers[activeFilePath] : undefined;

  const appendLog = useCallback((text: string, kind: "stdout" | "stderr" | "cmd" | "info") => {
    if (!text) return;
    setBuildLogs((prev) => [...prev.slice(-200), { id: `${Date.now()}-${Math.random()}`, text, kind }]);
  }, []);

  const showNotice = useCallback((msg: string) => {
    setNotification(msg);
    setTimeout(() => {
      setNotification((curr) => (curr === msg ? null : curr));
    }, 3800);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", themeId);
    if (themeId === "daylight") document.documentElement.classList.remove("dark");
    else document.documentElement.classList.add("dark");
  }, [themeId]);

  // Bootstrap plugins
  useEffect(() => {
    pluginManager.setCallbacks({
      openPanel: (panelId) => setSidebarTab(`plugin:${panelId}`),
      notify: (msg) => showNotice(msg),
    });
    const unsub = pluginManager.subscribe(() => setPluginSnapshot(pluginManager.getSnapshot()));
    void pluginManager.loadFromServer();
    return unsub;
  }, [showNotice]);

  const refreshGitStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/ide/git/status");
      if (res.ok) {
        setGitStatus((await res.json()) as GitStatusPayload);
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshDiffForFile = useCallback(async (relPath: string, content: string) => {
    try {
      const res = await fetch("/api/ide/git/diff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: relPath, content }),
      });
      if (res.ok) {
        const hunk = (await res.json()) as GutterDiffHunk;
        setGitDiffs((prev) => ({ ...prev, [relPath]: hunk }));
      }
    } catch {
      // ignore
    }
  }, []);

  const openFile = useCallback(
    async (relPath: string, targetGroupId?: string, line?: number, col?: number) => {
      setPlaygroundOpen(false);
      const grpId = targetGroupId ?? activeGroupId;
      let existing = buffers[relPath];
      if (!existing) {
        const res = await fetch(`/api/ide/file?path=${encodeURIComponent(relPath)}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          path: string;
          content: string;
          isBinary?: boolean;
          isZip?: boolean;
          mimeType?: string;
          sizeBytes?: number;
          base64Preview?: string;
        };
        existing = {
          path: relPath,
          content: data.content ?? "",
          savedContent: data.content ?? "",
          isDirty: false,
          language: detectLanguage(relPath),
          isBinary: Boolean(data.isBinary),
          isZip: Boolean(data.isZip),
          mimeType: data.mimeType,
          sizeBytes: data.sizeBytes,
          base64Preview: data.base64Preview,
        };
        setBuffers((prev) => ({ ...prev, [relPath]: existing! }));
        if (!existing.isBinary) {
          void refreshDiffForFile(relPath, existing.content);
        }
      }

      setGroups((prev) =>
        prev.map((g) => {
          if (g.id !== grpId) return g;
          const tabs = g.tabs.includes(relPath) ? g.tabs : [...g.tabs, relPath];
          return { ...g, tabs, activeTab: relPath };
        }),
      );

      if (line !== undefined && !existing.isBinary) {
        seqRef.current += 1;
        setJumpTo({ path: relPath, line, col: col ?? 1, seq: seqRef.current });
      }
    },
    [activeGroupId, buffers, refreshDiffForFile],
  );

  const importLocalFiles = useCallback(
    async (fileList: FileList | File[], targetDir = "") => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const payloadFiles = await Promise.all(
        files.map(async (f) => ({
          name: f.name,
          base64: arrayBufferToBase64(await f.arrayBuffer()),
        })),
      );

      const res = await fetch("/api/ide/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetDir, files: payloadFiles }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        uploaded?: Array<{ path: string; isBinary: boolean; isZip: boolean }>;
        tree?: FileTreeNode[];
      };

      if (!res.ok || !data.uploaded || data.uploaded.length === 0) {
        showNotice(data.error ? `${tUi("import_failed")}: ${data.error}` : tUi("import_failed"));
        return;
      }

      if (data.tree) {
        setTree(data.tree);
      }

      // Clear any cached buffers for overwritten uploaded paths so reopening loads fresh bytes
      const uploadedPaths = new Set(data.uploaded.map((u) => u.path));
      setBuffers((prev) => {
        const next = { ...prev };
        for (const p of uploadedPaths) {
          delete next[p];
        }
        return next;
      });

      if (targetDir) {
        revealSeqRef.current += 1;
        setRevealFolderRequest({ path: targetDir, seq: revealSeqRef.current });
      }

      // Open the first uploaded file immediately (supports text, binary hex/image, and .zip archive inspector)
      const firstPath = data.uploaded[0].path;
      const fileRes = await fetch(`/api/ide/file?path=${encodeURIComponent(firstPath)}`);
      if (fileRes.ok) {
        const fileData = (await fileRes.json()) as {
          path: string;
          content: string;
          isBinary?: boolean;
          isZip?: boolean;
          mimeType?: string;
          sizeBytes?: number;
          base64Preview?: string;
        };
        const buf: OpenBuffer = {
          path: firstPath,
          content: fileData.content ?? "",
          savedContent: fileData.content ?? "",
          isDirty: false,
          language: detectLanguage(firstPath),
          isBinary: Boolean(fileData.isBinary),
          isZip: Boolean(fileData.isZip),
          mimeType: fileData.mimeType,
          sizeBytes: fileData.sizeBytes,
          base64Preview: fileData.base64Preview,
        };
        setBuffers((prev) => ({ ...prev, [firstPath]: buf }));
        setPlaygroundOpen(false);
        setGroups((prev) =>
          prev.map((g) => {
            if (g.id !== activeGroupId) return g;
            const tabs = g.tabs.includes(firstPath) ? g.tabs : [...g.tabs, firstPath];
            return { ...g, tabs, activeTab: firstPath };
          }),
        );
      }

      void refreshGitStatus();
      showNotice(
        data.uploaded.length === 1
          ? tUi("opened_single", { path: data.uploaded[0].path })
          : tUi("imported_multiple", { count: data.uploaded.length, target: targetDir || "alwora" }),
      );
    },
    [activeGroupId, refreshGitStatus, showNotice],
  );

  const loadWorkspace = useCallback(
    async (openDefault = false) => {
      const res = await fetch("/api/ide/workspace");
      if (!res.ok) return;
      const data = (await res.json()) as {
        rootName: string;
        abuyaToml: AbuyaTomlInfo;
        tree: FileTreeNode[];
      };
      setRootName(data.rootName);
      setAbuyaToml(data.abuyaToml);
      setTree(data.tree);
      void refreshGitStatus();

      if (openDefault) {
        const entry = data.abuyaToml?.entry || "examples/abuya_independent.aby";
        await openFile(entry, "primary");
      }
    },
    [openFile, refreshGitStatus],
  );

  useEffect(() => {
    void loadWorkspace(true);
  }, []);

  // Debounced live compiler inspection & plugin onBeforeCompile hook
  useEffect(() => {
    const isAbuyaFile =
      Boolean(activeBuffer) &&
      !activeBuffer!.isBinary &&
      (activeBuffer!.path.endsWith(".aby") || activeBuffer!.path.endsWith(".abu"));
    if (!activeBuffer || !isAbuyaFile) {
      setInspectResult(null);
      setPluginDiagnostics([]);
      setInspectLoading(false);
      return;
    }
    const timer = setTimeout(async () => {
      setInspectLoading(true);
      try {
        const plugDiags = pluginManager.runBeforeCompile(activeBuffer.path, activeBuffer.content);
        setPluginDiagnostics(plugDiags);

        const res = await fetch("/api/ide/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: activeBuffer.content,
            filePath: activeBuffer.path,
            target: "all",
            capabilities: abuyaToml?.capabilities ?? ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko"],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as InspectResult;
          setInspectResult(data);
          setCodeLensesByPath((prev) => ({ ...prev, [activeBuffer.path]: data.codeLenses ?? [] }));
        }
      } finally {
        setInspectLoading(false);
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [activeBuffer?.path, activeBuffer?.content, activeBuffer?.isBinary, abuyaToml]);

  // Debounced live gutter diff
  useEffect(() => {
    if (!activeBuffer || activeBuffer.isBinary) return;
    const timer = setTimeout(() => {
      void refreshDiffForFile(activeBuffer.path, activeBuffer.content);
    }, 350);
    return () => clearTimeout(timer);
  }, [activeBuffer?.path, activeBuffer?.content, activeBuffer?.isBinary, refreshDiffForFile]);

  const saveBuffer = useCallback(
    async (relPath: string) => {
      const buf = buffers[relPath];
      if (!buf || buf.isBinary) return;
      const res = await fetch("/api/ide/file", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: relPath, content: buf.content }),
      });
      if (res.ok) {
        setBuffers((prev) => ({
          ...prev,
          [relPath]: { ...prev[relPath], savedContent: buf.content, isDirty: false },
        }));
        pluginManager.runDidSave(relPath, buf.content);
        void refreshGitStatus();
        void refreshDiffForFile(relPath, buf.content);
        showNotice(tUi("saved_file", { path: relPath }));
      }
    },
    [buffers, refreshDiffForFile, refreshGitStatus, showNotice],
  );

  const runCliAction = useCallback(
    async (command: "ring" | "ger" | "rang") => {
      if (!activeFilePath) return;
      if (buffers[activeFilePath]?.isDirty) {
        await saveBuffer(activeFilePath);
      }
      setIsBusy(true);
      setBottomOpen(true);
      setBottomTab("output");
      setCliDiagnostics([]);
      const cliTarget = target === "wasm" || target === "llvm" ? target : undefined;
      appendLog(`$ abuya ${command} ${activeFilePath}${cliTarget ? ` --target ${cliTarget}` : ""}`, "cmd");

      try {
        const res = await fetch("/api/ide/cli", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ command, filePath: activeFilePath, target: cliTarget }),
        });
        const data = (await res.json()) as {
          exitCode: number;
          stdout: string;
          stderr: string;
          durationMs: number;
        };
        if (data.stdout) appendLog(data.stdout.trimEnd(), "stdout");
        if (data.stderr) {
          appendLog(data.stderr.trimEnd(), "stderr");
          const parsed = parseCompilerStderr(data.stderr, activeFilePath);
          if (parsed.length > 0) setCliDiagnostics(parsed);
        }
        appendLog(
          `[Giko ${data.exitCode} kuom ${data.durationMs}ms]`,
          data.exitCode === 0 ? "info" : "stderr",
        );
      } finally {
        setIsBusy(false);
      }
    },
    [activeFilePath, appendLog, buffers, saveBuffer, target],
  );

  const formatActiveFile = useCallback(async () => {
    if (!activeBuffer || activeBuffer.isBinary) return;
    const res = await fetch("/api/ide/format", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: activeBuffer.content, filePath: activeBuffer.path }),
    });
    if (res.ok) {
      const data = (await res.json()) as { formatted: string };
      setBuffers((prev) => ({
        ...prev,
        [activeBuffer.path]: {
          ...prev[activeBuffer.path],
          content: data.formatted,
          isDirty: data.formatted !== prev[activeBuffer.path].savedContent,
        },
      }));
      showNotice(tUi("formatted_file", { path: activeBuffer.path }));
    } else {
      const err = (await res.json().catch(() => ({ error: tUi("format_failed") }))) as { error?: string };
      showNotice(err.error || tUi("format_failed"));
    }
  }, [activeBuffer, showNotice]);

  const toggleSplitEditor = useCallback(() => {
    setGroups((prev) => {
      if (prev.length > 1) {
        const mergedTabs = Array.from(new Set([...prev[0].tabs, ...prev[1].tabs]));
        setActiveGroupId("primary");
        return [{ id: "primary", tabs: mergedTabs, activeTab: prev[0].activeTab ?? prev[1].activeTab }];
      }
      const secondTab = prev[0].activeTab;
      return [
        prev[0],
        { id: "secondary", tabs: secondTab ? [secondTab] : [], activeTab: secondTab },
      ];
    });
  }, []);

  const allWorkspaceFiles = useMemo(() => flattenFiles(tree), [tree]);

  const mergedDiagnostics = useMemo<ParsedDiagnostic[]>(() => {
    const liveDiags: ParsedDiagnostic[] = (inspectResult?.diagnostics ?? []).map((d, i) => ({
      id: `live:${d.file}:${d.line}:${d.col}:${d.code}:${i}`,
      file: d.file,
      line: d.line,
      col: d.col,
      code: d.code,
      severity: d.severity,
      message: d.message,
      hint: d.hint,
      source: "compiler",
    }));
    return [...liveDiags, ...cliDiagnostics, ...pluginDiagnostics];
  }, [inspectResult, cliDiagnostics, pluginDiagnostics]);

  const updateShortcutOverride = useCallback((commandId: string, shortcut: string) => {
    setKeybindingOverrides((prev) => {
      const next = { ...prev, [commandId]: shortcut };
      const def = DEFAULT_COMMAND_SHORTCUTS[commandId];
      if (def !== undefined && shortcut === def) {
        delete next[commandId];
      } else if (def === undefined && shortcut === "") {
        delete next[commandId];
      }
      saveKeybindingOverrides(next);
      return next;
    });
  }, []);

  const resetShortcutOverride = useCallback((commandId: string) => {
    setKeybindingOverrides((prev) => {
      const next = { ...prev };
      delete next[commandId];
      saveKeybindingOverrides(next);
      return next;
    });
  }, []);

  const resetAllShortcutOverrides = useCallback(() => {
    setKeybindingOverrides({});
    saveKeybindingOverrides({});
    showNotice(tUi("reset_shortcuts"));
  }, [showNotice]);

  const handleLoadEducationSnippet = useCallback(
    async (title: string, code: string) => {
      const slug = title
        .toLowerCase()
        .replace(/^[0-9.]+\s*/, "")
        .replace(/[^a-z0-9_]+/g, "_")
        .slice(0, 30);
      const fileName = `examples/${slug || "puonjruok"}.aby`;
      try {
        const res = await fetch("/api/ide/file", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: fileName, type: "file", content: code }),
        });
        if (res.ok) {
          const data = (await res.json()) as { tree: FileTreeNode[] };
          setTree(data.tree);
          await openFile(fileName);
          showNotice(tUi("loaded_education", { file: fileName }));
        } else {
          await openFile("examples/abuya_independent.aby");
        }
      } catch {
        showNotice(tUi("education_load_error"));
      }
    },
    [openFile, showNotice],
  );

  const handleRunEducationSnippet = useCallback(
    async (code: string) => {
      setBottomOpen(true);
      setBottomTab("output");
      appendLog(`$ abuya ring --puonjruok`, "cmd");
      try {
        const res = await fetch("/api/ide/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code,
            filePath: "puonjruok.aby",
            target: "vm",
            capabilities: ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko"],
            execute: true,
          }),
        });
        const data = (await res.json()) as InspectResult;
        setInspectResult(data);
        if (data.execution) {
          for (const line of data.execution.stdout) {
            appendLog(line, "stdout");
          }
          if (data.execution.error) {
            appendLog(`[Ketho] ${data.execution.error}`, "stderr");
          } else {
            appendLog(`[Giko] Dwoko: ${data.execution.returnValue} (${data.execution.steps} steps)`, "info");
          }
          showNotice(tUi("education_run_success"));
        }
      } catch (err) {
        appendLog(`[Ketho mar pipeline] ${err instanceof Error ? err.message : String(err)}`, "stderr");
      }
    },
    [appendLog, showNotice],
  );

  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const rawBase: Array<Omit<PaletteCommand, "shortcut">> = [
      { id: "abuya.education", title: "Open Puonjruok Abuya (Educational Hub)", category: "Abuya", run: () => setSidebarTab("education") },
      { id: "abuya.playground", title: "Toggle Interactive Playground", category: "Abuya", run: () => setPlaygroundOpen((v) => !v) },
      { id: "abuya.emblem", title: "Open Hyper-3D Emblem Studio", category: "Abuya", run: () => setShowcaseOpen(true) },
      { id: "abuya.run", title: "Run Active File on Register VM", category: "Abuya", run: () => void runCliAction("ring") },
      { id: "abuya.build", title: "Build Target Artifact", category: "Abuya", run: () => void runCliAction("ger") },
      { id: "abuya.check", title: "Type, Ownership & Effect Check", category: "Abuya", run: () => void runCliAction("rang") },
      { id: "abuya.format", title: "Format Active Abuya Document", category: "Abuya", run: () => void formatActiveFile() },
      {
        id: "file.openLocal",
        title: "Open Files, Binaries, or .zip from Computer…",
        category: "File",
        run: () => localOpenInputRef.current?.click(),
      },
      { id: "file.save", title: "Save Active File", category: "File", run: () => activeFilePath && void saveBuffer(activeFilePath) },
      {
        id: "view.palette",
        title: "Open Command Palette",
        category: "View",
        run: () => {
          setPaletteMode("commands");
          setPaletteOpen(true);
        },
      },
      {
        id: "view.quickOpen",
        title: "Quick Open Workspace File",
        category: "View",
        run: () => {
          setPaletteMode("files");
          setPaletteOpen(true);
        },
      },
      { id: "view.split", title: "Toggle Split Editor Group", category: "View", run: toggleSplitEditor },
      { id: "view.inspector", title: "Toggle Live Compiler Pipeline Inspector", category: "View", run: () => setInspectorOpen((v) => !v) },
      { id: "view.minimap", title: "Toggle Editor Minimap", category: "View", run: () => setMinimapEnabled((v) => !v) },
      { id: "view.sidebar", title: "Toggle Primary Sidebar", category: "View", run: () => setSidebarTab((s) => (s ? null : "explorer")) },
      { id: "view.console", title: "Toggle Bottom Terminal & Console", category: "View", run: () => setBottomOpen((v) => !v) },
      {
        id: "view.settings",
        title: "Open Settings & Keyboard Shortcuts",
        category: "Preferences",
        run: () => setSidebarTab((s) => (s === "settings" ? null : "settings")),
      },
      { id: "theme.obsidian", title: "Theme: Obsidian (Default)", category: "Preferences", run: () => setThemeId("obsidian") },
      { id: "theme.lolwe", title: "Theme: Lolwe Dusk", category: "Preferences", run: () => setThemeId("lolwe-dusk") },
      { id: "theme.daylight", title: "Theme: Daylight", category: "Preferences", run: () => setThemeId("daylight") },
    ];

    const base: PaletteCommand[] = rawBase.map((c) => {
      const trans = getCommandTranslation(c.id, c.title, c.category);
      const sc = resolveCommandShortcut(c.id, keybindingOverrides);
      return {
        ...c,
        title: trans.title,
        category: trans.category,
        shortcut: sc || undefined,
      };
    });

    const fromPlugins: PaletteCommand[] = pluginSnapshot.commands.map((c) => {
      const sc = resolveCommandShortcut(c.id, keybindingOverrides);
      return {
        id: c.id,
        title: c.title,
        category: c.category || "Plugin",
        shortcut: sc || undefined,
        run: () =>
          c.run({
            activeFilePath,
            activeContent: activeBuffer?.content ?? "",
          }),
      };
    });

    return [...base, ...fromPlugins];
  }, [
    activeBuffer,
    activeFilePath,
    formatActiveFile,
    keybindingOverrides,
    pluginSnapshot.commands,
    runCliAction,
    saveBuffer,
    toggleSplitEditor,
  ]);

  // Dynamic Global Keyboard Shortcut Dispatcher (reads CommandPalette bindings + localStorage overrides)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isRecordingShortcutRef.current) return;
      if (paletteOpen) return;

      for (const cmd of paletteCommands) {
        if (cmd.shortcut && matchesShortcut(e, cmd.shortcut)) {
          // Inside Playground, let Playground's own Ctrl+Enter/Ctrl+S handler take precedence if user kept default Ctrl+Enter
          if (playgroundOpen && (cmd.id === "abuya.run" || cmd.id === "file.save")) {
            const isDefaultBind =
              !Object.prototype.hasOwnProperty.call(keybindingOverrides, cmd.id) &&
              (cmd.shortcut === "Ctrl+Enter" || cmd.shortcut === "Ctrl+S");
            if (isDefaultBind) return;
          }
          e.preventDefault();
          e.stopPropagation();
          cmd.run();
          return;
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [keybindingOverrides, paletteCommands, paletteOpen, playgroundOpen]);

  const dirtyPaths = useMemo(
    () => new Set(Object.values(buffers).filter((b) => b.isDirty).map((b) => b.path)),
    [buffers],
  );

  const gitChangedMap = useMemo(
    () => new Map(gitStatus.changes.map((c) => [c.path, c.status])),
    [gitStatus.changes],
  );

  const activeSymbol = useMemo(() => {
    if (!activeFilePath) return null;
    const lenses = codeLensesByPath[activeFilePath] ?? [];
    let best: FunctionLensMetric | null = null;
    for (const fn of lenses) {
      if (fn.line <= cursor.line && (!best || fn.line > best.line)) {
        best = fn;
      }
    }
    return best ? `${best.isCoroutine ? "miyo" : "tich"} ${best.name}()` : null;
  }, [activeFilePath, codeLensesByPath, cursor.line]);

  const displayedInspectResult = playgroundOpen ? playgroundInspect.result : inspectResult;
  const displayedInspectLoading = playgroundOpen ? playgroundInspect.loading : inspectLoading;

  const logoTelemetryStatus: AbuyaTelemetryStatus = useMemo(() => {
    if (isBusy || displayedInspectLoading) return "compiling";
    if (!displayedInspectResult) return "idle";
    const hasErr = displayedInspectResult.diagnostics.some((d) => d.severity === "error");
    return hasErr ? "error" : "ok";
  }, [displayedInspectLoading, displayedInspectResult, isBusy]);

  const logoComplexity = useMemo(
    () =>
      displayedInspectResult
        ? Math.max(12, displayedInspectResult.tokens.length + (displayedInspectResult.ast?.items?.length ?? 0) * 3)
        : 18,
    [displayedInspectResult],
  );

  const handlePlaygroundInspectSync = useCallback(
    (res: InspectResult | null, pgPath: string, loadingState: boolean) => {
      setPlaygroundInspect({ result: res, path: pgPath, loading: loadingState });
    },
    [],
  );

  return (
    <div
      className="w-screen h-screen flex flex-col overflow-hidden"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      <input
        ref={localOpenInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            void importLocalFiles(files, "");
          }
          e.target.value = "";
        }}
      />
      <TitleBar
        rootName={rootName}
        abuyaToml={abuyaToml}
        target={target}
        onTargetChange={setTarget}
        onRun={() => void runCliAction("ring")}
        onBuild={() => void runCliAction("ger")}
        onCheck={() => void runCliAction("rang")}
        onFormat={() => void formatActiveFile()}
        onSplitEditor={toggleSplitEditor}
        splitActive={groups.length > 1}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
        bottomOpen={bottomOpen}
        onToggleBottom={() => setBottomOpen((v) => !v)}
        onOpenCommandPalette={() => {
          setPaletteMode("commands");
          setPaletteOpen(true);
        }}
        onOpenLogoShowcase={() => setShowcaseOpen(true)}
        logoFinish={logoFinish}
        telemetryStatus={logoTelemetryStatus}
        complexity={logoComplexity}
        showcaseOpen={showcaseOpen}
        playgroundOpen={playgroundOpen}
        onTogglePlayground={() => setPlaygroundOpen((v) => !v)}
        isBusy={isBusy}
        onOpenInstallModal={() => setInstallModalOpen(true)}
      />

      {/* Main Workbench Area */}
      <div className="flex-1 flex min-h-0 min-w-0">
        <ActivityRail
          activeSidebar={sidebarTab}
          onSelectSidebar={(tab) => setSidebarTab((curr) => (curr === tab ? null : tab))}
          pluginPanels={pluginSnapshot.panels.map((p) => ({ id: p.id, title: p.title }))}
          gitChangeCount={gitStatus.changes.length}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          playgroundOpen={playgroundOpen}
          onTogglePlayground={() => setPlaygroundOpen((v) => !v)}
        />

        {sidebarTab && (
          <aside
            className="w-[252px] shrink-0 border-r min-h-0 flex flex-col"
            style={{
              backgroundColor: "var(--bg-surface-1)",
              borderColor: "var(--border-hairline)",
            }}
          >
            {sidebarTab === "explorer" && (
              <FileExplorer
                tree={tree}
                activePath={activeFilePath}
                dirtyPaths={dirtyPaths}
                gitChangedPaths={gitChangedMap}
                onOpenFile={(p) => void openFile(p)}
                onCreateEntry={async (parentDir, name, type) => {
                  const newPath = parentDir ? `${parentDir}/${name}` : name;
                  const defaultText =
                    type === "file" && name.endsWith(".aby")
                      ? `// ${name}\ntich __main__() -> Namba64 !{nyis, ler} {\n    nyis "Ber, Abuya!";\n    dok 0;\n}\n`
                      : "";
                  const res = await fetch("/api/ide/file", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ path: newPath, type, content: defaultText }),
                  });
                  if (res.ok) {
                    const data = (await res.json()) as { tree: FileTreeNode[] };
                    setTree(data.tree);
                    if (type === "file") await openFile(newPath);
                  }
                }}
                onRenameEntry={async (oldPath, newName) => {
                  const parts = oldPath.split("/");
                  parts[parts.length - 1] = newName;
                  const newPath = parts.join("/");
                  const res = await fetch("/api/ide/file", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ oldPath, newPath }),
                  });
                  if (res.ok) {
                    const data = (await res.json()) as { tree: FileTreeNode[] };
                    setTree(data.tree);
                  }
                }}
                onDeleteEntry={async (relPath) => {
                  const res = await fetch("/api/ide/file", {
                    method: "DELETE",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ path: relPath }),
                  });
                  if (res.ok) {
                    const data = (await res.json()) as { tree: FileTreeNode[] };
                    setTree(data.tree);
                    setGroups((prev) =>
                      prev.map((g) => {
                        const tabs = g.tabs.filter((t) => t !== relPath);
                        return { ...g, tabs, activeTab: g.activeTab === relPath ? tabs[0] ?? null : g.activeTab };
                      }),
                    );
                  }
                }}
                onImportLocalFiles={importLocalFiles}
                onRefresh={() => void loadWorkspace(false)}
                revealFolderRequest={revealFolderRequest}
              />
            )}

            {sidebarTab === "education" && (
              <EducationalHub
                onLoadSnippet={handleLoadEducationSnippet}
                onRunSnippet={handleRunEducationSnippet}
              />
            )}

            {sidebarTab === "search" && (
              <GlobalSearch
                onJumpToMatch={(file, line, col) => void openFile(file, activeGroupId, line, col)}
                onWorkspaceChanged={() => void loadWorkspace(false)}
              />
            )}

            {sidebarTab === "git" && (
              <GitPanel
                gitStatus={gitStatus}
                onRefresh={() => void refreshGitStatus()}
                onInitGit={async () => {
                  await fetch("/api/ide/git/init", { method: "POST" });
                  await refreshGitStatus();
                }}
                onOpenFile={(p) => void openFile(p)}
              />
            )}

            {(sidebarTab === "plugins" || sidebarTab.startsWith("plugin:")) && (
              <PluginPanel
                snapshot={pluginSnapshot}
                activeTheme={themeId}
                onSelectTheme={setThemeId}
                onReloadPlugins={() => void pluginManager.loadFromServer(true)}
                onRunPluginCommand={(cmdId) => {
                  const cmd = pluginSnapshot.commands.find((c) => c.id === cmdId);
                  cmd?.run({ activeFilePath, activeContent: activeBuffer?.content ?? "" });
                }}
                focusedPluginPanelId={sidebarTab.startsWith("plugin:") ? sidebarTab.slice(7) : null}
              />
            )}

            {sidebarTab === "settings" && (
              <SettingsPanel
                commands={paletteCommands}
                overrides={keybindingOverrides}
                onSetShortcut={updateShortcutOverride}
                onResetShortcut={resetShortcutOverride}
                onResetAllShortcuts={resetAllShortcutOverrides}
                onRecordingChange={(rec) => {
                  isRecordingShortcutRef.current = rec;
                }}
                themeId={themeId}
                onSelectTheme={setThemeId}
                minimapEnabled={minimapEnabled}
                onToggleMinimap={() => setMinimapEnabled((v) => !v)}
              />
            )}
          </aside>
        )}

        {/* Center Editor + Bottom Console Column */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div className="flex-1 flex min-h-0 min-w-0">
            {playgroundOpen ? (
              <PlaygroundView
                themeId={themeId}
                minimapEnabled={minimapEnabled}
                capabilities={abuyaToml?.capabilities ?? ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko"]}
                inspectorOpen={inspectorOpen}
                onToggleInspector={() => setInspectorOpen((v) => !v)}
                onInspectSync={handlePlaygroundInspectSync}
                onSaveAsFile={async (suggestedName, pgCode) => {
                  const res = await fetch("/api/ide/file", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ path: suggestedName, type: "file", content: pgCode }),
                  });
                  if (res.ok) {
                    const data = (await res.json()) as { tree: FileTreeNode[] };
                    setTree(data.tree);
                    await openFile(suggestedName);
                    showNotice(tUi("saved_playground", { path: suggestedName }));
                  }
                }}
                onClosePlayground={() => setPlaygroundOpen(false)}
              />
            ) : (
              <EditorSplitView
                groups={groups}
                activeGroupId={activeGroupId}
                buffers={buffers}
                themeId={themeId}
                minimapEnabled={minimapEnabled}
                onToggleMinimap={() => setMinimapEnabled((v) => !v)}
                onSelectGroup={setActiveGroupId}
                onSelectTab={(groupId, tabPath) =>
                  setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, activeTab: tabPath } : g)))
                }
                onCloseTab={(groupId, tabPath) =>
                  setGroups((prev) =>
                    prev.map((g) => {
                      if (g.id !== groupId) return g;
                      const tabs = g.tabs.filter((t) => t !== tabPath);
                      return {
                        ...g,
                        tabs,
                        activeTab: g.activeTab === tabPath ? tabs[tabs.length - 1] ?? null : g.activeTab,
                      };
                    }),
                  )
                }
                onReorderTab={(groupId, fromIdx, toIdx) =>
                  setGroups((prev) =>
                    prev.map((g) => {
                      if (g.id !== groupId) return g;
                      const tabs = [...g.tabs];
                      const [moved] = tabs.splice(fromIdx, 1);
                      tabs.splice(toIdx, 0, moved);
                      return { ...g, tabs };
                    }),
                  )
                }
                onMoveTabToOtherGroup={(fromId, toId, tabPath) =>
                  setGroups((prev) =>
                    prev.map((g) => {
                      if (g.id === fromId) {
                        const tabs = g.tabs.filter((t) => t !== tabPath);
                        return { ...g, tabs, activeTab: g.activeTab === tabPath ? tabs[0] ?? null : g.activeTab };
                      }
                      if (g.id === toId) {
                        const tabs = g.tabs.includes(tabPath) ? g.tabs : [...g.tabs, tabPath];
                        return { ...g, tabs, activeTab: tabPath };
                      }
                      return g;
                    }),
                  )
                }
                onChangeBuffer={(relPath, content) => {
                  setCliDiagnostics((prev) =>
                    prev.filter((d) => {
                      const df = d.file.replace(/^\.\//, "");
                      const rp = relPath.replace(/^\.\//, "");
                      return df !== rp && !df.endsWith(`/${rp}`);
                    }),
                  );
                  setBuffers((prev) => ({
                    ...prev,
                    [relPath]: {
                      ...prev[relPath],
                      content,
                      isDirty: content !== prev[relPath].savedContent,
                    },
                  }));
                }}
                onSaveBuffer={(relPath) => void saveBuffer(relPath)}
                onRunActive={() => void runCliAction("ring")}
                onCursorChange={(line, col) => setCursor({ line, col })}
                diagnostics={mergedDiagnostics}
                gitDiffs={gitDiffs}
                codeLensesByPath={codeLensesByPath}
                highlightSpan={highlightSpan}
                jumpTo={jumpTo}
                onInspectFunction={(fnName) => {
                  setFocusedFunction(fnName);
                  setInspectorOpen(true);
                }}
                activeSymbol={activeSymbol}
                onOpenPlayground={() => setPlaygroundOpen(true)}
                tree={tree}
                rootName={rootName}
                onOpenFileInGroup={(groupId, relPath, line, col) => void openFile(relPath, groupId, line, col)}
                onRevealFolder={(folderPath) => {
                  setSidebarTab("explorer");
                  revealSeqRef.current += 1;
                  setRevealFolderRequest({ path: folderPath, seq: revealSeqRef.current });
                }}
                onTreeUpdated={setTree}
                onNotice={showNotice}
              />
            )}

            {inspectorOpen && (
              <PipelineInspector
                result={displayedInspectResult}
                loading={displayedInspectLoading}
                focusedFunction={focusedFunction}
                onHighlightSpan={(sp) => {
                  if (!activeFilePath) return;
                  seqRef.current += 1;
                  setHighlightSpan({ path: activeFilePath, ...sp, seq: seqRef.current });
                }}
                onClose={() => setInspectorOpen(false)}
              />
            )}
          </div>

          {bottomOpen && (
            <BottomConsole
              activeTab={bottomTab}
              onTabChange={setBottomTab}
              onClose={() => setBottomOpen(false)}
              buildLogs={buildLogs}
              onClearOutput={() => setBuildLogs([])}
              diagnostics={mergedDiagnostics}
              onJumpToDiagnostic={(d) => void openFile(d.file, activeGroupId, d.line, d.col)}
            />
          )}
        </div>
      </div>

      <StatusBar
        branch={gitStatus.branch}
        gitAvailable={gitStatus.gitAvailable}
        activeDiff={activeFilePath ? gitDiffs[activeFilePath] ?? { added: [], modified: [], deleted: [] } : { added: [], modified: [], deleted: [] }}
        errorCount={mergedDiagnostics.filter((d) => d.severity === "error").length}
        warningCount={mergedDiagnostics.filter((d) => d.severity === "warning").length}
        cursor={cursor}
        target={target}
        capabilities={abuyaToml?.capabilities ?? ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko"]}
        pluginCount={pluginSnapshot.plugins.filter((p) => p.active).length}
        notification={notification}
        onOpenProblems={() => {
          setBottomOpen(true);
          setBottomTab("problems");
        }}
        onOpenPlugins={() => setSidebarTab("plugins")}
      />

      <CommandPalette
        open={paletteOpen}
        mode={paletteMode}
        commands={paletteCommands}
        files={allWorkspaceFiles}
        onSelectFile={(f) => void openFile(f)}
        onClose={() => setPaletteOpen(false)}
      />

      <AbuyaLogoShowcaseModal
        open={showcaseOpen}
        onClose={() => setShowcaseOpen(false)}
        telemetryStatus={logoTelemetryStatus}
        complexity={logoComplexity}
        finish={logoFinish}
        onChangeFinish={setLogoFinish}
      />

      <PWAInstallModal
        isOpen={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
      />
    </div>
  );
};
