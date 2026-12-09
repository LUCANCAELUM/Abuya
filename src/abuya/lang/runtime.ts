import type { OwnershipMarker } from "./lexer.js";
import type { EffectKind } from "./spec.js";

export type RuntimeValue =
  | { kind: "Int"; value: bigint }
  | { kind: "Float"; value: number }
  | { kind: "Bool"; value: boolean }
  | { kind: "Str"; value: string }
  | { kind: "Unit" }
  | { kind: "Array"; items: RuntimeValue[] }
  | { kind: "Map"; entries: Map<string, RuntimeValue> }
  | { kind: "Adt"; tag: string; fields: RuntimeValue[] }
  | { kind: "Borrow"; targetName: string; mode: OwnershipMarker; value: RuntimeValue }
  | { kind: "Coroutine"; id: number };

export function formatRuntimeValue(v: RuntimeValue): string {
  switch (v.kind) {
    case "Int":
      return v.value.toString();
    case "Float":
      return Number.isInteger(v.value) ? `${v.value}.0` : String(v.value);
    case "Bool":
      return v.value ? "adiera" : "miriambo";
    case "Str":
      return v.value;
    case "Unit":
      return "()";
    case "Array":
      return `[${v.items.map(formatRuntimeValue).join(", ")}]`;
    case "Map":
      return `<KarLoko#${v.entries.size}>`;
    case "Adt":
      return v.fields.length > 0
        ? `${v.tag}(${v.fields.map(formatRuntimeValue).join(", ")})`
        : v.tag;
    case "Borrow":
      return `${v.mode === "ExclusiveBorrow" ? "&!" : "&"}${formatRuntimeValue(v.value)}`;
    case "Coroutine":
      return `<miyo#${v.id}>`;
  }
}

export interface UiWidgetNode {
  kind: "screen" | "column" | "row" | "card" | "text" | "button" | "input" | "metric" | "badge";
  label: string;
  value?: string;
  tone?: string;
  children?: UiWidgetNode[];
}

export interface BioSequenceRecord {
  id: string;
  description: string;
  sequence: string;
  length: number;
  gcPercent: number;
  counts: { A: number; C: number; G: number; T: number; U: number; N: number };
}

export interface BioVariantEvent {
  position: number;
  refBase: string;
  altBase: string;
  refId: string;
  altId: string;
  transition: boolean;
}

export interface BioPreviewState {
  sequences: BioSequenceRecord[];
  variants: BioVariantEvent[];
  alignment: {
    labels: string[];
    sequences: string[];
    conservation: number[];
    consensus: string;
  } | null;
  distanceMatrix: {
    labels: string[];
    values: number[][];
  } | null;
  newickTree: string | null;
  logs: string[];
}

export interface UiUxToken {
  name: string;
  category: "color" | "spacing" | "radius" | "typography" | "elevation";
  value: string;
  role?: string;
}

export interface UiUxTypographyLevel {
  role: string;
  fontFamily: string;
  sizePx: number;
  weight: number;
  lineHeight: number;
}

export interface UiUxLayoutGrid {
  name: string;
  columns: number;
  gutterPx: number;
  breakpoint: "mobile" | "tablet" | "desktop";
}

export interface UiUxComponentSpec {
  name: string;
  kind: string;
  variant: string;
  label: string;
  state: string;
}

export interface UiUxContrastAudit {
  pair: string;
  fg: string;
  bg: string;
  ratio: number;
  wcagAA: boolean;
  wcagAAA: boolean;
  recommendation: string;
}

export interface UiUxFlowEdge {
  fromScreen: string;
  trigger: string;
  toScreen: string;
  transition: string;
}

export interface UiUxPreviewState {
  tokens: UiUxToken[];
  typographyScale: UiUxTypographyLevel[];
  layouts: UiUxLayoutGrid[];
  components: UiUxComponentSpec[];
  audits: UiUxContrastAudit[];
  flows: UiUxFlowEdge[];
  a11yScore: number | null;
  logs: string[];
}

export interface AppPreviewState {
  screens: Array<{ title: string; theme: string; widgets: UiWidgetNode[] }>;
  mobileEvents: Array<{
    kind: "notification" | "haptic" | "battery" | "gps" | "sensor";
    detail: string;
    value?: string;
  }>;
  httpRoutes: Array<{ method: string; path: string; status: number; body: string }>;
  dbTables: Record<string, Record<string, string>>;
  aiOutputs: Array<{ op: string; input: string; output: string }>;
  bio: BioPreviewState;
  uiux: UiUxPreviewState;
}

