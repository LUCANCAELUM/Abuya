import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  Dna,
  Download,
  FileJson,
  GitBranch,
  Image as ImageIcon,
  Layers,
  Network,
  Palette,
} from "lucide-react";
import {
  exportPipelineAstVisualization,
  type AstNodeCategory,
  type AstVisualNode,
  type AstVisualizationPayload,
  type PipelineAstDownloadFormat,
} from "../utils/astExport";
import type { RuntimeTracePayload } from "../utils/runtimeInspectorHelpers";
import { PlaygroundAndBioPanel, type AppPreviewPayload } from "./PlaygroundAndBioPanel";
import { RuntimeInspector } from "./RuntimeInspector";

export interface SsaStatsPayload {
  functions?: number;
  blocks?: number;
  phis?: number;
  constantsFolded?: number;
  deadInstsRemoved?: number;
  gvnRedundanciesEliminated?: number;
  copyPropagationsEliminated?: number;
}

export interface PipelineInspectionData {
  ok: boolean;
  ast: AstVisualizationPayload | null;
  ssaText: string;
  ssaSvg: string;
  ssaDot: string;
  ssaStats: SsaStatsPayload | null;
  mirText: string;
  execution?: { appPreview?: AppPreviewPayload } | null;
  runtimeTrace?: RuntimeTracePayload | null;
}

export type InspectorTab = "ast" | "ssa" | "cfg" | "runtime" | "bio" | "uiux";

interface PipelineInspectorProps {
  fileName: string;
  loading: boolean;
  data: PipelineInspectionData | null;
  onRunProgram?: () => void;
  onActiveLineChange?: (line: number | null) => void;
  activeTab?: InspectorTab;
  onTabChange?: (tab: InspectorTab) => void;
  stepIdx?: number;
  onStepIdxChange?: (nextIdx: number) => void;
  breakpoints?: number[];
  onToggleBreakpoint?: (line: number) => void;
  onClearBreakpoints?: () => void;
  onStepOver?: () => void;
  onStepInto?: () => void;
  onStepOut?: () => void;
  onContinue?: () => void;
  onRestart?: () => void;
}

type AstViewMode = "svg" | "tree" | "json";

const CATEGORY_BADGE_STYLES: Record<AstNodeCategory, string> = {
  program: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  declaration: "border-purple-500/40 bg-purple-500/10 text-purple-300",
  statement: "border-indigo-500/40 bg-indigo-500/10 text-indigo-300",
  expression: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  pattern: "border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-300",
  type: "border-blue-500/40 bg-blue-500/10 text-blue-300",
  literal: "border-amber-500/40 bg-amber-500/10 text-amber-300",
};

