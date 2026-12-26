import React, { useMemo } from "react";
import { Activity, Cpu, HardDrive } from "lucide-react";
import { summarizeTelemetry, type TelemetrySamplePoint } from "../language/runtimeTelemetry";

interface RuntimeMonitorPanelProps {
  samples: TelemetrySamplePoint[];
  running?: boolean;
}

function buildSparklinePath(values: number[], width: number, height: number, minMax?: [number, number]): string {
  if (values.length === 0) return "";
  const min = minMax ? minMax[0] : Math.min(...values);
  const max = minMax ? minMax[1] : Math.max(...values, min + 1);
  const span = Math.max(0.001, max - min);
  return values
    .map((v, idx) => {
      const x = values.length === 1 ? width : (idx / (values.length - 1)) * width;
      const y = height - ((v - min) / span) * (height - 6) - 3;
      return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export const RuntimeMonitorPanel: React.FC<RuntimeMonitorPanelProps> = ({ samples, running = false }) => {
  const summary = useMemo(() => summarizeTelemetry(samples), [samples]);

  const cpuValues = useMemo(() => samples.map((s) => s.cpuPercent), [samples]);
  const rssValues = useMemo(() => samples.map((s) => s.rssMb), [samples]);

  const cpuPath = useMemo(() => buildSparklinePath(cpuValues, 260, 56, [0, Math.max(100, summary.peakCpuPercent)]), [cpuValues, summary.peakCpuPercent]);
  const rssPath = useMemo(() => buildSparklinePath(rssValues, 260, 56, [0, Math.max(32, summary.peakRssMb * 1.15)]), [rssValues, summary.peakRssMb]);

  return (
    <div data-testid="runtime-monitor-panel" className="flex h-full flex-col gap-2 overflow-auto p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-mono text-[11px] text-slate-300">
          <Activity size={13} className={running ? "animate-pulse text-[#2DD4BF]" : "text-[#2DD4BF]"} />
          <span>Process Resource Telemetry</span>
          {running && <span className="text-[#2DD4BF]">(sampling live)</span>}
        </div>
        <div className="flex items-center gap-4 font-mono text-[11px] tabular-nums text-slate-400">
          <span>Samples: <strong className="text-slate-200">{summary.sampleCount}</strong></span>
          <span>Elapsed: <strong className="text-slate-200">{summary.durationMs} ms</strong></span>
        </div>
      </div>

      {samples.length === 0 ? (
        <div className="flex flex-1 items-center justify-center rounded border border-dashed border-[#1F242D] bg-[#0A0D12] p-4 font-mono text-xs text-slate-500">
          Run `Ring (Run)` to capture real-time CPU% and RSS MB memory telemetry from the process monitor.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded border border-[#1F242D] bg-[#0A0D12] p-2.5">
            <div className="mb-1 flex items-center justify-between font-mono text-[11px]">
              <span className="flex items-center gap-1.5 text-sky-300">
                <Cpu size={12} />
                <span>CPU Utilization</span>
              </span>
              <span className="tabular-nums text-slate-200">
                {summary.latestCpuPercent}% <span className="text-slate-500">(peak {summary.peakCpuPercent}%)</span>
              </span>
            </div>
            <svg viewBox="0 0 260 56" className="h-14 w-full overflow-visible">
              <path d={cpuPath} fill="none" stroke="#38BDF8" strokeWidth="1.75" />
            </svg>
          </div>

          <div className="rounded border border-[#1F242D] bg-[#0A0D12] p-2.5">
            <div className="mb-1 flex items-center justify-between font-mono text-[11px]">
              <span className="flex items-center gap-1.5 text-[#2DD4BF]">
                <HardDrive size={12} />
                <span>RSS Memory (MB)</span>
              </span>
              <span className="tabular-nums text-slate-200">
                {summary.latestRssMb} MB <span className="text-slate-500">(peak {summary.peakRssMb} MB)</span>
              </span>
            </div>
            <svg viewBox="0 0 260 56" className="h-14 w-full overflow-visible">
              <path d={rssPath} fill="none" stroke="#2DD4BF" strokeWidth="1.75" />
            </svg>
          </div>
        </div>
      )}
    </div>
  );
};
