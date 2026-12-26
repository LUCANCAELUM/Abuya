export interface RawGitCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  date: string;
  message: string;
  refs: string;
}

export interface GitGraphNode {
  commit: RawGitCommit;
  row: number;
  lane: number;
  color: string;
  edges: Array<{ fromRow: number; fromLane: number; toRow: number; toLane: number; color: string }>;
}

const LANE_COLORS = ["#2DD4BF", "#38BDF8", "#A78BFA", "#F59E0B", "#F472B6"];

export function buildGitCommitGraph(commits: RawGitCommit[]): {
  nodes: GitGraphNode[];
  laneCount: number;
} {
  const rowByHash = new Map<string, number>();
  commits.forEach((c, idx) => rowByHash.set(c.hash, idx));

  const laneByHash = new Map<string, number>();
  let nextLane = 0;

  const nodes: GitGraphNode[] = commits.map((commit, row) => {
    let lane = laneByHash.get(commit.hash);
    if (lane === undefined) {
      lane = Math.min(nextLane++, 4);
      laneByHash.set(commit.hash, lane);
    }
    const color = LANE_COLORS[lane % LANE_COLORS.length];

    commit.parents.forEach((parentHash, pIdx) => {
      if (!laneByHash.has(parentHash)) {
        laneByHash.set(parentHash, pIdx === 0 ? lane! : Math.min(nextLane++, 4));
      }
    });

    return {
      commit,
      row,
      lane,
      color,
      edges: [],
    };
  });

  for (const node of nodes) {
    for (const parentHash of node.commit.parents) {
      const targetRow = rowByHash.get(parentHash);
      if (targetRow === undefined) continue;
      const targetLane = nodes[targetRow].lane;
      node.edges.push({
        fromRow: node.row,
        fromLane: node.lane,
        toRow: targetRow,
        toLane: targetLane,
        color: LANE_COLORS[targetLane % LANE_COLORS.length],
      });
    }
  }

  const maxLane = nodes.reduce((acc, n) => Math.max(acc, n.lane), 0);
  return { nodes, laneCount: maxLane + 1 };
}
