import { execFileSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface TelemetrySample {
  timestampMs: number;
  elapsedMs: number;
  cpuPercent: number;
  rssBytes: number;
  rssMb: number;
  processCount: number;
}

export interface ProcessTreeSnapshot {
  pid: number;
  rssBytes: number;
  utimeTicks: number;
  stimeTicks: number;
  processCount: number;
}

function readProcStatTicks(pid: number): { utime: number; stime: number; rssPages: number } | null {
  try {
    const raw = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
    const rparen = raw.lastIndexOf(")");
    if (rparen === -1) return null;
    const fields = raw.slice(rparen + 2).trim().split(/\s+/);
    // Field indices after comm + state: utime is index 11, stime is index 12, rss is index 21
    const utime = Number(fields[11] || 0);
    const stime = Number(fields[12] || 0);
    const rssPages = Number(fields[21] || 0);
    return { utime, stime, rssPages };
  } catch {
    return null;
  }
}

function readProcStatusRssBytes(pid: number): number | null {
  try {
    const raw = fs.readFileSync(`/proc/${pid}/status`, "utf8");
    const match = /^VmRSS:\s+(\d+)\s+kB/m.exec(raw);
    if (!match) return null;
    return Number(match[1]) * 1024;
  } catch {
    return null;
  }
}

function listChildPidsFromProc(pid: number): number[] {
  const children: number[] = [];
  try {
    const taskDir = `/proc/${pid}/task`;
    const tids = fs.readdirSync(taskDir);
    for (const tid of tids) {
      try {
        const raw = fs.readFileSync(path.join(taskDir, tid, "children"), "utf8").trim();
        if (!raw) continue;
        for (const tok of raw.split(/\s+/)) {
          const cid = Number(tok);
          if (Number.isFinite(cid) && cid > 0) children.push(cid);
        }
      } catch {
        // thread may have exited
      }
    }
  } catch {
    // /proc may be unavailable on non-Linux hosts
  }
  return children;
}

export function collectProcessTreeMetrics(rootPid: number): ProcessTreeSnapshot | null {
  if (!fs.existsSync(`/proc/${rootPid}`)) {
    try {
      const out = execFileSync("ps", ["-o", "rss=,%cpu=", "-p", String(rootPid)], {
        encoding: "utf8",
        timeout: 400,
      }).trim();
      if (!out) return null;
      const [rssKbStr] = out.split(/\s+/);
      return {
        pid: rootPid,
        rssBytes: Number(rssKbStr || 0) * 1024,
        utimeTicks: 0,
        stimeTicks: 0,
        processCount: 1,
      };
    } catch {
      return null;
    }
  }

  const visited = new Set<number>();
  const queue = [rootPid];
  let totalRss = 0;
  let totalUtime = 0;
  let totalStime = 0;
  let procCount = 0;

  while (queue.length > 0) {
    const pid = queue.shift()!;
    if (visited.has(pid)) continue;
    visited.add(pid);

    const stat = readProcStatTicks(pid);
    if (!stat) continue;
    procCount += 1;
    totalUtime += stat.utime;
    totalStime += stat.stime;
    const statusRss = readProcStatusRssBytes(pid);
    totalRss += statusRss !== null ? statusRss : stat.rssPages * 4096;

    for (const childPid of listChildPidsFromProc(pid)) {
      if (!visited.has(childPid)) queue.push(childPid);
    }
  }

  if (procCount === 0) return null;
  return {
    pid: rootPid,
    rssBytes: totalRss,
    utimeTicks: totalUtime,
    stimeTicks: totalStime,
    processCount: procCount,
  };
}

/**
 * Monitors a running ChildProcess tree and emits telemetry samples, filtering
 * artificial < 2 MB exit/teardown dips so charts remain accurate.
 */
export function startProcessMonitor(
  child: ChildProcess,
  onSample: (sample: TelemetrySample) => void,
  intervalMs = 60,
): { stop: () => TelemetrySample[] } {
  const startMs = Date.now();
  const samples: TelemetrySample[] = [];
  const cpuCount = Math.max(1, os.cpus().length);
  const clkTck = 100; // POSIX standard USER_HZ on Linux
  let prevTotalTicks: number | null = null;
  let prevTimeMs = startMs;
  let peakRssBytes = 0;
  let stopped = false;

  const sampleOnce = () => {
    if (stopped || !child.pid) return;
    const snap = collectProcessTreeMetrics(child.pid);
    if (!snap) return;

    // Ignore final teardown dip below 2 MB once process has previously initialized heap
    if (peakRssBytes >= 4 * 1024 * 1024 && snap.rssBytes < 2 * 1024 * 1024) {
      return;
    }
    if (snap.rssBytes > peakRssBytes) {
      peakRssBytes = snap.rssBytes;
    }

    const now = Date.now();
    const dtSec = Math.max(0.01, (now - prevTimeMs) / 1000);
    const totalTicks = snap.utimeTicks + snap.stimeTicks;
    let cpuPercent = 0;
    if (prevTotalTicks !== null) {
      const dTicks = Math.max(0, totalTicks - prevTotalTicks);
      const cpuSec = dTicks / clkTck;
      cpuPercent = Math.min(100 * cpuCount, Math.max(0, (cpuSec / dtSec) * 100));
    } else {
      const elapsedSec = Math.max(0.02, (now - startMs) / 1000);
      cpuPercent = Math.min(100 * cpuCount, Math.max(0, ((totalTicks / clkTck) / elapsedSec) * 100));
    }
    prevTotalTicks = totalTicks;
    prevTimeMs = now;

    const sample: TelemetrySample = {
      timestampMs: now,
      elapsedMs: now - startMs,
      cpuPercent: Number(cpuPercent.toFixed(1)),
      rssBytes: snap.rssBytes,
      rssMb: Number((snap.rssBytes / (1024 * 1024)).toFixed(2)),
      processCount: snap.processCount,
    };
    samples.push(sample);
    onSample(sample);
  };

  sampleOnce();
  const timer = setInterval(sampleOnce, intervalMs);

  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
      return samples;
    },
  };
}
