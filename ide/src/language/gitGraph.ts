export interface GitCommitSummary {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  dateIso: string;
  refs: string[];
  subject: string;
}

export interface GitCommitFileChange {
  status: string;
  path: string;
  oldPath?: string;
  additions?: number;
  deletions?: number;
}

export interface GitCommitDetail extends GitCommitSummary {
  authorEmail: string;
  body: string;
  files: GitCommitFileChange[];
}

export interface GitGraphRow {
  commit: GitCommitSummary;
  rowIndex: number;
  lane: number;
  colorIndex: number;
  activeLaneCount: number;
}

export interface GitGraphEdge {
  fromRow: number;
  fromLane: number;
  toRow: number;
  toLane: number;
  colorIndex: number;
  isMerge: boolean;
}

export interface GitGraphLayout {
  rows: GitGraphRow[];
  edges: GitGraphEdge[];
  maxLanes: number;
}

/**
 * Parses output from:
 * `git log --all --date-order --format="%H%x1f%P%x1f%an%x1f%aI%x1f%D%x1f%s"`
 */
export function parseGitLogLines(rawOutput: string): GitCommitSummary[] {
  if (!rawOutput.trim()) return [];
  const commits: GitCommitSummary[] = [];

  for (const line of rawOutput.split(/\r?\n/)) {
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

/**
 * Parses output from `git diff-tree --no-commit-id --name-status -r --root <hash>`
 */
export function parseGitDiffTreeLines(rawOutput: string): GitCommitFileChange[] {
  if (!rawOutput.trim()) return [];
  const files: GitCommitFileChange[] = [];

  for (const line of rawOutput.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = line.split("\t");
    if (cols.length < 2) continue;
    const status = cols[0].trim();
    if (status.startsWith("R") && cols.length >= 3) {
      files.push({
        status: "R",
        oldPath: cols[1].trim(),
        path: cols[2].trim(),
      });
    } else {
      files.push({
        status: status[0] || "M",
        path: cols[1].trim(),
      });
    }
  }

  return files;
}

/**
 * Computes topological DAG lanes and parent-child edges for rendering
 * an interactive Git commit history tree.
 */
export function computeCommitGraphLayout(commits: GitCommitSummary[]): GitGraphLayout {
  if (commits.length === 0) {
    return { rows: [], edges: [], maxLanes: 1 };
  }

  const rowIndexByHash = new Map<string, number>();
  commits.forEach((c, idx) => rowIndexByHash.set(c.hash, idx));

  // Each active column holds the commit hash currently expected next in that column
  const activeColumns: Array<string | null> = [];
  const assignedLanes: number[] = [];
  const colorByHash = new Map<string, number>();
  let nextColor = 0;

  const allocColor = (): number => {
    const c = nextColor;
    nextColor = (nextColor + 1) % 6;
    return c;
  };

  let maxLanes = 1;
  const rows: GitGraphRow[] = [];

  for (let i = 0; i < commits.length; i++) {
    const commit = commits[i];
    let lane = activeColumns.indexOf(commit.hash);

    if (lane === -1) {
      // Find first empty slot or append new lane
      const free = activeColumns.indexOf(null);
      if (free !== -1) {
        lane = free;
        activeColumns[lane] = commit.hash;
      } else {
        lane = activeColumns.length;
        activeColumns.push(commit.hash);
      }
      colorByHash.set(commit.hash, allocColor());
    }

    const colorIndex = colorByHash.get(commit.hash) ?? 0;

    // Clear any duplicate columns pointing to this merged commit
    for (let c = 0; c < activeColumns.length; c++) {
      if (c !== lane && activeColumns[c] === commit.hash) {
        activeColumns[c] = null;
      }
    }

    assignedLanes.push(lane);

    // Route parents into lanes
    if (commit.parents.length === 0) {
      activeColumns[lane] = null;
    } else {
      const firstParent = commit.parents[0];
      const existingFirstParentLane = activeColumns.indexOf(firstParent);
      if (existingFirstParentLane !== -1 && existingFirstParentLane !== lane) {
        // Branch already has a lane for firstParent; free current lane
        activeColumns[lane] = null;
      } else {
        activeColumns[lane] = firstParent;
        if (!colorByHash.has(firstParent)) {
          colorByHash.set(firstParent, colorIndex);
        }
      }

      for (let pIdx = 1; pIdx < commit.parents.length; pIdx++) {
        const parentHash = commit.parents[pIdx];
        if (!activeColumns.includes(parentHash)) {
          const free = activeColumns.indexOf(null);
          const pLane = free !== -1 ? free : activeColumns.length;
          if (free !== -1) activeColumns[pLane] = parentHash;
          else activeColumns.push(parentHash);
          if (!colorByHash.has(parentHash)) {
            colorByHash.set(parentHash, allocColor());
          }
        }
      }
    }

    // Trim trailing null slots
    while (activeColumns.length > 0 && activeColumns[activeColumns.length - 1] === null) {
      activeColumns.pop();
    }

    const activeLaneCount = Math.max(lane + 1, activeColumns.length);
    if (activeLaneCount > maxLanes) maxLanes = activeLaneCount;

    rows.push({
      commit,
      rowIndex: i,
      lane,
      colorIndex,
      activeLaneCount,
    });
  }

  const edges: GitGraphEdge[] = [];
  for (let i = 0; i < commits.length; i++) {
    const commit = commits[i];
    const fromLane = assignedLanes[i];
    commit.parents.forEach((parentHash, pIdx) => {
      const parentRow = rowIndexByHash.get(parentHash);
      if (parentRow !== undefined) {
        const toLane = assignedLanes[parentRow];
        edges.push({
          fromRow: i,
          fromLane,
          toRow: parentRow,
          toLane,
          colorIndex: pIdx === 0 ? rows[i].colorIndex : rows[parentRow].colorIndex,
          isMerge: pIdx > 0,
        });
      }
    });
  }

  return { rows, edges, maxLanes };
}
