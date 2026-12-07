import fs from "node:fs";
import path from "node:path";
import * as A from "./ast.js";
import { AbuyaError, type DiagnosticInfo, type StackFrame } from "./errors.js";
import { I64_MAX, I64_MIN, loadBuiltinAliases, loadBuiltins, tokenize } from "./lexer.js";
import { parse } from "./parser.js";
import { Analyzer } from "./semantic.js";
import { analyzeBiTonal } from "./bitonal.js";
import {
  AbuyaActor,
  AbuyaMap,
  AbuyaMutex,
  AbuyaSet,
  AbuyaStream,
  AbuyaTuple,
  AbuyaVal,
  BoundMethod,
  BreakSig,
  Builtin,
  Chan,
  ClassObj,
  ConcurrencyTracker,
  ContinueSig,
  Env,
  FunctionObj,
  Instance,
  InterfaceObj,
  ModuleObj,
  NodeEndpoint,
  ReturnSig,
  StreamClosedSig,
  Task,
  ThrowSig,
  TimeoutSig,
  isNum,
  isolateValue,
  show,
  tname,
  toFloat,
  validKey,
  valuesEqual,
} from "./runtime.js";
import { makeModule, type InterpContext, type TestRunHooks } from "./stdlib.js";

const MAX_DEPTH = 400;

export interface Budget {
  deadline: number;
  timeoutSec: number;
  steps: number;
}

export interface DebugHook {
  onBeforeExec(stmt: A.Stmt, env: Env, depth: number, stack: StackFrame[]): void;
}

export function runtimeHintFor(msg: string): string | undefined {
  if (msg.startsWith("condition must be bool")) {
    return "'ka' and 'kinde' conditions require a boolean ('adier' or 'miriambo', or a comparison like '==', '<', 'moloyo'). Abuya does not coerce ints or strings to bool.";
  }
  if (msg.startsWith("'ok' needs a bool") || msg.startsWith("logical operator needs bool")) {
    return "Logical operators ('kod', 'kata', 'ok') require boolean ('adier'/'miriambo') values.";
  }
  if (msg === "division by zero") {
    return "Check that the divisor is not 0 before using '/', '//', or '%'.";
  }
  if (msg.includes("requires int operands")) {
    return "'//' (floor division) and '%' (modulo) require 'int' operands; use '/' for floating-point division.";
  }
  if (msg.startsWith("repeat count must be an int")) {
    return "'kendo N sa:' requires an integer count N (for example: 'kendo 3 sa:').";
  }
  if (msg.startsWith("cannot iterate over")) {
    return "'kuom item e collection:' can iterate over lists ([...]), strings, tuples, maps, or sets.";
  }
  if (msg.includes("out of bounds")) {
    return "Abuya uses 0-based indexing: valid indices run from 0 to kwan(items) - 1.";
  }
  if (/^key .* not found$/.test(msg)) {
    return "Use 'nigi(map, key)' to check whether a key exists before indexing with map[key].";
  }
  if (msg === "strings and tuples are immutable") {
    return "Strings and tuples cannot be modified in place; use a mutable list '[...]' instead.";
  }
  if (msg.startsWith("stack overflow")) {
    return "Ensure recursive 'tich' functions reach a base case ('dok') before exceeding the call-depth limit (400).";
  }
  if (msg.startsWith("cannot call a value of type")) {
    return "Only 'tich' functions, built-in functions, and 'kido_gik' constructors can be called with '(...)'.";
  }
  if (msg.startsWith("uncaught error:")) {
    return "Wrap code that may throw ('chiw') in 'tem: ... kawo err:' to catch and handle the error.";
  }
  if (msg.includes("permission denied")) {
    return "Access to '@fs' or '@net' requires CLI flags '--allow-fs' or '--allow-net' (disabled in the sandboxed playground).";
  }
  if (msg.startsWith("integer overflow")) {
    return "Abuya integers are 64-bit signed values (-9223372036854775808 to 9223372036854775807).";
  }
  if (msg.startsWith("cannot assign to constant")) {
    return "This binding was declared with 'chik' (constant); declare it with 'ket' if it needs to be reassigned.";
  }
  if (msg.startsWith("undefined name")) {
    return "Declare variables with 'ket name = ...' or constants with 'chik name = ...' before using them.";
  }
  if (msg.startsWith("cannot index")) {
    return "Only lists, tuples, strings, and maps support '[index]' lookup.";
  }
  if (msg.startsWith("index must be int")) {
    return "Lists, strings, and tuples require an integer index (0, 1, 2, ...).";
  }
  if (msg.startsWith("map key must be") || msg.startsWith("set element must be")) {
    return "Map keys and set elements must be hashable values: int, string, or tuples of those.";
  }
  if (msg.startsWith("cannot compare")) {
    return "Relational comparisons ('<', '>', '<=', '>=', 'moloyo') require both sides to be numbers or both sides to be strings.";
  }
  if (msg.startsWith("unsupported operands for")) {
    return "Arithmetic and '+' operators require compatible types (numbers, or matching strings/lists/tuples/sets for '+').";
  }
  if (msg.startsWith("cannot negate")) {
    return "Unary '-' only applies to numeric ('int' or 'float') values.";
  }
  if (msg.startsWith("unknown standard module")) {
    return "Available built-in modules include '@math', '@stats', '@string', '@json', '@bio', '@linalg', '@ml', '@gpu', '@node', '@arch', '@test', '@sqlite', '@fs', '@net'.";
  }
  if (msg.startsWith("data race detected")) {
    return "Protect shared mutable state across concurrent tasks with a 'kiful_tich()' mutex or isolate state inside 'ja_tich' actors.";
  }
  if (msg.startsWith("send to a stopped actor")) {
    return "Ensure the target 'ja_tich' actor has not been stopped via 'node.stop(...)' before sending messages.";
  }
  if (msg.startsWith("unknown node endpoint")) {
    return "Register endpoints with 'node.register(name, actor)' before resolving them via 'node.resolve(address)'.";
  }
  if (msg.startsWith("task failed:")) {
    return "A spawned concurrency task raised an unhandled error.";
  }
  if (msg.includes("does not accept")) {
    return "Check the argument types passed to this built-in Abuya function.";
  }
  if (msg.includes("argument(s), got")) {
    return "Check the number of arguments passed inside '(...)'.";
  }
  if (msg.startsWith("cannot spawn")) {
    return "Pass a 'tich' function, bound method, or built-in function as the first argument to 'cwako_tich'.";
  }
  if (msg.includes("has no member") || msg.startsWith("cannot access member") || msg.startsWith("cannot set member")) {
    return "Check the field, method, or module export name using dot notation ('obj.member').";
  }
  return undefined;
}

function hasYield(stmts: A.Stmt[]): boolean {
  for (const s of stmts) {
    if (s.kind === "Yield") return true;
    if (s.kind === "SeqBlock" && hasYield(s.body)) return true;
    if (s.kind === "If" && (hasYield(s.then) || (s.orelse && hasYield(s.orelse)))) return true;
    if ((s.kind === "While" || s.kind === "Repeat" || s.kind === "For") && hasYield(s.body)) return true;
    if (
      s.kind === "Try" &&
      (hasYield(s.body) || (s.handler && hasYield(s.handler)) || (s.final && hasYield(s.final)))
    ) {
      return true;
    }
    if (s.kind === "Match" && s.cases.some(([, b]) => hasYield(b))) return true;
  }
  return false;
}

export class Interpreter {
  readonly out: (line: string) => void;
  readonly builtinEnv = new Env();
  readonly globals: Env;
  baseDir: string = process.cwd();
  moduleCache = new Map<string, ModuleObj>();
  loading: string[] = [];
  permissions = new Set<string>();
  nodeRegistry = new Map<string, AbuyaActor | Chan>();
  testHooks?: TestRunHooks;
  debugHook?: DebugHook;
  private tracker = new ConcurrencyTracker();
  private taskId = 1;
  private heldMutexes = new Set<AbuyaMutex>();
  private actorErrors = new WeakMap<Chan, string>();
  private depth = 0;
  private stack: StackFrame[] = [];
  private budget: Budget;

