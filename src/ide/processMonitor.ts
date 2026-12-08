import fs from "node:fs";
import path from "node:path";

export interface ProcessSample {
  utimeMs: number;
  stimeMs: number;
  cpuTimeMs: number;
  memoryMb: number;
}

export function parseLinuxProcStat(
  statContent: string,
  statmContent?: string,
  pageSizeBytes = 4096,
  clkTck = 100,
): ProcessSample | null {
  if (!statContent) return null;
  const rparen = statContent.lastIndexOf(")");
  if (rparen === -1) return null;
  const rest = statContent.slice(rparen + 1).trim();
  if (!rest) return null;
  const fields = rest.split(/\s+/);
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

  return { utimeMs, stimeMs, cpuTimeMs, memoryMb };
}

export function aggregateProcessSamples(samples: Array<ProcessSample | null | undefined>): ProcessSample | null {
  let utimeMs = 0;
  let stimeMs = 0;
  let memoryMb = 0;
  let count = 0;
  for (const s of samples) {
    if (!s) continue;
    utimeMs += s.utimeMs;
    stimeMs += s.stimeMs;
    memoryMb += s.memoryMb;
    count += 1;
  }
  if (count === 0) return null;
  const cpuTimeMs = Number((utimeMs + stimeMs).toFixed(2));
  return {
    utimeMs: Number(utimeMs.toFixed(2)),
    stimeMs: Number(stimeMs.toFixed(2)),
    cpuTimeMs,
    memoryMb: Number(memoryMb.toFixed(2)),
  };
}

export function collectDescendantPids(rootPid: number, maxNodes = 64): number[] {
  const seen = new Set<number>([rootPid]);
  const queue: number[] = [rootPid];
  while (queue.length > 0 && seen.size < maxNodes) {
    const pid = queue.shift()!;
    const taskDir = `/proc/${pid}/task`;
    let tids: string[] = [];
    try {
      tids = fs.readdirSync(taskDir);
    } catch {
      continue;
    }
    for (const tid of tids) {
      try {
        const childrenRaw = fs.readFileSync(`${taskDir}/${tid}/children`, "utf-8").trim();
        if (!childrenRaw) continue;
        for (const tok of childrenRaw.split(/\s+/)) {
          const childPid = Number(tok);
          if (Number.isInteger(childPid) && childPid > 0 && !seen.has(childPid)) {
            seen.add(childPid);
            queue.push(childPid);
            if (seen.size >= maxNodes) break;
          }
        }
      } catch {
        // Task may have exited between readdir and readFile
      }
    }
  }
  return Array.from(seen);
}

export function sampleProcessStats(pid: number | undefined): ProcessSample | null {
  if (!pid || pid <= 0) return null;
  try {
    const statPath = `/proc/${pid}/stat`;
    if (!fs.existsSync(statPath)) return null;
    const statContent = fs.readFileSync(statPath, "utf-8");
    const statmPath = `/proc/${pid}/statm`;
    const statmContent = fs.existsSync(statmPath) ? fs.readFileSync(statmPath, "utf-8") : undefined;
    return parseLinuxProcStat(statContent, statmContent);
  } catch {
    return null;
  }
}

export function sampleProcessTreeStats(rootPid: number | undefined): ProcessSample | null {
  if (!rootPid || rootPid <= 0) return null;
  const pids = collectDescendantPids(rootPid);
  const samples = pids.map((p) => sampleProcessStats(p));
  return aggregateProcessSamples(samples);
}

export function ensureDefaultGitIgnore(rootDir: string): void {
  const gitIgnorePath = path.join(rootDir, ".gitignore");
  if (fs.existsSync(gitIgnorePath)) return;
  const defaults = [
    "node_modules/",
    "dist/",
    "dist-electron/",
    ".playwright-cli/",
    "target/",
    "release/",
    ".abuya-ide/",
  ].join("\n") + "\n";
  fs.writeFileSync(gitIgnorePath, defaults, "utf-8");
}

export interface ParsedBackendGitCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  dateIso: string;
  refs: string[];
  subject: string;
}

export function parseBackendGitLog(raw: string): ParsedBackendGitCommit[] {
  if (!raw.trim()) return [];
  const commits: ParsedBackendGitCommit[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split("\x1f");
    if (parts.length < 6) continue;
    const hash = parts[0].trim();
    if (!/^[0-9a-f]{4,40}$/i.test(hash)) continue;
    const parents = parts[1].trim() ? parts[1].trim().split(/\s+/).filter(Boolean) : [];
    const author = parts[2].trim() || "Unknown";
    const dateIso = parts[3].trim();
    const rawRefs = parts[4].trim();
    const refs = rawRefs
      ? rawRefs
          .split(",")
          .map((r) => r.trim())
          .filter(Boolean)
      : [];
    const subject = parts.slice(5).join("\x1f").trim() || "(no commit message)";
    commits.push({
      hash,
      shortHash: hash.slice(0, 7),
      parents,
      author,
      dateIso,
      refs,
      subject,
    });
  }
  return commits;
}

export function parseBackendDiffTree(
  nameStatusOut: string,
  numstatOut = "",
): Array<{ status: string; path: string; oldPath?: string; additions?: number; deletions?: number }> {
  const statsByPath = new Map<string, { additions: number; deletions: number }>();
  for (const line of numstatOut.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = line.split("\t");
    if (cols.length < 3) continue;
    const add = Number(cols[0]);
    const del = Number(cols[1]);
    const filePath = cols[cols.length - 1].trim();
    if (filePath && Number.isFinite(add) && Number.isFinite(del)) {
      statsByPath.set(filePath, { additions: add, deletions: del });
    }
  }

  const out: Array<{ status: string; path: string; oldPath?: string; additions?: number; deletions?: number }> = [];
  for (const line of nameStatusOut.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = line.split("\t");
    if (cols.length < 2) continue;
    const rawStatus = cols[0].trim();
    if (rawStatus.startsWith("R") && cols.length >= 3) {
      const targetPath = cols[2].trim();
      const num = statsByPath.get(targetPath);
      out.push({
        status: "R",
        oldPath: cols[1].trim(),
        path: targetPath,
        ...(num ?? {}),
      });
    } else {
      const targetPath = cols[1].trim();
      const num = statsByPath.get(targetPath);
      out.push({
        status: rawStatus[0] || "M",
        path: targetPath,
        ...(num ?? {}),
      });
    }
  }
  return out;
}
