import type {
  BlockNode,
  ExprNode,
  FuncDeclNode,
  ModuleItem,
  ProgramAst,
  StmtNode,
} from "./ast.js";
import type { OwnershipMarker } from "./lexer.js";
import type { MirBasicBlock, MirFunction, MirInstruction, MirModule } from "./mir.js";
import type { EffectKind } from "./spec.js";
import { computeDominance } from "./dominance.js";

export interface AbuyaSsaPhi {
  dest: string;
  variable: string;
  incoming: Array<{ block: string; value: string }>;
}

export type AbuyaSsaInstruction =
  | { op: "ConstInt"; dest: string; value: bigint; line?: number }
  | { op: "ConstFloat"; dest: string; value: number; line?: number }
  | { op: "ConstBool"; dest: string; value: boolean; line?: number }
  | { op: "ConstStr"; dest: string; value: string; line?: number }
  | { op: "ConstUnit"; dest: string; line?: number }
  | { op: "Copy"; dest: string; src: string; line?: number }
  | { op: "Move"; dest: string; src: string; line?: number }
  | { op: "Borrow"; dest: string; src: string; mode: OwnershipMarker; line?: number }
  | { op: "Drop"; target: string; line?: number }
  | { op: "BinOp"; dest: string; binOp: string; left: string; right: string; line?: number }
  | { op: "UnaryOp"; dest: string; unaryOp: string; src: string; line?: number }
  | { op: "MakeArray"; dest: string; items: string[]; line?: number }
  | { op: "MakeAdt"; dest: string; tag: string; payload: string; line?: number }
  | { op: "ExtractAdt"; dest: string; src: string; index: number; line?: number }
  | { op: "MatchTag"; dest: string; src: string; tag: string; line?: number }
  | { op: "Call"; dest: string; callee: string; args: string[]; line?: number }
  | { op: "Yield"; src: string; line?: number }
  | { op: "Print"; args: string[]; line?: number }
  | { op: "Jump"; targetBb: string; line?: number }
  | { op: "Branch"; cond: string; thenBb: string; elseBb: string; line?: number }
  | { op: "Return"; src: string | null; line?: number };

export interface AbuyaSsaBlock {
  label: string;
  preds: string[];
  succs: string[];
  phis: AbuyaSsaPhi[];
  instructions: AbuyaSsaInstruction[];
  lines?: number[];
}

export interface AbuyaSsaFunction {
  name: string;
  params: string[];
  effects: EffectKind[];
  isCoroutine: boolean;
  blocks: AbuyaSsaBlock[];
}

export interface SsaOptimizationStats {
  foldedConstants: number;
  gvnRedundanciesEliminated: number;
  copyPropagationsEliminated: number;
  eliminatedDeadInstructions: number;
  deadInstructionsRemoved: number;
  eliminatedPhis: number;
  prunedUnreachableBlocks: number;
  prunedBlocks: number;
}

export interface AbuyaSsaModule {
  specVersion: "0.1.0";
  functions: AbuyaSsaFunction[];
  adtDeclarations: Array<{ name: string; variants: string[] }>;
  stats: SsaOptimizationStats;
}

class SsaFnBuilder {
  readonly blocks: AbuyaSsaBlock[] = [];
  private readonly blockMap = new Map<string, AbuyaSsaBlock>();
  private cur: AbuyaSsaBlock;
  private tempCounter = 0;
  private labelCounter = 0;
  private readonly varVersions = new Map<string, number>();
  private activeVars = new Map<string, string>();
  private currentLine = 1;
  private scopeBindings: string[][] = [[]];
  private loopStack: Array<{ breakBb: string; continueBb: string }> = [];

  constructor(
    readonly name: string,
    readonly params: string[],
    readonly effects: EffectKind[],
    readonly isCoroutine: boolean,
  ) {
    this.cur = this.newBlock("entry");
    for (const p of params) {
      const reg = this.newVar(p);
      this.activeVars.set(p, reg);
    }
  }

  newBlock(prefix: string): AbuyaSsaBlock {
    this.labelCounter += 1;
    const label = `${prefix}_${this.labelCounter}`;
    const blk: AbuyaSsaBlock = {
      label,
      preds: [],
      succs: [],
      phis: [],
      instructions: [],
      lines: [],
    };
    this.blocks.push(blk);
    this.blockMap.set(label, blk);
    return blk;
  }

  link(from: AbuyaSsaBlock, to: AbuyaSsaBlock): void {
    if (!from.succs.includes(to.label)) from.succs.push(to.label);
    if (!to.preds.includes(from.label)) to.preds.push(from.label);
  }

  newTemp(): string {
    this.tempCounter += 1;
    return `%t${this.tempCounter}`;
  }

  newVar(name: string): string {
    const v = (this.varVersions.get(name) ?? 0) + 1;
    this.varVersions.set(name, v);
    const reg = `%${name}.${v}`;
    this.activeVars.set(name, reg);
    return reg;
  }

  readVar(name: string): string {
    return this.activeVars.get(name) ?? name;
  }

  snapshot(): Map<string, string> {
    return new Map(this.activeVars);
  }

  restore(snap: Map<string, string>): void {
    this.activeVars = new Map(snap);
  }

  switchTo(bb: AbuyaSsaBlock): void {
    this.cur = bb;
  }

  emit(inst: AbuyaSsaInstruction): void {
    this.cur.instructions.push(inst);
    if (!this.cur.lines) this.cur.lines = [];
    this.cur.lines.push(this.currentLine);
  }

  hasTerminator(bb: AbuyaSsaBlock = this.cur): boolean {
    const last = bb.instructions[bb.instructions.length - 1];
    return Boolean(last && (last.op === "Return" || last.op === "Jump" || last.op === "Branch"));
  }

  pushScope(): void {
    this.scopeBindings.push([]);
  }

  trackBinding(name: string): void {
    if (this.scopeBindings.length === 0) {
      this.scopeBindings.push([]);
    }
    this.scopeBindings[this.scopeBindings.length - 1].push(name);
  }

  popScopeAndDrop(): void {
    const names = this.scopeBindings.pop() ?? [];
    for (let i = names.length - 1; i >= 0; i--) {
      this.emit({ op: "Drop", target: names[i], line: this.currentLine });
    }
  }

  private emitDropsDownTo(targetDepth: number): void {
    for (let d = this.scopeBindings.length - 1; d >= targetDepth; d--) {
      const names = this.scopeBindings[d] ?? [];
      for (let i = names.length - 1; i >= 0; i--) {
        this.emit({ op: "Drop", target: names[i], line: this.currentLine });
      }
    }
  }