  constructor(out?: (line: string) => void, budget?: Budget) {
    this.out = out ?? ((s) => process.stdout.write(s + "\n"));
    this.globals = new Env(this.builtinEnv, "Globals");
    this.budget = budget ?? { deadline: Date.now() + 5000, timeoutSec: 5.0, steps: 0 };

    const impl: Record<string, (args: AbuyaVal[]) => AbuyaVal | Promise<AbuyaVal>> = {
      len: (a) => {
        const v = a[0];
        if (Array.isArray(v) || typeof v === "string") return BigInt(v.length);
        if (v instanceof AbuyaTuple) return BigInt(v.items.length);
        if (v instanceof AbuyaMap || v instanceof AbuyaSet) return BigInt(v.size);
        return this.bad("len", v);
      },
      push: (a) => this.push(a),
      set: (a) => this.mkset(a),
      spawn: (a) => this.bSpawn(a),
      join: (a) => this.bJoin(a),
      chan: (a) => this.bChan(a),
      send: (a) => this.bSend(a),
      recv: (a) => this.bRecv(a),
      close: (a) => this.bClose(a),
      mutex: () => new AbuyaMutex(),
      implements: (a) =>
        a[0] instanceof Instance &&
        a[1] instanceof InterfaceObj &&
        a[0].cls.allIfaces().includes(a[1]),
      keys: (a) => (a[0] instanceof AbuyaMap ? a[0].keys() : this.bad("keys", a[0])),
      has: (a) =>
        (a[0] instanceof AbuyaMap || a[0] instanceof AbuyaSet) && validKey(a[1])
          ? a[0].has(a[1])
          : this.bad("has", a[0]),
      range: (a) => {
        if (typeof a[0] !== "bigint") return this.bad("range", a[0]);
        const n = Number(a[0]);
        if (n > 1_000_000) throw new AbuyaError("runtime", "range limit exceeded", 0, 0);
        const res: AbuyaVal[] = [];
        for (let i = 0; i < n; i++) res.push(BigInt(i));
        return res;
      },
      typeof: (a) => tname(a[0]),
      to_str: (a) => show(a[0]),
      to_int: (a) => {
        const v = a[0];
        if (typeof v === "bigint") return v;
        if (typeof v === "boolean") return v ? 1n : 0n;
        if (typeof v === "number") {
          if (!Number.isFinite(v)) throw new AbuyaError("runtime", "cannot convert non-finite float to int", 0, 0);
          const trunc = BigInt(Math.trunc(v));
          if (trunc < I64_MIN || trunc > I64_MAX) throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
          return trunc;
        }
        if (typeof v === "string") {
          const s = v.trim();
          if (!/^[+-]?\d+$/.test(s)) throw new AbuyaError("runtime", `cannot convert '${v}' to int`, 0, 0);
          const parsed = BigInt(s);
          if (parsed < I64_MIN || parsed > I64_MAX) throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
          return parsed;
        }
        return this.bad("lok_namba", v);
      },
      to_float: (a) => {
        const v = a[0];
        if (typeof v === "number") return v;
        if (typeof v === "bigint") return Number(v);
        if (typeof v === "boolean") return v ? 1.0 : 0.0;
        if (typeof v === "string") {
          const s = v.trim();
          const n = s ? Number(s) : Number.NaN;
          if (!Number.isFinite(n)) throw new AbuyaError("runtime", `cannot convert '${v}' to float`, 0, 0);
          return n;
        }
        return this.bad("lok_ratong", v);
      },
      to_bool: (a) => {
        const v = a[0];
        if (v === null) return false;
        if (typeof v === "boolean") return v;
        if (typeof v === "bigint") return v !== 0n;
        if (typeof v === "number") return v !== 0 && !Number.isNaN(v);
        if (typeof v === "string" || Array.isArray(v)) return v.length > 0;
        if (v instanceof AbuyaTuple) return v.items.length > 0;
        if (v instanceof AbuyaMap || v instanceof AbuyaSet) return v.size > 0;
        return true;
      },
      abs: (a) => {
        const v = a[0];
        if (!isNum(v)) return this.bad("duong_mar", v);
        if (typeof v === "bigint") {
          if (v === I64_MIN) throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
          return v < 0n ? -v : v;
        }
        return Math.abs(v);
      },
      min: (a) => this.extremum("matin_moloyo", a, -1),
      max: (a) => this.extremum("maduong_moloyo", a, 1),
      sum: (a) => {
        const v = a[0];
        const items = Array.isArray(v) ? v : v instanceof AbuyaTuple ? v.items : null;
        if (!items) return this.bad("riwo_kwan", v);
        let allInt = true;
        let intSum = 0n;
        let floatSum = 0;
        for (const x of items) {
          if (!isNum(x)) return this.bad("riwo_kwan", x);
          if (typeof x === "bigint" && allInt) {
            intSum += x;
          } else {
            if (allInt) {
              floatSum = Number(intSum);
              allInt = false;
            }
            floatSum += toFloat(x);
          }
        }
        if (allInt && (intSum < I64_MIN || intSum > I64_MAX)) {
          throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
        }
        return allInt ? intSum : floatSum;
      },
      sorted: (a) => {
        const items = this.seqItems("chan_maber", a[0]);
        if (items.length <= 1) return items;
        const allStr = items.every((x) => typeof x === "string");
        const allNums = items.every((x) => isNum(x));
        if (!allStr && !allNums) {
          throw new AbuyaError("runtime", "chan_maber needs all numbers or all strings", 0, 0);
        }
        return items.sort((x, y) => {
          if (allStr) return (x as string) < (y as string) ? -1 : (x as string) > (y as string) ? 1 : 0;
          if (typeof x === "bigint" && typeof y === "bigint") return x < y ? -1 : x > y ? 1 : 0;
          return toFloat(x as number | bigint) - toFloat(y as number | bigint);
        });
      },
      reversed: (a) => {
        const v = a[0];
        if (typeof v === "string") return Array.from(v).reverse().join("");
        if (Array.isArray(v)) return v.slice().reverse();
        if (v instanceof AbuyaTuple) return new AbuyaTuple(v.items.slice().reverse());
        return this.bad("lok_chien", v);
      },
      enumerate: (a) => {
        const items = this.seqItems("kwan_achiel", a[0]);
        return items.map((item, idx) => new AbuyaTuple([BigInt(idx), item]));
      },
      zip: (a) => {
        const left = this.seqItems("riwo_ariyo", a[0]);
        const right = this.seqItems("riwo_ariyo", a[1]);
        const n = Math.min(left.length, right.length);
        const out: AbuyaVal[] = [];
        for (let i = 0; i < n; i++) out.push(new AbuyaTuple([left[i], right[i]]));
        return out;
      },
      chr: (a) => {
        if (typeof a[0] !== "bigint") return this.bad("kido_ndiko", a[0]);
        if (a[0] < 0n || a[0] > 0x10ffffn) throw new AbuyaError("runtime", "codepoint out of Unicode range (0..1114111)", 0, 0);
        return String.fromCodePoint(Number(a[0]));
      },
      ord: (a) => {
        if (typeof a[0] !== "string") return this.bad("namba_ndiko", a[0]);
        const chars = Array.from(a[0]);
        if (chars.length !== 1) throw new AbuyaError("runtime", "namba_ndiko expects a single-character string", 0, 0);
        return BigInt(chars[0].codePointAt(0)!);
      },
      filter: (a) => this.bFilter(a),
      map: (a) => this.bMap(a),
      take: (a) => this.bTake(a),
      collect: (a) => this.bCollect(a),
      actor: (a) => this.bActor(a),
      send_to: (a) => this.bSendTo(a),
      ask: (a) => this.bAsk(a),
      bi_tonal: (a) => this.bBiTonal(a),
    };

    this.builtinEnv.vars.set("chwech", [
      new Builtin("chwech", [0, 1000], async (args) => {
        if (args.length === 0) return [];
        if (args.length === 1) {
          const v = args[0];
          if (v instanceof AbuyaStream) return await this.drainStream(v);
          if (v instanceof AbuyaMap) return v.keys();
          if (Array.isArray(v)) return v.slice();
          if (typeof v === "string") return Array.from(v);
          if (v instanceof AbuyaTuple) return v.items.slice();
          if (v instanceof AbuyaSet) return v.values();
          return [v];
        }
        return args.slice();
      }),
      true,
    ]);

    for (const [concept, [term, arity]] of loadBuiltins().entries()) {
      this.builtinEnv.vars.set(term, [new Builtin(term, arity, impl[concept]), true]);
    }
    for (const { alias, concept, arity } of loadBuiltinAliases()) {
      if (!this.builtinEnv.vars.has(alias) && impl[concept]) {
        this.builtinEnv.vars.set(alias, [new Builtin(alias, arity, impl[concept]), true]);
      }
    }
  }

