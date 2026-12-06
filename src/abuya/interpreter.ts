import fs from "node:fs";
import path from "node:path";
import * as A from "./ast.js";
import { AbuyaError } from "./errors.js";
import { I64_MAX, I64_MIN, loadBuiltins, tokenize } from "./lexer.js";
import { parse } from "./parser.js";
import { Analyzer } from "./semantic.js";
import {
  AbuyaMap,
  AbuyaSet,
  AbuyaTuple,
  AbuyaVal,
  BoundMethod,
  BreakSig,
  Builtin,
  Chan,
  ClassObj,
  ContinueSig,
  Env,
  FunctionObj,
  Instance,
  InterfaceObj,
  ModuleObj,
  ReturnSig,
  Task,
  ThrowSig,
  TimeoutSig,
  isNum,
  show,
  tname,
  toFloat,
  validKey,
  valuesEqual,
} from "./runtime.js";
import { makeModule } from "./stdlib.js";

const MAX_DEPTH = 400;

export interface Budget {
  deadline: number;
  timeoutSec: number;
  steps: number;
}

export class Interpreter {
  readonly out: (line: string) => void;
  readonly builtinEnv = new Env();
  readonly globals: Env;
  baseDir: string = process.cwd();
  moduleCache = new Map<string, ModuleObj>();
  loading: string[] = [];
  permissions = new Set<string>();
  private depth = 0;
  private budget: Budget;

  constructor(out?: (line: string) => void, budget?: Budget) {
    this.out = out ?? ((s) => process.stdout.write(s + "\n"));
    this.globals = new Env(this.builtinEnv);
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
    };

    for (const [concept, [term, arity]] of loadBuiltins().entries()) {
      this.builtinEnv.vars.set(term, [new Builtin(term, arity, impl[concept]), true]);
    }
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

