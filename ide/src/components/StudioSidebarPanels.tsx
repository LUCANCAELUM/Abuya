import React, { useEffect, useState } from "react";
import {
  Archive,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Code2,
  Cpu,
  Edit3,
  ExternalLink,
  FileCode2,
  FilePlus,
  Folder,
  FolderOpen,
  GitCommit,
  Hash,
  Play,
  RefreshCw,
  Replace,
  ShieldCheck,
  Trash2,
  Type,
  Upload,
  X,
} from "lucide-react";
import type { AbuyaDocumentSymbol } from "../language/vscodeHelpers";
import { Puonjruok } from "./Puonjruok";

export interface WorkspaceFileNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: WorkspaceFileNode[];
}

export interface SearchHitItem {
  path: string;
  line: number;
  col: number;
  snippet: string;
}

interface ExplorerSidebarProps {
  files: WorkspaceFileNode[];
  openTabs: string[];
  activeFile: string;
  dirtyFiles: Record<string, boolean>;
  symbols: AbuyaDocumentSymbol[];
  newFilePrompt: boolean;
  newFilePath: string;
  onSetNewFilePrompt: React.Dispatch<React.SetStateAction<boolean>>;
  onSetNewFilePath: (val: string) => void;
  onCreateNewFile: (e: React.FormEvent) => void;
  onOpenFile: (path: string, line?: number, col?: number) => void;
  onCloseTab: (path: string, e: React.MouseEvent) => void;
  onDeleteFile: (path: string, e: React.MouseEvent) => void;
  onRenameFile: (oldPath: string, newPath: string) => Promise<void>;
  onRefreshTree: () => void;
  onUploadClick: () => void;
  onJumpToLine: (line: number, col?: number) => void;
}