  private seqItems(name: string, v: AbuyaVal): AbuyaVal[] {
    if (Array.isArray(v)) return v.slice();
    if (typeof v === "string") return Array.from(v);
    if (v instanceof AbuyaTuple) return v.items.slice();
    if (v instanceof AbuyaSet) return v.values();
    return this.bad(name, v);
  }

  private extremum(name: string, a: AbuyaVal[], dir: -1 | 1): AbuyaVal {
    const items = a.length === 1 && (Array.isArray(a[0]) || a[0] instanceof AbuyaTuple)
      ? (Array.isArray(a[0]) ? a[0] : a[0].items)
      : a;
    if (items.length === 0) throw new AbuyaError("runtime", `${name} needs at least one value`, 0, 0);
    const allStr = items.every((x) => typeof x === "string");
    const allNums = items.every((x) => isNum(x));
    if (!allStr && !allNums) throw new AbuyaError("runtime", `${name} needs all numbers or all strings`, 0, 0);
    let best = items[0];
    for (let i = 1; i < items.length; i++) {
      const cur = items[i];
      const cmp = allStr
        ? ((cur as string) < (best as string) ? -1 : (cur as string) > (best as string) ? 1 : 0)
        : (typeof cur === "bigint" && typeof best === "bigint"
            ? (cur < best ? -1 : cur > best ? 1 : 0)
            : (toFloat(cur as number | bigint) < toFloat(best as number | bigint)
                ? -1
                : toFloat(cur as number | bigint) > toFloat(best as number | bigint)
                  ? 1
                  : 0));
      if (cmp === dir) best = cur;
    }
    return best;
  }

  private async tick(): Promise<void> {
    this.budget.steps += 1;
    if ((this.budget.steps & 2047) === 0) {
      if (Date.now() > this.budget.deadline) {
        throw new TimeoutSig(this.budget.timeoutSec);
      }
      await new Promise<void>((r) => setImmediate(r));
    }
  }

  private assertSafe(obj: object, desc: string): void {
    try {
      this.tracker.assertSafeMutation(obj, this.taskId, this.heldMutexes, desc);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new AbuyaError("runtime", msg, 0, 0, runtimeHintFor(msg));
    }
  }

  private async drainStream(stream: AbuyaStream): Promise<AbuyaVal[]> {
    const out: AbuyaVal[] = [];
    try {
      while (true) {
        await this.tick();
        const step = await stream.next();
        if (step.done) break;
        out.push(step.value);
      }
    } finally {
      stream.close();
    }
    return out;
  }

  private needCallable(fn: AbuyaVal, name: string): void {
    if (!(fn instanceof FunctionObj || fn instanceof BoundMethod || fn instanceof Builtin)) {
      throw new AbuyaError("runtime", `'${name}' needs a callable function, got ${tname(fn)}`, 0, 0);
    }
  }

  private async bFilter(a: AbuyaVal[]): Promise<AbuyaVal> {
    const seq = a[0];
    const pred = a[1];
    this.needCallable(pred, "yiero");
    if (seq instanceof AbuyaStream) {
      return new AbuyaStream(async (out) => {
        try {
          while (true) {
            const step = await seq.next();
            if (step.done) break;
            const keep = await this.callValue(pred, [step.value], { line: 0, col: 0 });
            if (typeof keep !== "boolean") {
              throw new AbuyaError("runtime", `yiero predicate must return bool, got ${tname(keep)}`, 0, 0);
            }
            if (keep) await out.yieldValue(step.value);
          }
        } finally {
          seq.close();
        }
      });
    }
    const items = this.seqItems("yiero", seq);
    const out: AbuyaVal[] = [];
    for (const item of items) {
      const keep = await this.callValue(pred, [item], { line: 0, col: 0 });
      if (typeof keep !== "boolean") {
        throw new AbuyaError("runtime", `yiero predicate must return bool, got ${tname(keep)}`, 0, 0);
      }
      if (keep) out.push(item);
    }
    return out;
  }

  private async bMap(a: AbuyaVal[]): Promise<AbuyaVal> {
    const seq = a[0];
    const fn = a[1];
    this.needCallable(fn, "loko_gi");
    if (seq instanceof AbuyaStream) {
      return new AbuyaStream(async (out) => {
        try {
          while (true) {
            const step = await seq.next();
            if (step.done) break;
            const mapped = await this.callValue(fn, [step.value], { line: 0, col: 0 });
            await out.yieldValue(mapped);
          }
        } finally {
          seq.close();
        }
      });
    }
    const items = this.seqItems("loko_gi", seq);
    const out: AbuyaVal[] = [];
    for (const item of items) {
      out.push(await this.callValue(fn, [item], { line: 0, col: 0 }));
    }
    return out;
  }

  private bTake(a: AbuyaVal[]): AbuyaVal {
    const seq = a[0];
    const countVal = a[1];
    if (typeof countVal !== "bigint" || countVal < 0n) {
      throw new AbuyaError("runtime", `kaw count must be a non-negative int, got ${tname(countVal)}`, 0, 0);
    }
    const limit = Number(countVal);
    if (seq instanceof AbuyaStream) {
      return new AbuyaStream(async (out) => {
        try {
          for (let i = 0; i < limit; i++) {
            const step = await seq.next();
            if (step.done) break;
            await out.yieldValue(step.value);
          }
        } finally {
          seq.close();
        }
      });
    }
    return this.seqItems("kaw", seq).slice(0, limit);
  }

  private async bCollect(a: AbuyaVal[]): Promise<AbuyaVal> {
    const seq = a[0];
    if (seq instanceof AbuyaStream) return await this.drainStream(seq);
    if (seq instanceof AbuyaMap) return seq.keys();
    return this.seqItems("chok", seq);
  }

  private bActor(a: AbuyaVal[]): AbuyaVal {
    const handler = a[0];
    this.needCallable(handler, "ja_tich");
    const initState = a.length > 1 ? a[1] : null;
    const actorName = handler instanceof FunctionObj ? handler.def.name : handler instanceof Builtin ? handler.name : "actor";
    const actor = new AbuyaActor(actorName, initState);
    const child = this.fork();
    actor.promise = (async () => {
      while (true) {
        const env = await actor.dequeue();
        if (!env) break;
        try {
          const arity =
            handler instanceof FunctionObj
              ? handler.def.params.length
              : 2;
          const callArgs = arity === 0 ? [] : arity === 1 ? [env.payload] : [actor.state, env.payload];
          const res = await child.callValue(handler, callArgs, { line: 0, col: 0 });
          let replyVal: AbuyaVal;
          if (res instanceof AbuyaTuple && res.items.length === 2) {
            actor.state = isolateValue(res.items[0]);
            replyVal = isolateValue(res.items[1]);
          } else {
            actor.state = isolateValue(res);
            replyVal = actor.state;
          }
          if (env.reply) {
            await env.reply.send(replyVal);
          }
        } catch (ex) {
          const errMsg = ex instanceof ThrowSig ? show(ex.value) : ex instanceof AbuyaError ? ex.msg : ex instanceof Error ? ex.message : String(ex);
          if (env.reply) {
            this.actorErrors.set(env.reply, errMsg);
            env.reply.close();
          }
        }
      }
    })();
    return actor;
  }