  private push(a: AbuyaVal[]): AbuyaVal {
    if (Array.isArray(a[0])) {
      a[0].push(a[1]);
      return null;
    }
    if (a[0] instanceof AbuyaSet) {
      if (!validKey(a[1])) {
        throw new AbuyaError("runtime", "set element must be int, string or tuple of those", 0, 0);
      }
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
    return new AbuyaSet(items);
  }

  private fork(): Interpreter {
    const c = new Interpreter(this.out, this.budget);
    // Share builtinEnv, globals, baseDir, moduleCache, permissions
    (c as unknown as { builtinEnv: Env; globals: Env }).builtinEnv = this.builtinEnv;
    (c as unknown as { globals: Env }).globals = this.globals;
    c.baseDir = this.baseDir;
    c.moduleCache = this.moduleCache;
    c.permissions = this.permissions;
    return c;
  }

  private bSpawn(a: AbuyaVal[]): AbuyaVal {
    const fn = a[0];
    const args = a.slice(1);
    if (!(fn instanceof FunctionObj || fn instanceof BoundMethod || fn instanceof Builtin)) {
      throw new AbuyaError("runtime", `cannot spawn a value of type ${tname(fn)}`, 0, 0);
    }
    const task = new Task();
    const child = this.fork();
    task.promise = (async () => {
      try {
        task.result = await child.callValue(fn, args, { line: 0, col: 0 });
      } catch (ex) {
        if (ex instanceof ThrowSig) task.error = show(ex.value);
        else if (ex instanceof AbuyaError) task.error = ex.msg;
        else if (ex instanceof TimeoutSig) throw ex;
        else task.error = ex instanceof Error ? ex.message : String(ex);
      }
    })();
    return task;
  }

  private async bJoin(a: AbuyaVal[]): Promise<AbuyaVal> {
    const t = a[0];
    if (!(t instanceof Task)) return this.bad("join", t);
    if (t.promise) await t.promise;
    if (t.error !== null) throw new AbuyaError("runtime", `task failed: ${t.error}`, 0, 0);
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
    throw new AbuyaError("runtime", `'${name}' does not accept ${tname(v)}`, 0, 0);
  }

  private err(n: A.Pos, msg: string): AbuyaError {
    return new AbuyaError("runtime", msg, n.line, n.col);
  }

  async run(program: A.Program, echo = false): Promise<void> {
    try {
      await this.runInner(program, echo);
    } catch (ex) {
      if (ex instanceof ThrowSig) {
        throw new AbuyaError("runtime", `uncaught error: ${show(ex.value)}`, ex.node.line, ex.node.col);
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

  private async block(stmts: A.Stmt[], env: Env): Promise<void> {
    const local = new Env(env);
    this.hoist(stmts, local);
    for (const s of stmts) {
      await this.exec(s, local);
    }
  }

  private async exec(s: A.Stmt, env: Env): Promise<void> {
    await this.tick();
    switch (s.kind) {
      case "Let":
        env.vars.set(s.name, [await this.eval(s.value, env), s.const]);
        break;
      case "Assign": {
        const v = await this.eval(s.value, env);
        const e = env.find(s.name);
        if (!e) throw this.err(s, `undefined name '${s.name}'`);
        if (e.vars.get(s.name)![1]) throw this.err(s, `cannot assign to constant '${s.name}'`);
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
          await this.block(s.then, env);
        } else if (s.orelse !== null) {
          await this.block(s.orelse, env);
        }
        break;
      case "While":
        while (await this.cond(s.cond, env)) {
          try {
            await this.block(s.body, env);
          } catch (ex) {
            if (ex instanceof BreakSig) break;
            if (ex instanceof ContinueSig) continue;
            throw ex;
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
            await this.block(s.body, env);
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
        let items: AbuyaVal[];
        if (Array.isArray(it)) items = it.slice();
        else if (typeof it === "string") items = Array.from(it);
        else if (it instanceof AbuyaMap) items = it.keys();
        else if (it instanceof AbuyaTuple) items = it.items.slice();
        else if (it instanceof AbuyaSet) items = it.values();
        else throw this.err(s, `cannot iterate over ${tname(it)}`);

        for (const item of items) {
          const local = new Env(env);
          local.vars.set(s.var, [item, false]);
          try {
            await this.block(s.body, local);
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
          t.set(ix as AbuyaVal, val);
        } else if (Array.isArray(t)) {
          t[ix as number] = val;
        }
        break;
      }
      case "Throw":
        throw new ThrowSig(await this.eval(s.value, env), s);
      case "Try":
        await this.execTry(s, env);
        break;
      case "MemberAssign": {
        const t = await this.eval(s.target, env);
        if (!(t instanceof Instance)) throw this.err(s, `cannot set member of ${tname(t)}`);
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
            const local = new Env(env);
            for (const [k, x] of b.entries()) local.vars.set(k, [x, false]);
            await this.block(body, local);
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

  private async execTry(s: A.Try, env: Env): Promise<void> {
    try {
      try {
        await this.block(s.body, env);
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
        const local = new Env(env);
        local.vars.set(s.var, [val, false]);
        await this.block(s.handler, local);
      }
    } finally {
      if (s.final !== null) {
        await this.block(s.final, env);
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
      const mod = makeModule(s.path.slice(1), this);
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
          throw this.err(s, `in module '${s.path}' line ${ce.line}: ${ce.msg}`);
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
        return f.vars.get(e.name)![0];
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
        return m;
      }
      case "Member": {
        const t = await this.eval(e.target, env);
        if (t instanceof Instance) {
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
        if (!(t instanceof ModuleObj)) throw this.err(e, `cannot access member of ${tname(t)}`);
        const hit = t.env.vars.get(e.name);
        if (!hit) throw this.err(e, `module '${t.name}' has no member '${e.name}'`);
        return hit[0];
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
        return new AbuyaSet(items);
      }
      case "ListLit": {
        const items: AbuyaVal[] = [];
        for (const i of e.items) items.push(await this.eval(i, env));
        return items;
      }
      case "Index": {
        const t = await this.eval(e.target, env);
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
        if (ce instanceof AbuyaError) throw this.err(e, ce.msg);
        throw ce;
      }
    }
    if (f instanceof BoundMethod) {
      return await this.invoke(f.fn, [f.inst, ...args], e);
    }
    if (f instanceof ClassObj) {
      const inst = new Instance(f);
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
    const local = new Env(f.env);
    this.hoist(d.body, local);
    for (let i = 0; i < d.params.length; i++) {
      const val = i < args.length ? args[i] : await this.eval(d.defaults[i]!, local);
      local.vars.set(d.params[i], [val, false]);
    }
    this.depth += 1;
    try {
      for (const s of d.body) await this.exec(s, local);
    } catch (ex) {
      if (ex instanceof ReturnSig) return ex.value;
      throw ex;
    } finally {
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
): Promise<{ stdout: string; stderr: string; code: number; error?: string }> {
  const timeoutSec = options.timeoutSec ?? 5.0;
  const maxBytes = options.maxOutputBytes ?? Number.MAX_SAFE_INTEGER;
  const filename = options.filename ?? "main.abu";
  const stdoutLines: string[] = [];
  const stderrLines: string[] = [];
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
    }
    for (const e of an.errors) {
      stderrLines.push(e.render(src, filename, "error", options.lang));
    }
    if (an.errors.length > 0) {
      return {
        stdout: stdoutLines.join("\n"),
        stderr: stderrLines.join("\n") + (stderrLines.length ? "\n" : ""),
        code: 1,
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
    };
  } catch (ex) {
    if (ex instanceof TimeoutSig) {
      return { stdout: "", stderr: "", error: ex.message, code: -1 };
    }
    if (ex instanceof AbuyaError) {
      stderrLines.push(ex.render(src, filename, "error", options.lang));
      return {
        stdout: stdoutLines.length > 0 ? stdoutLines.join("\n") + "\n" : "",
        stderr: stderrLines.join("\n") + "\n",
        code: 1,
      };
    }
    return {
      stdout: stdoutLines.length > 0 ? stdoutLines.join("\n") + "\n" : "",
      stderr: (ex instanceof Error ? ex.message : String(ex)) + "\n",
      code: 1,
    };
  }
}
