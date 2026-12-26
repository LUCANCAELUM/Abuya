export interface RuntimeVariableSnapshot {
  name: string;
  register: string;
  kind: string;
  value: string;
  ownership: "owned" | "borrow-shared" | "borrow-mut" | "value";
  bytes: number;
  handleId?: number;
  scopeDepth: number;
  isParam: boolean;
}

export interface RuntimeScopeFrameSnapshot {
  frameId: string;
  fnName: string;
  depth: number;
  line: number;
  ip: number;
  entryStep: number;
  effects?: string[];
  variables: RuntimeVariableSnapshot[];
}

export interface RuntimeAllocationSnapshot {
  handleId: number;
  bindingName: string;
  fnName?: string;
  valueKind?: string;
  valuePreview?: string;
  sizeBytes: number;
  scopeDepth: number;
  dropped: boolean;
  allocatedAtStep: number;
  droppedAtStep?: number;
}

export interface RuntimeMemoryStatsSnapshot {
  totalAllocated: number;
  totalDropped: number;
  liveHandles: number;
  liveBytes: number;
  peakBytes: number;
  doubleDropsPrevented: number;
  dropEvents: Array<{ bindingName: string; handleId: number; step: number }>;
}

export interface RuntimeStepSnapshot {
  step: number;
  fnName: string;
  ip: number;
  line: number;
  op: { op: string; [key: string]: unknown };
  registers: Record<string, string>;
  temps?: Record<string, string>;
  scopes: RuntimeScopeFrameSnapshot[];
  allocations: RuntimeAllocationSnapshot[];
  memory: RuntimeMemoryStatsSnapshot;
  stdout: string[];
  liveHandles: number;
  liveBytes: number;
}

export interface RuntimeTracePayload {
  mode: "vm" | "interpreter";
  snapshots: RuntimeStepSnapshot[];
  profile: {
    totalSteps: number;
    instructionsByOpcode: Record<string, number>;
    stepsByFunction: Record<string, number>;
    callCounts: Record<string, number>;
    dropCount: number;
    peakLiveBytes: number;
    snapshotsCaptured: number;
  };
  truncated?: boolean;
}

export type AllocationStatusFilter = "all" | "live" | "dropped";

/**
 * Pick the most informative default step index when inspecting a completed run:
 * prefers the latest step where live handles or user variables are active (prior to final RET cleanup),
 * falling back to the final snapshot.
 */
