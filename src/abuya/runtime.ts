import * as A from "./ast.js";
import type { StackFrame } from "./errors.js";

export type AbuyaVal =
  | null
  | boolean
  | bigint
  | number
  | string
  | AbuyaVal[]
  | AbuyaTuple
  | AbuyaSet
  | AbuyaMap
  | FunctionObj
  | Builtin
  | ModuleObj
  | ClassObj
  | Instance
  | BoundMethod
  | InterfaceObj
  | Task
  | Chan
  | AbuyaMutex
  | AbuyaStream
  | AbuyaActor
  | NodeEndpoint;

export class BreakSig {}
export class ContinueSig {}
export class ReturnSig {
  constructor(public readonly value: AbuyaVal) {}
}
export class ThrowSig {
  constructor(
    public readonly value: AbuyaVal,
    public readonly node: A.Pos,
    public readonly stack?: StackFrame[],
  ) {}
}
export class TimeoutSig extends Error {
  constructor(public readonly timeoutSec: number) {
    super(`timeout: program exceeded ${timeoutSec}s`);
  }
}

export class Env {
  readonly vars = new Map<string, [AbuyaVal, boolean]>();
  private readonly slots = new Map<string, object>();
  constructor(
    public readonly parent: Env | null = null,
    public readonly label?: string,
  ) {}

  find(name: string): Env | null {
    let e: Env | null = this;
    while (e) {
      if (e.vars.has(name)) return e;
      e = e.parent;
    }
    return null;
  }

  slot(name: string): object {
    let tok = this.slots.get(name);
    if (!tok) {
      tok = { env: this, name };
      this.slots.set(name, tok);
    }
    return tok;
  }
}

export class ConcurrencyTracker {
  activeTasks = 0;
  nextTaskId = 2;
  private readonly owners = new WeakMap<object, number>();
  private readonly sharedWithOther = new WeakSet<object>();
  private readonly protectedByMutex = new WeakMap<object, AbuyaMutex>();

  claim(obj: object, taskId: number): void {
    if (!this.owners.has(obj)) {
      this.owners.set(obj, taskId);
    }
  }

  noteRead(obj: object, taskId: number, heldMutexes: Set<AbuyaMutex>): void {
    if (this.activeTasks <= 0) return;
    const owner = this.owners.get(obj);
    if (owner !== undefined && owner !== taskId && heldMutexes.size === 0) {
      this.sharedWithOther.add(obj);
    }
  }

  assertSafeMutation(obj: object, taskId: number, heldMutexes: Set<AbuyaMutex>, desc = "shared state"): void {
    if (this.activeTasks <= 0) {
      if (!this.owners.has(obj)) this.owners.set(obj, taskId);
      return;
    }
    const owner = this.owners.get(obj);
    if (owner === undefined) {
      this.owners.set(obj, taskId);
      return;
    }
    if (heldMutexes.size > 0) {
      const firstMutex = heldMutexes.values().next().value!;
      const prevMutex = this.protectedByMutex.get(obj);
      if (!prevMutex) {
        this.protectedByMutex.set(obj, firstMutex);
      } else if (!heldMutexes.has(prevMutex)) {
        throw new Error(`data race detected: inconsistent 'kiful_tich' mutex used when mutating ${desc}`);
      }
      return;
    }
    if (owner !== taskId || this.sharedWithOther.has(obj) || this.protectedByMutex.has(obj)) {
      throw new Error(`data race detected: concurrent task mutated ${desc} without holding a 'kiful_tich' mutex`);
    }
  }
}

export class FunctionObj {
  constructor(public readonly def: A.FuncDef, public readonly env: Env) {}
}

export class Builtin {
  constructor(
    public readonly name: string,
    public readonly arity: [number, number] | number,
    public readonly fn: (args: AbuyaVal[]) => AbuyaVal | Promise<AbuyaVal>,
  ) {}
}

export class ModuleObj {
  constructor(public readonly name: string, public readonly env: Env) {}
}

export class AbuyaTuple {
  constructor(public readonly items: AbuyaVal[]) {}
}