  lowerExpr(expr: ExprNode): string {
    if (expr.span?.line) this.currentLine = expr.span.line;
    switch (expr.kind) {
      case "Int": {
        const d = this.newTemp();
        this.emit({ op: "ConstInt", dest: d, value: expr.value, line: this.currentLine });
        return d;
      }
      case "Float": {
        const d = this.newTemp();
        this.emit({ op: "ConstFloat", dest: d, value: expr.value, line: this.currentLine });
        return d;
      }
      case "Bool": {
        const d = this.newTemp();
        this.emit({ op: "ConstBool", dest: d, value: expr.value, line: this.currentLine });
        return d;
      }
      case "Str": {
        const d = this.newTemp();
        this.emit({ op: "ConstStr", dest: d, value: expr.value, line: this.currentLine });
        return d;
      }
      case "Ident":
        return this.readVar(expr.name);
      case "Morph": {
        const inner = this.lowerExpr(expr.expr);
        const d = this.newTemp();
        if (expr.marker === "Owned") {
          this.emit({ op: "Move", dest: d, src: inner, line: this.currentLine });
        } else {
          this.emit({ op: "Borrow", dest: d, src: inner, mode: expr.marker, line: this.currentLine });
        }
        return d;
      }
      case "Unary": {
        const src = this.lowerExpr(expr.expr);
        const d = this.newTemp();
        this.emit({ op: "UnaryOp", dest: d, unaryOp: expr.op, src, line: this.currentLine });
        return d;
      }
      case "Binary": {
        const left = this.lowerExpr(expr.left);
        const right = this.lowerExpr(expr.right);
        const d = this.newTemp();
        this.emit({ op: "BinOp", dest: d, binOp: expr.op, left, right, line: this.currentLine });
        return d;
      }
      case "Assign": {
        const val = this.lowerExpr(expr.value);
        if (expr.target.kind === "Ident") {
          const dest = this.newVar(expr.target.name);
          if (expr.op === "=") {
            this.emit({ op: "Copy", dest, src: val, line: this.currentLine });
          } else {
            const prev = this.readVar(expr.target.name);
            const binOp = expr.op.slice(0, 1);
            const tmp = this.newTemp();
            this.emit({ op: "BinOp", dest: tmp, binOp, left: prev, right: val, line: this.currentLine });
            this.emit({ op: "Copy", dest, src: tmp, line: this.currentLine });
          }
          return dest;
        }
        return val;
      }
      case "Pipe": {
        const lhs = this.lowerExpr(expr.left);
        if (expr.right.kind === "Call" && expr.right.callee.kind === "Ident") {
          const rest = expr.right.args.map((a) => this.lowerExpr(a));
          const d = this.newTemp();
          this.emit({ op: "Call", dest: d, callee: expr.right.callee.name, args: [lhs, ...rest], line: this.currentLine });
          return d;
        }
        if (expr.right.kind === "Ident") {
          const d = this.newTemp();
          this.emit({ op: "Call", dest: d, callee: expr.right.name, args: [lhs], line: this.currentLine });
          return d;
        }
        return this.lowerExpr(expr.right);
      }
      case "Call": {
        const args = expr.args.map((a) => this.lowerExpr(a));
        if (expr.callee.kind === "Ident") {
          if (expr.callee.name === "print" || expr.callee.name === "nyis") {
            this.emit({ op: "Print", args, line: this.currentLine });
            const u = this.newTemp();
            this.emit({ op: "ConstUnit", dest: u, line: this.currentLine });
            return u;
          }
          const d = this.newTemp();
          this.emit({ op: "Call", dest: d, callee: expr.callee.name, args, line: this.currentLine });
          return d;
        }
        const d = this.newTemp();
        this.emit({ op: "ConstUnit", dest: d, line: this.currentLine });
        return d;
      }
      case "Array": {
        const items = expr.items.map((it) => this.lowerExpr(it));
        const d = this.newTemp();
        this.emit({ op: "MakeArray", dest: d, items, line: this.currentLine });
        return d;
      }
      case "ResultOk": {
        const payload = this.lowerExpr(expr.value);
        const d = this.newTemp();
        this.emit({ op: "MakeAdt", dest: d, tag: "Yie", payload, line: this.currentLine });
        return d;
      }
      case "ResultErr": {
        const payload = this.lowerExpr(expr.value);
        const d = this.newTemp();
        this.emit({ op: "MakeAdt", dest: d, tag: "Ketho", payload, line: this.currentLine });
        return d;
      }
      case "Match": {
        const subj = this.lowerExpr(expr.subject);
        const outVar = this.newVar("match_res");
        const joinBb = this.newBlock("match_join");
        const preSnap = this.snapshot();
        const armIncoming: Array<{ block: string; value: string }> = [];

        for (const arm of expr.arms) {
          const armBb = this.newBlock("arm");
          const nextArmBb = this.newBlock("next_arm");
          this.link(this.cur, armBb);
          this.link(this.cur, nextArmBb);

          if (arm.pattern.kind === "Ctor") {
            const cmp = this.newTemp();
            this.emit({ op: "MatchTag", dest: cmp, src: subj, tag: arm.pattern.name, line: this.currentLine });
            this.emit({ op: "Branch", cond: cmp, thenBb: armBb.label, elseBb: nextArmBb.label, line: this.currentLine });
            this.switchTo(armBb);
            this.pushScope();
            if (arm.pattern.args[0]?.kind === "Ident") {
              const bindName = arm.pattern.args[0].name;
              const bindReg = this.newVar(bindName);
              this.emit({ op: "ExtractAdt", dest: bindReg, src: subj, index: 0, line: this.currentLine });
              this.trackBinding(bindName);
            }
            const armVal = this.lowerExpr(arm.body);
            armIncoming.push({ block: this.cur.label, value: armVal });
            this.popScopeAndDrop();
            if (!this.hasTerminator()) {
              this.emit({ op: "Jump", targetBb: joinBb.label, line: this.currentLine });
              this.link(this.cur, joinBb);
            }
            this.switchTo(nextArmBb);
          } else {
            this.emit({ op: "Jump", targetBb: armBb.label, line: this.currentLine });
            this.switchTo(armBb);
            this.pushScope();
            if (arm.pattern.kind === "Ident") {
              const bindReg = this.newVar(arm.pattern.name);
              this.emit({ op: "Copy", dest: bindReg, src: subj, line: this.currentLine });
              this.trackBinding(arm.pattern.name);
            }
            const armVal = this.lowerExpr(arm.body);
            armIncoming.push({ block: this.cur.label, value: armVal });
            this.popScopeAndDrop();
            if (!this.hasTerminator()) {
              this.emit({ op: "Jump", targetBb: joinBb.label, line: this.currentLine });
              this.link(this.cur, joinBb);
            }
            this.switchTo(nextArmBb);
          }
        }

        if (!this.hasTerminator()) {
          this.emit({ op: "Jump", targetBb: joinBb.label, line: this.currentLine });
          this.link(this.cur, joinBb);
        }

        this.restore(preSnap);
        this.switchTo(joinBb);
        if (armIncoming.length > 0) {
          joinBb.phis.push({
            dest: outVar,
            variable: "match_res",
            incoming: armIncoming,
          });
          this.activeVars.set("match_res", outVar);
        }
        return outVar;
      }
      case "Field": {
        const tgt = this.lowerExpr(expr.target);
        const d = this.newTemp();
        this.emit({ op: "Call", dest: d, callee: `__field_${expr.field}`, args: [tgt], line: this.currentLine });
        return d;
      }
      case "Index": {
        const tgt = this.lowerExpr(expr.target);
        const ix = this.lowerExpr(expr.index);
        const d = this.newTemp();
        this.emit({ op: "Call", dest: d, callee: "__index", args: [tgt, ix], line: this.currentLine });
        return d;
      }
    }
  }