export const ExplorerSidebar: React.FC<ExplorerSidebarProps> = ({
  files,
  openTabs,
  activeFile,
  dirtyFiles,
  symbols,
  newFilePrompt,
  newFilePath,
  onSetNewFilePrompt,
  onSetNewFilePath,
  onCreateNewFile,
  onOpenFile,
  onCloseTab,
  onDeleteFile,
  onRenameFile,
  onRefreshTree,
  onUploadClick,
  onJumpToLine,
}) => {
  const [openEditorsSection, setOpenEditorsSection] = useState(true);
  const [workspaceSection, setWorkspaceSection] = useState(true);
  const [outlineSection, setOutlineSection] = useState(true);
  const [timelineSection, setTimelineSection] = useState(false);

  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({
    examples: true,
    src: true,
    stdlib: true,
  });
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [timelineCommits, setTimelineCommits] = useState<
    Array<{ shortHash: string; message: string; author: string; date: string }>
  >([]);

  useEffect(() => {
    if (!timelineSection) return;
    void (async () => {
      try {
        const res = await fetch("/api/ide/git/history?limit=15");
        if (res.ok) {
          const j = await res.json();
          setTimelineCommits(Array.isArray(j.commits) ? j.commits : []);
        }
      } catch {
        // ignore offline
      }
    })();
  }, [timelineSection, activeFile]);

  const toggleDir = (dirPath: string) => {
    setExpandedDirs((prev) => ({
      ...prev,
      [dirPath]: !(prev[dirPath] ?? true),
    }));
  };

  const collapseAllDirs = () => {
    const collapsed: Record<string, boolean> = {};
    const mark = (list: WorkspaceFileNode[]) => {
      for (const n of list) {
        if (n.type === "dir") {
          collapsed[n.path] = false;
          if (n.children) mark(n.children);
        }
      }
    };
    mark(files);
    setExpandedDirs(collapsed);
  };

  const submitRename = async (e: React.FormEvent, oldPath: string) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    setRenamingPath(null);
    if (!trimmed || trimmed === oldPath) return;
    await onRenameFile(oldPath, trimmed);
  };

  const renderTree = (nodes: WorkspaceFileNode[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      if (node.type === "dir") {
        const isOpen = expandedDirs[node.path] ?? depth === 0;
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => toggleDir(node.path)}
              style={{ paddingLeft: `${depth * 10 + 6}px` }}
              className="flex w-full items-center gap-1 rounded px-1 py-1 text-left text-[11px] font-semibold text-slate-300 hover:bg-[#161A21]"
            >
              {isOpen ? <ChevronDown size={11} className="shrink-0 text-slate-500" /> : <ChevronRight size={11} className="shrink-0 text-slate-500" />}
              {isOpen ? <FolderOpen size={12} className="shrink-0 text-sky-400" /> : <Folder size={12} className="shrink-0 text-sky-400" />}
              <span className="truncate">{node.name}</span>
            </button>
            {isOpen && node.children ? renderTree(node.children, depth + 1) : null}
          </div>
        );
      }

      if (renamingPath === node.path) {
        return (
          <form
            key={node.path}
            onSubmit={(e) => void submitRename(e, node.path)}
            style={{ paddingLeft: `${depth * 10 + 18}px` }}
            className="py-0.5 pr-1"
          >
            <input
              type="text"
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={() => setRenamingPath(null)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setRenamingPath(null);
              }}
              className="w-full rounded border border-[#2DD4BF]/60 bg-[#0A0D12] px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:outline-none"
            />
          </form>
        );
      }

      return (
        <div
          key={node.path}
          className={`group flex w-full items-center justify-between rounded pr-1 text-xs transition ${
            activeFile === node.path
              ? "bg-[#161A21] font-medium text-[#2DD4BF]"
              : "text-slate-300 hover:bg-[#161A21]/60"
          }`}
        >
          <button
            type="button"
            onClick={() => onOpenFile(node.path)}
            style={{ paddingLeft: `${depth * 10 + 18}px` }}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
          >
            <FileCode2 size={12} className="shrink-0 opacity-75" />
            <span className="truncate">{node.name}</span>
          </button>
          <div className="hidden shrink-0 items-center gap-0.5 group-hover:inline-flex">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setRenamingPath(node.path);
                setRenameDraft(node.path);
              }}
              title={`Rename ${node.name}`}
              className="rounded p-0.5 text-slate-500 hover:text-sky-300"
            >
              <Edit3 size={10} />
            </button>
            <button
              type="button"
              onClick={(e) => onDeleteFile(node.path, e)}
              title={`Delete ${node.name}`}
              className="rounded p-0.5 text-slate-500 hover:text-rose-400"
            >
              <Trash2 size={10} />
            </button>
          </div>
        </div>
      );
    });

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[#1F242D] px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
        <span>Explorer</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onSetNewFilePrompt((v) => !v)}
            title="New Abuya file"
            className="rounded p-1 hover:bg-[#161A21] hover:text-[#2DD4BF]"
          >
            <FilePlus size={12} />
          </button>
          <button
            type="button"
            onClick={collapseAllDirs}
            title="Collapse Folders in Explorer"
            className="rounded p-1 hover:bg-[#161A21] hover:text-slate-200"
          >
            <ChevronsDownUp size={12} />
          </button>
          <button
            type="button"
            onClick={onUploadClick}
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
            onClick={onRefreshTree}
            title="Refresh files"
            className="rounded p-1 hover:bg-[#161A21]"
          >
            <RefreshCw size={11} />
          </button>
        </div>
      </div>

      {newFilePrompt && (
        <form onSubmit={onCreateNewFile} className="border-b border-[#1F242D] p-2 space-y-1">
          <input
            type="text"
            value={newFilePath}
            onChange={(e) => onSetNewFilePath(e.target.value)}
            className="w-full rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 font-mono text-[11px] text-slate-200"
          />
          <div className="flex justify-end gap-1">
            <button
              type="button"
              onClick={() => onSetNewFilePrompt(false)}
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

      <div className="min-h-0 flex-1 overflow-auto divide-y divide-[#1F242D]/70">
        {/* OPEN EDITORS */}
        <section>
          <button
            type="button"
            onClick={() => setOpenEditorsSection((v) => !v)}
            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[10px] font-bold tracking-wider text-slate-400 uppercase hover:bg-[#161A21]/60"
          >
            <span className="flex items-center gap-1">
              {openEditorsSection ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              <span>Open Editors</span>
            </span>
            <span className="font-mono text-slate-500">{openTabs.length}</span>
          </button>
          {openEditorsSection && (
            <div className="px-1 pb-1.5 space-y-0.5">
              {openTabs.map((tab) => (
                <div
                  key={tab}
                  className={`flex items-center justify-between rounded px-2 py-0.5 font-mono text-[11px] ${
                    tab === activeFile ? "bg-[#161A21] text-[#2DD4BF]" : "text-slate-300 hover:bg-[#161A21]/50"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onOpenFile(tab)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <FileCode2 size={11} className="shrink-0 opacity-75" />
                    <span className="truncate">{tab.split("/").pop()}</span>
                    {dirtyFiles[tab] && <span className="text-amber-400">*</span>}
                  </button>
                  {openTabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => onCloseTab(tab, e)}
                      className="text-slate-500 hover:text-rose-300"
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* WORKSPACE FILES */}
        <section>
          <button
            type="button"
            onClick={() => setWorkspaceSection((v) => !v)}
            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[10px] font-bold tracking-wider text-slate-400 uppercase hover:bg-[#161A21]/60"
          >
            <span className="flex items-center gap-1">
              {workspaceSection ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              <span>Workspace</span>
            </span>
          </button>
          {workspaceSection && <div className="p-1.5">{renderTree(files)}</div>}
        </section>

        {/* OUTLINE (VS CODE SYMBOLS) */}
        <section data-testid="explorer-outline-section">
          <button
            type="button"
            onClick={() => setOutlineSection((v) => !v)}
            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[10px] font-bold tracking-wider text-slate-400 uppercase hover:bg-[#161A21]/60"
          >
            <span className="flex items-center gap-1">
              {outlineSection ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              <span>Outline</span>
            </span>
            <span className="font-mono text-slate-500">{symbols.length}</span>
          </button>
          {outlineSection && (
            <div className="px-1.5 pb-2 space-y-0.5 font-mono text-[11px]">
              {symbols.length === 0 ? (
                <div className="px-2 py-1 text-[10px] text-slate-500">No symbols in active file.</div>
              ) : (
                symbols.map((s, idx) => (
                  <button
                    key={`${s.name}-${s.line}-${idx}`}
                    type="button"
                    onClick={() => onJumpToLine(s.line, s.col)}
                    className="flex w-full items-center justify-between rounded px-2 py-0.5 text-left text-slate-300 hover:bg-[#161A21] hover:text-[#2DD4BF]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {s.kind === "function" ? (
                        <Code2 size={11} className="shrink-0 text-purple-300" />
                      ) : s.kind === "type" ? (
                        <Type size={11} className="shrink-0 text-sky-300" />
                      ) : (
                        <Hash size={11} className="shrink-0 text-amber-300" />
                      )}
                      <span className="truncate">{s.name}</span>
                    </span>
                    <span className="shrink-0 text-[10px] text-slate-500">:{s.line}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </section>

        {/* TIMELINE (GIT HISTORY) */}
        <section data-testid="explorer-timeline-section">
          <button
            type="button"
            onClick={() => setTimelineSection((v) => !v)}
            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[10px] font-bold tracking-wider text-slate-400 uppercase hover:bg-[#161A21]/60"
          >
            <span className="flex items-center gap-1">
              {timelineSection ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              <span>Timeline</span>
            </span>
          </button>
          {timelineSection && (
            <div className="px-2 pb-2 space-y-1 font-mono text-[10px]">
              {timelineCommits.length === 0 ? (
                <div className="py-1 text-slate-500">No git history available.</div>
              ) : (
                timelineCommits.map((c) => (
                  <div
                    key={c.shortHash}
                    className="rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 text-slate-300"
                  >
                    <div className="flex items-center gap-1 text-[#2DD4BF]">
                      <GitCommit size={10} />
                      <span>{c.shortHash}</span>
                    </div>
                    <div className="truncate text-slate-200">{c.message}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

interface SearchSidebarProps {
  query: string;
  onQueryChange: (q: string) => void;
  hits: SearchHitItem[];
  onRunSearch: (query: string, opts: { matchCase: boolean; regex: boolean }) => Promise<void>;
  onReplaceAll: (opts: { query: string; replaceWith: string; matchCase: boolean; regex: boolean; pathOnly?: string }) => Promise<void>;
  activeFile: string;
  onOpenHit: (path: string, line: number, col: number) => void;
}

export const SearchReplaceSidebar: React.FC<SearchSidebarProps> = ({
  query,
  onQueryChange,
  hits,
  onRunSearch,
  onReplaceAll,
  activeFile,
  onOpenHit,
}) => {
  const [replaceText, setReplaceText] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [regex, setRegex] = useState(false);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="border-b border-[#1F242D] px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
        Search &amp; Replace
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onRunSearch(query, { matchCase, regex });
        }}
        className="border-b border-[#1F242D] p-2 space-y-1.5"
      >
        <div className="flex gap-1">
          <input
            type="text"
            data-testid="workspace-search-input"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search .aby / .abu..."
            className="min-w-0 flex-1 rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 font-mono text-[11px] text-slate-200 focus:border-[#2DD4BF]/50 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setMatchCase((v) => !v)}
            title="Match Case"
            className={`rounded border px-1.5 font-mono text-[10px] ${
              matchCase ? "border-[#2DD4BF]/60 bg-[#2DD4BF]/15 text-[#2DD4BF]" : "border-[#1F242D] text-slate-400"
            }`}
          >
            Aa
          </button>
          <button
            type="button"
            onClick={() => setRegex((v) => !v)}
            title="Use Regular Expression"
            className={`rounded border px-1.5 font-mono text-[10px] ${
              regex ? "border-[#2DD4BF]/60 bg-[#2DD4BF]/15 text-[#2DD4BF]" : "border-[#1F242D] text-slate-400"
            }`}
          >
            .*
          </button>
        </div>

        <div className="flex gap-1">
          <input
            type="text"
            data-testid="workspace-replace-input"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace with..."
            className="min-w-0 flex-1 rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 font-mono text-[11px] text-slate-200 focus:border-[#2DD4BF]/50 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded bg-[#161A21] px-2 py-1 font-mono text-[10px] text-[#2DD4BF] hover:bg-[#1E242E]"
          >
            Find
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 font-mono text-[10px]">
          <button
            type="button"
            data-testid="replace-in-file-btn"
            disabled={!query}
            onClick={() => void onReplaceAll({ query, replaceWith: replaceText, matchCase, regex, pathOnly: activeFile })}
            className="inline-flex items-center justify-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-1.5 py-1 text-slate-300 hover:border-[#2DD4BF]/40 disabled:opacity-40"
          >
            <Replace size={10} />
            <span>In File</span>
          </button>
          <button
            type="button"
            data-testid="replace-all-btn"
            disabled={!query}
            onClick={() => void onReplaceAll({ query, replaceWith: replaceText, matchCase, regex })}
            className="inline-flex items-center justify-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-1 text-amber-300 hover:bg-amber-500/20 disabled:opacity-40"
          >
            <Replace size={10} />
            <span>Workspace</span>
          </button>
        </div>
      </form>

      <div className="min-h-0 flex-1 overflow-auto p-1.5 space-y-1">
        {hits.map((hit, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => onOpenHit(hit.path, hit.line, hit.col)}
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
  );
};

interface DocsAndCoreSidebarProps {
  code: string;
  onOpenFile: (path: string) => void;
  onNotify: (message: string) => void;
  onInsertCode?: (snippet: string) => void;
  onOpenEducationalHub?: () => void;
}

export const DocsAndCoreSidebar: React.FC<DocsAndCoreSidebarProps> = ({
  code,
  onOpenFile,
  onNotify,
  onInsertCode,
  onOpenEducationalHub,
}) => {
  const [subTab, setSubTab] = useState<"puonjruok" | "guide" | "spec" | "morph" | "terms" | "bootstrap">("puonjruok");
  const [specData, setSpecData] = useState<{
    ebnf?: string;
    precedence?: Array<{ precedence: number; operators: string[]; associativity: string }>;
    phases?: Array<{ phase: number; name: string; status: string }>;
  } | null>(null);
  const [morphTokens, setMorphTokens] = useState<
    Array<{ lexeme: string; kind: string; atrClass?: string; tonePattern?: string; mutability?: string }>
  >([]);
  const [terms, setTerms] = useState<
    Array<{ id: string; surface: string; concept: string; validationStatus: string; dialect?: string }>
  >([]);
  const [bootstrapRes, setBootstrapRes] = useState<{
    ok: boolean;
    manifest?: {
      status: string;
      pureDholuoAudit: { totalTokens: number; forbiddenCount: number };
      stages: {
        stage0: { sizeBytes: number; sha256: string };
        stage1: { sizeBytes: number; sha256: string };
        stage2: { sha256Stage1: string; sha256Stage2: string; identical: boolean };
      };
    };
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (subTab === "spec" && !specData) {
      void fetch("/api/abuya/spec")
        .then((r) => r.json())
        .then((j) => setSpecData(j))
        .catch(() => {});
    }
    if (subTab === "morph") {
      void fetch("/api/phase1/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      })
        .then((r) => r.json())
        .then((j) => setMorphTokens(Array.isArray(j.tokens) ? j.tokens.slice(0, 60) : []))
        .catch(() => {});
    }
    if (subTab === "terms") {
      void fetch("/api/terminology")
        .then((r) => r.json())
        .then((j) => setTerms(Array.isArray(j.entries) ? j.entries : []))
        .catch(() => {});
    }
  }, [subTab, code, specData]);

  const handleRunBootstrap = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/ide/bootstrap", { method: "POST" });
      const j = await r.json();
      setBootstrapRes(j);
      onNotify(
        j.manifest?.status === "VERIFIED"
          ? `Bootstrap VERIFIED: Stage1 == Stage2 (${j.manifest.pureDholuoAudit.totalTokens} tokens)`
          : "Bootstrap verification finished with errors",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateTermStatus = async (surfaceOrId: string, status: string) => {
    const r = await fetch("/api/terminology/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ surfaceOrId, status }),
    });
    if (r.ok) {
      const j = await r.json();
      setTerms(Array.isArray(j.entries) ? j.entries : []);
      onNotify(`Terminology '${surfaceOrId}' -> ${status}`);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden text-xs">
      <div className="flex items-center justify-between border-b border-[#1F242D] px-3 py-2 text-[11px] font-semibold tracking-wide text-[#2DD4BF] uppercase">
        <span>Abuya Core &amp; Reference</span>
        {onOpenEducationalHub && (
          <button
            type="button"
            data-testid="docs-sidebar-open-hub-btn"
            onClick={onOpenEducationalHub}
            className="flex items-center gap-1 text-[10px] text-[#38BDF8] hover:text-sky-300 transition"
          >
            <BookOpen size={11} />
            <span>Puonjruok Hub</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-6 border-b border-[#1F242D] bg-[#0A0D12] p-1 font-mono text-[9px]">
        {(
          [
            { id: "puonjruok", label: "Puonj" },
            { id: "guide", label: "Guide" },
            { id: "spec", label: "EBNF" },
            { id: "morph", label: "ATR" },
            { id: "terms", label: "Terms" },
            { id: "bootstrap", label: "Stage2" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`docs-subtab-${t.id}`}
            onClick={() => setSubTab(t.id)}
            className={`rounded py-1 font-medium ${
              subTab === t.id ? "bg-[#161A21] text-[#2DD4BF]" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-2.5 space-y-2.5">
        {subTab === "puonjruok" && (
          <div className="h-full flex flex-col space-y-1.5">
            <div className="flex items-center justify-between border-b border-[#1F242D] pb-1.5 px-0.5">
              <span className="text-[10px] text-slate-400 font-medium">Dholuo Syntax &amp; Grammar</span>
              {onOpenEducationalHub && (
                <button
                  type="button"
                  data-testid="sidebar-open-educational-hub"
                  onClick={onOpenEducationalHub}
                  className="flex items-center gap-1 rounded bg-[#38BDF8]/20 border border-[#38BDF8]/40 px-1.5 py-0.5 text-[9px] font-bold text-[#38BDF8] hover:bg-[#38BDF8]/30 transition"
                >
                  <ExternalLink size={9} />
                  <span>Full Hub</span>
                </button>
              )}
            </div>
            <Puonjruok compact onInsertCode={onInsertCode} onOpenFile={onOpenFile} />
          </div>
        )}
        {subTab === "guide" && (
          <>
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
                onClick={() => onOpenFile("examples/yath_nech.aby")}
                className="mt-1 w-full rounded bg-[#2DD4BF]/15 border border-[#2DD4BF]/40 px-2 py-1 text-[#2DD4BF] hover:bg-[#2DD4BF]/25"
              >
                Open examples/yath_nech.aby
              </button>
            </div>
          </>
        )}

        {subTab === "spec" && (
          <div className="space-y-2 font-mono text-[10px]">
            <div className="text-[#2DD4BF] font-semibold">10-Phase Architecture</div>
            {specData?.phases?.map((p) => (
              <div key={p.phase} className="flex justify-between rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1">
                <span className="text-slate-300">P{p.phase}: {p.name}</span>
                <span className="text-emerald-400">{p.status}</span>
              </div>
            ))}
            <div className="text-[#2DD4BF] font-semibold pt-1">Formal EBNF Grammar</div>
            <pre className="max-h-72 overflow-auto rounded border border-[#1F242D] bg-[#0A0D12] p-2 text-[9px] text-slate-300 whitespace-pre-wrap">
              {specData?.ebnf || "Loading Abuya specification..."}
            </pre>
          </div>
        )}

        {subTab === "morph" && (
          <div className="space-y-1.5 font-mono text-[10px]">
            <div className="text-slate-400">Phase 1 Vowel Harmony (+ATR / -ATR) &amp; Bi-Tonal Token Analysis</div>
            {morphTokens.map((t, i) => (
              <div key={i} className="flex items-center justify-between rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1">
                <span className="truncate font-semibold text-slate-200">{t.lexeme}</span>
                <span className="shrink-0 text-[9px] text-[#2DD4BF]">
                  {t.kind}
                  {t.atrClass ? ` · ${t.atrClass}` : ""}
                  {t.tonePattern ? ` · ${t.tonePattern}` : ""}
                </span>
              </div>
            ))}
          </div>
        )}

        {subTab === "terms" && (
          <div className="space-y-1.5 font-mono text-[10px]">
            <div className="text-slate-400">Dholuo Terminology Validation Registry</div>
            {terms.slice(0, 40).map((t) => (
              <div key={t.id} className="rounded border border-[#1F242D] bg-[#0A0D12] p-1.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#2DD4BF]">{t.surface}</span>
                  <span className="text-[9px] text-slate-400">{t.concept}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[9px] text-slate-500">{t.dialect || "Dholuo"}</span>
                  <select
                    value={t.validationStatus}
                    onChange={(e) => void handleUpdateTermStatus(t.surface, e.target.value)}
                    className="rounded border border-[#1F242D] bg-[#101318] px-1 py-0.5 text-[9px] text-slate-200"
                  >
                    <option value="verified">verified</option>
                    <option value="provisional">provisional</option>
                    <option value="formal_convention">formal_convention</option>
                    <option value="pending">pending</option>
                    <option value="rejected">rejected</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}

        {subTab === "bootstrap" && (
          <div className="space-y-2.5 font-mono text-[10px]">
            <div className="rounded border border-[#1F242D] bg-[#0A0D12] p-2 space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-[#2DD4BF]">
                <ShieldCheck size={12} />
                <span>Self-Hosting Fixed-Point Audit</span>
              </div>
              <p className="text-slate-400">
                Runs Stage 0 -&gt; Stage 1 == Stage 2 SHA-256 verification and Pure Dholuo token compliance across bootstrap sources.
              </p>
              <button
                type="button"
                data-testid="run-bootstrap-btn"
                onClick={() => void handleRunBootstrap()}
                disabled={busy}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-[#2DD4BF] px-2.5 py-1.5 text-[11px] font-semibold text-[#0A0D12] hover:bg-teal-300 disabled:opacity-50"
              >
                <Play size={11} />
                <span>{busy ? "Verifying Stage 0->1->2..." : "Run Bootstrap & Audit"}</span>
              </button>
            </div>

            {bootstrapRes?.manifest && (
              <div data-testid="bootstrap-manifest-card" className="rounded border border-emerald-500/40 bg-emerald-950/20 p-2 space-y-1">
                <div className="flex items-center justify-between text-emerald-300 font-bold">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 size={11} />
                    Status: {bootstrapRes.manifest.status}
                  </span>
                  <span>{bootstrapRes.manifest.stages.stage2.identical ? "Stage1 == Stage2" : "Mismatch"}</span>
                </div>
                <div className="text-slate-300">
                  Pure Dholuo: {bootstrapRes.manifest.pureDholuoAudit.totalTokens} tokens · {bootstrapRes.manifest.pureDholuoAudit.forbiddenCount} foreign keywords
                </div>
                <div className="text-slate-400 truncate">
                  SHA256: {bootstrapRes.manifest.stages.stage2.sha256Stage1.slice(0, 24)}...
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
