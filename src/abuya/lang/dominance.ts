import type { AbuyaSsaBlock, AbuyaSsaFunction, AbuyaSsaInstruction, AbuyaSsaPhi } from "./ssa.js";

export interface DominanceInfo {
  blocks: string[];
  entry: string;
  rpo: string[];
  rpoIndex: Map<string, number>;
  idom: Map<string, string | null>;
  domTree: Map<string, string[]>;
  domDepth: Map<string, number>;
  dominates: (a: string, b: string) => boolean;
  strictlyDominates: (a: string, b: string) => boolean;
  dominanceFrontier: Map<string, Set<string>>;
  iteratedDominanceFrontier: (defBlocks: Iterable<string>) => Set<string>;
}

export interface CfgNodeLike {
  id: string;
  preds: string[];
  succs: string[];
}

/**
 * Computes exact dominance and dominance frontiers using the Cooper-Harvey-Kennedy algorithm.
 * Operates on arbitrary control-flow graphs (reducible or irreducible).
 */
export function computeCfgDominance(nodes: CfgNodeLike[], entryId?: string): DominanceInfo {
  const nodeMap = new Map<string, CfgNodeLike>();
  for (const n of nodes) nodeMap.set(n.id, n);

  const entry = entryId ?? (nodes[0] ? nodes[0].id : "");
  if (!entry || !nodeMap.has(entry)) {
    const emptySet = new Set<string>();
    return {
      blocks: [],
      entry: "",
      rpo: [],
      rpoIndex: new Map(),
      idom: new Map(),
      domTree: new Map(),
      domDepth: new Map(),
      dominates: () => false,
      strictlyDominates: () => false,
      dominanceFrontier: new Map(),
      iteratedDominanceFrontier: () => emptySet,
    };
  }

  // 1. Compute reachable blocks and Reverse Post-Order (RPO)
  const visited = new Set<string>();
  const postOrder: string[] = [];

  function dfs(u: string) {
    visited.add(u);
    const n = nodeMap.get(u);
    if (n) {
      for (const succ of n.succs) {
        if (nodeMap.has(succ) && !visited.has(succ)) {
          dfs(succ);
        }
      }
    }
    postOrder.push(u);
  }

  dfs(entry);
  const rpo = [...postOrder].reverse();
  const rpoIndex = new Map<string, number>();
  rpo.forEach((id, idx) => rpoIndex.set(id, idx));

  const predMap = new Map<string, string[]>();
  for (const id of rpo) {
    const rawPreds = nodeMap.get(id)?.preds ?? [];
    // Only consider reachable predecessors that belong to the RPO traversal
    predMap.set(
      id,
      rawPreds.filter((p) => rpoIndex.has(p)),
    );
  }

  // 2. Cooper-Harvey-Kennedy immediate dominator (idom) computation
  const idom = new Map<string, string | null>();
  idom.set(entry, entry);
  for (let i = 1; i < rpo.length; i++) {
    idom.set(rpo[i], null);
  }

  function intersect(b1: string, b2: string): string {
    let finger1 = b1;
    let finger2 = b2;
    const visitedFingers = new Set<string>();
    while (finger1 !== finger2) {
      const key = `${finger1}:${finger2}`;
      if (visitedFingers.has(key)) break;
      visitedFingers.add(key);

      while ((rpoIndex.get(finger1) ?? 0) > (rpoIndex.get(finger2) ?? 0)) {
        const next = idom.get(finger1);
        if (!next || next === finger1) break;
        finger1 = next;
      }
      while ((rpoIndex.get(finger2) ?? 0) > (rpoIndex.get(finger1) ?? 0)) {
        const next = idom.get(finger2);
        if (!next || next === finger2) break;
        finger2 = next;
      }
    }
    return finger1;
  }

  let changed = true;
  let iterations = 0;
  const maxIterations = Math.max(100, rpo.length * 4);

  while (changed && iterations++ < maxIterations) {
    changed = false;
    for (let i = 1; i < rpo.length; i++) {
      const b = rpo[i];
      const preds = predMap.get(b) ?? [];
      const validPreds = preds.filter((p) => idom.get(p) !== null);
      if (validPreds.length === 0) continue;

      let newIdom = validPreds[0];
      for (let j = 1; j < validPreds.length; j++) {
        newIdom = intersect(validPreds[j], newIdom);
      }

      if (idom.get(b) !== newIdom) {
        idom.set(b, newIdom);
        changed = true;
      }
    }
  }

  // Root entry has no strict dominator
  idom.set(entry, null);

  // 3. Dominator Tree (domTree) and Dominator Depths (domDepth)
  const domTree = new Map<string, string[]>();
  for (const b of rpo) domTree.set(b, []);

  for (const b of rpo) {
    const parent = idom.get(b);
    if (parent && domTree.has(parent)) {
      domTree.get(parent)!.push(b);
    }
  }

  const domDepth = new Map<string, number>();
  function computeDepth(u: string, d: number) {
    domDepth.set(u, d);
    for (const ch of domTree.get(u) ?? []) {
      computeDepth(ch, d + 1);
    }
  }
  computeDepth(entry, 0);

  // 4. Dominates predicates
  function dominates(a: string, b: string): boolean {
    if (a === b) return true;
    let cur = idom.get(b);
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      if (cur === a) return true;
      seen.add(cur);
      cur = idom.get(cur);
    }
    return false;
  }

  function strictlyDominates(a: string, b: string): boolean {
    return a !== b && dominates(a, b);
  }

  // 5. Dominance Frontier (DF)
  const dominanceFrontier = new Map<string, Set<string>>();
  for (const b of rpo) dominanceFrontier.set(b, new Set<string>());

  for (const b of rpo) {
    const preds = predMap.get(b) ?? [];
    if (preds.length >= 2) {
      const bIdom = idom.get(b);
      for (const p of preds) {
        let runner: string | null = p;
        const seen = new Set<string>();
        while (runner && runner !== bIdom && !seen.has(runner)) {
          seen.add(runner);
          dominanceFrontier.get(runner)?.add(b);
          runner = idom.get(runner) ?? null;
        }
      }
    }
  }

  // 6. Iterated Dominance Frontier (IDF)
  function iteratedDominanceFrontier(defBlocks: Iterable<string>): Set<string> {
    const result = new Set<string>();
    const worklist: string[] = [];
    const inWorklist = new Set<string>();

    for (const b of defBlocks) {
      if (rpoIndex.has(b) && !inWorklist.has(b)) {
        worklist.push(b);
        inWorklist.add(b);
      }
    }

    while (worklist.length > 0) {
      const node = worklist.shift()!;
      const frontier = dominanceFrontier.get(node) ?? new Set<string>();
      for (const f of frontier) {
        if (!result.has(f)) {
          result.add(f);
          if (!inWorklist.has(f)) {
            inWorklist.add(f);
            worklist.push(f);
          }
        }
      }
    }

    return result;
  }

  return {
    blocks: rpo,
    entry,
    rpo,
    rpoIndex,
    idom,
    domTree,
    domDepth,
    dominates,
    strictlyDominates,
    dominanceFrontier,
    iteratedDominanceFrontier,
  };
}

