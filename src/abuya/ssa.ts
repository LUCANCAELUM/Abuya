import * as A from "./ast.js";
import { analyzeBiTonal } from "./bitonal.js";

export interface SsaPhi {
  dest: string;
  variable: string;
  incoming: Array<[string, string]>;
}

export interface SsaInstr {
  op: string;
  dest?: string;
  args: string[];
  meta?: string;
  line: number;
}

export interface SsaBlock {
  id: string;
  preds: string[];
  succs: string[];
  phis: SsaPhi[];
  instrs: SsaInstr[];
  terminator: string;
}

export interface SsaFunction {
  name: string;
  params: string[];
  isGenerator: boolean;
  tone: string;
  atr: string;
  effect: string;
  blocks: SsaBlock[];
}

export interface SsaModule {
  functions: SsaFunction[];
  stats: {
    blocks: number;
    instructions: number;
    phis: number;
    generators: number;
    pureFunctions: number;
  };
}

class SsaFnBuilder {
  readonly blocks: SsaBlock[] = [];
  private readonly blockById = new Map<string, SsaBlock>();
  private cur: SsaBlock;
  private regCounter = 0;
  private lblCounter = 0;
  private readonly versions = new Map<string, number>();
  private readonly active = new Map<string, string>();
  isGenerator = false;

  constructor(readonly name: string, readonly params: string[]) {
    this.cur = this.newBlock("entry");
    for (const p of params) {
      const reg = this.nextVar(p);
      this.active.set(p, reg);
    }
  }

  private newBlock(prefix: string): SsaBlock {
    const id = this.blockById.has(prefix) ? `${prefix}.${this.lblCounter++}` : prefix;
    const blk: SsaBlock = { id, preds: [], succs: [], phis: [], instrs: [], terminator: "" };
    this.blocks.push(blk);
    this.blockById.set(id, blk);
    return blk;
  }

  private link(from: SsaBlock, to: SsaBlock): void {
    if (!from.succs.includes(to.id)) from.succs.push(to.id);
    if (!to.preds.includes(from.id)) to.preds.push(from.id);
  }

  private nextTemp(): string {
    return `%t${this.regCounter++}`;
  }

  private nextVar(name: string): string {
    const v = (this.versions.get(name) ?? 0) + 1;
    this.versions.set(name, v);
    const reg = `%${name}.${v}`;
    this.active.set(name, reg);
    return reg;
  }

  private readVar(name: string): string {
    return this.active.get(name) ?? `@${name}`;
  }

  private snapshot(): Map<string, string> {
    return new Map(this.active);
  }

  private restore(snap: Map<string, string>): void {
    this.active.clear();
    for (const [k, v] of snap.entries()) this.active.set(k, v);
  }