export function createEmptyAppPreviewState(): AppPreviewState {
  return {
    screens: [],
    mobileEvents: [],
    httpRoutes: [],
    dbTables: {},
    aiOutputs: [],
    bio: {
      sequences: [],
      variants: [],
      alignment: null,
      distanceMatrix: null,
      newickTree: null,
      logs: [],
    },
    uiux: {
      tokens: [],
      typographyScale: [],
      layouts: [],
      components: [],
      audits: [],
      flows: [],
      a11yScore: null,
      logs: [],
    },
  };
}

export function isTruthy(v: RuntimeValue): boolean {
  switch (v.kind) {
    case "Bool":
      return v.value;
    case "Int":
      return v.value !== 0n;
    case "Float":
      return v.value !== 0;
    case "Str":
      return v.value.length > 0;
    case "Unit":
      return false;
    case "Array":
      return v.items.length > 0;
    case "Map":
      return v.entries.size > 0;
    case "Adt":
      return v.tag === "Yie" || v.tag === "Nitie";
    case "Borrow":
      return isTruthy(v.value);
    case "Coroutine":
      return true;
  }
}

export class CapabilityViolationError extends Error {
  readonly requiredCapability: EffectKind;
  readonly operation: string;

  constructor(requiredCapability: EffectKind, operation: string) {
    super(`Capability violation: '${operation}' requires !{${requiredCapability}}, which is not granted`);
    this.name = "CapabilityViolationError";
    this.requiredCapability = requiredCapability;
    this.operation = operation;
  }
}

export class CapabilitySet {
  private readonly granted: Set<EffectKind>;

  constructor(initial: EffectKind[] = ["ler", "lok", "nyis"]) {
    this.granted = new Set(initial);
    this.granted.add("ler");
  }

  has(cap: EffectKind): boolean {
    if (cap === "ler") return true;
    return this.granted.has(cap);
  }

  require(cap: EffectKind, operation: string): void {
    if (!this.has(cap)) {
      throw new CapabilityViolationError(cap, operation);
    }
  }

  requireAll(caps: EffectKind[], operation: string): void {
    for (const c of caps) {
      this.require(c, operation);
    }
  }

  list(): EffectKind[] {
    return Array.from(this.granted);
  }
}

export interface AllocationRecord {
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

export interface MemoryStats {
  totalAllocated: number;
  totalDropped: number;
  liveHandles: number;
  liveBytes: number;
  peakBytes: number;
  doubleDropsPrevented: number;
  dropEvents: Array<{ bindingName: string; handleId: number; step: number }>;
}

export function estimateValueBytes(v: RuntimeValue): number {
  switch (v.kind) {
    case "Unit":
      return 0;
    case "Bool":
      return 1;
    case "Int":
    case "Float":
    case "Coroutine":
      return 8;
    case "Str":
      return 16 + v.value.length;
    case "Borrow":
      return 8;
    case "Array": {
      const len = v.items.length;
      if (len <= 16) {
        let sum = 24;
        for (let i = 0; i < len; i++) sum += estimateValueBytes(v.items[i]);
        return sum;
      }
      return 24 + len * 16;
    }
    case "Map":
      return 48 + v.entries.size * 32;
    case "Adt":
      return 16 + v.fields.length * 16;
  }
}

export class RegionMemoryManager {
  private nextHandleId = 1;
  private records = new Map<number, AllocationRecord>();
  private bindingHandles = new Map<string, number[]>();
  private history: AllocationRecord[] = [];
  private totalAllocated = 0;
  private totalDropped = 0;
  private liveHandlesCount = 0;
  private liveBytes = 0;
  private peakBytes = 0;
  private doubleDropsPrevented = 0;
  private dropEvents: Array<{ bindingName: string; handleId: number; step: number }> = [];

  allocate(
    bindingName: string,
    value: RuntimeValue,
    scopeDepth: number,
    step: number,
    fnName?: string,
  ): number {
    // Drop any existing live handle for the same binding in this exact scope depth
    const stack = this.bindingHandles.get(bindingName) ?? [];
    for (let i = stack.length - 1; i >= 0; i--) {
      const existingRec = this.records.get(stack[i]);
      if (existingRec && !existingRec.dropped && existingRec.scopeDepth === scopeDepth) {
        this.dropHandle(stack[i], step);
        break;
      }
    }

    const handleId = this.nextHandleId++;
    const sizeBytes = estimateValueBytes(value);
    const rec: AllocationRecord = {
      handleId,
      bindingName,
      fnName,
      valueKind: value.kind,
      valuePreview: formatRuntimeValue(value),
      sizeBytes,
      scopeDepth,
      dropped: false,
      allocatedAtStep: step,
    };
    this.records.set(handleId, rec);
    const updatedStack = this.bindingHandles.get(bindingName) ?? [];
    updatedStack.push(handleId);
    this.bindingHandles.set(bindingName, updatedStack);
    if (this.history.length >= 256) {
      this.history.shift();
    }
    this.history.push(rec);

    this.totalAllocated += 1;
    this.liveHandlesCount += 1;
    this.liveBytes += sizeBytes;
    if (this.liveBytes > this.peakBytes) {
      this.peakBytes = this.liveBytes;
    }
    return handleId;
  }

