import {
  buildMemoryGraphLayout,
  type MemoryGraphLayout,
  type RuntimeTracePayload,
} from "./runtimeInspectorHelpers";

export interface RuntimeMemoryGraphTimelineEntry {
  step: number;
  fnName: string;
  line: number;
  op: string;
  memory: RuntimeTracePayload["snapshots"][number]["memory"];
  graph: MemoryGraphLayout;
}

export interface RuntimeExportBundle {
  schema: "abuya.runtime-trace.v1";
  exportedAt: string;
  sourceName: string;
  mode: RuntimeTracePayload["mode"];
  profile: RuntimeTracePayload["profile"];
  activeStepIndex: number;
  breakpoints: number[];
  activeMemoryGraph: {
    step: number;
    fnName: string;
    line: number;
    layout: MemoryGraphLayout;
  } | null;
  memoryHeapTimeline: RuntimeMemoryGraphTimelineEntry[];
  executionTrace: {
    totalSnapshots: number;
    truncated: boolean;
    snapshots: RuntimeTracePayload["snapshots"];
  };
}

export interface RuntimeExportArtifact {
  format: "json";
  filename: string;
  mimeType: string;
  content: string;
  byteLength: number;
}

export interface RuntimeExportOptions {
  fileName?: string;
  activeStepIndex?: number;
  breakpoints?: number[];
}

function sanitizeBaseName(rawName?: string): string {
  const leaf = (rawName ?? "abuya-runtime").split(/[\\/]/).pop() ?? "abuya-runtime";
  const base = leaf
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "abuya-runtime";
}

/**
 * Serializes the captured runtime execution trace alongside the current and full-timeline
 * Stack & Heap memory allocation graphs as a structured JSON object.
 */
export function buildRuntimeExportBundle(
  trace: RuntimeTracePayload,
  options: RuntimeExportOptions = {},
): RuntimeExportBundle {
  const snapshots = trace.snapshots ?? [];
  if (snapshots.length === 0) {
    throw new Error("Run the program before exporting runtime trace and heap data.");
  }

  const clampedStepIdx = Math.min(
    Math.max(0, options.activeStepIndex ?? snapshots.length - 1),
    snapshots.length - 1,
  );
  const activeSnap = snapshots[clampedStepIdx] ?? null;

  const memoryHeapTimeline: RuntimeMemoryGraphTimelineEntry[] = snapshots.map((snap) => ({
    step: snap.step,
    fnName: snap.fnName,
    line: snap.line,
    op: snap.op.op,
    memory: snap.memory,
    graph: buildMemoryGraphLayout(snap),
  }));

  const sortedBreakpoints = [...new Set(options.breakpoints ?? [])].sort((a, b) => a - b);

  return {
    schema: "abuya.runtime-trace.v1",
    exportedAt: new Date().toISOString(),
    sourceName: options.fileName || "main.aby",
    mode: trace.mode,
    profile: trace.profile,
    activeStepIndex: clampedStepIdx,
    breakpoints: sortedBreakpoints,
    activeMemoryGraph: activeSnap
      ? {
          step: activeSnap.step,
          fnName: activeSnap.fnName,
          line: activeSnap.line,
          layout: buildMemoryGraphLayout(activeSnap),
        }
      : null,
    memoryHeapTimeline,
    executionTrace: {
      totalSnapshots: snapshots.length,
      truncated: Boolean(trace.truncated),
      snapshots,
    },
  };
}

/**
 * Builds a JSON download artifact for the Runtime Inspector execution trace and memory graph.
 */
export function buildRuntimeTraceDownloadArtifact(
  trace: RuntimeTracePayload,
  options: RuntimeExportOptions = {},
): RuntimeExportArtifact {
  const bundle = buildRuntimeExportBundle(trace, options);
  const content = `${JSON.stringify(bundle, null, 2)}\n`;
  const prefix = sanitizeBaseName(options.fileName);
  const filename = `${prefix}-runtime-trace.json`;

  return {
    format: "json",
    filename,
    mimeType: "application/json;charset=utf-8",
    content,
    byteLength: new TextEncoder().encode(content).byteLength,
  };
}

/**
 * Triggers a clean browser file download using Blob + ObjectURL without window.open/alert.
 */
export function triggerRuntimeTraceDownload(artifact: RuntimeExportArtifact): void {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    throw new Error("Browser download API is unavailable in this environment.");
  }
  const blob = new Blob([artifact.content], { type: artifact.mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = artifact.filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

/**
 * Runtime Inspector export utility: downloads the execution trace and memory heap graph as JSON.
 */
export function exportRuntimeTraceAndMemoryGraph(
  trace: RuntimeTracePayload,
  options: RuntimeExportOptions = {},
): RuntimeExportArtifact {
  const artifact = buildRuntimeTraceDownloadArtifact(trace, options);
  triggerRuntimeTraceDownload(artifact);
  return artifact;
}