  private emitExpr(e: A.Expr): string {
    switch (e.kind) {
      case "Num":
        return String(e.value);
      case "Bool":
        return e.value ? "adier" : "miriambo";
      case "Null":
        return "onge";
      case "Str":
        return JSON.stringify(e.value);
      case "Name":
        return this.readVar(e.name);
      case "Unary": {
        const operand = this.emitExpr(e.operand);
        const dest = this.nextTemp();
        this.cur.instrs.push({ op: e.op === "not" ? "bool_not" : "neg", dest, args: [operand], line: e.line });
        return dest;
      }
      case "Binary": {
        const l = this.emitExpr(e.left);
        const r = this.emitExpr(e.right);
        const dest = this.nextTemp();
        this.cur.instrs.push({ op: `bin(${e.op})`, dest, args: [l, r], line: e.line });
        return dest;
      }
      case "Call": {
        const fn = this.emitExpr(e.callee);
        const args = e.args.map((a) => this.emitExpr(a));
        const dest = this.nextTemp();
        this.cur.instrs.push({ op: "call", dest, args: [fn, ...args], line: e.line });
        return dest;
      }
      case "Member": {
        const obj = this.emitExpr(e.target);
        const dest = this.nextTemp();
        this.cur.instrs.push({ op: "get_member", dest, args: [obj, e.name], line: e.line });
        return dest;
      }
      case "Index": {
        const obj = this.emitExpr(e.target);
        const idx = this.emitExpr(e.index);
        const dest = this.nextTemp();
        this.cur.instrs.push({ op: "get_index", dest, args: [obj, idx], line: e.line });
        return dest;
      }
      case "ListLit":
      case "TupleLit":
      case "SetLit": {
        const items = e.items.map((x) => this.emitExpr(x));
        const dest = this.nextTemp();
        this.cur.instrs.push({ op: e.kind.toLowerCase(), dest, args: items, line: e.line });
        return dest;
      }
      case "MapLit": {
        const flat: string[] = [];
        for (const [k, v] of e.pairs) {
          flat.push(this.emitExpr(k), this.emitExpr(v));
        }
        const dest = this.nextTemp();
        this.cur.instrs.push({ op: "maplit", dest, args: flat, line: e.line });
        return dest;
      }
      case "Await": {
        const task = this.emitExpr(e.expr);
        const dest = this.nextTemp();
        this.cur.instrs.push({ op: "await", dest, args: [task], line: e.line });
        return dest;
      }
    }
  }

  emitStmts(stmts: A.Stmt[], breakTarget?: string, contTarget?: string): void {
    for (const s of stmts) {
      if (this.cur.terminator) break;
      this.emitStmt(s, breakTarget, contTarget);
    }
  }

