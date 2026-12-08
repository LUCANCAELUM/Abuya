import * as A from "./ast.js";
import { analyzeBiTonal, type BiTonalProfile } from "./bitonal.js";
import { AbuyaError, suggestAbuyaConstruct } from "./errors.js";
import { loadBuiltinAliases, loadBuiltins } from "./lexer.js";

export type EffectSet = Set<A.EffectKind>;

export class EffectScopeStack {
  private readonly stack: EffectSet[];

  constructor(initial: Iterable<A.EffectKind> = ["pure", "mut", "io"]) {
    this.stack = [new Set(initial)];
  }

  push(effects: Iterable<A.EffectKind>): void {
    this.stack.push(new Set(effects));
  }

  pop(): void {
    if (this.stack.length > 1) this.stack.pop();
  }

  current(): EffectSet {
    return this.stack[this.stack.length - 1] ?? new Set(["pure"]);
  }

  has(cap: A.EffectKind): boolean {
    return this.current().has(cap);
  }
}

export interface SymbolEntry {
  kind: "var" | "const" | "func" | "class" | "interface";
  arity: [number, number] | null;
  typeAnn?: string | null;
  paramTypes?: (string | null)[];
  returnType?: string | null;
  typeParams?: string[];
  biTonal?: BiTonalProfile;
}