  lowerStmt(stmt: StmtNode): void {
    if (stmt.span?.line) this.currentLine = stmt.span.line;
    switch (stmt.kind) {
      case "Binding": {
        const rhs = this.lowerExpr(stmt.value);
        const dest = this.newVar(stmt.name);
        if (stmt.ownership === "Owned") {
          this.emit({ op: "Move", dest, src: rhs, line: this.currentLine });
        } else {
          this.emit({ op: "Copy", dest, src: rhs, line: this.currentLine });
        }
        this.trackBinding(stmt.name);
        break;
      }
      case "AssignStmt": {
        const val = this.lowerExpr(stmt.value);
        if (stmt.target.kind === "Ident") {
          const name = stmt.target.name;
          const dest = this.newVar(name);
          if (stmt.op === "=") {
            this.emit({ op: "Copy", dest, src: val, line: this.currentLine });
          } else {
            const prev = this.readVar(name);
            const binOp = stmt.op.slice(0, 1);
            const tmp = this.newTemp();
            this.emit({ op: "BinOp", dest: tmp, binOp, left: prev, right: val, line: this.currentLine });
            this.emit({ op: "Copy", dest, src: tmp, line: this.currentLine });
          }
        }
        break;
      }
      case "Conditional": {
        const cond = this.lowerExpr(stmt.cond);
        const thenBb = this.newBlock("nyiso_then");
        const elseBb = this.newBlock("nyiso_else");
        const joinBb = this.newBlock("nyiso_join");

        const preEntry = this.cur;
        const preSnap = this.snapshot();

        this.emit({ op: "Branch", cond, thenBb: thenBb.label, elseBb: (stmt.elseBlock ? elseBb.label : joinBb.label), line: this.currentLine });
        this.link(preEntry, thenBb);
        this.link(preEntry, stmt.elseBlock ? elseBb : joinBb);

        // Lower Then Branch
        this.switchTo(thenBb);
        this.pushScope();
        for (const s of stmt.thenBlock) this.lowerStmt(s);
        const thenEnd = this.cur;
        const thenSnap = this.snapshot();
        const thenLive = !this.hasTerminator(thenEnd);
        if (thenLive) {
          this.popScopeAndDrop();
          this.emit({ op: "Jump", targetBb: joinBb.label, line: this.currentLine });
          this.link(thenEnd, joinBb);
        } else {
          this.scopeBindings.pop();
        }

        // Lower Else Branch
        let elseEnd = preEntry;
        let elseSnap = preSnap;
        let elseLive = !stmt.elseBlock;
        if (stmt.elseBlock) {
          this.restore(preSnap);
          this.switchTo(elseBb);
          this.pushScope();
          for (const s of stmt.elseBlock) this.lowerStmt(s);
          elseEnd = this.cur;
          elseSnap = this.snapshot();
          elseLive = !this.hasTerminator(elseEnd);
          if (elseLive) {
            this.popScopeAndDrop();
            this.emit({ op: "Jump", targetBb: joinBb.label, line: this.currentLine });
            this.link(elseEnd, joinBb);
          } else {
            this.scopeBindings.pop();
          }
        }

        // Merge in Join Block with Phi Nodes
        this.restore(preSnap);
        this.switchTo(joinBb);
        const allKeys = new Set([...thenSnap.keys(), ...elseSnap.keys()]);
        for (const k of allKeys) {
          const tv = thenSnap.get(k);
          const ev = elseSnap.get(k);
          if (tv && ev && tv !== ev && thenLive && elseLive) {
            const phiDest = this.newVar(k);
            joinBb.phis.push({
              dest: phiDest,
              variable: k,
              incoming: [
                { block: thenEnd.label, value: tv },
                { block: stmt.elseBlock ? elseEnd.label : preEntry.label, value: ev },
              ],
            });
            this.activeVars.set(k, phiDest);
          } else if (thenLive && tv && !elseLive) {
            this.activeVars.set(k, tv);
          } else if (elseLive && ev && !thenLive) {
            this.activeVars.set(k, ev);
          } else if (tv) {
            this.activeVars.set(k, tv);
          }
        }
        break;
      }
      case "While": {
        const preEntry = this.cur;
        const preSnap = this.snapshot();
        const hdrBb = this.newBlock("while_hdr");
        const bodyBb = this.newBlock("while_body");
        const exitBb = this.newBlock("while_exit");

        this.emit({ op: "Jump", targetBb: hdrBb.label, line: this.currentLine });
        this.link(preEntry, hdrBb);

        // Header receives candidate phis for variables that could be modified
        this.switchTo(hdrBb);
        const loopPhis: Array<{ phi: AbuyaSsaPhi; variable: string; preVal: string }> = [];
        for (const [k, preVal] of preSnap.entries()) {
          const phiDest = `%${k}.phi.${hdrBb.label}`;
          const phi: AbuyaSsaPhi = {
            dest: phiDest,
            variable: k,
            incoming: [{ block: preEntry.label, value: preVal }],
          };
          hdrBb.phis.push(phi);
          this.activeVars.set(k, phiDest);
          loopPhis.push({ phi, variable: k, preVal });
        }

        const cond = this.lowerExpr(stmt.cond);
        this.emit({ op: "Branch", cond, thenBb: bodyBb.label, elseBb: exitBb.label, line: this.currentLine });
        this.link(hdrBb, bodyBb);
        this.link(hdrBb, exitBb);

        // Lower body
        this.switchTo(bodyBb);
        this.pushScope();
        this.loopStack.push({ breakBb: exitBb.label, continueBb: hdrBb.label });
        for (const s of stmt.body) this.lowerStmt(s);
        this.loopStack.pop();
        const bodyEnd = this.cur;
        const bodySnap = this.snapshot();
        const bodyLive = !this.hasTerminator(bodyEnd);
        if (bodyLive) {
          this.popScopeAndDrop();
          this.emit({ op: "Jump", targetBb: hdrBb.label, line: this.currentLine });
          this.link(bodyEnd, hdrBb);
        } else {
          this.scopeBindings.pop();
        }

        // Fix up loop phis
        const keptPhis: AbuyaSsaPhi[] = [];
        for (const item of loopPhis) {
          const postVal = bodySnap.get(item.variable);
          if (bodyLive && postVal && postVal !== item.preVal) {
            const destVar = this.newVar(item.variable);
            item.phi.dest = destVar;
            item.phi.incoming.push({ block: bodyEnd.label, value: postVal });
            keptPhis.push(item.phi);
            this.activeVars.set(item.variable, destVar);
          } else {
            // Not modified in loop body: discard candidate phi and revert
            this.activeVars.set(item.variable, item.preVal);
          }
        }
        hdrBb.phis = keptPhis;

        this.switchTo(exitBb);
        break;
      }
      case "Repeat": {
        const limit = this.lowerExpr(stmt.count);
        const idxInit = this.newVar("rep_idx");
        const zero = this.newTemp();
        const one = this.newTemp();
        this.emit({ op: "ConstInt", dest: zero, value: 0n, line: this.currentLine });
        this.emit({ op: "ConstInt", dest: one, value: 1n, line: this.currentLine });
        this.emit({ op: "Copy", dest: idxInit, src: zero, line: this.currentLine });

        const preEntry = this.cur;
        const preSnap = this.snapshot();
        const hdrBb = this.newBlock("rep_hdr");
        const bodyBb = this.newBlock("rep_body");
        const exitBb = this.newBlock("rep_exit");

        this.emit({ op: "Jump", targetBb: hdrBb.label, line: this.currentLine });
        this.link(preEntry, hdrBb);

        this.switchTo(hdrBb);
        const loopPhis: Array<{ phi: AbuyaSsaPhi; variable: string; preVal: string }> = [];
        for (const [k, preVal] of preSnap.entries()) {
          const phiDest = `%${k}.phi.${hdrBb.label}`;
          const phi: AbuyaSsaPhi = {
            dest: phiDest,
            variable: k,
            incoming: [{ block: preEntry.label, value: preVal }],
          };
          hdrBb.phis.push(phi);
          this.activeVars.set(k, phiDest);
          loopPhis.push({ phi, variable: k, preVal });
        }

        const curIdx = this.readVar("rep_idx");
        const cond = this.newTemp();
        this.emit({ op: "BinOp", dest: cond, binOp: "<", left: curIdx, right: limit, line: this.currentLine });
        this.emit({ op: "Branch", cond, thenBb: bodyBb.label, elseBb: exitBb.label, line: this.currentLine });
        this.link(hdrBb, bodyBb);
        this.link(hdrBb, exitBb);

        this.switchTo(bodyBb);
        this.pushScope();
        this.loopStack.push({ breakBb: exitBb.label, continueBb: hdrBb.label });
        for (const s of stmt.body) this.lowerStmt(s);
        this.loopStack.pop();
        const bodyEnd = this.cur;
        const bodyLive = !this.hasTerminator(bodyEnd);
        if (bodyLive) {
          this.popScopeAndDrop();
          const nextIdx = this.newVar("rep_idx");
          const incTmp = this.newTemp();
          this.emit({ op: "BinOp", dest: incTmp, binOp: "+", left: this.readVar("rep_idx"), right: one, line: this.currentLine });
          this.emit({ op: "Copy", dest: nextIdx, src: incTmp, line: this.currentLine });
          this.emit({ op: "Jump", targetBb: hdrBb.label, line: this.currentLine });
          this.link(bodyEnd, hdrBb);
        } else {
          this.scopeBindings.pop();
        }

        const bodySnap = this.snapshot();
        const keptPhis: AbuyaSsaPhi[] = [];
        for (const item of loopPhis) {
          const postVal = bodySnap.get(item.variable);
          if (bodyLive && postVal && postVal !== item.preVal) {
            const destVar = this.newVar(item.variable);
            item.phi.dest = destVar;
            item.phi.incoming.push({ block: bodyEnd.label, value: postVal });
            keptPhis.push(item.phi);
            this.activeVars.set(item.variable, destVar);
          } else {
            this.activeVars.set(item.variable, item.preVal);
          }
        }
        hdrBb.phis = keptPhis;

        this.switchTo(exitBb);
        break;
      }
      case "For": {
        const iter = this.lowerExpr(stmt.iterable);
        const idxInit = this.newVar("for_idx");
        const zero = this.newTemp();
        const one = this.newTemp();
        const lenTmp = this.newTemp();
        this.emit({ op: "ConstInt", dest: zero, value: 0n, line: this.currentLine });
        this.emit({ op: "ConstInt", dest: one, value: 1n, line: this.currentLine });
        this.emit({ op: "Copy", dest: idxInit, src: zero, line: this.currentLine });
        this.emit({ op: "Call", dest: lenTmp, callee: "kwan", args: [iter], line: this.currentLine });

        const preEntry = this.cur;
        const preSnap = this.snapshot();
        const hdrBb = this.newBlock("for_hdr");
        const bodyBb = this.newBlock("for_body");
        const exitBb = this.newBlock("for_exit");

        this.emit({ op: "Jump", targetBb: hdrBb.label, line: this.currentLine });
        this.link(preEntry, hdrBb);

        this.switchTo(hdrBb);
        const loopPhis: Array<{ phi: AbuyaSsaPhi; variable: string; preVal: string }> = [];
        for (const [k, preVal] of preSnap.entries()) {
          const phiDest = `%${k}.phi.${hdrBb.label}`;
          const phi: AbuyaSsaPhi = {
            dest: phiDest,
            variable: k,
            incoming: [{ block: preEntry.label, value: preVal }],
          };
          hdrBb.phis.push(phi);
          this.activeVars.set(k, phiDest);
          loopPhis.push({ phi, variable: k, preVal });
        }

        const curIdx = this.readVar("for_idx");
        const cond = this.newTemp();
        this.emit({ op: "BinOp", dest: cond, binOp: "<", left: curIdx, right: lenTmp, line: this.currentLine });
        this.emit({ op: "Branch", cond, thenBb: bodyBb.label, elseBb: exitBb.label, line: this.currentLine });
        this.link(hdrBb, bodyBb);
        this.link(hdrBb, exitBb);

        this.switchTo(bodyBb);
        this.pushScope();
        const elemVar = this.newVar(stmt.variable);
        this.emit({ op: "Call", dest: elemVar, callee: "__index", args: [iter, curIdx], line: this.currentLine });
        this.trackBinding(stmt.variable);

        this.loopStack.push({ breakBb: exitBb.label, continueBb: hdrBb.label });
        for (const s of stmt.body) this.lowerStmt(s);
        this.loopStack.pop();
        const bodyEnd = this.cur;
        const bodyLive = !this.hasTerminator(bodyEnd);
        if (bodyLive) {
          this.popScopeAndDrop();
          const nextIdx = this.newVar("for_idx");
          const incTmp = this.newTemp();
          this.emit({ op: "BinOp", dest: incTmp, binOp: "+", left: this.readVar("for_idx"), right: one, line: this.currentLine });
          this.emit({ op: "Copy", dest: nextIdx, src: incTmp, line: this.currentLine });
          this.emit({ op: "Jump", targetBb: hdrBb.label, line: this.currentLine });
          this.link(bodyEnd, hdrBb);
        } else {
          this.scopeBindings.pop();
        }

        const bodySnap = this.snapshot();
        const keptPhis: AbuyaSsaPhi[] = [];
        for (const item of loopPhis) {
          const postVal = bodySnap.get(item.variable);
          if (bodyLive && postVal && postVal !== item.preVal) {
            const destVar = this.newVar(item.variable);
            item.phi.dest = destVar;
            item.phi.incoming.push({ block: bodyEnd.label, value: postVal });
            keptPhis.push(item.phi);
            this.activeVars.set(item.variable, destVar);
          } else {
            this.activeVars.set(item.variable, item.preVal);
          }
        }
        hdrBb.phis = keptPhis;

        this.switchTo(exitBb);
        break;
      }
      case "Return": {
        const val = stmt.value ? this.lowerExpr(stmt.value) : null;
        this.emitDropsDownTo(0);
        this.emit({ op: "Return", src: val, line: this.currentLine });
        break;
      }
      case "Yield": {
        const val = this.lowerExpr(stmt.value);
        this.emit({ op: "Yield", src: val, line: this.currentLine });
        break;
      }
      case "Break": {
        const top = this.loopStack[this.loopStack.length - 1];
        if (top) {
          this.emit({ op: "Jump", targetBb: top.breakBb, line: this.currentLine });
        }
        break;
      }
      case "Continue": {
        const top = this.loopStack[this.loopStack.length - 1];
        if (top) {
          this.emit({ op: "Jump", targetBb: top.continueBb, line: this.currentLine });
        }
        break;
      }
      case "ExprStmt":
        this.lowerExpr(stmt.expr);
        break;
      case "Block":
        this.pushScope();
        for (const s of stmt.stmts) this.lowerStmt(s);
        if (!this.hasTerminator()) this.popScopeAndDrop();
        else this.scopeBindings.pop();
        break;
    }
  }

