export interface RuntimeTelemetrySample {
  id: number;
  runId: string;
  timestampMs: number;
  elapsedMs: number;
  memoryMb: number;
  cpuTimeMs: number;
  cpuPercent: number;
  command: string;
  filePath: string;
  active: boolean;
}

export interface RuntimeRunSummary {
  runId: string;
  command: string;
  filePath: string;
  startedAtMs: number;
  durationMs: number;
  peakMemoryMb: number;
  latestMemoryMb: number;
  totalCpuMs: number;
  peakCpuPercent: number;
  sampleCount: number;
  exitCode: number | null;
  status: "running" | "passed" | "failed";
}

export interface SparklinePoint {
  x: number;
  y: number;
  value: number;
  index: number;
}

export interface SparklineGeometry {
  linePath: string;
  areaPath: string;
  points: SparklinePoint[];
  min: number;
  max: number;
  avg: number;
  latest: number;
}

export interface ProcStatSnapshot {
  utimeMs: number;
  stimeMs: number;
  cpuTimeMs: number;
  memoryMb: number;
}

/**
 * Parses Linux `/proc/<pid>/stat` (and optional `/proc/<pid>/statm`) into CPU ms and RSS MB.
 * Handles process names containing spaces/parentheses cleanly via `lastIndexOf(')')`.
 */
export function parseProcStatSnapshot(
  statContent: string,
  statmContent?: string,
  pageSizeBytes = 4096,
  clkTck = 100,
): ProcStatSnapshot | null {
  if (!statContent) return null;
  const rparen = statContent.lastIndexOf(")");
  if (rparen === -1) return null;
  const rest = statContent.slice(rparen + 1).trim();
  if (!rest) return null;
  const fields = rest.split(/\s+/);
  // After '(comm)', field 0 is state (#3 overall).
  // Index 11 = utime (#14), 12 = stime (#15), 21 = rss (#24).
  if (fields.length <= 21) return null;

  const utimeTicks = Number(fields[11]);
  const stimeTicks = Number(fields[12]);
  let rssPages = Number(fields[21]);

  if (!Number.isFinite(utimeTicks) || !Number.isFinite(stimeTicks)) {
    return null;
  }

  if (statmContent) {
    const statmParts = statmContent.trim().split(/\s+/);
    const statmRss = Number(statmParts[1]);
    if (Number.isFinite(statmRss) && statmRss > 0) {
      rssPages = statmRss;
    }
  }

  if (!Number.isFinite(rssPages) || rssPages < 0) rssPages = 0;

  const tickMs = 1000 / Math.max(1, clkTck);
  const utimeMs = Number((utimeTicks * tickMs).toFixed(2));
  const stimeMs = Number((stimeTicks * tickMs).toFixed(2));
  const cpuTimeMs = Number((utimeMs + stimeMs).toFixed(2));
  const memoryMb = Number(((rssPages * pageSizeBytes) / (1024 * 1024)).toFixed(2));

  return {
    utimeMs,
    stimeMs,
    cpuTimeMs,
    memoryMb,
  };
}

export function appendTelemetrySample(
  history: RuntimeTelemetrySample[],
  sample: RuntimeTelemetrySample,
  maxSamples = 48,
): RuntimeTelemetrySample[] {
  const next = [...history, sample];
  if (next.length <= maxSamples) return next;
  return next.slice(next.length - maxSamples);
}

export function buildSparklineGeometry(
  values: number[],
  width: number,
  height: number,
  padding = 4,
): SparklineGeometry {
  if (values.length === 0 || width <= 0 || height <= 0) {
    return {
      linePath: "",
      areaPath: "",
      points: [],
      min: 0,
      max: 0,
      avg: 0,
      latest: 0,
    };
  }

  const clean = values.map((v) => (Number.isFinite(v) ? v : 0));
  const rawMin = Math.min(...clean);
  const rawMax = Math.max(...clean);
  const sum = clean.reduce((acc, v) => acc + v, 0);
  const avg = Number((sum / clean.length).toFixed(2));
  const latest = clean[clean.length - 1];

  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding * 2);
  const minVal = rawMin === rawMax ? Math.max(0, rawMin * 0.85) : rawMin;
  const maxVal = rawMin === rawMax ? rawMax + Math.max(1, rawMax * 0.15) : rawMax;
  const span = Math.max(1e-6, maxVal - minVal);

  const points: SparklinePoint[] = clean.map((val, idx) => {
    const x =
      clean.length === 1
        ? padding + usableW
        : padding + (idx / (clean.length - 1)) * usableW;
    const norm = (val - minVal) / span;
    const y = padding + usableH - norm * usableH;
    return {
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      value: val,
      index: idx,
    };
  });

  if (points.length === 1) {
    const p = points[0];
    const startX = padding;
    const baselineY = Number((padding + usableH).toFixed(2));
    return {
      linePath: `M ${startX} ${p.y} L ${p.x} ${p.y}`,
      areaPath: `M ${startX} ${baselineY} L ${startX} ${p.y} L ${p.x} ${p.y} L ${p.x} ${baselineY} Z`,
      points,
      min: rawMin,
      max: rawMax,
      avg,
      latest,
    };
  }

  const lineParts = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`);
  const linePath = lineParts.join(" ");
  const baselineY = Number((padding + usableH).toFixed(2));
  const first = points[0];
  const last = points[points.length - 1];
  const areaPath = `M ${first.x} ${baselineY} ${points.map((p) => `L ${p.x} ${p.y}`).join(" ")} L ${last.x} ${baselineY} Z`;

  return {
    linePath,
    areaPath,
    points,
    min: rawMin,
    max: rawMax,
    avg,
    latest,
  };
}

export function computeTelemetryStats(samples: RuntimeTelemetrySample[]): {
  sampleCount: number;
  currentMemoryMb: number;
  peakMemoryMb: number;
  avgMemoryMb: number;
  currentCpuMs: number;
  peakCpuMs: number;
  currentCpuPercent: number;
  peakCpuPercent: number;
} {
  if (samples.length === 0) {
    return {
      sampleCount: 0,
      currentMemoryMb: 0,
      peakMemoryMb: 0,
      avgMemoryMb: 0,
      currentCpuMs: 0,
      peakCpuMs: 0,
      currentCpuPercent: 0,
      peakCpuPercent: 0,
    };
  }

  const mems = samples.map((s) => s.memoryMb);
  const cpus = samples.map((s) => s.cpuTimeMs);
  const cpuPcts = samples.map((s) => s.cpuPercent);
  const last = samples[samples.length - 1];

  return {
    sampleCount: samples.length,
    currentMemoryMb: last.memoryMb,
    peakMemoryMb: Number(Math.max(...mems).toFixed(2)),
    avgMemoryMb: Number((mems.reduce((a, b) => a + b, 0) / mems.length).toFixed(2)),
    currentCpuMs: last.cpuTimeMs,
    peakCpuMs: Number(Math.max(...cpus).toFixed(2)),
    currentCpuPercent: last.cpuPercent,
    peakCpuPercent: Number(Math.max(...cpuPcts).toFixed(1)),
  };
}