/**
 * Computes DominanceInfo directly from AbuyaSsaBlock list.
 */
export function computeDominance(blocks: AbuyaSsaBlock[], entryLabel?: string): DominanceInfo {
  const nodes: CfgNodeLike[] = blocks.map((b) => ({
    id: b.label,
    preds: b.preds,
    succs: b.succs,
  }));
  return computeCfgDominance(nodes, entryLabel ?? blocks[0]?.label);
}

/**
 * Places candidate phi nodes into an AbuyaSsaFunction using Iterated Dominance Frontier (IDF).
 * For each variable, its definition blocks are mapped, IDF is computed, and phi nodes are placed.
 */
export function insertPhiNodesUsingDF(
  fn: AbuyaSsaFunction,
  varDefs: Map<string, Set<string>>,
): { insertedPhis: number; phiPlacements: Map<string, string[]> } {
  const dom = computeDominance(fn.blocks);
  const blockMap = new Map(fn.blocks.map((b) => [b.label, b]));
  let insertedPhis = 0;
  const phiPlacements = new Map<string, string[]>();

  for (const [v, defBlocks] of varDefs.entries()) {
    const idf = dom.iteratedDominanceFrontier(defBlocks);
    phiPlacements.set(v, Array.from(idf).sort());

    for (const blockLabel of idf) {
      const b = blockMap.get(blockLabel);
      if (!b) continue;

      const alreadyHasPhi = b.phis.some((p) => p.variable === v);
      if (!alreadyHasPhi) {
        const phi: AbuyaSsaPhi = {
          dest: `%${v}.phi.${blockLabel}`,
          variable: v,
          incoming: b.preds.map((pred) => ({ block: pred, value: `%${v}.pre` })),
        };
        b.phis.push(phi);
        insertedPhis += 1;
      }
    }
  }

  return { insertedPhis, phiPlacements };
}