function AstTreeNodeRow({ node, depth = 0 }: { node: AstVisualNode; depth?: number }) {
  const [expanded, setExpanded] = useState(depth < 3);
  const hasChildren = node.children.length > 0;
  const badgeStyle = CATEGORY_BADGE_STYLES[node.category] ?? CATEGORY_BADGE_STYLES.statement;

  return (
    <div className="select-none">
      <div
        className="flex items-center gap-1.5 rounded px-1.5 py-1 text-xs hover:bg-[#161A21]"
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        onClick={() => hasChildren && setExpanded((prev) => !prev)}
      >
        <span className="inline-flex w-3.5 shrink-0 items-center justify-center text-slate-500">
          {hasChildren ? (expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : null}
        </span>
        <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${badgeStyle}`}>
          {node.kind}
        </span>
        <span className="truncate font-mono text-slate-200">{node.label}</span>
        {node.badges?.map((b) => (
          <span
            key={b}
            className="rounded border border-teal-500/30 bg-teal-500/10 px-1 py-0.5 font-mono text-[10px] text-teal-300"
          >
            {b}
          </span>
        ))}
        {node.span && (
          <span className="ml-auto shrink-0 font-mono text-[10px] text-slate-500">
            {node.span.line}:{node.span.col}
          </span>
        )}
      </div>
      {hasChildren &&
        expanded &&
        node.children.map((child) => <AstTreeNodeRow key={child.id} node={child} depth={depth + 1} />)}
    </div>
  );
}

export const PipelineInspector: React.FC<PipelineInspectorProps> = ({
  fileName,
  loading,
  data,
  onRunProgram,
  onActiveLineChange,
  activeTab: controlledTab,
  onTabChange,
  stepIdx,
  onStepIdxChange,
  breakpoints,
  onToggleBreakpoint,
  onClearBreakpoints,
  onStepOver,
  onStepInto,
  onStepOut,
  onContinue,
  onRestart,
}) => {
  const [internalTab, setInternalTab] = useState<InspectorTab>("ast");
  const [astViewMode, setAstViewMode] = useState<AstViewMode>("svg");
  const [exportNotice, setExportNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const activeTab = controlledTab ?? internalTab;

  const handleSelectTab = (tab: InspectorTab) => {
    if (controlledTab === undefined) {
      setInternalTab(tab);
    }
    onTabChange?.(tab);
    if (tab !== "runtime") {
      onActiveLineChange?.(null);
    }
  };

  const astPayload = data?.ast ?? null;
  const canExportJson = Boolean(astPayload?.tree || astPayload?.json);
  const canExportSvg = Boolean(astPayload?.svg);

  const prettyJsonPreview = useMemo(() => {
    if (!astPayload) return "";
    if (astPayload.json) return astPayload.json;
    if (astPayload.tree) return JSON.stringify(astPayload.tree, null, 2);
    return "";
  }, [astPayload]);

  const handleExportAst = (format: PipelineAstDownloadFormat) => {
    if (!astPayload) {
      setExportNotice({ text: "Run inspector on valid source before exporting.", isError: true });
      return;
    }
    try {
      const artifact = exportPipelineAstVisualization(astPayload, format, fileName);
      const kb = (artifact.byteLength / 1024).toFixed(1);
      setExportNotice({
        text: `Downloaded ${artifact.filename} (${kb} KB)`,
      });
    } catch (err) {
      setExportNotice({
        text: err instanceof Error ? err.message : "AST export failed",
        isError: true,
      });
    }
  };

  const handleDownloadSsaDot = () => {
    if (!data?.ssaDot) return;
    const blob = new Blob([`${data.ssaDot}\n`], { type: "text/vnd.graphviz;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName.replace(/\.[^.]+$/, "") || "abuya"}-ssa.dot`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <aside
      aria-label="Live Pipeline Inspector"
      className="flex h-full w-full flex-col border-l border-[#1F242D] bg-[#101318] text-slate-200"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#1F242D] px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Layers size={15} className="text-[#2DD4BF]" />
          <span className="text-xs font-semibold tracking-wide text-slate-100 uppercase">
            Pipeline Inspector
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          {loading ? "Inspecting..." : astPayload?.mode ? `.${astPayload.mode}` : "idle"}
        </span>
      </div>

      {/* Stage Tabs */}
      <div className="grid grid-cols-6 border-b border-[#1F242D] bg-[#0A0D12] p-1 text-xs">
        <button
          type="button"
          onClick={() => handleSelectTab("ast")}
          className={`flex items-center justify-center gap-1 whitespace-nowrap rounded px-1.5 py-1.5 font-medium transition ${
            activeTab === "ast"
              ? "bg-[#161A21] text-[#2DD4BF] shadow-sm"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <GitBranch size={12} />
          <span>AST</span>
        </button>
        <button
          type="button"
          onClick={() => handleSelectTab("ssa")}
          className={`flex items-center justify-center gap-1 whitespace-nowrap rounded px-1.5 py-1.5 font-medium transition ${
            activeTab === "ssa"
              ? "bg-[#161A21] text-[#C084FC] shadow-sm"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Code2 size={12} />
          <span>SSA</span>
        </button>
        <button
          type="button"
          onClick={() => handleSelectTab("cfg")}
          className={`flex items-center justify-center gap-1 whitespace-nowrap rounded px-1.5 py-1.5 font-medium transition ${
            activeTab === "cfg"
              ? "bg-[#161A21] text-[#38BDF8] shadow-sm"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Network size={12} />
          <span>CFG</span>
        </button>
        <button
          type="button"
          data-testid="inspector-tab-runtime"
          onClick={() => handleSelectTab("runtime")}
          className={`flex items-center justify-center gap-1 whitespace-nowrap rounded px-1.5 py-1.5 font-medium transition ${
            activeTab === "runtime"
              ? "bg-[#161A21] text-amber-300 shadow-sm"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Cpu size={12} />
          <span>Runtime</span>
        </button>
        <button
          type="button"
          data-testid="inspector-tab-bio"
          onClick={() => handleSelectTab("bio")}
          className={`flex items-center justify-center gap-1 whitespace-nowrap rounded px-1.5 py-1.5 font-medium transition ${
            activeTab === "bio"
              ? "bg-[#161A21] text-[#2DD4BF] shadow-sm"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Dna size={12} />
          <span>Yath</span>
        </button>
        <button
          type="button"
          data-testid="inspector-tab-uiux"
          onClick={() => handleSelectTab("uiux")}
          className={`flex items-center justify-center gap-1 whitespace-nowrap rounded px-1.5 py-1.5 font-medium transition ${
            activeTab === "uiux"
              ? "bg-[#161A21] text-pink-300 shadow-sm"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Palette size={12} />
          <span>UI/UX</span>
        </button>
      </div>

      {/* Content */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {activeTab === "ast" && (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* AST Action & Export Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F242D] bg-[#161A21]/60 px-3 py-2">
              <div className="inline-flex rounded border border-[#1F242D] bg-[#0A0D12] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setAstViewMode("svg")}
                  className={`rounded px-2 py-1 font-medium ${
                    astViewMode === "svg" ? "bg-[#161A21] text-slate-100" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  SVG
                </button>
                <button
                  type="button"
                  onClick={() => setAstViewMode("tree")}
                  className={`rounded px-2 py-1 font-medium ${
                    astViewMode === "tree" ? "bg-[#161A21] text-slate-100" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Tree
                </button>
                <button
                  type="button"
                  onClick={() => setAstViewMode("json")}
                  className={`rounded px-2 py-1 font-medium ${
                    astViewMode === "json" ? "bg-[#161A21] text-slate-100" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  JSON
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="export-ast-json"
                  disabled={!canExportJson}
                  onClick={() => handleExportAst("json")}
                  title="Download AST visualization as a JSON file"
                  className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 text-[11px] font-medium text-amber-300 transition hover:border-amber-400/60 hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileJson size={12} />
                  <span>JSON</span>
                </button>
                <button
                  type="button"
                  data-testid="export-ast-svg"
                  disabled={!canExportSvg}
                  onClick={() => handleExportAst("svg")}
                  title="Download AST diagram as an SVG file"
                  className="inline-flex items-center gap-1 rounded border border-teal-500/40 bg-teal-500/10 px-2 py-1 text-[11px] font-medium text-[#2DD4BF] transition hover:bg-teal-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ImageIcon size={12} />
                  <span>SVG</span>
                </button>
              </div>
            </div>

            {exportNotice && (
              <div
                className={`border-b border-[#1F242D] px-3 py-1.5 text-[11px] ${
                  exportNotice.isError ? "bg-rose-950/50 text-rose-300" : "bg-teal-950/40 text-teal-300"
                }`}
              >
                {exportNotice.text}
              </div>
            )}

            {astPayload?.tree && (
              <div className="grid grid-cols-4 gap-1 border-b border-[#1F242D] bg-[#0A0D12]/60 px-3 py-1.5 font-mono text-[10px] text-slate-400">
                <div>Nodes: {astPayload.tree.stats.totalNodes}</div>
                <div>Depth: {astPayload.tree.stats.maxDepth}</div>
                <div>Decls: {astPayload.tree.stats.declarations}</div>
                <div>Exprs: {astPayload.tree.stats.expressions}</div>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-auto p-2.5">
              {!astPayload ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  Write Abuya code or run Inspect to render the Abstract Syntax Tree.
                </div>
              ) : !astPayload.tree ? (
                <pre className="rounded border border-rose-500/30 bg-rose-950/30 p-2.5 font-mono text-[11px] whitespace-pre-wrap text-rose-300">
                  {astPayload.error || "Unable to construct AST visualization."}
                </pre>
              ) : astViewMode === "svg" ? (
                <div
                  className="overflow-auto rounded border border-[#1F242D] bg-[#020617] p-2"
                  dangerouslySetInnerHTML={{ __html: astPayload.svg || "" }}
                />
              ) : astViewMode === "tree" ? (
                <div className="rounded border border-[#1F242D] bg-[#0A0D12] py-1.5">
                  <AstTreeNodeRow node={astPayload.tree.root} />
                </div>
              ) : (
                <pre className="overflow-auto rounded border border-[#1F242D] bg-[#0A0D12] p-2.5 font-mono text-[11px] leading-relaxed text-amber-200/90">
                  {prettyJsonPreview}
                </pre>
              )}
            </div>
          </div>
        )}

        {activeTab === "ssa" && (
          <div className="flex min-h-0 flex-1 flex-col">
            {data?.ssaStats && (
              <div className="flex flex-wrap gap-2 border-b border-[#1F242D] bg-[#161A21]/60 px-3 py-2 font-mono text-[10px] text-slate-300">
                <span>Fns: {data.ssaStats.functions ?? 0}</span>
                <span>Blocks: {data.ssaStats.blocks ?? 0}</span>
                <span>Phis: {data.ssaStats.phis ?? 0}</span>
                <span>GVN: {data.ssaStats.gvnRedundanciesEliminated ?? 0}</span>
                <span>CopyProp: {data.ssaStats.copyPropagationsEliminated ?? 0}</span>
                <span>DCE: {data.ssaStats.deadInstsRemoved ?? 0}</span>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-auto p-2.5">
              <pre className="rounded border border-[#1F242D] bg-[#0A0D12] p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-200">
                {data?.ssaText || data?.mirText || "SSA IR will appear after compiling valid source."}
              </pre>
            </div>
          </div>
        )}

        {activeTab === "cfg" && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between border-b border-[#1F242D] bg-[#161A21]/60 px-3 py-2">
              <span className="text-[11px] font-medium text-slate-300">SSA Control-Flow Graph</span>
              <button
                type="button"
                disabled={!data?.ssaDot}
                onClick={handleDownloadSsaDot}
                className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 text-[11px] font-medium text-sky-300 hover:border-sky-400/50 disabled:opacity-40"
              >
                <Download size={12} />
                <span>DOT</span>
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-2.5">
              {data?.ssaSvg ? (
                <div
                  className="overflow-auto rounded border border-[#1F242D] bg-[#020617] p-2"
                  dangerouslySetInnerHTML={{ __html: data.ssaSvg }}
                />
              ) : (
                <div className="p-4 text-center text-xs text-slate-500">
                  Compile a valid Abuya function to inspect its SSA Control-Flow Graph.
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "runtime" && (
          <RuntimeInspector
            trace={data?.runtimeTrace ?? null}
            fileName={fileName}
            loading={loading}
            onRunProgram={onRunProgram}
            onActiveLineChange={onActiveLineChange}
            stepIdx={stepIdx}
            onStepIdxChange={onStepIdxChange}
            breakpoints={breakpoints}
            onToggleBreakpoint={onToggleBreakpoint}
            onClearBreakpoints={onClearBreakpoints}
            onStepOver={onStepOver}
            onStepInto={onStepInto}
            onStepOut={onStepOut}
            onContinue={onContinue}
            onRestart={onRestart}
          />
        )}

        {activeTab === "bio" && (
          <PlaygroundAndBioPanel key="bio" appPreview={data?.execution?.appPreview ?? null} initialDomain="yath" />
        )}

        {activeTab === "uiux" && (
          <PlaygroundAndBioPanel key="uiux" appPreview={data?.execution?.appPreview ?? null} initialDomain="uiux" />
        )}
      </div>
    </aside>
  );
};