  finish(): AbuyaSsaFunction {
    if (!this.hasTerminator(this.cur)) {
      this.popScopeAndDrop();
      this.emit({ op: "Return", src: null, line: this.currentLine });
    }
    return {
      name: this.name,
      params: this.params,
      effects: this.effects,
      isCoroutine: this.isCoroutine,
      blocks: this.blocks,
    };
  }
}

export function lowerAstToSsa(program: ProgramAst): AbuyaSsaModule {
  const functions: AbuyaSsaFunction[] = [];
  const adtDeclarations: Array<{ name: string; variants: string[] }> = [];
  const mainBuilder = new SsaFnBuilder("__main__", [], ["ler"], false);

  for (const item of program.items) {
    if (item.kind === "TypeDecl") {
      adtDeclarations.push({ name: item.name, variants: item.variants.map((v) => v.name) });
    } else if (item.kind === "FuncDecl") {
      const fb = new SsaFnBuilder(
        item.name,
        item.params.map((p) => p.name),
        item.effectAnnotation.effects.length > 0 ? item.effectAnnotation.effects : ["ler"],
        item.isCoroutine,
      );
      for (const s of item.body) fb.lowerStmt(s);
      functions.push(fb.finish());
    } else if (item.kind === "Stmt") {
      mainBuilder.lowerStmt(item.stmt);
    }
  }

  functions.unshift(mainBuilder.finish());

  return {
    specVersion: "0.1.0",
    functions,
    adtDeclarations,
    stats: {
      foldedConstants: 0,
      gvnRedundanciesEliminated: 0,
      copyPropagationsEliminated: 0,
      eliminatedDeadInstructions: 0,
      deadInstructionsRemoved: 0,
      eliminatedPhis: 0,
      prunedUnreachableBlocks: 0,
      prunedBlocks: 0,
    },
  };
}

