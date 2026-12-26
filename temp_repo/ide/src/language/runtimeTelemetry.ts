export interface TelemetrySamplePoint {
  timestampMs: number;
  elapsedMs: number;
  cpuPercent: number;
  rssBytes: number;
  rssMb: number;
  processCount: number;
}

export interface TelemetrySummary {
  sampleCount: number;
  latestCpuPercent: number;
  peakCpuPercent: number;
  avgCpuPercent: number;
  latestRssMb: number;
  peakRssMb: number;
  durationMs: number;
}

export function summarizeTelemetry(samples: TelemetrySamplePoint[]): TelemetrySummary {
  if (samples.length === 0) {
    return {
      sampleCount: 0,
      latestCpuPercent: 0,
      peakCpuPercent: 0,
      avgCpuPercent: 0,
      latestRssMb: 0,
      peakRssMb: 0,
      durationMs: 0,
    };
  }
  let peakCpu = 0;
  let sumCpu = 0;
  let peakRss = 0;
  for (const s of samples) {
    if (s.cpuPercent > peakCpu) peakCpu = s.cpuPercent;
    if (s.rssMb > peakRss) peakRss = s.rssMb;
    sumCpu += s.cpuPercent;
  }
  const latest = samples[samples.length - 1];
  return {
    sampleCount: samples.length,
    latestCpuPercent: latest.cpuPercent,
    peakCpuPercent: Number(peakCpu.toFixed(1)),
    avgCpuPercent: Number((sumCpu / samples.length).toFixed(1)),
    latestRssMb: latest.rssMb,
    peakRssMb: Number(peakRss.toFixed(2)),
    durationMs: latest.elapsedMs,
  };
}