  private async bSendTo(a: AbuyaVal[]): Promise<AbuyaVal> {
    const target = a[0];
    const msg = a[1];
    if (target instanceof AbuyaActor) {
      target.enqueue(msg, null);
      return null;
    }
    if (target instanceof Chan) {
      await target.send(msg);
      return null;
    }
    if (target instanceof NodeEndpoint) {
      if (target.target instanceof AbuyaActor) {
        target.target.enqueue(msg, null);
        return null;
      }
      if (target.target instanceof Chan) {
        await target.target.send(msg);
        return null;
      }
      if (target.remoteUrl) {
        if (!this.permissions.has("net")) {
          throw new AbuyaError("runtime", "permission denied: this operation needs --allow-net", 0, 0);
        }
        await fetch(target.remoteUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ payload: msg }, (_k, v) => (typeof v === "bigint" ? Number(v) : v)),
          signal: AbortSignal.timeout(5000),
        });
        return null;
      }
    }
    return this.bad("or_ni", target);
  }

  private async bAsk(a: AbuyaVal[]): Promise<AbuyaVal> {
    const rawTarget = a[0];
    const msg = a[1];
    if (rawTarget instanceof NodeEndpoint && rawTarget.remoteUrl) {
      if (!this.permissions.has("net")) {
        throw new AbuyaError("runtime", "permission denied: this operation needs --allow-net", 0, 0);
      }
      const res = await fetch(rawTarget.remoteUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ask: true, payload: msg }, (_k, v) => (typeof v === "bigint" ? Number(v) : v)),
        signal: AbortSignal.timeout(5000),
      });
      return await res.text();
    }
    const actor = rawTarget instanceof NodeEndpoint ? rawTarget.target : rawTarget;
    if (!(actor instanceof AbuyaActor)) {
      return this.bad("yud_ka", rawTarget);
    }
    const reply = new Chan(1);
    actor.enqueue(msg, reply);
    const val = await reply.recv();
    const errMsg = this.actorErrors.get(reply);
    if (errMsg !== undefined) {
      throw new AbuyaError("runtime", `actor '${actor.name}' failed: ${errMsg}`, 0, 0);
    }
    return val;
  }

  private bBiTonal(a: AbuyaVal[]): AbuyaVal {
    if (typeof a[0] !== "string") return this.bad("kit_dwol", a[0]);
    const prof = analyzeBiTonal(a[0]);
    const m = new AbuyaMap();
    m.set("name", prof.name);
    m.set("tone", prof.tone);
    m.set("atr", prof.atr);
    m.set("mutability", prof.mutability);
    m.set("effect", prof.effect);
    m.set("markers", prof.markers);
    return m;
  }

  private push(a: AbuyaVal[]): AbuyaVal {
    if (Array.isArray(a[0])) {
      this.assertSafe(a[0], "list");
      a[0].push(a[1]);
      return null;
    }
    if (a[0] instanceof AbuyaSet) {
      if (!validKey(a[1])) {
        throw new AbuyaError("runtime", "set element must be int, string or tuple of those", 0, 0);
      }
      this.assertSafe(a[0], "set");
      a[0].add(a[1]);
      return null;
    }
    return this.bad("push", a[0]);
  }

  private mkset(a: AbuyaVal[]): AbuyaVal {
    let items: AbuyaVal[] = [];
    if (a.length > 0) {
      const v = a[0];
      if (Array.isArray(v)) items = v;
      else if (v instanceof AbuyaTuple) items = v.items;
      else if (typeof v === "string") items = Array.from(v);
      else if (v instanceof AbuyaSet) items = v.values();
      else return this.bad("set", v);
    }
    if (!items.every(validKey)) {
      throw new AbuyaError("runtime", "set element must be int, string or tuple of those", 0, 0);
    }
    const out = new AbuyaSet(items);
    this.tracker.claim(out, this.taskId);
    return out;
  }

  private fork(): Interpreter {
    const c = new Interpreter(this.out, this.budget);
    (c as unknown as { builtinEnv: Env; globals: Env }).builtinEnv = this.builtinEnv;
    (c as unknown as { globals: Env }).globals = this.globals;
    c.baseDir = this.baseDir;
    c.moduleCache = this.moduleCache;
    c.permissions = this.permissions;
    c.nodeRegistry = this.nodeRegistry;
    c.tracker = this.tracker;
    c.actorErrors = this.actorErrors;
    c.taskId = this.tracker.nextTaskId++;
    return c;
  }

  private bSpawn(a: AbuyaVal[]): AbuyaVal {
    const fn = a[0];
    const args = a.slice(1).map((x) => isolateValue(x));
    if (!(fn instanceof FunctionObj || fn instanceof BoundMethod || fn instanceof Builtin)) {
      throw new AbuyaError("runtime", `cannot spawn a value of type ${tname(fn)}`, 0, 0);
    }
    const task = new Task();
    const child = this.fork();
    this.tracker.activeTasks++;
    task.promise = (async () => {
      try {
        task.result = await child.callValue(fn, args, { line: 0, col: 0 });
      } catch (ex) {
        if (ex instanceof ThrowSig) task.error = show(ex.value);
        else if (ex instanceof AbuyaError) task.error = ex.msg;
        else if (ex instanceof TimeoutSig) throw ex;
        else task.error = ex instanceof Error ? ex.message : String(ex);
      } finally {
        this.tracker.activeTasks--;
      }
    })();
    return task;
  }

  private async bJoin(a: AbuyaVal[]): Promise<AbuyaVal> {
    const t = a[0];
    if (!(t instanceof Task)) return this.bad("join", t);
    if (t.promise) await t.promise;
    if (t.error !== null) {
      const msg = `task failed: ${t.error}`;
      throw new AbuyaError("runtime", msg, 0, 0, runtimeHintFor(msg));
    }
    return t.result;
  }

  private bChan(a: AbuyaVal[]): AbuyaVal {
    const n = a.length > 0 ? a[0] : 0n;
    if (typeof n !== "bigint" || n < 0n) {
      throw new AbuyaError("runtime", "channel capacity must be a non-negative int", 0, 0);
    }
    return new Chan(Number(n));
  }

  private async bSend(a: AbuyaVal[]): Promise<AbuyaVal> {
    const ch = a[0];
    if (!(ch instanceof Chan)) return this.bad("send", ch);
    try {
      await ch.send(a[1]);
      return null;
    } catch (e) {
      throw new AbuyaError("runtime", e instanceof Error ? e.message : String(e), 0, 0);
    }
  }

  private async bRecv(a: AbuyaVal[]): Promise<AbuyaVal> {
    const ch = a[0];
    if (!(ch instanceof Chan)) return this.bad("recv", ch);
    try {
      return await ch.recv();
    } catch (e) {
      throw new AbuyaError("runtime", e instanceof Error ? e.message : String(e), 0, 0);
    }
  }

  private bClose(a: AbuyaVal[]): AbuyaVal {
    const ch = a[0];
    if (!(ch instanceof Chan)) return this.bad("close", ch);
    ch.close();
    return null;
  }

  private bad(name: string, v: AbuyaVal): never {
    const msg = `'${name}' does not accept ${tname(v)}`;
    throw new AbuyaError("runtime", msg, 0, 0, runtimeHintFor(msg));
  }

  private err(n: A.Pos, msg: string, hint?: string): AbuyaError {
    const e = new AbuyaError("runtime", msg, n.line, n.col, hint ?? runtimeHintFor(msg), this.stack.slice());
    if (n.file) e.file = n.file;
    return e;
  }

  async run(program: A.Program, echo = false): Promise<void> {
    try {
      await this.runInner(program, echo);
    } catch (ex) {
      if (ex instanceof ThrowSig) {
        const msg = `uncaught error: ${show(ex.value)}`;
        const err = new AbuyaError("runtime", msg, ex.node.line, ex.node.col, runtimeHintFor(msg), ex.stack);
        if (ex.node.file) err.file = ex.node.file;
        throw err;
      }
      throw ex;
    }
  }

  private async runInner(program: A.Program, echo: boolean): Promise<void> {
    this.hoist(program.body, this.globals);
    for (const s of program.body) {
      if (echo && s.kind === "ExprStmt") {
        const v = await this.eval(s.expr, this.globals);
        if (v !== null) this.out(show(v));
      } else {
        await this.exec(s, this.globals);
      }
    }
  }

  private hoist(stmts: A.Stmt[], env: Env): void {
    for (const s of stmts) {
      if (s.kind === "FuncDef") {
        env.vars.set(s.name, [new FunctionObj(s, env), false]);
      }
    }
  }

  private async block(stmts: A.Stmt[], env: Env, stream: AbuyaStream | null = null): Promise<void> {
    const local = new Env(env);
    this.hoist(stmts, local);
    for (const s of stmts) {
      await this.exec(s, local, stream);
    }
  }

  private async exec(s: A.Stmt, env: Env, stream: AbuyaStream | null = null): Promise<void> {
    await this.tick();
    if (this.debugHook) {
      this.debugHook.onBeforeExec(s, env, this.depth, this.stack);
    }
    switch (s.kind) {
      case "Let": {
        const val = await this.eval(s.value, env);
        if (!s.const) this.tracker.claim(env.slot(s.name), this.taskId);
        if (val !== null && typeof val === "object") this.tracker.claim(val, this.taskId);
        env.vars.set(s.name, [val, s.const]);
        break;
      }
      case "Assign": {
        const v = await this.eval(s.value, env);
        const e = env.find(s.name);
        if (!e) throw this.err(s, `undefined name '${s.name}'`);
        if (e.vars.get(s.name)![1]) throw this.err(s, `cannot assign to constant '${s.name}'`);
        this.assertSafe(e.slot(s.name), `variable '${s.name}'`);
        if (v !== null && typeof v === "object") this.tracker.claim(v, this.taskId);
        e.vars.set(s.name, [v, false]);
        break;
      }
      case "Print": {
        const parts: string[] = [];
        for (const a of s.args) parts.push(show(await this.eval(a, env)));
        this.out(parts.join(" "));
        break;
      }
      case "If":
        if (await this.cond(s.cond, env)) {
          await this.block(s.then, env, stream);
        } else if (s.orelse !== null) {
          await this.block(s.orelse, env, stream);
        }
        break;
      case "SeqBlock":
        await this.block(s.body, env, stream);
        break;
      case "While":
        while (await this.cond(s.cond, env)) {
          try {
            await this.block(s.body, env, stream);
          } catch (ex) {
            if (ex instanceof BreakSig) break;
            if (ex instanceof ContinueSig) {
              if (this.debugHook) this.debugHook.onBeforeExec(s, env, this.depth, this.stack);
              continue;
            }
            throw ex;
          }
          if (this.debugHook) {
            this.debugHook.onBeforeExec(s, env, this.depth, this.stack);
          }
        }
        break;
      case "Repeat": {
        const n = await this.eval(s.count, env);
        if (typeof n !== "bigint") {
          throw this.err(s, `repeat count must be an int, got ${tname(n)}`);
        }
        const count = n > 0n ? n : 0n;
        for (let i = 0n; i < count; i++) {
          try {
            await this.block(s.body, env, stream);
          } catch (ex) {
            if (ex instanceof BreakSig) break;
            if (ex instanceof ContinueSig) continue;
            throw ex;
          }
        }
        break;
      }
      case "For": {
        const it = await this.eval(s.iterable, env);
        if (it instanceof AbuyaStream) {
          let idx = 0;
          try {
            while (true) {
              await this.tick();
              const step = await it.next();
              if (step.done) break;
              const local = new Env(env, `kuom ${s.var}`);
              local.vars.set(s.var, [step.value, false]);
              if (idx > 0 && this.debugHook) {
                this.debugHook.onBeforeExec(s, local, this.depth, this.stack);
              }
              idx++;
              try {
                await this.block(s.body, local, stream);
              } catch (ex) {
                if (ex instanceof BreakSig) break;
                if (ex instanceof ContinueSig) continue;
                throw ex;
              }
            }
          } finally {
            it.close();
          }
          break;
        }
        let items: AbuyaVal[];
        if (Array.isArray(it)) items = it.slice();
        else if (typeof it === "string") items = Array.from(it);
        else if (it instanceof AbuyaMap) items = it.keys();
        else if (it instanceof AbuyaTuple) items = it.items.slice();
        else if (it instanceof AbuyaSet) items = it.values();
        else throw this.err(s, `cannot iterate over ${tname(it)}`);

        for (let idx = 0; idx < items.length; idx++) {
          const item = items[idx];
          const local = new Env(env, `kuom ${s.var}`);
          local.vars.set(s.var, [item, false]);
          if (idx > 0 && this.debugHook) {
            this.debugHook.onBeforeExec(s, local, this.depth, this.stack);
          }
          try {
            await this.block(s.body, local, stream);
          } catch (ex) {
            if (ex instanceof BreakSig) break;
            if (ex instanceof ContinueSig) continue;
            throw ex;
          }
        }
        break;
      }
      case "IndexAssign": {
        const t = await this.eval(s.target, env);
        const ix = await this.index(s, t, await this.eval(s.index, env), true);
        const val = await this.eval(s.value, env);
        if (t instanceof AbuyaMap) {
          this.assertSafe(t, "map");
          t.set(ix as AbuyaVal, val);
        } else if (Array.isArray(t)) {
          this.assertSafe(t, "list");
          t[ix as number] = val;
        }
        break;
      }
      case "Throw":
        throw new ThrowSig(await this.eval(s.value, env), s, this.stack.slice());
      case "Try":
        await this.execTry(s, env, stream);
        break;
      case "MemberAssign": {
        const t = await this.eval(s.target, env);
        if (!(t instanceof Instance)) throw this.err(s, `cannot set member of ${tname(t)}`);
        this.assertSafe(t, `object '${t.cls.name}'`);
        t.fields.set(s.name, await this.eval(s.value, env));
        break;
      }
      case "InterfaceDef":
        env.vars.set(s.name, [new InterfaceObj(s.name, new Map(s.methods)), true]);
        break;
      case "ClassDef": {
        let base: ClassObj | null = null;
        const ifs: InterfaceObj[] = [];
        const bases = [...(s.base !== null ? [s.base] : []), ...s.ifaces];
        for (const b of bases) {
          const v = await this.eval(b, env);
          if (v instanceof InterfaceObj) ifs.push(v);
          else if (v instanceof ClassObj) {
            if (base !== null) throw this.err(s, "a class can have only one base class");
            base = v;
          } else {
            throw this.err(s, `'${b.name}' is not a class or interface`);
          }
        }
        const methods = new Map<string, FunctionObj>();
        for (const m of s.methods) methods.set(m.name, new FunctionObj(m, env));
        const cls = new ClassObj(s.name, base, methods);
        cls.ifaces = ifs;
        for (const iface of ifs) {
          for (const [mn, n] of iface.methods.entries()) {
            const f = cls.find(mn);
            if (!f || f.def.params.length !== n) {
              throw this.err(
                s,
                `class '${s.name}' does not implement '${mn}' (${n} parameter(s)) required by interface '${iface.name}'`,
              );
            }
          }
        }
        env.vars.set(s.name, [cls, true]);
        break;
      }
      case "Match": {
        const v = await this.eval(s.subject, env);
        for (const [pat, body] of s.cases) {
          const b = new Map<string, AbuyaVal>();
          if (this.matchPat(pat, v, b)) {
            const local = new Env(env, "pimo");
            for (const [k, x] of b.entries()) local.vars.set(k, [x, false]);
            await this.block(body, local, stream);
            break;
          }
        }
        break;
      }
      case "Import":
        await this.doImport(s, env);
        break;
      case "FuncDef":
        break;
      case "Return":
        throw new ReturnSig(s.value !== null ? await this.eval(s.value, env) : null);
      case "Yield": {
        if (!stream) {
          throw this.err(s, "'yield' ('miyo') outside of a coroutine stream function");
        }
        const yv = s.value !== null ? await this.eval(s.value, env) : null;
        await stream.yieldValue(yv);
        break;
      }
      case "Break":
        throw new BreakSig();
      case "Continue":
        throw new ContinueSig();
      case "ExprStmt":
        await this.eval(s.expr, env);
        break;
    }
  }

  private async index(n: A.Pos, t: AbuyaVal, i: AbuyaVal, assign = false): Promise<number | AbuyaVal> {
    if (t instanceof AbuyaMap) {
      if (!validKey(i)) {
        throw this.err(n, `map key must be int, string or tuple of those, got ${tname(i)}`);
      }
      if (!assign && !t.has(i)) {
        throw this.err(n, `key ${typeof i === "string" ? `'${i}'` : show(i)} not found`);
      }
      return i;
    }
    if (!Array.isArray(t) && typeof t !== "string" && !(t instanceof AbuyaTuple)) {
      throw this.err(n, `cannot index ${tname(t)}`);
    }
    if ((typeof t === "string" || t instanceof AbuyaTuple) && assign) {
      throw this.err(n, "strings and tuples are immutable");
    }
    if (typeof i !== "bigint") {
      throw this.err(n, `index must be int, got ${tname(i)}`);
    }
    const len = t instanceof AbuyaTuple ? t.items.length : t.length;
    if (i < 0n || i >= BigInt(len)) {
      throw this.err(n, `index ${i} out of bounds (length ${len})`);
    }
    return Number(i);
  }

  private async execTry(s: A.Try, env: Env, stream: AbuyaStream | null = null): Promise<void> {
    try {
      try {
        await this.block(s.body, env, stream);
      } catch (ex) {
        if (!(ex instanceof ThrowSig) && !(ex instanceof AbuyaError)) throw ex;
        if (s.handler === null || s.var === null) throw ex;
        let val: AbuyaVal;
        if (ex instanceof AbuyaError) {
          if (ex.kind !== "runtime") throw ex;
          val = ex.msg;
        } else {
          val = ex.value;
        }
        const local = new Env(env, `kawo ${s.var}`);
        local.vars.set(s.var, [val, false]);
        await this.block(s.handler, local, stream);
      }
    } finally {
      if (s.final !== null) {
        await this.block(s.final, env, stream);
      }
    }
  }

  private matchPat(p: A.Pattern, v: AbuyaVal, binds: Map<string, AbuyaVal>): boolean {
    if (p.kind === "PLit") return valuesEqual(p.value, v);
    if (p.kind === "PBind") {
      if (p.name) binds.set(p.name, v);
      return true;
    }
    if (p.kind === "PSeq") {
      if (p.seqKind === "list") {
        if (!Array.isArray(v) || v.length !== p.items.length) return false;
        return p.items.every((it, idx) => this.matchPat(it, v[idx], binds));
      } else {
        if (!(v instanceof AbuyaTuple) || v.items.length !== p.items.length) return false;
        return p.items.every((it, idx) => this.matchPat(it, v.items[idx], binds));
      }
    }
    return p.alts.some((alt) => this.matchPat(alt, v, binds));
  }

  private async doImport(s: A.Import, env: Env): Promise<void> {
    if (s.path.startsWith("@")) {
      const mod = makeModule(s.path.slice(1), {
        permissions: this.permissions,
        nodeRegistry: this.nodeRegistry,
        callValue: (fn, args, pos) => this.callValue(fn, args, pos),
        testHooks: this.testHooks,
      });
      if (!mod) throw this.err(s, `unknown standard module '${s.path}'`);
      env.vars.set(s.alias, [mod, true]);
      return;
    }
    const p = path.resolve(this.baseDir, s.path);
    if (this.loading.includes(p)) {
      throw this.err(s, `circular import of '${s.path}'`);
    }
    let mod = this.moduleCache.get(p);
    if (!mod) {
      let src: string;
      try {
        src = fs.readFileSync(p, "utf-8");
      } catch (ex) {
        throw this.err(s, `cannot read module '${s.path}': ${ex instanceof Error ? ex.message : String(ex)}`);
      }
      try {
        const prog = parse(tokenize(src));
        const an = new Analyzer();
        an.analyze(prog);
        if (an.errors.length > 0) throw an.errors[0];
        const sub = new Interpreter(this.out, this.budget);
        sub.baseDir = path.dirname(p);
        sub.moduleCache = this.moduleCache;
        sub.loading = this.loading;
        sub.permissions = this.permissions;
        sub.nodeRegistry = this.nodeRegistry;
        sub.tracker = this.tracker;
        sub.actorErrors = this.actorErrors;
        this.loading.push(p);
        try {
          await sub.run(prog);
        } finally {
          this.loading.pop();
        }
        mod = new ModuleObj(s.alias, sub.globals);
        this.moduleCache.set(p, mod);
      } catch (ce) {
        if (ce instanceof AbuyaError) {
          throw this.err(s, `in module '${s.path}' line ${ce.line}: ${ce.msg}`, ce.hint ?? runtimeHintFor(ce.msg));
        }
        throw ce;
      }
    }
    env.vars.set(s.alias, [mod, true]);
  }

  private async cond(e: A.Expr, env: Env): Promise<boolean> {
    const v = await this.eval(e, env);
    if (typeof v !== "boolean") throw this.err(e, `condition must be bool, got ${tname(v)}`);
    return v;
  }

  private chk(n: A.Pos, v: bigint): bigint {
    if (v < I64_MIN || v > I64_MAX) {
      throw this.err(n, "integer overflow (64-bit signed)");
    }
    return v;
  }

  private async eval(e: A.Expr, env: Env): Promise<AbuyaVal> {
    switch (e.kind) {
      case "Num":
      case "Str":
      case "Bool":
        return e.value;
      case "Null":
        return null;
      case "Name": {
        const f = env.find(e.name);
        if (!f) throw this.err(e, `undefined name '${e.name}'`);
        const [val, isConst] = f.vars.get(e.name)!;
        if (!isConst) this.tracker.noteRead(f.slot(e.name), this.taskId, this.heldMutexes);
        if (val !== null && typeof val === "object") {
          this.tracker.noteRead(val, this.taskId, this.heldMutexes);
        }
        return val;
      }
      case "Unary": {
        const v = await this.eval(e.operand, env);
        if (e.op === "not") {
          if (typeof v !== "boolean") throw this.err(e, `'ok' needs a bool, got ${tname(v)}`);
          return !v;
        }
        if (!isNum(v)) throw this.err(e, `cannot negate ${tname(v)}`);
        return typeof v === "bigint" ? this.chk(e, -v) : -v;
      }
      case "MapLit": {
        const m = new AbuyaMap();
        for (const [k, val] of e.pairs) {
          const kk = await this.eval(k, env);
          if (!validKey(kk)) {
            throw this.err(k, `map key must be int, string or tuple of those, got ${tname(kk)}`);
          }
          m.set(kk, await this.eval(val, env));
        }
        this.tracker.claim(m, this.taskId);
        return m;
      }
      case "Member": {
        const t = await this.eval(e.target, env);
        if (t instanceof Instance) {
          this.tracker.noteRead(t, this.taskId, this.heldMutexes);
          if (t.fields.has(e.name)) return t.fields.get(e.name)!;
          const m = t.cls.find(e.name);
          if (!m) throw this.err(e, `object of class '${t.cls.name}' has no member '${e.name}'`);
          return new BoundMethod(t, m);
        }
        if (t instanceof ClassObj) {
          const m = t.find(e.name);
          if (!m) throw this.err(e, `class '${t.name}' has no member '${e.name}'`);
          return m;
        }
        if (t instanceof AbuyaMutex) {
          if (e.name === "lor" || e.name === "lock") {
            return new Builtin(e.name, 0, async () => {
              await t.acquire();
              this.heldMutexes.add(t);
              return null;
            });
          }
          if (e.name === "yaw" || e.name === "unlock") {
            return new Builtin(e.name, 0, () => {
              this.heldMutexes.delete(t);
              t.release();
              return null;
            });
          }
          if (e.name === "tiyo_gi" || e.name === "with_lock") {
            return new Builtin(e.name, 1, async (args) => {
              await t.acquire();
              this.heldMutexes.add(t);
              try {
                return await this.callValue(args[0], [], e);
              } finally {
                this.heldMutexes.delete(t);
                t.release();
              }
            });
          }
          throw this.err(e, `mutex has no member '${e.name}'`);
        }
        if (!(t instanceof ModuleObj)) throw this.err(e, `cannot access member of ${tname(t)}`);
        const hit = t.env.vars.get(e.name);
        if (!hit) throw this.err(e, `module '${t.name}' has no member '${e.name}'`);
        return hit[0];
      }
      case "Await": {
        const v = await this.eval(e.expr, env);
        if (v instanceof Task) {
          if (v.promise) await v.promise;
          if (v.error !== null) {
            throw this.err(e, `task failed: ${v.error}`);
          }
          return v.result;
        }
        if (Array.isArray(v) && v.every((x) => x instanceof Task)) {
          const out: AbuyaVal[] = [];
          for (const t of v) {
            const task = t as Task;
            if (task.promise) await task.promise;
            if (task.error !== null) {
              throw this.err(e, `task failed: ${task.error}`);
            }
            out.push(task.result);
          }
          return out;
        }
        return v;
      }
      case "TupleLit": {
        const items: AbuyaVal[] = [];
        for (const i of e.items) items.push(await this.eval(i, env));
        return new AbuyaTuple(items);
      }
      case "SetLit": {
        const items: AbuyaVal[] = [];
        for (const i of e.items) {
          const it = await this.eval(i, env);
          if (!validKey(it)) throw this.err(i, "set element must be int, string or tuple of those");
          items.push(it);
        }
        const sObj = new AbuyaSet(items);
        this.tracker.claim(sObj, this.taskId);
        return sObj;
      }
      case "ListLit": {
        const items: AbuyaVal[] = [];
        for (const i of e.items) items.push(await this.eval(i, env));
        this.tracker.claim(items, this.taskId);
        return items;
      }
      case "Index": {
        const t = await this.eval(e.target, env);
        if (t instanceof AbuyaMap || Array.isArray(t)) {
          this.tracker.noteRead(t, this.taskId, this.heldMutexes);
        }
        const ix = await this.index(e, t, await this.eval(e.index, env));
        if (t instanceof AbuyaMap) return t.get(ix as AbuyaVal) ?? null;
        if (t instanceof AbuyaTuple) return t.items[ix as number];
        if (typeof t === "string") return t[ix as number];
        return (t as AbuyaVal[])[ix as number];
      }
      case "Binary":
        return await this.binary(e, env);
      case "Call":
        return await this.call(e, env);
    }
  }

  private async call(e: A.Call, env: Env): Promise<AbuyaVal> {
    const f = await this.eval(e.callee, env);
    const args: AbuyaVal[] = [];
    for (const a of e.args) args.push(await this.eval(a, env));
    return await this.callValue(f, args, e);
  }

  async callValue(f: AbuyaVal, args: AbuyaVal[], e: A.Pos): Promise<AbuyaVal> {
    if (f instanceof Builtin) {
      const [lo, hi] = Array.isArray(f.arity) ? f.arity : [f.arity, f.arity];
      if (args.length < lo || args.length > hi) {
        const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
        throw this.err(e, `'${f.name}' expects ${want} argument(s), got ${args.length}`);
      }
      try {
        return await f.fn(args);
      } catch (ce) {
        if (ce instanceof AbuyaError) {
          const wrapped = new AbuyaError(
            ce.kind,
            ce.msg,
            e.line,
            e.col,
            ce.hint ?? runtimeHintFor(ce.msg),
            this.stack.slice(),
          );
          if (e.file) wrapped.file = e.file;
          if (ce.expected !== undefined) wrapped.expected = ce.expected;
          if (ce.actual !== undefined) wrapped.actual = ce.actual;
          throw wrapped;
        }
        throw ce;
      }
    }
    if (f instanceof BoundMethod) {
      return await this.invoke(f.fn, [f.inst, ...args], e);
    }
    if (f instanceof ClassObj) {
      const inst = new Instance(f);
      this.tracker.claim(inst, this.taskId);
      const init = f.find("init");
      if (init) {
        await this.invoke(init, [inst, ...args], e);
      } else if (args.length > 0) {
        throw this.err(e, `class '${f.name}' has no 'init' method but got ${args.length} argument(s)`);
      }
      return inst;
    }
    if (!(f instanceof FunctionObj)) {
      throw this.err(e, `cannot call a value of type ${tname(f)}`);
    }
    return await this.invoke(f, args, e);
  }

  private async invoke(f: FunctionObj, args: AbuyaVal[], e: A.Pos): Promise<AbuyaVal> {
    if (f.def.async) {
      const d = f.def;
      const lo = d.defaults.filter((x) => x === null).length;
      const hi = d.params.length;
      if (args.length < lo || args.length > hi) {
        const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
        throw this.err(e, `function '${d.name}' expects ${want} argument(s), got ${args.length}`);
      }
      const task = new Task();
      const child = this.fork();
      const safeArgs = args.map((x) => isolateValue(x));
      this.tracker.activeTasks++;
      task.promise = (async () => {
        try {
          task.result = await child.invokeBody(f, safeArgs, e);
        } catch (ex) {
          if (ex instanceof ThrowSig) task.error = show(ex.value);
          else if (ex instanceof AbuyaError) task.error = ex.msg;
          else if (ex instanceof TimeoutSig) throw ex;
          else task.error = ex instanceof Error ? ex.message : String(ex);
        } finally {
          this.tracker.activeTasks--;
        }
      })();
      return task;
    }
    return await this.invokeBody(f, args, e);
  }

  private async invokeBody(f: FunctionObj, args: AbuyaVal[], e: A.Pos): Promise<AbuyaVal> {
    const d = f.def;
    const lo = d.defaults.filter((x) => x === null).length;
    const hi = d.params.length;
    if (args.length < lo || args.length > hi) {
      const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
      throw this.err(e, `function '${d.name}' expects ${want} argument(s), got ${args.length}`);
    }
    if (this.depth >= MAX_DEPTH) {
      throw this.err(e, "stack overflow (call depth exceeded)");
    }
    const local = new Env(f.env, `tich ${d.name}`);
    this.hoist(d.body, local);
    for (let i = 0; i < d.params.length; i++) {
      const val = i < args.length ? args[i] : await this.eval(d.defaults[i]!, local);
      local.vars.set(d.params[i], [val, false]);
    }
    if (hasYield(d.body)) {
      return new AbuyaStream(async (stream) => {
        this.depth += 1;
        this.stack.push({ name: d.name, line: e.line });
        try {
          for (const s of d.body) await this.exec(s, local, stream);
        } catch (ex) {
          if (ex instanceof ReturnSig || ex instanceof StreamClosedSig) return;
          throw ex;
        } finally {
          this.stack.pop();
          this.depth -= 1;
        }
      });
    }
    this.depth += 1;
    this.stack.push({ name: d.name, line: e.line });
    try {
      for (const s of d.body) await this.exec(s, local);
    } catch (ex) {
      if (ex instanceof ReturnSig) return ex.value;
      throw ex;
    } finally {
      this.stack.pop();
      this.depth -= 1;
    }
    return null;
  }

  private async binary(e: A.Binary, env: Env): Promise<AbuyaVal> {
    const op = e.op;
    if (op === "and" || op === "or") {
      const l = await this.eval(e.left, env);
      if (typeof l !== "boolean") throw this.err(e, `logical operator needs bool, got ${tname(l)}`);
      if ((op === "and" && !l) || (op === "or" && l)) return l;
      const r = await this.eval(e.right, env);
      if (typeof r !== "boolean") throw this.err(e, `logical operator needs bool, got ${tname(r)}`);
      return r;
    }
    const l = await this.eval(e.left, env);
    const r = await this.eval(e.right, env);
    return this.apply(e, op, l, r);
  }

  private apply(e: A.Pos, op: string, l: AbuyaVal, r: AbuyaVal): AbuyaVal {
    if (op === "==" || op === "!=") {
      const eq = valuesEqual(l, r);
      return op === "==" ? eq : !eq;
    }
    if (op === "<" || op === ">" || op === "<=" || op === ">=") {
      if (isNum(l) && isNum(r)) {
        if (typeof l === "bigint" && typeof r === "bigint") {
          if (op === "<") return l < r;
          if (op === ">") return l > r;
          if (op === "<=") return l <= r;
          return l >= r;
        }
        const fl = toFloat(l);
        const fr = toFloat(r);
        if (op === "<") return fl < fr;
        if (op === ">") return fl > fr;
        if (op === "<=") return fl <= fr;
        return fl >= fr;
      }
      if (typeof l === "string" && typeof r === "string") {
        if (op === "<") return l < r;
        if (op === ">") return l > r;
        if (op === "<=") return l <= r;
        return l >= r;
      }
      throw this.err(e, `cannot compare ${tname(l)} with ${tname(r)}`);
    }
    if (op === "+" && typeof l === "string" && typeof r === "string") return l + r;
    if (op === "+" && Array.isArray(l) && Array.isArray(r)) return [...l, ...r];
    if (op === "+" && l instanceof AbuyaTuple && r instanceof AbuyaTuple) {
      return new AbuyaTuple([...l.items, ...r.items]);
    }
    if (l instanceof AbuyaSet && r instanceof AbuyaSet && (op === "+" || op === "-" || op === "*")) {
      if (op === "+") return new AbuyaSet([...l.values(), ...r.values()]);
      if (op === "-") return new AbuyaSet(l.values().filter((x) => !r.has(x)));
      return new AbuyaSet(l.values().filter((x) => r.has(x)));
    }
    if (
      op === "*" &&
      ((typeof l === "string" && typeof r === "bigint") || (typeof r === "string" && typeof l === "bigint"))
    ) {
      const [s, n] = typeof l === "string" ? [l, r as bigint] : [r as string, l as bigint];
      return s.repeat(n > 0n ? Number(n) : 0);
    }
    if (!isNum(l) || !isNum(r)) {
      throw this.err(e, `unsupported operands for '${op}': ${tname(l)} and ${tname(r)}`);
    }
    if ((op === "/" || op === "//" || op === "%") && ((typeof r === "bigint" && r === 0n) || r === 0)) {
      throw this.err(e, "division by zero");
    }
    if (op === "/") return toFloat(l) / toFloat(r);
    if (op === "//" || op === "%") {
      if (typeof l !== "bigint" || typeof r !== "bigint") {
        throw this.err(e, `'${op}' requires int operands`);
      }
      let rem = l % r;
      if (rem !== 0n && (rem < 0n) !== (r < 0n)) rem += r;
      if (op === "%") return this.chk(e, rem);
      return this.chk(e, (l - rem) / r);
    }
    if (typeof l === "bigint" && typeof r === "bigint") {
      if (op === "+") return this.chk(e, l + r);
      if (op === "-") return this.chk(e, l - r);
      if (op === "*") return this.chk(e, l * r);
    }
    const fl = toFloat(l);
    const fr = toFloat(r);
    if (op === "+") return fl + fr;
    if (op === "-") return fl - fr;
    if (op === "*") return fl * fr;
    throw this.err(e, `unsupported operands for '${op}': ${tname(l)} and ${tname(r)}`);
  }
}