  private emitStmt(s: A.Stmt, breakTarget?: string, contTarget?: string): void {
    switch (s.kind) {
      case "FuncDef":
      case "ClassDef":
      case "InterfaceDef":
        return;
      case "Import": {
        const dest = this.nextVar(s.alias);
        this.cur.instrs.push({ op: "import", dest, args: [JSON.stringify(s.path)], line: s.line });
        return;
      }
      case "Let": {
        const val = this.emitExpr(s.value);
        const dest = this.nextVar(s.name);
        const prof = analyzeBiTonal(s.name);
        const meta = prof.markers.length > 0 ? `[${prof.mutability}]` : undefined;
        this.cur.instrs.push({ op: s.const ? "const_bind" : "let_bind", dest, args: [val], meta, line: s.line });
        return;
      }
      case "Assign": {
        const val = this.emitExpr(s.value);
        const dest = this.nextVar(s.name);
        this.cur.instrs.push({ op: "assign", dest, args: [val], line: s.line });
        return;
      }
      case "IndexAssign": {
        const t = this.emitExpr(s.target);
        const ix = this.emitExpr(s.index);
        const v = this.emitExpr(s.value);
        this.cur.instrs.push({ op: "set_index", args: [t, ix, v], line: s.line });
        return;
      }
      case "MemberAssign": {
        const t = this.emitExpr(s.target);
        const v = this.emitExpr(s.value);
        this.cur.instrs.push({ op: "set_member", args: [t, s.name, v], line: s.line });
        return;
      }
      case "Print": {
        const args = s.args.map((a) => this.emitExpr(a));
        this.cur.instrs.push({ op: "nyis", args, line: s.line });
        return;
      }
      case "ExprStmt":
        this.emitExpr(s.expr);
        return;
      case "Yield": {
        this.isGenerator = true;
        const val = s.value ? this.emitExpr(s.value) : "onge";
        this.cur.instrs.push({ op: "miyo_yield", args: [val], line: s.line });
        return;
      }
      case "SeqBlock": {
        const seqBlk = this.newBlock(s.label ? `chwech.${s.label}` : "chwech");
        const afterBlk = this.newBlock("chwech.done");
        this.cur.terminator = `br %${seqBlk.id}`;
        this.link(this.cur, seqBlk);
        this.cur = seqBlk;
        this.emitStmts(s.body, breakTarget, contTarget);
        if (!this.cur.terminator) {
          this.cur.terminator = `br %${afterBlk.id}`;
          this.link(this.cur, afterBlk);
        }
        this.cur = afterBlk;
        return;
      }
      case "If": {
        const condReg = this.emitExpr(s.cond);
        const preSnap = this.snapshot();
        const thenBlk = this.newBlock("nyiso.then");
        const elseBlk = s.orelse ? this.newBlock("nyiso.else") : null;
        const joinBlk = this.newBlock("nyiso.join");
        this.cur.terminator = `br_cond ${condReg}, %${thenBlk.id}, %${(elseBlk ?? joinBlk).id}`;
        this.link(this.cur, thenBlk);
        this.link(this.cur, elseBlk ?? joinBlk);

        this.cur = thenBlk;
        this.emitStmts(s.then, breakTarget, contTarget);
        const thenEnd = this.cur;
        const thenSnap = this.snapshot();
        const thenLive = !thenEnd.terminator;
        if (thenLive) {
          thenEnd.terminator = `br %${joinBlk.id}`;
          this.link(thenEnd, joinBlk);
        }

        let elseEnd = this.cur;
        let elseSnap = preSnap;
        let elseLive = !elseBlk;
        if (elseBlk) {
          this.restore(preSnap);
          this.cur = elseBlk;
          this.emitStmts(s.orelse!, breakTarget, contTarget);
          elseEnd = this.cur;
          elseSnap = this.snapshot();
          elseLive = !elseEnd.terminator;
          if (elseLive) {
            elseEnd.terminator = `br %${joinBlk.id}`;
            this.link(elseEnd, joinBlk);
          }
        }

        this.restore(preSnap);
        this.cur = joinBlk;
        const allKeys = new Set([...thenSnap.keys(), ...elseSnap.keys()]);
        for (const k of allKeys) {
          const tv = thenSnap.get(k);
          const ev = elseSnap.get(k);
          if (tv && ev && tv !== ev && thenLive && elseLive) {
            const dest = this.nextVar(k);
            joinBlk.phis.push({
              dest,
              variable: k,
              incoming: [
                [thenEnd.id, tv],
                [elseBlk ? elseEnd.id : joinBlk.preds[0] ?? "entry", ev],
              ],
            });
          } else if (thenLive && tv && !elseLive) {
            this.active.set(k, tv);
          } else if (elseLive && ev && !thenLive) {
            this.active.set(k, ev);
          }
        }
        return;
      }
      case "While":
      case "Repeat":
      case "For": {
        const preSnap = this.snapshot();
        const headBlk = this.newBlock("dwoko.head");
        const bodyBlk = this.newBlock("dwoko.body");
        const exitBlk = this.newBlock("dwoko.exit");

        if (s.kind === "For") {
          const iter = this.emitExpr(s.iterable);
          this.cur.instrs.push({ op: "iter_init", args: [iter], line: s.line });
        } else if (s.kind === "Repeat") {
          const cnt = this.emitExpr(s.count);
          this.cur.instrs.push({ op: "repeat_init", args: [cnt], line: s.line });
        }

        const entryBlk = this.cur;
        entryBlk.terminator = `br %${headBlk.id}`;
        this.link(entryBlk, headBlk);

        this.cur = headBlk;
        const condReg =
          s.kind === "While"
            ? this.emitExpr(s.cond)
            : s.kind === "Repeat"
              ? this.nextTemp()
              : this.nextVar(s.var);
        if (s.kind === "Repeat") {
          headBlk.instrs.push({ op: "repeat_has_next", dest: condReg, args: [], line: s.line });
        } else if (s.kind === "For") {
          headBlk.instrs.push({ op: "iter_next", dest: condReg, args: [], line: s.line });
        }
        headBlk.terminator = `br_cond ${condReg}, %${bodyBlk.id}, %${exitBlk.id}`;
        this.link(headBlk, bodyBlk);
        this.link(headBlk, exitBlk);

        this.cur = bodyBlk;
        this.emitStmts(s.body, exitBlk.id, headBlk.id);
        const bodyEnd = this.cur;
        const bodySnap = this.snapshot();
        if (!bodyEnd.terminator) {
          bodyEnd.terminator = `br %${headBlk.id}`;
          this.link(bodyEnd, headBlk);
        }

        for (const [k, preVal] of preSnap.entries()) {
          const postVal = bodySnap.get(k);
          if (postVal && postVal !== preVal) {
            const phiReg = `%${k}.phi.${headBlk.id}`;
            headBlk.phis.push({
              dest: phiReg,
              variable: k,
              incoming: [
                [entryBlk.id, preVal],
                [bodyEnd.id, postVal],
              ],
            });
            this.active.set(k, phiReg);
          }
        }
        this.cur = exitBlk;
        return;
      }
      case "Break":
        if (breakTarget) {
          this.cur.terminator = `br %${breakTarget}`;
          const tb = this.blockById.get(breakTarget);
          if (tb) this.link(this.cur, tb);
        } else {
          this.cur.terminator = "break_unstructured";
        }
        return;
      case "Continue":
        if (contTarget) {
          this.cur.terminator = `br %${contTarget}`;
          const tb = this.blockById.get(contTarget);
          if (tb) this.link(this.cur, tb);
        } else {
          this.cur.terminator = "continue_unstructured";
        }
        return;
      case "Return": {
        const v = s.value ? this.emitExpr(s.value) : "onge";
        this.cur.terminator = `ret ${v}`;
        return;
      }
      case "Throw": {
        const v = this.emitExpr(s.value);
        this.cur.terminator = `throw ${v}`;
        return;
      }
      case "Try": {
        const tryBlk = this.newBlock("tem.body");
        const doneBlk = this.newBlock("tem.done");
        this.cur.terminator = `br_try %${tryBlk.id}`;
        this.link(this.cur, tryBlk);
        this.cur = tryBlk;
        this.emitStmts(s.body, breakTarget, contTarget);
        if (!this.cur.terminator) {
          this.cur.terminator = `br %${doneBlk.id}`;
          this.link(this.cur, doneBlk);
        }
        if (s.handler) {
          const catchBlk = this.newBlock("kawo.body");
          this.link(tryBlk, catchBlk);
          this.cur = catchBlk;
          if (s.var) this.nextVar(s.var);
          this.emitStmts(s.handler, breakTarget, contTarget);
          if (!this.cur.terminator) {
            this.cur.terminator = `br %${doneBlk.id}`;
            this.link(this.cur, doneBlk);
          }
        }
        if (s.final) {
          const finBlk = this.newBlock("gikone.body");
          this.link(doneBlk, finBlk);
          const afterFin = this.newBlock("gikone.done");
          doneBlk.terminator = `br %${finBlk.id}`;
          this.cur = finBlk;
          this.emitStmts(s.final, breakTarget, contTarget);
          if (!this.cur.terminator) {
            this.cur.terminator = `br %${afterFin.id}`;
            this.link(this.cur, afterFin);
          }
          this.cur = afterFin;
        } else {
          this.cur = doneBlk;
        }
        return;
      }
      case "Match": {
        const subj = this.emitExpr(s.subject);
        const endBlk = this.newBlock("pimo.done");
        for (const [idx, [, body]] of s.cases.entries()) {
          const armBlk = this.newBlock(`pimo.case.${idx}`);
          this.link(this.cur, armBlk);
          const saved = this.cur;
          this.cur = armBlk;
          this.cur.instrs.push({ op: "match_arm", args: [subj], line: s.line });
          this.emitStmts(body, breakTarget, contTarget);
          if (!this.cur.terminator) {
            this.cur.terminator = `br %${endBlk.id}`;
            this.link(this.cur, endBlk);
          }
          this.cur = saved;
        }
        this.cur.terminator = `switch ${subj} -> ${s.cases.map((_, i) => `%pimo.case.${i}`).join(", ")}`;
        this.cur = endBlk;
        return;
      }
    }
  }