export function validKey(k: AbuyaVal): boolean {
  if (typeof k === "boolean") return false;
  if (typeof k === "bigint" || typeof k === "string") return true;
  if (k instanceof AbuyaTuple) return k.items.every(validKey);
  return false;
}

export function keyId(k: AbuyaVal): string {
  if (typeof k === "bigint") return `i:${k.toString()}`;
  if (typeof k === "string") return `s:${JSON.stringify(k)}`;
  if (k instanceof AbuyaTuple) return `t:[${k.items.map(keyId).join(",")}]`;
  throw new Error("invalid key");
}

export class AbuyaSet {
  private readonly d = new Map<string, AbuyaVal>();

  constructor(items: Iterable<AbuyaVal> = []) {
    for (const it of items) this.add(it);
  }

  add(item: AbuyaVal): void {
    this.d.set(keyId(item), item);
  }

  has(item: AbuyaVal): boolean {
    return this.d.has(keyId(item));
  }

  get size(): number {
    return this.d.size;
  }

  values(): AbuyaVal[] {
    return Array.from(this.d.values());
  }

  equals(other: AbuyaSet): boolean {
    if (this.d.size !== other.d.size) return false;
    for (const k of this.d.keys()) {
      if (!other.d.has(k)) return false;
    }
    return true;
  }
}

export class AbuyaMap {
  private readonly d = new Map<string, [AbuyaVal, AbuyaVal]>();

  get(key: AbuyaVal): AbuyaVal | undefined {
    const entry = this.d.get(keyId(key));
    return entry ? entry[1] : undefined;
  }

  has(key: AbuyaVal): boolean {
    return this.d.has(keyId(key));
  }

  set(key: AbuyaVal, val: AbuyaVal): void {
    this.d.set(keyId(key), [key, val]);
  }

  get size(): number {
    return this.d.size;
  }

  keys(): AbuyaVal[] {
    return Array.from(this.d.values(), ([k]) => k);
  }

  entries(): [AbuyaVal, AbuyaVal][] {
    return Array.from(this.d.values());
  }

  equals(other: AbuyaMap): boolean {
    if (this.d.size !== other.d.size) return false;
    for (const [kid, [, val]] of this.d.entries()) {
      const o = other.d.get(kid);
      if (!o || !valuesEqual(val, o[1])) return false;
    }
    return true;
  }
}

export class InterfaceObj {
  constructor(public readonly name: string, public readonly methods: Map<string, number>) {}
}

export class ClassObj {
  ifaces: InterfaceObj[] = [];
  constructor(
    public readonly name: string,
    public readonly base: ClassObj | null,
    public readonly methods: Map<string, FunctionObj>,
  ) {}

  allIfaces(): InterfaceObj[] {
    const out: InterfaceObj[] = [];
    let c: ClassObj | null = this;
    while (c) {
      out.push(...c.ifaces);
      c = c.base;
    }
    return out;
  }

  find(name: string): FunctionObj | null {
    let c: ClassObj | null = this;
    while (c) {
      const m = c.methods.get(name);
      if (m) return m;
      c = c.base;
    }
    return null;
  }
}

export class Instance {
  readonly fields = new Map<string, AbuyaVal>();
  constructor(public readonly cls: ClassObj) {}
}

export class BoundMethod {
  constructor(public readonly inst: Instance, public readonly fn: FunctionObj) {}
}

export class Task {
  promise: Promise<void> | null = null;
  result: AbuyaVal = null;
  error: string | null = null;
}

export class StreamClosedSig {}

export class AbuyaStream {
  private pullResolve: ((closed: boolean) => void) | null = null;
  private itemResolve: ((step: { done: boolean; value: AbuyaVal }) => void) | null = null;
  private itemReject: ((err: unknown) => void) | null = null;
  closed = false;
  started = false;
  private runner: ((stream: AbuyaStream) => Promise<void>) | null = null;

  constructor(runner: (stream: AbuyaStream) => Promise<void>) {
    this.runner = runner;
  }