export async function runSource(
  src: string,
  options: {
    timeoutSec?: number;
    maxOutputBytes?: number;
    baseDir?: string;
    lang?: string;
    filename?: string;
    permissions?: string[];
  } = {},
): Promise<{ stdout: string; stderr: string; code: number; error?: string; diagnostics: DiagnosticInfo[] }> {
  const timeoutSec = options.timeoutSec ?? 5.0;
  const maxBytes = options.maxOutputBytes ?? Number.MAX_SAFE_INTEGER;
  const filename = options.filename ?? "main.abu";
  const stdoutLines: string[] = [];
  const stderrLines: string[] = [];
  const diagnostics: DiagnosticInfo[] = [];
  let outBytes = 0;

  const emitOut = (line: string) => {
    if (outBytes < maxBytes) {
      stdoutLines.push(line);
      outBytes += Buffer.byteLength(line + "\n", "utf-8");
    }
  };

  try {
    const tokens = tokenize(src);
    const prog = parse(tokens);
    const an = new Analyzer();
    an.analyze(prog);
    for (const w of an.warnings) {
      stderrLines.push(w.render(src, filename, "warning", options.lang));
      diagnostics.push(w.toDiagnostic(options.lang, "warning"));
    }
    for (const e of an.errors) {
      stderrLines.push(e.render(src, filename, "error", options.lang));
      diagnostics.push(e.toDiagnostic(options.lang, "error"));
    }
    if (an.errors.length > 0) {
      return {
        stdout: stdoutLines.join("\n"),
        stderr: stderrLines.join("\n") + (stderrLines.length ? "\n" : ""),
        code: 1,
        diagnostics,
      };
    }
    const deadline = timeoutSec > 0 && Number.isFinite(timeoutSec) ? Date.now() + timeoutSec * 1000 : Number.MAX_SAFE_INTEGER;
    const budget: Budget = { deadline, timeoutSec, steps: 0 };
    const interp = new Interpreter(emitOut, budget);
    if (options.baseDir) interp.baseDir = options.baseDir;
    if (options.permissions) {
      for (const p of options.permissions) interp.permissions.add(p);
    }
    await interp.run(prog);
    return {
      stdout: stdoutLines.length > 0 ? stdoutLines.join("\n") + "\n" : "",
      stderr: stderrLines.length > 0 ? stderrLines.join("\n") + "\n" : "",
      code: 0,
      diagnostics,
    };
  } catch (ex) {
    if (ex instanceof TimeoutSig) {
      const hintEn = "Check for an infinite 'kinde' loop or long-running recursion.";
      const msg =
        options.lang === "luo"
          ? `kinde okalo: tich osekalo sekond ${ex.timeoutSec}`
          : ex.message;
      const hint =
        options.lang === "luo"
          ? "Non ka luor mar 'kinde' ok rum kata tich luongore nyaka chieng'."
          : hintEn;
      diagnostics.push({
        kind: "timeout",
        severity: "error",
        message: msg,
        hint,
        line: 1,
        col: 1,
      });
      return { stdout: "", stderr: "", error: msg, code: -1, diagnostics };
    }
    if (ex instanceof AbuyaError) {
      stderrLines.push(ex.render(src, filename, "error", options.lang));
      diagnostics.push(ex.toDiagnostic(options.lang, "error"));
      return {
        stdout: stdoutLines.length > 0 ? stdoutLines.join("\n") + "\n" : "",
        stderr: stderrLines.join("\n") + "\n",
        code: 1,
        diagnostics,
      };
    }
    const msg = ex instanceof Error ? ex.message : String(ex);
    diagnostics.push({
      kind: "runtime",
      severity: "error",
      message: msg,
      line: 1,
      col: 1,
    });
    return {
      stdout: stdoutLines.length > 0 ? stdoutLines.join("\n") + "\n" : "",
      stderr: msg + "\n",
      code: 1,
      diagnostics,
    };
  }
}