  private dropHandle(handleId: number, step: number): boolean {
    const rec = this.records.get(handleId);
    if (!rec) return false;
    if (rec.dropped) {
      this.doubleDropsPrevented += 1;
      return false;
    }
    rec.dropped = true;
    rec.droppedAtStep = step;
    this.totalDropped += 1;
    this.liveHandlesCount = Math.max(0, this.liveHandlesCount - 1);
    this.liveBytes = Math.max(0, this.liveBytes - rec.sizeBytes);
    this.records.delete(handleId);

    const stack = this.bindingHandles.get(rec.bindingName);
    if (stack) {
      const idx = stack.lastIndexOf(handleId);
      if (idx !== -1) stack.splice(idx, 1);
      if (stack.length === 0) this.bindingHandles.delete(rec.bindingName);
    }

    if (this.dropEvents.length >= 2048) {
      this.dropEvents.shift();
    }
    this.dropEvents.push({ bindingName: rec.bindingName, handleId, step });
    return true;
  }

  dropBinding(bindingName: string, step: number): boolean {
    const stack = this.bindingHandles.get(bindingName);
    if (!stack || stack.length === 0) return false;
    const topHandleId = stack[stack.length - 1];
    return this.dropHandle(topHandleId, step);
  }

  dropScope(scopeDepth: number, step: number): number {
    let count = 0;
    const toDrop: number[] = [];
    for (const [hid, rec] of this.records.entries()) {
      if (!rec.dropped && rec.scopeDepth >= scopeDepth) {
        toDrop.push(hid);
      }
    }
    for (let i = toDrop.length - 1; i >= 0; i--) {
      if (this.dropHandle(toDrop[i], step)) count += 1;
    }
    return count;
  }

  getHandleForBinding(bindingName: string, scopeDepth?: number): number | undefined {
    const stack = this.bindingHandles.get(bindingName);
    if (!stack || stack.length === 0) return undefined;
    if (scopeDepth !== undefined) {
      for (let i = stack.length - 1; i >= 0; i--) {
        const rec = this.records.get(stack[i]);
        if (rec && !rec.dropped && rec.scopeDepth === scopeDepth) {
          return stack[i];
        }
      }
    }
    return stack[stack.length - 1];
  }

  snapshotAllocations(limit = 200): AllocationRecord[] {
    return this.history.slice(-limit).map((r) => ({ ...r }));
  }

  stats(): MemoryStats {
    return {
      totalAllocated: this.totalAllocated,
      totalDropped: this.totalDropped,
      liveHandles: this.liveHandlesCount,
      liveBytes: this.liveBytes,
      peakBytes: this.peakBytes,
      doubleDropsPrevented: this.doubleDropsPrevented,
      dropEvents: [...this.dropEvents],
    };
  }
}

export interface ActorMailbox {
  actorId: number;
  name: string;
  queue: RuntimeValue[];
  yielded: RuntimeValue[];
  completed: boolean;
}

export class ActorScheduler {
  private nextActorId = 1;
  private actors = new Map<number, ActorMailbox>();

  spawn(name: string): ActorMailbox {
    const actorId = this.nextActorId++;
    const mailbox: ActorMailbox = {
      actorId,
      name,
      queue: [],
      yielded: [],
      completed: false,
    };
    this.actors.set(actorId, mailbox);
    return mailbox;
  }

  send(actorId: number, msg: RuntimeValue): boolean {
    const actor = this.actors.get(actorId);
    if (!actor || actor.completed) return false;
    actor.queue.push(msg);
    return true;
  }

  receive(actorId: number): RuntimeValue | null {
    const actor = this.actors.get(actorId);
    if (!actor || actor.queue.length === 0) return null;
    return actor.queue.shift() ?? null;
  }

  recordYield(actorId: number, value: RuntimeValue): void {
    const actor = this.actors.get(actorId);
    if (actor) actor.yielded.push(value);
  }

  get(actorId: number): ActorMailbox | undefined {
    return this.actors.get(actorId);
  }

  list(): ActorMailbox[] {
    return Array.from(this.actors.values());
  }
}
