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
  | Chan;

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
    if (this.closed) {
      throw new Error("send on a closed channel");
    }
    if (this.waitingReceivers.length > 0) {
      const recv = this.waitingReceivers.shift()!;
      recv(val);
      return;
    }
    if (this.maxsize <= 0 || this.buffer.length < this.maxsize) {
      this.buffer.push(val);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waitingSenders.findIndex((s) => s.resolve === resolve);
        if (idx >= 0) this.waitingSenders.splice(idx, 1);
        reject(new Error("send timed out (possible deadlock)"));
      }, 4500);
      this.waitingSenders.push({
        val,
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
  if (v instanceof Instance) return "object";
  if (v instanceof ClassObj) return "class";
  if (v instanceof BoundMethod) return "function";
  if (v instanceof InterfaceObj) return "interface";
  if (v instanceof Task) return "task";
  if (v instanceof Chan) return "channel";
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
  if (v instanceof ModuleObj) return `<module ${v.name}>`;
  if (v instanceof Instance) return `<object ${v.cls.name}>`;
  if (v instanceof InterfaceObj) return `<interface ${v.name}>`;
  if (v instanceof Task) return "<task>";
  if (v instanceof Chan) return "<channel>";
  if (v instanceof ClassObj) return `<class ${v.name}>`;
  if (v instanceof BoundMethod) return `<method ${v.fn.def.name}>`;
  if (v instanceof AbuyaTuple) {
    return `(${v.items.map(inner).join(", ")}${v.items.length === 1 ? "," : ""})`;
  }
  if (v instanceof AbuyaSet) {
    return v.size > 0 ? `{${v.values().map(inner).join(", ")}}` : "set()";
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
