import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Cpu,
  FileJson,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCcw,
  Search,
  SkipForward,
  StepForward,
  X,
} from "lucide-react";
import { exportRuntimeTraceAndMemoryGraph } from "../utils/runtimeExport";
import {
  computeContinueIndex,
  computeStepIntoIndex,
  computeStepOutIndex,
  computeStepOverIndex,
  diffScopeVariables,
  filterAllocations,
  filterScopeVariables,
  findPeakActiveStepIndex,
  type AllocationStatusFilter,
  type RuntimeTracePayload,
} from "../utils/runtimeInspectorHelpers";
import { MemoryAllocationGraph } from "./MemoryAllocationGraph";

interface RuntimeInspectorProps {
  trace: RuntimeTracePayload | null;
  fileName?: string;
  loading?: boolean;
  errorText?: string | null;
  onRunProgram?: () => void;
  onActiveLineChange?: (line: number | null) => void;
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

type RuntimeSectionView = "all" | "scopes" | "memory" | "graph" | "stack" | "watch";

function ownershipLabel(mode: "owned" | "borrow-shared" | "borrow-mut" | "value"): string {
  switch (mode) {
    case "owned":
      return "owned (^)";
    case "borrow-mut":
      return "mut (&!)";
    case "borrow-shared":
      return "borrow (&)";
    default:
      return "val";
  }
}

function valueColorClass(kind: string): string {
  switch (kind) {
    case "Str":
    case "Wach":
      return "text-emerald-300";
    case "Int":
    case "Float":
    case "Namba64":
    case "Ratong64":
      return "text-amber-300";
    case "Bool":
    case "AdierMiriambo":
      return "text-sky-300";
    case "Adt":
    case "Array":
      return "text-fuchsia-300";
    case "Borrow":
      return "text-[#2DD4BF]";
    default:
      return "text-slate-200";
  }
}

export const RuntimeInspector: React.FC<RuntimeInspectorProps> = ({
  trace,
  fileName,
  loading = false,
  errorText = null,
  onRunProgram,
  onActiveLineChange,
  stepIdx: controlledStepIdx,
  onStepIdxChange,
  breakpoints = [],
  onToggleBreakpoint,
  onClearBreakpoints,
  onStepOver,
  onStepInto,
  onStepOut,
  onContinue,
  onRestart,
}) => {
  const snapshots = trace?.snapshots ?? [];
  const defaultIdx = useMemo(() => findPeakActiveStepIndex(snapshots), [snapshots]);
  const [internalStepIdx, setInternalStepIdx] = useState<number>(defaultIdx);
  const [sectionView, setSectionView] = useState<RuntimeSectionView | "watch">("all");
  const [allocStatus, setAllocStatus] = useState<AllocationStatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showTemps, setShowTemps] = useState<boolean>(false);
  const [watchVars, setWatchVars] = useState<string[]>([]);
  const [watchInput, setWatchInput] = useState<string>("");
  const [exportNotice, setExportNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const [watchExpressions, setWatchExpressions] = useState<string[]>(["x", "duoko", "higa"]);
  const [newWatchInput, setNewWatchInput] = useState<string>("");

  const isControlled = controlledStepIdx !== undefined;
  const activeStepIdx = isControlled ? controlledStepIdx : internalStepIdx;

  const updateStepIdx = useCallback(
    (next: number) => {
      const clamped = snapshots.length > 0 ? Math.min(Math.max(0, next), snapshots.length - 1) : 0;
      if (!isControlled) {
        setInternalStepIdx(clamped);
      }
      onStepIdxChange?.(clamped);
    },
    [isControlled, onStepIdxChange, snapshots.length],
  );

  useEffect(() => {
    if (!isControlled) {
      setInternalStepIdx(defaultIdx);
    }
  }, [defaultIdx, trace, isControlled]);

  const clampedIdx = snapshots.length > 0 ? Math.min(Math.max(0, activeStepIdx), snapshots.length - 1) : 0;
  const currentSnap = snapshots[clampedIdx] ?? null;
  const prevSnap = clampedIdx > 0 ? snapshots[clampedIdx - 1] : null;
  const atBreakpoint = Boolean(currentSnap && breakpoints.includes(currentSnap.line));

  useEffect(() => {
    onActiveLineChange?.(currentSnap?.line ?? null);
    return () => {
      onActiveLineChange?.(null);
    };
  }, [currentSnap?.line, onActiveLineChange]);

  const handleRestart = () => {
    if (onRestart) onRestart();
    else updateStepIdx(0);
  };

  const handleContinue = () => {
    if (onContinue) onContinue();
    else updateStepIdx(computeContinueIndex(snapshots, clampedIdx, breakpoints));
  };

  const handleStepOver = () => {
    if (onStepOver) onStepOver();
    else updateStepIdx(computeStepOverIndex(snapshots, clampedIdx, breakpoints));
  };

  const handleStepInto = () => {
    if (onStepInto) onStepInto();
    else updateStepIdx(computeStepIntoIndex(snapshots, clampedIdx));
  };

  const handleStepOut = () => {
    if (onStepOut) onStepOut();
    else updateStepIdx(computeStepOutIndex(snapshots, clampedIdx, breakpoints));
  };

  const handleJumpToBreakpointLine = (line: number) => {
    const matchAfter = snapshots.findIndex((s, i) => i > clampedIdx && s.line === line);
    const matchAny = matchAfter >= 0 ? matchAfter : snapshots.findIndex((s) => s.line === line);
    if (matchAny >= 0) {
      updateStepIdx(matchAny);
    }
  };

  const handleExportTraceJson = () => {
    if (!trace || snapshots.length === 0) {
      setExportNotice({ text: "Run the program before exporting runtime trace JSON.", isError: true });
      return;
    }
    try {
      const artifact = exportRuntimeTraceAndMemoryGraph(trace, {
        fileName,
        activeStepIndex: clampedIdx,
        breakpoints,
      });
      const kb = (artifact.byteLength / 1024).toFixed(1);
      setExportNotice({
        text: `Downloaded ${artifact.filename} (${kb} KB)`,
      });
    } catch (err) {
      setExportNotice({
        text: err instanceof Error ? err.message : "Runtime export failed",
        isError: true,
      });
    }
  };

  const changedVars = useMemo(
    () => diffScopeVariables(currentSnap, prevSnap),
    [currentSnap, prevSnap],
  );

  const toggleWatchVar = useCallback((name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setWatchVars((prev) =>
      prev.includes(clean) ? prev.filter((item) => item !== clean) : [...prev, clean],
    );
  }, []);

  const handleAddWatch = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = watchInput.trim();
    if (!clean) return;
    setWatchVars((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    setWatchInput("");
  };

  const watchEntries = useMemo(() => {
    return watchVars.map((name) => {
      if (!currentSnap) {
        return { name, found: false, value: "<not captured>", kind: "-", ownership: "value" as const, frame: "-" };
      }
      const reversed = [...currentSnap.scopes].reverse();
      for (const frame of reversed) {
        const match = frame.variables.find((v) => v.name === name);
        if (match) {
          return {
            name,
            found: true,
            value: match.value,
            kind: match.kind,
            ownership: match.ownership,
            frame: frame.fnName,
            changed: changedVars.has(`${frame.depth}:${frame.fnName}:${match.name}`),
          };
        }
      }
      if (currentSnap.registers && currentSnap.registers[name] !== undefined) {
        return {
          name,
          found: true,
          value: currentSnap.registers[name],
          kind: "Reg",
          ownership: "value" as const,
          frame: currentSnap.fnName,
          changed: false,
        };
      }
      return { name, found: false, value: "<out of scope>", kind: "-", ownership: "value" as const, frame: "-" };
    });
  }, [watchVars, currentSnap, changedVars]);

  const filteredAllocations = useMemo(() => {
    if (!currentSnap) return [];
    return filterAllocations(currentSnap.allocations ?? [], allocStatus, searchQuery);
  }, [currentSnap, allocStatus, searchQuery]);

  const allocCounts = useMemo(() => {
    const all = currentSnap?.allocations ?? [];
    let live = 0;
    let dropped = 0;
    for (const a of all) {
      if (a.dropped) dropped += 1;
      else live += 1;
    }
    return { total: all.length, live, dropped };
  }, [currentSnap]);

  if (loading && snapshots.length === 0) {
    return (
      <div className="flex flex-1 flex-col gap-3 p-3">
        <div className="h-9 animate-pulse rounded border border-[#1F242D] bg-[#161A21]" />
        <div className="h-14 animate-pulse rounded border border-[#1F242D] bg-[#161A21]" />
        <div className="h-44 animate-pulse rounded border border-[#1F242D] bg-[#161A21]" />
      </div>
    );
  }

  if (!currentSnap) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <Cpu size={24} className="text-slate-500" />
        <div className="max-w-xs space-y-1">
          <p className="text-xs font-medium text-slate-200">No runtime trace captured yet</p>
          <p className="text-xs leading-relaxed text-slate-400">
            {errorText
              ? errorText
              : "Run the program to step through execution, inspect scopes, and view the stack and heap allocation graph."}
          </p>
        </div>
        {onRunProgram && (
          <button
            type="button"
            onClick={onRunProgram}
            className="inline-flex items-center gap-1.5 rounded bg-[#2DD4BF] px-3 py-1.5 text-xs font-semibold text-[#0A0D12] transition hover:bg-teal-300"
          >
            <Play size={12} />
            <span>Run Program</span>
          </button>
        )}
      </div>
    );
  }