export function optimizeAbuyaSsa(ssa: AbuyaSsaModule): AbuyaSsaModule {
  let foldedConstants = 0;
  let eliminatedDeadInstructions = 0;
  let eliminatedPhis = 0;
  let prunedUnreachableBlocks = 0;

  const optimizedFunctions = ssa.functions.map((fn) => {
    let copyPropagations = 0;
    // Phase 1: Iterative Constant Folding on Instructions, Phis, and Branches
    const constInts = new Map<string, bigint>();
    const constFloats = new Map<string, number>();
    const constBools = new Map<string, boolean>();
    const constStrs = new Map<string, string>();
    const valAliases = new Map<string, string>();

    const resolveVal = (v: string): string => {
      let cur = v;
      let depth = 0;
      while (valAliases.has(cur) && depth++ < 10) cur = valAliases.get(cur)!;
      return cur;
    };

    let changed = true;
    let passes = 0;
    let blocks = fn.blocks.map((b) => ({
      ...b,
      phis: b.phis.map((p) => ({ ...p, incoming: p.incoming.map((inc) => ({ ...inc })) })),
      instructions: [...b.instructions],
    }));

    while (changed && passes < 10) {
      changed = false;
      passes += 1;

      for (const blk of blocks) {
        // Optimize Phis
        const keptPhis: AbuyaSsaPhi[] = [];
        for (const phi of blk.phis) {
          // Resolve incoming operands
          phi.incoming.forEach((inc) => {
            inc.value = resolveVal(inc.value);
          });

          // Check if all incoming values are the same
          const uniqueVals = new Set(phi.incoming.map((inc) => inc.value));
          if (uniqueVals.size === 1) {
            const single = uniqueVals.values().next().value;
            if (single !== undefined) {
              valAliases.set(phi.dest, single);
              eliminatedPhis += 1;
              foldedConstants += 1;
              changed = true;
              continue;
            }
          }

          // Check if all incoming resolve to the same known Int constant
          const incomingInts = phi.incoming.map((inc) => constInts.get(inc.value));
          if (incomingInts.every((x) => x !== undefined && x === incomingInts[0])) {
            const val = incomingInts[0]!;
            constInts.set(phi.dest, val);
            eliminatedPhis += 1;
            foldedConstants += 1;
            changed = true;
            continue;
          }

          keptPhis.push(phi);
        }
        blk.phis = keptPhis;

        // Optimize Instructions
        const newInsts: AbuyaSsaInstruction[] = [];
        for (let idx = 0; idx < blk.instructions.length; idx++) {
          const inst = blk.instructions[idx];
          switch (inst.op) {
            case "ConstInt":
              constInts.set(inst.dest, inst.value);
              newInsts.push(inst);
              break;
            case "ConstFloat":
              constFloats.set(inst.dest, inst.value);
              newInsts.push(inst);
              break;
            case "ConstBool":
              constBools.set(inst.dest, inst.value);
              newInsts.push(inst);
              break;
            case "ConstStr":
              constStrs.set(inst.dest, inst.value);
              newInsts.push(inst);
              break;
            case "Copy":
            case "Move": {
              const src = resolveVal(inst.src);
              if (constInts.has(src)) constInts.set(inst.dest, constInts.get(src)!);
              else if (constFloats.has(src)) constFloats.set(inst.dest, constFloats.get(src)!);
              else if (constBools.has(src)) constBools.set(inst.dest, constBools.get(src)!);
              else if (constStrs.has(src)) constStrs.set(inst.dest, constStrs.get(src)!);
              valAliases.set(inst.dest, src);
              copyPropagations += 1;
              changed = true;
              break;
            }
            case "BinOp": {
              const left = resolveVal(inst.left);
              const right = resolveVal(inst.right);
              if (constInts.has(left) && constInts.has(right)) {
                const l = constInts.get(left)!;
                const r = constInts.get(right)!;
                let foldedInt: bigint | null = null;
                let foldedBool: boolean | null = null;
                if (inst.binOp === "+") foldedInt = l + r;
                else if (inst.binOp === "-") foldedInt = l - r;
                else if (inst.binOp === "*") foldedInt = l * r;
                else if (inst.binOp === "/" && r !== 0n) foldedInt = l / r;
                else if (inst.binOp === "%" && r !== 0n) foldedInt = l % r;
                else if (inst.binOp === "==") foldedBool = l === r;
                else if (inst.binOp === "!=") foldedBool = l !== r;
                else if (inst.binOp === "<") foldedBool = l < r;
                else if (inst.binOp === "<=") foldedBool = l <= r;
                else if (inst.binOp === ">") foldedBool = l > r;
                else if (inst.binOp === ">=") foldedBool = l >= r;

                if (foldedInt !== null) {
                  constInts.set(inst.dest, foldedInt);
                  newInsts.push({ op: "ConstInt", dest: inst.dest, value: foldedInt, line: inst.line });
                  foldedConstants += 1;
                  changed = true;
                  break;
                }
                if (foldedBool !== null) {
                  constBools.set(inst.dest, foldedBool);
                  newInsts.push({ op: "ConstBool", dest: inst.dest, value: foldedBool, line: inst.line });
                  foldedConstants += 1;
                  changed = true;
                  break;
                }
              }
              if (constBools.has(left) && constBools.has(right)) {
                const l = constBools.get(left)!;
                const r = constBools.get(right)!;
                let foldedBool: boolean | null = null;
                if (inst.binOp === "and") foldedBool = l && r;
                else if (inst.binOp === "or") foldedBool = l || r;
                else if (inst.binOp === "==") foldedBool = l === r;
                else if (inst.binOp === "!=") foldedBool = l !== r;
                if (foldedBool !== null) {
                  constBools.set(inst.dest, foldedBool);
                  newInsts.push({ op: "ConstBool", dest: inst.dest, value: foldedBool, line: inst.line });
                  foldedConstants += 1;
                  changed = true;
                  break;
                }
              }
              newInsts.push({ ...inst, left, right });
              break;
            }
            case "UnaryOp": {
              const src = resolveVal(inst.src);
              if (inst.unaryOp === "-" && constInts.has(src)) {
                const val = -constInts.get(src)!;
                constInts.set(inst.dest, val);
                newInsts.push({ op: "ConstInt", dest: inst.dest, value: val, line: inst.line });
                foldedConstants += 1;
                changed = true;
                break;
              }
              if (inst.unaryOp === "not" && constBools.has(src)) {
                const val = !constBools.get(src)!;
                constBools.set(inst.dest, val);
                newInsts.push({ op: "ConstBool", dest: inst.dest, value: val, line: inst.line });
                foldedConstants += 1;
                changed = true;
                break;
              }
              newInsts.push({ ...inst, src });
              break;
            }
            case "Branch": {
              const cond = resolveVal(inst.cond);
              if (constBools.has(cond)) {
                const takeThen = constBools.get(cond)!;
                const targetBb = takeThen ? inst.thenBb : inst.elseBb;
                newInsts.push({ op: "Jump", targetBb, line: inst.line });
                foldedConstants += 1;
                changed = true;
                break;
              }
              newInsts.push({ ...inst, cond });
              break;
            }
            case "Return": {
              const src = inst.src ? resolveVal(inst.src) : null;
              newInsts.push({ ...inst, src });
              break;
            }
            case "Call": {
              const args = inst.args.map(resolveVal);
              newInsts.push({ ...inst, args });
              break;
            }
            case "Print": {
              const args = inst.args.map(resolveVal);
              newInsts.push({ ...inst, args });
              break;
            }
            case "MakeArray": {
              const items = inst.items.map(resolveVal);
              newInsts.push({ ...inst, items });
              break;
            }
            default:
              newInsts.push(inst);
              break;
          }
        }
        blk.instructions = newInsts;
      }
    }

    // Phase 2: Reachability Pruning
    const reachable = new Set<string>();
    const blkMap = new Map(blocks.map((b) => [b.label, b]));
    const queue: string[] = blocks[0] ? [blocks[0].label] : [];
    while (queue.length > 0) {
      const lbl = queue.shift()!;
      if (reachable.has(lbl)) continue;
      reachable.add(lbl);
      const b = blkMap.get(lbl);
      if (!b) continue;
      for (const inst of b.instructions) {
        if (inst.op === "Jump") queue.push(inst.targetBb);
        else if (inst.op === "Branch") {
          queue.push(inst.thenBb);
          queue.push(inst.elseBb);
        }
      }
    }

    blocks = blocks.filter((b) => {
      const keep = reachable.has(b.label);
      if (!keep) prunedUnreachableBlocks += 1;
      return keep;
    });

    // Clean up predecessor lists & phi incoming edges for pruned blocks
    for (const b of blocks) {
      b.preds = b.preds.filter((p) => reachable.has(p));
      b.phis = b.phis.map((p) => ({
        ...p,
        incoming: p.incoming.filter((inc) => reachable.has(inc.block)),
      }));
    }

    // Phase 3: Dead Code Elimination (DCE)
    const uses = new Map<string, number>();
    const markUse = (r: string | undefined | null) => {
      if (!r || !r.startsWith("%")) return;
      uses.set(r, (uses.get(r) ?? 0) + 1);
    };

    const isSideEffecting = (inst: AbuyaSsaInstruction): boolean => {
      return (
        inst.op === "Print" ||
        inst.op === "Call" ||
        inst.op === "Yield" ||
        inst.op === "Return" ||
        inst.op === "Jump" ||
        inst.op === "Branch"
      );
    };

    let dceChanged = true;
    while (dceChanged) {
      dceChanged = false;
      uses.clear();

      // Collect all uses
      for (const b of blocks) {
        for (const p of b.phis) {
          for (const inc of p.incoming) markUse(inc.value);
        }
        for (const inst of b.instructions) {
          switch (inst.op) {
            case "Copy":
            case "Move":
            case "Borrow":
            case "UnaryOp":
              markUse(inst.src);
              break;
            case "BinOp":
              markUse(inst.left);
              markUse(inst.right);
              break;
            case "MakeArray":
              inst.items.forEach(markUse);
              break;
            case "MakeAdt":
              markUse(inst.payload);
              break;
            case "ExtractAdt":
            case "MatchTag":
              markUse(inst.src);
              break;
            case "Call":
            case "Print":
              inst.args.forEach(markUse);
              break;
            case "Yield":
              markUse(inst.src);
              break;
            case "Branch":
              markUse(inst.cond);
              break;
            case "Return":
              if (inst.src) markUse(inst.src);
              break;
          }
        }
      }

      // Sweep unused phis and pure instructions
      for (const b of blocks) {
        const keptPhis: AbuyaSsaPhi[] = [];
        for (const p of b.phis) {
          if ((uses.get(p.dest) ?? 0) > 0) {
            keptPhis.push(p);
          } else {
            eliminatedPhis += 1;
            dceChanged = true;
          }
        }
        b.phis = keptPhis;

        const keptInsts: AbuyaSsaInstruction[] = [];
        for (const inst of b.instructions) {
          if (isSideEffecting(inst)) {
            keptInsts.push(inst);
          } else if (inst.op === "Drop") {
            if ((uses.get(inst.target) ?? 0) > 0) {
              keptInsts.push(inst);
            } else {
              eliminatedDeadInstructions += 1;
              dceChanged = true;
            }
          } else if ("dest" in inst && (uses.get(inst.dest) ?? 0) === 0) {
            eliminatedDeadInstructions += 1;
            dceChanged = true;
          } else {
            keptInsts.push(inst);
          }
        }
        b.instructions = keptInsts;
      }
    }

    // Phase 4: Global Value Numbering (GVN) for Redundancy Elimination
    let gvnRedundancies = 0;
    for (const b of blocks) {
      const gvnTable = new Map<string, string>(); // expression signature -> canonical dest
      const keptInsts: AbuyaSsaInstruction[] = [];

      for (const inst of b.instructions) {
        if (!("dest" in inst) || isSideEffecting(inst)) {
          keptInsts.push(inst);
          continue;
        }

        let exprSig = "";
        switch (inst.op) {
          case "BinOp":
            // Canonicalize commutative ops (+, *)
            {
              const l = resolveVal(inst.left);
              const r = resolveVal(inst.right);
              const left = inst.binOp === "+" || inst.binOp === "*" ? (l < r ? l : r) : l;
              const right = inst.binOp === "+" || inst.binOp === "*" ? (l < r ? r : l) : r;
              exprSig = `BinOp:${inst.binOp}:${left}:${right}`;
            }
            break;
          case "UnaryOp":
            exprSig = `UnaryOp:${inst.unaryOp}:${resolveVal(inst.src)}`;
            break;

          case "ExtractAdt":
            exprSig = `ExtractAdt:${resolveVal(inst.src)}:${inst.index}`;
            break;
          case "MatchTag":
            exprSig = `MatchTag:${resolveVal(inst.src)}:${inst.tag}`;
            break;
          default:
            exprSig = "";
            break;
        }

        if (exprSig) {
          const canonical = gvnTable.get(exprSig);
          if (canonical) {
            valAliases.set(inst.dest, canonical);
            gvnRedundancies += 1;
            continue; // Eliminate redundant instruction
          } else {
            gvnTable.set(exprSig, inst.dest);
            keptInsts.push(inst);
          }
        } else {
          keptInsts.push(inst);
        }
      }
      b.instructions = keptInsts;
    }
    foldedConstants += gvnRedundancies;

    // Phase 5: Copy Propagation for eliminating redundant register-to-register moves
    for (const b of blocks) {
      const keptInsts: AbuyaSsaInstruction[] = [];
      for (const inst of b.instructions) {
        if (inst.op === "Copy" || inst.op === "Move") {
          const resolved = resolveVal(inst.src);
          valAliases.set(inst.dest, resolved);
          copyPropagations += 1;
          continue; // eliminate copy instruction
        }

        // Rewrite operands using valAliases / resolveVal
        const rewritten = { ...inst };
        if ("src" in rewritten && typeof rewritten.src === "string") {
          rewritten.src = resolveVal(rewritten.src);
        }
        if ("left" in rewritten && typeof rewritten.left === "string") {
          rewritten.left = resolveVal(rewritten.left);
        }
        if ("right" in rewritten && typeof rewritten.right === "string") {
          rewritten.right = resolveVal(rewritten.right);
        }
        if ("target" in rewritten && typeof rewritten.target === "string") {
          rewritten.target = resolveVal(rewritten.target);
        }
        if ("cond" in rewritten && typeof rewritten.cond === "string") {
          rewritten.cond = resolveVal(rewritten.cond);
        }
        if ("items" in rewritten && Array.isArray(rewritten.items)) {
          rewritten.items = rewritten.items.map(resolveVal);
        }
        if ("payload" in rewritten && typeof rewritten.payload === "string") {
          rewritten.payload = resolveVal(rewritten.payload);
        }
        if ("args" in rewritten && Array.isArray(rewritten.args)) {
          rewritten.args = rewritten.args.map(resolveVal);
        }
        keptInsts.push(rewritten);
      }
      b.instructions = keptInsts;

      // Also rewrite phi incoming values
      for (const phi of b.phis) {
        for (const inc of phi.incoming) {
          inc.value = resolveVal(inc.value);
        }
      }
    }

    return {
      ...fn,
      blocks,
      gvnRedundancies,
      copyPropagations,
    };
  });

  let totalGvn = 0;
  let totalCopyProps = 0;
  for (const fn of optimizedFunctions as any[]) {
    totalGvn += fn.gvnRedundancies ?? 0;
    totalCopyProps += fn.copyPropagations ?? 0;
  }
  return {
    ...ssa,
    functions: optimizedFunctions,
    stats: {
      foldedConstants,
      gvnRedundanciesEliminated: totalGvn,
      copyPropagationsEliminated: totalCopyProps,
      eliminatedDeadInstructions,
      deadInstructionsRemoved: eliminatedDeadInstructions,
      eliminatedPhis,
      prunedUnreachableBlocks,
      prunedBlocks: prunedUnreachableBlocks,
    },
  };
}