  finish(): SsaFunction {
    if (!this.cur.terminator) {
      this.cur.terminator = this.name === "__main__" ? "halt" : "ret onge";
    }
    const prof = analyzeBiTonal(this.name);
    return {
      name: this.name,
      params: this.params,
      isGenerator: this.isGenerator,
      tone: prof.tone,
      atr: prof.atr,
      effect: prof.effect,
      blocks: this.blocks,
    };
  }
}

export function lowerToSSA(prog: A.Program): SsaModule {
  const functions: SsaFunction[] = [];

  const collectFuncs = (stmts: A.Stmt[]) => {
    for (const s of stmts) {
      if (s.kind === "FuncDef") {
        const b = new SsaFnBuilder(s.name, s.params);
        b.emitStmts(s.body);
        functions.push(b.finish());
        collectFuncs(s.body);
      } else if (s.kind === "ClassDef") {
        for (const m of s.methods) {
          const b = new SsaFnBuilder(`${s.name}.${m.name}`, m.params);
          b.emitStmts(m.body);
          functions.push(b.finish());
        }
      }
    }
  };

  collectFuncs(prog.body);
  const mainB = new SsaFnBuilder("__main__", []);
  mainB.emitStmts(prog.body);
  functions.push(mainB.finish());

  let blocks = 0;
  let instructions = 0;
  let phis = 0;
  let generators = 0;
  let pureFunctions = 0;
  for (const f of functions) {
    blocks += f.blocks.length;
    if (f.isGenerator) generators++;
    if (f.effect === "pure") pureFunctions++;
    for (const blk of f.blocks) {
      phis += blk.phis.length;
      instructions += blk.instrs.length;
    }
  }

  return {
    functions,
    stats: { blocks, instructions, phis, generators, pureFunctions },
  };
}

