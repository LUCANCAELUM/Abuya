import type { ExprNode, ProgramAst, StmtNode } from "./ast.js";
import type { OwnershipMarker } from "./lexer.js";
import type { EffectKind } from "./spec.js";

export type MirInstruction =
  | { op: "ConstInt"; dest: string; value: bigint }
  | { op: "ConstFloat"; dest: string; value: number }
  | { op: "ConstBool"; dest: string; value: boolean }
  | { op: "ConstStr"; dest: string; value: string }
  | { op: "ConstUnit"; dest: string }
  | { op: "Copy"; dest: string; src: string }
  | { op: "Move"; dest: string; src: string }
  | { op: "Borrow"; dest: string; src: string; mode: OwnershipMarker }
  | { op: "Drop"; target: string }
  | { op: "BinOp"; dest: string; binOp: string; left: string; right: string }
  | { op: "UnaryOp"; dest: string; unaryOp: string; src: string }
  | { op: "MakeArray"; dest: string; items: string[] }
  | { op: "MakeAdt"; dest: string; tag: string; payload: string }
  | { op: "ExtractAdt"; dest: string; src: string; index: number }
  | { op: "MatchTag"; dest: string; src: string; tag: string }
  | { op: "Call"; dest: string; callee: string; args: string[] }
  | { op: "Yield"; src: string }
  | { op: "Print"; args: string[] }
  | { op: "Jump"; targetBb: string }
  | { op: "Branch"; cond: string; thenBb: string; elseBb: string }
  | { op: "Return"; src: string | null };

export interface MirBasicBlock {
  label: string;
  instructions: MirInstruction[];
  lines?: number[];
}

export interface MirFunction {
  name: string;
  params: string[];
  effects: EffectKind[];
  isCoroutine: boolean;
  blocks: MirBasicBlock[];
}

export interface MirModule {
  specVersion: "0.1.0";
  functions: MirFunction[];
  adtDeclarations: Array<{ name: string; variants: string[] }>;
  optimizationStats: {
    foldedConstants: number;
    removedDeadInstructions: number;
    removedUnreachableBlocks: number;
  };
}

class MirBuilder {
  private tempCounter = 0;
  private blockCounter = 0;
  private blocks: MirBasicBlock[] = [];
  private current: MirBasicBlock;
  private scopeBindings: string[][] = [[]];
  private loopStack: Array<{ breakBb: string; continueBb: string; scopeDepth: number }> = [];
  private currentLine = 1;

  constructor(label = "entry") {
    this.current = { label, instructions: [], lines: [] };
    this.blocks.push(this.current);
  }

  newTemp(): string {
    this.tempCounter += 1;
    return `%t${this.tempCounter}`;
  }

  newBlock(prefix: string): MirBasicBlock {
    this.blockCounter += 1;
    const bb: MirBasicBlock = { label: `${prefix}_${this.blockCounter}`, instructions: [], lines: [] };
    this.blocks.push(bb);
    return bb;
  }

  switchTo(bb: MirBasicBlock): void {
    this.current = bb;
  }

  emit(inst: MirInstruction): void {
    this.current.instructions.push(inst);
    if (!this.current.lines) this.current.lines = [];
    this.current.lines.push(this.currentLine);
  }

  pushScope(): void {
    this.scopeBindings.push([]);
  }

  trackBinding(name: string): void {
    this.scopeBindings[this.scopeBindings.length - 1].push(name);
  }

  popScopeAndDrop(): void {
    const names = this.scopeBindings.pop() ?? [];
    for (let i = names.length - 1; i >= 0; i--) {
      this.emit({ op: "Drop", target: names[i] });
    }
  }

  private emitDropsDownTo(targetDepth: number): void {
    for (let d = this.scopeBindings.length - 1; d >= targetDepth; d--) {
      const names = this.scopeBindings[d] ?? [];
      for (let i = names.length - 1; i >= 0; i--) {
        this.emit({ op: "Drop", target: names[i] });
      }
    }
  }