export function formatSsaText(mod: AbuyaSsaModule): string {
  let totalBlocks = 0;
  let totalPhis = 0;
  let totalInstrs = 0;
  for (const fn of mod.functions) {
    totalBlocks += fn.blocks.length;
    for (const b of fn.blocks) {
      totalPhis += b.phis.length;
      totalInstrs += b.instructions.length;
    }
  }

  const lines: string[] = [
    `; === ABUYA SSA IR v${mod.specVersion} (${mod.functions.length} fn, ${totalBlocks} blocks, ${totalPhis} phi, ${totalInstrs} instrs) ===`,
  ];

  for (const fn of mod.functions) {
    const flags: string[] = [];
    if (fn.isCoroutine) flags.push("coroutine:miyo");
    if (fn.effects.length > 0) flags.push(`effects:!{${fn.effects.join(", ")}}`);
    const hdr = `fn ${fn.name}(${fn.params.join(", ")})${flags.length ? ` [${flags.join(", ")}]` : ""} {`;
    lines.push(`\n${hdr}`);

    const dom = computeDominance(fn.blocks);
    for (const b of fn.blocks) {
      const idomStr = dom.idom.get(b.label) ?? "none";
      const dfArr = Array.from(dom.dominanceFrontier.get(b.label) ?? []).sort();
      const dfStr = dfArr.length > 0 ? `{${dfArr.join(", ")}}` : "∅";
      const predParts = b.preds.length > 0 ? `preds: ${b.preds.join(", ")} | ` : "";
      lines.push(`  ${b.label}:  ; ${predParts}idom: ${idomStr} | DF: ${dfStr}`);

      for (const p of b.phis) {
        const inc = p.incoming.map((i) => `[${i.block}: ${i.value}]`).join(", ");
        lines.push(`    ${p.dest} = phi ${p.variable} ${inc}`);
      }

      for (const inst of b.instructions) {
        switch (inst.op) {
          case "ConstInt":
            lines.push(`    ${inst.dest} = ConstInt ${inst.value}`);
            break;
          case "ConstFloat":
            lines.push(`    ${inst.dest} = ConstFloat ${inst.value}`);
            break;
          case "ConstBool":
            lines.push(`    ${inst.dest} = ConstBool ${inst.value}`);
            break;
          case "ConstStr":
            lines.push(`    ${inst.dest} = ConstStr ${JSON.stringify(inst.value)}`);
            break;
          case "ConstUnit":
            lines.push(`    ${inst.dest} = ConstUnit`);
            break;
          case "Copy":
            lines.push(`    ${inst.dest} = Copy ${inst.src}`);
            break;
          case "Move":
            lines.push(`    ${inst.dest} = Move ${inst.src}`);
            break;
          case "Borrow":
            lines.push(`    ${inst.dest} = Borrow(${inst.mode}) ${inst.src}`);
            break;
          case "Drop":
            lines.push(`    Drop ${inst.target}`);
            break;
          case "BinOp":
            lines.push(`    ${inst.dest} = BinOp(${inst.binOp}) ${inst.left}, ${inst.right}`);
            break;
          case "UnaryOp":
            lines.push(`    ${inst.dest} = UnaryOp(${inst.unaryOp}) ${inst.src}`);
            break;
          case "MakeArray":
            lines.push(`    ${inst.dest} = MakeArray [${inst.items.join(", ")}]`);
            break;
          case "MakeAdt":
            lines.push(`    ${inst.dest} = MakeAdt ${inst.tag}(${inst.payload})`);
            break;
          case "ExtractAdt":
            lines.push(`    ${inst.dest} = ExtractAdt ${inst.src}[${inst.index}]`);
            break;
          case "MatchTag":
            lines.push(`    ${inst.dest} = MatchTag ${inst.src} == ${inst.tag}`);
            break;
          case "Call":
            lines.push(`    ${inst.dest} = Call ${inst.callee}(${inst.args.join(", ")})`);
            break;
          case "Yield":
            lines.push(`    Yield ${inst.src}`);
            break;
          case "Print":
            lines.push(`    Print ${inst.args.join(", ")}`);
            break;
          case "Jump":
            lines.push(`    Jump %${inst.targetBb}`);
            break;
          case "Branch":
            lines.push(`    Branch ${inst.cond}, %${inst.thenBb}, %${inst.elseBb}`);
            break;
          case "Return":
            lines.push(`    Return ${inst.src ?? "()"}`);
            break;
        }
      }
    }
    lines.push("}");
  }

  return lines.join("\n");
}