  async next(): Promise<{ done: boolean; value: AbuyaVal }> {
    if (this.closed) return { done: true, value: null };
    return await new Promise<{ done: boolean; value: AbuyaVal }>((resolve, reject) => {
      this.itemResolve = resolve;
      this.itemReject = reject;
      if (!this.started) {
        this.started = true;
        const run = this.runner!;
        this.runner = null;
        run(this)
          .then(() => {
            this.closed = true;
            const r = this.itemResolve;
            this.itemResolve = null;
            this.itemReject = null;
            if (r) r({ done: true, value: null });
          })
          .catch((err) => {
            this.closed = true;
            if (err instanceof StreamClosedSig) {
              const r = this.itemResolve;
              this.itemResolve = null;
              this.itemReject = null;
              if (r) r({ done: true, value: null });
            } else {
              const rj = this.itemReject;
              this.itemResolve = null;
              this.itemReject = null;
              if (rj) rj(err);
            }
          });
      } else if (this.pullResolve) {
        const pr = this.pullResolve;
        this.pullResolve = null;
        pr(false);
      }
    });
  }

  async yieldValue(val: AbuyaVal): Promise<void> {
    if (this.closed) throw new StreamClosedSig();
    const res = this.itemResolve;
    this.itemResolve = null;
    this.itemReject = null;
    if (res) res({ done: false, value: val });
    const shouldClose = await new Promise<boolean>((resolve) => {
      this.pullResolve = resolve;
    });
    if (shouldClose || this.closed) throw new StreamClosedSig();
  }

  close(): void {
    this.closed = true;
    if (this.pullResolve) {
      const pr = this.pullResolve;
      this.pullResolve = null;
      pr(true);
    }
    if (this.itemResolve) {
      const r = this.itemResolve;
      this.itemResolve = null;
      this.itemReject = null;
      r({ done: true, value: null });
    }
  }
}

export interface ActorEnvelope {
  payload: AbuyaVal;
  reply: Chan | null;
}

export class AbuyaActor {
  readonly mailbox: Array<ActorEnvelope> = [];
  private readonly waiters: Array<(env: ActorEnvelope | null) => void> = [];
  closed = false;
  promise: Promise<void> | null = null;
  state: AbuyaVal;

  constructor(public readonly name: string, initState: AbuyaVal) {
    this.state = isolateValue(initState);
  }

  enqueue(payload: AbuyaVal, reply: Chan | null = null): void {
    if (this.closed) throw new Error("send to a stopped actor");
    const env: ActorEnvelope = { payload: isolateValue(payload), reply };
    const w = this.waiters.shift();
    if (w) w(env);
    else this.mailbox.push(env);
  }

  async dequeue(): Promise<ActorEnvelope | null> {
    if (this.mailbox.length > 0) return this.mailbox.shift()!;
    if (this.closed) return null;
    return await new Promise<ActorEnvelope | null>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  stop(): void {
    this.closed = true;
    while (this.waiters.length > 0) {
      this.waiters.shift()!(null);
    }
  }
}

export class NodeEndpoint {
  constructor(
    public readonly address: string,
    public readonly target: AbuyaActor | Chan | null,
    public readonly remoteUrl: string | null = null,
  ) {}
}

export class AbuyaMutex {
  locked = false;
  private readonly waiters: Array<() => void> = [];