  hasTerminator(): boolean {
    const last = this.current.instructions[this.current.instructions.length - 1];
    return Boolean(last && (last.op === "Return" || last.op === "Jump" || last.op === "Branch"));
  }

  finish(defaultRet = true): MirBasicBlock[] {
    if (defaultRet && !this.hasTerminator()) {
      this.popScopeAndDrop();
      this.emit({ op: "Return", src: null });
    }
    return this.blocks;
  }

  lowerStmt(stmt: StmtNode): void {
    if (stmt.span?.line) this.currentLine = stmt.span.line;
    switch (stmt.kind) {
      case "Binding": {
        const rhs = this.lowerExpr(stmt.value);
        if (stmt.ownership === "Owned") {
          this.emit({ op: "Move", dest: stmt.name, src: rhs });
        } else {
          this.emit({ op: "Copy", dest: stmt.name, src: rhs });
        }
        this.trackBinding(stmt.name);
        break;
      }
      case "AssignStmt": {
        const val = this.lowerExpr(stmt.value);
        if (stmt.target.kind === "Ident") {
          if (stmt.op === "=") {
            this.emit({ op: "Copy", dest: stmt.target.name, src: val });
          } else {
            const binOp = stmt.op.slice(0, 1);
            const tmp = this.newTemp();
            this.emit({ op: "BinOp", dest: tmp, binOp, left: stmt.target.name, right: val });
            this.emit({ op: "Copy", dest: stmt.target.name, src: tmp });
          }
        }
        break;
      }
      case "Conditional": {
        const cond = this.lowerExpr(stmt.cond);
        const thenBb = this.newBlock("then");
        const elseBb = this.newBlock("else");
        const joinBb = this.newBlock("join");
        this.emit({ op: "Branch", cond, thenBb: thenBb.label, elseBb: elseBb.label });

        this.switchTo(thenBb);
        this.pushScope();
        for (const s of stmt.thenBlock) this.lowerStmt(s);
        if (!this.hasTerminator()) {
          this.popScopeAndDrop();
          this.emit({ op: "Jump", targetBb: joinBb.label });
        } else {
          this.scopeBindings.pop();
        }

        this.switchTo(elseBb);
        this.pushScope();
        if (stmt.elseBlock) {
          for (const s of stmt.elseBlock) this.lowerStmt(s);
        }
        if (!this.hasTerminator()) {
          this.popScopeAndDrop();
          this.emit({ op: "Jump", targetBb: joinBb.label });
        } else {
          this.scopeBindings.pop();
        }

        this.switchTo(joinBb);
        break;
      }
      case "While": {
        const hdrBb = this.newBlock("while_hdr");
        const bodyBb = this.newBlock("while_body");
        const exitBb = this.newBlock("while_exit");
        this.emit({ op: "Jump", targetBb: hdrBb.label });

        this.switchTo(hdrBb);
        const cond = this.lowerExpr(stmt.cond);
        this.emit({ op: "Branch", cond, thenBb: bodyBb.label, elseBb: exitBb.label });

        this.switchTo(bodyBb);
        this.pushScope();
        this.loopStack.push({ breakBb: exitBb.label, continueBb: hdrBb.label, scopeDepth: this.scopeBindings.length - 1 });
        for (const s of stmt.body) this.lowerStmt(s);
        this.loopStack.pop();
        if (!this.hasTerminator()) {
          this.popScopeAndDrop();
          this.emit({ op: "Jump", targetBb: hdrBb.label });
        } else {
          this.scopeBindings.pop();
        }

        this.switchTo(exitBb);
        break;
      }
      case "Repeat": {
        const limit = this.lowerExpr(stmt.count);
        const idxVar = this.newTemp();
        const zero = this.newTemp();
        const one = this.newTemp();
        this.emit({ op: "ConstInt", dest: zero, value: 0n });
        this.emit({ op: "ConstInt", dest: one, value: 1n });
        this.emit({ op: "Copy", dest: idxVar, src: zero });

        const hdrBb = this.newBlock("rep_hdr");
        const bodyBb = this.newBlock("rep_body");
        const stepBb = this.newBlock("rep_step");
        const exitBb = this.newBlock("rep_exit");
        this.emit({ op: "Jump", targetBb: hdrBb.label });

        this.switchTo(hdrBb);
        const cond = this.newTemp();
        this.emit({ op: "BinOp", dest: cond, binOp: "<", left: idxVar, right: limit });
        this.emit({ op: "Branch", cond, thenBb: bodyBb.label, elseBb: exitBb.label });

        this.switchTo(bodyBb);
        this.pushScope();
        this.loopStack.push({ breakBb: exitBb.label, continueBb: stepBb.label, scopeDepth: this.scopeBindings.length - 1 });
        for (const s of stmt.body) this.lowerStmt(s);
        this.loopStack.pop();
        if (!this.hasTerminator()) {
          this.popScopeAndDrop();
          this.emit({ op: "Jump", targetBb: stepBb.label });
        } else {
          this.scopeBindings.pop();
        }

        this.switchTo(stepBb);
        const nextIdx = this.newTemp();
        this.emit({ op: "BinOp", dest: nextIdx, binOp: "+", left: idxVar, right: one });
        this.emit({ op: "Copy", dest: idxVar, src: nextIdx });
        this.emit({ op: "Jump", targetBb: hdrBb.label });

        this.switchTo(exitBb);
        break;
      }
      case "For": {
        const iter = this.lowerExpr(stmt.iterable);
        const idxVar = this.newTemp();
        const zero = this.newTemp();
        const one = this.newTemp();
        const lenTemp = this.newTemp();
        this.emit({ op: "ConstInt", dest: zero, value: 0n });
        this.emit({ op: "ConstInt", dest: one, value: 1n });
        this.emit({ op: "Copy", dest: idxVar, src: zero });
        this.emit({ op: "Call", dest: lenTemp, callee: "kwan", args: [iter] });

        const hdrBb = this.newBlock("for_hdr");
        const bodyBb = this.newBlock("for_body");
        const stepBb = this.newBlock("for_step");
        const exitBb = this.newBlock("for_exit");
        this.emit({ op: "Jump", targetBb: hdrBb.label });

        this.switchTo(hdrBb);
        const cond = this.newTemp();
        this.emit({ op: "BinOp", dest: cond, binOp: "<", left: idxVar, right: lenTemp });
        this.emit({ op: "Branch", cond, thenBb: bodyBb.label, elseBb: exitBb.label });

        this.switchTo(bodyBb);
        this.pushScope();
        this.emit({ op: "Call", dest: stmt.variable, callee: "__index", args: [iter, idxVar] });
        this.trackBinding(stmt.variable);
        this.loopStack.push({ breakBb: exitBb.label, continueBb: stepBb.label, scopeDepth: this.scopeBindings.length - 1 });
        for (const s of stmt.body) this.lowerStmt(s);
        this.loopStack.pop();
        if (!this.hasTerminator()) {
          this.popScopeAndDrop();
          this.emit({ op: "Jump", targetBb: stepBb.label });
        } else {
          this.scopeBindings.pop();
        }

        this.switchTo(stepBb);
        const nextIdx = this.newTemp();
        this.emit({ op: "BinOp", dest: nextIdx, binOp: "+", left: idxVar, right: one });
        this.emit({ op: "Copy", dest: idxVar, src: nextIdx });
        this.emit({ op: "Jump", targetBb: hdrBb.label });

        this.switchTo(exitBb);
        break;
      }
      case "Return": {
        const val = stmt.value ? this.lowerExpr(stmt.value) : null;
        this.emit({ op: "Return", src: val });
        break;
      }
      case "Yield": {
        const val = this.lowerExpr(stmt.value);
        this.emit({ op: "Yield", src: val });
        break;
      }
      case "Break": {
        const top = this.loopStack[this.loopStack.length - 1];
        if (top) {
          this.emitDropsDownTo(top.scopeDepth);
          this.emit({ op: "Jump", targetBb: top.breakBb });
        }
        break;
      }
      case "Continue": {
        const top = this.loopStack[this.loopStack.length - 1];
        if (top) {
          this.emitDropsDownTo(top.scopeDepth);
          this.emit({ op: "Jump", targetBb: top.continueBb });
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

  lowerExpr(expr: ExprNode): string {
    if (expr.span?.line) this.currentLine = expr.span.line;
    switch (expr.kind) {
      case "Int": {
        const d = this.newTemp();
        this.emit({ op: "ConstInt", dest: d, value: expr.value });
        return d;
      }
      case "Float": {
        const d = this.newTemp();
        this.emit({ op: "ConstFloat", dest: d, value: expr.value });
        return d;
      }
      case "Bool": {
        const d = this.newTemp();
        this.emit({ op: "ConstBool", dest: d, value: expr.value });
        return d;
      }
      case "Str": {
        const d = this.newTemp();
        this.emit({ op: "ConstStr", dest: d, value: expr.value });
        return d;
      }
      case "Ident":
        return expr.name;
      case "Morph": {
        const inner = this.lowerExpr(expr.expr);
        const d = this.newTemp();
        if (expr.marker === "Owned") {
          this.emit({ op: "Move", dest: d, src: inner });
        } else {
          this.emit({ op: "Borrow", dest: d, src: inner, mode: expr.marker });
        }
        return d;
      }
      case "Unary": {
        const src = this.lowerExpr(expr.expr);
        const d = this.newTemp();
        this.emit({ op: "UnaryOp", dest: d, unaryOp: expr.op, src });
        return d;
      }
      case "Binary": {
        const left = this.lowerExpr(expr.left);
        const right = this.lowerExpr(expr.right);
        const d = this.newTemp();
        this.emit({ op: "BinOp", dest: d, binOp: expr.op, left, right });
        return d;
      }
      case "Assign": {
        const val = this.lowerExpr(expr.value);
        if (expr.target.kind === "Ident") {
          this.emit({ op: "Copy", dest: expr.target.name, src: val });
          return expr.target.name;
        }
        return val;
      }
      case "Pipe": {
        const lhs = this.lowerExpr(expr.left);
        if (expr.right.kind === "Call" && expr.right.callee.kind === "Ident") {
          const rest = expr.right.args.map((a) => this.lowerExpr(a));
          const d = this.newTemp();
          this.emit({ op: "Call", dest: d, callee: expr.right.callee.name, args: [lhs, ...rest] });
          return d;
        }
        if (expr.right.kind === "Ident") {
          const d = this.newTemp();
          this.emit({ op: "Call", dest: d, callee: expr.right.name, args: [lhs] });
          return d;
        }
        return this.lowerExpr(expr.right);
      }
      case "Call": {
        const args = expr.args.map((a) => this.lowerExpr(a));
        if (expr.callee.kind === "Ident") {
          if (expr.callee.name === "nyis" || expr.callee.name === "print") {
            this.emit({ op: "Print", args });
            const u = this.newTemp();
            this.emit({ op: "ConstUnit", dest: u });
            return u;
          }
          const d = this.newTemp();
          this.emit({ op: "Call", dest: d, callee: expr.callee.name, args });
          return d;
        }
        const d = this.newTemp();
        this.emit({ op: "ConstUnit", dest: d });
        return d;
      }
      case "Array": {
        const items = expr.items.map((it) => this.lowerExpr(it));
        const d = this.newTemp();
        this.emit({ op: "MakeArray", dest: d, items });
        return d;
      }
      case "ResultOk": {
        const payload = this.lowerExpr(expr.value);
        const d = this.newTemp();
        this.emit({ op: "MakeAdt", dest: d, tag: "Yie", payload });
        return d;
      }
      case "ResultErr": {
        const payload = this.lowerExpr(expr.value);
        const d = this.newTemp();
        this.emit({ op: "MakeAdt", dest: d, tag: "Ketho", payload });
        return d;
      }
      case "Match": {
        const subj = this.lowerExpr(expr.subject);
        const out = this.newTemp();
        const endBb = this.newBlock("match_end");
        for (const arm of expr.arms) {
          const armBb = this.newBlock("arm");
          const nextBb = this.newBlock("arm_next");
          if (arm.pattern.kind === "Ctor") {
            const cmp = this.newTemp();
            this.emit({ op: "MatchTag", dest: cmp, src: subj, tag: arm.pattern.name });
            this.emit({ op: "Branch", cond: cmp, thenBb: armBb.label, elseBb: nextBb.label });
            this.switchTo(armBb);
            this.pushScope();
            if (arm.pattern.args[0]?.kind === "Ident") {
              const bindName = arm.pattern.args[0].name;
              this.emit({ op: "ExtractAdt", dest: bindName, src: subj, index: 0 });
              this.trackBinding(bindName);
            }
            const bodyVal = this.lowerExpr(arm.body);
            this.emit({ op: "Copy", dest: out, src: bodyVal });
            this.popScopeAndDrop();
            this.emit({ op: "Jump", targetBb: endBb.label });
            this.switchTo(nextBb);
          } else {
            this.emit({ op: "Jump", targetBb: armBb.label });
            this.switchTo(armBb);
            this.pushScope();
            if (arm.pattern.kind === "Ident") {
              this.emit({ op: "Copy", dest: arm.pattern.name, src: subj });
              this.trackBinding(arm.pattern.name);
            }
            const bodyVal = this.lowerExpr(arm.body);
            this.emit({ op: "Copy", dest: out, src: bodyVal });
            this.popScopeAndDrop();
            this.emit({ op: "Jump", targetBb: endBb.label });
            this.switchTo(nextBb);
          }
        }
        this.emit({ op: "Jump", targetBb: endBb.label });
        this.switchTo(endBb);
        return out;
      }
      case "Field": {
        const tgt = this.lowerExpr(expr.target);
        const d = this.newTemp();
        this.emit({ op: "Call", dest: d, callee: `__field_${expr.field}`, args: [tgt] });
        return d;
      }
      case "Index": {
        const tgt = this.lowerExpr(expr.target);
        const ix = this.lowerExpr(expr.index);
        const d = this.newTemp();
        this.emit({ op: "Call", dest: d, callee: "__index", args: [tgt, ix] });
        return d;
      }
    }
  }
}

export function lowerAstToMir(program: ProgramAst): MirModule {
  const functions: MirFunction[] = [];
  const adtDeclarations: Array<{ name: string; variants: string[] }> = [];
  const mainBuilder = new MirBuilder("entry");

  for (const item of program.items) {
    if (item.kind === "TypeDecl") {
      adtDeclarations.push({ name: item.name, variants: item.variants.map((v) => v.name) });
    } else if (item.kind === "FuncDecl") {
      const fb = new MirBuilder("entry");
      for (const s of item.body) fb.lowerStmt(s);
      functions.push({
        name: item.name,
        params: item.params.map((p) => p.name),
        effects: item.effectAnnotation.effects.length > 0 ? item.effectAnnotation.effects : ["ler"],
        isCoroutine: item.isCoroutine,
        blocks: fb.finish(true),
      });
    } else if (item.kind === "Stmt") {
      mainBuilder.lowerStmt(item.stmt);
    }
  }

  functions.unshift({
    name: "__main__",
    params: [],
    effects: ["ler"],
    isCoroutine: false,
    blocks: mainBuilder.finish(true),
  });

  return {
    specVersion: "0.1.0",
    functions,
    adtDeclarations,
    optimizationStats: {
      foldedConstants: 0,
      removedDeadInstructions: 0,
      removedUnreachableBlocks: 0,
    },
  };
}

export function optimizeMir(mir: MirModule): MirModule {
  let foldedConstants = 0;
  let removedDeadInstructions = 0;
  let removedUnreachableBlocks = 0;

  const functions = mir.functions.map((fn) => {
    const intConsts = new Map<string, bigint>();
    const newBlocks: MirBasicBlock[] = [];

    for (const bb of fn.blocks) {
      const insts: MirInstruction[] = [];
      const instLines: number[] = [];
      let terminated = false;
      for (let ii = 0; ii < bb.instructions.length; ii++) {
        const inst = bb.instructions[ii];
        const line = bb.lines?.[ii] ?? 1;
        if (terminated) {
          removedDeadInstructions += 1;
          continue;
        }
        if (inst.op === "ConstInt") {
          intConsts.set(inst.dest, inst.value);
          insts.push(inst);
          instLines.push(line);
        } else if (inst.op === "BinOp" && intConsts.has(inst.left) && intConsts.has(inst.right)) {
          const l = intConsts.get(inst.left)!;
          const r = intConsts.get(inst.right)!;
          let folded: bigint | null = null;
          if (inst.binOp === "+") folded = l + r;
          else if (inst.binOp === "-") folded = l - r;
          else if (inst.binOp === "*") folded = l * r;
          else if (inst.binOp === "/" && r !== 0n) folded = l / r;
          else if (inst.binOp === "%" && r !== 0n) folded = l % r;
          if (folded !== null) {
            foldedConstants += 1;
            intConsts.set(inst.dest, folded);
            insts.push({ op: "ConstInt", dest: inst.dest, value: folded });
            instLines.push(line);
            continue;
          }
          insts.push(inst);
          instLines.push(line);
        } else {
          insts.push(inst);
          instLines.push(line);
          if (inst.op === "Return" || inst.op === "Jump" || inst.op === "Branch") {
            terminated = true;
          }
        }
      }
      newBlocks.push({ label: bb.label, instructions: insts, lines: instLines });
    }

    // Reachability pruning from entry block
    const reachable = new Set<string>();
    const blockMap = new Map(newBlocks.map((b) => [b.label, b]));
    const queue: string[] = newBlocks[0] ? [newBlocks[0].label] : [];
    while (queue.length > 0) {
      const lbl = queue.shift()!;
      if (reachable.has(lbl)) continue;
      reachable.add(lbl);
      const blk = blockMap.get(lbl);
      if (!blk) continue;
      for (const inst of blk.instructions) {
        if (inst.op === "Jump") queue.push(inst.targetBb);
        else if (inst.op === "Branch") {
          queue.push(inst.thenBb);
          queue.push(inst.elseBb);
        }
      }
    }

    const pruned = newBlocks.filter((b) => {
      const keep = reachable.has(b.label);
      if (!keep) removedUnreachableBlocks += 1;
      return keep;
    });

    return { ...fn, blocks: pruned };
  });

  return {
    ...mir,
    functions,
    optimizationStats: {
      foldedConstants,
      removedDeadInstructions,
      removedUnreachableBlocks,
    },
  };
}

export function formatMirText(mir: MirModule): string {
  const lines: string[] = [`; ABUYA MIR v${mir.specVersion}`];
  for (const fn of mir.functions) {
    lines.push(`fn ${fn.name}(${fn.params.join(", ")}) !{${fn.effects.join(", ")}} {`);
    for (const bb of fn.blocks) {
      lines.push(`  ${bb.label}:`);
      for (const inst of bb.instructions) {
        lines.push(`    ${JSON.stringify(inst, (_k, v) => (typeof v === "bigint" ? v.toString() : v))}`);
      }
    }
    lines.push("}");
  }
  return lines.join("\n");
}
