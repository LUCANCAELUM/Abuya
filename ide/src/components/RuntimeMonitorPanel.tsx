import React, { useMemo, useState } from "react";
import { Play, Trash2, Activity } from "lucide-react";
import {
  buildSparklineGeometry,
  computeTelemetryStats,
  type RuntimeRunSummary,
  type RuntimeTelemetrySample,
} from "../language/runtimeTelemetry";

interface RuntimeMonitorPanelProps {
  samples: RuntimeTelemetrySample[];
  runs: RuntimeRunSummary[];
  isRunningRing: boolean;
  onRunRing?: () => void;
  onClear?: () => void;
}

interface SparklineCardProps {
  title: string;
  unit: string;
  primaryValue: string;
  secondaryMeta: string;
  values: number[];
  strokeColor: string;
  gradientId: string;
  testId: string;
  samples: RuntimeTelemetrySample[];
}

const SparklineChart: React.FC<SparklineCardProps> = ({
  title,
  unit,
  primaryValue,
  secondaryMeta,
  values,
  strokeColor,
  gradientId,
  testId,
  samples,
}) => {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const width = 320;
  const height = 84;
  const geom = useMemo(() => buildSparklineGeometry(values, width, height, 6), [values]);

  const activePoint =
    hoverIndex !== null && geom.points[hoverIndex]
      ? geom.points[hoverIndex]
      : geom.points[geom.points.length - 1] ?? null;

  const activeSample =
    hoverIndex !== null && samples[hoverIndex]
      ? samples[hoverIndex]
      : samples[samples.length - 1] ?? null;

  const displayVal = activePoint ? `${activePoint.value.toFixed(1)} ${unit}` : primaryValue;

  return (
    <div
      className="flex-1 min-w-[220px] flex flex-col px-3 py-2 border-r last:border-r-0"
      style={{ borderColor: "var(--border-hairline)" }}
      data-testid={testId}
    >
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="text-[11.5px] font-medium text-[var(--text-primary)] whitespace-nowrap">
            {title}
          </span>
          <span
            className="font-mono-code tabular-nums text-[12.5px] font-semibold whitespace-nowrap"
            style={{ color: strokeColor }}
          >
            {displayVal}
          </span>
        </div>
        <span className="font-mono-code tabular-nums text-[10.5px] text-[var(--text-muted)] truncate">
          {activeSample ? `t+${activeSample.elapsedMs}ms · ${secondaryMeta}` : secondaryMeta}
        </span>
      </div>

      <div className="flex-1 min-h-0 relative flex items-center">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="w-full h-[84px] overflow-visible"
          role="img"
          aria-label={`${title} sparkline chart`}
          onMouseLeave={() => setHoverIndex(null)}
          onMouseMove={(e) => {
            if (geom.points.length === 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            const idx = Math.round(relX * (geom.points.length - 1));
            setHoverIndex(idx);
          }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Subtle reference grid lines */}
          <line x1="6" y1="6" x2={width - 6} y2="6" stroke="var(--border-hairline)" strokeDasharray="2 3" />
          <line
            x1="6"
            y1={height / 2}
            x2={width - 6}
            y2={height / 2}
            stroke="var(--border-hairline)"
            strokeDasharray="2 3"
          />
          <line
            x1="6"
            y1={height - 6}
            x2={width - 6}
            y2={height - 6}
            stroke="var(--border-hairline)"
          />

          {geom.areaPath && <path d={geom.areaPath} fill={`url(#${gradientId})`} />}
          {geom.linePath && (
            <path
              d={geom.linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="1.75"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {activePoint && (
            <>
              <line
                x1={activePoint.x}
                y1="6"
                x2={activePoint.x}
                y2={height - 6}
                stroke={strokeColor}
                strokeOpacity="0.35"
                strokeDasharray="2 2"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="3.25"
                fill="var(--bg-surface-1)"
                stroke={strokeColor}
                strokeWidth="2"
              />
            </>
          )}
        </svg>
      </div>

      <div className="flex items-center justify-between text-[10px] font-mono-code tabular-nums text-[var(--text-muted)] mt-1">
        <span>min {geom.min.toFixed(1)} {unit}</span>
        <span>avg {geom.avg.toFixed(1)} {unit}</span>
        <span>peak {geom.max.toFixed(1)} {unit}</span>
      </div>
    </div>
  );
};

export const RuntimeMonitorPanel: React.FC<RuntimeMonitorPanelProps> = ({
  samples,
  runs,
  isRunningRing,
  onRunRing,
  onClear,
}) => {
  const stats = useMemo(() => computeTelemetryStats(samples), [samples]);
  const memorySeries = useMemo(() => samples.map((s) => s.memoryMb), [samples]);
  const cpuTimeSeries = useMemo(() => samples.map((s) => s.cpuTimeMs), [samples]);

  if (samples.length === 0 && runs.length === 0 && !isRunningRing) {
    return (
      <div
        className="h-full flex items-center justify-between px-5 py-3 gap-4"
        data-testid="runtime-monitor-empty"
      >
        <div className="space-y-1 max-w-xl">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
            <Activity className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span>Abuya Runtime Memory & CPU Monitor</span>
          </div>
          <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
            Execute an Abuya program with <span className="font-mono-code text-[var(--text-primary)]">abuya ring</span> to stream real-time process RSS memory and user/system CPU time into live sparkline charts.
          </p>
        </div>
        {onRunRing && (
          <button
            type="button"
            onClick={onRunRing}
            data-testid="runtime-monitor-run-btn"
            className="px-3 py-1.5 rounded text-xs font-medium text-white flex items-center gap-1.5 shrink-0 cursor-pointer transition-opacity hover:opacity-90 whitespace-nowrap"
            style={{ backgroundColor: "var(--accent-primary)" }}
          >
            <Play className="w-3 h-3" />
            <span>Run Active File (ring)</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col min-h-0" data-testid="runtime-monitor-panel">
      {/* Top KPI & Controls Bar */}
      <div
        className="px-3 py-1 border-b flex items-center justify-between gap-3 text-[11px] shrink-0"
        style={{ borderColor: "var(--border-hairline)", backgroundColor: "var(--bg-surface-2)" }}
      >
        <div className="flex items-center gap-3 min-w-0 font-mono-code tabular-nums text-[var(--text-secondary)]">
          <span className="flex items-center gap-1.5 text-[var(--text-primary)] font-medium">
            {isRunningRing && (
              <span
                className="w-1.5 h-1.5 rounded-full animate-pulse"
                style={{ backgroundColor: "var(--status-ok)" }}
                aria-label="Runtime sampling active"
              />
            )}
            <span>{isRunningRing ? "Sampling ring…" : "Telemetry Ready"}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span>Mem {stats.currentMemoryMb.toFixed(1)} MB</span>
          <span aria-hidden="true">·</span>
          <span>Peak {stats.peakMemoryMb.toFixed(1)} MB</span>
          <span aria-hidden="true">·</span>
          <span>CPU {stats.currentCpuMs.toFixed(1)} ms</span>
          <span aria-hidden="true">·</span>
          <span>Peak Load {stats.peakCpuPercent.toFixed(1)}%</span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="hidden sm:inline text-[var(--text-muted)]">{stats.sampleCount} samples</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onRunRing && (
            <button
              type="button"
              onClick={onRunRing}
              disabled={isRunningRing}
              data-testid="runtime-monitor-run-btn"
              className="px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 border cursor-pointer disabled:opacity-45 hover:bg-[var(--bg-surface-3)] whitespace-nowrap"
              style={{
                borderColor: "var(--border-hairline)",
                color: "var(--accent-primary)",
              }}
            >
              <Play className="w-2.5 h-2.5" />
              <span>Run ring</span>
            </button>
          )}
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              data-testid="runtime-monitor-clear-btn"
              className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              title="Clear Telemetry History"
              aria-label="Clear Telemetry History"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Sparklines + Recent Runs Split */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <SparklineChart
          title="Memory Usage (RSS)"
          unit="MB"
          primaryValue={`${stats.currentMemoryMb.toFixed(1)} MB`}
          secondaryMeta={`avg ${stats.avgMemoryMb.toFixed(1)} MB`}
          values={memorySeries}
          strokeColor="#14B8A6"
          gradientId="abuya-mem-spark-grad"
          testId="sparkline-memory"
          samples={samples}
        />

        <SparklineChart
          title="CPU Time (User + Sys)"
          unit="ms"
          primaryValue={`${stats.currentCpuMs.toFixed(1)} ms`}
          secondaryMeta={`peak ${stats.peakCpuPercent.toFixed(0)}%`}
          values={cpuTimeSeries}
          strokeColor="#60A5FA"
          gradientId="abuya-cpu-spark-grad"
          testId="sparkline-cpu"
          samples={samples}
        />

        {/* Compact Recent ring Executions */}
        <div
          className="w-[290px] shrink-0 hidden lg:flex flex-col border-l overflow-y-auto"
          style={{ borderColor: "var(--border-hairline)" }}
          data-testid="runtime-runs-list"
        >
          <div
            className="px-2.5 py-1 border-b text-[10.5px] font-medium text-[var(--text-muted)]"
            style={{ borderColor: "var(--border-hairline)" }}
          >
            Recent ring Executions
          </div>
          {runs.length === 0 ? (
            <div className="p-2.5 text-[11px] text-[var(--text-muted)]">No completed runs yet.</div>
          ) : (
            <div className="divide-y" style={{ borderColor: "var(--border-hairline)" }}>
              {runs.slice(0, 6).map((r) => (
                <div
                  key={r.runId}
                  className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px] font-mono-code tabular-nums"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[var(--text-primary)]">
                      {r.filePath.split("/").pop() || r.filePath}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {r.durationMs}ms wall · {r.sampleCount} pts
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[var(--text-secondary)]">
                      {r.peakMemoryMb.toFixed(1)} MB · {r.totalCpuMs.toFixed(0)} ms
                    </div>
                    <div
                      style={{
                        color:
                          r.status === "running"
                            ? "var(--accent-primary)"
                            : r.status === "passed"
                              ? "var(--status-ok)"
                              : "var(--status-error)",
                      }}
                    >
                      {r.status === "running" ? "running" : `exit ${r.exitCode ?? 0}`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