  async acquire(): Promise<void> {
    if (!this.locked) {
      this.locked = true;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  release(): void {
    const next = this.waiters.shift();
    if (next) {
      next();
    } else {
      this.locked = false;
    }
  }
}

export class Chan {
  readonly maxsize: number;
  closed = false;
  private readonly buffer: AbuyaVal[] = [];
  private readonly waitingSenders: Array<{
    val: AbuyaVal;
    resolve: () => void;
    reject: (err: Error) => void;
  }> = [];
  private readonly waitingReceivers: Array<(val: AbuyaVal) => void> = [];

  constructor(maxsize = 0) {
    this.maxsize = maxsize;
  }

  async send(val: AbuyaVal): Promise<void> {
    const safeVal = isolateValue(val);
    if (this.closed) {
      throw new Error("send on a closed channel");
    }
    if (this.waitingReceivers.length > 0) {
      const recv = this.waitingReceivers.shift()!;
      recv(safeVal);
      return;
    }
    if (this.maxsize <= 0 || this.buffer.length < this.maxsize) {
      this.buffer.push(safeVal);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waitingSenders.findIndex((s) => s.resolve === resolve);
        if (idx >= 0) this.waitingSenders.splice(idx, 1);
        reject(new Error("send timed out (possible deadlock)"));
      }, 4500);
      this.waitingSenders.push({
        val: safeVal,
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
    });
  }

  async recv(): Promise<AbuyaVal> {
    if (this.buffer.length > 0) {
      const val = this.buffer.shift()!;
      if (this.waitingSenders.length > 0) {
        const sender = this.waitingSenders.shift()!;
        this.buffer.push(sender.val);
        sender.resolve();
      }
      return val;
    }
    if (this.waitingSenders.length > 0) {
      const sender = this.waitingSenders.shift()!;
      const val = sender.val;
      sender.resolve();
      return val;
    }
    if (this.closed) {
      return null;
    }
    return await new Promise<AbuyaVal>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waitingReceivers.indexOf(wrappedResolve);
        if (idx >= 0) this.waitingReceivers.splice(idx, 1);
        reject(new Error("recv timed out (possible deadlock)"));
      }, 4500);
      const wrappedResolve = (val: AbuyaVal) => {
        clearTimeout(timer);
        resolve(val);
      };
      this.waitingReceivers.push(wrappedResolve);
    });
  }

  close(): void {
    this.closed = true;
    while (this.waitingReceivers.length > 0) {
      const recv = this.waitingReceivers.shift()!;
      recv(null);
    }
    while (this.waitingSenders.length > 0) {
      const sender = this.waitingSenders.shift()!;
      sender.reject(new Error("send on a closed channel"));
    }
  }
}

export function isolateValue(v: AbuyaVal, seen: WeakMap<object, AbuyaVal> = new WeakMap()): AbuyaVal {
  if (v === null || typeof v !== "object") return v;
  if (v instanceof Task || v instanceof Chan || v instanceof AbuyaMutex || v instanceof AbuyaStream || v instanceof AbuyaActor || v instanceof NodeEndpoint || v instanceof Builtin || v instanceof FunctionObj || v instanceof ModuleObj || v instanceof ClassObj || v instanceof InterfaceObj || v instanceof Instance || v instanceof BoundMethod) {
    return v;
  }
  const hit = seen.get(v);
  if (hit !== undefined) return hit;
  if (Array.isArray(v)) {
    const out: AbuyaVal[] = [];
    seen.set(v, out);
    for (const x of v) out.push(isolateValue(x, seen));
    return out;
  }
  if (v instanceof AbuyaTuple) {
    const out = new AbuyaTuple([]);
    seen.set(v, out);
    for (const x of v.items) out.items.push(isolateValue(x, seen));
    return out;
  }
  if (v instanceof AbuyaSet) {
    const out = new AbuyaSet();
    seen.set(v, out);
    for (const x of v.values()) out.add(isolateValue(x, seen));
    return out;
  }
  if (v instanceof AbuyaMap) {
    const out = new AbuyaMap();
    seen.set(v, out);
    for (const [k, val] of v.entries()) out.set(isolateValue(k, seen), isolateValue(val, seen));
    return out;
  }
  return v;
}

export function isNum(v: AbuyaVal): v is bigint | number {
  return typeof v === "bigint" || typeof v === "number";
}

export function toFloat(v: bigint | number): number {
  return typeof v === "bigint" ? Number(v) : v;
}

export function tname(v: AbuyaVal): string {
  if (Array.isArray(v)) return "list";
  if (v instanceof AbuyaMap) return "map";
  if (v instanceof AbuyaTuple) return "tuple";
  if (v instanceof AbuyaSet) return "set";
  if (v instanceof AbuyaMutex) return "mutex";
  if (v instanceof Instance) return "object";
  if (v instanceof ClassObj) return "class";
  if (v instanceof BoundMethod) return "function";
  if (v instanceof InterfaceObj) return "interface";
  if (v instanceof Task) return "task";
  if (v instanceof Chan) return "channel";
  if (v instanceof AbuyaStream) return "stream";
  if (v instanceof AbuyaActor) return "actor";
  if (v instanceof NodeEndpoint) return "endpoint";
  if (v instanceof ModuleObj) return "module";
  if (v === null) return "null";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "bigint") return "int";
  if (typeof v === "number") return "float";
  if (typeof v === "string") return "string";
  return "function";
}