export function lowerSsaToMir(ssa: AbuyaSsaModule): MirModule {
  const mirFunctions: MirFunction[] = [];

  for (const fn of ssa.functions) {
    // Collect phi assignments per predecessor block
    const predCopies = new Map<string, Array<{ dest: string; src: string }>>();
    for (const b of fn.blocks) {
      for (const p of b.phis) {
        for (const inc of p.incoming) {
          if (!predCopies.has(inc.block)) predCopies.set(inc.block, []);
          predCopies.get(inc.block)!.push({ dest: p.dest, src: inc.value });
        }
      }
    }

    const mirBlocks: MirBasicBlock[] = [];
    for (const b of fn.blocks) {
      const insts: MirInstruction[] = [];
      const lines: number[] = [];

      for (let ii = 0; ii < b.instructions.length; ii++) {
        const inst = b.instructions[ii];
        const line = b.lines?.[ii] ?? 1;

        // Before terminal Jump or Branch, insert parallel copies for phi nodes in successor
        if (inst.op === "Jump" || inst.op === "Branch" || inst.op === "Return") {
          const copies = predCopies.get(b.label) ?? [];
          for (const c of copies) {
            insts.push({ op: "Copy", dest: c.dest, src: c.src });
            lines.push(line);
          }
        }

        switch (inst.op) {
          case "ConstInt":
          case "ConstFloat":
          case "ConstBool":
          case "ConstStr":
          case "ConstUnit":
          case "Copy":
          case "Move":
          case "Borrow":
          case "Drop":
          case "BinOp":
          case "UnaryOp":
          case "MakeArray":
          case "MakeAdt":
          case "ExtractAdt":
          case "MatchTag":
          case "Call":
          case "Yield":
          case "Print":
          case "Jump":
          case "Branch":
          case "Return":
            insts.push(inst);
            lines.push(line);
            break;
        }
      }

      mirBlocks.push({ label: b.label, instructions: insts, lines });
    }

    mirFunctions.push({
      name: fn.name,
      params: fn.params,
      effects: fn.effects,
      isCoroutine: fn.isCoroutine,
      blocks: mirBlocks,
    });
  }

  return {
    specVersion: "0.1.0",
    functions: mirFunctions,
    adtDeclarations: ssa.adtDeclarations,
    optimizationStats: {
      foldedConstants: ssa.stats.foldedConstants,
      removedDeadInstructions: ssa.stats.eliminatedDeadInstructions,
      removedUnreachableBlocks: ssa.stats.prunedUnreachableBlocks,
    },
  };
}