  const mem = currentSnap.memory;
  const tempEntries = Object.entries(currentSnap.temps ?? {});

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Step-by-Step Debugger Controls */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#1F242D] bg-[#101318] px-3 py-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="inspector-step-restart"
            title="Restart from step 1"
            onClick={handleRestart}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600"
          >
            <RotateCcw size={11} />
            <span>Start</span>
          </button>
          <button
            type="button"
            data-testid="inspector-step-continue"
            title="Continue to next breakpoint"
            onClick={handleContinue}
            disabled={clampedIdx >= snapshots.length - 1}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-[#2DD4BF] hover:border-teal-500/40 disabled:opacity-40"
          >
            <SkipForward size={11} />
            <span>Continue</span>
          </button>
          <button
            type="button"
            data-testid="inspector-step-over"
            title="Step Over (next line in current scope)"
            onClick={handleStepOver}
            disabled={clampedIdx >= snapshots.length - 1}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
          >
            <StepForward size={11} />
            <span>Step Over</span>
          </button>
          <button
            type="button"
            data-testid="inspector-step-into"
            title="Step Into (enter callee frame)"
            onClick={handleStepInto}
            disabled={clampedIdx >= snapshots.length - 1}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
          >
            <ArrowDownToLine size={11} />
            <span>Step Into</span>
          </button>
          <button
            type="button"
            data-testid="inspector-step-out"
            title="Step Out (return to caller)"
            onClick={handleStepOut}
            disabled={clampedIdx >= snapshots.length - 1 || currentSnap.scopes.length <= 1}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
          >
            <ArrowUpFromLine size={11} />
            <span>Out</span>
          </button>
        </div>

        {onToggleBreakpoint && (
          <button
            type="button"
            onClick={() => onToggleBreakpoint(currentSnap.line)}
            title={`Toggle breakpoint at line ${currentSnap.line}`}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-2 py-1 text-[10px] font-mono ${
              atBreakpoint
                ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                : "border-[#1F242D] bg-[#0A0D12] text-slate-400 hover:text-slate-200"
            }`}
          >
            <CircleDot size={10} />
            <span>BP Ln {currentSnap.line}</span>
          </button>
        )}
      </div>

      {/* Active Breakpoints Strip */}
      {breakpoints.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#1F242D] bg-[#0A0D12] px-3 py-1 text-[10px] font-mono">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500">Breakpoints:</span>
            {breakpoints.map((bpLine) => {
              const isHit = currentSnap.line === bpLine;
              return (
                <span
                  key={bpLine}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 tabular-nums ${
                    isHit
                      ? "border-rose-500/50 bg-rose-500/15 text-rose-200"
                      : "border-[#1F242D] bg-[#161A21] text-slate-300"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleJumpToBreakpointLine(bpLine)}
                    className="hover:text-[#2DD4BF]"
                    title={`Jump to line ${bpLine}`}
                  >
                    Ln {bpLine}
                  </button>
                  {onToggleBreakpoint && (
                    <button
                      type="button"
                      onClick={() => onToggleBreakpoint(bpLine)}
                      aria-label={`Remove breakpoint on line ${bpLine}`}
                      className="text-slate-500 hover:text-rose-300"
                    >
                      <X size={10} />
                    </button>
                  )}
                </span>
              );
            })}
          </div>
          {onClearBreakpoints && (
            <button
              type="button"
              onClick={onClearBreakpoints}
              className="text-slate-500 hover:text-slate-200"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Execution Step Scrubber */}
      <div className="border-b border-[#1F242D] bg-[#161A21]/60 px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 truncate font-mono text-[11px] tabular-nums text-slate-300">
            <span className="font-semibold text-[#2DD4BF]">Step {currentSnap.step}</span>
            <span className="text-slate-500"> / {trace?.profile.totalSteps ?? snapshots.length}</span>
            <span className="mx-1.5 text-slate-600">·</span>
            <span className="text-slate-200">{currentSnap.fnName}</span>
            <span className="mx-1.5 text-slate-600">·</span>
            <span className={atBreakpoint ? "font-semibold text-rose-300" : "text-slate-400"}>
              Ln {currentSnap.line}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              title="First step"
              onClick={() => updateStepIdx(0)}
              disabled={clampedIdx === 0}
              className="rounded p-1 text-slate-400 hover:bg-[#1F242D] hover:text-slate-100 disabled:opacity-35"
            >
              <ChevronFirst size={13} />
            </button>
            <button
              type="button"
              title="Previous step"
              onClick={() => updateStepIdx(Math.max(0, clampedIdx - 1))}
              disabled={clampedIdx === 0}
              className="rounded p-1 text-slate-400 hover:bg-[#1F242D] hover:text-slate-100 disabled:opacity-35"
            >
              <ChevronLeft size={13} />
            </button>
            <button
              type="button"
              title="Jump to peak active frame"
              onClick={() => updateStepIdx(defaultIdx)}
              className="rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-[#1F242D] hover:text-[#2DD4BF]"
            >
              Peak
            </button>
            <button
              type="button"
              title="Next step"
              onClick={() => updateStepIdx(Math.min(snapshots.length - 1, clampedIdx + 1))}
              disabled={clampedIdx >= snapshots.length - 1}
              className="rounded p-1 text-slate-400 hover:bg-[#1F242D] hover:text-slate-100 disabled:opacity-35"
            >
              <ChevronRight size={13} />
            </button>
            <button
              type="button"
              title="Last step"
              onClick={() => updateStepIdx(snapshots.length - 1)}
              disabled={clampedIdx >= snapshots.length - 1}
              className="rounded p-1 text-slate-400 hover:bg-[#1F242D] hover:text-slate-100 disabled:opacity-35"
            >
              <ChevronLast size={13} />
            </button>
          </div>
        </div>

        <div className="mt-1.5 flex items-center gap-2">
          <input
            type="range"
            aria-label="Execution step scrubber"
            min={0}
            max={Math.max(0, snapshots.length - 1)}
            value={clampedIdx}
            onChange={(e) => updateStepIdx(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer accent-[#2DD4BF]"
          />
          <span className="shrink-0 font-mono text-[10px] text-slate-400">
            {currentSnap.op.op}
          </span>
        </div>
      </div>

      {/* Tabular Memory Telemetry Grid */}
      <div className="grid grid-cols-4 divide-x divide-[#1F242D] border-b border-[#1F242D] bg-[#0A0D12] text-left">
        <div className="px-2.5 py-1.5">
          <div className="text-[10px] text-slate-500">Live Handles</div>
          <div className="font-mono text-xs font-semibold tabular-nums text-[#2DD4BF]">
            {mem.liveHandles}
          </div>
        </div>
        <div className="px-2.5 py-1.5">
          <div className="text-[10px] text-slate-500">Live Bytes</div>
          <div className="font-mono text-xs font-semibold tabular-nums text-slate-100">
            {mem.liveBytes} B
          </div>
        </div>
        <div className="px-2.5 py-1.5">
          <div className="text-[10px] text-slate-500">Peak Bytes</div>
          <div className="font-mono text-xs font-semibold tabular-nums text-amber-300">
            {mem.peakBytes} B
          </div>
        </div>
        <div className="px-2.5 py-1.5">
          <div className="text-[10px] text-slate-500">Dropped</div>
          <div className="font-mono text-xs font-semibold tabular-nums text-slate-300">
            {mem.totalDropped}
            <span className="text-[10px] font-normal text-slate-500">/{mem.totalAllocated}</span>
          </div>
        </div>
      </div>

      {/* Section & Export Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[#1F242D] bg-[#101318] px-3 py-1.5">
        <div className="inline-flex shrink-0 rounded border border-[#1F242D] bg-[#0A0D12] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setSectionView("all")}
            className={`whitespace-nowrap rounded px-2 py-0.5 font-medium ${
              sectionView === "all" ? "bg-[#161A21] text-slate-100" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setSectionView("scopes")}
            className={`whitespace-nowrap rounded px-2 py-0.5 font-medium ${
              sectionView === "scopes" ? "bg-[#161A21] text-slate-100" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Scopes
          </button>
          <button
            type="button"
            onClick={() => setSectionView("memory")}
            className={`whitespace-nowrap rounded px-2 py-0.5 font-medium ${
              sectionView === "memory" ? "bg-[#161A21] text-slate-100" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Memory
          </button>
          <button
            type="button"
            onClick={() => setSectionView("graph")}
            className={`whitespace-nowrap rounded px-2 py-0.5 font-medium ${
              sectionView === "graph" ? "bg-[#161A21] text-[#2DD4BF]" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Graph
          </button>
          <button
            type="button"
            onClick={() => setSectionView("stack")}
            className={`whitespace-nowrap rounded px-2 py-0.5 font-medium ${
              sectionView === "stack" ? "bg-[#161A21] text-purple-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Call Stack
          </button>
          <button
            type="button"
            onClick={() => setSectionView("watch")}
            className={`whitespace-nowrap rounded px-2 py-0.5 font-medium ${
              sectionView === "watch" ? "bg-[#161A21] text-amber-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Watch ({watchExpressions.length})
          </button>
        </div>

        <button
          type="button"
          data-testid="export-runtime-json"
          disabled={snapshots.length === 0}
          onClick={handleExportTraceJson}
          title="Download execution trace and stack/heap memory graph as JSON"
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 text-[11px] font-medium text-amber-300 transition hover:border-amber-400/60 hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <FileJson size={12} />
          <span>Export JSON</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="border-b border-[#1F242D] bg-[#101318] px-3 py-1.5">
        <div className="relative min-w-0">
          <Search
            size={12}
            className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-slate-500"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter bindings, handles, or types..."
            className="w-full rounded border border-[#1F242D] bg-[#0A0D12] py-1 pr-2 pl-6 text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-[#2DD4BF] focus:outline-none"
          />
        </div>
      </div>

      {exportNotice && (
        <div
          className={`flex items-center justify-between border-b border-[#1F242D] px-3 py-1.5 text-[11px] ${
            exportNotice.isError ? "bg-rose-950/50 text-rose-300" : "bg-teal-950/40 text-teal-300"
          }`}
        >
          <span className="truncate">{exportNotice.text}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            aria-label="Dismiss export notification"
            className="ml-2 text-current opacity-70 hover:opacity-100"
          >
            <X size={11} />
          </button>
        </div>
      )}

      {/* Scrollable Inspector Body */}
      <div className="min-h-0 flex-1 overflow-auto p-2.5 space-y-3">
        {(sectionView === "all" || sectionView === "graph") && (
          <section aria-label="Visual Heap and Stack Allocation Graph">
            <MemoryAllocationGraph snapshot={currentSnap} prevSnapshot={prevSnap} />
          </section>
        )}

        {(sectionView === "all" || sectionView === "stack") && (
          <section aria-label="Call Stack Sub-Panel" className="space-y-2">
            <div className="flex items-center justify-between px-0.5 text-[11px]">
              <span className="font-medium text-slate-200">Call Stack ({currentSnap.scopes.length} frame{currentSnap.scopes.length === 1 ? "" : "s"})</span>
              <span className="font-mono text-[10px] text-purple-300">Invocation Hierarchy</span>
            </div>

            {currentSnap.scopes.length === 0 ? (
              <div className="rounded border border-[#1F242D] bg-[#0A0D12] px-3 py-3 text-center text-xs text-slate-500">
                No active call frames at this step.
              </div>
            ) : (
              <div className="overflow-hidden rounded border border-[#1F242D] bg-[#0A0D12]">
                <div className="divide-y divide-[#1F242D]">
                  {[...currentSnap.scopes].reverse().map((frame, revIdx) => {
                    const isTopFrame = revIdx === 0;
                    return (
                      <div
                        key={`stack-frame-${frame.frameId}`}
                        className={`px-3 py-2.5 flex items-center justify-between text-xs font-mono transition ${
                          isTopFrame ? "bg-purple-500/10 border-l-2 border-purple-400" : "hover:bg-[#161A21]/50"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#161A21] text-[10px] text-slate-400">
                            {currentSnap.scopes.length - revIdx}
                          </span>
                          <div className="min-w-0 truncate">
                            <div className={isTopFrame ? "font-bold text-[#2DD4BF]" : "font-semibold text-slate-200"}>
                              {frame.fnName}()
                            </div>
                            <div className="text-[10px] text-slate-500">
                              depth {frame.depth} · line {frame.line} · ip {frame.ip}
                            </div>
                          </div>
                        </div>

                        {isTopFrame && (
                          <span className="rounded bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-300">
                            Active Frame
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}
        {(sectionView === "all" || sectionView === "scopes") && (
          <section aria-label="Pinned Variable Watch List" data-testid="runtime-watch-list" className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5 text-[11px]">
              <span className="flex items-center gap-1 font-medium text-slate-200">
                <Pin size={11} className="text-[#2DD4BF]" />
                <span>Watch List ({watchVars.length})</span>
              </span>
              <form onSubmit={handleAddWatch} className="flex items-center gap-1">
                <input
                  type="text"
                  value={watchInput}
                  onChange={(e) => setWatchInput(e.target.value)}
                  placeholder="Pin variable..."
                  data-testid="runtime-watch-input"
                  className="w-28 rounded border border-[#1F242D] bg-[#0A0D12] px-1.5 py-0.5 font-mono text-[10px] text-slate-200 placeholder-slate-500 focus:border-[#2DD4BF]/50 focus:outline-none"
                />
                <button
                  type="submit"
                  data-testid="runtime-watch-add"
                  title="Add variable to Watch List"
                  className="inline-flex items-center rounded border border-[#1F242D] bg-[#161A21] p-1 text-slate-300 hover:border-[#2DD4BF]/50 hover:text-[#2DD4BF]"
                >
                  <Plus size={10} />
                </button>
              </form>
            </div>
            {watchEntries.length === 0 ? (
              <div className="rounded border border-dashed border-[#1F242D] bg-[#0A0D12]/60 px-2.5 py-1.5 font-mono text-[10px] text-slate-500">
                Pin any scope binding or enter a variable name above to track values across steps.
              </div>
            ) : (
              <div className="overflow-hidden rounded border border-[#1F242D] bg-[#0A0D12]">
                <table className="w-full border-collapse text-left font-mono text-[11px]">
                  <tbody className="divide-y divide-[#1F242D]/50">
                    {watchEntries.map((w) => (
                      <tr key={w.name} className={w.changed ? "bg-amber-500/10" : "hover:bg-[#161A21]/50"}>
                        <td className="px-2 py-1 text-slate-200">
                          <span>{w.name}</span>
                          <span className="ml-1.5 text-[10px] text-slate-500">@{w.frame}</span>
                        </td>
                        <td className="px-2 py-1 text-[10px] text-slate-400">{w.kind}</td>
                        <td className={`max-w-[140px] truncate px-2 py-1 text-right tabular-nums ${w.found ? valueColorClass(w.kind) : "text-slate-500"}`} title={w.value}>
                          {w.value}
                        </td>
                        <td className="w-6 px-1 py-1 text-right">
                          <button
                            type="button"
                            onClick={() => toggleWatchVar(w.name)}
                            title={`Unpin ${w.name}`}
                            className="text-slate-500 hover:text-rose-300"
                          >
                            <PinOff size={10} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {(sectionView === "all" || sectionView === "scopes") && (
          <section aria-label="Active Scopes and Variables" className="space-y-2">
            <div className="flex items-center justify-between px-0.5 text-[11px] text-slate-400">
              <span className="font-medium text-slate-200">
                Active Scopes ({currentSnap.scopes.length})
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                {trace?.mode === "interpreter" ? "Interpreter" : "Register VM"}
              </span>
            </div>

            {currentSnap.scopes.length === 0 ? (
              <div className="rounded border border-[#1F242D] bg-[#0A0D12] px-3 py-2 text-xs text-slate-500">
                No active call frames at this step.
              </div>
            ) : (
              <div className="space-y-2">
                {[...currentSnap.scopes].reverse().map((frame, revIdx) => {
                  const isTopFrame = revIdx === 0;
                  const visibleVars = filterScopeVariables(frame.variables, searchQuery);
                  return (
                    <div
                      key={frame.frameId}
                      className="overflow-hidden rounded border border-[#1F242D] bg-[#0A0D12]"
                    >
                      <div className="flex items-center justify-between border-b border-[#1F242D] bg-[#161A21]/70 px-2.5 py-1.5 text-[11px]">
                        <div className="flex min-w-0 items-center gap-1.5 font-mono">
                          <span className={isTopFrame ? "font-semibold text-[#2DD4BF]" : "text-slate-200"}>
                            {frame.fnName}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span className="tabular-nums text-slate-400">depth {frame.depth}</span>
                          {isTopFrame && (
                            <>
                              <span className="text-slate-500">·</span>
                              <span className="text-teal-300">active</span>
                            </>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                          ln {frame.line}
                        </span>
                      </div>

                      {visibleVars.length === 0 ? (
                        <div className="px-2.5 py-2 font-mono text-[11px] text-slate-500">
                          No matching bindings in this frame.
                        </div>
                      ) : (
                        <table className="w-full border-collapse text-left font-mono text-[11px]">
                          <thead>
                            <tr className="border-b border-[#1F242D]/80 text-[10px] text-slate-500">
                              <th className="px-2.5 py-1 font-normal">Binding</th>
                              <th className="px-2 py-1 font-normal">Kind</th>
                              <th className="px-2 py-1 text-right font-normal">Alloc</th>
                              <th className="px-2.5 py-1 text-right font-normal">Value</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1F242D]/50">
                            {visibleVars.map((v) => {
                              const isChanged = changedVars.has(`${frame.depth}:${frame.fnName}:${v.name}`);
                              return (
                                <tr
                                  key={`${frame.frameId}:${v.name}`}
                                  className={isChanged ? "bg-amber-500/5" : "hover:bg-[#161A21]/50"}
                                >
                                  <td className="px-2.5 py-1.5 align-top">
                                    <div className="flex items-center gap-1.5 text-slate-100">
                                      <button
                                        type="button"
                                        data-testid={`pin-var-${v.name}`}
                                        onClick={() => toggleWatchVar(v.name)}
                                        title={watchVars.includes(v.name) ? `Unpin ${v.name}` : `Pin ${v.name} to Watch List`}
                                        className={`shrink-0 transition ${
                                          watchVars.includes(v.name)
                                            ? "text-[#2DD4BF]"
                                            : "text-slate-600 hover:text-slate-300"
                                        }`}
                                      >
                                        <Pin size={10} />
                                      </button>
                                      <span>{v.name}</span>
                                      {v.isParam && (
                                        <span className="text-[10px] text-slate-500">param</span>
                                      )}
                                      {isChanged && (
                                        <span className="text-[10px] text-amber-300">updated</span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-2 py-1.5 align-top text-[10px] text-slate-400">
                                    <div>{v.kind}</div>
                                    <div className="text-slate-500">{ownershipLabel(v.ownership)}</div>
                                  </td>
                                  <td className="px-2 py-1.5 text-right align-top tabular-nums text-[10px] text-slate-400">
                                    {v.handleId !== undefined ? `#${v.handleId} · ` : ""}
                                    {v.bytes} B
                                  </td>
                                  <td
                                    className={`max-w-[150px] truncate px-2.5 py-1.5 text-right align-top tabular-nums ${valueColorClass(
                                      v.kind,
                                    )}`}
                                    title={v.value}
                                  >
                                    {v.value}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {tempEntries.length > 0 && (
              <div className="overflow-hidden rounded border border-[#1F242D] bg-[#0A0D12]">
                <button
                  type="button"
                  onClick={() => setShowTemps((prev) => !prev)}
                  className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-[11px] text-slate-400 hover:bg-[#161A21]"
                >
                  <span className="flex items-center gap-1.5 font-mono">
                    {showTemps ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    <span>SSA/MIR Temporaries ({tempEntries.length})</span>
                  </span>
                </button>
                {showTemps && (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[#1F242D] px-2.5 py-2 font-mono text-[10px]">
                    {tempEntries.map(([regName, val]) => (
                      <div key={regName} className="flex items-center justify-between gap-2 truncate">
                        <span className="text-slate-500">{regName}</span>
                        <span className="truncate text-slate-300" title={val}>
                          {val}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {(sectionView === "all" || sectionView === "memory") && (
          <section aria-label="Region Memory Allocations" className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-0.5 text-[11px]">
              <span className="font-medium text-slate-200">Memory Allocations</span>
              <div className="inline-flex rounded border border-[#1F242D] bg-[#0A0D12] p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setAllocStatus("all")}
                  className={`whitespace-nowrap rounded px-1.5 py-0.5 ${
                    allocStatus === "all" ? "bg-[#161A21] text-slate-100" : "text-slate-400"
                  }`}
                >
                  All ({allocCounts.total})
                </button>
                <button
                  type="button"
                  onClick={() => setAllocStatus("live")}
                  className={`whitespace-nowrap rounded px-1.5 py-0.5 ${
                    allocStatus === "live" ? "bg-[#161A21] text-[#2DD4BF]" : "text-slate-400"
                  }`}
                >
                  Live ({allocCounts.live})
                </button>
                <button
                  type="button"
                  onClick={() => setAllocStatus("dropped")}
                  className={`whitespace-nowrap rounded px-1.5 py-0.5 ${
                    allocStatus === "dropped" ? "bg-[#161A21] text-slate-200" : "text-slate-400"
                  }`}
                >
                  Dropped ({allocCounts.dropped})
                </button>
              </div>
            </div>

            {filteredAllocations.length === 0 ? (
              <div className="rounded border border-[#1F242D] bg-[#0A0D12] px-3 py-2 text-xs text-slate-500">
                No memory allocations match the current filter.
              </div>
            ) : (
              <div className="overflow-hidden rounded border border-[#1F242D] bg-[#0A0D12]">
                <table className="w-full border-collapse text-left font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-[#1F242D] bg-[#161A21]/60 text-[10px] text-slate-500">
                      <th className="px-2 py-1 font-normal">Handle</th>
                      <th className="px-2 py-1 font-normal">Binding · Frame</th>
                      <th className="px-2 py-1 text-right font-normal">Size</th>
                      <th className="px-2 py-1 text-right font-normal">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F242D]/50">
                    {filteredAllocations.map((rec) => (
                      <tr key={rec.handleId} className="hover:bg-[#161A21]/40">
                        <td className="px-2 py-1.5 align-top tabular-nums text-slate-400">
                          #{rec.handleId}
                        </td>
                        <td className="px-2 py-1.5 align-top">
                          <div className="text-slate-200">
                            {rec.bindingName}
                            {rec.fnName && (
                              <span className="text-[10px] text-slate-500"> · {rec.fnName}</span>
                            )}
                          </div>
                          {rec.valuePreview && (
                            <div className="max-w-[150px] truncate text-[10px] text-slate-500" title={rec.valuePreview}>
                              {rec.valueKind ? `${rec.valueKind}: ` : ""}
                              {rec.valuePreview}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right align-top tabular-nums text-slate-300">
                          {rec.sizeBytes} B
                        </td>
                        <td className="px-2 py-1.5 text-right align-top tabular-nums text-[10px]">
                          {rec.dropped ? (
                            <span className="text-slate-500">
                              dropped @{rec.droppedAtStep ?? "-"}
                            </span>
                          ) : (
                            <span className="text-[#2DD4BF]">
                              live @{rec.allocatedAtStep}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {(sectionView === "all" || sectionView === "watch") && (
          <section aria-label="Watch Variables Panel" className="space-y-2">
            <div className="flex items-center justify-between px-0.5 text-[11px]">
              <span className="font-medium text-slate-200">Watch Variables ({watchExpressions.length})</span>
              <span className="font-mono text-[10px] text-slate-500">Real-time evaluation</span>
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={newWatchInput}
                onChange={(e) => setNewWatchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newWatchInput.trim()) {
                    e.preventDefault();
                    const expr = newWatchInput.trim();
                    if (!watchExpressions.includes(expr)) {
                      setWatchExpressions((prev) => [...prev, expr]);
                    }
                    setNewWatchInput("");
                  }
                }}
                placeholder="Add variable or expression to watch..."
                className="flex-1 rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 text-xs text-slate-200 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const expr = newWatchInput.trim();
                  if (expr && !watchExpressions.includes(expr)) {
                    setWatchExpressions((prev) => [...prev, expr]);
                  }
                  setNewWatchInput("");
                }}
                className="rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-1 text-xs font-medium text-amber-300 hover:border-amber-400/60"
              >
                Add Watch
              </button>
            </div>

            {watchExpressions.length === 0 ? (
              <div className="rounded border border-[#1F242D] bg-[#0A0D12] px-3 py-3 text-center text-xs text-slate-500">
                No watch expressions added. Type a variable name above to monitor its value across execution steps.
              </div>
            ) : (
              <div className="overflow-hidden rounded border border-[#1F242D] bg-[#0A0D12]">
                <table className="w-full border-collapse text-left font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-[#1F242D] bg-[#161A21]/60 text-[10px] text-slate-500">
                      <th className="px-2.5 py-1 font-normal">Expression</th>
                      <th className="px-2.5 py-1 text-right font-normal">Current Value</th>
                      <th className="w-8 px-1 py-1 text-center font-normal">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F242D]/50">
                    {watchExpressions.map((expr) => {
                      let foundValue: string | null = null;
                      let foundKind = "Str";
                      let foundFrame = "";

                      if (currentSnap) {
                        for (const sc of currentSnap.scopes) {
                          const v = sc.variables.find((x) => x.name === expr || x.register === expr);
                          if (v) {
                            foundValue = v.value;
                            foundKind = v.kind;
                            foundFrame = sc.fnName;
                            break;
                          }
                        }
                        if (foundValue === null && currentSnap.registers && currentSnap.registers[expr] !== undefined) {
                          foundValue = currentSnap.registers[expr];
                          foundFrame = currentSnap.fnName;
                        }
                        if (foundValue === null && currentSnap.temps && currentSnap.temps[expr] !== undefined) {
                          foundValue = currentSnap.temps[expr];
                          foundFrame = currentSnap.fnName;
                        }
                      }

                      return (
                        <tr key={expr} className="hover:bg-[#161A21]/40">
                          <td className="px-2.5 py-1.5 align-top">
                            <div className="font-semibold text-slate-100">{expr}</div>
                            {foundFrame && (
                              <div className="text-[9px] text-slate-500">in {foundFrame}</div>
                            )}
                          </td>
                          <td
                            className={`max-w-[180px] truncate px-2.5 py-1.5 text-right align-top tabular-nums ${
                              foundValue !== null ? valueColorClass(foundKind) : "text-slate-500 italic"
                            }`}
                            title={foundValue !== null ? foundValue : "undefined"}
                          >
                            {foundValue !== null ? foundValue : "<undefined>"}
                          </td>
                          <td className="px-1 py-1.5 text-center align-top">
                            <button
                              type="button"
                              onClick={() => setWatchExpressions((prev) => prev.filter((w) => w !== expr))}
                              aria-label={`Remove watch ${expr}`}
                              className="rounded p-1 text-slate-500 hover:text-rose-300"
                            >
                              <X size={12} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