function pyRepr(s: string): string {
  const escaped = s
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  if (escaped.includes("'") && !escaped.includes('"')) {
    return `"${escaped}"`;
  }
  return `'${escaped.replace(/'/g, "\\'")}'`;
}

function inner(x: AbuyaVal): string {
  return typeof x === "string" ? pyRepr(x) : show(x);
}

export function show(v: AbuyaVal): string {
  if (v === null) return "onge";
  if (v === true) return "adier";
  if (v === false) return "miriambo";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") {
    if (Number.isNaN(v)) return "nan";
    if (!Number.isFinite(v)) return v > 0 ? "inf" : "-inf";
    if (Number.isInteger(v)) return `${Object.is(v, -0) ? "-0" : v}.0`;
    return String(v);
  }
  if (typeof v === "string") return v;
  if (v instanceof FunctionObj) return `<tich ${v.def.name}>`;
  if (v instanceof Builtin) return `<builtin ${v.name}>`;
  if (v instanceof ModuleObj) return `<kelo ${v.name}>`;
  if (v instanceof Instance) return `<gi ${v.cls.name}>`;
  if (v instanceof InterfaceObj) return `<chik_tich ${v.name}>`;
  if (v instanceof Task) return "<tich_machi>";
  if (v instanceof Chan) return "<yo_oro>";
  if (v instanceof AbuyaStream) return `<miyo_yo ${v.closed ? "olor" : "oyaw"}>`;
  if (v instanceof AbuyaActor) return `<ja_tich ${v.name}>`;
  if (v instanceof NodeEndpoint) return `<kar_riwo ${v.address}>`;
  if (v instanceof AbuyaMutex) return `<kiful_tich ${v.locked ? "olor" : "oyaw"}>`;
  if (v instanceof ClassObj) return `<kido_gik ${v.name}>`;
  if (v instanceof BoundMethod) return `<tich_mar ${v.fn.def.name}>`;
  if (v instanceof AbuyaTuple) {
    return `(${v.items.map(inner).join(", ")}${v.items.length === 1 ? "," : ""})`;
  }
  if (v instanceof AbuyaSet) {
    return v.size > 0 ? `{${v.values().map(inner).join(", ")}}` : "kanyakla()";
  }
  if (v instanceof AbuyaMap) {
    const parts = v.entries().map(([k, val]) => `${typeof k === "string" ? pyRepr(k) : show(k)}: ${inner(val)}`);
    return `{${parts.join(", ")}}`;
  }
  if (Array.isArray(v)) {
    return `[${v.map(inner).join(", ")}]`;
  }
  return String(v);
}

export function valuesEqual(l: AbuyaVal, r: AbuyaVal): boolean {
  if (typeof l === "boolean" || typeof r === "boolean") {
    return l === r;
  }
  if (l instanceof FunctionObj || l instanceof Builtin || r instanceof FunctionObj || r instanceof Builtin) {
    return false;
  }
  if (isNum(l) && isNum(r)) {
    if (typeof l === "bigint" && typeof r === "bigint") return l === r;
    return toFloat(l) === toFloat(r);
  }
  if (Array.isArray(l) && Array.isArray(r)) {
    return l.length === r.length && l.every((x, i) => valuesEqual(x, r[i]));
  }
  if (l instanceof AbuyaTuple && r instanceof AbuyaTuple) {
    return l.items.length === r.items.length && l.items.every((x, i) => valuesEqual(x, r.items[i]));
  }
  if (l instanceof AbuyaSet && r instanceof AbuyaSet) {
    return l.equals(r);
  }
  if (l instanceof AbuyaMap && r instanceof AbuyaMap) {
    return l.equals(r);
  }
  return l === r;
}