export function findPeakActiveStepIndex(snapshots: RuntimeStepSnapshot[]): number {
  if (snapshots.length === 0) return 0;

  let bestIdx = snapshots.length - 1;
  let bestScore = -1;

  for (let i = 0; i < snapshots.length; i++) {
    const snap = snapshots[i];
    const totalVars = snap.scopes.reduce((sum, sc) => sum + sc.variables.length, 0);
    const liveCount = snap.memory?.liveHandles ?? snap.liveHandles ?? 0;
    const score = liveCount * 10 + totalVars * 5 + snap.scopes.length;
    if (score >= bestScore && totalVars > 0) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

/**
 * Returns keys `${scopeDepth}:${name}` for variables whose value changed or appeared at `currentSnap`
 * compared against `prevSnap`.
 */
export function diffScopeVariables(
  currentSnap: RuntimeStepSnapshot | null,
  prevSnap: RuntimeStepSnapshot | null,
): Set<string> {
  const changed = new Set<string>();
  if (!currentSnap) return changed;

  const prevValues = new Map<string, string>();
  if (prevSnap) {
    for (const frame of prevSnap.scopes) {
      for (const v of frame.variables) {
        prevValues.set(`${frame.depth}:${frame.fnName}:${v.name}`, v.value);
      }
    }
  }

  for (const frame of currentSnap.scopes) {
    for (const v of frame.variables) {
      const key = `${frame.depth}:${frame.fnName}:${v.name}`;
      const prior = prevValues.get(key);
      if (prior === undefined || prior !== v.value) {
        changed.add(key);
      }
    }
  }

  return changed;
}

export function filterAllocations(
  allocations: RuntimeAllocationSnapshot[],
  status: AllocationStatusFilter,
  query: string,
): RuntimeAllocationSnapshot[] {
  const q = query.trim().toLowerCase();
  return allocations.filter((rec) => {
    if (status === "live" && rec.dropped) return false;
    if (status === "dropped" && !rec.dropped) return false;
    if (!q) return true;
    const haystack = [
      `#${rec.handleId}`,
      rec.bindingName,
      rec.fnName ?? "",
      rec.valueKind ?? "",
      rec.valuePreview ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function filterScopeVariables(
  variables: RuntimeVariableSnapshot[],
  query: string,
): RuntimeVariableSnapshot[] {
  const q = query.trim().toLowerCase();
  if (!q) return variables;
  return variables.filter((v) =>
    `${v.name} ${v.kind} ${v.value} ${v.ownership}`.toLowerCase().includes(q),
  );
}

/**
 * Step Into: advance from `currentIdx` to the next source line transition or call depth change
 * (entering callee frames when present).
 */
export function computeStepIntoIndex(
  snapshots: RuntimeStepSnapshot[],
  currentIdx: number,
): number {
  if (snapshots.length === 0) return 0;
  const curIdx = Math.min(Math.max(0, currentIdx), snapshots.length - 1);
  if (curIdx >= snapshots.length - 1) return curIdx;

  const cur = snapshots[curIdx];
  const curDepth = cur.scopes.length;

  for (let i = curIdx + 1; i < snapshots.length; i++) {
    const next = snapshots[i];
    const nextDepth = next.scopes.length;
    const prevIp = snapshots[i - 1].ip;
    if (
      nextDepth !== curDepth ||
      next.fnName !== cur.fnName ||
      next.line !== cur.line ||
      next.ip < prevIp
    ) {
      return i;
    }
  }
  return snapshots.length - 1;
}

/**
 * Step Over: advance to the next source line at the same or shallower call depth,
 * stopping early if any active breakpoint line is reached.
 */
export function computeStepOverIndex(
  snapshots: RuntimeStepSnapshot[],
  currentIdx: number,
  breakpoints: number[] = [],
): number {
  if (snapshots.length === 0) return 0;
  const curIdx = Math.min(Math.max(0, currentIdx), snapshots.length - 1);
  if (curIdx >= snapshots.length - 1) return curIdx;

  const cur = snapshots[curIdx];
  const curDepth = cur.scopes.length;
  const bpSet = new Set(breakpoints);

  for (let i = curIdx + 1; i < snapshots.length; i++) {
    const next = snapshots[i];
    const prev = snapshots[i - 1];
    const nextDepth = next.scopes.length;

    // Stop on breakpoint line entry
    if (bpSet.has(next.line) && (next.line !== prev.line || next.fnName !== prev.fnName)) {
      return i;
    }
    // Returned to caller scope
    if (nextDepth < curDepth) {
      return i;
    }
    // Same frame / depth: stop on line change or loop back-edge
    if (
      nextDepth === curDepth &&
      (next.line !== cur.line || next.fnName !== cur.fnName || (next.ip < prev.ip && nextDepth === prev.scopes.length))
    ) {
      return i;
    }
  }

  return snapshots.length - 1;
}

/**
 * Step Out: advance until call stack depth drops below the current depth (or hits a breakpoint).
 */
export function computeStepOutIndex(
  snapshots: RuntimeStepSnapshot[],
  currentIdx: number,
  breakpoints: number[] = [],
): number {
  if (snapshots.length === 0) return 0;
  const curIdx = Math.min(Math.max(0, currentIdx), snapshots.length - 1);
  if (curIdx >= snapshots.length - 1) return curIdx;

  const curDepth = snapshots[curIdx].scopes.length;
  const bpSet = new Set(breakpoints);

  for (let i = curIdx + 1; i < snapshots.length; i++) {
    const next = snapshots[i];
    const prev = snapshots[i - 1];
    if (bpSet.has(next.line) && (next.line !== prev.line || next.fnName !== prev.fnName)) {
      return i;
    }
    if (next.scopes.length < curDepth) {
      return i;
    }
  }
  return snapshots.length - 1;
}

/**
 * Continue: run forward from `currentIdx` until hitting the next breakpoint line entry
 * (or reach the end of trace if no breakpoint matches).
 */
export function computeContinueIndex(
  snapshots: RuntimeStepSnapshot[],
  currentIdx: number,
  breakpoints: number[] = [],
): number {
  if (snapshots.length === 0) return 0;
  const curIdx = Math.min(Math.max(0, currentIdx), snapshots.length - 1);
  if (curIdx >= snapshots.length - 1) return curIdx;

  const bpSet = new Set(breakpoints);
  if (bpSet.size === 0) {
    return snapshots.length - 1;
  }

  for (let i = curIdx + 1; i < snapshots.length; i++) {
    const next = snapshots[i];
    const prev = snapshots[i - 1];
    if (bpSet.has(next.line) && (next.line !== prev.line || next.fnName !== prev.fnName || next.scopes.length !== prev.scopes.length)) {
      return i;
    }
  }

  return snapshots.length - 1;
}

export interface MemoryGraphStackSlot {
  id: string;
  frameId: string;
  fnName: string;
  name: string;
  kind: string;
  value: string;
  ownership: "owned" | "borrow-shared" | "borrow-mut" | "value";
  handleId?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  portX: number;
  portY: number;
}

export interface MemoryGraphStackFrameBox {
  frameId: string;
  fnName: string;
  depth: number;
  isActive: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  slots: MemoryGraphStackSlot[];
}

export interface MemoryGraphHeapBlock {
  handleId: number;
  bindingName: string;
  fnName?: string;
  valueKind?: string;
  valuePreview?: string;
  sizeBytes: number;
  scopeDepth: number;
  dropped: boolean;
  allocatedAtStep: number;
  droppedAtStep?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  portX: number;
  portY: number;
  fillRatio: number;
}

export interface MemoryGraphEdge {
  id: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  ownership: "owned" | "borrow-shared" | "borrow-mut" | "value";
  dropped: boolean;
  handleId: number;
  slotId: string;
}

export interface MemoryGraphLayout {
  width: number;
  height: number;
  stackFrames: MemoryGraphStackFrameBox[];
  heapBlocks: MemoryGraphHeapBlock[];
  edges: MemoryGraphEdge[];
  liveBytes: number;
  peakBytes: number;
  utilizationPct: number;
}

/**
 * Computes deterministic SVG coordinates for Stack frames (left) -> Heap allocation blocks (right)
 * and pointer/ownership edges between them at a single execution snapshot.
 */
export function buildMemoryGraphLayout(snapshot: RuntimeStepSnapshot | null): MemoryGraphLayout {
  const width = 410;
  if (!snapshot) {
    return {
      width,
      height: 140,
      stackFrames: [],
      heapBlocks: [],
      edges: [],
      liveBytes: 0,
      peakBytes: 0,
      utilizationPct: 0,
    };
  }

  const stackX = 12;
  const stackWidth = 172;
  const heapX = 232;
  const heapWidth = 166;
  const slotHeight = 24;
  const slotGap = 4;
  const frameHeaderH = 22;
  const framePadBottom = 8;
  const frameGap = 10;

  const stackFrames: MemoryGraphStackFrameBox[] = [];
  const slotsByHandle = new Map<number, MemoryGraphStackSlot[]>();
  let stackCursorY = 14;

  // Render innermost frame first or outer->inner: outer at top (__main__ -> callees downward)
  snapshot.scopes.forEach((frame, idx) => {
    const isActive = idx === snapshot.scopes.length - 1;
    const varCount = Math.max(1, frame.variables.length);
    const frameHeight = frameHeaderH + varCount * (slotHeight + slotGap) - slotGap + framePadBottom;
    const slots: MemoryGraphStackSlot[] = [];

    frame.variables.forEach((v, vIdx) => {
      const sy = stackCursorY + frameHeaderH + vIdx * (slotHeight + slotGap);
      const slot: MemoryGraphStackSlot = {
        id: `${frame.frameId}:${v.name}`,
        frameId: frame.frameId,
        fnName: frame.fnName,
        name: v.name,
        kind: v.kind,
        value: v.value,
        ownership: v.ownership,
        handleId: v.handleId,
        x: stackX + 6,
        y: sy,
        width: stackWidth - 12,
        height: slotHeight,
        portX: stackX + stackWidth - 6,
        portY: sy + slotHeight / 2,
      };
      slots.push(slot);
      if (v.handleId !== undefined) {
        const list = slotsByHandle.get(v.handleId) ?? [];
        list.push(slot);
        slotsByHandle.set(v.handleId, list);
      }
    });

    stackFrames.push({
      frameId: frame.frameId,
      fnName: frame.fnName,
      depth: frame.depth,
      isActive,
      x: stackX,
      y: stackCursorY,
      width: stackWidth,
      height: frameHeight,
      slots,
    });
    stackCursorY += frameHeight + frameGap;
  });

  // Sort allocations: live blocks first (by handleId), then up to 6 recent dropped blocks
  const allAllocs = snapshot.allocations ?? [];
  const liveAllocs = allAllocs.filter((a) => !a.dropped).sort((a, b) => a.handleId - b.handleId);
  const droppedAllocs = allAllocs
    .filter((a) => a.dropped)
    .sort((a, b) => b.handleId - a.handleId)
    .slice(0, 6);
  const visibleAllocs = [...liveAllocs, ...droppedAllocs];
  const maxBytes = Math.max(1, ...visibleAllocs.map((a) => a.sizeBytes));

  const heapBlocks: MemoryGraphHeapBlock[] = [];
  const heapByHandle = new Map<number, MemoryGraphHeapBlock>();
  const heapBlockH = 34;
  const heapGap = 8;
  let heapCursorY = 14;

  for (const rec of visibleAllocs) {
    const block: MemoryGraphHeapBlock = {
      handleId: rec.handleId,
      bindingName: rec.bindingName,
      fnName: rec.fnName,
      valueKind: rec.valueKind,
      valuePreview: rec.valuePreview,
      sizeBytes: rec.sizeBytes,
      scopeDepth: rec.scopeDepth,
      dropped: rec.dropped,
      allocatedAtStep: rec.allocatedAtStep,
      droppedAtStep: rec.droppedAtStep,
      x: heapX,
      y: heapCursorY,
      width: heapWidth,
      height: heapBlockH,
      portX: heapX,
      portY: heapCursorY + heapBlockH / 2,
      fillRatio: Math.max(0.12, Math.min(1, rec.sizeBytes / maxBytes)),
    };
    heapBlocks.push(block);
    heapByHandle.set(rec.handleId, block);
    heapCursorY += heapBlockH + heapGap;
  }

  const edges: MemoryGraphEdge[] = [];
  for (const [handleId, slotList] of slotsByHandle.entries()) {
    const heapTarget = heapByHandle.get(handleId);
    if (!heapTarget) continue;
    for (const slot of slotList) {
      edges.push({
        id: `${slot.id}->#${handleId}`,
        fromX: slot.portX,
        fromY: slot.portY,
        toX: heapTarget.portX,
        toY: heapTarget.portY,
        ownership: slot.ownership,
        dropped: heapTarget.dropped,
        handleId,
        slotId: slot.id,
      });
    }
  }

  const liveBytes = snapshot.memory?.liveBytes ?? snapshot.liveBytes ?? 0;
  const peakBytes = Math.max(liveBytes, snapshot.memory?.peakBytes ?? 0);
  const utilizationPct = peakBytes > 0 ? Math.round((liveBytes / peakBytes) * 100) : 0;

  return {
    width,
    height: Math.max(150, stackCursorY + 8, heapCursorY + 8),
    stackFrames,
    heapBlocks,
    edges,
    liveBytes,
    peakBytes,
    utilizationPct,
  };
}

export interface MemoryGraphStepDiff {
  enteredFrameIds: Set<string>;
  changedSlotIds: Set<string>;
  newlyAllocatedHandles: Set<number>;
  newlyDroppedHandles: Set<number>;
}

/**
 * Computes which stack frames, variable slots, and heap allocations transitioned
 * between `prevSnapshot` and `snapshot` so graph transitions can animate state changes cleanly.
 */
export function computeMemoryGraphDiff(
  snapshot: RuntimeStepSnapshot | null,
  prevSnapshot: RuntimeStepSnapshot | null,
): MemoryGraphStepDiff {
  const enteredFrameIds = new Set<string>();
  const changedSlotIds = new Set<string>();
  const newlyAllocatedHandles = new Set<number>();
  const newlyDroppedHandles = new Set<number>();

  if (!snapshot) {
    return { enteredFrameIds, changedSlotIds, newlyAllocatedHandles, newlyDroppedHandles };
  }

  const prevFrameIds = new Set<string>();
  const prevSlotValues = new Map<string, string>();
  const prevAllocs = new Map<number, { dropped: boolean }>();

  if (prevSnapshot) {
    for (const frame of prevSnapshot.scopes) {
      prevFrameIds.add(frame.frameId);
      for (const v of frame.variables) {
        prevSlotValues.set(`${frame.frameId}:${v.name}`, v.value);
      }
    }
    for (const alloc of prevSnapshot.allocations ?? []) {
      prevAllocs.set(alloc.handleId, { dropped: alloc.dropped });
    }
  }

  for (const frame of snapshot.scopes) {
    if (!prevFrameIds.has(frame.frameId)) {
      enteredFrameIds.add(frame.frameId);
    }
    for (const v of frame.variables) {
      const slotId = `${frame.frameId}:${v.name}`;
      const priorVal = prevSlotValues.get(slotId);
      if (priorVal === undefined || priorVal !== v.value) {
        changedSlotIds.add(slotId);
      }
    }
  }

  for (const alloc of snapshot.allocations ?? []) {
    const prior = prevAllocs.get(alloc.handleId);
    if (!prior) {
      if (!alloc.dropped && (prevSnapshot !== null || alloc.allocatedAtStep === snapshot.step)) {
        newlyAllocatedHandles.add(alloc.handleId);
      }
    } else if (!prior.dropped && alloc.dropped) {
      newlyDroppedHandles.add(alloc.handleId);
    }
    if (alloc.dropped && alloc.droppedAtStep === snapshot.step) {
      newlyDroppedHandles.add(alloc.handleId);
    }
  }

  return {
    enteredFrameIds,
    changedSlotIds,
    newlyAllocatedHandles,
    newlyDroppedHandles,
  };
}