export function formatSSAGraph(mod: SsaModule): string {
  const lines: string[] = [
    `; === ABUYA SSA GRAPH (${mod.functions.length} fn, ${mod.stats.blocks} blocks, ${mod.stats.phis} phi, ${mod.stats.instructions} instrs, ${mod.stats.generators} streams) ===`,
  ];
  for (const fn of mod.functions) {
    const flags = [
      fn.isGenerator ? "yield:miyo" : null,
      fn.tone !== "neutral" ? `tone:${fn.tone}` : null,
      fn.atr !== "neutral" ? `atr:${fn.atr}` : null,
      fn.effect !== "neutral" ? `effect:${fn.effect}` : null,
    ]
      .filter(Boolean)
      .join(", ");
    lines.push(
      `\nfn ${fn.name}(${fn.params.join(", ")})${flags ? ` [${flags}]` : ""} {`,
    );
    for (const blk of fn.blocks) {
      const predInfo = blk.preds.length > 0 ? `  ; preds: ${blk.preds.join(", ")}` : "";
      lines.push(`  ${blk.id}:${predInfo}`);
      for (const p of blk.phis) {
        const pairs = p.incoming.map(([b, v]) => `[%${b}: ${v}]`).join(", ");
        lines.push(`    ${p.dest} = phi ${p.variable} ${pairs}`);
      }
      for (const ins of blk.instrs) {
        const lhs = ins.dest ? `${ins.dest} = ` : "";
        const meta = ins.meta ? ` ${ins.meta}` : "";
        lines.push(`    ${lhs}${ins.op} ${ins.args.join(", ")}${meta}`);
      }
      if (blk.terminator) lines.push(`    ${blk.terminator}`);
    }
    lines.push("}");
  }
  return lines.join("\n");
}