function normalizeType(t?: string | null): string | null {
  if (!t) return null;
  const base = t.replace(/\[.*$/, "").trim();
  const map: Record<string, string> = {
    namba_lilo: "int",
    int: "int",
    ratong: "float",
    float: "float",
    wach: "string",
    string: "string",
    adier_miriambo: "bool",
    bool: "bool",
    onge: "null",
    null: "null",
    jolist: "list",
    list: "list",
    mep: "map",
    map: "map",
    tup: "tuple",
    tuple: "tuple",
    kanyakla: "set",
    set: "set",
    gi_moko: "any",
    any: "any",
    nonro_onge: "null",
  };
  return map[base] ?? base;
}

export class Analyzer {
  private scopes: Map<string, SymbolEntry>[];
  private typeParamsStack: Set<string>[] = [];
  diags: Array<["error" | "warning", AbuyaError]> = [];
  private funcDepth = 0;
  private loopDepth = 0;
  private deferredStack: A.FuncDef[][] = [];
  private pureFuncStack: string[] = [];
  private funcScopeDepths: number[] = [];
  private readonly effectScopeStack: EffectScopeStack;

  constructor(initialEffects: Iterable<A.EffectKind> = ["pure", "mut", "io"]) {
    this.effectScopeStack = new EffectScopeStack(initialEffects);
    const builtinScope = new Map<string, SymbolEntry>();
    for (const [term, ar] of loadBuiltins().values()) {
      builtinScope.set(term, { kind: "func", arity: ar });
    }
    for (const { alias, arity } of loadBuiltinAliases()) {
      if (!builtinScope.has(alias)) {
        builtinScope.set(alias, { kind: "func", arity });
      }
    }
    builtinScope.set("chwech", { kind: "func", arity: [0, 1000] });
    this.scopes = [builtinScope, new Map()];
  }

  private error(n: A.Pos, msg: string, hint?: string): void {
    this.diags.push(["error", new AbuyaError("semantic", msg, n.line, n.col, hint)]);
  }

  private warn(n: A.Pos, msg: string, hint?: string): void {
    this.diags.push(["warning", new AbuyaError("semantic", msg, n.line, n.col, hint)]);
  }

  get errors(): AbuyaError[] {
    return this.diags.filter(([s]) => s === "error").map(([, e]) => e);
  }

  get warnings(): AbuyaError[] {
    return this.diags.filter(([s]) => s === "warning").map(([, e]) => e);
  }

  private lookup(name: string): SymbolEntry | null {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const hit = this.scopes[i].get(name);
      if (hit !== undefined) return hit;
    }
    return null;
  }

  private isGenericParam(t: string | null): boolean {
    if (!t) return false;
    const base = t.replace(/\[.*$/, "").trim();
    return this.typeParamsStack.some((s) => s.has(base));
  }

  private inferExprType(e: A.Expr): string | null {
    switch (e.kind) {
      case "Num":
        return typeof e.value === "bigint" ? "int" : "float";
      case "Str":
        return "string";
      case "Bool":
        return "bool";
      case "Null":
        return "null";
      case "ListLit":
        return "list";
      case "MapLit":
        return "map";
      case "TupleLit":
        return "tuple";
      case "SetLit":
        return "set";
      case "Name": {
        const s = this.lookup(e.name);
        return s?.typeAnn ? normalizeType(s.typeAnn) : null;
      }
      case "Call":
        if (e.callee.kind === "Name") {
          const s = this.lookup(e.callee.name);
          if (s?.returnType) {
            const retBase = s.returnType.replace(/\[.*$/, "").trim();
            if (s.typeParams?.includes(retBase) && s.paramTypes) {
              for (let i = 0; i < s.paramTypes.length && i < e.args.length; i++) {
                const pt = s.paramTypes[i]?.replace(/\[.*$/, "").trim();
                if (pt === retBase) {
                  return this.inferExprType(e.args[i]);
                }
              }
              return null;
            }
            if (!this.isGenericParam(s.returnType)) {
              return normalizeType(s.returnType);
            }
          }
        }
        return null;
      case "Unary":
        if (e.op === "not") return "bool";
        return this.inferExprType(e.operand);
      case "Binary":
        if (["==", "!=", "<", ">", "<=", ">=", "and", "or"].includes(e.op)) return "bool";
        if (e.op === "/") return "float";
        return null;
      default:
        return null;
    }
  }

  private checkTypeMatch(n: A.Pos, expectedRaw: string | null | undefined, expr: A.Expr, contextLabel: string): void {
    const expected = normalizeType(expectedRaw);
    if (!expected || expected === "any" || this.isGenericParam(expectedRaw ?? null)) return;
    const actual = this.inferExprType(expr);
    if (!actual || actual === "any") return;
    if (expected === "float" && actual === "int") return;
    if (expected !== actual) {
      this.error(
        n,
        `expected ${expected} in ${contextLabel}, got ${actual}`,
        `Ensure the value matches annotated type '${expectedRaw}'.`,
      );
    }
  }

  private checkBiTonalIdent(n: A.Pos, name: string): BiTonalProfile {
    const prof = analyzeBiTonal(name);
    if (prof.tone === "clash") {
      this.error(
        n,
        `bi-tonal error: identifier '${name}' mixes high and low tone markers`,
        "Use either high tone (á, é, í, ó, ú) for immutable/pure or low tone (à, è, ì, ò, ù) for mutable/effectful.",
      );
    }
    if (prof.atr === "clash") {
      this.error(
        n,
        `bi-tonal ATR harmony error: identifier '${name}' mixes [+ATR] and [-ATR] vowels`,
        "Dholuo ATR vowel harmony requires consistent [+ATR] (ê, î, ô, û) or [-ATR] (ë, ï, ö, ü, ɛ, ɔ) root vowels.",
      );
    }
    return prof;
  }

  private lookupWithDepth(name: string): { sym: SymbolEntry; scopeIndex: number } | null {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const hit = this.scopes[i].get(name);
      if (hit !== undefined) return { sym: hit, scopeIndex: i };
    }
    return null;
  }

  private declare(n: A.Pos, name: string, sym: SymbolEntry): void {
    const top = this.scopes[this.scopes.length - 1];
    if (top.has(name)) {
      this.error(
        n,
        `'${name}' is already declared in this scope`,
        `To update an existing 'ket' variable, write '${name} = ...' without repeating 'ket'.`,
      );
    }
    top.set(name, sym);
  }

  getTopLevelSymbols(): Map<string, SymbolEntry> {
    return new Map(this.scopes[1] ?? []);
  }

  analyze(
    program: A.Program,
    seededSymbols?: Map<string, SymbolEntry>,
  ): Array<["error" | "warning", AbuyaError]> {
    this.diags = [];
    if (seededSymbols) {
      const top = this.scopes[1];
      for (const [k, v] of seededSymbols.entries()) {
        if (!top.has(k)) top.set(k, v);
      }
    }
    this.block(program.body, false, []);
    return this.diags;
  }

  private block(stmts: A.Stmt[], newScope = true, params: string[] = [], paramTypes?: (string | null)[]): void {
    if (newScope) this.scopes.push(new Map());
    const top = this.scopes[this.scopes.length - 1];
    for (let i = 0; i < params.length; i++) {
      top.set(params[i], { kind: "var", arity: null, typeAnn: paramTypes?.[i] ?? null });
    }
    const deferred: A.FuncDef[] = [];
    this.deferredStack.push(deferred);

    for (const s of stmts) {
      if (s.kind === "FuncDef") {
        const minArity = s.defaults.filter((x) => x === null).length;
        const prof = this.checkBiTonalIdent(s, s.name);
        this.declare(s, s.name, {
          kind: "func",
          arity: [minArity, s.params.length],
          paramTypes: s.paramTypes,
          returnType: s.returnType ?? null,
          typeParams: s.typeParams,
          biTonal: prof,
        });
        deferred.push(s);
      }
    }

    let dead = false;
    for (const s of stmts) {
      if (dead) {
        this.warn(
          s,
          "unreachable code",
          "Statements immediately after 'dok', 'wuok', 'dhi_nyime', or 'chiw' will never run.",
        );
        dead = false;
      }
      this.stmt(s);
      if (s.kind === "Return" || s.kind === "Break" || s.kind === "Continue" || s.kind === "Throw") {
        dead = true;
      }
    }

    this.deferredStack.pop();
    for (const f of deferred) {
      const saved = this.loopDepth;
      this.loopDepth = 0;
      this.funcDepth += 1;
      const fProf = analyzeBiTonal(f.name);
      const isPure = f.effectAnnotation.explicit
        ? f.effectAnnotation.effects.length === 1 && f.effectAnnotation.effects[0] === "pure"
        : fProf.effect === "pure";
      if (f.effectAnnotation.explicit) {
        if (isPure) this.pureFuncStack.push(f.name);
        this.effectScopeStack.push(f.effectAnnotation.effects);
      } else if (fProf.effect === "pure") {
        this.pureFuncStack.push(f.name);
        this.effectScopeStack.push(["pure"]);
      } else {
        this.effectScopeStack.push(this.effectScopeStack.current());
      }
      this.funcScopeDepths.push(this.scopes.length);
      if (f.typeParams && f.typeParams.length > 0) {
        this.typeParamsStack.push(new Set(f.typeParams));
      }
      if (new Set(f.params).size !== f.params.length) {
        this.error(f, `duplicate parameter in function '${f.name}'`, `Each parameter in 'tich ${f.name}(...)' must have a unique name.`);
      }
      for (const dv of f.defaults) {
        if (dv !== null) this.expr(dv);
      }
      this.block(f.body, true, f.params, f.paramTypes);
      if (f.typeParams && f.typeParams.length > 0) {
        this.typeParamsStack.pop();
      }
      this.funcScopeDepths.pop();
      this.effectScopeStack.pop();
      if (isPure) {
        this.pureFuncStack.pop();
      }
      this.funcDepth -= 1;
      this.loopDepth = saved;
    }

    if (newScope) this.scopes.pop();
  }

  private stmt(s: A.Stmt): void {
    switch (s.kind) {
      case "Let": {
        this.expr(s.value);
        this.checkTypeMatch(s, s.typeAnn, s.value, `'${s.name}'`);
        const prof = this.checkBiTonalIdent(s, s.name);
        if (s.const && prof.tone === "low") {
          this.error(
            s,
            `bi-tonal error: low-tone identifier '${s.name}' encodes mutable state and cannot be bound with immutable 'chik'`,
            `Use 'ket ${s.name} = ...' for mutable low-tone state or give it a high-tone name for immutable ownership.`,
          );
        }
        this.declare(s, s.name, {
          kind: s.const || prof.mutability === "immutable_owned" ? "const" : "var",
          arity: null,
          typeAnn: s.typeAnn ?? this.inferExprType(s.value),
          biTonal: prof,
        });
        break;
      }
      case "Assign": {
        this.expr(s.value);
        const found = this.lookupWithDepth(s.name);
        const sym = found?.sym ?? null;
        if (sym === null) {
          this.error(s, `undefined name '${s.name}'`, `Declare '${s.name}' with 'ket ${s.name} = ...' before assigning to it.`);
        } else if (sym.biTonal && sym.biTonal.mutability === "immutable_owned") {
          this.error(
            s,
            `bi-tonal error: high-tone/+ATR identifier '${s.name}' is immutable and cannot be reassigned`,
            `High-tone or [+ATR] bindings enforce single-assignment immutability; use a low-tone name for mutable state.`,
          );
        } else if (sym.kind === "const") {
          this.error(
            s,
            `cannot assign to constant '${s.name}'`,
            `'${s.name}' was declared with 'chik' (constant). Use 'ket' instead of 'chik' if it needs to change.`,
          );
        } else if (sym.kind === "func") {
          this.error(
            s,
            `cannot assign to function '${s.name}'`,
            `Functions declared with 'tich ${s.name}' cannot be reassigned.`,
          );
        } else {
          if (found && !this.effectScopeStack.has("mut")) {
            const minLocalScope = this.funcScopeDepths[this.funcScopeDepths.length - 1] ?? 1;
            if (found.scopeIndex < minLocalScope) {
              const fnName = this.pureFuncStack[this.pureFuncStack.length - 1] ?? "<pure>";
              this.error(
                s,
                `bi-tonal effect error: pure function '${fnName}' cannot mutate outer variable '${s.name}' (requires '!{mut}' capability)`,
                `Give '${fnName}' a low-tone or [-ATR] name if it must perform side effects.`,
              );
            }
          }
          if (sym.typeAnn) {
            this.checkTypeMatch(s, sym.typeAnn, s.value, `'${s.name}'`);
          }
        }
        break;
      }
      case "Print":
        if (this.pureFuncStack.length > 0) {
          const fnName = this.pureFuncStack[this.pureFuncStack.length - 1];
          this.error(
            s,
            `bi-tonal effect error: pure function '${fnName}' cannot perform 'nyis' I/O`,
            `Remove 'nyis' or rename '${fnName}' with low-tone/[-ATR] morphology for side effects.`,
          );
        }
        for (const a of s.args) this.expr(a);
        break;
      case "If":
        this.expr(s.cond);
        this.block(s.then);
        if (s.orelse !== null) this.block(s.orelse);
        break;
      case "While":
        this.expr(s.cond);
        this.loopDepth += 1;
        this.block(s.body);
        this.loopDepth -= 1;
        break;
      case "Repeat":
        this.expr(s.count);
        this.loopDepth += 1;
        this.block(s.body);
        this.loopDepth -= 1;
        break;
      case "For":
        this.expr(s.iterable);
        this.loopDepth += 1;
        this.block(s.body, true, [s.var]);
        this.loopDepth -= 1;
        break;
      case "IndexAssign":
        if (!this.effectScopeStack.has("mut") && s.target.kind === "Name") {
          const found = this.lookupWithDepth(s.target.name);
          const minLocalScope = this.funcScopeDepths[this.funcScopeDepths.length - 1] ?? 1;
          if (found && found.scopeIndex < minLocalScope) {
            const fnName = this.pureFuncStack[this.pureFuncStack.length - 1] ?? "<pure>";
            this.error(
              s,
              `bi-tonal effect error: pure function '${fnName}' cannot mutate outer collection '${s.target.name}' (requires '!{mut}' capability)`,
            );
          }
        }
        this.expr(s.target);
        this.expr(s.index);
        this.expr(s.value);
        break;
      case "Try":
        this.block(s.body);
        if (s.handler !== null && s.var !== null) this.block(s.handler, true, [s.var]);
        if (s.final !== null) this.block(s.final);
        break;
      case "MemberAssign":
        if (!this.effectScopeStack.has("mut") && s.target.kind === "Name") {
          const found = this.lookupWithDepth(s.target.name);
          const minLocalScope = this.funcScopeDepths[this.funcScopeDepths.length - 1] ?? 1;
          if (found && found.scopeIndex < minLocalScope) {
            const fnName = this.pureFuncStack[this.pureFuncStack.length - 1] ?? "<pure>";
            this.error(
              s,
              `bi-tonal effect error: pure function '${fnName}' cannot mutate outer member '${s.target.name}.${s.name}' (requires '!{mut}' capability)`,
            );
          }
        }
        this.expr(s.target);
        this.expr(s.value);
        break;
      case "ClassDef": {
        const bases = [...(s.base !== null ? [s.base] : []), ...s.ifaces];
        for (const b of bases) {
          this.expr(b);
          const bs = this.lookup(b.name);
          if (bs !== null && bs.kind !== "class" && bs.kind !== "interface") {
            this.error(s, `'${b.name}' is not a class or interface`);
          }
        }
        this.declare(s, s.name, { kind: "class", arity: null, typeParams: s.typeParams });
        const seen = new Set<string>();
        for (const m of s.methods) {
          if (seen.has(m.name)) this.error(m, `duplicate method '${m.name}' in class '${s.name}'`);
          seen.add(m.name);
          if (m.params.length === 0) {
            this.error(
              m,
              `method '${m.name}' needs a first parameter for the instance`,
              `Add 'self' as the first parameter: tich ${m.name}(self):`,
            );
          }
          this.deferredStack[this.deferredStack.length - 1].push(m);
        }
        break;
      }
      case "InterfaceDef": {
        this.declare(s, s.name, { kind: "interface", arity: null });
        const names = s.methods.map(([m]) => m);
        if (new Set(names).size !== names.length) {
          this.error(s, `duplicate method in interface '${s.name}'`);
        }
        break;
      }
      case "Match":
        this.expr(s.subject);
        for (const [pat, body] of s.cases) {
          const names: string[] = [];
          this.patNames(pat, names);
          this.block(body, true, names);
        }
        break;
      case "Throw":
        if (this.pureFuncStack.length > 0) {
          const fnName = this.pureFuncStack[this.pureFuncStack.length - 1];
          this.error(
            s,
            `bi-tonal effect error: pure function '${fnName}' cannot raise errors with 'chiw'`,
          );
        }
        this.expr(s.value);
        break;
      case "Import":
        if (this.pureFuncStack.length > 0 && ["@fs", "@net", "@sqlite", "@node"].includes(s.path)) {
          const fnName = this.pureFuncStack[this.pureFuncStack.length - 1];
          this.error(
            s,
            `bi-tonal effect error: pure function '${fnName}' cannot import effectful module '${s.path}'`,
          );
        }
        this.declare(s, s.alias, { kind: "var", arity: null });
        break;
      case "FuncDef":
        break;
      case "Return":
        if (this.funcDepth === 0) {
          this.error(
            s,
            "'return' ('dok') outside of a function",
            "'dok' can only be used inside a 'tich' function or class method.",
          );
        }
        if (s.value !== null) this.expr(s.value);
        break;
      case "Yield":
        if (this.funcDepth === 0) {
          this.error(
            s,
            "'yield' ('miyo') outside of a function",
            "'miyo' can only be used inside a 'tich' coroutine stream function.",
          );
        }
        if (s.value !== null) this.expr(s.value);
        break;
      case "SeqBlock":
        if (s.effectAnnotation.explicit) {
          this.effectScopeStack.push(s.effectAnnotation.effects);
          this.block(s.body);
          this.effectScopeStack.pop();
        } else {
          this.block(s.body);
        }
        break;
      case "Break":
      case "Continue":
        if (this.loopDepth === 0) {
          this.error(
            s,
            "'break'/'continue' ('wuok'/'dhi_nyime') outside of a loop",
            "'wuok' and 'dhi_nyime' can only be used inside 'kinde', 'kendo', 'kuom', or 'dwoko' loops.",
          );
        }
        break;
      case "ExprStmt":
        this.expr(s.expr);
        break;
    }
  }

  private patNames(p: A.Pattern, names: string[]): void {
    if (p.kind === "PBind") {
      if (p.name) {
        if (names.includes(p.name)) this.error(p, `name '${p.name}' is bound twice in one pattern`);
        names.push(p.name);
      }
    } else if (p.kind === "PSeq") {
      for (const i of p.items) this.patNames(i, names);
    } else if (p.kind === "POr") {
      for (const a of p.alts) {
        const sub: string[] = [];
        this.patNames(a, sub);
        if (sub.length > 0) this.error(a, "alternative patterns (or) cannot bind names");
      }
    }
  }

  private expr(e: A.Expr): void {
    switch (e.kind) {
      case "Name":
        if (this.lookup(e.name) === null) {
          const hint =
            suggestAbuyaConstruct(e.name) ??
            `Declare '${e.name}' first with 'ket ${e.name} = ...' or 'chik ${e.name} = ...'.`;
          this.error(e, `undefined name '${e.name}'`, hint);
        }
        break;
      case "ListLit":
      case "TupleLit":
      case "SetLit":
        for (const i of e.items) this.expr(i);
        break;
      case "MapLit":
        for (const [k, v] of e.pairs) {
          this.expr(k);
          this.expr(v);
        }
        break;
      case "Member":
        this.expr(e.target);
        break;
      case "Index":
        this.expr(e.target);
        this.expr(e.index);
        break;
      case "Unary":
        this.expr(e.operand);
        break;
      case "Await":
        this.expr(e.expr);
        break;
      case "Binary":
        this.expr(e.left);
        this.expr(e.right);
        break;
      case "Call":
        this.expr(e.callee);
        for (const a of e.args) this.expr(a);
        if (e.callee.kind === "Name") {
          const sym = this.lookup(e.callee.name);
          if (this.pureFuncStack.length > 0) {
            const effectfulBuiltins = new Set([
              "cwako_tich", "spawn", "yo_oro", "chan", "or_e_yo", "send", "yud_e_yo", "recv",
              "lor_yo", "close", "kiful_tich", "mutex", "ja_tich", "actor", "or_ni", "send_to", "yud_ka", "ask",
            ]);
            const fnName = this.pureFuncStack[this.pureFuncStack.length - 1];
            if (effectfulBuiltins.has(e.callee.name) || sym?.biTonal?.effect === "effectful") {
              this.error(
                e,
                `bi-tonal effect error: pure function '${fnName}' cannot call effectful '${e.callee.name}'`,
                `Pure high-tone/[+ATR] functions cannot invoke low-tone or concurrency/I/O side-effecting calls.`,
              );
            }
          }
          if (sym && sym.kind === "func" && sym.arity !== null) {
            const [lo, hi] = sym.arity;
            if (e.args.length < lo || e.args.length > hi) {
              const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
              this.error(
                e,
                `function '${e.callee.name}' expects ${want} argument(s), got ${e.args.length}`,
                `Check the parameter list of '${e.callee.name}'.`,
              );
            } else if (sym.paramTypes) {
              const genericBindings = new Map<string, string>();
              const tpSet = new Set(sym.typeParams ?? []);
              for (let i = 0; i < e.args.length && i < sym.paramTypes.length; i++) {
                const pRaw = sym.paramTypes[i];
                const pBase = pRaw?.replace(/\[.*$/, "").trim() ?? "";
                if (pRaw && tpSet.has(pBase)) {
                  const inferred = this.inferExprType(e.args[i]);
                  if (inferred && inferred !== "any") {
                    const bound = genericBindings.get(pBase);
                    if (!bound) {
                      genericBindings.set(pBase, inferred);
                    } else if (bound !== inferred && !(bound === "float" && inferred === "int")) {
                      this.error(
                        e.args[i],
                        `generic type '${pBase}' mismatch in '${e.callee.name}': expected ${bound}, got ${inferred}`,
                        `Ensure arguments sharing type parameter '${pBase}' have compatible types.`,
                      );
                    }
                  }
                } else {
                  this.checkTypeMatch(e.args[i], pRaw, e.args[i], `'${e.callee.name}'`);
                }
              }
            }
          }
        }
        break;
    }
  }
}
