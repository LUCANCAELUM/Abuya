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
}

export function createEmptyAppPreviewState(): AppPreviewState {
  return {
    screens: [],
    mobileEvents: [],
    httpRoutes: [],
    dbTables: {},
    aiOutputs: [],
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

function estimateValueBytes(v: RuntimeValue): number {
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
  private bindingToHandle = new Map<string, number>();
  private totalAllocated = 0;
  private totalDropped = 0;
  private liveHandlesCount = 0;
  private liveBytes = 0;
  private peakBytes = 0;
  private doubleDropsPrevented = 0;
  private dropEvents: Array<{ bindingName: string; handleId: number; step: number }> = [];

  allocate(bindingName: string, value: RuntimeValue, scopeDepth: number, step: number): number {
    // If re-assigning an existing binding, drop previous owned resource deterministically
    if (this.bindingToHandle.has(bindingName)) {
      this.dropBinding(bindingName, step);
    }
    const handleId = this.nextHandleId++;
    const sizeBytes = estimateValueBytes(value);
    this.records.set(handleId, {
      handleId,
      bindingName,
      sizeBytes,
      scopeDepth,
      dropped: false,
      allocatedAtStep: step,
    });
    this.bindingToHandle.set(bindingName, handleId);
    this.totalAllocated += 1;
    this.liveHandlesCount += 1;
    this.liveBytes += sizeBytes;
    if (this.liveBytes > this.peakBytes) {
      this.peakBytes = this.liveBytes;
    }
    return handleId;
  }

  dropBinding(bindingName: string, step: number): boolean {
    const handleId = this.bindingToHandle.get(bindingName);
    if (handleId === undefined) return false;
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
    this.bindingToHandle.delete(bindingName);
    this.records.delete(handleId);
    if (this.dropEvents.length >= 2048) {
      this.dropEvents.shift();
    }
    this.dropEvents.push({ bindingName, handleId, step });
    return true;
  }

  dropScope(scopeDepth: number, step: number): number {
    let count = 0;
    const toDrop: string[] = [];
    for (const [name, hid] of this.bindingToHandle.entries()) {
      const rec = this.records.get(hid);
      if (rec && !rec.dropped && rec.scopeDepth >= scopeDepth) {
        toDrop.push(name);
      }
    }
    for (let i = toDrop.length - 1; i >= 0; i--) {
      if (this.dropBinding(toDrop[i], step)) count += 1;
    }
    return count;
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
