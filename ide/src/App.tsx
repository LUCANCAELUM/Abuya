import React, { useCallback, useEffect, useState } from "react";
import { FileCode2, FolderTree, Play, RefreshCw, Terminal, Wand2 } from "lucide-react";
import { PipelineInspector, type PipelineInspectionData } from "./components/PipelineInspector";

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
  const [inspection, setInspection] = useState<PipelineInspectionData | null>(null);
  const [consoleOutput, setConsoleOutput] = useState<string>("Ready. Click Ring (Run) or Inspect.");
  const [showInspector, setShowInspector] = useState(true);

  const inspectSource = useCallback(async (sourceText: string, fileLabel: string) => {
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
    } catch (err) {
      setConsoleOutput(err instanceof Error ? err.message : "Failed to inspect source");
    } finally {
      setInspecting(false);
    }
  }, []);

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
            await inspectSource(f.content, "examples/abuya_independent.aby");
            return;
          }
        }
      } catch {
        // fallback to default sample
      }
      await inspectSource(DEFAULT_SAMPLE, "main.aby");
    })();
  }, [inspectSource]);

  const handleOpenFile = async (relPath: string) => {
    try {
      const resp = await fetch(`/api/ide/file?path=${encodeURIComponent(relPath)}`);
      if (!resp.ok) return;
      const data = (await resp.json()) as { content?: string };
      if (typeof data.content === "string") {
        setActiveFile(relPath);
        setCode(data.content);
        await inspectSource(data.content, relPath);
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
        body: JSON.stringify({ code, target: "all" }),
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
      await inspectSource(code, activeFile);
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
      await inspectSource(j.formatted, activeFile);
    }
  };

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

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0A0D12] text-slate-100">
      {/* Title Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-[#1F242D] bg-[#101318] px-4">
        <div className="flex items-center gap-3">
          <span className="font-mono text-sm font-bold tracking-wider text-[#2DD4BF]">ABUYA STUDIO</span>
          <span className="border-l border-[#1F242D] pl-3 font-mono text-xs text-slate-400">
            {activeFile}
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
            onClick={() => void inspectSource(code, activeFile)}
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

        {/* Central Editor + Console */}
        <main className="flex min-w-0 flex-1 flex-col">
          <textarea
            aria-label="Abuya Source Editor"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            spellCheck={false}
            className="min-h-0 flex-1 resize-none bg-[#0A0D12] p-4 font-mono text-sm leading-relaxed text-slate-100 focus:outline-none"
          />
          <div className="h-40 shrink-0 border-t border-[#1F242D] bg-[#101318] flex flex-col">
            <div className="flex items-center gap-1.5 border-b border-[#1F242D] px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
              <Terminal size={12} className="text-[#2DD4BF]" />
              <span>Console Output</span>
            </div>
            <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs whitespace-pre-wrap text-slate-300">
              {consoleOutput}
            </pre>
          </div>
        </main>

        {/* Live Pipeline Inspector */}
        {showInspector && (
          <div className="w-[380px] shrink-0 lg:w-[440px]">
            <PipelineInspector fileName={activeFile} loading={inspecting} data={inspection} />
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
