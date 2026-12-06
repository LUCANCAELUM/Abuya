import * as A from "./ast.js";
import { AbuyaError, suggestAbuyaConstruct } from "./errors.js";
import { loadBuiltins } from "./lexer.js";

export interface SymbolEntry {
  kind: "var" | "const" | "func" | "class" | "interface";
  arity: [number, number] | null;
}

export class Analyzer {
  private scopes: Map<string, SymbolEntry>[];
  diags: Array<["error" | "warning", AbuyaError]> = [];
  private funcDepth = 0;
  private loopDepth = 0;
  private deferredStack: A.FuncDef[][] = [];

  constructor() {
    const builtinScope = new Map<string, SymbolEntry>();
    for (const [term, ar] of loadBuiltins().values()) {
      builtinScope.set(term, { kind: "func", arity: ar });
    }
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

  private block(stmts: A.Stmt[], newScope = true, params: string[] = []): void {
    if (newScope) this.scopes.push(new Map());
    const top = this.scopes[this.scopes.length - 1];
    for (const p of params) {
      top.set(p, { kind: "var", arity: null });
    }
    const deferred: A.FuncDef[] = [];
    this.deferredStack.push(deferred);

    for (const s of stmts) {
      if (s.kind === "FuncDef") {
        const minArity = s.defaults.filter((x) => x === null).length;
        this.declare(s, s.name, { kind: "func", arity: [minArity, s.params.length] });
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
      if (new Set(f.params).size !== f.params.length) {
        this.error(f, `duplicate parameter in function '${f.name}'`, `Each parameter in 'tich ${f.name}(...)' must have a unique name.`);
      }
      for (const dv of f.defaults) {
        if (dv !== null) this.expr(dv);
      }
      this.block(f.body, true, f.params);
      this.funcDepth -= 1;
      this.loopDepth = saved;
    }

    if (newScope) this.scopes.pop();
  }

  private stmt(s: A.Stmt): void {
    switch (s.kind) {
      case "Let":
        this.expr(s.value);
        this.declare(s, s.name, { kind: s.const ? "const" : "var", arity: null });
        break;
      case "Assign": {
        this.expr(s.value);
        const sym = this.lookup(s.name);
        if (sym === null) {
          this.error(s, `undefined name '${s.name}'`, `Declare '${s.name}' with 'ket ${s.name} = ...' before assigning to it.`);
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
        }
        break;
      }
      case "Print":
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
        this.declare(s, s.name, { kind: "class", arity: null });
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
        this.expr(s.value);
        break;
      case "Import":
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
      case "Break":
      case "Continue":
        if (this.loopDepth === 0) {
          this.error(
            s,
            "'break'/'continue' ('wuok'/'dhi_nyime') outside of a loop",
            "'wuok' and 'dhi_nyime' can only be used inside 'kinde', 'kendo', or 'kuom' loops.",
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
      case "Binary":
        this.expr(e.left);
        this.expr(e.right);
        break;
      case "Call":
        this.expr(e.callee);
        for (const a of e.args) this.expr(a);
        if (e.callee.kind === "Name") {
          const sym = this.lookup(e.callee.name);
          if (sym && sym.kind === "func" && sym.arity !== null) {
            const [lo, hi] = sym.arity;
            if (e.args.length < lo || e.args.length > hi) {
              const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
              this.error(
                e,
                `function '${e.callee.name}' expects ${want} argument(s), got ${e.args.length}`,
                `Check the parameter list of '${e.callee.name}'.`,
              );
            }
          }
        }
        break;
    }
  }
}
