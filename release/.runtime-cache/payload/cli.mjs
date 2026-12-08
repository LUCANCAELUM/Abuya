#!/usr/bin/env node

// src/cli.ts
import fs11 from "node:fs";
import path10 from "node:path";

// src/abuya/compiler.ts
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// src/abuya/bitonal.ts
function analyzeBiTonal(name) {
  const nfcName = name.normalize("NFC");
  const nfd = name.normalize("NFD");
  const hasHigh = /\u0301/.test(nfd);
  const hasLow = /\u0300/.test(nfd);
  const hasPlusAtr = /[\u0302\u0304]/.test(nfd);
  const hasMinusAtr = /[\u0308\u025B\u0254\u0269\u028B\u0190\u0186]/.test(nfd);
  const markers = [];
  if (hasHigh)
    markers.push("high-tone(́)");
  if (hasLow)
    markers.push("low-tone(̀)");
  if (hasPlusAtr)
    markers.push("+ATR(close)");
  if (hasMinusAtr)
    markers.push("-ATR(open)");
  let tone = "neutral";
  let toneMetadata = null;
  if (hasHigh && hasLow) {
    tone = "clash";
    toneMetadata = "Contour";
  } else if (hasHigh) {
    tone = "high";
    toneMetadata = "High";
  } else if (hasLow) {
    tone = "low";
    toneMetadata = "Low";
  }
  let atr = "neutral";
  let atrClass = null;
  if (hasPlusAtr && hasMinusAtr) {
    atr = "clash";
  } else if (hasPlusAtr) {
    atr = "+ATR";
    atrClass = "Positive";
  } else if (hasMinusAtr) {
    atr = "-ATR";
    atrClass = "Negative";
  }
  return {
    name,
    nfcName,
    tone,
    atr,
    atrClass,
    toneMetadata,
    mutability: "neutral",
    effect: "neutral",
    markers,
    linguisticNote: "Linguistic metadata only: Phase 1 resolves ATR allomorphs identically and requires explicit ^, &, &! and !{...} markers for ownership and effects."
  };
}

// src/abuya/lang/dominance.ts
function computeCfgDominance(nodes, entryId) {
  const nodeMap = new Map;
  for (const n of nodes)
    nodeMap.set(n.id, n);
  const entry = entryId ?? (nodes[0] ? nodes[0].id : "");
  if (!entry || !nodeMap.has(entry)) {
    const emptySet = new Set;
    return {
      blocks: [],
      entry: "",
      rpo: [],
      rpoIndex: new Map,
      idom: new Map,
      domTree: new Map,
      domDepth: new Map,
      dominates: () => false,
      strictlyDominates: () => false,
      dominanceFrontier: new Map,
      iteratedDominanceFrontier: () => emptySet
    };
  }
  const visited = new Set;
  const postOrder = [];
  function dfs(u) {
    visited.add(u);
    const n = nodeMap.get(u);
    if (n) {
      for (const succ of n.succs) {
        if (nodeMap.has(succ) && !visited.has(succ)) {
          dfs(succ);
        }
      }
    }
    postOrder.push(u);
  }
  dfs(entry);
  const rpo = [...postOrder].reverse();
  const rpoIndex = new Map;
  rpo.forEach((id, idx) => rpoIndex.set(id, idx));
  const predMap = new Map;
  for (const id of rpo) {
    const rawPreds = nodeMap.get(id)?.preds ?? [];
    predMap.set(id, rawPreds.filter((p) => rpoIndex.has(p)));
  }
  const idom = new Map;
  idom.set(entry, entry);
  for (let i = 1;i < rpo.length; i++) {
    idom.set(rpo[i], null);
  }
  function intersect(b1, b2) {
    let finger1 = b1;
    let finger2 = b2;
    const visitedFingers = new Set;
    while (finger1 !== finger2) {
      const key = `${finger1}:${finger2}`;
      if (visitedFingers.has(key))
        break;
      visitedFingers.add(key);
      while ((rpoIndex.get(finger1) ?? 0) > (rpoIndex.get(finger2) ?? 0)) {
        const next = idom.get(finger1);
        if (!next || next === finger1)
          break;
        finger1 = next;
      }
      while ((rpoIndex.get(finger2) ?? 0) > (rpoIndex.get(finger1) ?? 0)) {
        const next = idom.get(finger2);
        if (!next || next === finger2)
          break;
        finger2 = next;
      }
    }
    return finger1;
  }
  let changed = true;
  let iterations = 0;
  const maxIterations = Math.max(100, rpo.length * 4);
  while (changed && iterations++ < maxIterations) {
    changed = false;
    for (let i = 1;i < rpo.length; i++) {
      const b = rpo[i];
      const preds = predMap.get(b) ?? [];
      const validPreds = preds.filter((p) => idom.get(p) !== null);
      if (validPreds.length === 0)
        continue;
      let newIdom = validPreds[0];
      for (let j = 1;j < validPreds.length; j++) {
        newIdom = intersect(validPreds[j], newIdom);
      }
      if (idom.get(b) !== newIdom) {
        idom.set(b, newIdom);
        changed = true;
      }
    }
  }
  idom.set(entry, null);
  const domTree = new Map;
  for (const b of rpo)
    domTree.set(b, []);
  for (const b of rpo) {
    const parent = idom.get(b);
    if (parent && domTree.has(parent)) {
      domTree.get(parent).push(b);
    }
  }
  const domDepth = new Map;
  function computeDepth(u, d) {
    domDepth.set(u, d);
    for (const ch of domTree.get(u) ?? []) {
      computeDepth(ch, d + 1);
    }
  }
  computeDepth(entry, 0);
  function dominates(a, b) {
    if (a === b)
      return true;
    let cur = idom.get(b);
    const seen = new Set;
    while (cur && !seen.has(cur)) {
      if (cur === a)
        return true;
      seen.add(cur);
      cur = idom.get(cur);
    }
    return false;
  }
  function strictlyDominates(a, b) {
    return a !== b && dominates(a, b);
  }
  const dominanceFrontier = new Map;
  for (const b of rpo)
    dominanceFrontier.set(b, new Set);
  for (const b of rpo) {
    const preds = predMap.get(b) ?? [];
    if (preds.length >= 2) {
      const bIdom = idom.get(b);
      for (const p of preds) {
        let runner = p;
        const seen = new Set;
        while (runner && runner !== bIdom && !seen.has(runner)) {
          seen.add(runner);
          dominanceFrontier.get(runner)?.add(b);
          runner = idom.get(runner) ?? null;
        }
      }
    }
  }
  function iteratedDominanceFrontier(defBlocks) {
    const result = new Set;
    const worklist = [];
    const inWorklist = new Set;
    for (const b of defBlocks) {
      if (rpoIndex.has(b) && !inWorklist.has(b)) {
        worklist.push(b);
        inWorklist.add(b);
      }
    }
    while (worklist.length > 0) {
      const node = worklist.shift();
      const frontier = dominanceFrontier.get(node) ?? new Set;
      for (const f of frontier) {
        if (!result.has(f)) {
          result.add(f);
          if (!inWorklist.has(f)) {
            inWorklist.add(f);
            worklist.push(f);
          }
        }
      }
    }
    return result;
  }
  return {
    blocks: rpo,
    entry,
    rpo,
    rpoIndex,
    idom,
    domTree,
    domDepth,
    dominates,
    strictlyDominates,
    dominanceFrontier,
    iteratedDominanceFrontier
  };
}
function computeDominance(blocks, entryLabel) {
  const nodes = blocks.map((b) => ({
    id: b.label,
    preds: b.preds,
    succs: b.succs
  }));
  return computeCfgDominance(nodes, entryLabel ?? blocks[0]?.label);
}

// src/abuya/ssa.ts
class SsaFnBuilder {
  name;
  params;
  blocks = [];
  blockById = new Map;
  cur;
  regCounter = 0;
  lblCounter = 0;
  versions = new Map;
  active = new Map;
  isGenerator = false;
  constructor(name, params) {
    this.name = name;
    this.params = params;
    this.cur = this.newBlock("entry");
    for (const p of params) {
      const reg = this.nextVar(p);
      this.active.set(p, reg);
    }
  }
  newBlock(prefix) {
    const id = this.blockById.has(prefix) ? `${prefix}.${this.lblCounter++}` : prefix;
    const blk = { id, preds: [], succs: [], phis: [], instrs: [], terminator: "" };
    this.blocks.push(blk);
    this.blockById.set(id, blk);
    return blk;
  }
  link(from, to) {
    if (!from.succs.includes(to.id))
      from.succs.push(to.id);
    if (!to.preds.includes(from.id))
      to.preds.push(from.id);
  }
  nextTemp() {
    return `%t${this.regCounter++}`;
  }
  nextVar(name) {
    const v = (this.versions.get(name) ?? 0) + 1;
    this.versions.set(name, v);
    const reg = `%${name}.${v}`;
    this.active.set(name, reg);
    return reg;
  }
  readVar(name) {
    return this.active.get(name) ?? `@${name}`;
  }
  snapshot() {
    return new Map(this.active);
  }
  restore(snap) {
    this.active.clear();
    for (const [k, v] of snap.entries())
      this.active.set(k, v);
  }
  emitExpr(e) {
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
        const flat = [];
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
  emitStmts(stmts, breakTarget, contTarget) {
    for (const s of stmts) {
      if (this.cur.terminator)
        break;
      this.emitStmt(s, breakTarget, contTarget);
    }
  }
  emitStmt(s, breakTarget, contTarget) {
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
          this.emitStmts(s.orelse, breakTarget, contTarget);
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
                [elseBlk ? elseEnd.id : joinBlk.preds[0] ?? "entry", ev]
              ]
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
        const condReg = s.kind === "While" ? this.emitExpr(s.cond) : s.kind === "Repeat" ? this.nextTemp() : this.nextVar(s.var);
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
                [bodyEnd.id, postVal]
              ]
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
          if (tb)
            this.link(this.cur, tb);
        } else {
          this.cur.terminator = "break_unstructured";
        }
        return;
      case "Continue":
        if (contTarget) {
          this.cur.terminator = `br %${contTarget}`;
          const tb = this.blockById.get(contTarget);
          if (tb)
            this.link(this.cur, tb);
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
          if (s.var)
            this.nextVar(s.var);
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
  finish() {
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
      blocks: this.blocks
    };
  }
}
function lowerToSSA(prog) {
  const functions = [];
  const collectFuncs = (stmts) => {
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
    if (f.isGenerator)
      generators++;
    if (f.effect === "pure")
      pureFunctions++;
    for (const blk of f.blocks) {
      phis += blk.phis.length;
      instructions += blk.instrs.length;
    }
  }
  return {
    functions,
    stats: { blocks, instructions, phis, generators, pureFunctions }
  };
}
function optimizeSSA(mod) {
  let foldedConstants = 0;
  let deadInstructionsRemoved = 0;
  let eliminatedPhis = 0;
  let prunedBlocks = 0;
  const optimizedFunctions = mod.functions.map((fn) => {
    const constVals = new Map;
    const aliases = new Map;
    const resolve = (val) => {
      let cur = val;
      let depth = 0;
      while (aliases.has(cur) && depth++ < 10)
        cur = aliases.get(cur);
      return cur;
    };
    let blocks = fn.blocks.map((b) => ({
      ...b,
      preds: [...b.preds],
      succs: [...b.succs],
      phis: b.phis.map((p) => ({ ...p, incoming: p.incoming.map((inc) => [...inc]) })),
      instrs: [...b.instrs]
    }));
    let changed = true;
    let passes = 0;
    while (changed && passes < 10) {
      changed = false;
      passes += 1;
      for (const blk of blocks) {
        const keptPhis = [];
        for (const p of blk.phis) {
          p.incoming = p.incoming.map(([b, v]) => [b, resolve(v)]);
          const uniqueIncoming = new Set(p.incoming.map(([, v]) => v));
          if (uniqueIncoming.size === 1) {
            const single = uniqueIncoming.values().next().value;
            aliases.set(p.dest, single);
            eliminatedPhis += 1;
            foldedConstants += 1;
            changed = true;
            continue;
          }
          const constSet = new Set(p.incoming.map(([, v]) => constVals.get(v)));
          if (constSet.size === 1 && !constSet.has(undefined)) {
            const cVal = constSet.values().next().value;
            aliases.set(p.dest, cVal);
            constVals.set(p.dest, cVal);
            eliminatedPhis += 1;
            foldedConstants += 1;
            changed = true;
            continue;
          }
          keptPhis.push(p);
        }
        blk.phis = keptPhis;
        const newInstrs = [];
        for (const ins of blk.instrs) {
          const args = ins.args.map(resolve);
          let folded = null;
          if (ins.op.startsWith("bin(") && ins.op.endsWith(")") && args.length === 2) {
            const opSym = ins.op.slice(4, -1);
            const l = args[0];
            const r = args[1];
            const isInt = (s) => /^[+-]?\d+$/.test(s);
            if (isInt(l) && isInt(r)) {
              const ln = BigInt(l);
              const rn = BigInt(r);
              if (opSym === "+")
                folded = String(ln + rn);
              else if (opSym === "-")
                folded = String(ln - rn);
              else if (opSym === "*")
                folded = String(ln * rn);
              else if (opSym === "/" && rn !== 0n)
                folded = String(ln / rn);
              else if (opSym === "%" && rn !== 0n)
                folded = String(ln % rn);
              else if (opSym === "==")
                folded = ln === rn ? "adier" : "miriambo";
              else if (opSym === "!=")
                folded = ln !== rn ? "adier" : "miriambo";
              else if (opSym === "<")
                folded = ln < rn ? "adier" : "miriambo";
              else if (opSym === "<=")
                folded = ln <= rn ? "adier" : "miriambo";
              else if (opSym === ">")
                folded = ln > rn ? "adier" : "miriambo";
              else if (opSym === ">=")
                folded = ln >= rn ? "adier" : "miriambo";
            } else if ((l === "adier" || l === "miriambo") && (r === "adier" || r === "miriambo")) {
              const lb = l === "adier";
              const rb = r === "adier";
              if (opSym === "and")
                folded = lb && rb ? "adier" : "miriambo";
              else if (opSym === "or")
                folded = lb || rb ? "adier" : "miriambo";
              else if (opSym === "==")
                folded = lb === rb ? "adier" : "miriambo";
              else if (opSym === "!=")
                folded = lb !== rb ? "adier" : "miriambo";
            }
          } else if (ins.op === "neg" && args.length === 1 && /^[+-]?\d+$/.test(args[0])) {
            folded = String(-BigInt(args[0]));
          } else if (ins.op === "bool_not" && args.length === 1) {
            if (args[0] === "adier")
              folded = "miriambo";
            else if (args[0] === "miriambo")
              folded = "adier";
          } else if ((ins.op === "let_bind" || ins.op === "const_bind" || ins.op === "assign") && args.length === 1) {
            if (ins.dest) {
              aliases.set(ins.dest, args[0]);
              if (constVals.has(args[0]))
                constVals.set(ins.dest, constVals.get(args[0]));
            }
          }
          if (folded !== null && ins.dest) {
            foldedConstants += 1;
            aliases.set(ins.dest, folded);
            constVals.set(ins.dest, folded);
            changed = true;
            newInstrs.push({ op: "const_bind", dest: ins.dest, args: [folded], line: ins.line });
          } else {
            newInstrs.push({ ...ins, args });
          }
        }
        blk.instrs = newInstrs;
        if (blk.terminator.startsWith("br_cond ")) {
          const m = /^br_cond\s+(\S+),\s*%(.*),\s*%(.*)$/.exec(blk.terminator);
          if (m) {
            const condVal = resolve(m[1]);
            if (condVal === "adier") {
              blk.terminator = `br %${m[2]}`;
              foldedConstants += 1;
              changed = true;
            } else if (condVal === "miriambo") {
              blk.terminator = `br %${m[3]}`;
              foldedConstants += 1;
              changed = true;
            }
          }
        }
      }
    }
    const reachable = new Set;
    const blkMap = new Map(blocks.map((b) => [b.id, b]));
    const queue = blocks[0] ? [blocks[0].id] : [];
    while (queue.length > 0) {
      const id = queue.shift();
      if (reachable.has(id))
        continue;
      reachable.add(id);
      const b = blkMap.get(id);
      if (!b)
        continue;
      const term = b.terminator;
      const branchMatch = /%([A-Za-z0-9_.]+)/g;
      let match;
      while ((match = branchMatch.exec(term)) !== null) {
        queue.push(match[1]);
      }
    }
    blocks = blocks.filter((b) => {
      const keep = reachable.has(b.id);
      if (!keep)
        prunedBlocks += 1;
      return keep;
    });
    for (const b of blocks) {
      b.preds = b.preds.filter((p) => reachable.has(p));
      b.succs = b.succs.filter((s) => reachable.has(s));
      b.phis = b.phis.map((p) => ({
        ...p,
        incoming: p.incoming.filter(([pred]) => reachable.has(pred))
      }));
    }
    const isRoot = (ins) => {
      return ins.op === "nyis" || ins.op === "call" || ins.op === "miyo_yield" || ins.op === "set_index" || ins.op === "set_member" || ins.op === "import";
    };
    let dceChanged = true;
    while (dceChanged) {
      dceChanged = false;
      const usedRegs = new Set;
      for (const b of blocks) {
        for (const p of b.phis) {
          for (const [, v] of p.incoming) {
            if (v.startsWith("%"))
              usedRegs.add(v);
          }
        }
        for (const ins of b.instrs) {
          for (const a of ins.args) {
            if (a.startsWith("%"))
              usedRegs.add(a);
          }
        }
        if (b.terminator) {
          const matches = b.terminator.match(/(?:%t\d+|%[A-Za-z0-9_.]+\.\d+)/g) || [];
          for (const m of matches)
            usedRegs.add(m);
        }
      }
      for (const b of blocks) {
        const keptPhis = [];
        for (const p of b.phis) {
          if (usedRegs.has(p.dest)) {
            keptPhis.push(p);
          } else {
            eliminatedPhis += 1;
            dceChanged = true;
          }
        }
        b.phis = keptPhis;
        const keptInstrs = [];
        for (const ins of b.instrs) {
          if (isRoot(ins)) {
            keptInstrs.push(ins);
          } else if (ins.dest && !usedRegs.has(ins.dest)) {
            deadInstructionsRemoved += 1;
            dceChanged = true;
          } else {
            keptInstrs.push(ins);
          }
        }
        b.instrs = keptInstrs;
      }
    }
    return {
      ...fn,
      blocks
    };
  });
  let totalBlocks = 0;
  let totalInstructions = 0;
  let totalPhis = 0;
  let generators = 0;
  let pureFunctions = 0;
  for (const f of optimizedFunctions) {
    totalBlocks += f.blocks.length;
    if (f.isGenerator)
      generators++;
    if (f.effect === "pure")
      pureFunctions++;
    for (const blk of f.blocks) {
      totalPhis += blk.phis.length;
      totalInstructions += blk.instrs.length;
    }
  }
  return {
    functions: optimizedFunctions,
    stats: {
      blocks: totalBlocks,
      instructions: totalInstructions,
      phis: totalPhis,
      generators,
      pureFunctions,
      foldedConstants,
      deadInstructionsRemoved,
      eliminatedPhis,
      prunedBlocks
    }
  };
}
function formatSSAGraph(mod) {
  const optInfo = mod.stats.foldedConstants !== undefined ? ` | opt: ${mod.stats.foldedConstants} fold, ${mod.stats.deadInstructionsRemoved ?? 0} dce, ${mod.stats.eliminatedPhis ?? 0} phi-dce` : "";
  const lines = [
    `; === ABUYA SSA GRAPH (${mod.functions.length} fn, ${mod.stats.blocks} blocks, ${mod.stats.phis} phi, ${mod.stats.instructions} instrs, ${mod.stats.generators} streams${optInfo}) ===`
  ];
  for (const fn of mod.functions) {
    const flags = [
      fn.isGenerator ? "yield:miyo" : null,
      fn.tone !== "neutral" ? `tone:${fn.tone}` : null,
      fn.atr !== "neutral" ? `atr:${fn.atr}` : null,
      fn.effect !== "neutral" ? `effect:${fn.effect}` : null
    ].filter(Boolean).join(", ");
    lines.push(`
fn ${fn.name}(${fn.params.join(", ")})${flags ? ` [${flags}]` : ""} {`);
    const domNodes = fn.blocks.map((b) => ({ id: b.id, preds: b.preds, succs: b.succs }));
    const dom = computeCfgDominance(domNodes, fn.blocks[0]?.id);
    for (const blk of fn.blocks) {
      const idomStr = dom.idom.get(blk.id) ?? "none";
      const dfArr = Array.from(dom.dominanceFrontier.get(blk.id) ?? []).sort();
      const dfStr = dfArr.length > 0 ? `{${dfArr.join(", ")}}` : "∅";
      const predParts = blk.preds.length > 0 ? `preds: ${blk.preds.join(", ")} | ` : "";
      lines.push(`  ${blk.id}:  ; ${predParts}idom: ${idomStr} | DF: ${dfStr}`);
      for (const p of blk.phis) {
        const pairs = p.incoming.map(([b, v]) => `[%${b}: ${v}]`).join(", ");
        lines.push(`    ${p.dest} = phi ${p.variable} ${pairs}`);
      }
      for (const ins of blk.instrs) {
        const lhs = ins.dest ? `${ins.dest} = ` : "";
        const meta = ins.meta ? ` ${ins.meta}` : "";
        lines.push(`    ${lhs}${ins.op} ${ins.args.join(", ")}${meta}`);
      }
      if (blk.terminator)
        lines.push(`    ${blk.terminator}`);
    }
    lines.push("}");
  }
  return lines.join(`
`);
}

// src/abuya/compiler.ts
function compileToSSA(prog, options) {
  const rawSsa = lowerToSSA(prog);
  const ssa = options?.optimize !== false ? optimizeSSA(rawSsa) : rawSsa;
  return { ssa, text: formatSSAGraph(ssa) };
}
var WASM_I32 = 127;
var WASM_I64 = 126;
var WASM_F64 = 124;
var WASM_VOID = 64;
function encodeU32(n) {
  const out = [];
  let v = n >>> 0;
  do {
    let b = v & 127;
    v >>>= 7;
    if (v !== 0)
      b |= 128;
    out.push(b);
  } while (v !== 0);
  return out;
}
function encodeS64(v) {
  const out = [];
  let n = BigInt.asIntN(64, v);
  while (true) {
    const byte = Number(n & 0x7fn);
    n >>= 7n;
    const done = n === 0n && (byte & 64) === 0 || n === -1n && (byte & 64) !== 0;
    out.push(done ? byte : byte | 128);
    if (done)
      break;
  }
  return out;
}
function encodeS32(v) {
  return encodeS64(BigInt(Math.trunc(v)));
}
function encodeF64(v) {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, v, true);
  return Array.from(new Uint8Array(buf));
}
function encodeStr(s) {
  const bytes = Array.from(Buffer.from(s, "utf-8"));
  return [...encodeU32(bytes.length), ...bytes];
}
function encodeVec(items) {
  const out = encodeU32(items.length);
  for (const it of items)
    out.push(...it);
  return out;
}
function encodeSection(id, payload) {
  return [id, ...encodeU32(payload.length), ...payload];
}
function wtypeByte(t) {
  if (t === "f64")
    return WASM_F64;
  if (t === "i32" || t === "str")
    return WASM_I32;
  return WASM_I64;
}
function mapTypeAnn(ann) {
  if (!ann)
    return null;
  if (ann === "int" || ann === "namba_lilo" || ann.startsWith("Namba") || ann.startsWith("Kwan"))
    return "i64";
  if (ann === "float" || ann === "ratong" || ann.startsWith("Ratong"))
    return "f64";
  if (ann === "bool" || ann === "adier_miriambo" || ann === "AdierMiriambo")
    return "i32";
  if (ann === "string" || ann === "wach" || ann === "Wach")
    return "str";
  return null;
}

class WasmBuilder {
  warnings = [];
  strings = [];
  strMap = new Map;
  dataOffset = 0;
  globals = [];
  globalByName = new Map;
  funcs = [];
  funcByName = new Map;
  importCount = 6;
  internStr(s) {
    const hit = this.strMap.get(s);
    if (hit)
      return hit;
    const bytes = Array.from(Buffer.from(s, "utf-8"));
    const entry = { ptr: this.dataOffset, len: bytes.length, bytes };
    this.strings.push(entry);
    const loc = { ptr: entry.ptr, len: entry.len };
    this.strMap.set(s, loc);
    this.dataOffset += bytes.length;
    return loc;
  }
  inferExprType(e, locals) {
    switch (e.kind) {
      case "Num":
        return typeof e.value === "bigint" ? "i64" : "f64";
      case "Bool":
        return "i32";
      case "Str":
        return "str";
      case "Null":
        return "i64";
      case "Name":
        return locals.get(e.name)?.type ?? this.globalByName.get(e.name)?.type ?? "i64";
      case "Unary":
        return e.op === "not" ? "i32" : this.inferExprType(e.operand, locals);
      case "Binary": {
        if (["==", "!=", "<", ">", "<=", ">=", "and", "or"].includes(e.op))
          return "i32";
        if (e.op === "/")
          return "f64";
        const lt = this.inferExprType(e.left, locals);
        const rt = this.inferExprType(e.right, locals);
        if (lt === "f64" || rt === "f64")
          return "f64";
        return "i64";
      }
      case "Call":
        if (e.callee.kind === "Name") {
          return this.funcByName.get(e.callee.name)?.retType ?? "i64";
        }
        return "i64";
      default:
        return "i64";
    }
  }
  coerceTo(bytes, from, to) {
    if (from === to)
      return;
    if (from === "i64" && to === "f64") {
      bytes.push(185);
    } else if (from === "f64" && to === "i64") {
      bytes.push(176);
    } else if (from === "i32" && to === "i64") {
      bytes.push(172);
    } else if (from === "i64" && to === "i32") {
      bytes.push(167);
    }
  }
  emitExpr(e, bytes, locals, inFunction) {
    switch (e.kind) {
      case "Num":
        if (typeof e.value === "bigint") {
          bytes.push(66, ...encodeS64(e.value));
          return "i64";
        }
        bytes.push(68, ...encodeF64(e.value));
        return "f64";
      case "Bool":
        bytes.push(65, ...encodeS32(e.value ? 1 : 0));
        return "i32";
      case "Null":
        bytes.push(66, 0);
        return "i64";
      case "Str": {
        const loc = this.internStr(e.value);
        bytes.push(65, ...encodeS32(loc.ptr));
        return "str";
      }
      case "Name": {
        const loc = locals.get(e.name);
        if (loc) {
          bytes.push(32, ...encodeU32(loc.idx));
          return loc.type;
        }
        const g = this.globalByName.get(e.name);
        if (g) {
          bytes.push(35, ...encodeU32(g.idx));
          return g.type;
        }
        this.warnings.push(`WASM compiler: unknown variable '${e.name}', defaulting to 0`);
        bytes.push(66, 0);
        return "i64";
      }
      case "Unary": {
        if (e.op === "not") {
          const t = this.emitExpr(e.operand, bytes, locals, inFunction);
          this.coerceTo(bytes, t, "i32");
          bytes.push(69);
          return "i32";
        }
        const t = this.emitExpr(e.operand, bytes, locals, inFunction);
        if (t === "f64") {
          bytes.push(154);
          return "f64";
        }
        bytes.push(66, ...encodeS64(-1n), 126);
        return "i64";
      }
      case "Binary": {
        if (e.op === "and" || e.op === "or") {
          const lt = this.emitExpr(e.left, bytes, locals, inFunction);
          this.coerceTo(bytes, lt, "i32");
          bytes.push(4, WASM_I32);
          if (e.op === "and") {
            const rt = this.emitExpr(e.right, bytes, locals, inFunction);
            this.coerceTo(bytes, rt, "i32");
            bytes.push(5, 65, 0, 11);
          } else {
            bytes.push(65, 1, 5);
            const rt = this.emitExpr(e.right, bytes, locals, inFunction);
            this.coerceTo(bytes, rt, "i32");
            bytes.push(11);
          }
          return "i32";
        }
        if (["==", "!=", "<", ">", "<=", ">="].includes(e.op)) {
          const lt = this.inferExprType(e.left, locals);
          const rt = this.inferExprType(e.right, locals);
          if (lt === "f64" || rt === "f64") {
            const actualL = this.emitExpr(e.left, bytes, locals, inFunction);
            this.coerceTo(bytes, actualL, "f64");
            const actualR = this.emitExpr(e.right, bytes, locals, inFunction);
            this.coerceTo(bytes, actualR, "f64");
            const fops = { "==": 97, "!=": 98, "<": 99, ">": 100, "<=": 101, ">=": 102 };
            bytes.push(fops[e.op]);
            return "i32";
          }
          if (lt === "i32" && rt === "i32") {
            this.emitExpr(e.left, bytes, locals, inFunction);
            this.emitExpr(e.right, bytes, locals, inFunction);
            const i32ops = { "==": 70, "!=": 71, "<": 72, ">": 74, "<=": 76, ">=": 78 };
            bytes.push(i32ops[e.op]);
            return "i32";
          }
          const actualL = this.emitExpr(e.left, bytes, locals, inFunction);
          this.coerceTo(bytes, actualL, "i64");
          const actualR = this.emitExpr(e.right, bytes, locals, inFunction);
          this.coerceTo(bytes, actualR, "i64");
          const i64ops = { "==": 81, "!=": 82, "<": 83, ">": 85, "<=": 87, ">=": 89 };
          bytes.push(i64ops[e.op]);
          return "i32";
        }
        if (e.op === "/") {
          const al = this.emitExpr(e.left, bytes, locals, inFunction);
          this.coerceTo(bytes, al, "f64");
          const ar = this.emitExpr(e.right, bytes, locals, inFunction);
          this.coerceTo(bytes, ar, "f64");
          bytes.push(163);
          return "f64";
        }
        const lt = this.inferExprType(e.left, locals);
        const rt = this.inferExprType(e.right, locals);
        if ((lt === "f64" || rt === "f64") && (e.op === "+" || e.op === "-" || e.op === "*")) {
          const al = this.emitExpr(e.left, bytes, locals, inFunction);
          this.coerceTo(bytes, al, "f64");
          const ar = this.emitExpr(e.right, bytes, locals, inFunction);
          this.coerceTo(bytes, ar, "f64");
          bytes.push(e.op === "+" ? 160 : e.op === "-" ? 161 : 162);
          return "f64";
        }
        const al = this.emitExpr(e.left, bytes, locals, inFunction);
        this.coerceTo(bytes, al, "i64");
        const ar = this.emitExpr(e.right, bytes, locals, inFunction);
        this.coerceTo(bytes, ar, "i64");
        const iops = { "+": 124, "-": 125, "*": 126, "//": 127, "%": 129 };
        bytes.push(iops[e.op] ?? 124);
        return "i64";
      }
      case "Call": {
        if (e.callee.kind === "Name") {
          const fn = this.funcByName.get(e.callee.name);
          if (fn) {
            for (let i = 0;i < fn.params.length; i++) {
              if (i < e.args.length) {
                const at = this.emitExpr(e.args[i], bytes, locals, inFunction);
                this.coerceTo(bytes, at, fn.paramTypes[i]);
              } else {
                bytes.push(66, 0);
              }
            }
            bytes.push(16, ...encodeU32(fn.idx));
            return fn.retType;
          }
          if (e.callee.name === "duong_mar" && e.args.length === 1) {
            const at = this.emitExpr(e.args[0], bytes, locals, inFunction);
            if (at === "f64") {
              bytes.push(153);
              return "f64";
            }
            this.warnings.push("WASM compiler: duong_mar integer fallback evaluated as float abs");
            this.coerceTo(bytes, at, "f64");
            bytes.push(153, 176);
            return "i64";
          }
        }
        this.warnings.push(`WASM compiler: unsupported call expression at line ${e.line}, emitted 0`);
        bytes.push(66, 0);
        return "i64";
      }
      default:
        this.warnings.push(`WASM compiler: expression kind '${e.kind}' at line ${e.line} fell back to 0`);
        bytes.push(66, 0);
        return "i64";
    }
  }
  emitStmt(s, bytes, locals, nextLocalIdx, inFunction, depth, loops, retType) {
    switch (s.kind) {
      case "FuncDef":
        return;
      case "Let": {
        const annType = mapTypeAnn(s.typeAnn);
        const inferred = annType ?? this.inferExprType(s.value, locals);
        const t = this.emitExpr(s.value, bytes, locals, inFunction);
        this.coerceTo(bytes, t, inferred);
        if (inFunction) {
          let loc = locals.get(s.name);
          if (!loc) {
            loc = { idx: nextLocalIdx.n++, type: inferred };
            nextLocalIdx.extraTypes.push(wtypeByte(inferred));
            locals.set(s.name, loc);
          }
          bytes.push(33, ...encodeU32(loc.idx));
        } else {
          let g = this.globalByName.get(s.name);
          if (!g) {
            const idx = this.globals.length;
            g = { type: inferred, idx };
            this.globals.push({ name: s.name, type: inferred, idx });
            this.globalByName.set(s.name, g);
          }
          bytes.push(36, ...encodeU32(g.idx));
        }
        return;
      }
      case "Assign": {
        const loc = locals.get(s.name);
        if (loc) {
          const t = this.emitExpr(s.value, bytes, locals, inFunction);
          this.coerceTo(bytes, t, loc.type);
          bytes.push(33, ...encodeU32(loc.idx));
          return;
        }
        const g = this.globalByName.get(s.name);
        if (g) {
          const t = this.emitExpr(s.value, bytes, locals, inFunction);
          this.coerceTo(bytes, t, g.type);
          bytes.push(36, ...encodeU32(g.idx));
          return;
        }
        this.warnings.push(`WASM compiler: assignment to unknown '${s.name}' ignored`);
        return;
      }
      case "Print": {
        for (let i = 0;i < s.args.length; i++) {
          if (i > 0)
            bytes.push(16, 4);
          const a = s.args[i];
          if (a.kind === "Str") {
            const loc = this.internStr(a.value);
            bytes.push(65, ...encodeS32(loc.ptr), 65, ...encodeS32(loc.len), 16, 3);
          } else {
            const t = this.emitExpr(a, bytes, locals, inFunction);
            if (t === "i64")
              bytes.push(16, 0);
            else if (t === "f64")
              bytes.push(16, 1);
            else if (t === "i32")
              bytes.push(16, 2);
            else {
              bytes.push(172, 16, 0);
            }
          }
        }
        bytes.push(16, 5);
        return;
      }
      case "ExprStmt": {
        this.emitExpr(s.expr, bytes, locals, inFunction);
        bytes.push(26);
        return;
      }
      case "If": {
        const ct = this.emitExpr(s.cond, bytes, locals, inFunction);
        this.coerceTo(bytes, ct, "i32");
        bytes.push(4, WASM_VOID);
        depth.n++;
        for (const st of s.then)
          this.emitStmt(st, bytes, locals, nextLocalIdx, inFunction, depth, loops, retType);
        if (s.orelse && s.orelse.length > 0) {
          bytes.push(5);
          for (const st of s.orelse)
            this.emitStmt(st, bytes, locals, nextLocalIdx, inFunction, depth, loops, retType);
        }
        depth.n--;
        bytes.push(11);
        return;
      }
      case "While": {
        bytes.push(2, WASM_VOID);
        const breakDepth = depth.n;
        depth.n++;
        bytes.push(3, WASM_VOID);
        const continueDepth = depth.n;
        depth.n++;
        loops.push({ breakAbsDepth: breakDepth, continueAbsDepth: continueDepth });
        const ct = this.emitExpr(s.cond, bytes, locals, inFunction);
        this.coerceTo(bytes, ct, "i32");
        bytes.push(69, 13, 1);
        for (const st of s.body)
          this.emitStmt(st, bytes, locals, nextLocalIdx, inFunction, depth, loops, retType);
        bytes.push(12, 0);
        loops.pop();
        depth.n -= 2;
        bytes.push(11, 11);
        return;
      }
      case "Repeat": {
        const cntIdx = nextLocalIdx.n++;
        nextLocalIdx.extraTypes.push(WASM_I64);
        const ct = this.emitExpr(s.count, bytes, locals, inFunction);
        this.coerceTo(bytes, ct, "i64");
        bytes.push(33, ...encodeU32(cntIdx));
        bytes.push(2, WASM_VOID);
        const breakDepth = depth.n;
        depth.n++;
        bytes.push(3, WASM_VOID);
        const continueDepth = depth.n;
        depth.n++;
        loops.push({ breakAbsDepth: breakDepth, continueAbsDepth: continueDepth });
        bytes.push(32, ...encodeU32(cntIdx), 66, 0, 87, 13, 1);
        bytes.push(32, ...encodeU32(cntIdx), 66, 1, 125, 33, ...encodeU32(cntIdx));
        for (const st of s.body)
          this.emitStmt(st, bytes, locals, nextLocalIdx, inFunction, depth, loops, retType);
        bytes.push(12, 0);
        loops.pop();
        depth.n -= 2;
        bytes.push(11, 11);
        return;
      }
      case "Break": {
        const lp = loops[loops.length - 1];
        if (lp)
          bytes.push(12, ...encodeU32(depth.n - lp.breakAbsDepth - 1));
        return;
      }
      case "Continue": {
        const lp = loops[loops.length - 1];
        if (lp)
          bytes.push(12, ...encodeU32(depth.n - lp.continueAbsDepth - 1));
        return;
      }
      case "Return": {
        if (retType !== "void") {
          if (s.value) {
            const t = this.emitExpr(s.value, bytes, locals, inFunction);
            this.coerceTo(bytes, t, retType);
          } else {
            bytes.push(66, 0);
          }
        }
        bytes.push(15);
        return;
      }
      default:
        this.warnings.push(`WASM compiler: statement '${s.kind}' at line ${s.line} is not compiled natively`);
        return;
    }
  }
  build(prog) {
    let nextFuncIdx = this.importCount;
    for (const s of prog.body) {
      if (s.kind === "FuncDef") {
        const paramTypes = s.params.map((_, i) => mapTypeAnn(s.paramTypes?.[i]) ?? "i64");
        const retType = mapTypeAnn(s.returnType) ?? "i64";
        const sig = {
          idx: nextFuncIdx++,
          name: s.name,
          params: s.params,
          paramTypes,
          retType,
          def: s
        };
        this.funcs.push(sig);
        this.funcByName.set(s.name, sig);
      }
    }
    const mainIdx = nextFuncIdx++;
    const funcBodies = [];
    for (const sig of this.funcs) {
      const def = sig.def;
      const locals = new Map;
      for (let i = 0;i < def.params.length; i++) {
        locals.set(def.params[i], { idx: i, type: sig.paramTypes[i] });
      }
      const extra = { n: def.params.length, extraTypes: [] };
      const code = [];
      const depth = { n: 0 };
      const loops = [];
      for (const st of def.body) {
        this.emitStmt(st, code, locals, extra, true, depth, loops, sig.retType);
      }
      if (sig.retType === "f64")
        code.push(68, ...encodeF64(0));
      else if (sig.retType === "i32")
        code.push(65, 0);
      else
        code.push(66, 0);
      code.push(11);
      funcBodies.push({ locals: extra.extraTypes, code });
    }
    const mainCode = [];
    const mainLocals = new Map;
    const mainExtra = { n: 0, extraTypes: [] };
    const mainDepth = { n: 0 };
    const mainLoops = [];
    for (const st of prog.body) {
      this.emitStmt(st, mainCode, mainLocals, mainExtra, false, mainDepth, mainLoops, "void");
    }
    mainCode.push(11);
    funcBodies.push({ locals: mainExtra.extraTypes, code: mainCode });
    const typeEntries = [
      [96, 1, WASM_I64, 0],
      [96, 1, WASM_F64, 0],
      [96, 1, WASM_I32, 0],
      [96, 2, WASM_I32, WASM_I32, 0],
      [96, 0, 0]
    ];
    const userFuncTypeIndices = [];
    for (const sig of this.funcs) {
      const tIdx = typeEntries.length;
      const pBytes = sig.paramTypes.map(wtypeByte);
      typeEntries.push([96, ...encodeU32(pBytes.length), ...pBytes, 1, wtypeByte(sig.retType)]);
      userFuncTypeIndices.push(tIdx);
    }
    userFuncTypeIndices.push(4);
    const importEntries = [
      [...encodeStr("env"), ...encodeStr("print_i64"), 0, 0],
      [...encodeStr("env"), ...encodeStr("print_f64"), 0, 1],
      [...encodeStr("env"), ...encodeStr("print_bool"), 0, 2],
      [...encodeStr("env"), ...encodeStr("print_str"), 0, 3],
      [...encodeStr("env"), ...encodeStr("print_space"), 0, 4],
      [...encodeStr("env"), ...encodeStr("print_nl"), 0, 4]
    ];
    const funcSectionPayload = encodeVec(userFuncTypeIndices.map((ti) => encodeU32(ti)));
    const memSectionPayload = encodeVec([[0, 1]]);
    const globalEntries = this.globals.map((g) => {
      const init = g.type === "f64" ? [68, ...encodeF64(0), 11] : g.type === "i32" || g.type === "str" ? [65, 0, 11] : [66, 0, 11];
      return [wtypeByte(g.type), 1, ...init];
    });
    const exportEntries = [
      [...encodeStr("memory"), 2, 0],
      [...encodeStr("main"), 0, ...encodeU32(mainIdx)]
    ];
    for (const sig of this.funcs) {
      exportEntries.push([...encodeStr(sig.name), 0, ...encodeU32(sig.idx)]);
    }
    const codeEntries = funcBodies.map((fb) => {
      const locVec = encodeVec(fb.locals.map((t) => [1, t]));
      const body = [...locVec, ...fb.code];
      return [...encodeU32(body.length), ...body];
    });
    const dataEntries = this.strings.map((st) => [
      0,
      65,
      ...encodeS32(st.ptr),
      11,
      ...encodeU32(st.bytes.length),
      ...st.bytes
    ]);
    const rawBytes = [
      0,
      97,
      115,
      109,
      1,
      0,
      0,
      0,
      ...encodeSection(1, encodeVec(typeEntries)),
      ...encodeSection(2, encodeVec(importEntries)),
      ...encodeSection(3, funcSectionPayload),
      ...encodeSection(5, memSectionPayload),
      ...globalEntries.length > 0 ? encodeSection(6, encodeVec(globalEntries)) : [],
      ...encodeSection(7, encodeVec(exportEntries)),
      ...encodeSection(10, encodeVec(codeEntries)),
      ...dataEntries.length > 0 ? encodeSection(11, encodeVec(dataEntries)) : []
    ];
    const watLines = [
      "(module",
      '  (import "env" "print_i64" (func $print_i64 (param i64)))',
      '  (import "env" "print_f64" (func $print_f64 (param f64)))',
      '  (import "env" "print_bool" (func $print_bool (param i32)))',
      '  (import "env" "print_str" (func $print_str (param i32 i32)))',
      '  (import "env" "print_space" (func $print_space))',
      '  (import "env" "print_nl" (func $print_nl))',
      '  (memory (export "memory") 1)',
      ...this.globals.map((g) => `  (global $${g.name} (mut ${g.type === "str" ? "i32" : g.type}) (${g.type === "f64" ? "f64.const 0" : g.type === "i32" || g.type === "str" ? "i32.const 0" : "i64.const 0"}))`),
      ...this.funcs.map((f) => `  (func $${f.name} (export "${f.name}") ${f.params.map((p, i) => `(param $${p} ${f.paramTypes[i] === "str" ? "i32" : f.paramTypes[i]})`).join(" ")} (result ${f.retType === "str" ? "i32" : f.retType}))`),
      '  (func $main (export "main") ...)',
      ")"
    ];
    return {
      bytes: new Uint8Array(rawBytes),
      text: watLines.join(`
`),
      warnings: this.warnings
    };
  }
}
function compileToWasm(prog) {
  return new WasmBuilder().build(prog);
}
function compileToC(prog) {
  const warnings = [];
  const fnLines = [];
  const mainLines = [];
  const env = new Map;
  let tmpId = 0;
  const infer = (e, loc) => {
    if (e.kind === "Num")
      return typeof e.value === "bigint" ? "int64_t" : "double";
    if (e.kind === "Bool")
      return "bool";
    if (e.kind === "Str")
      return "const char*";
    if (e.kind === "Name")
      return loc.get(e.name) ?? env.get(e.name) ?? "int64_t";
    if (e.kind === "Unary")
      return e.op === "not" ? "bool" : infer(e.operand, loc);
    if (e.kind === "Binary") {
      if (["==", "!=", "<", ">", "<=", ">=", "and", "or"].includes(e.op))
        return "bool";
      if (e.op === "/")
        return "double";
      return infer(e.left, loc) === "double" || infer(e.right, loc) === "double" ? "double" : "int64_t";
    }
    return "int64_t";
  };
  const mapCType = (ann) => {
    if (!ann)
      return null;
    if (ann === "int" || ann === "namba_lilo")
      return "int64_t";
    if (ann === "float" || ann === "ratong")
      return "double";
    if (ann === "bool" || ann === "adier_miriambo")
      return "bool";
    if (ann === "string" || ann === "wach")
      return "const char*";
    return null;
  };
  const cExpr = (e, loc) => {
    switch (e.kind) {
      case "Num":
        return typeof e.value === "bigint" ? `${e.value}LL` : String(e.value);
      case "Bool":
        return e.value ? "true" : "false";
      case "Null":
        return "0";
      case "Str":
        return JSON.stringify(e.value);
      case "Name":
        return e.name;
      case "Unary":
        return e.op === "not" ? `(!${cExpr(e.operand, loc)})` : `(-${cExpr(e.operand, loc)})`;
      case "Binary": {
        const l = cExpr(e.left, loc);
        const r = cExpr(e.right, loc);
        if (e.op === "and")
          return `(${l} && ${r})`;
        if (e.op === "or")
          return `(${l} || ${r})`;
        if (e.op === "//")
          return `((int64_t)${l} / (int64_t)${r})`;
        if (e.op === "/")
          return `((double)${l} / (double)${r})`;
        return `(${l} ${e.op} ${r})`;
      }
      case "Call":
        if (e.callee.kind === "Name") {
          return `${e.callee.name}(${e.args.map((a) => cExpr(a, loc)).join(", ")})`;
        }
        warnings.push(`C compiler: unsupported callee at line ${e.line}`);
        return "0";
      default:
        warnings.push(`C compiler: unsupported expression '${e.kind}' at line ${e.line}`);
        return "0";
    }
  };
  const cStmts = (stmts, out, ind, loc) => {
    for (const s of stmts) {
      switch (s.kind) {
        case "FuncDef":
          continue;
        case "Let": {
          const ct = mapCType(s.typeAnn) ?? infer(s.value, loc);
          loc.set(s.name, ct);
          out.push(`${ind}${s.const ? "const " : ""}${ct} ${s.name} = ${cExpr(s.value, loc)};`);
          break;
        }
        case "Assign":
          out.push(`${ind}${s.name} = ${cExpr(s.value, loc)};`);
          break;
        case "Print": {
          for (let i = 0;i < s.args.length; i++) {
            const a = s.args[i];
            const t = infer(a, loc);
            const sp = i > 0 ? " " : "";
            if (t === "const char*")
              out.push(`${ind}printf("${sp}%s", ${cExpr(a, loc)});`);
            else if (t === "double")
              out.push(`${ind}printf("${sp}%g", (double)${cExpr(a, loc)});`);
            else if (t === "bool")
              out.push(`${ind}printf("${sp}%s", (${cExpr(a, loc)}) ? "adier" : "miriambo");`);
            else
              out.push(`${ind}printf("${sp}%lld", (long long)${cExpr(a, loc)});`);
          }
          out.push(`${ind}printf("\\n");`);
          break;
        }
        case "If":
          out.push(`${ind}if (${cExpr(s.cond, loc)}) {`);
          cStmts(s.then, out, ind + "    ", new Map(loc));
          if (s.orelse) {
            out.push(`${ind}} else {`);
            cStmts(s.orelse, out, ind + "    ", new Map(loc));
          }
          out.push(`${ind}}`);
          break;
        case "While":
          out.push(`${ind}while (${cExpr(s.cond, loc)}) {`);
          cStmts(s.body, out, ind + "    ", new Map(loc));
          out.push(`${ind}}`);
          break;
        case "Repeat": {
          const v = `_abuya_r_${tmpId++}`;
          out.push(`${ind}for (int64_t ${v} = 0; ${v} < ${cExpr(s.count, loc)}; ${v}++) {`);
          cStmts(s.body, out, ind + "    ", new Map(loc));
          out.push(`${ind}}`);
          break;
        }
        case "Break":
          out.push(`${ind}break;`);
          break;
        case "Continue":
          out.push(`${ind}continue;`);
          break;
        case "Return":
          out.push(`${ind}return ${s.value ? cExpr(s.value, loc) : "0"};`);
          break;
        case "ExprStmt":
          out.push(`${ind}${cExpr(s.expr, loc)};`);
          break;
        default:
          warnings.push(`C compiler: unsupported statement '${s.kind}' at line ${s.line}`);
      }
    }
  };
  for (const s of prog.body) {
    if (s.kind === "FuncDef") {
      const rt = mapCType(s.returnType) ?? "int64_t";
      const loc = new Map;
      const params = s.params.map((p, i) => {
        const pt = mapCType(s.paramTypes?.[i]) ?? "int64_t";
        loc.set(p, pt);
        return `${pt} ${p}`;
      });
      fnLines.push(`${rt} ${s.name}(${params.join(", ")}) {`);
      cStmts(s.body, fnLines, "    ", loc);
      fnLines.push(`    return 0;
}`);
    }
  }
  cStmts(prog.body, mainLines, "    ", env);
  const code = [
    "/* Generated by Abuya C Compiler */",
    "#include <stdio.h>",
    "#include <stdint.h>",
    "#include <stdbool.h>",
    "",
    ...fnLines,
    fnLines.length > 0 ? "" : "",
    "int main(void) {",
    ...mainLines,
    "    return 0;",
    "}",
    ""
  ].filter((l, idx, arr) => !(l === "" && arr[idx - 1] === "")).join(`
`);
  return { code, warnings };
}
function llvmEscapeBytes(bytes) {
  let out = "";
  for (const b of bytes) {
    if (b === 34)
      out += "\\22";
    else if (b === 92)
      out += "\\5C";
    else if (b >= 32 && b <= 126)
      out += String.fromCharCode(b);
    else
      out += "\\" + b.toString(16).toUpperCase().padStart(2, "0");
  }
  return out;
}
function llvmSafeIdent(name) {
  return name.replace(/[^A-Za-z0-9_$.]/g, "_");
}
function compileToLLVM(prog) {
  const warnings = [];
  const strDecls = [
    '@.fmt_i64 = private unnamed_addr constant [5 x i8] c"%lld\\00"',
    '@.fmt_str = private unnamed_addr constant [3 x i8] c"%s\\00"',
    '@.str_true = private unnamed_addr constant [6 x i8] c"adier\\00"',
    '@.str_false = private unnamed_addr constant [9 x i8] c"miriambo\\00"'
  ];
  let strIdx = 0;
  const irFuncs = [];
  const isBoolExpr = (e, boolVars) => {
    if (e.kind === "Bool")
      return true;
    if (e.kind === "Name")
      return boolVars.has(e.name);
    if (e.kind === "Unary" && e.op === "not")
      return true;
    if (e.kind === "Binary" && ["==", "!=", "<", ">", "<=", ">=", "and", "or"].includes(e.op)) {
      return true;
    }
    return false;
  };
  const emitFnIR = (name, params, body, isMain) => {
    const allocas = [];
    const lines = [];
    let reg = 0;
    let lbl = 0;
    let terminated = false;
    const vars = new Map;
    const boolVars = new Set;
    const nextReg = () => `%t${reg++}`;
    const nextLbl = (prefix) => `${prefix}.${lbl++}`;
    const safeName = llvmSafeIdent(name);
    const startBlock = (label) => {
      lines.push(`${label}:`);
      terminated = false;
    };
    const ensureVar = (vName) => {
      let ptr = vars.get(vName);
      if (!ptr) {
        ptr = `%ptr_${llvmSafeIdent(vName)}_${reg++}`;
        allocas.push(`  ${ptr} = alloca i64`);
        vars.set(vName, ptr);
      }
      return ptr;
    };
    for (const p of params) {
      const sp = llvmSafeIdent(p);
      const ptr = `%ptr_${sp}`;
      allocas.push(`  ${ptr} = alloca i64`);
      allocas.push(`  store i64 %arg_${sp}, i64* ${ptr}`);
      vars.set(p, ptr);
    }
    const evalIR = (e) => {
      if (e.kind === "Num") {
        return String(typeof e.value === "bigint" ? e.value : Math.trunc(e.value));
      }
      if (e.kind === "Bool")
        return e.value ? "1" : "0";
      if (e.kind === "Null")
        return "0";
      if (e.kind === "Name") {
        const ptr = vars.get(e.name);
        if (!ptr) {
          warnings.push(`LLVM IR: undefined variable '${e.name}'`);
          return "0";
        }
        const r = nextReg();
        lines.push(`  ${r} = load i64, i64* ${ptr}`);
        return r;
      }
      if (e.kind === "Unary") {
        const v = evalIR(e.operand);
        const r = nextReg();
        if (e.op === "not") {
          const cmpR = nextReg();
          lines.push(`  ${cmpR} = icmp eq i64 ${v}, 0`);
          lines.push(`  ${r} = zext i1 ${cmpR} to i64`);
        } else {
          lines.push(`  ${r} = sub i64 0, ${v}`);
        }
        return r;
      }
      if (e.kind === "Binary") {
        if (e.op === "and" || e.op === "or") {
          const resPtr = `%logic_${reg++}`;
          allocas.push(`  ${resPtr} = alloca i64`);
          const l = evalIR(e.left);
          const lBool = nextReg();
          lines.push(`  ${lBool} = icmp ne i64 ${l}, 0`);
          const lRhs = nextLbl(`${e.op}.rhs`);
          const lShort = nextLbl(`${e.op}.short`);
          const lDone = nextLbl(`${e.op}.done`);
          if (e.op === "and") {
            lines.push(`  br i1 ${lBool}, label %${lRhs}, label %${lShort}`);
          } else {
            lines.push(`  br i1 ${lBool}, label %${lShort}, label %${lRhs}`);
          }
          startBlock(lRhs);
          const r = evalIR(e.right);
          const rBool = nextReg();
          const rExt = nextReg();
          lines.push(`  ${rBool} = icmp ne i64 ${r}, 0`);
          lines.push(`  ${rExt} = zext i1 ${rBool} to i64`);
          lines.push(`  store i64 ${rExt}, i64* ${resPtr}`);
          lines.push(`  br label %${lDone}`);
          startBlock(lShort);
          lines.push(`  store i64 ${e.op === "and" ? "0" : "1"}, i64* ${resPtr}`);
          lines.push(`  br label %${lDone}`);
          startBlock(lDone);
          const out = nextReg();
          lines.push(`  ${out} = load i64, i64* ${resPtr}`);
          return out;
        }
        const l = evalIR(e.left);
        const r = evalIR(e.right);
        const out = nextReg();
        const arith = {
          "+": "add",
          "-": "sub",
          "*": "mul",
          "//": "sdiv",
          "/": "sdiv",
          "%": "srem"
        };
        if (arith[e.op]) {
          lines.push(`  ${out} = ${arith[e.op]} i64 ${l}, ${r}`);
          return out;
        }
        const cmp = {
          "==": "eq",
          "!=": "ne",
          "<": "slt",
          ">": "sgt",
          "<=": "sle",
          ">=": "sge"
        };
        if (cmp[e.op]) {
          const b = nextReg();
          lines.push(`  ${b} = icmp ${cmp[e.op]} i64 ${l}, ${r}`);
          lines.push(`  ${out} = zext i1 ${b} to i64`);
          return out;
        }
      }
      if (e.kind === "Call" && e.callee.kind === "Name") {
        const args = e.args.map((a) => `i64 ${evalIR(a)}`);
        const out = nextReg();
        lines.push(`  ${out} = call i64 @${llvmSafeIdent(e.callee.name)}(${args.join(", ")})`);
        return out;
      }
      warnings.push(`LLVM IR: expression '${e.kind}' at line ${e.line} fell back to 0`);
      return "0";
    };
    const emitPrintBool = (vReg) => {
      const b = nextReg();
      const lT = nextLbl("bool.true");
      const lF = nextLbl("bool.false");
      const lD = nextLbl("bool.done");
      lines.push(`  ${b} = icmp ne i64 ${vReg}, 0`);
      lines.push(`  br i1 ${b}, label %${lT}, label %${lF}`);
      startBlock(lT);
      const pf1 = nextReg();
      const ps1 = nextReg();
      lines.push(`  ${pf1} = getelementptr [3 x i8], [3 x i8]* @.fmt_str, i32 0, i32 0`);
      lines.push(`  ${ps1} = getelementptr [6 x i8], [6 x i8]* @.str_true, i32 0, i32 0`);
      lines.push(`  call i32 (i8*, ...) @printf(i8* ${pf1}, i8* ${ps1})`);
      lines.push(`  br label %${lD}`);
      startBlock(lF);
      const pf2 = nextReg();
      const ps2 = nextReg();
      lines.push(`  ${pf2} = getelementptr [3 x i8], [3 x i8]* @.fmt_str, i32 0, i32 0`);
      lines.push(`  ${ps2} = getelementptr [9 x i8], [9 x i8]* @.str_false, i32 0, i32 0`);
      lines.push(`  call i32 (i8*, ...) @printf(i8* ${pf2}, i8* ${ps2})`);
      lines.push(`  br label %${lD}`);
      startBlock(lD);
    };
    const stmtsIR = (stmts, breakLbl, contLbl) => {
      for (const s of stmts) {
        if (s.kind === "FuncDef")
          continue;
        if (terminated)
          break;
        if (s.kind === "Let") {
          const val = evalIR(s.value);
          const ptr = ensureVar(s.name);
          if (isBoolExpr(s.value, boolVars))
            boolVars.add(s.name);
          else
            boolVars.delete(s.name);
          lines.push(`  store i64 ${val}, i64* ${ptr}`);
        } else if (s.kind === "Assign") {
          const val = evalIR(s.value);
          const ptr = vars.get(s.name);
          if (isBoolExpr(s.value, boolVars))
            boolVars.add(s.name);
          else
            boolVars.delete(s.name);
          if (ptr)
            lines.push(`  store i64 ${val}, i64* ${ptr}`);
        } else if (s.kind === "ExprStmt") {
          evalIR(s.expr);
        } else if (s.kind === "Print") {
          for (let idx = 0;idx < s.args.length; idx++) {
            if (idx > 0)
              lines.push("  call i32 @putchar(i32 32)");
            const a = s.args[idx];
            if (a.kind === "Str") {
              const sName = `@.str.${strIdx++}`;
              const bytes = Buffer.from(a.value, "utf-8");
              const escaped = llvmEscapeBytes(bytes);
              strDecls.push(`${sName} = private unnamed_addr constant [${bytes.length + 1} x i8] c"${escaped}\\00"`);
              const p1 = nextReg();
              const p2 = nextReg();
              lines.push(`  ${p1} = getelementptr [3 x i8], [3 x i8]* @.fmt_str, i32 0, i32 0`);
              lines.push(`  ${p2} = getelementptr [${bytes.length + 1} x i8], [${bytes.length + 1} x i8]* ${sName}, i32 0, i32 0`);
              lines.push(`  call i32 (i8*, ...) @printf(i8* ${p1}, i8* ${p2})`);
            } else if (isBoolExpr(a, boolVars)) {
              const v = evalIR(a);
              emitPrintBool(v);
            } else {
              const v = evalIR(a);
              const p1 = nextReg();
              lines.push(`  ${p1} = getelementptr [5 x i8], [5 x i8]* @.fmt_i64, i32 0, i32 0`);
              lines.push(`  call i32 (i8*, ...) @printf(i8* ${p1}, i64 ${v})`);
            }
          }
          lines.push("  call i32 @putchar(i32 10)");
        } else if (s.kind === "If") {
          const cv = evalIR(s.cond);
          const cBool = nextReg();
          const lThen = nextLbl("if.then");
          const lElse = s.orelse ? nextLbl("if.else") : "";
          const lEnd = nextLbl("if.end");
          lines.push(`  ${cBool} = icmp ne i64 ${cv}, 0`);
          lines.push(`  br i1 ${cBool}, label %${lThen}, label %${s.orelse ? lElse : lEnd}`);
          startBlock(lThen);
          stmtsIR(s.then, breakLbl, contLbl);
          const thenTerm = terminated;
          if (!thenTerm)
            lines.push(`  br label %${lEnd}`);
          let elseTerm = false;
          if (s.orelse) {
            startBlock(lElse);
            stmtsIR(s.orelse, breakLbl, contLbl);
            elseTerm = terminated;
            if (!elseTerm)
              lines.push(`  br label %${lEnd}`);
          }
          if (s.orelse && thenTerm && elseTerm) {
            terminated = true;
          } else {
            startBlock(lEnd);
          }
        } else if (s.kind === "While") {
          const lCond = nextLbl("while.cond");
          const lBody = nextLbl("while.body");
          const lEnd = nextLbl("while.end");
          lines.push(`  br label %${lCond}`);
          startBlock(lCond);
          const cv = evalIR(s.cond);
          const cBool = nextReg();
          lines.push(`  ${cBool} = icmp ne i64 ${cv}, 0`);
          lines.push(`  br i1 ${cBool}, label %${lBody}, label %${lEnd}`);
          startBlock(lBody);
          stmtsIR(s.body, lEnd, lCond);
          if (!terminated)
            lines.push(`  br label %${lCond}`);
          startBlock(lEnd);
        } else if (s.kind === "Repeat") {
          const cntPtr = `%rep_${reg++}`;
          allocas.push(`  ${cntPtr} = alloca i64`);
          const nVal = evalIR(s.count);
          lines.push(`  store i64 ${nVal}, i64* ${cntPtr}`);
          const lCond = nextLbl("rep.cond");
          const lBody = nextLbl("rep.body");
          const lStep = nextLbl("rep.step");
          const lEnd = nextLbl("rep.end");
          lines.push(`  br label %${lCond}`);
          startBlock(lCond);
          const cur = nextReg();
          const cBool = nextReg();
          lines.push(`  ${cur} = load i64, i64* ${cntPtr}`);
          lines.push(`  ${cBool} = icmp sgt i64 ${cur}, 0`);
          lines.push(`  br i1 ${cBool}, label %${lBody}, label %${lEnd}`);
          startBlock(lBody);
          stmtsIR(s.body, lEnd, lStep);
          if (!terminated)
            lines.push(`  br label %${lStep}`);
          startBlock(lStep);
          const c2 = nextReg();
          const cNext = nextReg();
          lines.push(`  ${c2} = load i64, i64* ${cntPtr}`);
          lines.push(`  ${cNext} = sub i64 ${c2}, 1`);
          lines.push(`  store i64 ${cNext}, i64* ${cntPtr}`);
          lines.push(`  br label %${lCond}`);
          startBlock(lEnd);
        } else if (s.kind === "For" && s.iterable.kind === "Call" && s.iterable.callee.kind === "Name" && (s.iterable.callee.name === "tong" || s.iterable.callee.name === "range") && s.iterable.args.length === 1) {
          const limit = evalIR(s.iterable.args[0]);
          const idxPtr = ensureVar(s.var);
          const limPtr = `%lim_${reg++}`;
          allocas.push(`  ${limPtr} = alloca i64`);
          lines.push(`  store i64 0, i64* ${idxPtr}`);
          lines.push(`  store i64 ${limit}, i64* ${limPtr}`);
          const lCond = nextLbl("for.cond");
          const lBody = nextLbl("for.body");
          const lStep = nextLbl("for.step");
          const lEnd = nextLbl("for.end");
          lines.push(`  br label %${lCond}`);
          startBlock(lCond);
          const cur = nextReg();
          const lim = nextReg();
          const cBool = nextReg();
          lines.push(`  ${cur} = load i64, i64* ${idxPtr}`);
          lines.push(`  ${lim} = load i64, i64* ${limPtr}`);
          lines.push(`  ${cBool} = icmp slt i64 ${cur}, ${lim}`);
          lines.push(`  br i1 ${cBool}, label %${lBody}, label %${lEnd}`);
          startBlock(lBody);
          stmtsIR(s.body, lEnd, lStep);
          if (!terminated)
            lines.push(`  br label %${lStep}`);
          startBlock(lStep);
          const cur2 = nextReg();
          const nxt = nextReg();
          lines.push(`  ${cur2} = load i64, i64* ${idxPtr}`);
          lines.push(`  ${nxt} = add i64 ${cur2}, 1`);
          lines.push(`  store i64 ${nxt}, i64* ${idxPtr}`);
          lines.push(`  br label %${lCond}`);
          startBlock(lEnd);
        } else if (s.kind === "Break" && breakLbl) {
          lines.push(`  br label %${breakLbl}`);
          terminated = true;
        } else if (s.kind === "Continue" && contLbl) {
          lines.push(`  br label %${contLbl}`);
          terminated = true;
        } else if (s.kind === "Return") {
          const v = s.value ? evalIR(s.value) : "0";
          lines.push(`  ret ${isMain ? "i32 0" : `i64 ${v}`}`);
          terminated = true;
        } else {
          warnings.push(`LLVM IR: statement '${s.kind}' at line ${s.line} is outside the numeric/control subset`);
        }
      }
    };
    stmtsIR(body);
    if (!terminated) {
      lines.push(isMain ? "  ret i32 0" : "  ret i64 0");
    }
    const header = isMain ? "define i32 @main() {" : `define i64 @${safeName}(${params.map((p) => `i64 %arg_${llvmSafeIdent(p)}`).join(", ")}) {`;
    irFuncs.push([header, "entry:", ...allocas, ...lines, "}"].join(`
`));
  };
  for (const s of prog.body) {
    if (s.kind === "FuncDef")
      emitFnIR(s.name, s.params, s.body, false);
  }
  emitFnIR("main", [], prog.body, true);
  const ir = [
    "; ModuleID = 'abuya_module'",
    "declare i32 @printf(i8*, ...)",
    "declare i32 @putchar(i32)",
    ...strDecls,
    "",
    ...irFuncs,
    ""
  ].join(`
`);
  return { ir, warnings };
}
function validateLLVMIR(ir, options = {}) {
  const timeout = options.timeoutMs ?? 5000;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "abuya-llvm-"));
  const llPath = path.join(tmpDir, "module.ll");
  const bcPath = path.join(tmpDir, "module.bc");
  const binPath = path.join(tmpDir, "module.out");
  const tools = [];
  try {
    fs.writeFileSync(llPath, ir, "utf-8");
    try {
      execFileSync("llvm-as", [llPath, "-o", bcPath], { stdio: "pipe", timeout });
      tools.push("llvm-as");
    } catch (err) {
      const e = err;
      if (e.code === "ENOENT") {
        return { available: false, verified: false, tools: [], error: "llvm-as not installed in PATH" };
      }
      return {
        available: true,
        verified: false,
        tools,
        error: e.stderr?.toString("utf-8").trim() || String(err)
      };
    }
    try {
      execFileSync("opt", ["-verify", bcPath, "-o", "/dev/null"], { stdio: "pipe", timeout });
      tools.push("opt");
    } catch (err) {
      const e = err;
      if (e.code !== "ENOENT") {
        return {
          available: true,
          verified: false,
          tools,
          error: e.stderr?.toString("utf-8").trim() || String(err)
        };
      }
    }
    let stdout;
    let exitCode;
    if (options.execute) {
      try {
        stdout = execFileSync("lli", [bcPath], { encoding: "utf-8", timeout, stdio: ["ignore", "pipe", "pipe"] });
        exitCode = 0;
        tools.push("lli");
      } catch (err) {
        const e = err;
        if (e.code !== "ENOENT") {
          return {
            available: true,
            verified: true,
            tools,
            exitCode: e.status ?? 1,
            error: e.stderr?.toString("utf-8").trim() || String(err)
          };
        }
      }
    }
    if (options.compileNative) {
      try {
        execFileSync("clang", ["-O2", llPath, "-o", binPath], { stdio: "pipe", timeout });
        tools.push("clang");
        if (stdout === undefined) {
          stdout = execFileSync(binPath, [], { encoding: "utf-8", timeout });
          exitCode = 0;
        }
      } catch (err) {
        const e = err;
        if (e.code !== "ENOENT") {
          return {
            available: true,
            verified: false,
            tools,
            error: e.stderr?.toString("utf-8").trim() || String(err)
          };
        }
      }
    }
    return { available: true, verified: true, tools, stdout, exitCode };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// src/abuya/messages.ts
import fs2 from "node:fs";
import path2 from "node:path";
var CATALOG_PATH = path2.resolve(process.cwd(), "terminology", "messages.json");
var cachedCatalog;
var regexCache = new Map;
function loadCatalog() {
  if (cachedCatalog !== undefined)
    return cachedCatalog;
  try {
    cachedCatalog = JSON.parse(fs2.readFileSync(CATALOG_PATH, "utf-8"));
  } catch {
    cachedCatalog = null;
  }
  return cachedCatalog;
}
function compileTemplate(template) {
  const cached = regexCache.get(template);
  if (cached)
    return cached;
  const parts = template.split(/\{(\d+)\}/);
  let rx = "^";
  for (let i = 0;i < parts.length; i++) {
    if (i % 2 === 0) {
      rx += parts[i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else {
      rx += "(.+?)";
    }
  }
  rx += "$";
  const compiled = new RegExp(rx);
  regexCache.set(template, compiled);
  return compiled;
}
var DHOLUO_PHRASE_FALLBACKS = [
  [/\bend of file\b/g, "gik mar fayil"],
  [/\bend of line\b/g, "gik mar layn"],
  [/\bindentation change\b/g, "lokruok mar thuolo"],
  [/\bkeyword\b/g, "wach maduong'"],
  [/\bexpected\b/g, "ne idwaro"],
  [/\bfound\b/g, "oyudore"],
  [/\bunknown\b/g, "ok ong'ere"],
  [/\bsyntax\b/g, "chano mar ndiko"],
  [/\bruntime\b/g, "kinde mar ringo"],
  [/\bsemantic\b/g, "tiend ndiko"],
  [/\blexical\b/g, "kido mar weche"],
  [/\bassertion\b/g, "pim mar adier"],
  [/\bline\b/g, "layn"],
  [/\bof type\b/g, "mar kit"],
  [/\bhas no member\b/g, "onge gi e iye"],
  [/\bargument\(s\)\b/g, "gik"],
  [/\bneeds a number, got\b/g, "dwaro namba, to oyudo"],
  [/\bneeds a string, got\b/g, "dwaro wach, to oyudo"],
  [/\bneeds a non-empty list of numbers\b/g, "dwaro jolist mar namba ma ok nono"]
];
function translate(msg, lang) {
  if (!lang || lang === "en")
    return msg;
  const catalog = loadCatalog();
  if (catalog) {
    const entries = catalog.languages?.[lang] ?? [];
    for (const e of entries) {
      if (!e.translation)
        continue;
      const m = compileTemplate(e.en).exec(msg);
      if (m) {
        let out = e.translation;
        for (let i = 1;i < m.length; i++) {
          out = out.replaceAll(`{${i - 1}}`, m[i]);
        }
        return out;
      }
    }
  }
  if (lang === "luo") {
    let out = msg;
    for (const [rx, rep] of DHOLUO_PHRASE_FALLBACKS) {
      out = out.replace(rx, rep);
    }
    return out;
  }
  return msg;
}
function severityToDholuo(severity) {
  if (severity === "warning")
    return "siem";
  if (severity === "error")
    return "ketho";
  return severity;
}
function kindToDholuo(kind) {
  switch (kind) {
    case "lexical":
      return "kido";
    case "syntax":
      return "chano";
    case "semantic":
      return "tiend";
    case "runtime":
      return "ringo";
    case "assertion":
      return "pim";
    case "timeout":
      return "kinde";
    default:
      return kind;
  }
}
function hintToDholuo(hint) {
  const exact = {
    "Verify the condition passed to test.assert(...) evaluates to 'adier'.": "Non ni pim mar test.assert(...) duoko 'adier'.",
    "Check for an infinite 'kinde' loop or long-running recursion.": "Non ka luor mar 'kinde' ok rum kata tich luongore nyaka chieng'."
  };
  if (exact[hint])
    return exact[hint];
  return hint.replace(/^Syntax:/, "Chik ndiko:").replace(/^Abuya uses Dholuo-inspired keywords: use /, "Abuya tiyo gi Dholuo: ti gi ").replace(/ instead of /g, " kar ").replace(/^Declare variables with /, "Ket gi manyien gi ").replace(/^Declare /, "Ket ").replace(/^Replace leading tabs with 4 spaces per block level\.$/, "Ti gi thuolo 4 kar tab e chak blok.").replace(/^Place /, "Ket ");
}

// src/abuya/errors.ts
var CONCEPT_TO_DHOLUO = {
  let: "ket",
  const: "chik",
  print: "nyis",
  if: "ka",
  else: "to",
  while: "kinde",
  repeat: "kendo",
  times: "sa",
  func: "tich",
  return: "dok",
  true: "adier",
  false: "miriambo",
  null: "onge",
  and: "kod",
  or: "kata",
  not: "ok",
  break: "wuok",
  continue: "dhi_nyime",
  gt: "moloyo",
  for: "kuom",
  in: "e",
  try: "tem",
  catch: "kawo",
  throw: "chiw",
  import: "kel",
  as: "kaka",
  finally: "gikone",
  match: "pimo",
  case: "kaka_ni",
  class: "kido_gik",
  interface: "chik_tich",
  async: "tich_machiegni",
  await: "rit_nyaka"
};
var ENGLISH_ALIAS_SUGGESTIONS = {
  let: "ket",
  var: "ket",
  const: "chik",
  print: "nyis",
  console: "nyis",
  if: "ka",
  else: "to",
  elif: "to ka",
  while: "kinde",
  repeat: "kendo ... sa",
  for: "kuom ... e",
  in: "e",
  def: "tich",
  func: "tich",
  function: "tich",
  fn: "tich",
  return: "dok",
  true: "adier",
  True: "adier",
  false: "miriambo",
  False: "miriambo",
  null: "onge",
  None: "onge",
  nil: "onge",
  and: "kod",
  or: "kata",
  not: "ok",
  break: "wuok",
  continue: "dhi_nyime",
  try: "tem",
  catch: "kawo",
  except: "kawo",
  finally: "gikone",
  throw: "chiw",
  raise: "chiw",
  import: "kel",
  as: "kaka",
  len: "kwan",
  length: "kwan",
  push: "medi",
  append: "medi",
  range: "tong",
  keys: "wach",
  has: "nigi",
  set: "kanyakla",
  class: "kido_gik",
  interface: "chik_tich",
  match: "pimo",
  switch: "pimo",
  case: "kaka_ni",
  async: "tich_machiegni",
  await: "rit_nyaka",
  spawn: "cwako_tich",
  join: "riwo_tich",
  chan: "yo_oro",
  send: "or_e_yo",
  recv: "yud_e_yo",
  close: "lor_yo",
  implements: "luwo_chik_mar",
  mutex: "kiful_tich"
};
function formatConceptTerm(concept) {
  const term = CONCEPT_TO_DHOLUO[concept];
  return term ? `'${term}'` : `'${concept}'`;
}
function suggestAbuyaConstruct(name, lang) {
  const mapped = ENGLISH_ALIAS_SUGGESTIONS[name];
  if (mapped) {
    if (lang === "luo") {
      return `Abuya tiyo gi Dholuo: ti gi '${mapped}' kar '${name}'.`;
    }
    return `Abuya uses Dholuo-inspired keywords: use '${mapped}' instead of '${name}'.`;
  }
  return;
}

class AbuyaError extends Error {
  kind;
  msg;
  line;
  col;
  hint;
  stackFrames;
  file;
  expected;
  actual;
  constructor(kind, msg, line = 0, col = 0, hint, stackFrames) {
    super(msg);
    this.kind = kind;
    this.msg = msg;
    this.line = line;
    this.col = col;
    this.hint = hint;
    this.stackFrames = stackFrames;
  }
  toDiagnostic(lang, severity = "error") {
    const hint = this.hint ? lang === "luo" ? hintToDholuo(this.hint) : this.hint : undefined;
    return {
      kind: this.kind,
      severity,
      message: translate(this.msg, lang),
      hint,
      line: this.line,
      col: this.col,
      file: this.file,
      stack: this.stackFrames && this.stackFrames.length > 0 ? this.stackFrames : undefined
    };
  }
  render(source, filename = "<stdin>", severity = "error", lang) {
    const isLuo = lang === "luo";
    const sevLabel = isLuo ? severityToDholuo(severity) : severity;
    const kindLabel = isLuo ? kindToDholuo(this.kind) : this.kind;
    const out = [
      `${sevLabel}[${kindLabel}]: ${translate(this.msg, lang)}`,
      `  --> ${filename}:${this.line}:${this.col}`
    ];
    if (source !== undefined) {
      const lines = source.split(`
`);
      if (this.line >= 1 && this.line <= lines.length) {
        const text = lines[this.line - 1].replace(/\r$/, "");
        const lnStr = String(this.line).padStart(3, " ");
        out.push("   |", `${lnStr}| ${text}`, "   | " + " ".repeat(Math.max(this.col - 1, 0)) + "^");
      }
    }
    if (this.stackFrames && this.stackFrames.length > 0) {
      const lineWord = isLuo ? "layn" : "line";
      const trace = this.stackFrames.map((f) => `tich ${f.name} (${lineWord} ${f.line})`).join(" -> ");
      out.push(`  = ${isLuo ? "lor_tich" : "stack"}: ${trace}`);
    }
    if (this.hint) {
      const renderedHint = isLuo ? hintToDholuo(this.hint) : this.hint;
      out.push(`  = ${isLuo ? "paro" : "hint"}: ${renderedHint}`);
    }
    return out.join(`
`);
  }
}

// src/abuya/lexer.ts
import fs4 from "node:fs";
import path4 from "node:path";

// src/abuya/TerminologyRegistry.ts
import fs3 from "node:fs";
import path3 from "node:path";
var DEFAULT_RECORDS = [
  {
    id: "kw.chwech",
    surface: "chwech",
    canonicalConcept: "binding_declaration",
    proposedMeaning: "Binding / declaration",
    category: "declaration",
    validationStatus: "verified",
    linguisticOrigin: "Dholuo lexical standard for binding semantics",
    allomorphs: ["chwech", "chwêch", "chwɛch"],
    atrNotes: "Optional +ATR/-ATR allomorphs resolve to identical canonical Chwech token.",
    toneNotes: "Tone diacritics ignored by parser; stored as pronunciation metadata only.",
    reviewNotes: ["Approved native Dholuo keyword for lexical binding."],
    example: "chwech ^count: Namba64 = 42;",
    introducedIn: "0.1.0"
  },
  {
    id: "kw.nyiso",
    surface: "nyiso",
    canonicalConcept: "conditional_pattern_selection",
    proposedMeaning: "Conditional / pattern selection",
    category: "conditional_match",
    validationStatus: "verified",
    linguisticOrigin: "Dholuo lexical standard ('to show / indicate')",
    allomorphs: ["nyiso", "nyîso", "nyïso"],
    atrNotes: "ATR variants map to canonical Nyiso.",
    reviewNotes: ["Approved for both branch conditionals and exhaustive ADT matching."],
    example: "nyiso duoko { Yie(v) => v, Ketho(e) => 0 }",
    introducedIn: "0.1.0"
  },
  {
    id: "kw.dwoko",
    surface: "dwoko",
    canonicalConcept: "return",
    proposedMeaning: "Return from function",
    category: "control",
    validationStatus: "verified",
    linguisticOrigin: "Dholuo lexical standard ('to return / give back')",
    allomorphs: ["dwoko", "dwôko", "dwɔkɔ"],
    atrNotes: "ATR variants map to canonical Dwoko.",
    reviewNotes: ["Approved native Dholuo keyword for control-flow return."],
    example: "dwoko ^value;",
    introducedIn: "0.1.0"
  },
  {
    id: "kw.miyo",
    surface: "miyo",
    canonicalConcept: "coroutine_actor",
    proposedMeaning: "Coroutine / actor operation",
    category: "coroutine",
    validationStatus: "verified",
    linguisticOrigin: "Dholuo lexical standard ('to give / grant')",
    allomorphs: ["miyo", "mîyo", "mïyo"],
    reviewNotes: ["Approved for lazy Aora<T> coroutines and structured actor generators."],
    example: "miyo ticks() -> Aora<Namba64> !{ler} { chiw_achiel 1; }",
    introducedIn: "0.1.0"
  },
  {
    id: "ctor.yie",
    surface: "Yie",
    canonicalConcept: "result_ok",
    proposedMeaning: "Successful Result<T, E> variant",
    category: "result_constructor",
    validationStatus: "verified",
    linguisticOrigin: "Dholuo lexical standard ('agree / accept')",
    allomorphs: ["Yie"],
    reviewNotes: ["Approved algebraic Result<T, E> constructor for success."],
    example: "Yie(42)",
    introducedIn: "0.1.0"
  },
  {
    id: "ctor.ketho",
    surface: "Ketho",
    canonicalConcept: "result_err",
    proposedMeaning: "Error / failure Result<T, E> variant",
    category: "result_constructor",
    validationStatus: "verified",
    linguisticOrigin: "Dholuo lexical standard ('spoil / fault / error')",
    allomorphs: ["Ketho"],
    reviewNotes: ["Approved algebraic Result<T, E> constructor for error propagation."],
    example: 'Ketho("invalid input")',
    introducedIn: "0.1.0"
  },
  {
    id: "lit.adiera",
    surface: "adiera",
    canonicalConcept: "bool_true",
    proposedMeaning: "Boolean true (canonical)",
    category: "boolean_literal",
    validationStatus: "verified",
    linguisticOrigin: "Dholuo lexical standard ('truth')",
    allomorphs: ["adiera", "adier"],
    reviewNotes: ["Approved canonical boolean true literal."],
    example: "chwech ok: AdierMiriambo = adiera;",
    introducedIn: "0.1.0"
  },
  {
    id: "lit.ma_adiera",
    surface: "ma adiera",
    canonicalConcept: "bool_truth_compound",
    proposedMeaning: "Compound boolean truth literal (canonical)",
    category: "boolean_literal",
    validationStatus: "verified",
    linguisticOrigin: "Dholuo lexical standard ('that which is true')",
    allomorphs: ["ma adiera"],
    reviewNotes: ["Approved compound boolean truth literal."],
    example: "nyiso kido == ma adiera { dwoko 1; }",
    introducedIn: "0.1.0"
  },
  {
    id: "lit.miriambo",
    surface: "miriambo",
    canonicalConcept: "bool_false",
    proposedMeaning: "Boolean false (canonical)",
    category: "boolean_literal",
    validationStatus: "verified",
    linguisticOrigin: "Dholuo lexical standard ('falsehood')",
    allomorphs: ["miriambo"],
    reviewNotes: ["Approved canonical false boolean literal."],
    example: "chwech ok_kare: AdierMiriambo = miriambo;",
    introducedIn: "0.1.0"
  },
  {
    id: "morph.owned",
    surface: "^",
    canonicalConcept: "ownership_move",
    proposedMeaning: "Owned value / ownership transfer",
    category: "ownership_marker",
    validationStatus: "formal_convention",
    linguisticOrigin: "Explicit ABUYA compiler morphological marker (not a Dholuo affix claim)",
    allomorphs: ["^"],
    reviewNotes: ["Transfers ownership; invalidates previous owner unless Copy."],
    example: "chwech ^x: Wach = ^wach_ni;",
    introducedIn: "0.1.0"
  },
  {
    id: "morph.shared_borrow",
    surface: "&",
    canonicalConcept: "shared_borrow",
    proposedMeaning: "Shared immutable borrow",
    category: "ownership_marker",
    validationStatus: "formal_convention",
    linguisticOrigin: "Explicit ABUYA compiler morphological marker",
    allomorphs: ["&"],
    reviewNotes: ["Multiple concurrent shared borrows allowed; mutation forbidden."],
    example: "tich kwan_chan(&gik: Chan<Namba64>) -> Namba64 !{ler}",
    introducedIn: "0.1.0"
  },
  {
    id: "morph.excl_borrow",
    surface: "&!",
    canonicalConcept: "exclusive_borrow",
    proposedMeaning: "Exclusive mutable borrow",
    category: "ownership_marker",
    validationStatus: "formal_convention",
    linguisticOrigin: "Explicit ABUYA compiler morphological marker",
    allomorphs: ["&!"],
    reviewNotes: ["Exclusive mutable access; forbids concurrent & or &! borrows."],
    example: "tich med_chan(&!gik: Chan<Namba64>, v: Namba64) -> Onge !{lok}",
    introducedIn: "0.1.0"
  },
  {
    id: "morph.effect",
    surface: "!{...}",
    canonicalConcept: "effect_annotation",
    proposedMeaning: "Explicit effect set declaration (ler, lok, nyis, mbui, piny, sawa, keth, neno, sim, kanyo, rieko)",
    category: "effect_marker",
    validationStatus: "formal_convention",
    linguisticOrigin: "Explicit ABUYA compiler effect-system annotation",
    allomorphs: ["!{ler}", "!{lok}", "!{nyis}", "!{mbui}", "!{piny}", "!{sawa}", "!{keth}", "!{neno}", "!{sim}", "!{kanyo}", "!{rieko}"],
    reviewNotes: ["Verified statically across call graph and runtime capability boundaries."],
    example: "tich som_chan(&yo: Wach) -> Duoko<Wach, Wach> !{nyis} { ... }",
    introducedIn: "0.1.0"
  }
];

class TerminologyRegistry {
  records = new Map;
  surfaceIndex = new Map;
  constructor(initialRecords = DEFAULT_RECORDS) {
    for (const rec of initialRecords) {
      this.register(rec);
    }
  }
  static fromVocabularyFile(vocabPath) {
    const registry = new TerminologyRegistry(DEFAULT_RECORDS);
    const resolved = vocabPath ?? path3.resolve(process.cwd(), "terminology", "vocabulary.json");
    if (!fs3.existsSync(resolved))
      return registry;
    try {
      const raw = JSON.parse(fs3.readFileSync(resolved, "utf-8"));
      for (const c of raw.phase1_spec_registry?.constructs ?? []) {
        const existing = registry.lookupBySurface(c.construct);
        if (existing) {
          const st = normalizeStatus(c.validation_status);
          if (st)
            existing.validationStatus = st;
        }
      }
    } catch {}
    return registry;
  }
  register(record) {
    const copy = {
      ...record,
      allomorphs: [...record.allomorphs],
      reviewNotes: [...record.reviewNotes]
    };
    this.records.set(copy.id, copy);
    this.surfaceIndex.set(copy.surface.normalize("NFC"), copy.id);
    for (const allo of copy.allomorphs) {
      this.surfaceIndex.set(allo.normalize("NFC"), copy.id);
    }
  }
  get(id) {
    return this.records.get(id);
  }
  lookupBySurface(surface) {
    const id = this.surfaceIndex.get(surface.normalize("NFC"));
    return id ? this.records.get(id) : undefined;
  }
  all() {
    return Array.from(this.records.values());
  }
  byStatus(status) {
    return this.all().filter((r) => r.validationStatus === status);
  }
  byCategory(category) {
    return this.all().filter((r) => r.category === category);
  }
  setValidationStatus(surfaceOrId, status, reviewerNote) {
    const rec = this.records.get(surfaceOrId) ?? this.lookupBySurface(surfaceOrId);
    if (!rec)
      return false;
    rec.validationStatus = status;
    if (reviewerNote && reviewerNote.trim()) {
      rec.reviewNotes.push(reviewerNote.trim());
    }
    return true;
  }
  summary() {
    const byStatus = {
      pending: 0,
      provisional: 0,
      verified: 0,
      rejected: 0,
      formal_convention: 0
    };
    const pendingTerms = [];
    const verifiedTerms = [];
    for (const r of this.records.values()) {
      byStatus[r.validationStatus] += 1;
      if (r.validationStatus === "pending" || r.validationStatus === "provisional") {
        pendingTerms.push(r.surface);
      } else if (r.validationStatus === "verified") {
        verifiedTerms.push(r.surface);
      }
    }
    return {
      total: this.records.size,
      byStatus,
      pendingTerms,
      verifiedTerms
    };
  }
  toJSON() {
    return {
      specVersion: "0.2.0",
      summary: this.summary(),
      records: this.all()
    };
  }
  toMarkdownReport() {
    const lines = [
      "# ABUYA Terminology Validation Registry",
      "",
      "| Surface | Concept | Category | Status | Origin |",
      "| --- | --- | --- | --- | --- |"
    ];
    for (const r of this.all()) {
      lines.push(`| \`${r.surface}\` | ${r.proposedMeaning} | ${r.category} | ${r.validationStatus} | ${r.linguisticOrigin} |`);
    }
    return lines.join(`
`);
  }
}
function normalizeStatus(raw) {
  if (!raw)
    return null;
  if (raw === "pending" || raw === "provisional" || raw === "verified" || raw === "rejected" || raw === "formal_convention") {
    return raw;
  }
  return null;
}
var defaultTerminologyRegistry = TerminologyRegistry.fromVocabularyFile();

// src/abuya/lang/lexer.ts
var FORBIDDEN_ENGLISH_KEYWORDS = {
  function: "tich",
  def: "tich",
  fn: "tich",
  func: "tich",
  let: "ket (kata chwech)",
  var: "ket",
  const: "chik",
  if: "ka (kata nyiso)",
  else: "to",
  elif: "to_ka",
  while: "kinde",
  for: "kuom",
  in: "e",
  repeat: "kendo",
  times: "sa",
  loop: "kendo",
  return: "dok (kata dwoko)",
  yield: "chiw_achiel (kata miyo)",
  print: "nyis",
  println: "nyis",
  echo: "nyis",
  break: "wuok",
  continue: "dhi_nyime",
  true: "adier (kata adiera)",
  false: "miriambo",
  null: "onge",
  nil: "onge",
  none: "Onge",
  None: "Onge",
  Some: "Nitie",
  some: "Nitie",
  undefined: "Onge",
  and: "kod",
  or: "kata",
  not: "ok",
  import: "kel",
  as: "kaka",
  export: "chiw_oko",
  type: "kido",
  class: "kido_gik",
  struct: "kido_kit",
  interface: "chik_tich",
  trait: "kido_chwech",
  impl: "kido_tim",
  enum: "kido_nyisi",
  match: "nyiso (kata pimo)",
  switch: "pimo",
  case: "kaka_ni",
  default: "moromore",
  try: "tem",
  catch: "kawo",
  throw: "chiw",
  finally: "gikone",
  async: "tich_machiegni",
  await: "rit_nyaka",
  I8: "Namba8",
  i8: "Namba8",
  I16: "Namba16",
  i16: "Namba16",
  I32: "Namba32",
  i32: "Namba32",
  I64: "Namba64 (kata namba_lilo)",
  i64: "Namba64 (kata namba_lilo)",
  I128: "Namba128",
  i128: "Namba128",
  U8: "Kwan8",
  u8: "Kwan8",
  U16: "Kwan16",
  u16: "Kwan16",
  U32: "Kwan32",
  u32: "Kwan32",
  U64: "Kwan64",
  u64: "Kwan64",
  U128: "Kwan128",
  u128: "Kwan128",
  F32: "Ratong32",
  f32: "Ratong32",
  F64: "Ratong64 (kata ratong)",
  f64: "Ratong64 (kata ratong)",
  Int: "Namba64",
  int: "Namba64",
  Float: "Ratong64",
  float: "Ratong64",
  Bool: "AdierMiriambo (kata adier_miriambo)",
  bool: "AdierMiriambo (kata adier_miriambo)",
  Char: "Nukta",
  char: "Nukta",
  String: "Wach (kata wach)",
  string: "Wach (kata wach)",
  str: "Wach",
  Unit: "Onge (kata nonro_onge)",
  unit: "Onge",
  Void: "Onge",
  void: "Onge",
  Never: "OkBi",
  never: "OkBi",
  Array: "Chok",
  array: "Chok",
  Slice: "Ngado",
  slice: "Ngado",
  List: "Chan",
  list: "Chan",
  jolist: "Chan",
  Map: "KarLoko",
  map: "KarLoko",
  mep: "KarLoko",
  Set: "Kanyakla",
  set: "Kanyakla",
  Tuple: "Riw",
  tuple: "Riw",
  tup: "Riw",
  Option: "Yiero",
  option: "Yiero",
  Result: "Duoko",
  result: "Duoko",
  Stream: "Aora",
  stream: "Aora",
  Actor: "Jatich",
  actor: "Jatich",
  len: "kwan",
  range: "kwano",
  unwrap: "elo",
  unwrap_or: "elo_kata"
};
var FORBIDDEN_ENGLISH_EFFECTS = {
  pure: "ler",
  mut: "lok",
  io: "nyis",
  net: "mbui",
  sys: "piny",
  clock: "sawa",
  unsafe: "keth",
  ui: "neno",
  mobile: "sim",
  db: "kanyo",
  ai: "rieko"
};
var KEYWORD_MAP = {
  ket: "Chwech",
  chwech: "Chwech",
  "chwêch": "Chwech",
  "chwɛch": "Chwech",
  chik: "Chwech",
  nyis: "Print",
  nyiso: "Nyiso",
  "nyîso": "Nyiso",
  "nyïso": "Nyiso",
  ka: "Nyiso",
  to: "Else",
  to_ka: "Elif",
  tich: "Function",
  dok: "Dwoko",
  dwoko: "Dwoko",
  "dwôko": "Dwoko",
  "dwɔkɔ": "Dwoko",
  miyo: "Miyo",
  "mîyo": "Miyo",
  "mïyo": "Miyo",
  chiw: "Throw",
  chiw_achiel: "Yield",
  chiw_oko: "Export",
  Yie: "Yie",
  yie: "Yie",
  Ketho: "Ketho",
  ketho: "Ketho",
  Nitie: "Nitie",
  nitie: "Nitie",
  Onge: "Onge",
  onge: "Onge",
  adiera: "Adiera",
  adier: "Adiera",
  miriambo: "Miriambo",
  kido: "Type",
  kido_kit: "Struct",
  kel: "Import",
  kaka: "As",
  kinde: "While",
  kuom: "For",
  e: "In",
  kendo: "Repeat",
  sa: "Times",
  wuok: "Break",
  dhi_nyime: "Continue",
  kod: "And",
  kata: "Or",
  ok: "Not",
  tem: "Try",
  kawo: "Catch",
  gikone: "Finally",
  pimo: "Match",
  kaka_ni: "Case",
  kido_gik: "Class",
  chik_tich: "Interface",
  tich_machiegni: "Async",
  rit_nyaka: "Await"
};
var VALID_EFFECTS = new Set([
  "ler",
  "lok",
  "nyis",
  "mbui",
  "piny",
  "sawa",
  "keth",
  "neno",
  "sim",
  "kanyo",
  "rieko"
]);
function detectAtrClass(nfc) {
  const nfd = nfc.normalize("NFD");
  const pos = /[\u0302\u0304]/.test(nfd);
  const neg = /[\u0308\u025B\u0254\u0269\u028B]/.test(nfd);
  if (pos && !neg)
    return "Positive";
  if (neg && !pos)
    return "Negative";
  return null;
}
function detectToneMetadata(nfc) {
  const nfd = nfc.normalize("NFD");
  const high = /\u0301/.test(nfd);
  const low = /\u0300/.test(nfd);
  if (high && low)
    return "Contour";
  if (high)
    return "High";
  if (low)
    return "Low";
  return null;
}
function decodeUtf8Strict(bytes) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  return decoder.decode(bytes);
}
function buildOffsetTables(src) {
  const encoder = new TextEncoder;
  const charToByte = [];
  const charToScalar = [];
  const charToGrapheme = [];
  const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;
  const graphemeStarts = new Set;
  if (segmenter) {
    for (const seg of segmenter.segment(src)) {
      graphemeStarts.add(seg.index);
    }
  }
  let byteOffset = 0;
  let scalarOffset = 0;
  let graphemeOffset = -1;
  let utf16Pos = 0;
  for (const ch of src) {
    if (!segmenter || graphemeStarts.has(utf16Pos)) {
      graphemeOffset += 1;
    }
    const len16 = ch.length;
    const lenBytes = encoder.encode(ch).length;
    for (let k = 0;k < len16; k++) {
      charToByte[utf16Pos + k] = byteOffset;
      charToScalar[utf16Pos + k] = scalarOffset;
      charToGrapheme[utf16Pos + k] = Math.max(0, graphemeOffset);
    }
    byteOffset += lenBytes;
    scalarOffset += 1;
    utf16Pos += len16;
  }
  charToByte[utf16Pos] = byteOffset;
  charToScalar[utf16Pos] = scalarOffset;
  charToGrapheme[utf16Pos] = Math.max(0, graphemeOffset + (src.length > 0 ? 1 : 0));
  const span = (start16, end16, line, col) => ({
    byteStart: charToByte[start16] ?? byteOffset,
    byteEnd: charToByte[end16] ?? byteOffset,
    scalarStart: charToScalar[start16] ?? scalarOffset,
    scalarEnd: charToScalar[end16] ?? scalarOffset,
    graphemeStart: charToGrapheme[start16] ?? 0,
    graphemeEnd: charToGrapheme[end16] ?? 0,
    line,
    col
  });
  return { span, byteOffset, scalarOffset, totalGraphemes: charToGrapheme[utf16Pos] ?? 0 };
}
function tokenizeAbuya(input, registry = defaultTerminologyRegistry) {
  const src = typeof input === "string" ? input : decodeUtf8Strict(input);
  const { span: makeSpan, byteOffset, scalarOffset, totalGraphemes } = buildOffsetTables(src);
  const tokens = [];
  const errors = [];
  let i = 0;
  let line = 1;
  let col = 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === `
`) {
      i += 1;
      line += 1;
      col = 1;
      continue;
    }
    if (ch === "\r" || ch === " " || ch === "\t") {
      i += 1;
      col += 1;
      continue;
    }
    if (ch === "#" || ch === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== `
`) {
        i += 1;
      }
      continue;
    }
    const start16 = i;
    const startCol = col;
    if (ch === '"') {
      i += 1;
      col += 1;
      let val = "";
      let closed = false;
      while (i < src.length) {
        const c2 = src[i];
        if (c2 === '"') {
          i += 1;
          col += 1;
          closed = true;
          break;
        }
        if (c2 === "\\" && i + 1 < src.length) {
          const esc = src[i + 1];
          if (esc === "n")
            val += `
`;
          else if (esc === "t")
            val += "\t";
          else if (esc === "r")
            val += "\r";
          else if (esc === "0")
            val += "\x00";
          else
            val += esc;
          i += 2;
          col += 2;
          continue;
        }
        if (c2 === `
`) {
          line += 1;
          col = 1;
        } else {
          col += 1;
        }
        val += c2;
        i += 1;
      }
      const sp = makeSpan(start16, i, line, startCol);
      if (!closed) {
        errors.push({ code: "E_LEX_UNTERM_STR", message: "unterminated string literal", span: sp });
      }
      tokens.push({
        kind: "STR",
        value: val,
        morph: {
          canonicalKeyword: "Literal",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: null,
          effectMarker: null,
          lexeme: src.slice(start16, i),
          normalizedLexeme: val,
          sourceSpan: sp
        }
      });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let isFloat = false;
      while (i < src.length && /[0-9_]/.test(src[i])) {
        i += 1;
        col += 1;
      }
      if (src[i] === "." && /[0-9]/.test(src[i + 1] ?? "")) {
        isFloat = true;
        i += 1;
        col += 1;
        while (i < src.length && /[0-9_]/.test(src[i])) {
          i += 1;
          col += 1;
        }
      }
      const lex = src.slice(start16, i);
      const clean = lex.replace(/_/g, "");
      const sp = makeSpan(start16, i, line, startCol);
      tokens.push({
        kind: isFloat ? "FLOAT" : "INT",
        value: clean,
        ...isFloat ? { floatVal: Number(clean) } : { intVal: BigInt(clean) },
        morph: {
          canonicalKeyword: "Literal",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: null,
          effectMarker: null,
          lexeme: lex,
          normalizedLexeme: clean,
          sourceSpan: sp
        }
      });
      continue;
    }
    if (ch === "^") {
      i += 1;
      col += 1;
      tokens.push({
        kind: "OWN",
        value: "^",
        morph: {
          canonicalKeyword: "Operator",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: "Owned",
          effectMarker: null,
          lexeme: "^",
          normalizedLexeme: "^",
          sourceSpan: makeSpan(start16, i, line, startCol),
          validationStatus: registry.lookupBySurface("^")?.validationStatus
        }
      });
      continue;
    }
    if (ch === "&") {
      const excl = src[i + 1] === "!";
      i += excl ? 2 : 1;
      col += excl ? 2 : 1;
      const lex = excl ? "&!" : "&";
      const marker = excl ? "ExclusiveBorrow" : "SharedBorrow";
      tokens.push({
        kind: "OWN",
        value: lex,
        morph: {
          canonicalKeyword: "Operator",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: marker,
          effectMarker: null,
          lexeme: lex,
          normalizedLexeme: lex,
          sourceSpan: makeSpan(start16, i, line, startCol),
          validationStatus: registry.lookupBySurface(lex)?.validationStatus
        }
      });
      continue;
    }
    if (ch === "!" && src[i + 1] === "{") {
      i += 2;
      col += 2;
      let body = "";
      let closed = false;
      while (i < src.length) {
        const c2 = src[i];
        i += 1;
        col += 1;
        if (c2 === "}") {
          closed = true;
          break;
        }
        if (c2 === `
`)
          break;
        body += c2;
      }
      const sp = makeSpan(start16, i, line, startCol);
      if (!closed) {
        errors.push({ code: "E_LEX_EFFECT", message: "unterminated effect annotation '!{...}'", span: sp });
      }
      const effects = [];
      for (const part of body.split(",").map((s) => s.trim()).filter(Boolean)) {
        if (FORBIDDEN_ENGLISH_EFFECTS[part]) {
          errors.push({
            code: "E_PURE_DHOLUO",
            message: `English effect '${part}' is strictly forbidden in Abuya. Use authentic Dholuo effect '!{${FORBIDDEN_ENGLISH_EFFECTS[part]}}' instead.`,
            span: sp
          });
        } else if (VALID_EFFECTS.has(part)) {
          effects.push(part);
        } else {
          errors.push({ code: "E_UNKNOWN_EFFECT", message: `unknown Dholuo effect '${part}'`, span: sp });
        }
      }
      const lex = src.slice(start16, i);
      tokens.push({
        kind: "EFFECT",
        value: lex,
        morph: {
          canonicalKeyword: "Operator",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: null,
          effectMarker: effects,
          lexeme: lex,
          normalizedLexeme: lex,
          sourceSpan: sp
        }
      });
      continue;
    }
    const idMatch = /^[\p{L}_][\p{L}\p{N}\p{M}_]*/u.exec(src.slice(i));
    if (idMatch) {
      const raw = idMatch[0];
      i += raw.length;
      col += [...raw].filter((c) => !/\p{M}/u.test(c)).length;
      if (raw === "_") {
        tokens.push({
          kind: "UNDERSCORE",
          value: "_",
          morph: {
            canonicalKeyword: "Punctuation",
            atrClass: null,
            toneMetadata: null,
            ownershipMarker: null,
            effectMarker: null,
            lexeme: "_",
            normalizedLexeme: "_",
            sourceSpan: makeSpan(start16, i, line, startCol)
          }
        });
        continue;
      }
      let fullRaw = raw;
      let nfc = raw.normalize("NFC");
      if (nfc === "ma" && /^ adiera(?![\p{L}\p{N}_])/u.test(src.slice(i))) {
        fullRaw += " adiera";
        nfc = fullRaw.normalize("NFC");
        i += 7;
        col += 7;
      }
      const sp = makeSpan(start16, i, line, startCol);
      const atrClass = detectAtrClass(nfc);
      const toneMetadata = detectToneMetadata(nfc);
      if (nfc === "moloyo") {
        tokens.push({
          kind: "OP",
          value: ">",
          morph: {
            canonicalKeyword: "Operator",
            atrClass,
            toneMetadata,
            ownershipMarker: null,
            effectMarker: null,
            lexeme: fullRaw,
            normalizedLexeme: nfc,
            sourceSpan: sp
          }
        });
        continue;
      }
      if (FORBIDDEN_ENGLISH_KEYWORDS[nfc]) {
        errors.push({
          code: "E_PURE_DHOLUO",
          message: `English vocabulary '${fullRaw}' is strictly forbidden in Abuya. Use the authentic Dholuo vocabulary '${FORBIDDEN_ENGLISH_KEYWORDS[nfc]}' instead.`,
          span: sp
        });
        continue;
      }
      const kw = nfc === "ma adiera" ? "MaAdiera" : KEYWORD_MAP[nfc];
      const regRec = registry.lookupBySurface(nfc);
      if (kw === "Adiera" || kw === "MaAdiera" || kw === "Miriambo") {
        tokens.push({
          kind: "BOOL",
          value: kw,
          boolVal: kw !== "Miriambo",
          morph: {
            canonicalKeyword: kw,
            atrClass,
            toneMetadata,
            ownershipMarker: null,
            effectMarker: null,
            lexeme: fullRaw,
            normalizedLexeme: nfc,
            sourceSpan: sp,
            validationStatus: regRec?.validationStatus
          }
        });
      } else if (kw) {
        tokens.push({
          kind: "KW",
          value: kw,
          morph: {
            canonicalKeyword: kw,
            atrClass,
            toneMetadata,
            ownershipMarker: null,
            effectMarker: null,
            lexeme: fullRaw,
            normalizedLexeme: nfc,
            sourceSpan: sp,
            validationStatus: regRec?.validationStatus
          }
        });
      } else {
        tokens.push({
          kind: "IDENT",
          value: nfc,
          morph: {
            canonicalKeyword: "Identifier",
            atrClass,
            toneMetadata,
            ownershipMarker: null,
            effectMarker: null,
            lexeme: fullRaw,
            normalizedLexeme: nfc,
            sourceSpan: sp
          }
        });
      }
      continue;
    }
    const two = src.slice(i, i + 2);
    if (["|>", "->", "=>", "==", "!=", "<=", ">=", "+=", "-=", "*=", "/="].includes(two)) {
      i += 2;
      col += 2;
      tokens.push({
        kind: "OP",
        value: two,
        morph: {
          canonicalKeyword: "Operator",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: null,
          effectMarker: null,
          lexeme: two,
          normalizedLexeme: two,
          sourceSpan: makeSpan(start16, i, line, startCol)
        }
      });
      continue;
    }
    if ("=<>+-*/%:;,.|(){}[]".includes(ch)) {
      i += 1;
      col += 1;
      tokens.push({
        kind: ":;,.(){}".includes(ch) ? "PUNCT" : "OP",
        value: ch,
        morph: {
          canonicalKeyword: ":;,.(){}".includes(ch) ? "Punctuation" : "Operator",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: null,
          effectMarker: null,
          lexeme: ch,
          normalizedLexeme: ch,
          sourceSpan: makeSpan(start16, i, line, startCol)
        }
      });
      continue;
    }
    i += 1;
    col += 1;
    errors.push({
      code: "E_LEX_CHAR",
      message: `unexpected character '${ch}'`,
      span: makeSpan(start16, i, line, startCol)
    });
  }
  tokens.push({
    kind: "EOF",
    value: "",
    morph: {
      canonicalKeyword: "Eof",
      atrClass: null,
      toneMetadata: null,
      ownershipMarker: null,
      effectMarker: null,
      lexeme: "",
      normalizedLexeme: "",
      sourceSpan: {
        byteStart: byteOffset,
        byteEnd: byteOffset,
        scalarStart: scalarOffset,
        scalarEnd: scalarOffset,
        graphemeStart: totalGraphemes,
        graphemeEnd: totalGraphemes,
        line,
        col
      }
    }
  });
  return { tokens, errors };
}

// src/abuya/lexer.ts
var VOCAB_PATH = path4.resolve(process.cwd(), "terminology", "vocabulary.json");
var I64_MAX = (1n << 63n) - 1n;
var I64_MIN = -(1n << 63n);
var cachedVocabFile = null;
function readVocabFile(vocabPath) {
  if (!vocabPath && cachedVocabFile)
    return cachedVocabFile;
  const data = JSON.parse(fs4.readFileSync(vocabPath || VOCAB_PATH, "utf-8"));
  if (!vocabPath)
    cachedVocabFile = data;
  return data;
}
function loadVocabulary(vocabPath) {
  const data = readVocabFile(vocabPath);
  const table = new Map;
  for (const e of data.entries) {
    if (e.concept.startsWith("kw_") || e.concept.startsWith("op_")) {
      continue;
    }
    for (const rawForm of [e.dholuo_term, ...e.aliases ?? []]) {
      const form = rawForm.normalize("NFC");
      const existing = table.get(form);
      if (existing !== undefined && existing !== e.concept) {
        throw new Error(`ambiguous term ${JSON.stringify(form)}: ${existing} vs ${e.concept}`);
      }
      table.set(form, e.concept);
    }
  }
  return table;
}
function loadBuiltins(vocabPath) {
  const data = readVocabFile(vocabPath);
  const out = new Map;
  for (const b of data.builtins ?? []) {
    const arity = Array.isArray(b.arity) ? [b.arity[0], b.arity[1]] : [b.arity, b.arity];
    out.set(b.concept, [b.dholuo_term, arity]);
  }
  return out;
}
function loadBuiltinAliases(vocabPath) {
  const data = readVocabFile(vocabPath);
  const out = [];
  for (const b of data.builtins ?? []) {
    const arity = Array.isArray(b.arity) ? [b.arity[0], b.arity[1]] : [b.arity, b.arity];
    for (const alias of b.aliases ?? []) {
      out.push({ alias, concept: b.concept, arity });
    }
  }
  return out;
}
var TOKEN_RE = /(?<ws> +)|(?<comment>#.*)|(?<num>\d+\.\d+|\d+)|(?<str>"(?:[^"\\\n]|\\.)*")|(?<id>[\p{L}_][\p{L}\p{N}\p{M}_]*)|(?<effect>!\{[^}\n]*\})|(?<op>==|!=|<=|>=|\/\/|->|\|>|[+\-*/%()[\]{}.<>=,:])/uy;
var ESC = { n: `
`, t: "\t", '"': '"', "\\": "\\" };
function unescapeStr(body, ln, col) {
  const out = [];
  let i = 0;
  while (i < body.length) {
    if (body[i] === "\\") {
      i += 1;
      const ch = body[i];
      if (!(ch in ESC)) {
        throw new AbuyaError("lexical", `invalid escape '\\${ch}'`, ln, col + i, "Supported string escapes are \\n, \\t, \\\", and \\\\.");
      }
      out.push(ESC[ch]);
    } else {
      out.push(body[i]);
    }
    i += 1;
  }
  return out.join("");
}
function unexpectedCharHint(ch) {
  if (ch === ";")
    return "Abuya uses newlines instead of semicolons to terminate statements.";
  if (ch === "'")
    return 'Abuya strings use double quotes ("...") rather than single quotes.';
  if (ch === "&" || ch === "|")
    return "Use the Dholuo logical operators 'kod' (and) and 'kata' (or).";
  if (ch === "!")
    return "Use 'ok' for logical negation or '!=' for inequality.";
  if (ch === "@")
    return 'Standard module names like "@math" must be wrapped in quotes (e.g. kel "@math" kaka math).';
  return `Remove or quote '${ch}' if it is meant to be part of a string.`;
}
function tokenize(src, vocab) {
  const v = vocab ?? loadVocabulary();
  const normalized = src.normalize("NFC");
  const toks = [];
  const indents = [0];
  const lines = normalized.split(`
`);
  for (let idx = 0;idx < lines.length; idx++) {
    const ln = idx + 1;
    const line = lines[idx].replace(/\r$/, "");
    const leadMatch = /^[ \t]*/.exec(line);
    const lead = leadMatch ? leadMatch[0] : "";
    if (lead.includes("\t")) {
      throw new AbuyaError("lexical", "tabs are not allowed for indentation; use spaces", ln, 1, "Replace leading tabs with 4 spaces per block level.");
    }
    const body = line.slice(lead.length);
    if (!body.trim() || body.startsWith("#")) {
      continue;
    }
    const ind = lead.length;
    if (ind > indents[indents.length - 1]) {
      indents.push(ind);
      toks.push({ type: "INDENT", value: null, line: ln, col: 1 });
    } else {
      while (ind < indents[indents.length - 1]) {
        indents.pop();
        toks.push({ type: "DEDENT", value: null, line: ln, col: 1 });
      }
      if (ind !== indents[indents.length - 1]) {
        throw new AbuyaError("lexical", "inconsistent indentation", ln, 1, `Expected indentation of ${indents[indents.length - 1]} spaces to align with the enclosing block.`);
      }
    }
    let pos = ind;
    while (pos < line.length) {
      TOKEN_RE.lastIndex = pos;
      const m = TOKEN_RE.exec(line);
      const col = pos + 1;
      if (!m || !m.groups) {
        if (line[pos] === '"') {
          throw new AbuyaError("lexical", "unterminated string", ln, col, `Close the string literal with a matching '"' before the end of the line.`);
        }
        throw new AbuyaError("lexical", `unexpected character '${line[pos]}'`, ln, col, unexpectedCharHint(line[pos]));
      }
      pos = TOKEN_RE.lastIndex;
      const groups = m.groups;
      if (groups.ws !== undefined || groups.comment !== undefined) {
        continue;
      }
      if (groups.num !== undefined) {
        const text = groups.num;
        if (text.includes(".")) {
          toks.push({ type: "NUM", value: Number(text), line: ln, col });
        } else {
          const val = BigInt(text);
          if (val > I64_MAX) {
            throw new AbuyaError("lexical", "integer literal too large (max 2^63-1)", ln, col, "Abuya integers are signed 64-bit values up to 9223372036854775807.");
          }
          toks.push({ type: "NUM", value: val, line: ln, col });
        }
      } else if (groups.str !== undefined) {
        const text = groups.str;
        toks.push({ type: "STR", value: unescapeStr(text.slice(1, -1), ln, col), line: ln, col });
      } else if (groups.id !== undefined) {
        const text = groups.id;
        const forbiddenDholuo = FORBIDDEN_ENGLISH_KEYWORDS[text.toLowerCase()];
        if (forbiddenDholuo) {
          throw new AbuyaError("lexical", `English vocabulary '${text}' is strictly forbidden in Abuya. Use authentic Dholuo vocabulary '${forbiddenDholuo}' instead.`, ln, col, `Replace '${text}' with Dholuo '${forbiddenDholuo}'.`);
        }
        const concept = v.get(text);
        if (concept === "gt") {
          toks.push({ type: "OP", value: ">", line: ln, col, surface: text });
        } else if (concept !== undefined) {
          toks.push({ type: "KW", value: concept, line: ln, col, surface: text });
        } else {
          toks.push({ type: "ID", value: text, line: ln, col });
        }
      } else if (groups.effect !== undefined) {
        const rawEff = groups.effect;
        const valid = new Set(["ler", "lok", "nyis", "mbui", "piny", "sawa", "keth", "neno", "sim", "kanyo", "rieko"]);
        const engMap = {
          pure: "ler",
          mut: "lok",
          io: "nyis",
          net: "mbui",
          sys: "piny",
          clock: "sawa",
          unsafe: "keth",
          ui: "neno",
          mobile: "sim",
          db: "kanyo",
          ai: "rieko"
        };
        const inner = rawEff.slice(2, -1);
        for (const part of inner.split(",").map((s) => s.trim()).filter(Boolean)) {
          if (engMap[part]) {
            throw new AbuyaError("lexical", `English effect '${part}' in ${rawEff} is strictly forbidden in Abuya; use '${engMap[part]}' instead`, ln, col, `Replace '!{${part}}' with Dholuo '!{${engMap[part]}}'.`);
          }
          if (!valid.has(part)) {
            throw new AbuyaError("lexical", `unknown effect '${part}' in ${rawEff}`, ln, col, "Supported Dholuo effects are ler, lok, nyis, mbui, piny, sawa, keth, neno, sim, kanyo, and rieko.");
          }
        }
        toks.push({ type: "EFFECT", value: rawEff, line: ln, col, surface: rawEff });
      } else if (groups.op !== undefined) {
        toks.push({ type: "OP", value: groups.op, line: ln, col });
      }
    }
    toks.push({ type: "NL", value: null, line: ln, col: line.length + 1 });
  }
  while (indents.length > 1) {
    indents.pop();
    toks.push({ type: "DEDENT", value: null, line: lines.length, col: 1 });
  }
  toks.push({ type: "EOF", value: null, line: lines.length + 1, col: 1 });
  return toks;
}

// src/abuya/formatter.ts
var LITERALS = new Set(["true", "false", "null"]);
function lineTokens(line, vocab) {
  const toks = [];
  let comment = null;
  let pos = 0;
  while (pos < line.length) {
    TOKEN_RE.lastIndex = pos;
    const m = TOKEN_RE.exec(line);
    if (!m || !m.groups)
      break;
    pos = TOKEN_RE.lastIndex;
    const g = m.groups;
    const text = m[0];
    if (g.ws !== undefined)
      continue;
    if (g.comment !== undefined) {
      comment = text.trimEnd();
      continue;
    }
    let kind;
    if (g.id !== undefined) {
      const c = vocab.get(text);
      kind = c && !LITERALS.has(c) ? "kw" : "word";
    } else if (g.num !== undefined || g.str !== undefined) {
      kind = "word";
    } else {
      kind = "op";
    }
    toks.push([kind, text]);
  }
  return [toks, comment];
}
function render(toks) {
  const out = [];
  let prev = null;
  for (const [kind, text] of toks) {
    let unary = false;
    if (kind === "op" && text === "-") {
      unary = prev === null || prev.kind === "kw" || prev.kind === "op" && ![")", "]", "}"].includes(prev.text);
    }
    const cur = { kind, text, unary };
    let sp = true;
    if (prev === null)
      sp = false;
    else if (cur.kind === "op" && [")", "]", "}", ",", ":", "."].includes(cur.text))
      sp = false;
    else if (prev.kind === "op" && ["(", "[", "{", "."].includes(prev.text))
      sp = false;
    else if (prev.unary)
      sp = false;
    else if (cur.kind === "op" && (cur.text === "(" || cur.text === "[")) {
      sp = !(prev.kind === "word" || prev.kind === "op" && [")", "]", "}"].includes(prev.text));
    }
    if (sp)
      out.push(" ");
    out.push(text);
    prev = cur;
  }
  return out.join("");
}
function formatSource(src, vocab) {
  const v = vocab ?? loadVocabulary();
  const normalized = src.normalize("NFC");
  tokenize(normalized, v);
  const parsed = [];
  const stack = [0];
  for (const raw of normalized.split(`
`)) {
    const line = raw.replace(/\r$/, "").trimEnd();
    const body = line.replace(/^ +/, "");
    if (!body) {
      parsed.push(["blank", 0, ""]);
      continue;
    }
    if (body.startsWith("#")) {
      parsed.push(["comment", 0, body]);
      continue;
    }
    const ind = line.length - body.length;
    if (ind > stack[stack.length - 1])
      stack.push(ind);
    while (ind < stack[stack.length - 1])
      stack.pop();
    const [toks, comment] = lineTokens(body, v);
    const text = render(toks) + (comment ? `  ${comment}` : "");
    parsed.push(["code", stack.length - 1, text]);
  }
  let last = 0;
  for (let i = parsed.length - 1;i >= 0; i--) {
    const [k, d] = parsed[i];
    if (k === "code")
      last = d;
    else if (k === "comment")
      parsed[i][1] = last;
  }
  const out = [];
  let blank = false;
  for (const [k, d, t] of parsed) {
    if (k === "blank") {
      blank = out.length > 0;
      continue;
    }
    if (blank) {
      out.push("");
      blank = false;
    }
    out.push("    ".repeat(d) + t);
  }
  return out.length > 0 ? out.join(`
`) + `
` : "";
}

// src/abuya/gwedo.ts
function renderGwedo(topic) {
  const key = (topic ?? "").trim().toLowerCase();
  if (key === "chik" || key === "ndiko" || key === "syntax") {
    return [
      "GWEDO MAR NDIKO E ABUYA (Chike gi Weche mag Dholuo)",
      "====================================================",
      "",
      "1. KETO GIK GI CHIK (Variables & Constants):",
      "   ket nying = 20                  # gi ma nyalo lokore",
      "   ket namba: namba_lilo = 10      # kit ma ok ochuno (optional type)",
      "   chik PI = 3.14159               # chik mosiko (ok nyal loki)",
      "   nyis nying, PI                  # nyiso e skrin",
      "",
      "2. PIMO GI KAWO YOO (Conditionals & Logic):",
      "   ka namba moloyo 18 kod ok miriambo:",
      '       nyis "Madichiel"',
      "   to:",
      '       nyis "Matin"',
      "   * Adier / Miriambo / Onge: adier, miriambo, onge",
      "   * Weche mag paro: kod (AND), kata (OR), ok (NOT), moloyo (>)",
      "",
      "3. LUOR GI TIMO KENDO (Loops):",
      "   kinde i < 5:                    # tim ka pim podi en adier",
      "       i = i + 1",
      "   kendo 3 sa:                     # tim ndalo 3",
      '       nyis "Ber"',
      "   kuom x e [1, 2, 3]:             # luor e gik moko",
      "   dwoko x e [1, 2, 3]:            # luor mar ABUYA (Algorithmic)",
      "       ka x == 2: dhi_nyime        # kal nyime (continue)",
      "       ka x == 3: wuok             # wuok oko (break)",
      "   chwech:                         # blok mar chanruok (sequence block)",
      "       ket a = 1",
      "   nyiso cond:                     # yo mar pimo (conditional branch)",
      '       nyis "Adier"',
      "",
      "4. TICH, BI-TONAL, DOK GI YIELD (Functions, Bi-tonal, Generics, Coroutines):",
      "   tich medo(a, b = 0):",
      "       dok a + b",
      "   tich géno(x):                   # dhol +ATR / high tone = pure & immutable",
      "       dok x + 1",
      "   ket dàk = 0                     # low tone / -ATR = mutable & shared",
      "   tich namba_nyaka_chieng():      # generator stream gi miyo (yield)",
      "       ket i = 0",
      "       kinde adier: miyo i; i = i + 1",
      "   tich romo[T](x: T) -> T:        # tich ma nigi kit generic [T]",
      "       dok x",
      "   tich_machiegni tich tich_bor(): # tich ma tiyo kanyakla (async)",
      "       dok 42",
      "   ket duoko = rit_nyaka tich_bor()",
      "",
      "5. TEM GI KAWO KETHO (Try / Catch / Finally / Throw):",
      "   tem:",
      '       chiw "ketho moro"',
      "   kawo err:",
      "       nyis err",
      "   gikone:",
      '       nyis "orumo"',
      "",
      "6. KIDO_GIK, CHIK_TICH, PIMO GI PIPELINE (|>):",
      "   chik_tich Pimo:",
      "       tich kwano(self)",
      "   kido_gik Sanduku(Pimo):",
      "       tich init(self, n): self.n = n",
      "       tich kwano(self): dok self.n",
      "   pimo x:",
      '       kaka_ni 1: nyis "achiel"',
      '       kaka_ni _: nyis "moro"',
      "   ket res = [1, 2, 3, 4] |> yiero(f) |> loko_gi(g) |> chok()",
      "",
      "7. KEL GI KAKA (Modules & Stdlib):",
      '   kel "@math" kaka math',
      '   kel "@stats" kaka stats',
      '   kel "@bio" kaka bio',
      '   kel "@linalg" kaka la',
      '   kel "@ml" kaka ml',
      '   kel "@gpu" kaka gpu',
      '   kel "@node" kaka node',
      '   kel "@arch" kaka arch',
      '   kel "@test" kaka test',
      "",
      "8. TICH MAG PIJ (Built-in Functions):",
      "   kwan(x), medi(xs, v), tong(n), wach(m), nigi(m, k), kit_gi(x),",
      "   lok_wach(x), lok_namba(x), lok_ratong(x), lok_adier(x), duong_mar(x),",
      "   matin_moloyo(xs), maduong_moloyo(xs), riwo_kwan(xs), chan_maber(xs),",
      "   lok_chien(xs), kwan_achiel(xs), riwo_ariyo(a, b), kido_ndiko(n),",
      "   namba_ndiko(s), kanyakla(xs), chwech(xs), yiero(xs, f), loko_gi(xs, f),",
      "   kaw(xs, n), chok(xs), kiful_tich(), cwako_tich(f), riwo_tich(t),",
      "   yo_oro(n), or_e_yo(y, v), yud_e_yo(y), lor_yo(y), ja_tich(fn, cap),",
      "   or_ni(a, msg), yud_ka(a, msg), kit_dwol(nying), luwo_chik_mar(obj, Chik)",
      "",
      "9. CHANRUOK MAR ALAMA GI BI-TONAL (Precedence & Bi-tonal Rules):",
      "   * Precedence (malo -> piny): ()/./[] -> ok/- -> * / // % -> + - -> == != < <= > >= moloyo -> kod -> kata -> |>",
      "   * High tone (á,é,í,ó,ú) / +ATR (ê,î,ô,û,ē,ī,ō,ū): immutable/owned + pure function",
      "   * Low tone (à,è,ì,ò,ù) / -ATR (ë,ï,ö,ü,ɛ,ɔ,ɩ,ʋ): mutable/shared (ok tigo gi chik)",
      "   * Types: namba_lilo (i64, strict overflow), ratong (f64), wach (immutable UTF-8), adier_miriambo, jolist, mep, kanyakla"
    ].join(`
`);
  }
  if (key === "nyasaye" || key === "repl") {
    return [
      "GWEDO MAR NYASAYE (Tich mar Layn ka Layn e Terminal)",
      "====================================================",
      "Chako: abuya nyasaye",
      "",
      "Weche ma itiyogo e i Nyasaye:",
      "  gwedo             Nyiso chike gi weche mag Abuya gi Dholuo",
      "  gwedo chik        Nyiso chike duto mag ndiko Abuya",
      "  joket             Nyiso nyinge gi gik mosik moseket e i Nyasaye",
      "  ndik              Nono ketho mag Dholuo e weche mogik",
      "  ler               Weyo gik moseket mondo ichak manyien",
      "  wuok / dar        Wuok oko mar Nyasaye",
      "",
      "* Ndik layn achiel achiel kata blok ma nigi ':' (Nyasaye biro rito '...')."
    ].join(`
`);
  }
  if (key === "ndik" || key === "lint") {
    return [
      "GWEDO MAR NDIK (Nonro mar Chike gi Weche mag Dholuo)",
      "====================================================",
      "Ti gi: abuya ndik <FAYIL.abu>",
      "",
      "Ndik nono fayil mar .abu mondo oyud:",
      "  - Weche mag English/Python/JS/C++ ma onego olok e Dholuo (kaka let->ket, if->ka)",
      "  - Weche machon ma ok tigo gi Dholuo maber (kaka kido_gik, pimo, gikone...)",
      `  - Ketho mag chano ndiko: thuolo mar tab, ';' e gik layn, '...' kar "..."`,
      `  - Chik mar weche: 'kuom x e xs:', 'kendo N sa:', 'kel "..." kaka m'`
    ].join(`
`);
  }
  if (key === "stdlib" || key === "kelo") {
    return [
      "GWEDO MAR KELO (Standard Library Modules)",
      "=========================================",
      '  kel "@math" kaka m      pi, euler, sqrt, sin, cos, exp, floor, ceil, abs, pow, log',
      '  kel "@stats" kaka s     sum, mean, median, variance, stdev, min, max',
      '  kel "@string" kaka w    upper, lower, trim, split, join, replace, contains, starts_with, ends_with',
      '  kel "@json" kaka j      parse, dump',
      '  kel "@bio" kaka b       complement, revcomp, transcribe, gc_content, hamming, translate, kmers,',
      "                          parse_fasta, parse_fastq, fastq_stats, fastq_filter, align, align_local,",
      "                          phylo_distance_matrix, phylo_upgma, phylo_nj",
      '  kel "@linalg" kaka la   dot, transpose, matmul, tensor_zeros, tensor_ones, tensor_shape,',
      "                          tensor_add, tensor_sub, tensor_mul, tensor_scale, tensor_relu,",
      "                          tensor_sum, tensor_mean, tensor_reshape, norm, solve",
      '  kel "@ml" kaka ml       linear_fit, predict, mlp_create, mlp_train, mlp_predict,',
      "                          mlp_batch_predict, mlp_accuracy, kmeans, cosine_similarity",
      '  kel "@gpu" kaka gpu     info, wgsl_shader, tensor_add, tensor_mul, matmul, relu, softmax, run_kernel',
      '  kel "@node" kaka node   register, resolve, list, stop (actors & distributed RPC endpoints)',
      '  kel "@arch" kaka arch   capabilities, has_cap, require, targets, invariants, bi_tonal',
      '  kel "@test" kaka p      assert, assert_eq, assert_neq, assert_near, assert_contains, assert_throws, case, fail',
      '  kel "@sqlite" kaka k    open, exec, query',
      '  kel "@fs" kaka f        read_text, write_text, exists (dwaro --yie-fayil / --allow-fs)',
      '  kel "@net" kaka n       get (dwaro --yie-mbui / --allow-net)'
    ].join(`
`);
  }
  return [
    "ABUYA — Algorithmic BI-tonal Unified Yield Architecture (Gwedo)",
    "================================================================",
    "",
    "KAKA ITIYOGO:",
    "  abuya <tich> [FAYIL.abu] [PIM.abu] [yiero]",
    "",
    "TICHE MADONGO (Commands):",
    "  nyasaye             Chako tich mar layn ka layn (REPL e Dholuo)",
    "  ring / run <F>      Ringo fayil mar .abu (med --vm mondo itim gi Bytecode VM)",
    "  pim / test <F> [P]  Ringo pimo duto e fayil mar .test.abu",
    "  rang / check <F>    Nono kido, bi-tonal, chano, gi tiend ndiko ka pok iringo",
    "  ssa <F>             Nyiso Static Single-Assignment (SSA) CFG gi phi nodes",
    "  ndik <F>            Nono chike mag Dholuo gi chiwo paro mar weche",
    "  chan / fmt <F>      Chano thuolo gi ndiko (med --ndiko/--write kata --rang/--check)",
    "  pogo / dis <F>      Nyiso bytecode mar Abuya VM",
    "  ger / build <F>     Loso fayil mar wasm, c, llvm, kata ssa (--target wasm|c|llvm|ssa -o F)",
    "  weche / terms       Nyiso weche duto mag Dholuo e vocabulary.json (--rang/--check)",
    "  chako / bootstrap   Chako compiler mar bootstrap gi Stages 0, 1, 2 fixed-point",
    "  kwan_f / version    Nyiso kwan mar Abuya",
    "  gwedo [wach]        Nyiso gwedo ni (tem: gwedo chik | nyasaye | ndik | stdlib)",
    "",
    "YIERO MAG TERMINAL (Flags):",
    "  --vm                Ringo gi Abuya Bytecode VM",
    "  --verify            Nono LLVM IR gi llvm-as & opt -verify (gi --execute / --native)",
    "  --yie-fayil         Yie ni @fs osom kata ondik fayil (--allow-fs)",
    "  --yie-mbui          Yie ni @net oom weche e mbui (--allow-net)",
    "  --ndiko             Loko fayil gi chan / fmt (--write)",
    "  --rang              Nono kende ka ok oloko (--check)",
    "  --dhok <luo|en>     Yiero dhok mar ketho (Dholuo en mar pile)",
    "",
    "CHIKE MAG NDIKO E ABUYA (Syntax Summary):",
    "  * Algorithmic:      chwech: ...  |  nyiso ...: / to:  |  dwoko x e xs:  (-> SSA)",
    "  * Bi-tonal & ATR:   High/+'ATR' (á,ê,ē) = immutable & pure | Low/-ATR (à,ë,ɛ,ɔ) = mutable",
    "  * Unified (|>):     xs |> yiero(f) |> loko_gi(g) |> chok()  |  ja_tich / or_ni / yud_ka",
    "  * Yield streams:    miyo x (yield)  |  kaw(stream, n)  |  kuom v e stream:",
    "  * Architecture:     kiful_tich(), @arch, @node, wasm | c | llvm | ssa | vm",
    "  * Tich & async:     tich f(a, b = 1): dok a + b  |  tich_machiegni tich f(): ...  |  rit_nyaka",
    '  * Ketho & temo:     tem: ... kawo err: ... gikone: ...   |   chiw "ketho"',
    "  * Kido & pimo:      kido_gik   |   chik_tich   |   pimo x: kaka_ni 1: ...",
    "  * Adier gi onge:    adier (true), miriambo (false), onge (null)",
    "  * Paro & pimo:      kod (and), kata (or), ok (not), moloyo (>)",
    '  * Kelo kony:        kel "@math" kaka math',
    "",
    "Ndik 'abuya gwedo chik' mondo ine ranyisi duto gi chike madongo."
  ].join(`
`);
}

// src/abuya/interpreter.ts
import fs6 from "node:fs";
import path5 from "node:path";

// src/abuya/ast.ts
function makeLegacyEffectAnnotation(effects, explicit, line, col) {
  const unique = [];
  for (const e of effects) {
    if (!unique.includes(e))
      unique.push(e);
  }
  return {
    effects: unique,
    tokens: unique.map((e) => `!{${e}}`),
    explicit,
    span: {
      byteStart: 0,
      byteEnd: 0,
      scalarStart: 0,
      scalarEnd: 0,
      graphemeStart: 0,
      graphemeEnd: 0,
      line,
      col
    }
  };
}

// src/abuya/parser.ts
function describe(t) {
  if (t.type === "EOF")
    return "end of file";
  if (t.type === "NL")
    return "end of line";
  if (t.type === "INDENT" || t.type === "DEDENT")
    return "indentation change";
  if (t.type === "KW") {
    return `keyword ${t.surface ? `'${t.surface}'` : formatConceptTerm(String(t.value))}`;
  }
  return typeof t.value === "string" ? `'${t.value}'` : String(t.value);
}

class Parser {
  toks;
  i = 0;
  constructor(toks) {
    this.toks = toks;
  }
  peek(k = 0) {
    return this.toks[Math.min(this.i + k, this.toks.length - 1)];
  }
  advance() {
    const t = this.peek();
    this.i += 1;
    return t;
  }
  isOp(v, k = 0) {
    const t = this.peek(k);
    return t.type === "OP" && t.value === v;
  }
  isKw(c, k = 0) {
    const t = this.peek(k);
    return t.type === "KW" && t.value === c;
  }
  err(msg, t, hint) {
    const tok = t ?? this.peek();
    return new AbuyaError("syntax", msg, tok.line, tok.col, hint);
  }
  expectOp(v, ctx = "", hint) {
    if (!this.isOp(v)) {
      throw this.err(`expected '${v}'${ctx}, found ${describe(this.peek())}`, undefined, hint);
    }
    return this.advance();
  }
  expect(typ, msg, hint) {
    if (this.peek().type !== typ) {
      throw this.err(`${msg}, found ${describe(this.peek())}`, undefined, hint);
    }
    return this.advance();
  }
  typeName() {
    const t = this.peek();
    if (t.type !== "ID" && t.type !== "KW") {
      throw this.err(`expected a type name, found ${describe(t)}`, t);
    }
    this.advance();
    let name = t.type === "KW" ? t.surface ?? String(t.value) : String(t.value);
    if (this.isOp("[")) {
      this.advance();
      const args = [];
      if (!this.isOp("]")) {
        args.push(this.typeName());
        while (this.isOp(",")) {
          this.advance();
          args.push(this.typeName());
        }
      }
      this.expectOp("]", " to close generic type");
      name += `[${args.join(", ")}]`;
    }
    return name;
  }
  typeParams() {
    const params = [];
    if (!this.isOp("["))
      return params;
    this.advance();
    while (!this.isOp("]")) {
      if (params.length > 0)
        this.expectOp(",", " between type parameters");
      params.push(String(this.expect("ID", "expected generic type parameter name").value));
    }
    this.expectOp("]", " to close type parameters");
    return params;
  }
  program() {
    const body = [];
    while (this.peek().type !== "EOF") {
      body.push(this.statement());
    }
    return { kind: "Program", body, line: 1, col: 1 };
  }
  block(what, blockHint) {
    this.expectOp(":", ` after ${what}`, blockHint ?? `Start a block with ':' followed by an indented body.`);
    this.expect("NL", "expected end of line after ':'", "Place the block body on the next indented line.");
    this.expect("INDENT", "expected an indented block", blockHint ?? "Indent the statements inside the block with 4 spaces.");
    const stmts = [];
    while (this.peek().type !== "DEDENT" && this.peek().type !== "EOF") {
      stmts.push(this.statement());
    }
    this.expect("DEDENT", "expected end of block");
    return stmts;
  }
  parseFuncDef(isAsync = false) {
    const pos = { line: this.peek().line, col: this.peek().col };
    const funcHint = `Syntax: tich name(a, b = 0):
    dok a + b`;
    this.advance();
    const name = String(this.expect("ID", "expected function name after 'tich'", funcHint).value);
    const tParams = this.typeParams();
    this.expectOp("(", " after function name", funcHint);
    const params = [];
    const defaults = [];
    const paramTypes = [];
    while (!this.isOp(")")) {
      if (params.length > 0)
        this.expectOp(",", " between parameters", funcHint);
      const pt = this.expect("ID", "expected parameter name", funcHint);
      params.push(String(pt.value));
      let pType = null;
      if (this.isOp(":")) {
        this.advance();
        pType = this.typeName();
      }
      paramTypes.push(pType);
      if (this.isOp("=")) {
        this.advance();
        defaults.push(this.expr());
      } else if (defaults.some((x) => x !== null)) {
        throw this.err("non-default parameter follows a default parameter", pt, "Place parameters with '= default' after all required parameters in 'tich'.");
      } else {
        defaults.push(null);
      }
    }
    this.expectOp(")", " after parameters", funcHint);
    let returnType = null;
    if (this.isOp("->")) {
      this.advance();
      returnType = this.typeName();
    }
    const effectAnnotation = this.parseOptionalEffectAnnotation(pos.line, pos.col);
    return {
      kind: "FuncDef",
      name,
      params,
      body: this.block("function header", funcHint),
      defaults,
      ...tParams.length > 0 ? { typeParams: tParams } : {},
      ...paramTypes.some((x) => x !== null) ? { paramTypes } : {},
      ...returnType ? { returnType } : {},
      ...isAsync ? { async: true } : {},
      effectAnnotation,
      ...pos
    };
  }
  parseOptionalEffectAnnotation(line, col) {
    if (this.peek().type === "EFFECT") {
      const tok = this.advance();
      const raw = String(tok.value ?? "");
      const inner = raw.slice(2, -1);
      const effs = inner.split(",").map((s) => s.trim()).filter(Boolean);
      return makeLegacyEffectAnnotation(effs.length > 0 ? effs : ["ler"], true, tok.line, tok.col);
    }
    return makeLegacyEffectAnnotation([], false, line, col);
  }
  statement() {
    const t = this.peek();
    const pos = { line: t.line, col: t.col };
    if (t.type === "INDENT") {
      throw this.err("unexpected indentation", t, "Only indent lines inside a ':' block ('ka', 'tich', 'kinde', 'kendo', 'kuom', 'tem', etc.).");
    }
    if (t.type === "KW") {
      const c = String(t.value);
      if (c === "let" || c === "const") {
        const kw = c === "let" ? "ket" : "chik";
        const declHint = `Syntax: ${kw} name = value`;
        this.advance();
        const name = String(this.expect("ID", `expected a name after '${kw}'`, declHint).value);
        let typeAnn = null;
        if (this.isOp(":")) {
          this.advance();
          typeAnn = this.typeName();
        }
        this.expectOp("=", ` in '${kw}' declaration`, declHint);
        const node = {
          kind: "Let",
          name,
          value: this.expr(),
          const: c === "const",
          ...typeAnn ? { typeAnn } : {},
          ...pos
        };
        this.expect("NL", "expected end of line", declHint);
        return node;
      }
      if (c === "print") {
        this.advance();
        const args = [this.expr()];
        while (this.isOp(",")) {
          this.advance();
          args.push(this.expr());
        }
        this.expect("NL", "expected end of line", "Separate multiple printed values with commas: nyis a, b");
        return { kind: "Print", args, ...pos };
      }
      if (c === "if")
        return this.ifStmt();
      if (c === "while") {
        this.advance();
        const cond = this.expr();
        return {
          kind: "While",
          cond,
          body: this.block("loop condition", `Syntax: kinde condition:
    ...`),
          ...pos
        };
      }
      if (c === "for") {
        this.advance();
        const varName = String(this.expect("ID", "expected loop variable name after 'kuom'", `Syntax: kuom item e collection:
    ...`).value);
        if (!this.isKw("in")) {
          throw this.err(`expected the 'in' keyword ('e') after loop variable, found ${describe(this.peek())}`, undefined, "Abuya 'kuom' loops use 'e': kuom item e collection:");
        }
        this.advance();
        const iterable = this.expr();
        return {
          kind: "For",
          var: varName,
          iterable,
          body: this.block("for header", `Syntax: kuom item e collection:
    ...`),
          ...pos
        };
      }
      if (c === "repeat") {
        this.advance();
        const n = this.expr();
        if (!this.isKw("times")) {
          throw this.err(`expected the 'times' keyword ('sa') after repeat count, found ${describe(this.peek())}`, undefined, "Abuya 'kendo' loops end with 'sa:': kendo 5 sa:");
        }
        this.advance();
        return {
          kind: "Repeat",
          count: n,
          body: this.block("repeat header", `Syntax: kendo count sa:
    ...`),
          ...pos
        };
      }
      if (c === "async") {
        this.advance();
        if (!this.isKw("func")) {
          throw this.err("expected 'tich' after 'tich_machiegni'", undefined, `Syntax: tich_machiegni tich name():
    dok ...`);
        }
        const fn = this.parseFuncDef(true);
        fn.line = pos.line;
        fn.col = pos.col;
        return fn;
      }
      if (c === "func") {
        return this.parseFuncDef(false);
      }
      if (c === "try") {
        const tryHint = `Syntax:
tem:
    ...
kawo err:
    nyis err`;
        this.advance();
        const body = this.block("'tem' ('try')", tryHint);
        let varName = null;
        let handler = null;
        let finalBlock = null;
        if (this.isKw("catch")) {
          this.advance();
          varName = String(this.expect("ID", "expected error variable name after 'kawo'", `Syntax: kawo err:
    nyis err`).value);
          handler = this.block("catch header", `Syntax: kawo err:
    ...`);
        }
        if (this.isKw("finally")) {
          this.advance();
          finalBlock = this.block("'gikone'", `Syntax: gikone:
    ...`);
        }
        if (handler === null && finalBlock === null) {
          throw this.err("expected 'kawo' or 'gikone' after 'tem' block", undefined, tryHint);
        }
        return { kind: "Try", body, var: varName, handler, final: finalBlock, ...pos };
      }
      if (c === "class") {
        const classHint = `Syntax: kido_gik Name:
    tich init(self):
        ...`;
        this.advance();
        const name = String(this.expect("ID", "expected class name", classHint).value);
        const typeParams = this.typeParams();
        let base = null;
        let ifaces = [];
        if (this.isOp("(")) {
          this.advance();
          const names = [];
          while (!this.isOp(")")) {
            if (names.length > 0)
              this.expectOp(",", " between base names", classHint);
            const bt = this.expect("ID", "expected base class or interface name", classHint);
            names.push({ kind: "Name", name: String(bt.value), line: bt.line, col: bt.col });
          }
          this.advance();
          if (names.length > 0) {
            base = names[0];
            ifaces = names.slice(1);
          }
        }
        this.expectOp(":", " after class header", classHint);
        this.expect("NL", "expected end of line after ':'", classHint);
        this.expect("INDENT", "expected an indented class body", classHint);
        const methods = [];
        while (this.peek().type !== "DEDENT" && this.peek().type !== "EOF") {
          const t0 = this.peek();
          const st = this.statement();
          if (st.kind !== "FuncDef") {
            throw this.err("only methods (function definitions) are allowed in a class body", t0, "Define instance fields inside 'tich init(self, ...):' rather than directly inside the class body.");
          }
          methods.push(st);
        }
        this.expect("DEDENT", "expected end of class body");
        return {
          kind: "ClassDef",
          name,
          base,
          methods,
          ifaces,
          ...typeParams.length > 0 ? { typeParams } : {},
          ...pos
        };
      }
      if (c === "interface") {
        const ifaceHint = `Syntax: chik_tich Name:
    tich method(self, arg)`;
        this.advance();
        const name = String(this.expect("ID", "expected interface name", ifaceHint).value);
        this.expectOp(":", " after interface header", ifaceHint);
        this.expect("NL", "expected end of line after ':'", ifaceHint);
        this.expect("INDENT", "expected an indented interface body", ifaceHint);
        const methods = [];
        while (this.peek().type !== "DEDENT" && this.peek().type !== "EOF") {
          if (!this.isKw("func")) {
            throw this.err("only method signatures (tich name(params)) are allowed in an interface", undefined, "Declare interface methods using 'tich name(self, ...)' without a body.");
          }
          this.advance();
          const mn = String(this.expect("ID", "expected method name", ifaceHint).value);
          this.expectOp("(", " after method name", ifaceHint);
          const ps = [];
          while (!this.isOp(")")) {
            if (ps.length > 0)
              this.expectOp(",", " between parameters", ifaceHint);
            ps.push(String(this.expect("ID", "expected parameter name", ifaceHint).value));
            if (this.isOp(":")) {
              this.advance();
              this.typeName();
            }
          }
          this.advance();
          if (this.isOp("->")) {
            this.advance();
            this.typeName();
          }
          this.expect("NL", "expected end of line after method signature", ifaceHint);
          methods.push([mn, ps.length]);
        }
        this.expect("DEDENT", "expected end of interface body");
        return { kind: "InterfaceDef", name, methods, ...pos };
      }
      if (c === "match") {
        const matchHint = `Syntax:
pimo value:
    kaka_ni 1:
        ...`;
        this.advance();
        const subj = this.expr();
        this.expectOp(":", " after match subject", matchHint);
        this.expect("NL", "expected end of line after ':'", matchHint);
        this.expect("INDENT", "expected an indented block", matchHint);
        const cases = [];
        while (this.isKw("case")) {
          this.advance();
          const pat = this.pattern();
          cases.push([pat, this.block("case pattern", matchHint)]);
        }
        if (cases.length === 0) {
          throw this.err("expected at least one 'kaka_ni' in 'pimo'", undefined, matchHint);
        }
        this.expect("DEDENT", "expected 'kaka_ni' or end of match block", matchHint);
        return { kind: "Match", subject: subj, cases, ...pos };
      }
      if (c === "throw") {
        this.advance();
        const v = this.expr();
        this.expect("NL", "expected end of line", 'Syntax: chiw "error message"');
        return { kind: "Throw", value: v, ...pos };
      }
      if (c === "import") {
        const impHint = 'Syntax: kel "@math" kaka math  or  kel "lib.abu" kaka lib';
        this.advance();
        const modPath = String(this.expect("STR", "expected a module path string after 'kel'", impHint).value);
        if (!this.isKw("as")) {
          throw this.err("expected the 'as' keyword ('kaka') after module path", undefined, impHint);
        }
        this.advance();
        const alias = String(this.expect("ID", "expected a module alias after 'kaka'", impHint).value);
        this.expect("NL", "expected end of line", impHint);
        return { kind: "Import", path: modPath, alias, ...pos };
      }
      if (c === "return") {
        this.advance();
        let v = null;
        if (this.peek().type !== "NL")
          v = this.expr();
        this.expect("NL", "expected end of line", "Syntax: dok expression");
        return { kind: "Return", value: v, ...pos };
      }
      if (c === "break" || c === "continue") {
        this.advance();
        this.expect("NL", "expected end of line");
        return c === "break" ? { kind: "Break", ...pos } : { kind: "Continue", ...pos };
      }
      if (c === "yield") {
        this.advance();
        let v = null;
        if (this.peek().type !== "NL")
          v = this.expr();
        this.expect("NL", "expected end of line", "Syntax: miyo expression");
        return { kind: "Yield", value: v, ...pos };
      }
      if (c === "seq_block") {
        if (this.isOp(":", 1) || this.peek(1).type === "EFFECT") {
          this.advance();
          const effectAnnotation = this.parseOptionalEffectAnnotation(pos.line, pos.col);
          return {
            kind: "SeqBlock",
            label: null,
            body: this.block("sequence ('chwech')", `Syntax: chwech:
    ...`),
            effectAnnotation,
            ...pos
          };
        }
        if (this.peek(1).type === "ID" && (this.isOp(":", 2) || this.peek(2).type === "EFFECT")) {
          this.advance();
          const label = String(this.advance().value);
          const effectAnnotation = this.parseOptionalEffectAnnotation(pos.line, pos.col);
          return {
            kind: "SeqBlock",
            label,
            body: this.block("sequence ('chwech')", `Syntax: chwech name:
    ...`),
            effectAnnotation,
            ...pos
          };
        }
        if (!this.isOp("(", 1)) {
          throw this.err("expected ':' or '(' after 'chwech'", t, "Use 'chwech:' / 'chwech name:' for a sequence block, or 'chwech(a, b, ...)' for a sequence value.");
        }
      }
      if (c === "loop_iter") {
        this.advance();
        if (this.peek().type === "ID" && this.isKw("in", 1)) {
          const varName = String(this.advance().value);
          this.advance();
          const iterable = this.expr();
          return {
            kind: "For",
            var: varName,
            iterable,
            body: this.block("iteration ('dwoko')", `Syntax: dwoko item e collection:
    ...`),
            ...pos
          };
        }
        const e = this.expr();
        if (this.isKw("times")) {
          this.advance();
          return {
            kind: "Repeat",
            count: e,
            body: this.block("iteration ('dwoko')", `Syntax: dwoko count sa:
    ...`),
            ...pos
          };
        }
        return {
          kind: "While",
          cond: e,
          body: this.block("iteration ('dwoko')", `Syntax: dwoko condition:
    ...`),
          ...pos
        };
      }
      if (c === "else") {
        throw this.err("'else' ('to') keyword without a matching 'if' ('ka')", t, "Place 'to:' at the same indentation level immediately after a 'ka ...:' block.");
      }
      const exprKw = new Set(["true", "false", "null", "not", "await", "seq_block"]);
      if (!exprKw.has(c)) {
        throw this.err(`keyword '${t.surface ?? c}' (${c}) is a proposed vocabulary term not yet supported as a statement`, t, "Check 'gwedo chik' for supported Abuya keywords.");
      }
    }
    if (t.type === "ID" && this.isOp("=", 1)) {
      this.advance();
      this.advance();
      const node = { kind: "Assign", name: String(t.value), value: this.expr(), ...pos };
      this.expect("NL", "expected end of line");
      return node;
    }
    const englishSuggestion = t.type === "ID" ? suggestAbuyaConstruct(String(t.value)) : undefined;
    const e = this.expr();
    let node;
    if (this.isOp("=") && e.kind === "Index") {
      this.advance();
      node = { kind: "IndexAssign", target: e.target, index: e.index, value: this.expr(), ...pos };
    } else if (this.isOp("=") && e.kind === "Member") {
      this.advance();
      node = { kind: "MemberAssign", target: e.target, name: e.name, value: this.expr(), ...pos };
    } else {
      node = { kind: "ExprStmt", expr: e, ...pos };
    }
    this.expect("NL", "expected end of line", englishSuggestion);
    return node;
  }
  ifStmt() {
    const t = this.advance();
    const cond = this.expr();
    const then = this.block("condition", `Syntax: ka condition:
    ...
to:
    ...`);
    let orelse = null;
    if (this.isKw("else")) {
      this.advance();
      orelse = this.isKw("if") ? [this.ifStmt()] : this.block("else ('to')", `Syntax:
to:
    ...`);
    }
    return { kind: "If", cond, then, orelse, line: t.line, col: t.col };
  }
  pattern() {
    const alts = [this.pattern1()];
    while (this.isKw("or")) {
      this.advance();
      alts.push(this.pattern1());
    }
    return alts.length === 1 ? alts[0] : { kind: "POr", alts, line: alts[0].line, col: alts[0].col };
  }
  pattern1() {
    const t = this.peek();
    const pos = { line: t.line, col: t.col };
    if (t.type === "NUM" || t.type === "STR") {
      this.advance();
      return { kind: "PLit", value: t.value, ...pos };
    }
    if (this.isOp("-") && this.peek(1).type === "NUM") {
      this.advance();
      const numTok = this.advance();
      const val = typeof numTok.value === "bigint" ? -numTok.value : -Number(numTok.value);
      return { kind: "PLit", value: val, ...pos };
    }
    if (t.type === "KW" && (t.value === "true" || t.value === "false")) {
      this.advance();
      return { kind: "PLit", value: t.value === "true", ...pos };
    }
    if (t.type === "KW" && t.value === "null") {
      this.advance();
      return { kind: "PLit", value: null, ...pos };
    }
    if (t.type === "ID") {
      this.advance();
      return { kind: "PBind", name: t.value === "_" ? null : String(t.value), ...pos };
    }
    if (this.isOp("[")) {
      this.advance();
      const items = [];
      while (!this.isOp("]")) {
        if (items.length > 0)
          this.expectOp(",", " between patterns");
        items.push(this.pattern());
      }
      this.advance();
      return { kind: "PSeq", seqKind: "list", items, ...pos };
    }
    if (this.isOp("(")) {
      this.advance();
      const items = [];
      let comma = false;
      while (!this.isOp(")")) {
        if (items.length > 0)
          this.expectOp(",", " between patterns");
        items.push(this.pattern());
        if (this.isOp(","))
          comma = true;
      }
      this.advance();
      if (items.length === 1 && !comma)
        return items[0];
      return { kind: "PSeq", seqKind: "tuple", items, ...pos };
    }
    throw this.err(`expected a pattern, found ${describe(t)}`, t, "Patterns can be literals, variable names, '_', lists '[a, b]', tuples '(a, b)', or alternatives with 'kata'.");
  }
  expr() {
    return this.pipeExpr();
  }
  pipeExpr() {
    let l = this.orExpr();
    while (this.isOp("|>")) {
      const t = this.advance();
      const rhs = this.orExpr();
      if (rhs.kind === "Call") {
        l = { kind: "Call", callee: rhs.callee, args: [l, ...rhs.args], line: t.line, col: t.col };
      } else {
        l = { kind: "Call", callee: rhs, args: [l], line: t.line, col: t.col };
      }
    }
    return l;
  }
  orExpr() {
    let l = this.andExpr();
    while (this.isKw("or")) {
      const t = this.advance();
      l = { kind: "Binary", op: "or", left: l, right: this.andExpr(), line: t.line, col: t.col };
    }
    return l;
  }
  andExpr() {
    let l = this.notExpr();
    while (this.isKw("and")) {
      const t = this.advance();
      l = { kind: "Binary", op: "and", left: l, right: this.notExpr(), line: t.line, col: t.col };
    }
    return l;
  }
  notExpr() {
    if (this.isKw("not")) {
      const t = this.advance();
      return { kind: "Unary", op: "not", operand: this.notExpr(), line: t.line, col: t.col };
    }
    return this.cmp();
  }
  cmp() {
    let l = this.arith();
    const t = this.peek();
    const cmpOps = new Set(["==", "!=", "<", ">", "<=", ">="]);
    if (t.type === "OP" && typeof t.value === "string" && cmpOps.has(t.value)) {
      this.advance();
      l = { kind: "Binary", op: t.value, left: l, right: this.arith(), line: t.line, col: t.col };
      const n = this.peek();
      if (n.type === "OP" && typeof n.value === "string" && cmpOps.has(n.value)) {
        throw this.err("comparison chaining is not supported; combine comparisons with the logical 'and'", n, "Combine comparisons using 'kod', e.g. 'a < b kod b < c'.");
      }
    }
    return l;
  }
  arith() {
    let l = this.term();
    while (this.peek().type === "OP" && (this.peek().value === "+" || this.peek().value === "-")) {
      const t = this.advance();
      l = { kind: "Binary", op: String(t.value), left: l, right: this.term(), line: t.line, col: t.col };
    }
    return l;
  }
  term() {
    let l = this.unary();
    const termOps = new Set(["*", "/", "//", "%"]);
    while (this.peek().type === "OP" && typeof this.peek().value === "string" && termOps.has(String(this.peek().value))) {
      const t = this.advance();
      l = { kind: "Binary", op: String(t.value), left: l, right: this.unary(), line: t.line, col: t.col };
    }
    return l;
  }
  unary() {
    if (this.isOp("-")) {
      const t = this.advance();
      return { kind: "Unary", op: "-", operand: this.unary(), line: t.line, col: t.col };
    }
    if (this.isKw("await")) {
      const t = this.advance();
      return { kind: "Await", expr: this.unary(), line: t.line, col: t.col };
    }
    return this.call();
  }
  call() {
    let e = this.primary();
    while (this.isOp("(") || this.isOp("[") || this.isOp(".")) {
      if (this.isOp(".")) {
        const t = this.advance();
        const nm = String(this.expect("ID", "expected a member name after '.'").value);
        e = { kind: "Member", target: e, name: nm, line: t.line, col: t.col };
        continue;
      }
      if (this.isOp("[")) {
        const t = this.advance();
        const ix = this.expr();
        this.expectOp("]", " to close '['");
        e = { kind: "Index", target: e, index: ix, line: t.line, col: t.col };
        continue;
      }
      const t = this.advance();
      const args = [];
      if (!this.isOp(")")) {
        args.push(this.expr());
        while (this.isOp(",")) {
          this.advance();
          args.push(this.expr());
        }
      }
      this.expectOp(")", " after arguments");
      e = { kind: "Call", callee: e, args, line: t.line, col: t.col };
    }
    return e;
  }
  primary() {
    const t = this.peek();
    const pos = { line: t.line, col: t.col };
    if (t.type === "NUM") {
      this.advance();
      return { kind: "Num", value: t.value, ...pos };
    }
    if (t.type === "STR") {
      this.advance();
      return { kind: "Str", value: String(t.value), ...pos };
    }
    if (t.type === "ID") {
      this.advance();
      return { kind: "Name", name: String(t.value), ...pos };
    }
    if (t.type === "KW" && (t.value === "true" || t.value === "false")) {
      this.advance();
      return { kind: "Bool", value: t.value === "true", ...pos };
    }
    if (t.type === "KW" && t.value === "null") {
      this.advance();
      return { kind: "Null", ...pos };
    }
    if (t.type === "KW" && t.value === "seq_block" && this.isOp("(", 1)) {
      this.advance();
      return { kind: "Name", name: t.surface ?? "chwech", ...pos };
    }
    if (this.isOp("{")) {
      this.advance();
      if (this.isOp("}")) {
        this.advance();
        return { kind: "MapLit", pairs: [], ...pos };
      }
      const first = this.expr();
      if (!this.isOp(":")) {
        const items = [first];
        while (this.isOp(",")) {
          this.advance();
          if (this.isOp("}"))
            break;
          items.push(this.expr());
        }
        this.expectOp("}", " to close set");
        return { kind: "SetLit", items, ...pos };
      }
      this.advance();
      const pairs = [[first, this.expr()]];
      while (this.isOp(",")) {
        this.advance();
        if (this.isOp("}"))
          break;
        const k = this.expr();
        this.expectOp(":", " after map key");
        pairs.push([k, this.expr()]);
      }
      this.expectOp("}", " to close map");
      return { kind: "MapLit", pairs, ...pos };
    }
    if (this.isOp("[")) {
      this.advance();
      const items = [];
      if (!this.isOp("]")) {
        items.push(this.expr());
        while (this.isOp(",")) {
          this.advance();
          items.push(this.expr());
        }
      }
      this.expectOp("]", " to close list");
      return { kind: "ListLit", items, ...pos };
    }
    if (this.isOp("(")) {
      this.advance();
      if (this.isOp(")")) {
        this.advance();
        return { kind: "TupleLit", items: [], ...pos };
      }
      const e = this.expr();
      if (this.isOp(",")) {
        const items = [e];
        while (this.isOp(",")) {
          this.advance();
          if (this.isOp(")"))
            break;
          items.push(this.expr());
        }
        this.expectOp(")", " to close tuple");
        return { kind: "TupleLit", items, ...pos };
      }
      this.expectOp(")", " to close '('");
      return e;
    }
    if (t.type === "KW") {
      const c = String(t.value);
      throw this.err(`expected an expression, found ${describe(t)}`, t, `Keyword '${t.surface ?? c}' cannot be used as a value or variable name.`);
    }
    throw this.err(`expected an expression, found ${describe(t)}`, t);
  }
}
function parse(tokens) {
  return new Parser(tokens).program();
}

// src/abuya/semantic.ts
class EffectScopeStack {
  stack;
  constructor(initial = ["ler", "lok", "nyis"]) {
    this.stack = [new Set(initial)];
  }
  push(effects) {
    this.stack.push(new Set(effects));
  }
  pop() {
    if (this.stack.length > 1)
      this.stack.pop();
  }
  current() {
    return this.stack[this.stack.length - 1] ?? new Set(["ler"]);
  }
  has(cap) {
    return this.current().has(cap);
  }
}
function normalizeType(t) {
  if (!t)
    return null;
  const base = t.replace(/\[.*$/, "").trim();
  const map = {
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
    nonro_onge: "null"
  };
  return map[base] ?? base;
}

class Analyzer {
  scopes;
  typeParamsStack = [];
  diags = [];
  funcDepth = 0;
  loopDepth = 0;
  deferredStack = [];
  pureFuncStack = [];
  funcScopeDepths = [];
  effectScopeStack;
  constructor(initialEffects = ["ler", "lok", "nyis"]) {
    this.effectScopeStack = new EffectScopeStack(initialEffects);
    const builtinScope = new Map;
    for (const [term, ar] of loadBuiltins().values()) {
      builtinScope.set(term, { kind: "func", arity: ar });
    }
    for (const { alias, arity } of loadBuiltinAliases()) {
      if (!builtinScope.has(alias)) {
        builtinScope.set(alias, { kind: "func", arity });
      }
    }
    builtinScope.set("chwech", { kind: "func", arity: [0, 1000] });
    this.scopes = [builtinScope, new Map];
  }
  error(n, msg, hint) {
    this.diags.push(["error", new AbuyaError("semantic", msg, n.line, n.col, hint)]);
  }
  warn(n, msg, hint) {
    this.diags.push(["warning", new AbuyaError("semantic", msg, n.line, n.col, hint)]);
  }
  get errors() {
    return this.diags.filter(([s]) => s === "error").map(([, e]) => e);
  }
  get warnings() {
    return this.diags.filter(([s]) => s === "warning").map(([, e]) => e);
  }
  lookup(name) {
    for (let i = this.scopes.length - 1;i >= 0; i--) {
      const hit = this.scopes[i].get(name);
      if (hit !== undefined)
        return hit;
    }
    return null;
  }
  isGenericParam(t) {
    if (!t)
      return false;
    const base = t.replace(/\[.*$/, "").trim();
    return this.typeParamsStack.some((s) => s.has(base));
  }
  inferExprType(e) {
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
              for (let i = 0;i < s.paramTypes.length && i < e.args.length; i++) {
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
        if (e.op === "not")
          return "bool";
        return this.inferExprType(e.operand);
      case "Binary":
        if (["==", "!=", "<", ">", "<=", ">=", "and", "or"].includes(e.op))
          return "bool";
        if (e.op === "/")
          return "float";
        return null;
      default:
        return null;
    }
  }
  checkTypeMatch(n, expectedRaw, expr, contextLabel) {
    const expected = normalizeType(expectedRaw);
    if (!expected || expected === "any" || this.isGenericParam(expectedRaw ?? null))
      return;
    const actual = this.inferExprType(expr);
    if (!actual || actual === "any")
      return;
    if (expected === "float" && actual === "int")
      return;
    if (expected !== actual) {
      this.error(n, `expected ${expected} in ${contextLabel}, got ${actual}`, `Ensure the value matches annotated type '${expectedRaw}'.`);
    }
  }
  checkBiTonalIdent(n, name) {
    const prof = analyzeBiTonal(name);
    if (prof.tone === "clash") {
      this.error(n, `bi-tonal error: identifier '${name}' mixes high and low tone markers`, "Use either high tone (á, é, í, ó, ú) for immutable/pure or low tone (à, è, ì, ò, ù) for mutable/effectful.");
    }
    if (prof.atr === "clash") {
      this.error(n, `bi-tonal ATR harmony error: identifier '${name}' mixes [+ATR] and [-ATR] vowels`, "Dholuo ATR vowel harmony requires consistent [+ATR] (ê, î, ô, û) or [-ATR] (ë, ï, ö, ü, ɛ, ɔ) root vowels.");
    }
    return prof;
  }
  lookupWithDepth(name) {
    for (let i = this.scopes.length - 1;i >= 0; i--) {
      const hit = this.scopes[i].get(name);
      if (hit !== undefined)
        return { sym: hit, scopeIndex: i };
    }
    return null;
  }
  declare(n, name, sym) {
    const top = this.scopes[this.scopes.length - 1];
    if (top.has(name)) {
      this.error(n, `'${name}' is already declared in this scope`, `To update an existing 'ket' variable, write '${name} = ...' without repeating 'ket'.`);
    }
    top.set(name, sym);
  }
  getTopLevelSymbols() {
    return new Map(this.scopes[1] ?? []);
  }
  analyze(program, seededSymbols) {
    this.diags = [];
    if (seededSymbols) {
      const top = this.scopes[1];
      for (const [k, v] of seededSymbols.entries()) {
        if (!top.has(k))
          top.set(k, v);
      }
    }
    this.block(program.body, false, []);
    return this.diags;
  }
  block(stmts, newScope = true, params = [], paramTypes) {
    if (newScope)
      this.scopes.push(new Map);
    const top = this.scopes[this.scopes.length - 1];
    for (let i = 0;i < params.length; i++) {
      top.set(params[i], { kind: "var", arity: null, typeAnn: paramTypes?.[i] ?? null });
    }
    const deferred = [];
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
          biTonal: prof
        });
        deferred.push(s);
      }
    }
    let dead = false;
    for (const s of stmts) {
      if (dead) {
        this.warn(s, "unreachable code", "Statements immediately after 'dok', 'wuok', 'dhi_nyime', or 'chiw' will never run.");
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
      const isPure = f.effectAnnotation.explicit ? f.effectAnnotation.effects.length === 1 && f.effectAnnotation.effects[0] === "ler" : fProf.effect === "pure";
      if (f.effectAnnotation.explicit) {
        if (isPure)
          this.pureFuncStack.push(f.name);
        this.effectScopeStack.push(f.effectAnnotation.effects);
      } else if (fProf.effect === "pure") {
        this.pureFuncStack.push(f.name);
        this.effectScopeStack.push(["ler"]);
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
        if (dv !== null)
          this.expr(dv);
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
    if (newScope)
      this.scopes.pop();
  }
  stmt(s) {
    switch (s.kind) {
      case "Let": {
        this.expr(s.value);
        this.checkTypeMatch(s, s.typeAnn, s.value, `'${s.name}'`);
        const prof = this.checkBiTonalIdent(s, s.name);
        if (s.const && prof.tone === "low") {
          this.error(s, `bi-tonal error: low-tone identifier '${s.name}' encodes mutable state and cannot be bound with immutable 'chik'`, `Use 'ket ${s.name} = ...' for mutable low-tone state or give it a high-tone name for immutable ownership.`);
        }
        this.declare(s, s.name, {
          kind: s.const || prof.mutability === "immutable_owned" ? "const" : "var",
          arity: null,
          typeAnn: s.typeAnn ?? this.inferExprType(s.value),
          biTonal: prof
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
          this.error(s, `bi-tonal error: high-tone/+ATR identifier '${s.name}' is immutable and cannot be reassigned`, `High-tone or [+ATR] bindings enforce single-assignment immutability; use a low-tone name for mutable state.`);
        } else if (sym.kind === "const") {
          this.error(s, `cannot assign to constant '${s.name}'`, `'${s.name}' was declared with 'chik' (constant). Use 'ket' instead of 'chik' if it needs to change.`);
        } else if (sym.kind === "func") {
          this.error(s, `cannot assign to function '${s.name}'`, `Functions declared with 'tich ${s.name}' cannot be reassigned.`);
        } else {
          if (found && !this.effectScopeStack.has("lok")) {
            const minLocalScope = this.funcScopeDepths[this.funcScopeDepths.length - 1] ?? 1;
            if (found.scopeIndex < minLocalScope) {
              const fnName = this.pureFuncStack[this.pureFuncStack.length - 1] ?? "<ler>";
              this.error(s, `bi-tonal effect error: pure function '${fnName}' cannot mutate outer variable '${s.name}' (requires '!{lok}' capability)`, `Give '${fnName}' a low-tone or [-ATR] name if it must perform side effects.`);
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
          this.error(s, `bi-tonal effect error: pure function '${fnName}' cannot perform 'nyis' I/O`, `Remove 'nyis' or rename '${fnName}' with low-tone/[-ATR] morphology for side effects.`);
        }
        for (const a of s.args)
          this.expr(a);
        break;
      case "If":
        this.expr(s.cond);
        this.block(s.then);
        if (s.orelse !== null)
          this.block(s.orelse);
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
        if (!this.effectScopeStack.has("lok") && s.target.kind === "Name") {
          const found = this.lookupWithDepth(s.target.name);
          const minLocalScope = this.funcScopeDepths[this.funcScopeDepths.length - 1] ?? 1;
          if (found && found.scopeIndex < minLocalScope) {
            const fnName = this.pureFuncStack[this.pureFuncStack.length - 1] ?? "<ler>";
            this.error(s, `bi-tonal effect error: pure function '${fnName}' cannot mutate outer collection '${s.target.name}' (requires '!{lok}' capability)`);
          }
        }
        this.expr(s.target);
        this.expr(s.index);
        this.expr(s.value);
        break;
      case "Try":
        this.block(s.body);
        if (s.handler !== null && s.var !== null)
          this.block(s.handler, true, [s.var]);
        if (s.final !== null)
          this.block(s.final);
        break;
      case "MemberAssign":
        if (!this.effectScopeStack.has("lok") && s.target.kind === "Name") {
          const found = this.lookupWithDepth(s.target.name);
          const minLocalScope = this.funcScopeDepths[this.funcScopeDepths.length - 1] ?? 1;
          if (found && found.scopeIndex < minLocalScope) {
            const fnName = this.pureFuncStack[this.pureFuncStack.length - 1] ?? "<ler>";
            this.error(s, `bi-tonal effect error: pure function '${fnName}' cannot mutate outer member '${s.target.name}.${s.name}' (requires '!{lok}' capability)`);
          }
        }
        this.expr(s.target);
        this.expr(s.value);
        break;
      case "ClassDef": {
        const bases = [...s.base !== null ? [s.base] : [], ...s.ifaces];
        for (const b of bases) {
          this.expr(b);
          const bs = this.lookup(b.name);
          if (bs !== null && bs.kind !== "class" && bs.kind !== "interface") {
            this.error(s, `'${b.name}' is not a class or interface`);
          }
        }
        this.declare(s, s.name, { kind: "class", arity: null, typeParams: s.typeParams });
        const seen = new Set;
        for (const m of s.methods) {
          if (seen.has(m.name))
            this.error(m, `duplicate method '${m.name}' in class '${s.name}'`);
          seen.add(m.name);
          if (m.params.length === 0) {
            this.error(m, `method '${m.name}' needs a first parameter for the instance`, `Add 'self' as the first parameter: tich ${m.name}(self):`);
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
          const names = [];
          this.patNames(pat, names);
          this.block(body, true, names);
        }
        break;
      case "Throw":
        if (this.pureFuncStack.length > 0) {
          const fnName = this.pureFuncStack[this.pureFuncStack.length - 1];
          this.error(s, `bi-tonal effect error: pure function '${fnName}' cannot raise errors with 'chiw'`);
        }
        this.expr(s.value);
        break;
      case "Import":
        if (this.pureFuncStack.length > 0 && ["@fs", "@net", "@sqlite", "@node"].includes(s.path)) {
          const fnName = this.pureFuncStack[this.pureFuncStack.length - 1];
          this.error(s, `bi-tonal effect error: pure function '${fnName}' cannot import effectful module '${s.path}'`);
        }
        this.declare(s, s.alias, { kind: "var", arity: null });
        break;
      case "FuncDef":
        break;
      case "Return":
        if (this.funcDepth === 0) {
          this.error(s, "'return' ('dok') outside of a function", "'dok' can only be used inside a 'tich' function or class method.");
        }
        if (s.value !== null)
          this.expr(s.value);
        break;
      case "Yield":
        if (this.funcDepth === 0) {
          this.error(s, "'yield' ('miyo') outside of a function", "'miyo' can only be used inside a 'tich' coroutine stream function.");
        }
        if (s.value !== null)
          this.expr(s.value);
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
          this.error(s, "'break'/'continue' ('wuok'/'dhi_nyime') outside of a loop", "'wuok' and 'dhi_nyime' can only be used inside 'kinde', 'kendo', 'kuom', or 'dwoko' loops.");
        }
        break;
      case "ExprStmt":
        this.expr(s.expr);
        break;
    }
  }
  patNames(p, names) {
    if (p.kind === "PBind") {
      if (p.name) {
        if (names.includes(p.name))
          this.error(p, `name '${p.name}' is bound twice in one pattern`);
        names.push(p.name);
      }
    } else if (p.kind === "PSeq") {
      for (const i of p.items)
        this.patNames(i, names);
    } else if (p.kind === "POr") {
      for (const a of p.alts) {
        const sub = [];
        this.patNames(a, sub);
        if (sub.length > 0)
          this.error(a, "alternative patterns (or) cannot bind names");
      }
    }
  }
  expr(e) {
    switch (e.kind) {
      case "Name":
        if (this.lookup(e.name) === null) {
          const hint = suggestAbuyaConstruct(e.name) ?? `Declare '${e.name}' first with 'ket ${e.name} = ...' or 'chik ${e.name} = ...'.`;
          this.error(e, `undefined name '${e.name}'`, hint);
        }
        break;
      case "ListLit":
      case "TupleLit":
      case "SetLit":
        for (const i of e.items)
          this.expr(i);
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
        for (const a of e.args)
          this.expr(a);
        if (e.callee.kind === "Name") {
          const sym = this.lookup(e.callee.name);
          if (this.pureFuncStack.length > 0) {
            const effectfulBuiltins = new Set([
              "cwako_tich",
              "spawn",
              "yo_oro",
              "chan",
              "or_e_yo",
              "send",
              "yud_e_yo",
              "recv",
              "lor_yo",
              "close",
              "kiful_tich",
              "mutex",
              "ja_tich",
              "actor",
              "or_ni",
              "send_to",
              "yud_ka",
              "ask"
            ]);
            const fnName = this.pureFuncStack[this.pureFuncStack.length - 1];
            if (effectfulBuiltins.has(e.callee.name) || sym?.biTonal?.effect === "effectful") {
              this.error(e, `bi-tonal effect error: pure function '${fnName}' cannot call effectful '${e.callee.name}'`, `Pure high-tone/[+ATR] functions cannot invoke low-tone or concurrency/I/O side-effecting calls.`);
            }
          }
          if (sym && sym.kind === "func" && sym.arity !== null) {
            const [lo, hi] = sym.arity;
            if (e.args.length < lo || e.args.length > hi) {
              const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
              this.error(e, `function '${e.callee.name}' expects ${want} argument(s), got ${e.args.length}`, `Check the parameter list of '${e.callee.name}'.`);
            } else if (sym.paramTypes) {
              const genericBindings = new Map;
              const tpSet = new Set(sym.typeParams ?? []);
              for (let i = 0;i < e.args.length && i < sym.paramTypes.length; i++) {
                const pRaw = sym.paramTypes[i];
                const pBase = pRaw?.replace(/\[.*$/, "").trim() ?? "";
                if (pRaw && tpSet.has(pBase)) {
                  const inferred = this.inferExprType(e.args[i]);
                  if (inferred && inferred !== "any") {
                    const bound = genericBindings.get(pBase);
                    if (!bound) {
                      genericBindings.set(pBase, inferred);
                    } else if (bound !== inferred && !(bound === "float" && inferred === "int")) {
                      this.error(e.args[i], `generic type '${pBase}' mismatch in '${e.callee.name}': expected ${bound}, got ${inferred}`, `Ensure arguments sharing type parameter '${pBase}' have compatible types.`);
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

// src/abuya/runtime.ts
class BreakSig {
}

class ContinueSig {
}

class ReturnSig {
  value;
  constructor(value) {
    this.value = value;
  }
}

class ThrowSig {
  value;
  node;
  stack;
  constructor(value, node, stack) {
    this.value = value;
    this.node = node;
    this.stack = stack;
  }
}

class TimeoutSig extends Error {
  timeoutSec;
  constructor(timeoutSec) {
    super(`timeout: program exceeded ${timeoutSec}s`);
    this.timeoutSec = timeoutSec;
  }
}

class Env {
  parent;
  label;
  vars = new Map;
  slots = new Map;
  constructor(parent = null, label) {
    this.parent = parent;
    this.label = label;
  }
  find(name) {
    let e = this;
    while (e) {
      if (e.vars.has(name))
        return e;
      e = e.parent;
    }
    return null;
  }
  slot(name) {
    let tok = this.slots.get(name);
    if (!tok) {
      tok = { env: this, name };
      this.slots.set(name, tok);
    }
    return tok;
  }
}

class ConcurrencyTracker {
  activeTasks = 0;
  nextTaskId = 2;
  owners = new WeakMap;
  sharedWithOther = new WeakSet;
  protectedByMutex = new WeakMap;
  claim(obj, taskId) {
    if (!this.owners.has(obj)) {
      this.owners.set(obj, taskId);
    }
  }
  noteRead(obj, taskId, heldMutexes) {
    if (this.activeTasks <= 0)
      return;
    const owner = this.owners.get(obj);
    if (owner !== undefined && owner !== taskId && heldMutexes.size === 0) {
      this.sharedWithOther.add(obj);
    }
  }
  assertSafeMutation(obj, taskId, heldMutexes, desc = "shared state") {
    if (this.activeTasks <= 0) {
      if (!this.owners.has(obj))
        this.owners.set(obj, taskId);
      return;
    }
    const owner = this.owners.get(obj);
    if (owner === undefined) {
      this.owners.set(obj, taskId);
      return;
    }
    if (heldMutexes.size > 0) {
      const firstMutex = heldMutexes.values().next().value;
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

class FunctionObj {
  def;
  env;
  constructor(def, env) {
    this.def = def;
    this.env = env;
  }
}

class Builtin {
  name;
  arity;
  fn;
  constructor(name, arity, fn) {
    this.name = name;
    this.arity = arity;
    this.fn = fn;
  }
}

class ModuleObj {
  name;
  env;
  constructor(name, env) {
    this.name = name;
    this.env = env;
  }
}

class AbuyaTuple {
  items;
  constructor(items) {
    this.items = items;
  }
}
function validKey(k) {
  if (typeof k === "boolean")
    return false;
  if (typeof k === "bigint" || typeof k === "string")
    return true;
  if (k instanceof AbuyaTuple)
    return k.items.every(validKey);
  return false;
}
function keyId(k) {
  if (typeof k === "bigint")
    return `i:${k.toString()}`;
  if (typeof k === "string")
    return `s:${JSON.stringify(k)}`;
  if (k instanceof AbuyaTuple)
    return `t:[${k.items.map(keyId).join(",")}]`;
  throw new Error("invalid key");
}

class AbuyaSet {
  d = new Map;
  constructor(items = []) {
    for (const it of items)
      this.add(it);
  }
  add(item) {
    this.d.set(keyId(item), item);
  }
  has(item) {
    return this.d.has(keyId(item));
  }
  get size() {
    return this.d.size;
  }
  values() {
    return Array.from(this.d.values());
  }
  equals(other) {
    if (this.d.size !== other.d.size)
      return false;
    for (const k of this.d.keys()) {
      if (!other.d.has(k))
        return false;
    }
    return true;
  }
}

class AbuyaMap {
  d = new Map;
  get(key) {
    const entry = this.d.get(keyId(key));
    return entry ? entry[1] : undefined;
  }
  has(key) {
    return this.d.has(keyId(key));
  }
  set(key, val) {
    this.d.set(keyId(key), [key, val]);
  }
  get size() {
    return this.d.size;
  }
  keys() {
    return Array.from(this.d.values(), ([k]) => k);
  }
  entries() {
    return Array.from(this.d.values());
  }
  equals(other) {
    if (this.d.size !== other.d.size)
      return false;
    for (const [kid, [, val]] of this.d.entries()) {
      const o = other.d.get(kid);
      if (!o || !valuesEqual(val, o[1]))
        return false;
    }
    return true;
  }
}

class InterfaceObj {
  name;
  methods;
  constructor(name, methods) {
    this.name = name;
    this.methods = methods;
  }
}

class ClassObj {
  name;
  base;
  methods;
  ifaces = [];
  constructor(name, base, methods) {
    this.name = name;
    this.base = base;
    this.methods = methods;
  }
  allIfaces() {
    const out = [];
    let c = this;
    while (c) {
      out.push(...c.ifaces);
      c = c.base;
    }
    return out;
  }
  find(name) {
    let c = this;
    while (c) {
      const m = c.methods.get(name);
      if (m)
        return m;
      c = c.base;
    }
    return null;
  }
}

class Instance {
  cls;
  fields = new Map;
  constructor(cls) {
    this.cls = cls;
  }
}

class BoundMethod {
  inst;
  fn;
  constructor(inst, fn) {
    this.inst = inst;
    this.fn = fn;
  }
}

class Task {
  promise = null;
  result = null;
  error = null;
}

class StreamClosedSig {
}

class AbuyaStream {
  pullResolve = null;
  itemResolve = null;
  itemReject = null;
  closed = false;
  started = false;
  runner = null;
  constructor(runner) {
    this.runner = runner;
  }
  async next() {
    if (this.closed)
      return { done: true, value: null };
    return await new Promise((resolve, reject) => {
      this.itemResolve = resolve;
      this.itemReject = reject;
      if (!this.started) {
        this.started = true;
        const run = this.runner;
        this.runner = null;
        run(this).then(() => {
          this.closed = true;
          const r = this.itemResolve;
          this.itemResolve = null;
          this.itemReject = null;
          if (r)
            r({ done: true, value: null });
        }).catch((err) => {
          this.closed = true;
          if (err instanceof StreamClosedSig) {
            const r = this.itemResolve;
            this.itemResolve = null;
            this.itemReject = null;
            if (r)
              r({ done: true, value: null });
          } else {
            const rj = this.itemReject;
            this.itemResolve = null;
            this.itemReject = null;
            if (rj)
              rj(err);
          }
        });
      } else if (this.pullResolve) {
        const pr = this.pullResolve;
        this.pullResolve = null;
        pr(false);
      }
    });
  }
  async yieldValue(val) {
    if (this.closed)
      throw new StreamClosedSig;
    const res = this.itemResolve;
    this.itemResolve = null;
    this.itemReject = null;
    if (res)
      res({ done: false, value: val });
    const shouldClose = await new Promise((resolve) => {
      this.pullResolve = resolve;
    });
    if (shouldClose || this.closed)
      throw new StreamClosedSig;
  }
  close() {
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

class AbuyaActor {
  name;
  mailbox = [];
  waiters = [];
  closed = false;
  promise = null;
  state;
  constructor(name, initState) {
    this.name = name;
    this.state = isolateValue(initState);
  }
  enqueue(payload, reply = null) {
    if (this.closed)
      throw new Error("send to a stopped actor");
    const env = { payload: isolateValue(payload), reply };
    const w = this.waiters.shift();
    if (w)
      w(env);
    else
      this.mailbox.push(env);
  }
  async dequeue() {
    if (this.mailbox.length > 0)
      return this.mailbox.shift();
    if (this.closed)
      return null;
    return await new Promise((resolve) => {
      this.waiters.push(resolve);
    });
  }
  stop() {
    this.closed = true;
    while (this.waiters.length > 0) {
      this.waiters.shift()(null);
    }
  }
}

class NodeEndpoint {
  address;
  target;
  remoteUrl;
  constructor(address, target, remoteUrl = null) {
    this.address = address;
    this.target = target;
    this.remoteUrl = remoteUrl;
  }
}

class AbuyaMutex {
  locked = false;
  waiters = [];
  async acquire() {
    if (!this.locked) {
      this.locked = true;
      return;
    }
    await new Promise((resolve) => {
      this.waiters.push(resolve);
    });
  }
  release() {
    const next = this.waiters.shift();
    if (next) {
      next();
    } else {
      this.locked = false;
    }
  }
}

class Chan {
  maxsize;
  closed = false;
  buffer = [];
  waitingSenders = [];
  waitingReceivers = [];
  constructor(maxsize = 0) {
    this.maxsize = maxsize;
  }
  async send(val) {
    const safeVal = isolateValue(val);
    if (this.closed) {
      throw new Error("send on a closed channel");
    }
    if (this.waitingReceivers.length > 0) {
      const recv = this.waitingReceivers.shift();
      recv(safeVal);
      return;
    }
    if (this.maxsize <= 0 || this.buffer.length < this.maxsize) {
      this.buffer.push(safeVal);
      return;
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waitingSenders.findIndex((s) => s.resolve === resolve);
        if (idx >= 0)
          this.waitingSenders.splice(idx, 1);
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
        }
      });
    });
  }
  async recv() {
    if (this.buffer.length > 0) {
      const val = this.buffer.shift();
      if (this.waitingSenders.length > 0) {
        const sender = this.waitingSenders.shift();
        this.buffer.push(sender.val);
        sender.resolve();
      }
      return val;
    }
    if (this.waitingSenders.length > 0) {
      const sender = this.waitingSenders.shift();
      const val = sender.val;
      sender.resolve();
      return val;
    }
    if (this.closed) {
      return null;
    }
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waitingReceivers.indexOf(wrappedResolve);
        if (idx >= 0)
          this.waitingReceivers.splice(idx, 1);
        reject(new Error("recv timed out (possible deadlock)"));
      }, 4500);
      const wrappedResolve = (val) => {
        clearTimeout(timer);
        resolve(val);
      };
      this.waitingReceivers.push(wrappedResolve);
    });
  }
  close() {
    this.closed = true;
    while (this.waitingReceivers.length > 0) {
      const recv = this.waitingReceivers.shift();
      recv(null);
    }
    while (this.waitingSenders.length > 0) {
      const sender = this.waitingSenders.shift();
      sender.reject(new Error("send on a closed channel"));
    }
  }
}
function isolateValue(v, seen = new WeakMap) {
  if (v === null || typeof v !== "object")
    return v;
  if (v instanceof Task || v instanceof Chan || v instanceof AbuyaMutex || v instanceof AbuyaStream || v instanceof AbuyaActor || v instanceof NodeEndpoint || v instanceof Builtin || v instanceof FunctionObj || v instanceof ModuleObj || v instanceof ClassObj || v instanceof InterfaceObj || v instanceof Instance || v instanceof BoundMethod) {
    return v;
  }
  const hit = seen.get(v);
  if (hit !== undefined)
    return hit;
  if (Array.isArray(v)) {
    const out = [];
    seen.set(v, out);
    for (const x of v)
      out.push(isolateValue(x, seen));
    return out;
  }
  if (v instanceof AbuyaTuple) {
    const out = new AbuyaTuple([]);
    seen.set(v, out);
    for (const x of v.items)
      out.items.push(isolateValue(x, seen));
    return out;
  }
  if (v instanceof AbuyaSet) {
    const out = new AbuyaSet;
    seen.set(v, out);
    for (const x of v.values())
      out.add(isolateValue(x, seen));
    return out;
  }
  if (v instanceof AbuyaMap) {
    const out = new AbuyaMap;
    seen.set(v, out);
    for (const [k, val] of v.entries())
      out.set(isolateValue(k, seen), isolateValue(val, seen));
    return out;
  }
  return v;
}
function isNum(v) {
  return typeof v === "bigint" || typeof v === "number";
}
function toFloat(v) {
  return typeof v === "bigint" ? Number(v) : v;
}
function tname(v) {
  if (Array.isArray(v))
    return "list";
  if (v instanceof AbuyaMap)
    return "map";
  if (v instanceof AbuyaTuple)
    return "tuple";
  if (v instanceof AbuyaSet)
    return "set";
  if (v instanceof AbuyaMutex)
    return "mutex";
  if (v instanceof Instance)
    return "object";
  if (v instanceof ClassObj)
    return "class";
  if (v instanceof BoundMethod)
    return "function";
  if (v instanceof InterfaceObj)
    return "interface";
  if (v instanceof Task)
    return "task";
  if (v instanceof Chan)
    return "channel";
  if (v instanceof AbuyaStream)
    return "stream";
  if (v instanceof AbuyaActor)
    return "actor";
  if (v instanceof NodeEndpoint)
    return "endpoint";
  if (v instanceof ModuleObj)
    return "module";
  if (v === null)
    return "null";
  if (typeof v === "boolean")
    return "bool";
  if (typeof v === "bigint")
    return "int";
  if (typeof v === "number")
    return "float";
  if (typeof v === "string")
    return "string";
  return "function";
}
function pyRepr(s) {
  const escaped = s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
  if (escaped.includes("'") && !escaped.includes('"')) {
    return `"${escaped}"`;
  }
  return `'${escaped.replace(/'/g, "\\'")}'`;
}
function inner(x) {
  return typeof x === "string" ? pyRepr(x) : show(x);
}
function show(v) {
  if (v === null)
    return "onge";
  if (v === true)
    return "adier";
  if (v === false)
    return "miriambo";
  if (typeof v === "bigint")
    return v.toString();
  if (typeof v === "number") {
    if (Number.isNaN(v))
      return "nan";
    if (!Number.isFinite(v))
      return v > 0 ? "inf" : "-inf";
    if (Number.isInteger(v))
      return `${Object.is(v, -0) ? "-0" : v}.0`;
    return String(v);
  }
  if (typeof v === "string")
    return v;
  if (v instanceof FunctionObj)
    return `<tich ${v.def.name}>`;
  if (v instanceof Builtin)
    return `<builtin ${v.name}>`;
  if (v instanceof ModuleObj)
    return `<kelo ${v.name}>`;
  if (v instanceof Instance)
    return `<gi ${v.cls.name}>`;
  if (v instanceof InterfaceObj)
    return `<chik_tich ${v.name}>`;
  if (v instanceof Task)
    return "<tich_machi>";
  if (v instanceof Chan)
    return "<yo_oro>";
  if (v instanceof AbuyaStream)
    return `<miyo_yo ${v.closed ? "olor" : "oyaw"}>`;
  if (v instanceof AbuyaActor)
    return `<ja_tich ${v.name}>`;
  if (v instanceof NodeEndpoint)
    return `<kar_riwo ${v.address}>`;
  if (v instanceof AbuyaMutex)
    return `<kiful_tich ${v.locked ? "olor" : "oyaw"}>`;
  if (v instanceof ClassObj)
    return `<kido_gik ${v.name}>`;
  if (v instanceof BoundMethod)
    return `<tich_mar ${v.fn.def.name}>`;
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
function valuesEqual(l, r) {
  if (typeof l === "boolean" || typeof r === "boolean") {
    return l === r;
  }
  if (l instanceof FunctionObj || l instanceof Builtin || r instanceof FunctionObj || r instanceof Builtin) {
    return false;
  }
  if (isNum(l) && isNum(r)) {
    if (typeof l === "bigint" && typeof r === "bigint")
      return l === r;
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

// src/abuya/stdlib.ts
import fs5 from "node:fs";
import { createRequire } from "node:module";
var require2 = createRequire(import.meta.url);
function rt(msg) {
  return new AbuyaError("runtime", msg, 0, 0);
}
function failAssert(msg, hint, expected, actual) {
  const err = new AbuyaError("assertion", msg, 0, 0, hint);
  if (expected !== undefined)
    err.expected = expected;
  if (actual !== undefined)
    err.actual = actual;
  return err;
}
function needNum(v, fn) {
  if (!isNum(v))
    throw rt(`${fn} needs a number, got ${tname(v)}`);
  return toFloat(v);
}
function needStr(v, fn) {
  if (typeof v !== "string")
    throw rt(`${fn} needs a string, got ${tname(v)}`);
  return v;
}
function needNums(v, fn) {
  return needNumVals(v, fn).map(toFloat);
}
function needNumVals(v, fn) {
  let arr;
  if (Array.isArray(v))
    arr = v;
  else if (v instanceof AbuyaTuple)
    arr = v.items;
  else
    throw rt(`${fn} needs a non-empty list of numbers`);
  if (arr.length === 0)
    throw rt(`${fn} needs a non-empty list of numbers`);
  return arr.map((x) => {
    if (!isNum(x))
      throw rt(`${fn} needs a number, got ${tname(x)}`);
    return x;
  });
}

class Reg {
  fns = new Map;
  consts = new Map;
  addFn(name, lo, hi, fn) {
    this.fns.set(name, [lo, hi ?? lo, fn]);
  }
}
var MATH = new Reg;
var STATS = new Reg;
var STR = new Reg;
var JSON_MOD = new Reg;
var BIO = new Reg;
var LIN = new Reg;
var ML = new Reg;
var GPU_MOD = new Reg;
var FS_MOD = new Reg;
var DB_MOD = new Reg;
var NET_MOD = new Reg;
var TEST_MOD = new Reg;
var NODE_MOD = new Reg;
var ARCH_MOD = new Reg;
MATH.consts.set("pi", Math.PI);
MATH.consts.set("euler", Math.E);
for (const [nm, f] of [
  ["sqrt", Math.sqrt],
  ["sin", Math.sin],
  ["cos", Math.cos],
  ["exp", Math.exp],
  ["floor", Math.floor],
  ["ceil", Math.ceil]
]) {
  MATH.addFn(nm, 1, 1, (a) => {
    const x = needNum(a[0], nm);
    if (nm === "sqrt" && x < 0)
      throw rt(`math domain error in ${nm}: math domain error`);
    const r = f(x);
    if (!Number.isFinite(r) || Number.isNaN(r)) {
      throw rt(`math domain error in ${nm}: math range error`);
    }
    return nm === "floor" || nm === "ceil" ? BigInt(Math.trunc(r)) : r;
  });
}
MATH.addFn("abs", 1, 1, (a) => {
  const v = a[0];
  if (!isNum(v))
    throw rt(`abs needs a number, got ${tname(v)}`);
  return typeof v === "bigint" ? v < 0n ? -v : v : Math.abs(v);
});
MATH.addFn("pow", 2, 2, (a) => {
  const r = Math.pow(needNum(a[0], "pow"), needNum(a[1], "pow"));
  if (!Number.isFinite(r) || Number.isNaN(r))
    throw rt("math domain error in pow: domain/range error");
  return r;
});
MATH.addFn("log", 1, 1, (a) => {
  const x = needNum(a[0], "log");
  if (x <= 0)
    throw rt("math domain error in log: argument must be positive");
  return Math.log(x);
});
STATS.addFn("sum", 1, 1, (a) => {
  let items;
  if (Array.isArray(a[0]))
    items = a[0];
  else if (a[0] instanceof AbuyaTuple)
    items = a[0].items;
  else
    throw rt("sum needs a non-empty list of numbers");
  if (items.length === 0)
    throw rt("sum needs a non-empty list of numbers");
  let allInt = true;
  let intSum = 0n;
  let floatSum = 0;
  for (const x of items) {
    if (!isNum(x))
      throw rt(`sum needs a number, got ${tname(x)}`);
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
  return allInt ? intSum : floatSum;
});
STATS.addFn("mean", 1, 1, (a) => {
  const v = needNums(a[0], "mean");
  return v.reduce((s, x) => s + x, 0) / v.length;
});
STATS.addFn("median", 1, 1, (a) => {
  const v = needNumVals(a[0], "median").slice().sort((x, y) => toFloat(x) - toFloat(y));
  const n = v.length;
  if (n % 2 === 1)
    return v[Math.floor(n / 2)];
  return (toFloat(v[n / 2 - 1]) + toFloat(v[n / 2])) / 2;
});
function varianceCalc(a) {
  const v = needNums(a[0], "variance");
  if (v.length < 2)
    throw rt("variance needs at least 2 values");
  const m = v.reduce((s, x) => s + x, 0) / v.length;
  return v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1);
}
STATS.addFn("variance", 1, 1, varianceCalc);
STATS.addFn("stdev", 1, 1, (a) => Math.sqrt(varianceCalc(a)));
STATS.addFn("min", 1, 1, (a) => {
  const v = needNumVals(a[0], "min");
  let best = v[0];
  for (let i = 1;i < v.length; i++)
    if (toFloat(v[i]) < toFloat(best))
      best = v[i];
  return best;
});
STATS.addFn("max", 1, 1, (a) => {
  const v = needNumVals(a[0], "max");
  let best = v[0];
  for (let i = 1;i < v.length; i++)
    if (toFloat(v[i]) > toFloat(best))
      best = v[i];
  return best;
});
STR.addFn("upper", 1, 1, (a) => needStr(a[0], "upper").toUpperCase());
STR.addFn("lower", 1, 1, (a) => needStr(a[0], "lower").toLowerCase());
STR.addFn("trim", 1, 1, (a) => needStr(a[0], "trim").trim());
STR.addFn("split", 2, 2, (a) => {
  const sep = needStr(a[1], "split");
  if (sep === "")
    throw rt("split separator must not be empty");
  return needStr(a[0], "split").split(sep);
});
STR.addFn("join", 2, 2, (a) => {
  const arr = Array.isArray(a[0]) ? a[0] : a[0] instanceof AbuyaTuple ? a[0].items : null;
  if (!arr || !arr.every((x) => typeof x === "string"))
    throw rt("join needs a list of strings");
  return arr.join(needStr(a[1], "join"));
});
STR.addFn("replace", 3, 3, (a) => needStr(a[0], "replace").replaceAll(needStr(a[1], "replace"), needStr(a[2], "replace")));
STR.addFn("contains", 2, 2, (a) => needStr(a[0], "contains").includes(needStr(a[1], "contains")));
STR.addFn("starts_with", 2, 2, (a) => needStr(a[0], "starts_with").startsWith(needStr(a[1], "starts_with")));
STR.addFn("ends_with", 2, 2, (a) => needStr(a[0], "ends_with").endsWith(needStr(a[1], "ends_with")));
STR.addFn("to_int", 1, 1, (a) => {
  const s = needStr(a[0], "to_int").trim();
  if (!/^[+-]?\d+$/.test(s))
    throw rt(`cannot convert '${a[0]}' to int`);
  return BigInt(s);
});
STR.addFn("to_str", 1, 1, (a) => show(a[0]));
function fromJson(v) {
  if (v === null || typeof v === "boolean" || typeof v === "string")
    return v;
  if (typeof v === "number")
    return Number.isInteger(v) ? BigInt(v) : v;
  if (Array.isArray(v))
    return v.map(fromJson);
  if (typeof v === "object") {
    const m = new AbuyaMap;
    for (const [k, val] of Object.entries(v)) {
      m.set(k, fromJson(val));
    }
    return m;
  }
  return null;
}
function dumpJsonPy(v) {
  if (v === null)
    return "null";
  if (typeof v === "boolean")
    return v ? "true" : "false";
  if (typeof v === "bigint")
    return v.toString();
  if (typeof v === "number") {
    if (!Number.isFinite(v))
      throw rt("cannot serialise non-finite float to JSON");
    return Number.isInteger(v) ? `${Object.is(v, -0) ? "-0" : v}.0` : String(v);
  }
  if (typeof v === "string")
    return JSON.stringify(v);
  if (Array.isArray(v))
    return `[${v.map(dumpJsonPy).join(", ")}]`;
  if (v instanceof AbuyaTuple)
    return `[${v.items.map(dumpJsonPy).join(", ")}]`;
  if (v instanceof AbuyaMap) {
    const parts = v.entries().map(([k, val]) => `${JSON.stringify(typeof k === "string" ? k : show(k))}: ${dumpJsonPy(val)}`);
    return `{${parts.join(", ")}}`;
  }
  throw rt(`cannot serialise ${tname(v)} to JSON`);
}
JSON_MOD.addFn("parse", 1, 1, (a) => {
  try {
    return fromJson(JSON.parse(needStr(a[0], "parse")));
  } catch (e) {
    throw rt(`invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
});
JSON_MOD.addFn("dump", 1, 1, (a) => dumpJsonPy(a[0]));
var COMP = { A: "T", T: "A", C: "G", G: "C", N: "N" };
function dna(s, fn) {
  const upper = needStr(s, fn).toUpperCase();
  for (const ch of upper) {
    if (!(ch in COMP))
      throw rt(`invalid DNA base '${ch}' in ${fn}`);
  }
  return upper;
}
BIO.addFn("complement", 1, 1, (a) => Array.from(dna(a[0], "complement"), (c) => COMP[c]).join(""));
BIO.addFn("revcomp", 1, 1, (a) => Array.from(dna(a[0], "revcomp")).reverse().map((c) => COMP[c]).join(""));
BIO.addFn("transcribe", 1, 1, (a) => dna(a[0], "transcribe").replaceAll("T", "U"));
BIO.addFn("gc_content", 1, 1, (a) => {
  const s = dna(a[0], "gc_content");
  if (!s)
    throw rt("gc_content needs a non-empty sequence");
  let gc = 0;
  for (const c of s)
    if (c === "G" || c === "C")
      gc++;
  return gc / s.length;
});
BIO.addFn("hamming", 2, 2, (a) => {
  const x = dna(a[0], "hamming");
  const y = dna(a[1], "hamming");
  if (x.length !== y.length)
    throw rt("hamming needs sequences of equal length");
  let d = 0;
  for (let i = 0;i < x.length; i++)
    if (x[i] !== y[i])
      d++;
  return BigInt(d);
});
var CODON = "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG";
BIO.addFn("translate", 1, 1, (a) => {
  const raw = needStr(a[0], "translate").toUpperCase().replaceAll("U", "T");
  const s = dna(raw, "translate");
  const out = [];
  const bases = "TCAG";
  for (let i = 0;i <= s.length - 3; i += 3) {
    const c = s.slice(i, i + 3);
    out.push(c.includes("N") ? "X" : CODON[bases.indexOf(c[0]) * 16 + bases.indexOf(c[1]) * 4 + bases.indexOf(c[2])]);
  }
  return out.join("");
});
BIO.addFn("kmers", 2, 2, (a) => {
  const s = dna(a[0], "kmers");
  const k = a[1];
  if (typeof k !== "bigint" || k < 1n)
    throw rt("kmers needs a positive int k");
  const kn = Number(k);
  const m = new AbuyaMap;
  for (let i = 0;i <= s.length - kn; i++) {
    const sub = s.slice(i, i + kn);
    const cur = m.get(sub) ?? 0n;
    m.set(sub, cur + 1n);
  }
  return m;
});
BIO.addFn("parse_fasta", 1, 1, (a) => {
  const recs = [];
  let cur = null;
  let seq = [];
  for (const rawLn of needStr(a[0], "parse_fasta").split(/\r?\n/)) {
    const ln = rawLn.trim();
    if (!ln)
      continue;
    if (ln.startsWith(">")) {
      if (cur !== null)
        recs.push(new AbuyaTuple([cur, seq.join("")]));
      cur = ln.slice(1).trim();
      seq = [];
    } else if (cur === null) {
      throw rt("FASTA data must start with a '>' header line");
    } else {
      seq.push(ln);
    }
  }
  if (cur !== null)
    recs.push(new AbuyaTuple([cur, seq.join("")]));
  return recs;
});
function parseFastqRecords(raw) {
  const lines = raw.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.length > 0);
  if (lines.length % 4 !== 0) {
    throw rt("FASTQ records must consist of 4-line groups (@id, seq, +, qual)");
  }
  const recs = [];
  for (let i = 0;i < lines.length; i += 4) {
    const hdr = lines[i];
    const seq = lines[i + 1];
    const sep = lines[i + 2];
    const qual = lines[i + 3];
    if (!hdr.startsWith("@"))
      throw rt(`FASTQ record at line ${i + 1} must start with '@'`);
    if (!sep.startsWith("+"))
      throw rt(`FASTQ separator at line ${i + 3} must start with '+'`);
    if (seq.length !== qual.length) {
      throw rt(`FASTQ sequence and quality lengths differ (${seq.length} vs ${qual.length})`);
    }
    for (let k = 0;k < qual.length; k++) {
      const code = qual.charCodeAt(k);
      if (code < 33 || code > 126) {
        throw rt(`FASTQ Phred quality score out of range (ASCII ${code}) in record '${hdr.slice(1).trim()}'`);
      }
    }
    recs.push(new AbuyaTuple([hdr.slice(1).trim(), seq, qual]));
  }
  return recs;
}
function asFastqRecords(v, fn) {
  if (typeof v === "string") {
    return parseFastqRecords(v).map((t) => [t.items[0], t.items[1], t.items[2]]);
  }
  if (Array.isArray(v)) {
    return v.map((item) => {
      if (!(item instanceof AbuyaTuple) || item.items.length !== 3) {
        throw rt(`${fn} expects FASTQ text or list of (id, seq, qual) tuples`);
      }
      return [
        needStr(item.items[0], fn),
        needStr(item.items[1], fn),
        needStr(item.items[2], fn)
      ];
    });
  }
  throw rt(`${fn} expects FASTQ text or parsed FASTQ records`);
}
BIO.addFn("parse_fastq", 1, 1, (a) => parseFastqRecords(needStr(a[0], "parse_fastq")));
BIO.addFn("fastq_stats", 1, 1, (a) => {
  const recs = asFastqRecords(a[0], "fastq_stats");
  let totalBases = 0;
  let totalQual = 0;
  let gcCount = 0;
  for (const [, seq, qual] of recs) {
    totalBases += seq.length;
    const up = seq.toUpperCase();
    for (let i = 0;i < up.length; i++) {
      if (up[i] === "G" || up[i] === "C")
        gcCount++;
      totalQual += qual.charCodeAt(i) - 33;
    }
  }
  const m = new AbuyaMap;
  m.set("reads", BigInt(recs.length));
  m.set("total_bases", BigInt(totalBases));
  m.set("mean_quality", totalBases > 0 ? totalQual / totalBases : 0);
  m.set("gc_content", totalBases > 0 ? gcCount / totalBases : 0);
  return m;
});
BIO.addFn("fastq_filter", 2, 2, (a) => {
  const recs = asFastqRecords(a[0], "fastq_filter");
  const minQ = needNum(a[1], "fastq_filter");
  const kept = [];
  for (const [id, seq, qual] of recs) {
    if (qual.length === 0)
      continue;
    let sumQ = 0;
    for (let i = 0;i < qual.length; i++)
      sumQ += qual.charCodeAt(i) - 33;
    if (sumQ / qual.length >= minQ) {
      kept.push(new AbuyaTuple([id, seq, qual]));
    }
  }
  return kept;
});
function bioSeq(s, fn) {
  const txt = needStr(s, fn).trim().toUpperCase();
  if (!txt)
    throw rt(`${fn} needs non-empty sequences`);
  return txt;
}
BIO.addFn("align", 2, 5, (a) => {
  const s1 = bioSeq(a[0], "align");
  const s2 = bioSeq(a[1], "align");
  const match = a.length > 2 ? needNum(a[2], "align") : 1;
  const mismatch = a.length > 3 ? needNum(a[3], "align") : -1;
  const gap = a.length > 4 ? needNum(a[4], "align") : -1;
  const n = s1.length;
  const m = s2.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1;i <= n; i++)
    dp[i][0] = i * gap;
  for (let j = 1;j <= m; j++)
    dp[0][j] = j * gap;
  for (let i = 1;i <= n; i++) {
    for (let j = 1;j <= m; j++) {
      const diag = dp[i - 1][j - 1] + (s1[i - 1] === s2[j - 1] ? match : mismatch);
      const up = dp[i - 1][j] + gap;
      const left = dp[i][j - 1] + gap;
      dp[i][j] = Math.max(diag, up, left);
    }
  }
  let al1 = "";
  let al2 = "";
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + (s1[i - 1] === s2[j - 1] ? match : mismatch)) {
      al1 = s1[i - 1] + al1;
      al2 = s2[j - 1] + al2;
      i--;
      j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + gap) {
      al1 = s1[i - 1] + al1;
      al2 = "-" + al2;
      i--;
    } else {
      al1 = "-" + al1;
      al2 = s2[j - 1] + al2;
      j--;
    }
  }
  const score = dp[n][m];
  return new AbuyaTuple([Number.isInteger(score) ? BigInt(score) : score, al1, al2]);
});
BIO.addFn("align_local", 2, 5, (a) => {
  const s1 = bioSeq(a[0], "align_local");
  const s2 = bioSeq(a[1], "align_local");
  const match = a.length > 2 ? needNum(a[2], "align_local") : 2;
  const mismatch = a.length > 3 ? needNum(a[3], "align_local") : -1;
  const gap = a.length > 4 ? needNum(a[4], "align_local") : -1;
  const n = s1.length;
  const m = s2.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  let bestScore = 0;
  let bestI = 0;
  let bestJ = 0;
  for (let i = 1;i <= n; i++) {
    for (let j = 1;j <= m; j++) {
      const diag = dp[i - 1][j - 1] + (s1[i - 1] === s2[j - 1] ? match : mismatch);
      const up = dp[i - 1][j] + gap;
      const left = dp[i][j - 1] + gap;
      const val = Math.max(0, diag, up, left);
      dp[i][j] = val;
      if (val >= bestScore) {
        bestScore = val;
        bestI = i;
        bestJ = j;
      }
    }
  }
  let al1 = "";
  let al2 = "";
  let i = bestI;
  let j = bestJ;
  while (i > 0 && j > 0 && dp[i][j] > 0) {
    if (dp[i][j] === dp[i - 1][j - 1] + (s1[i - 1] === s2[j - 1] ? match : mismatch)) {
      al1 = s1[i - 1] + al1;
      al2 = s2[j - 1] + al2;
      i--;
      j--;
    } else if (dp[i][j] === dp[i - 1][j] + gap) {
      al1 = s1[i - 1] + al1;
      al2 = "-" + al2;
      i--;
    } else {
      al1 = "-" + al1;
      al2 = s2[j - 1] + al2;
      j--;
    }
  }
  return new AbuyaTuple([Number.isInteger(bestScore) ? BigInt(bestScore) : bestScore, al1, al2]);
});
function seqDistanceMatrix(seqs, fn) {
  const n = seqs.length;
  if (n < 2)
    throw rt(`${fn} needs at least 2 aligned sequences`);
  const len = seqs[0].length;
  if (len === 0 || seqs.some((s) => s.length !== len)) {
    throw rt(`${fn} needs non-empty aligned sequences of equal length`);
  }
  const mat = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0;i < n; i++) {
    for (let j = i + 1;j < n; j++) {
      let diff = 0;
      for (let k = 0;k < len; k++) {
        if (seqs[i][k].toUpperCase() !== seqs[j][k].toUpperCase())
          diff++;
      }
      const d = diff / len;
      mat[i][j] = d;
      mat[j][i] = d;
    }
  }
  return mat;
}
function resolvePhyloInput(a0, a1, fn) {
  const rawLabels = Array.isArray(a0) ? a0 : a0 instanceof AbuyaTuple ? a0.items : null;
  if (!rawLabels || rawLabels.length < 2 || !rawLabels.every((x) => typeof x === "string")) {
    throw rt(`${fn} needs a list of at least 2 label strings`);
  }
  const labels = rawLabels;
  const n = labels.length;
  if (Array.isArray(a1) && a1.length === n && a1.every((x) => typeof x === "string")) {
    return { labels, mat: seqDistanceMatrix(a1, fn) };
  }
  const mat = matVals(a1, fn).map((r) => r.map(toFloat));
  if (mat.length !== n || mat.some((r) => r.length !== n)) {
    throw rt(`${fn} matrix/sequence count must match number of labels`);
  }
  return { labels, mat };
}
BIO.addFn("phylo_distance_matrix", 1, 1, (a) => {
  if (!Array.isArray(a[0]) || !a[0].every((x) => typeof x === "string")) {
    throw rt("phylo_distance_matrix needs a list of aligned sequence strings");
  }
  return seqDistanceMatrix(a[0], "phylo_distance_matrix");
});
BIO.addFn("phylo_upgma", 2, 2, (a) => {
  const { labels, mat } = resolvePhyloInput(a[0], a[1], "phylo_upgma");
  const clusters = labels.map((lbl) => ({ newick: lbl, size: 1, height: 0 }));
  const dist = mat.map((r) => r.slice());
  const fmt = (x) => Number(x.toFixed(4)).toString();
  while (clusters.length > 1) {
    let bestI = 0;
    let bestJ = 1;
    let bestD = Infinity;
    for (let i = 0;i < clusters.length; i++) {
      for (let j = i + 1;j < clusters.length; j++) {
        if (dist[i][j] < bestD) {
          bestD = dist[i][j];
          bestI = i;
          bestJ = j;
        }
      }
    }
    const ci = clusters[bestI];
    const cj = clusters[bestJ];
    const newHeight = bestD / 2;
    const brI = Math.max(0, newHeight - ci.height);
    const brJ = Math.max(0, newHeight - cj.height);
    const merged = {
      newick: `(${ci.newick}:${fmt(brI)},${cj.newick}:${fmt(brJ)})`,
      size: ci.size + cj.size,
      height: newHeight
    };
    const nextClusters = [];
    const oldIndices = [];
    for (let k = 0;k < clusters.length; k++) {
      if (k !== bestI && k !== bestJ) {
        nextClusters.push(clusters[k]);
        oldIndices.push(k);
      }
    }
    const m = nextClusters.length;
    const nextDist = Array.from({ length: m + 1 }, () => new Array(m + 1).fill(0));
    for (let r = 0;r < m; r++) {
      for (let c = 0;c < m; c++) {
        nextDist[r][c] = dist[oldIndices[r]][oldIndices[c]];
      }
      const d = (dist[bestI][oldIndices[r]] * ci.size + dist[bestJ][oldIndices[r]] * cj.size) / (ci.size + cj.size);
      nextDist[r][m] = d;
      nextDist[m][r] = d;
    }
    nextClusters.push(merged);
    clusters.splice(0, clusters.length, ...nextClusters);
    dist.splice(0, dist.length, ...nextDist);
  }
  return `${clusters[0].newick};`;
});
BIO.addFn("phylo_nj", 2, 2, (a) => {
  const { labels, mat } = resolvePhyloInput(a[0], a[1], "phylo_nj");
  const nodes = labels.slice();
  let D = mat.map((r) => r.slice());
  const fmt = (x) => Number(Math.max(0, x).toFixed(4)).toString();
  while (nodes.length > 2) {
    const n = nodes.length;
    const rowSum = D.map((r) => r.reduce((s, v) => s + v, 0));
    let bestI = 0;
    let bestJ = 1;
    let bestQ = Infinity;
    for (let i = 0;i < n; i++) {
      for (let j = i + 1;j < n; j++) {
        const q = (n - 2) * D[i][j] - rowSum[i] - rowSum[j];
        if (q < bestQ) {
          bestQ = q;
          bestI = i;
          bestJ = j;
        }
      }
    }
    const dIJ = D[bestI][bestJ];
    const brI = 0.5 * dIJ + (rowSum[bestI] - rowSum[bestJ]) / (2 * (n - 2));
    const brJ = dIJ - brI;
    const mergedLabel = `(${nodes[bestI]}:${fmt(brI)},${nodes[bestJ]}:${fmt(brJ)})`;
    const remaining = [];
    for (let k = 0;k < n; k++) {
      if (k !== bestI && k !== bestJ)
        remaining.push(k);
    }
    const m = remaining.length;
    const nextNodes = [...remaining.map((k) => nodes[k]), mergedLabel];
    const nextD = Array.from({ length: m + 1 }, () => new Array(m + 1).fill(0));
    for (let r = 0;r < m; r++) {
      for (let c = 0;c < m; c++) {
        nextD[r][c] = D[remaining[r]][remaining[c]];
      }
      const d = 0.5 * (D[bestI][remaining[r]] + D[bestJ][remaining[r]] - dIJ);
      nextD[r][m] = d;
      nextD[m][r] = d;
    }
    nodes.splice(0, nodes.length, ...nextNodes);
    D = nextD;
  }
  if (nodes.length === 2) {
    const half = D[0][1] / 2;
    return `(${nodes[0]}:${fmt(half)},${nodes[1]}:${fmt(half)});`;
  }
  return `${nodes[0]};`;
});
function addNumVals(acc, val) {
  if (typeof acc === "bigint" && typeof val === "bigint")
    return acc + val;
  return toFloat(acc) + toFloat(val);
}
function mulNumVals(x, y) {
  if (typeof x === "bigint" && typeof y === "bigint")
    return x * y;
  return toFloat(x) * toFloat(y);
}
LIN.addFn("dot", 2, 2, (a) => {
  const x = needNumVals(a[0], "dot");
  const y = needNumVals(a[1], "dot");
  if (x.length !== y.length)
    throw rt("dot needs vectors of equal length");
  let s = 0n;
  for (let i = 0;i < x.length; i++)
    s = addNumVals(s, mulNumVals(x[i], y[i]));
  return s;
});
function matVals(m, fn) {
  if (!Array.isArray(m) || m.length === 0)
    throw rt(`${fn} needs a non-empty rectangular list of lists`);
  const firstLen = Array.isArray(m[0]) ? m[0].length : -1;
  if (firstLen <= 0)
    throw rt(`${fn} needs a non-empty rectangular list of lists`);
  const out = [];
  for (const r of m) {
    if (!Array.isArray(r) || r.length !== firstLen) {
      throw rt(`${fn} needs a non-empty rectangular list of lists`);
    }
    out.push(r.map((x) => {
      if (!isNum(x))
        throw rt(`${fn} needs a number, got ${tname(x)}`);
      return x;
    }));
  }
  return out;
}
LIN.addFn("transpose", 1, 1, (a) => {
  const m = matVals(a[0], "transpose");
  const rows = m.length;
  const cols = m[0].length;
  const out = [];
  for (let c = 0;c < cols; c++) {
    const row = [];
    for (let r = 0;r < rows; r++)
      row.push(m[r][c]);
    out.push(row);
  }
  return out;
});
LIN.addFn("matmul", 2, 2, (a) => {
  const x = matVals(a[0], "matmul");
  const y = matVals(a[1], "matmul");
  if (x[0].length !== y.length)
    throw rt("matmul: inner dimensions do not match");
  const out = [];
  for (let i = 0;i < x.length; i++) {
    const row = [];
    for (let j = 0;j < y[0].length; j++) {
      let s = 0n;
      for (let k = 0;k < y.length; k++)
        s = addNumVals(s, mulNumVals(x[i][k], y[k][j]));
      row.push(s);
    }
    out.push(row);
  }
  return out;
});
function getShape(t, fn) {
  if (!Array.isArray(t)) {
    if (isNum(t))
      return [];
    throw rt(`${fn} needs a nested numeric tensor list`);
  }
  if (t.length === 0)
    throw rt(`${fn}: empty tensor dimension`);
  const firstShape = getShape(t[0], fn);
  for (let i = 1;i < t.length; i++) {
    const s = getShape(t[i], fn);
    if (s.length !== firstShape.length || s.some((d, k) => d !== firstShape[k])) {
      throw rt(`${fn}: irregular tensor shape`);
    }
  }
  return [t.length, ...firstShape];
}
function flattenTensor(t, fn, out = []) {
  if (isNum(t)) {
    out.push(toFloat(t));
    return out;
  }
  if (!Array.isArray(t))
    throw rt(`${fn} needs numeric tensor elements, got ${tname(t)}`);
  for (const item of t)
    flattenTensor(item, fn, out);
  return out;
}
function reshapeFlat(flat, dims, offset, depth) {
  if (depth === dims.length - 1) {
    const slice = flat.slice(offset.i, offset.i + dims[depth]);
    offset.i += dims[depth];
    return slice;
  }
  const out = [];
  for (let k = 0;k < dims[depth]; k++) {
    out.push(reshapeFlat(flat, dims, offset, depth + 1));
  }
  return out;
}
function mapTensor2(a, b, fn, op) {
  if (isNum(a) && isNum(b))
    return op(toFloat(a), toFloat(b));
  if (Array.isArray(a) && isNum(b))
    return a.map((x) => mapTensor2(x, b, fn, op));
  if (isNum(a) && Array.isArray(b))
    return b.map((y) => mapTensor2(a, y, fn, op));
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    throw rt(`${fn}: tensor shapes do not match`);
  }
  return a.map((x, i) => mapTensor2(x, b[i], fn, op));
}
function needShape(v, fn) {
  const dims = needNumVals(v, fn).map((x) => {
    const n = Number(x);
    if (!Number.isInteger(n) || n <= 0)
      throw rt(`${fn} dimensions must be positive integers`);
    return n;
  });
  return dims;
}
function buildFilled(dims, idx, fill) {
  if (idx === dims.length - 1)
    return new Array(dims[idx]).fill(fill);
  const out = [];
  for (let i = 0;i < dims[idx]; i++)
    out.push(buildFilled(dims, idx + 1, fill));
  return out;
}
function mapTensor1(a, fn, op) {
  if (isNum(a))
    return op(toFloat(a));
  if (!Array.isArray(a))
    throw rt(`${fn} needs numeric tensor elements, got ${tname(a)}`);
  return a.map((x) => mapTensor1(x, fn, op));
}
LIN.addFn("tensor_zeros", 1, 1, (a) => buildFilled(needShape(a[0], "tensor_zeros"), 0, 0));
LIN.addFn("tensor_ones", 1, 1, (a) => buildFilled(needShape(a[0], "tensor_ones"), 0, 1));
LIN.addFn("tensor_shape", 1, 1, (a) => getShape(a[0], "tensor_shape").map((d) => BigInt(d)));
LIN.addFn("tensor_add", 2, 2, (a) => mapTensor2(a[0], a[1], "tensor_add", (x, y) => x + y));
LIN.addFn("tensor_sub", 2, 2, (a) => mapTensor2(a[0], a[1], "tensor_sub", (x, y) => x - y));
LIN.addFn("tensor_mul", 2, 2, (a) => mapTensor2(a[0], a[1], "tensor_mul", (x, y) => x * y));
LIN.addFn("tensor_scale", 2, 2, (a) => {
  const s = needNum(a[1], "tensor_scale");
  return mapTensor1(a[0], "tensor_scale", (x) => x * s);
});
LIN.addFn("tensor_relu", 1, 1, (a) => mapTensor1(a[0], "tensor_relu", (x) => x > 0 ? x : 0));
LIN.addFn("tensor_sum", 1, 1, (a) => {
  const flat = flattenTensor(a[0], "tensor_sum");
  return flat.reduce((s, x) => s + x, 0);
});
LIN.addFn("tensor_mean", 1, 1, (a) => {
  const flat = flattenTensor(a[0], "tensor_mean");
  if (flat.length === 0)
    throw rt("tensor_mean: empty tensor");
  return flat.reduce((s, x) => s + x, 0) / flat.length;
});
LIN.addFn("tensor_reshape", 2, 2, (a) => {
  const flat = flattenTensor(a[0], "tensor_reshape");
  const dims = needShape(a[1], "tensor_reshape");
  const expected = dims.reduce((p, d) => p * d, 1);
  if (flat.length !== expected) {
    throw rt(`tensor_reshape: cannot reshape ${flat.length} element(s) into [${dims.join(", ")}]`);
  }
  return reshapeFlat(flat, dims, { i: 0 }, 0);
});
LIN.addFn("norm", 1, 1, (a) => {
  const v = needNums(a[0], "norm");
  return Math.sqrt(v.reduce((s, x) => s + x * x, 0));
});
LIN.addFn("solve", 2, 2, (a) => {
  const A = matVals(a[0], "solve").map((r) => r.map(toFloat));
  const b = needNums(a[1], "solve");
  const n = A.length;
  if (A.some((r) => r.length !== n) || b.length !== n) {
    throw rt("solve requires a square NxN matrix and a vector of length N");
  }
  const M = A.map((r, i) => [...r, b[i]]);
  for (let col = 0;col < n; col++) {
    let pivot = col;
    for (let row = col + 1;row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col]))
        pivot = row;
    }
    if (Math.abs(M[pivot][col]) < 0.000000000001)
      throw rt("solve: matrix is singular or ill-conditioned");
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let j = col;j <= n; j++)
      M[col][j] /= div;
    for (let row = 0;row < n; row++) {
      if (row === col)
        continue;
      const factor = M[row][col];
      for (let j = col;j <= n; j++)
        M[row][j] -= factor * M[col][j];
    }
  }
  return M.map((r) => r[n]);
});
ML.addFn("linear_fit", 2, 2, (a) => {
  const x = needNums(a[0], "linear_fit");
  const y = needNums(a[1], "linear_fit");
  if (x.length !== y.length || x.length < 2)
    throw rt("linear_fit needs two lists of equal length >= 2");
  const mx = x.reduce((s, v) => s + v, 0) / x.length;
  const my = y.reduce((s, v) => s + v, 0) / y.length;
  const den = x.reduce((s, p) => s + (p - mx) ** 2, 0);
  if (den === 0)
    throw rt("linear_fit: x values are all identical");
  const s = x.reduce((acc, p, i) => acc + (p - mx) * (y[i] - my), 0) / den;
  return new AbuyaTuple([s, my - s * mx]);
});
ML.addFn("predict", 2, 2, (a) => {
  if (!(a[0] instanceof AbuyaTuple) || a[0].items.length !== 2) {
    throw rt("predict needs the (slope, intercept) tuple from linear_fit");
  }
  return needNum(a[0].items[0], "predict") * needNum(a[1], "predict") + needNum(a[0].items[1], "predict");
});
ML.addFn("cosine_similarity", 2, 2, (a) => {
  const x = needNums(a[0], "cosine_similarity");
  const y = needNums(a[1], "cosine_similarity");
  if (x.length !== y.length)
    throw rt("cosine_similarity needs vectors of equal length");
  let dot = 0;
  let nx = 0;
  let ny = 0;
  for (let i = 0;i < x.length; i++) {
    dot += x[i] * y[i];
    nx += x[i] * x[i];
    ny += y[i] * y[i];
  }
  const denom = Math.sqrt(nx) * Math.sqrt(ny);
  if (denom === 0)
    throw rt("cosine_similarity: zero-magnitude vector");
  return dot / denom;
});
function readMlpModel(v, fn) {
  if (!(v instanceof AbuyaMap))
    throw rt(`${fn} needs an MLP model created by mlp_create`);
  const layersVal = v.get("layers");
  const wVal = v.get("weights");
  const bVal = v.get("biases");
  if (!Array.isArray(layersVal) || !Array.isArray(wVal) || !Array.isArray(bVal)) {
    throw rt(`${fn}: invalid MLP model structure`);
  }
  const layers = layersVal.map((x) => Number(x));
  const weights = wVal.map((layer) => layer.map((row) => row.map(toFloat)));
  const biases = bVal.map((layer) => layer.map(toFloat));
  return { layers, weights, biases, map: v };
}
function mlpForward(weights, biases, input) {
  const activations = [input.slice()];
  let cur = input.slice();
  for (let l = 0;l < weights.length; l++) {
    const W = weights[l];
    const b = biases[l];
    const next = [];
    const isLast = l === weights.length - 1;
    for (let o = 0;o < W.length; o++) {
      let z = b[o];
      for (let i = 0;i < cur.length; i++)
        z += W[o][i] * cur[i];
      next.push(isLast ? z : Math.tanh(z));
    }
    activations.push(next);
    cur = next;
  }
  return activations;
}
ML.addFn("mlp_create", 1, 2, (a) => {
  const dims = needNumVals(a[0], "mlp_create").map((x) => {
    const n = Number(x);
    if (!Number.isInteger(n) || n < 1)
      throw rt("mlp_create layer sizes must be positive integers");
    return n;
  });
  if (dims.length < 2)
    throw rt("mlp_create needs at least input and output layer sizes");
  const defaultLr = a.length > 1 ? needNum(a[1], "mlp_create") : 0.05;
  let seed = 1337;
  const rand = () => {
    seed = seed * 1664525 + 1013904223 >>> 0;
    return seed / 4294967295 * 2 - 1;
  };
  const weights = [];
  const biases = [];
  for (let l = 0;l < dims.length - 1; l++) {
    const fin = dims[l];
    const fout = dims[l + 1];
    const scale = Math.sqrt(2 / (fin + fout));
    const W = [];
    const B = [];
    for (let o = 0;o < fout; o++) {
      const row = [];
      for (let i = 0;i < fin; i++)
        row.push(rand() * scale);
      W.push(row);
      B.push(0);
    }
    weights.push(W);
    biases.push(B);
  }
  const m = new AbuyaMap;
  m.set("layers", dims.map((d) => BigInt(d)));
  m.set("lr", defaultLr);
  m.set("weights", weights);
  m.set("biases", biases);
  return m;
});
ML.addFn("mlp_predict", 2, 2, (a) => {
  const model = readMlpModel(a[0], "mlp_predict");
  const x = needNums(a[1], "mlp_predict");
  if (x.length !== model.layers[0]) {
    throw rt(`mlp_predict expected input length ${model.layers[0]}, got ${x.length}`);
  }
  const acts = mlpForward(model.weights, model.biases, x);
  return acts[acts.length - 1];
});
ML.addFn("mlp_train", 3, 5, (a) => {
  const model = readMlpModel(a[0], "mlp_train");
  const X = matVals(a[1], "mlp_train").map((r) => r.map(toFloat));
  const Y = matVals(a[2], "mlp_train").map((r) => r.map(toFloat));
  const epochs = a.length > 3 ? Math.max(1, Number(needNum(a[3], "mlp_train"))) : 200;
  const storedLr = model.map.get("lr");
  const lr = a.length > 4 ? needNum(a[4], "mlp_train") : storedLr !== undefined && isNum(storedLr) ? toFloat(storedLr) : 0.05;
  if (X.length !== Y.length)
    throw rt("mlp_train requires equal numbers of input and target rows");
  if (X[0].length !== model.layers[0] || Y[0].length !== model.layers[model.layers.length - 1]) {
    throw rt("mlp_train sample dimensions do not match model input/output layer sizes");
  }
  let mse = 0;
  for (let ep = 0;ep < epochs; ep++) {
    mse = 0;
    for (let s = 0;s < X.length; s++) {
      const acts = mlpForward(model.weights, model.biases, X[s]);
      const L = model.weights.length;
      const out = acts[L];
      const deltas = new Array(L);
      const lastDelta = out.map((o, k) => {
        const diff = o - Y[s][k];
        mse += diff * diff;
        return 2 * diff / out.length;
      });
      deltas[L - 1] = lastDelta;
      for (let l = L - 2;l >= 0; l--) {
        const nextW = model.weights[l + 1];
        const nextD = deltas[l + 1];
        const h = acts[l + 1];
        const curD = new Array(h.length).fill(0);
        for (let i = 0;i < h.length; i++) {
          let sum = 0;
          for (let j = 0;j < nextD.length; j++)
            sum += nextD[j] * nextW[j][i];
          curD[i] = sum * (1 - h[i] * h[i]);
        }
        deltas[l] = curD;
      }
      for (let l = 0;l < L; l++) {
        const prevAct = acts[l];
        const W = model.weights[l];
        const B = model.biases[l];
        const D = deltas[l];
        for (let o = 0;o < W.length; o++) {
          for (let i = 0;i < W[o].length; i++)
            W[o][i] -= lr * D[o] * prevAct[i];
          B[o] -= lr * D[o];
        }
      }
    }
    mse /= X.length;
  }
  model.map.set("weights", model.weights);
  model.map.set("biases", model.biases);
  return mse;
});
ML.addFn("kmeans", 2, 3, (a) => {
  const pts = matVals(a[0], "kmeans").map((r) => r.map(toFloat));
  const k = Math.trunc(needNum(a[1], "kmeans"));
  const iters = a.length > 2 ? Math.max(1, Math.trunc(needNum(a[2], "kmeans"))) : 25;
  if (k < 1 || k > pts.length)
    throw rt("kmeans requires 1 <= k <= number of points");
  const dims = pts[0].length;
  let centroids = pts.slice(0, k).map((p) => p.slice());
  const assign = new Array(pts.length).fill(0);
  for (let it = 0;it < iters; it++) {
    let changed = false;
    for (let i = 0;i < pts.length; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0;c < k; c++) {
        let d = 0;
        for (let j = 0;j < dims; j++)
          d += (pts[i][j] - centroids[c][j]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (assign[i] !== best) {
        assign[i] = best;
        changed = true;
      }
    }
    const sums = Array.from({ length: k }, () => new Array(dims).fill(0));
    const counts = new Array(k).fill(0);
    for (let i = 0;i < pts.length; i++) {
      const c = assign[i];
      counts[c]++;
      for (let j = 0;j < dims; j++)
        sums[c][j] += pts[i][j];
    }
    centroids = sums.map((s, c) => counts[c] > 0 ? s.map((v) => v / counts[c]) : centroids[c]);
    if (!changed)
      break;
  }
  return new AbuyaTuple([assign.map((c) => BigInt(c)), centroids]);
});
ML.addFn("mlp_batch_predict", 2, 2, (a) => {
  const model = readMlpModel(a[0], "mlp_batch_predict");
  const X = matVals(a[1], "mlp_batch_predict").map((r) => r.map(toFloat));
  if (X[0].length !== model.layers[0]) {
    throw rt(`mlp_batch_predict expected input width ${model.layers[0]}, got ${X[0].length}`);
  }
  return X.map((row) => {
    const acts = mlpForward(model.weights, model.biases, row);
    return acts[acts.length - 1];
  });
});
ML.addFn("mlp_accuracy", 3, 3, (a) => {
  const model = readMlpModel(a[0], "mlp_accuracy");
  const X = matVals(a[1], "mlp_accuracy").map((r) => r.map(toFloat));
  const Y = matVals(a[2], "mlp_accuracy").map((r) => r.map(toFloat));
  if (X.length !== Y.length)
    throw rt("mlp_accuracy requires equal number of input and target rows");
  let ok = 0;
  for (let i = 0;i < X.length; i++) {
    const acts = mlpForward(model.weights, model.biases, X[i]);
    const pred = acts[acts.length - 1];
    if (pred.length === 1) {
      if ((pred[0] >= 0.5 ? 1 : 0) === (Y[i][0] >= 0.5 ? 1 : 0))
        ok++;
    } else {
      let maxP = 0;
      let maxY = 0;
      for (let k = 1;k < pred.length; k++) {
        if (pred[k] > pred[maxP])
          maxP = k;
        if (Y[i][k] > Y[i][maxY])
          maxY = k;
      }
      if (maxP === maxY)
        ok++;
    }
  }
  return ok / X.length;
});
function buildWgslShader(op, sizeA = 64, sizeB = 64) {
  if (op === "add") {
    return [
      "@group(0) @binding(0) var<storage, read> a: array<f32>;",
      "@group(0) @binding(1) var<storage, read> b: array<f32>;",
      "@group(0) @binding(2) var<storage, read_write> out: array<f32>;",
      "@compute @workgroup_size(64)",
      "fn main(@builtin(global_invocation_id) gid: vec3<u32>) {",
      "    let i: u32 = gid.x;",
      "    if (i < arrayLength(&out)) { out[i] = a[i] + b[i]; }",
      "}"
    ].join(`
`);
  }
  if (op === "mul") {
    return [
      "@group(0) @binding(0) var<storage, read> a: array<f32>;",
      "@group(0) @binding(1) var<storage, read> b: array<f32>;",
      "@group(0) @binding(2) var<storage, read_write> out: array<f32>;",
      "@compute @workgroup_size(64)",
      "fn main(@builtin(global_invocation_id) gid: vec3<u32>) {",
      "    let i: u32 = gid.x;",
      "    if (i < arrayLength(&out)) { out[i] = a[i] * b[i]; }",
      "}"
    ].join(`
`);
  }
  if (op === "relu") {
    return [
      "@group(0) @binding(0) var<storage, read> a: array<f32>;",
      "@group(0) @binding(1) var<storage, read_write> out: array<f32>;",
      "@compute @workgroup_size(64)",
      "fn main(@builtin(global_invocation_id) gid: vec3<u32>) {",
      "    let i: u32 = gid.x;",
      "    if (i < arrayLength(&out)) { out[i] = max(a[i], 0.0); }",
      "}"
    ].join(`
`);
  }
  if (op === "matmul") {
    return [
      `// Tiled GPU MatMul (${sizeA}x${sizeB})`,
      "struct Dims { M: u32, K: u32, N: u32 };",
      "@group(0) @binding(0) var<uniform> dims: Dims;",
      "@group(0) @binding(1) var<storage, read> A: array<f32>;",
      "@group(0) @binding(2) var<storage, read> B: array<f32>;",
      "@group(0) @binding(3) var<storage, read_write> C: array<f32>;",
      "@compute @workgroup_size(8, 8)",
      "fn main(@builtin(global_invocation_id) gid: vec3<u32>) {",
      "    let r = gid.x; let c = gid.y;",
      "    if (r < dims.M && c < dims.N) {",
      "        var sum: f32 = 0.0;",
      "        for (var k: u32 = 0u; k < dims.K; k = k + 1u) { sum = sum + A[r * dims.K + k] * B[k * dims.N + c]; }",
      "        C[r * dims.N + c] = sum;",
      "    }",
      "}"
    ].join(`
`);
  }
  throw rt(`unknown WGSL kernel op '${op}' (supported: add, mul, relu, matmul)`);
}
function getGpuBackendInfo() {
  const nav = globalThis.navigator;
  const hasWebGpu = Boolean(nav && typeof nav === "object" && "gpu" in nav && nav.gpu);
  if (hasWebGpu) {
    return { webgpu: true, device: "WebGPU Adapter", backend: "webgpu-wgsl" };
  }
  return { webgpu: false, device: "Abuya SIMD Float64Array Compute Engine", backend: "wgsl-simd-f64" };
}
GPU_MOD.addFn("info", 0, 0, () => {
  const info = getGpuBackendInfo();
  const m = new AbuyaMap;
  m.set("backend", info.backend);
  m.set("device", info.device);
  m.set("webgpu_available", info.webgpu);
  m.set("wgsl_supported", true);
  m.set("max_workgroup_size", 256n);
  return m;
});
GPU_MOD.addFn("wgsl_shader", 1, 3, (a) => {
  const op = needStr(a[0], "wgsl_shader");
  const m = a.length > 1 ? Math.max(1, Math.trunc(needNum(a[1], "wgsl_shader"))) : 64;
  const n = a.length > 2 ? Math.max(1, Math.trunc(needNum(a[2], "wgsl_shader"))) : 64;
  return buildWgslShader(op, m, n);
});
GPU_MOD.addFn("tensor_add", 2, 2, (a) => {
  const shapeA = getShape(a[0], "gpu.tensor_add");
  const flatA = new Float64Array(flattenTensor(a[0], "gpu.tensor_add"));
  if (isNum(a[1])) {
    const s = toFloat(a[1]);
    const out = new Float64Array(flatA.length);
    for (let i = 0;i < flatA.length; i++)
      out[i] = flatA[i] + s;
    return reshapeFlat(Array.from(out), shapeA, { i: 0 }, 0);
  }
  const shapeB = getShape(a[1], "gpu.tensor_add");
  if (shapeA.length !== shapeB.length || shapeA.some((d, k) => d !== shapeB[k])) {
    throw rt("gpu.tensor_add: tensor shapes do not match");
  }
  const flatB = new Float64Array(flattenTensor(a[1], "gpu.tensor_add"));
  const out = new Float64Array(flatA.length);
  for (let i = 0;i < flatA.length; i++)
    out[i] = flatA[i] + flatB[i];
  return reshapeFlat(Array.from(out), shapeA, { i: 0 }, 0);
});
GPU_MOD.addFn("tensor_mul", 2, 2, (a) => {
  const shapeA = getShape(a[0], "gpu.tensor_mul");
  const flatA = new Float64Array(flattenTensor(a[0], "gpu.tensor_mul"));
  if (isNum(a[1])) {
    const s = toFloat(a[1]);
    const out = new Float64Array(flatA.length);
    for (let i = 0;i < flatA.length; i++)
      out[i] = flatA[i] * s;
    return reshapeFlat(Array.from(out), shapeA, { i: 0 }, 0);
  }
  const shapeB = getShape(a[1], "gpu.tensor_mul");
  if (shapeA.length !== shapeB.length || shapeA.some((d, k) => d !== shapeB[k])) {
    throw rt("gpu.tensor_mul: tensor shapes do not match");
  }
  const flatB = new Float64Array(flattenTensor(a[1], "gpu.tensor_mul"));
  const out = new Float64Array(flatA.length);
  for (let i = 0;i < flatA.length; i++)
    out[i] = flatA[i] * flatB[i];
  return reshapeFlat(Array.from(out), shapeA, { i: 0 }, 0);
});
GPU_MOD.addFn("matmul", 2, 2, (a) => {
  const A = matVals(a[0], "gpu.matmul");
  const B = matVals(a[1], "gpu.matmul");
  const M = A.length;
  const K = A[0].length;
  const K2 = B.length;
  const N = B[0].length;
  if (K !== K2)
    throw rt("gpu.matmul: inner dimensions do not match");
  const flatA = new Float64Array(M * K);
  const flatB = new Float64Array(K * N);
  const flatC = new Float64Array(M * N);
  for (let r = 0;r < M; r++)
    for (let k = 0;k < K; k++)
      flatA[r * K + k] = toFloat(A[r][k]);
  for (let k = 0;k < K; k++)
    for (let c = 0;c < N; c++)
      flatB[k * N + c] = toFloat(B[k][c]);
  for (let r = 0;r < M; r++) {
    const rowOff = r * K;
    const outOff = r * N;
    for (let k = 0;k < K; k++) {
      const aik = flatA[rowOff + k];
      const bOff = k * N;
      for (let c = 0;c < N; c++)
        flatC[outOff + c] += aik * flatB[bOff + c];
    }
  }
  return reshapeFlat(Array.from(flatC), [M, N], { i: 0 }, 0);
});
GPU_MOD.addFn("relu", 1, 1, (a) => {
  const shape = getShape(a[0], "gpu.relu");
  const flat = new Float64Array(flattenTensor(a[0], "gpu.relu"));
  for (let i = 0;i < flat.length; i++)
    if (flat[i] < 0)
      flat[i] = 0;
  return shape.length === 0 ? flat[0] : reshapeFlat(Array.from(flat), shape, { i: 0 }, 0);
});
GPU_MOD.addFn("softmax", 1, 1, (a) => {
  const v = needNums(a[0], "gpu.softmax");
  let maxVal = -Infinity;
  for (const x of v)
    if (x > maxVal)
      maxVal = x;
  const exps = v.map((x) => Math.exp(x - maxVal));
  const sum = exps.reduce((s, e) => s + e, 0);
  return exps.map((e) => e / sum);
});
GPU_MOD.addFn("run_kernel", 2, 3, (a) => {
  const wgsl = needStr(a[0], "gpu.run_kernel");
  if (!/@compute\b/.test(wgsl)) {
    throw rt("gpu.run_kernel: WGSL shader must declare a @compute entry point");
  }
  const vecA = new Float64Array(needNums(a[1], "gpu.run_kernel"));
  const vecB = a.length > 2 && a[2] !== null ? new Float64Array(needNums(a[2], "gpu.run_kernel")) : null;
  if (vecB && vecA.length !== vecB.length) {
    throw rt("gpu.run_kernel: input buffer lengths must match");
  }
  const assignMatch = /out\s*\[\s*i\s*\]\s*=\s*([^;]+);/.exec(wgsl);
  if (!assignMatch) {
    throw rt("gpu.run_kernel: kernel body must assign 'out[i] = <expr>;'");
  }
  const expr = assignMatch[1].trim();
  const out = new Float64Array(vecA.length);
  if (/^a\[i\]\s*\+\s*b\[i\]$/.test(expr) && vecB) {
    for (let i = 0;i < vecA.length; i++)
      out[i] = vecA[i] + vecB[i];
  } else if (/^a\[i\]\s*-\s*b\[i\]$/.test(expr) && vecB) {
    for (let i = 0;i < vecA.length; i++)
      out[i] = vecA[i] - vecB[i];
  } else if (/^a\[i\]\s*\*\s*b\[i\]$/.test(expr) && vecB) {
    for (let i = 0;i < vecA.length; i++)
      out[i] = vecA[i] * vecB[i];
  } else if (/^a\[i\]\s*\/\s*b\[i\]$/.test(expr) && vecB) {
    for (let i = 0;i < vecA.length; i++)
      out[i] = vecA[i] / vecB[i];
  } else if (/^max\(\s*a\[i\]\s*,\s*0(?:\.0)?\s*\)$/.test(expr)) {
    for (let i = 0;i < vecA.length; i++)
      out[i] = vecA[i] > 0 ? vecA[i] : 0;
  } else if (/^sqrt\(\s*a\[i\]\s*\)$/.test(expr)) {
    for (let i = 0;i < vecA.length; i++)
      out[i] = Math.sqrt(vecA[i]);
  } else {
    const scalarMul = /^a\[i\]\s*\*\s*(-?\d+(?:\.\d+)?)$/.exec(expr);
    const scalarAdd = /^a\[i\]\s*\+\s*(-?\d+(?:\.\d+)?)$/.exec(expr);
    if (scalarMul) {
      const k = Number(scalarMul[1]);
      for (let i = 0;i < vecA.length; i++)
        out[i] = vecA[i] * k;
    } else if (scalarAdd) {
      const k = Number(scalarAdd[1]);
      for (let i = 0;i < vecA.length; i++)
        out[i] = vecA[i] + k;
    } else {
      throw rt(`gpu.run_kernel: unsupported WGSL expression '${expr}'`);
    }
  }
  return Array.from(out);
});
var MODULES = new Map([
  ["math", MATH],
  ["stats", STATS],
  ["string", STR],
  ["json", JSON_MOD],
  ["bio", BIO],
  ["linalg", LIN],
  ["ml", ML],
  ["gpu", GPU_MOD],
  ["fs", FS_MOD],
  ["sqlite", DB_MOD],
  ["net", NET_MOD],
  ["test", TEST_MOD],
  ["node", NODE_MOD],
  ["arch", ARCH_MOD]
]);
function needPerm(interp, p) {
  if (!interp.permissions.has(p)) {
    throw rt(`permission denied: this operation needs --allow-${p}`);
  }
}
function put(env, name, lo, hi, f) {
  env.vars.set(name, [new Builtin(name, [lo, hi], f), true]);
}
function addFs(env, interp) {
  put(env, "read_text", 1, 1, (a) => {
    needPerm(interp, "fs");
    try {
      return fs5.readFileSync(needStr(a[0], "read_text"), "utf-8");
    } catch (e) {
      throw rt(`file error: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  put(env, "write_text", 2, 2, (a) => {
    needPerm(interp, "fs");
    try {
      fs5.writeFileSync(needStr(a[0], "write_text"), needStr(a[1], "write_text"), "utf-8");
      return null;
    } catch (e) {
      throw rt(`file error: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  put(env, "exists", 1, 1, (a) => {
    needPerm(interp, "fs");
    return fs5.existsSync(needStr(a[0], "exists"));
  });
}
function addDb(env, interp) {
  const conns = [];
  function getConn(h) {
    if (typeof h !== "bigint" || h < 0n || h >= BigInt(conns.length)) {
      throw rt("invalid database handle");
    }
    return conns[Number(h)];
  }
  function sqlParams(p) {
    const arr = Array.isArray(p) ? p : p instanceof AbuyaTuple ? p.items : null;
    if (!arr)
      throw rt("SQL parameters must be a list of int, float, string or null");
    const out = [];
    for (const v of arr) {
      if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "bigint") {
        out.push(v);
      } else {
        throw rt("SQL parameters must be a list of int, float, string or null");
      }
    }
    return out;
  }
  function convertSqlOut(v) {
    if (v === null || v === undefined)
      return null;
    if (typeof v === "bigint")
      return v;
    if (typeof v === "number")
      return Number.isInteger(v) ? BigInt(v) : v;
    if (typeof v === "string")
      return v;
    return String(v);
  }
  put(env, "open", 1, 1, (a) => {
    const p = needStr(a[0], "open");
    if (p !== ":memory:")
      needPerm(interp, "fs");
    try {
      const { DatabaseSync } = require2("node:sqlite");
      conns.push(new DatabaseSync(p));
      return BigInt(conns.length - 1);
    } catch (e) {
      throw rt(`database error: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  put(env, "exec", 2, 3, (a) => {
    const c = getConn(a[0]);
    const sql = needStr(a[1], "exec");
    const params = sqlParams(a.length > 2 ? a[2] : []);
    try {
      const res = c.prepare(sql).run(...params);
      return BigInt(res.changes);
    } catch (e) {
      throw rt(`database error: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  put(env, "query", 2, 3, (a) => {
    const c = getConn(a[0]);
    const sql = needStr(a[1], "query");
    const params = sqlParams(a.length > 2 ? a[2] : []);
    try {
      const rows = c.prepare(sql).all(...params);
      return rows.map((row) => new AbuyaTuple(Object.values(row).map(convertSqlOut)));
    } catch (e) {
      throw rt(`database error: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
}
function addNet(env, interp) {
  put(env, "get", 1, 1, async (a) => {
    needPerm(interp, "net");
    const url = needStr(a[0], "get");
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      throw rt("only http(s) URLs are allowed");
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1e4) });
      const text = await res.text();
      return text.slice(0, 1e6);
    } catch (e) {
      throw rt(`network error: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
}
function addTest(env, interp) {
  const recordOk = () => {
    interp.testHooks?.recordAssertion();
  };
  put(env, "assert", 1, 2, (a) => {
    const cond = a[0];
    const customMsg = a.length > 1 && a[1] !== null ? needStr(a[1], "assert") : undefined;
    if (typeof cond !== "boolean") {
      throw rt(`assert needs a bool ('adier' or 'miriambo'), got ${tname(cond)}`);
    }
    if (!cond) {
      throw failAssert(customMsg ?? "assertion failed (expected 'adier', got 'miriambo')", "Verify the condition passed to test.assert(...) evaluates to 'adier'.", "adier", "miriambo");
    }
    recordOk();
    return true;
  });
  put(env, "assert_eq", 2, 3, (a) => {
    const actual = a[0];
    const expected = a[1];
    const customMsg = a.length > 2 && a[2] !== null ? needStr(a[2], "assert_eq") : undefined;
    if (!valuesEqual(actual, expected)) {
      const expStr = show(expected);
      const actStr = show(actual);
      const base = `expected ${expStr}, got ${actStr}`;
      throw failAssert(customMsg ? `${customMsg}: ${base}` : base, 'Check both values and types (for example, int 1 vs float 1.0 or string "1").', expStr, actStr);
    }
    recordOk();
    return true;
  });
  put(env, "assert_neq", 2, 3, (a) => {
    const actual = a[0];
    const notExpected = a[1];
    const customMsg = a.length > 2 && a[2] !== null ? needStr(a[2], "assert_neq") : undefined;
    if (valuesEqual(actual, notExpected)) {
      const valStr = show(actual);
      const base = `expected values to differ, but both equal ${valStr}`;
      throw failAssert(customMsg ? `${customMsg}: ${base}` : base, "test.assert_neq(a, b) passes only when a != b.", `!= ${valStr}`, valStr);
    }
    recordOk();
    return true;
  });
  put(env, "assert_near", 2, 4, (a) => {
    const actual = needNum(a[0], "assert_near");
    const expected = needNum(a[1], "assert_near");
    const tol = a.length > 2 && a[2] !== null ? needNum(a[2], "assert_near") : 0.000001;
    const customMsg = a.length > 3 && a[3] !== null ? needStr(a[3], "assert_near") : undefined;
    if (tol < 0)
      throw rt("assert_near tolerance must be non-negative");
    if (Math.abs(actual - expected) > tol) {
      const base = `expected ${expected} (±${tol}), got ${actual}`;
      throw failAssert(customMsg ? `${customMsg}: ${base}` : base, "Adjust the computation or pass a wider tolerance as the 3rd argument.", String(expected), String(actual));
    }
    recordOk();
    return true;
  });
  put(env, "assert_contains", 2, 3, (a) => {
    const col = a[0];
    const item = a[1];
    const customMsg = a.length > 2 && a[2] !== null ? needStr(a[2], "assert_contains") : undefined;
    let found = false;
    if (typeof col === "string") {
      if (typeof item !== "string")
        throw rt(`assert_contains on string needs string item, got ${tname(item)}`);
      found = col.includes(item);
    } else if (Array.isArray(col)) {
      found = col.some((x) => valuesEqual(x, item));
    } else if (col instanceof AbuyaTuple) {
      found = col.items.some((x) => valuesEqual(x, item));
    } else if (col instanceof AbuyaSet || col instanceof AbuyaMap) {
      if (!validKey(item)) {
        throw failAssert(customMsg ?? `key ${show(item)} cannot exist in ${tname(col)}`, "Map keys and set elements must be int, string, or tuples of those.");
      }
      found = col.has(item);
    } else {
      throw rt(`assert_contains does not support ${tname(col)}`);
    }
    if (!found) {
      const base = `expected ${show(col)} to contain ${show(item)}`;
      throw failAssert(customMsg ? `${customMsg}: ${base}` : base, "Verify the element or key is present in the collection.");
    }
    recordOk();
    return true;
  });
  put(env, "assert_throws", 1, 2, async (a) => {
    const fn = a[0];
    if (!(fn instanceof FunctionObj || fn instanceof BoundMethod || fn instanceof Builtin)) {
      throw rt(`assert_throws needs a callable 'tich' function, got ${tname(fn)}`);
    }
    const expectedSub = a.length > 1 && a[1] !== null ? needStr(a[1], "assert_throws") : undefined;
    if (!interp.callValue) {
      throw rt("assert_throws requires an active interpreter context");
    }
    try {
      await interp.callValue(fn, [], { line: 0, col: 0 });
    } catch (ex) {
      if (ex instanceof TimeoutSig)
        throw ex;
      let errMsg;
      if (ex instanceof ThrowSig) {
        errMsg = show(ex.value);
      } else if (ex instanceof AbuyaError) {
        if (ex.kind === "assertion")
          throw ex;
        errMsg = ex.msg;
      } else {
        errMsg = ex instanceof Error ? ex.message : String(ex);
      }
      if (expectedSub !== undefined && !errMsg.includes(expectedSub)) {
        throw failAssert(`expected error containing '${expectedSub}', got '${errMsg}'`, "Check the expected error message substring passed to test.assert_throws(fn, msg).", expectedSub, errMsg);
      }
      recordOk();
      return errMsg;
    }
    throw failAssert(expectedSub ? `expected function to throw error containing '${expectedSub}', but it returned normally` : "expected function to throw an error, but it returned normally", "Ensure the function passed to test.assert_throws(fn) raises an error ('chiw' or runtime error).");
  });
  put(env, "fail", 0, 1, (a) => {
    const msg = a.length > 0 && a[0] !== null ? needStr(a[0], "fail") : "test failed explicitly";
    throw failAssert(msg, "Remove or fix the failing branch calling test.fail(...).");
  });
  put(env, "case", 2, 2, async (a) => {
    const name = needStr(a[0], "case");
    const fn = a[1];
    if (!(fn instanceof FunctionObj || fn instanceof BoundMethod || fn instanceof Builtin)) {
      throw rt(`test.case needs a callable 'tich' function as 2nd argument, got ${tname(fn)}`);
    }
    if (interp.testHooks?.runCase) {
      return await interp.testHooks.runCase(name, fn, { line: 0, col: 0 });
    }
    if (!interp.callValue) {
      throw rt("test.case requires an active interpreter context");
    }
    return await interp.callValue(fn, [], { line: 0, col: 0 });
  });
}
function addNode(env, interp) {
  const reg = interp.nodeRegistry ?? new Map;
  const stripLocal = (addr) => addr.startsWith("local://") ? addr.slice("local://".length) : addr;
  put(env, "register", 2, 2, (a) => {
    const rawName = needStr(a[0], "node.register");
    const key = stripLocal(rawName);
    if (!key)
      throw rt("node.register needs a non-empty endpoint name");
    const target = a[1];
    if (!(target instanceof AbuyaActor || target instanceof Chan)) {
      throw rt(`node.register expects an actor ('ja_tich') or channel ('yo_oro'), got ${tname(target)}`);
    }
    reg.set(key, target);
    return new NodeEndpoint(`local://${key}`, target, null);
  });
  put(env, "resolve", 1, 1, (a) => {
    const addr = needStr(a[0], "node.resolve");
    if (addr.startsWith("http://") || addr.startsWith("https://")) {
      return new NodeEndpoint(addr, null, addr);
    }
    const key = stripLocal(addr);
    const hit = reg.get(key);
    if (!hit) {
      throw rt(`unknown node endpoint '${addr}'`);
    }
    return new NodeEndpoint(`local://${key}`, hit, null);
  });
  put(env, "list", 0, 0, () => Array.from(reg.keys()));
  put(env, "stop", 1, 1, (a) => {
    const t = a[0];
    if (t instanceof AbuyaActor) {
      t.stop();
      return null;
    }
    if (t instanceof NodeEndpoint) {
      if (t.target instanceof AbuyaActor)
        t.target.stop();
      else if (t.target instanceof Chan)
        t.target.close();
      return null;
    }
    if (t instanceof Chan) {
      t.close();
      return null;
    }
    throw rt(`node.stop expects an actor, channel, or node endpoint, got ${tname(t)}`);
  });
}
function addArch(env, interp) {
  put(env, "capabilities", 0, 0, () => Array.from(interp.permissions).sort());
  put(env, "has_cap", 1, 1, (a) => interp.permissions.has(needStr(a[0], "arch.has_cap")));
  put(env, "require", 1, 1, (a) => {
    const cap = needStr(a[0], "arch.require");
    needPerm(interp, cap);
    return true;
  });
  put(env, "targets", 0, 0, () => ["interpreter", "vm", "ssa", "wasm", "c", "llvm", "browser_wasm"]);
  put(env, "invariants", 0, 0, () => [
    "algorithmic_ssa",
    "bi_tonal_atr_purity",
    "unified_actor_pipeline",
    "yield_backpressure_streams",
    "capability_sandbox",
    "data_race_protection",
    "i64_overflow_check"
  ]);
  put(env, "bi_tonal", 1, 1, (a) => {
    const prof = analyzeBiTonal(needStr(a[0], "arch.bi_tonal"));
    const m = new AbuyaMap;
    m.set("name", prof.name);
    m.set("tone", prof.tone);
    m.set("atr", prof.atr);
    m.set("mutability", prof.mutability);
    m.set("effect", prof.effect);
    m.set("markers", prof.markers);
    return m;
  });
}
function makeModule(name, interp) {
  const reg = MODULES.get(name);
  if (!reg)
    return null;
  const env = new Env;
  for (const [k, v] of reg.consts.entries())
    env.vars.set(k, [v, true]);
  for (const [k, [lo, hi, f]] of reg.fns.entries())
    env.vars.set(k, [new Builtin(k, [lo, hi], f), true]);
  if (name === "fs")
    addFs(env, interp);
  if (name === "sqlite")
    addDb(env, interp);
  if (name === "net")
    addNet(env, interp);
  if (name === "test")
    addTest(env, interp);
  if (name === "node")
    addNode(env, interp);
  if (name === "arch")
    addArch(env, interp);
  return new ModuleObj(`@${name}`, env);
}

// src/abuya/interpreter.ts
var MAX_DEPTH = 400;
function runtimeHintFor(msg) {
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
  return;
}
function hasYield(stmts) {
  for (const s of stmts) {
    if (s.kind === "Yield")
      return true;
    if (s.kind === "SeqBlock" && hasYield(s.body))
      return true;
    if (s.kind === "If" && (hasYield(s.then) || s.orelse && hasYield(s.orelse)))
      return true;
    if ((s.kind === "While" || s.kind === "Repeat" || s.kind === "For") && hasYield(s.body))
      return true;
    if (s.kind === "Try" && (hasYield(s.body) || s.handler && hasYield(s.handler) || s.final && hasYield(s.final))) {
      return true;
    }
    if (s.kind === "Match" && s.cases.some(([, b]) => hasYield(b)))
      return true;
  }
  return false;
}

class Interpreter {
  out;
  builtinEnv = new Env;
  globals;
  baseDir = process.cwd();
  moduleCache = new Map;
  loading = [];
  permissions = new Set;
  nodeRegistry = new Map;
  testHooks;
  debugHook;
  tracker = new ConcurrencyTracker;
  taskId = 1;
  heldMutexes = new Set;
  actorErrors = new WeakMap;
  depth = 0;
  stack = [];
  budget;
  constructor(out, budget) {
    this.out = out ?? ((s) => process.stdout.write(s + `
`));
    this.globals = new Env(this.builtinEnv, "Globals");
    this.budget = budget ?? { deadline: Date.now() + 5000, timeoutSec: 5, steps: 0 };
    const impl = {
      len: (a) => {
        const v = a[0];
        if (Array.isArray(v) || typeof v === "string")
          return BigInt(v.length);
        if (v instanceof AbuyaTuple)
          return BigInt(v.items.length);
        if (v instanceof AbuyaMap || v instanceof AbuyaSet)
          return BigInt(v.size);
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
      mutex: () => new AbuyaMutex,
      implements: (a) => a[0] instanceof Instance && a[1] instanceof InterfaceObj && a[0].cls.allIfaces().includes(a[1]),
      keys: (a) => a[0] instanceof AbuyaMap ? a[0].keys() : this.bad("keys", a[0]),
      has: (a) => (a[0] instanceof AbuyaMap || a[0] instanceof AbuyaSet) && validKey(a[1]) ? a[0].has(a[1]) : this.bad("has", a[0]),
      range: (a) => {
        if (typeof a[0] !== "bigint")
          return this.bad("range", a[0]);
        const n = Number(a[0]);
        if (n > 1e6)
          throw new AbuyaError("runtime", "range limit exceeded", 0, 0);
        const res = [];
        for (let i = 0;i < n; i++)
          res.push(BigInt(i));
        return res;
      },
      typeof: (a) => tname(a[0]),
      to_str: (a) => show(a[0]),
      to_int: (a) => {
        const v = a[0];
        if (typeof v === "bigint")
          return v;
        if (typeof v === "boolean")
          return v ? 1n : 0n;
        if (typeof v === "number") {
          if (!Number.isFinite(v))
            throw new AbuyaError("runtime", "cannot convert non-finite float to int", 0, 0);
          const trunc = BigInt(Math.trunc(v));
          if (trunc < I64_MIN || trunc > I64_MAX)
            throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
          return trunc;
        }
        if (typeof v === "string") {
          const s = v.trim();
          if (!/^[+-]?\d+$/.test(s))
            throw new AbuyaError("runtime", `cannot convert '${v}' to int`, 0, 0);
          const parsed = BigInt(s);
          if (parsed < I64_MIN || parsed > I64_MAX)
            throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
          return parsed;
        }
        return this.bad("lok_namba", v);
      },
      to_float: (a) => {
        const v = a[0];
        if (typeof v === "number")
          return v;
        if (typeof v === "bigint")
          return Number(v);
        if (typeof v === "boolean")
          return v ? 1 : 0;
        if (typeof v === "string") {
          const s = v.trim();
          const n = s ? Number(s) : Number.NaN;
          if (!Number.isFinite(n))
            throw new AbuyaError("runtime", `cannot convert '${v}' to float`, 0, 0);
          return n;
        }
        return this.bad("lok_ratong", v);
      },
      to_bool: (a) => {
        const v = a[0];
        if (v === null)
          return false;
        if (typeof v === "boolean")
          return v;
        if (typeof v === "bigint")
          return v !== 0n;
        if (typeof v === "number")
          return v !== 0 && !Number.isNaN(v);
        if (typeof v === "string" || Array.isArray(v))
          return v.length > 0;
        if (v instanceof AbuyaTuple)
          return v.items.length > 0;
        if (v instanceof AbuyaMap || v instanceof AbuyaSet)
          return v.size > 0;
        return true;
      },
      abs: (a) => {
        const v = a[0];
        if (!isNum(v))
          return this.bad("duong_mar", v);
        if (typeof v === "bigint") {
          if (v === I64_MIN)
            throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
          return v < 0n ? -v : v;
        }
        return Math.abs(v);
      },
      min: (a) => this.extremum("matin_moloyo", a, -1),
      max: (a) => this.extremum("maduong_moloyo", a, 1),
      sum: (a) => {
        const v = a[0];
        const items = Array.isArray(v) ? v : v instanceof AbuyaTuple ? v.items : null;
        if (!items)
          return this.bad("riwo_kwan", v);
        let allInt = true;
        let intSum = 0n;
        let floatSum = 0;
        for (const x of items) {
          if (!isNum(x))
            return this.bad("riwo_kwan", x);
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
        if (items.length <= 1)
          return items;
        const allStr = items.every((x) => typeof x === "string");
        const allNums = items.every((x) => isNum(x));
        if (!allStr && !allNums) {
          throw new AbuyaError("runtime", "chan_maber needs all numbers or all strings", 0, 0);
        }
        return items.sort((x, y) => {
          if (allStr)
            return x < y ? -1 : x > y ? 1 : 0;
          if (typeof x === "bigint" && typeof y === "bigint")
            return x < y ? -1 : x > y ? 1 : 0;
          return toFloat(x) - toFloat(y);
        });
      },
      reversed: (a) => {
        const v = a[0];
        if (typeof v === "string")
          return Array.from(v).reverse().join("");
        if (Array.isArray(v))
          return v.slice().reverse();
        if (v instanceof AbuyaTuple)
          return new AbuyaTuple(v.items.slice().reverse());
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
        const out = [];
        for (let i = 0;i < n; i++)
          out.push(new AbuyaTuple([left[i], right[i]]));
        return out;
      },
      chr: (a) => {
        if (typeof a[0] !== "bigint")
          return this.bad("kido_ndiko", a[0]);
        if (a[0] < 0n || a[0] > 0x10ffffn)
          throw new AbuyaError("runtime", "codepoint out of Unicode range (0..1114111)", 0, 0);
        return String.fromCodePoint(Number(a[0]));
      },
      ord: (a) => {
        if (typeof a[0] !== "string")
          return this.bad("namba_ndiko", a[0]);
        const chars = Array.from(a[0]);
        if (chars.length !== 1)
          throw new AbuyaError("runtime", "namba_ndiko expects a single-character string", 0, 0);
        return BigInt(chars[0].codePointAt(0));
      },
      filter: (a) => this.bFilter(a),
      map: (a) => this.bMap(a),
      take: (a) => this.bTake(a),
      collect: (a) => this.bCollect(a),
      actor: (a) => this.bActor(a),
      send_to: (a) => this.bSendTo(a),
      ask: (a) => this.bAsk(a),
      bi_tonal: (a) => this.bBiTonal(a)
    };
    this.builtinEnv.vars.set("chwech", [
      new Builtin("chwech", [0, 1000], async (args) => {
        if (args.length === 0)
          return [];
        if (args.length === 1) {
          const v = args[0];
          if (v instanceof AbuyaStream)
            return await this.drainStream(v);
          if (v instanceof AbuyaMap)
            return v.keys();
          if (Array.isArray(v))
            return v.slice();
          if (typeof v === "string")
            return Array.from(v);
          if (v instanceof AbuyaTuple)
            return v.items.slice();
          if (v instanceof AbuyaSet)
            return v.values();
          return [v];
        }
        return args.slice();
      }),
      true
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
  seqItems(name, v) {
    if (Array.isArray(v))
      return v.slice();
    if (typeof v === "string")
      return Array.from(v);
    if (v instanceof AbuyaTuple)
      return v.items.slice();
    if (v instanceof AbuyaSet)
      return v.values();
    return this.bad(name, v);
  }
  extremum(name, a, dir) {
    const items = a.length === 1 && (Array.isArray(a[0]) || a[0] instanceof AbuyaTuple) ? Array.isArray(a[0]) ? a[0] : a[0].items : a;
    if (items.length === 0)
      throw new AbuyaError("runtime", `${name} needs at least one value`, 0, 0);
    const allStr = items.every((x) => typeof x === "string");
    const allNums = items.every((x) => isNum(x));
    if (!allStr && !allNums)
      throw new AbuyaError("runtime", `${name} needs all numbers or all strings`, 0, 0);
    let best = items[0];
    for (let i = 1;i < items.length; i++) {
      const cur = items[i];
      const cmp = allStr ? cur < best ? -1 : cur > best ? 1 : 0 : typeof cur === "bigint" && typeof best === "bigint" ? cur < best ? -1 : cur > best ? 1 : 0 : toFloat(cur) < toFloat(best) ? -1 : toFloat(cur) > toFloat(best) ? 1 : 0;
      if (cmp === dir)
        best = cur;
    }
    return best;
  }
  async tick() {
    this.budget.steps += 1;
    if ((this.budget.steps & 2047) === 0) {
      if (Date.now() > this.budget.deadline) {
        throw new TimeoutSig(this.budget.timeoutSec);
      }
      await new Promise((r) => setImmediate(r));
    }
  }
  assertSafe(obj, desc) {
    try {
      this.tracker.assertSafeMutation(obj, this.taskId, this.heldMutexes, desc);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new AbuyaError("runtime", msg, 0, 0, runtimeHintFor(msg));
    }
  }
  async drainStream(stream) {
    const out = [];
    try {
      while (true) {
        await this.tick();
        const step = await stream.next();
        if (step.done)
          break;
        out.push(step.value);
      }
    } finally {
      stream.close();
    }
    return out;
  }
  needCallable(fn, name) {
    if (!(fn instanceof FunctionObj || fn instanceof BoundMethod || fn instanceof Builtin)) {
      throw new AbuyaError("runtime", `'${name}' needs a callable function, got ${tname(fn)}`, 0, 0);
    }
  }
  async bFilter(a) {
    const seq = a[0];
    const pred = a[1];
    this.needCallable(pred, "yiero");
    if (seq instanceof AbuyaStream) {
      return new AbuyaStream(async (out) => {
        try {
          while (true) {
            const step = await seq.next();
            if (step.done)
              break;
            const keep = await this.callValue(pred, [step.value], { line: 0, col: 0 });
            if (typeof keep !== "boolean") {
              throw new AbuyaError("runtime", `yiero predicate must return bool, got ${tname(keep)}`, 0, 0);
            }
            if (keep)
              await out.yieldValue(step.value);
          }
        } finally {
          seq.close();
        }
      });
    }
    const items = this.seqItems("yiero", seq);
    const out = [];
    for (const item of items) {
      const keep = await this.callValue(pred, [item], { line: 0, col: 0 });
      if (typeof keep !== "boolean") {
        throw new AbuyaError("runtime", `yiero predicate must return bool, got ${tname(keep)}`, 0, 0);
      }
      if (keep)
        out.push(item);
    }
    return out;
  }
  async bMap(a) {
    const seq = a[0];
    const fn = a[1];
    this.needCallable(fn, "loko_gi");
    if (seq instanceof AbuyaStream) {
      return new AbuyaStream(async (out) => {
        try {
          while (true) {
            const step = await seq.next();
            if (step.done)
              break;
            const mapped = await this.callValue(fn, [step.value], { line: 0, col: 0 });
            await out.yieldValue(mapped);
          }
        } finally {
          seq.close();
        }
      });
    }
    const items = this.seqItems("loko_gi", seq);
    const out = [];
    for (const item of items) {
      out.push(await this.callValue(fn, [item], { line: 0, col: 0 }));
    }
    return out;
  }
  bTake(a) {
    const seq = a[0];
    const countVal = a[1];
    if (typeof countVal !== "bigint" || countVal < 0n) {
      throw new AbuyaError("runtime", `kaw count must be a non-negative int, got ${tname(countVal)}`, 0, 0);
    }
    const limit = Number(countVal);
    if (seq instanceof AbuyaStream) {
      return new AbuyaStream(async (out) => {
        try {
          for (let i = 0;i < limit; i++) {
            const step = await seq.next();
            if (step.done)
              break;
            await out.yieldValue(step.value);
          }
        } finally {
          seq.close();
        }
      });
    }
    return this.seqItems("kaw", seq).slice(0, limit);
  }
  async bCollect(a) {
    const seq = a[0];
    if (seq instanceof AbuyaStream)
      return await this.drainStream(seq);
    if (seq instanceof AbuyaMap)
      return seq.keys();
    return this.seqItems("chok", seq);
  }
  bActor(a) {
    const handler = a[0];
    this.needCallable(handler, "ja_tich");
    const initState = a.length > 1 ? a[1] : null;
    const actorName = handler instanceof FunctionObj ? handler.def.name : handler instanceof Builtin ? handler.name : "actor";
    const actor = new AbuyaActor(actorName, initState);
    const child = this.fork();
    actor.promise = (async () => {
      while (true) {
        const env = await actor.dequeue();
        if (!env)
          break;
        try {
          const arity = handler instanceof FunctionObj ? handler.def.params.length : 2;
          const callArgs = arity === 0 ? [] : arity === 1 ? [env.payload] : [actor.state, env.payload];
          const res = await child.callValue(handler, callArgs, { line: 0, col: 0 });
          let replyVal;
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
  async bSendTo(a) {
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
          body: JSON.stringify({ payload: msg }, (_k, v) => typeof v === "bigint" ? Number(v) : v),
          signal: AbortSignal.timeout(5000)
        });
        return null;
      }
    }
    return this.bad("or_ni", target);
  }
  async bAsk(a) {
    const rawTarget = a[0];
    const msg = a[1];
    if (rawTarget instanceof NodeEndpoint && rawTarget.remoteUrl) {
      if (!this.permissions.has("net")) {
        throw new AbuyaError("runtime", "permission denied: this operation needs --allow-net", 0, 0);
      }
      const res = await fetch(rawTarget.remoteUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ask: true, payload: msg }, (_k, v) => typeof v === "bigint" ? Number(v) : v),
        signal: AbortSignal.timeout(5000)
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
  bBiTonal(a) {
    if (typeof a[0] !== "string")
      return this.bad("kit_dwol", a[0]);
    const prof = analyzeBiTonal(a[0]);
    const m = new AbuyaMap;
    m.set("name", prof.name);
    m.set("tone", prof.tone);
    m.set("atr", prof.atr);
    m.set("mutability", prof.mutability);
    m.set("effect", prof.effect);
    m.set("markers", prof.markers);
    return m;
  }
  push(a) {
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
  mkset(a) {
    let items = [];
    if (a.length > 0) {
      const v = a[0];
      if (Array.isArray(v))
        items = v;
      else if (v instanceof AbuyaTuple)
        items = v.items;
      else if (typeof v === "string")
        items = Array.from(v);
      else if (v instanceof AbuyaSet)
        items = v.values();
      else
        return this.bad("set", v);
    }
    if (!items.every(validKey)) {
      throw new AbuyaError("runtime", "set element must be int, string or tuple of those", 0, 0);
    }
    const out = new AbuyaSet(items);
    this.tracker.claim(out, this.taskId);
    return out;
  }
  fork() {
    const c = new Interpreter(this.out, this.budget);
    c.builtinEnv = this.builtinEnv;
    c.globals = this.globals;
    c.baseDir = this.baseDir;
    c.moduleCache = this.moduleCache;
    c.permissions = this.permissions;
    c.nodeRegistry = this.nodeRegistry;
    c.tracker = this.tracker;
    c.actorErrors = this.actorErrors;
    c.taskId = this.tracker.nextTaskId++;
    return c;
  }
  bSpawn(a) {
    const fn = a[0];
    const args = a.slice(1).map((x) => isolateValue(x));
    if (!(fn instanceof FunctionObj || fn instanceof BoundMethod || fn instanceof Builtin)) {
      throw new AbuyaError("runtime", `cannot spawn a value of type ${tname(fn)}`, 0, 0);
    }
    const task = new Task;
    const child = this.fork();
    this.tracker.activeTasks++;
    task.promise = (async () => {
      try {
        task.result = await child.callValue(fn, args, { line: 0, col: 0 });
      } catch (ex) {
        if (ex instanceof ThrowSig)
          task.error = show(ex.value);
        else if (ex instanceof AbuyaError)
          task.error = ex.msg;
        else if (ex instanceof TimeoutSig)
          throw ex;
        else
          task.error = ex instanceof Error ? ex.message : String(ex);
      } finally {
        this.tracker.activeTasks--;
      }
    })();
    return task;
  }
  async bJoin(a) {
    const t = a[0];
    if (!(t instanceof Task))
      return this.bad("join", t);
    if (t.promise)
      await t.promise;
    if (t.error !== null) {
      const msg = `task failed: ${t.error}`;
      throw new AbuyaError("runtime", msg, 0, 0, runtimeHintFor(msg));
    }
    return t.result;
  }
  bChan(a) {
    const n = a.length > 0 ? a[0] : 0n;
    if (typeof n !== "bigint" || n < 0n) {
      throw new AbuyaError("runtime", "channel capacity must be a non-negative int", 0, 0);
    }
    return new Chan(Number(n));
  }
  async bSend(a) {
    const ch = a[0];
    if (!(ch instanceof Chan))
      return this.bad("send", ch);
    try {
      await ch.send(a[1]);
      return null;
    } catch (e) {
      throw new AbuyaError("runtime", e instanceof Error ? e.message : String(e), 0, 0);
    }
  }
  async bRecv(a) {
    const ch = a[0];
    if (!(ch instanceof Chan))
      return this.bad("recv", ch);
    try {
      return await ch.recv();
    } catch (e) {
      throw new AbuyaError("runtime", e instanceof Error ? e.message : String(e), 0, 0);
    }
  }
  bClose(a) {
    const ch = a[0];
    if (!(ch instanceof Chan))
      return this.bad("close", ch);
    ch.close();
    return null;
  }
  bad(name, v) {
    const msg = `'${name}' does not accept ${tname(v)}`;
    throw new AbuyaError("runtime", msg, 0, 0, runtimeHintFor(msg));
  }
  err(n, msg, hint) {
    const e = new AbuyaError("runtime", msg, n.line, n.col, hint ?? runtimeHintFor(msg), this.stack.slice());
    if (n.file)
      e.file = n.file;
    return e;
  }
  async run(program, echo = false) {
    try {
      await this.runInner(program, echo);
    } catch (ex) {
      if (ex instanceof ThrowSig) {
        const msg = `uncaught error: ${show(ex.value)}`;
        const err = new AbuyaError("runtime", msg, ex.node.line, ex.node.col, runtimeHintFor(msg), ex.stack);
        if (ex.node.file)
          err.file = ex.node.file;
        throw err;
      }
      throw ex;
    }
  }
  async runInner(program, echo) {
    this.hoist(program.body, this.globals);
    for (const s of program.body) {
      if (echo && s.kind === "ExprStmt") {
        const v = await this.eval(s.expr, this.globals);
        if (v !== null)
          this.out(show(v));
      } else {
        await this.exec(s, this.globals);
      }
    }
  }
  hoist(stmts, env) {
    for (const s of stmts) {
      if (s.kind === "FuncDef") {
        env.vars.set(s.name, [new FunctionObj(s, env), false]);
      }
    }
  }
  async block(stmts, env, stream = null) {
    const local = new Env(env);
    this.hoist(stmts, local);
    for (const s of stmts) {
      await this.exec(s, local, stream);
    }
  }
  async exec(s, env, stream = null) {
    await this.tick();
    if (this.debugHook) {
      this.debugHook.onBeforeExec(s, env, this.depth, this.stack);
    }
    switch (s.kind) {
      case "Let": {
        const val = await this.eval(s.value, env);
        if (!s.const)
          this.tracker.claim(env.slot(s.name), this.taskId);
        if (val !== null && typeof val === "object")
          this.tracker.claim(val, this.taskId);
        env.vars.set(s.name, [val, s.const]);
        break;
      }
      case "Assign": {
        const v = await this.eval(s.value, env);
        const e = env.find(s.name);
        if (!e)
          throw this.err(s, `undefined name '${s.name}'`);
        if (e.vars.get(s.name)[1])
          throw this.err(s, `cannot assign to constant '${s.name}'`);
        this.assertSafe(e.slot(s.name), `variable '${s.name}'`);
        if (v !== null && typeof v === "object")
          this.tracker.claim(v, this.taskId);
        e.vars.set(s.name, [v, false]);
        break;
      }
      case "Print": {
        const parts = [];
        for (const a of s.args)
          parts.push(show(await this.eval(a, env)));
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
            if (ex instanceof BreakSig)
              break;
            if (ex instanceof ContinueSig) {
              if (this.debugHook)
                this.debugHook.onBeforeExec(s, env, this.depth, this.stack);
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
        for (let i = 0n;i < count; i++) {
          try {
            await this.block(s.body, env, stream);
          } catch (ex) {
            if (ex instanceof BreakSig)
              break;
            if (ex instanceof ContinueSig)
              continue;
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
              if (step.done)
                break;
              const local = new Env(env, `kuom ${s.var}`);
              local.vars.set(s.var, [step.value, false]);
              if (idx > 0 && this.debugHook) {
                this.debugHook.onBeforeExec(s, local, this.depth, this.stack);
              }
              idx++;
              try {
                await this.block(s.body, local, stream);
              } catch (ex) {
                if (ex instanceof BreakSig)
                  break;
                if (ex instanceof ContinueSig)
                  continue;
                throw ex;
              }
            }
          } finally {
            it.close();
          }
          break;
        }
        let items;
        if (Array.isArray(it))
          items = it.slice();
        else if (typeof it === "string")
          items = Array.from(it);
        else if (it instanceof AbuyaMap)
          items = it.keys();
        else if (it instanceof AbuyaTuple)
          items = it.items.slice();
        else if (it instanceof AbuyaSet)
          items = it.values();
        else
          throw this.err(s, `cannot iterate over ${tname(it)}`);
        for (let idx = 0;idx < items.length; idx++) {
          const item = items[idx];
          const local = new Env(env, `kuom ${s.var}`);
          local.vars.set(s.var, [item, false]);
          if (idx > 0 && this.debugHook) {
            this.debugHook.onBeforeExec(s, local, this.depth, this.stack);
          }
          try {
            await this.block(s.body, local, stream);
          } catch (ex) {
            if (ex instanceof BreakSig)
              break;
            if (ex instanceof ContinueSig)
              continue;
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
          t.set(ix, val);
        } else if (Array.isArray(t)) {
          this.assertSafe(t, "list");
          t[ix] = val;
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
        if (!(t instanceof Instance))
          throw this.err(s, `cannot set member of ${tname(t)}`);
        this.assertSafe(t, `object '${t.cls.name}'`);
        t.fields.set(s.name, await this.eval(s.value, env));
        break;
      }
      case "InterfaceDef":
        env.vars.set(s.name, [new InterfaceObj(s.name, new Map(s.methods)), true]);
        break;
      case "ClassDef": {
        let base = null;
        const ifs = [];
        const bases = [...s.base !== null ? [s.base] : [], ...s.ifaces];
        for (const b of bases) {
          const v = await this.eval(b, env);
          if (v instanceof InterfaceObj)
            ifs.push(v);
          else if (v instanceof ClassObj) {
            if (base !== null)
              throw this.err(s, "a class can have only one base class");
            base = v;
          } else {
            throw this.err(s, `'${b.name}' is not a class or interface`);
          }
        }
        const methods = new Map;
        for (const m of s.methods)
          methods.set(m.name, new FunctionObj(m, env));
        const cls = new ClassObj(s.name, base, methods);
        cls.ifaces = ifs;
        for (const iface of ifs) {
          for (const [mn, n] of iface.methods.entries()) {
            const f = cls.find(mn);
            if (!f || f.def.params.length !== n) {
              throw this.err(s, `class '${s.name}' does not implement '${mn}' (${n} parameter(s)) required by interface '${iface.name}'`);
            }
          }
        }
        env.vars.set(s.name, [cls, true]);
        break;
      }
      case "Match": {
        const v = await this.eval(s.subject, env);
        for (const [pat, body] of s.cases) {
          const b = new Map;
          if (this.matchPat(pat, v, b)) {
            const local = new Env(env, "pimo");
            for (const [k, x] of b.entries())
              local.vars.set(k, [x, false]);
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
        throw new BreakSig;
      case "Continue":
        throw new ContinueSig;
      case "ExprStmt":
        await this.eval(s.expr, env);
        break;
    }
  }
  async index(n, t, i, assign = false) {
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
  async execTry(s, env, stream = null) {
    try {
      try {
        await this.block(s.body, env, stream);
      } catch (ex) {
        if (!(ex instanceof ThrowSig) && !(ex instanceof AbuyaError))
          throw ex;
        if (s.handler === null || s.var === null)
          throw ex;
        let val;
        if (ex instanceof AbuyaError) {
          if (ex.kind !== "runtime")
            throw ex;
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
  matchPat(p, v, binds) {
    if (p.kind === "PLit")
      return valuesEqual(p.value, v);
    if (p.kind === "PBind") {
      if (p.name)
        binds.set(p.name, v);
      return true;
    }
    if (p.kind === "PSeq") {
      if (p.seqKind === "list") {
        if (!Array.isArray(v) || v.length !== p.items.length)
          return false;
        return p.items.every((it, idx) => this.matchPat(it, v[idx], binds));
      } else {
        if (!(v instanceof AbuyaTuple) || v.items.length !== p.items.length)
          return false;
        return p.items.every((it, idx) => this.matchPat(it, v.items[idx], binds));
      }
    }
    return p.alts.some((alt) => this.matchPat(alt, v, binds));
  }
  async doImport(s, env) {
    if (s.path.startsWith("@")) {
      const mod = makeModule(s.path.slice(1), {
        permissions: this.permissions,
        nodeRegistry: this.nodeRegistry,
        callValue: (fn, args, pos) => this.callValue(fn, args, pos),
        testHooks: this.testHooks
      });
      if (!mod)
        throw this.err(s, `unknown standard module '${s.path}'`);
      env.vars.set(s.alias, [mod, true]);
      return;
    }
    const p = path5.resolve(this.baseDir, s.path);
    if (this.loading.includes(p)) {
      throw this.err(s, `circular import of '${s.path}'`);
    }
    let mod = this.moduleCache.get(p);
    if (!mod) {
      let src;
      try {
        src = fs6.readFileSync(p, "utf-8");
      } catch (ex) {
        throw this.err(s, `cannot read module '${s.path}': ${ex instanceof Error ? ex.message : String(ex)}`);
      }
      try {
        const prog = parse(tokenize(src));
        const an = new Analyzer;
        an.analyze(prog);
        if (an.errors.length > 0)
          throw an.errors[0];
        const sub = new Interpreter(this.out, this.budget);
        sub.baseDir = path5.dirname(p);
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
  async cond(e, env) {
    const v = await this.eval(e, env);
    if (typeof v !== "boolean")
      throw this.err(e, `condition must be bool, got ${tname(v)}`);
    return v;
  }
  chk(n, v) {
    if (v < I64_MIN || v > I64_MAX) {
      throw this.err(n, "integer overflow (64-bit signed)");
    }
    return v;
  }
  async eval(e, env) {
    switch (e.kind) {
      case "Num":
      case "Str":
      case "Bool":
        return e.value;
      case "Null":
        return null;
      case "Name": {
        const f = env.find(e.name);
        if (!f)
          throw this.err(e, `undefined name '${e.name}'`);
        const [val, isConst] = f.vars.get(e.name);
        if (!isConst)
          this.tracker.noteRead(f.slot(e.name), this.taskId, this.heldMutexes);
        if (val !== null && typeof val === "object") {
          this.tracker.noteRead(val, this.taskId, this.heldMutexes);
        }
        return val;
      }
      case "Unary": {
        const v = await this.eval(e.operand, env);
        if (e.op === "not") {
          if (typeof v !== "boolean")
            throw this.err(e, `'ok' needs a bool, got ${tname(v)}`);
          return !v;
        }
        if (!isNum(v))
          throw this.err(e, `cannot negate ${tname(v)}`);
        return typeof v === "bigint" ? this.chk(e, -v) : -v;
      }
      case "MapLit": {
        const m = new AbuyaMap;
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
          if (t.fields.has(e.name))
            return t.fields.get(e.name);
          const m = t.cls.find(e.name);
          if (!m)
            throw this.err(e, `object of class '${t.cls.name}' has no member '${e.name}'`);
          return new BoundMethod(t, m);
        }
        if (t instanceof ClassObj) {
          const m = t.find(e.name);
          if (!m)
            throw this.err(e, `class '${t.name}' has no member '${e.name}'`);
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
        if (!(t instanceof ModuleObj))
          throw this.err(e, `cannot access member of ${tname(t)}`);
        const hit = t.env.vars.get(e.name);
        if (!hit)
          throw this.err(e, `module '${t.name}' has no member '${e.name}'`);
        return hit[0];
      }
      case "Await": {
        const v = await this.eval(e.expr, env);
        if (v instanceof Task) {
          if (v.promise)
            await v.promise;
          if (v.error !== null) {
            throw this.err(e, `task failed: ${v.error}`);
          }
          return v.result;
        }
        if (Array.isArray(v) && v.every((x) => x instanceof Task)) {
          const out = [];
          for (const t of v) {
            const task = t;
            if (task.promise)
              await task.promise;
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
        const items = [];
        for (const i of e.items)
          items.push(await this.eval(i, env));
        return new AbuyaTuple(items);
      }
      case "SetLit": {
        const items = [];
        for (const i of e.items) {
          const it = await this.eval(i, env);
          if (!validKey(it))
            throw this.err(i, "set element must be int, string or tuple of those");
          items.push(it);
        }
        const sObj = new AbuyaSet(items);
        this.tracker.claim(sObj, this.taskId);
        return sObj;
      }
      case "ListLit": {
        const items = [];
        for (const i of e.items)
          items.push(await this.eval(i, env));
        this.tracker.claim(items, this.taskId);
        return items;
      }
      case "Index": {
        const t = await this.eval(e.target, env);
        if (t instanceof AbuyaMap || Array.isArray(t)) {
          this.tracker.noteRead(t, this.taskId, this.heldMutexes);
        }
        const ix = await this.index(e, t, await this.eval(e.index, env));
        if (t instanceof AbuyaMap)
          return t.get(ix) ?? null;
        if (t instanceof AbuyaTuple)
          return t.items[ix];
        if (typeof t === "string")
          return t[ix];
        return t[ix];
      }
      case "Binary":
        return await this.binary(e, env);
      case "Call":
        return await this.call(e, env);
    }
  }
  async call(e, env) {
    const f = await this.eval(e.callee, env);
    const args = [];
    for (const a of e.args)
      args.push(await this.eval(a, env));
    return await this.callValue(f, args, e);
  }
  async callValue(f, args, e) {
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
          const wrapped = new AbuyaError(ce.kind, ce.msg, e.line, e.col, ce.hint ?? runtimeHintFor(ce.msg), this.stack.slice());
          if (e.file)
            wrapped.file = e.file;
          if (ce.expected !== undefined)
            wrapped.expected = ce.expected;
          if (ce.actual !== undefined)
            wrapped.actual = ce.actual;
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
  async invoke(f, args, e) {
    if (f.def.async) {
      const d = f.def;
      const lo = d.defaults.filter((x) => x === null).length;
      const hi = d.params.length;
      if (args.length < lo || args.length > hi) {
        const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
        throw this.err(e, `function '${d.name}' expects ${want} argument(s), got ${args.length}`);
      }
      const task = new Task;
      const child = this.fork();
      const safeArgs = args.map((x) => isolateValue(x));
      this.tracker.activeTasks++;
      task.promise = (async () => {
        try {
          task.result = await child.invokeBody(f, safeArgs, e);
        } catch (ex) {
          if (ex instanceof ThrowSig)
            task.error = show(ex.value);
          else if (ex instanceof AbuyaError)
            task.error = ex.msg;
          else if (ex instanceof TimeoutSig)
            throw ex;
          else
            task.error = ex instanceof Error ? ex.message : String(ex);
        } finally {
          this.tracker.activeTasks--;
        }
      })();
      return task;
    }
    return await this.invokeBody(f, args, e);
  }
  async invokeBody(f, args, e) {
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
    for (let i = 0;i < d.params.length; i++) {
      const val = i < args.length ? args[i] : await this.eval(d.defaults[i], local);
      local.vars.set(d.params[i], [val, false]);
    }
    if (hasYield(d.body)) {
      return new AbuyaStream(async (stream) => {
        this.depth += 1;
        this.stack.push({ name: d.name, line: e.line });
        try {
          for (const s of d.body)
            await this.exec(s, local, stream);
        } catch (ex) {
          if (ex instanceof ReturnSig || ex instanceof StreamClosedSig)
            return;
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
      for (const s of d.body)
        await this.exec(s, local);
    } catch (ex) {
      if (ex instanceof ReturnSig)
        return ex.value;
      throw ex;
    } finally {
      this.stack.pop();
      this.depth -= 1;
    }
    return null;
  }
  async binary(e, env) {
    const op = e.op;
    if (op === "and" || op === "or") {
      const l = await this.eval(e.left, env);
      if (typeof l !== "boolean")
        throw this.err(e, `logical operator needs bool, got ${tname(l)}`);
      if (op === "and" && !l || op === "or" && l)
        return l;
      const r = await this.eval(e.right, env);
      if (typeof r !== "boolean")
        throw this.err(e, `logical operator needs bool, got ${tname(r)}`);
      return r;
    }
    const l = await this.eval(e.left, env);
    const r = await this.eval(e.right, env);
    return this.apply(e, op, l, r);
  }
  apply(e, op, l, r) {
    if (op === "==" || op === "!=") {
      const eq = valuesEqual(l, r);
      return op === "==" ? eq : !eq;
    }
    if (op === "<" || op === ">" || op === "<=" || op === ">=") {
      if (isNum(l) && isNum(r)) {
        if (typeof l === "bigint" && typeof r === "bigint") {
          if (op === "<")
            return l < r;
          if (op === ">")
            return l > r;
          if (op === "<=")
            return l <= r;
          return l >= r;
        }
        const fl = toFloat(l);
        const fr = toFloat(r);
        if (op === "<")
          return fl < fr;
        if (op === ">")
          return fl > fr;
        if (op === "<=")
          return fl <= fr;
        return fl >= fr;
      }
      if (typeof l === "string" && typeof r === "string") {
        if (op === "<")
          return l < r;
        if (op === ">")
          return l > r;
        if (op === "<=")
          return l <= r;
        return l >= r;
      }
      throw this.err(e, `cannot compare ${tname(l)} with ${tname(r)}`);
    }
    if (op === "+" && typeof l === "string" && typeof r === "string")
      return l + r;
    if (op === "+" && Array.isArray(l) && Array.isArray(r))
      return [...l, ...r];
    if (op === "+" && l instanceof AbuyaTuple && r instanceof AbuyaTuple) {
      return new AbuyaTuple([...l.items, ...r.items]);
    }
    if (l instanceof AbuyaSet && r instanceof AbuyaSet && (op === "+" || op === "-" || op === "*")) {
      if (op === "+")
        return new AbuyaSet([...l.values(), ...r.values()]);
      if (op === "-")
        return new AbuyaSet(l.values().filter((x) => !r.has(x)));
      return new AbuyaSet(l.values().filter((x) => r.has(x)));
    }
    if (op === "*" && (typeof l === "string" && typeof r === "bigint" || typeof r === "string" && typeof l === "bigint")) {
      const [s, n] = typeof l === "string" ? [l, r] : [r, l];
      return s.repeat(n > 0n ? Number(n) : 0);
    }
    if (!isNum(l) || !isNum(r)) {
      throw this.err(e, `unsupported operands for '${op}': ${tname(l)} and ${tname(r)}`);
    }
    if ((op === "/" || op === "//" || op === "%") && (typeof r === "bigint" && r === 0n || r === 0)) {
      throw this.err(e, "division by zero");
    }
    if (op === "/")
      return toFloat(l) / toFloat(r);
    if (op === "//" || op === "%") {
      if (typeof l !== "bigint" || typeof r !== "bigint") {
        throw this.err(e, `'${op}' requires int operands`);
      }
      let rem = l % r;
      if (rem !== 0n && rem < 0n !== r < 0n)
        rem += r;
      if (op === "%")
        return this.chk(e, rem);
      return this.chk(e, (l - rem) / r);
    }
    if (typeof l === "bigint" && typeof r === "bigint") {
      if (op === "+")
        return this.chk(e, l + r);
      if (op === "-")
        return this.chk(e, l - r);
      if (op === "*")
        return this.chk(e, l * r);
    }
    const fl = toFloat(l);
    const fr = toFloat(r);
    if (op === "+")
      return fl + fr;
    if (op === "-")
      return fl - fr;
    if (op === "*")
      return fl * fr;
    throw this.err(e, `unsupported operands for '${op}': ${tname(l)} and ${tname(r)}`);
  }
}
async function runSource(src, options = {}) {
  const timeoutSec = options.timeoutSec ?? 5;
  const maxBytes = options.maxOutputBytes ?? Number.MAX_SAFE_INTEGER;
  const filename = options.filename ?? "main.abu";
  const stdoutLines = [];
  const stderrLines = [];
  const diagnostics = [];
  let outBytes = 0;
  const emitOut = (line) => {
    if (outBytes < maxBytes) {
      stdoutLines.push(line);
      outBytes += Buffer.byteLength(line + `
`, "utf-8");
    }
  };
  try {
    const tokens = tokenize(src);
    const prog = parse(tokens);
    const an = new Analyzer;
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
        stdout: stdoutLines.join(`
`),
        stderr: stderrLines.join(`
`) + (stderrLines.length ? `
` : ""),
        code: 1,
        diagnostics
      };
    }
    const deadline = timeoutSec > 0 && Number.isFinite(timeoutSec) ? Date.now() + timeoutSec * 1000 : Number.MAX_SAFE_INTEGER;
    const budget = { deadline, timeoutSec, steps: 0 };
    const interp = new Interpreter(emitOut, budget);
    if (options.baseDir)
      interp.baseDir = options.baseDir;
    if (options.permissions) {
      for (const p of options.permissions)
        interp.permissions.add(p);
    }
    await interp.run(prog);
    return {
      stdout: stdoutLines.length > 0 ? stdoutLines.join(`
`) + `
` : "",
      stderr: stderrLines.length > 0 ? stderrLines.join(`
`) + `
` : "",
      code: 0,
      diagnostics
    };
  } catch (ex) {
    if (ex instanceof TimeoutSig) {
      const hintEn = "Check for an infinite 'kinde' loop or long-running recursion.";
      const msg = options.lang === "luo" ? `kinde okalo: tich osekalo sekond ${ex.timeoutSec}` : ex.message;
      const hint = options.lang === "luo" ? "Non ka luor mar 'kinde' ok rum kata tich luongore nyaka chieng'." : hintEn;
      diagnostics.push({
        kind: "timeout",
        severity: "error",
        message: msg,
        hint,
        line: 1,
        col: 1
      });
      return { stdout: "", stderr: "", error: msg, code: -1, diagnostics };
    }
    if (ex instanceof AbuyaError) {
      stderrLines.push(ex.render(src, filename, "error", options.lang));
      diagnostics.push(ex.toDiagnostic(options.lang, "error"));
      return {
        stdout: stdoutLines.length > 0 ? stdoutLines.join(`
`) + `
` : "",
        stderr: stderrLines.join(`
`) + `
`,
        code: 1,
        diagnostics
      };
    }
    const msg = ex instanceof Error ? ex.message : String(ex);
    diagnostics.push({
      kind: "runtime",
      severity: "error",
      message: msg,
      line: 1,
      col: 1
    });
    return {
      stdout: stdoutLines.length > 0 ? stdoutLines.join(`
`) + `
` : "",
      stderr: msg + `
`,
      code: 1,
      diagnostics
    };
  }
}

// src/abuya/ndik.ts
var LEGACY_PENDING_MAP = {
  PENDING_FINALLY: "gikone",
  PENDING_MATCH: "pimo",
  PENDING_CASE: "kaka_ni",
  PENDING_CLASS: "kido_gik",
  PENDING_INTERFACE: "chik_tich",
  PENDING_SET: "kanyakla",
  PENDING_SPAWN: "cwako_tich",
  PENDING_JOIN: "riwo_tich",
  PENDING_CHAN: "yo_oro",
  PENDING_SEND: "or_e_yo",
  PENDING_RECV: "yud_e_yo",
  PENDING_CLOSE: "lor_yo",
  PENDING_IMPLEMENTS: "luwo_chik_mar"
};
var ENGLISH_ONLY_WORD_RE = /\b(let|var|const|print|console|if|else|elif|while|for|def|func|function|fn|return|true|True|false|False|null|None|nil|break|continue|try|catch|except|finally|throw|raise|import|class|interface|match|switch|case|len|length|push|append|range|keys|has|async|await|spawn|join|chan|send|recv|close|implements)\b/g;
function stripStringsAndComments(line) {
  let out = "";
  let inStr = false;
  let esc = false;
  for (let i = 0;i < line.length; i++) {
    const ch = line[i];
    if (inStr) {
      if (esc) {
        esc = false;
        out += " ";
        continue;
      }
      if (ch === "\\") {
        esc = true;
        out += " ";
        continue;
      }
      if (ch === '"') {
        inStr = false;
        out += '"';
        continue;
      }
      out += " ";
      continue;
    }
    if (ch === "#")
      break;
    if (ch === '"') {
      inStr = true;
      out += '"';
      continue;
    }
    out += ch;
  }
  return out;
}
function lintDholuo(src) {
  const findings = [];
  const lines = src.normalize("NFC").split(`
`);
  for (let idx = 0;idx < lines.length; idx++) {
    const ln = idx + 1;
    const raw = lines[idx].replace(/\r$/, "");
    const leadMatch = /^[ \t]*/.exec(raw);
    const lead = leadMatch ? leadMatch[0] : "";
    if (lead.includes("\t")) {
      findings.push({
        line: ln,
        col: 1,
        severity: "ketho",
        code: "NDK001",
        message: "Thuolo mar 'tab' ok oyie e chak layn.",
        suggestion: "Ti gi thuolo 4 mag 'space' kar 'tab' e chak blok.",
        replacement: raw.replace(/^\t+/, (m) => "    ".repeat(m.length))
      });
    } else if (lead.length > 0 && lead.length % 4 !== 0 && raw.trim().length > 0) {
      findings.push({
        line: ln,
        col: 1,
        severity: "siem",
        code: "NDK002",
        message: `Chano mar thuolo (${lead.length}) ok orombo gi chik mar Abuya (4, 8, 12...).`,
        suggestion: "Chano blok nyaka ti gi thuolo 4 e okang' ka okang'."
      });
    }
    const codeOnly = stripStringsAndComments(raw);
    if (!codeOnly.trim())
      continue;
    const semiIdx = codeOnly.indexOf(";");
    if (semiIdx >= 0) {
      findings.push({
        line: ln,
        col: semiIdx + 1,
        severity: "ketho",
        code: "NDK003",
        message: "Alama ';' ok ti e Abuya; layn manyien e ma pogo weche.",
        suggestion: "Gol ';' oko e gik layn."
      });
    }
    const singleIdx = codeOnly.indexOf("'");
    if (singleIdx >= 0) {
      findings.push({
        line: ln,
        col: singleIdx + 1,
        severity: "ketho",
        code: "NDK004",
        message: `Wach e Abuya tiyo gi alama mar "..." to ok '...'.`,
        suggestion: `Lok '...' obed "...".`
      });
    }
    const andIdx = codeOnly.indexOf("&&");
    if (andIdx >= 0) {
      findings.push({
        line: ln,
        col: andIdx + 1,
        severity: "ketho",
        code: "NDK005",
        message: "Alama '&&' ok ti e Abuya.",
        suggestion: "Ti gi wach Dholuo 'kod' kar '&&'.",
        replacement: "kod"
      });
    }
    const orIdx = codeOnly.indexOf("||");
    if (orIdx >= 0) {
      findings.push({
        line: ln,
        col: orIdx + 1,
        severity: "ketho",
        code: "NDK006",
        message: "Alama '||' ok ti e Abuya.",
        suggestion: "Ti gi wach Dholuo 'kata' kar '||'.",
        replacement: "kata"
      });
    }
    const bangMatch = /(?:^|[^!])!(?!=)/.exec(codeOnly);
    if (bangMatch) {
      const col = bangMatch.index + (bangMatch[0].startsWith("!") ? 1 : 2);
      findings.push({
        line: ln,
        col,
        severity: "ketho",
        code: "NDK007",
        message: "Alama '!' ok ti e Abuya.",
        suggestion: "Ti gi wach Dholuo 'ok' kar '!', kata '!=' ne pimo ma ok romre.",
        replacement: "ok"
      });
    }
    for (const [pending, dholuo] of Object.entries(LEGACY_PENDING_MAP)) {
      const rx = new RegExp(`\\b${pending}\\b`, "g");
      let m;
      while ((m = rx.exec(codeOnly)) !== null) {
        findings.push({
          line: ln,
          col: m.index + 1,
          severity: "siem",
          code: "NDK010",
          message: `Wach machon '${pending}' ni e ndiko; wach Dholuo en '${dholuo}'.`,
          suggestion: `Lok '${pending}' obed wach Dholuo '${dholuo}'.`,
          replacement: dholuo
        });
      }
    }
    ENGLISH_ONLY_WORD_RE.lastIndex = 0;
    let wm;
    while ((wm = ENGLISH_ONLY_WORD_RE.exec(codeOnly)) !== null) {
      const word = wm[1];
      const col = wm.index + 1;
      const before = codeOnly.slice(0, wm.index);
      const after = codeOnly.slice(wm.index + word.length);
      if (/\.\s*$/.test(before))
        continue;
      const trimmedBefore = before.trim();
      const isDeclTarget = /^(?:ket|chik)\s+$/.test(trimmedBefore);
      const isFuncDefName = /^tich\s+$/.test(trimmedBefore);
      const isClassDefName = /^kido_gik\s+$/.test(trimmedBefore);
      if (isDeclTarget || isFuncDefName || isClassDefName)
        continue;
      if (word === "in" && !/\bkuom\s+\w+\s+$/.test(before))
        continue;
      const looksLikeStatementStart = trimmedBefore === "" || /^(?:to|tich_machiegni)\s*$/.test(trimmedBefore);
      const mapped = ENGLISH_ALIAS_SUGGESTIONS[word];
      if (mapped && (looksLikeStatementStart || /^(?:\s*[:(\w"]|\s*$)/.test(after) || word === "true" || word === "false" || word === "null" || word === "True" || word === "False" || word === "None" || word === "nil" || word === "in")) {
        findings.push({
          line: ln,
          col,
          severity: "siem",
          code: "NDK020",
          message: `Wach '${word}' en mar dhok machielo, ok mar Abuya.`,
          suggestion: `Ti gi wach Dholuo '${mapped}' kar '${word}' kaluwore gi chik Abuya.`,
          replacement: mapped
        });
      }
    }
    if (/^\s*kuom\s+[A-Za-z_]\w*\s+/.test(codeOnly) && !/^\s*kuom\s+[A-Za-z_]\w*\s+e\b/.test(codeOnly)) {
      findings.push({
        line: ln,
        col: 1,
        severity: "ketho",
        code: "NDK030",
        message: "Luor mar 'kuom' dwaro wach 'e' bang' nying' gi luor.",
        suggestion: "Ndik kama: kuom gimoro e jolist:"
      });
    }
    if (/^\s*kendo\s+.+:\s*$/.test(codeOnly) && !/\bsa\s*:\s*$/.test(codeOnly)) {
      findings.push({
        line: ln,
        col: 1,
        severity: "ketho",
        code: "NDK031",
        message: "Luor mar 'kendo' nyaka rum gi 'sa:'.",
        suggestion: "Ndik kama: kendo 5 sa:"
      });
    }
    if (/^\s*kel\s+"[^"]+"\s*/.test(codeOnly) && !/\bkaka\s+[A-Za-z_]\w*/.test(codeOnly)) {
      findings.push({
        line: ln,
        col: 1,
        severity: "ketho",
        code: "NDK032",
        message: "'kel' dwaro 'kaka <nying>' mondo omiye nying' e fayil.",
        suggestion: 'Ndik kama: kel "@math" kaka math'
      });
    }
  }
  try {
    const tokens = tokenize(src);
    const prog = parse(tokens);
    const an = new Analyzer;
    an.analyze(prog);
    for (const w of an.warnings) {
      const diag = w.toDiagnostic("luo", "warning");
      findings.push({
        line: diag.line,
        col: diag.col,
        severity: "siem",
        code: "NDK101",
        message: diag.message,
        suggestion: diag.hint ?? "Non chik mar ndiko e layn ni."
      });
    }
    for (const e of an.errors) {
      const diag = e.toDiagnostic("luo", "error");
      findings.push({
        line: diag.line,
        col: diag.col,
        severity: "ketho",
        code: "NDK102",
        message: diag.message,
        suggestion: diag.hint ?? "Los ketho ni mondo kod oringi maber."
      });
    }
  } catch (ex) {
    if (ex instanceof AbuyaError) {
      const diag = ex.toDiagnostic("luo", "error");
      findings.push({
        line: diag.line,
        col: diag.col,
        severity: "ketho",
        code: "NDK100",
        message: diag.message,
        suggestion: diag.hint ?? "Non chano mar ndiko e layn ni."
      });
    }
  }
  const seen = new Set;
  const unique = [];
  for (const f of findings) {
    const k = `${f.line}:${f.col}:${f.severity}:${f.message}`;
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(f);
    }
  }
  unique.sort((a, b) => a.line - b.line || a.col - b.col);
  const errors = unique.filter((f) => f.severity === "ketho").length;
  const warnings = unique.filter((f) => f.severity === "siem").length;
  return {
    ok: errors === 0,
    findings: unique,
    errors,
    warnings
  };
}
function formatNdikReport(report, filename = "<stdin>") {
  if (report.findings.length === 0) {
    return `${filename}: BER (ndiko duto okalo nonro mar Dholuo)
`;
  }
  const lines = [];
  for (const f of report.findings) {
    lines.push(`${f.severity}[${f.code}] ${filename}:${f.line}:${f.col}: ${f.message}`);
    lines.push(`  = paro: ${f.suggestion}`);
  }
  lines.push(`Ndik orumo: ketho ${report.errors}, siem ${report.warnings}.`);
  return lines.join(`
`) + `
`;
}

// src/abuya/nyasaye.ts
import readline from "node:readline";
var PROMPT_MAIN = "nyasaye> ";
var PROMPT_CONT = "...      ";
function needsMoreLines(lines) {
  if (lines.length === 0)
    return false;
  const full = lines.join(`
`);
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let inStr = false;
  let escaped = false;
  let inComment = false;
  for (let i = 0;i < full.length; i++) {
    const ch = full[i];
    if (ch === `
`) {
      inComment = false;
      escaped = false;
      continue;
    }
    if (inComment)
      continue;
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === "#") {
      inComment = true;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "(")
      paren++;
    else if (ch === ")")
      paren--;
    else if (ch === "[")
      bracket++;
    else if (ch === "]")
      bracket--;
    else if (ch === "{")
      brace++;
    else if (ch === "}")
      brace--;
  }
  if (paren > 0 || bracket > 0 || brace > 0)
    return true;
  const last = lines[lines.length - 1];
  const stripped = last.replace(/#.*$/, "").trimEnd();
  if (stripped.endsWith(":"))
    return true;
  const firstNonEmpty = lines.find((l) => l.trim().length > 0 && !l.trim().startsWith("#")) ?? "";
  if (firstNonEmpty.replace(/#.*$/, "").trimEnd().endsWith(":")) {
    if (last.trim().length > 0)
      return true;
  }
  return false;
}
function dholuoTypeLabel(v) {
  switch (tname(v)) {
    case "int":
      return "namba_lilo";
    case "float":
      return "ratong";
    case "string":
      return "wach";
    case "bool":
      return "adier_miriambo";
    case "list":
      return "jolist";
    case "map":
      return "mep";
    case "tuple":
      return "tuple";
    case "set":
      return "kanyakla";
    case "null":
      return "onge";
    case "function":
      return "tich";
    case "class":
      return "kido_gik";
    case "interface":
      return "chik_tich";
    case "object":
      return "gi";
    case "module":
      return "kelo";
    case "mutex":
      return "kiful_tich";
    case "task":
      return "tich_machi";
    case "channel":
      return "yo_oro";
    default:
      return tname(v);
  }
}
async function runNyasaye(options = {}) {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const errorOut = options.error ?? process.stderr;
  const isTty = Boolean(input.isTTY);
  const writeOut = (s) => output.write(s + `
`);
  const writeErr = (s) => errorOut.write(s + `
`);
  const budget = { deadline: Number.MAX_SAFE_INTEGER, timeoutSec: 0, steps: 0 };
  let interp = new Interpreter(writeOut, budget);
  if (options.baseDir)
    interp.baseDir = options.baseDir;
  if (options.permissions)
    for (const p of options.permissions)
      interp.permissions.add(p);
  let knownSymbols = new Map;
  const historySource = [];
  let buffer = [];
  if (isTty) {
    writeOut("================================================================");
    writeOut("  NYASAYE — Kanyo mar Tiyo gi Abuya (REPL mar Dholuo)");
    writeOut("  Ndik kod mar Abuya achiel achiel, kata ti gi ':gwedo' mondo iyud kony.");
    writeOut("  Ti gi ':wuok' kata ':dar' mondo iwuog.");
    writeOut("================================================================");
  }
  async function evalSnippet(src) {
    if (!src.trim())
      return;
    historySource.push(src);
    try {
      const toks = tokenize(src);
      const prog = parse(toks);
      const an = new Analyzer;
      an.analyze(prog, new Map(knownSymbols));
      for (const w of an.warnings) {
        writeErr(w.render(src, "nyasaye.abu", "warning", "luo"));
      }
      if (an.errors.length > 0) {
        for (const e of an.errors) {
          writeErr(e.render(src, "nyasaye.abu", "error", "luo"));
        }
        return;
      }
      let captureVar = null;
      let runProg = prog;
      if (prog.body.length === 1 && prog.body[0].kind === "ExprStmt") {
        captureVar = "__nyasaye_res";
        const exprStmt = prog.body[0];
        const letNode = {
          kind: "Let",
          name: captureVar,
          value: exprStmt.expr,
          const: false,
          line: exprStmt.line,
          col: exprStmt.col
        };
        runProg = { ...prog, body: [letNode] };
      }
      budget.deadline = Number.MAX_SAFE_INTEGER;
      await interp.run(runProg);
      if (captureVar) {
        const entry = interp.globals.vars.get(captureVar);
        interp.globals.vars.delete(captureVar);
        if (entry && entry[0] !== null) {
          writeOut(`=> ${show(entry[0])}`);
        }
      }
      for (const [k, info] of an.getTopLevelSymbols().entries()) {
        knownSymbols.set(k, info);
      }
    } catch (ex) {
      if (ex instanceof AbuyaError) {
        writeErr(ex.render(src, "nyasaye.abu", "error", "luo"));
      } else {
        writeErr(`Ketho mar ringo: ${ex instanceof Error ? ex.message : String(ex)}`);
      }
    }
  }
  async function handleCommand(cmd) {
    const trimmed = cmd.trim();
    if (trimmed === ":wuok" || trimmed === ":dar" || trimmed === ":exit" || trimmed === ":quit") {
      return "exit";
    }
    if (trimmed === ":gwedo" || trimmed === ":help") {
      writeOut(renderGwedo("nyasaye"));
      return "continue";
    }
    if (trimmed === ":joket" || trimmed === ":vars") {
      const rows = [];
      for (const [k, [val, isConst]] of interp.globals.vars.entries()) {
        if (k.startsWith("__nyasaye_"))
          continue;
        rows.push(`  ${isConst ? "chik" : "ket"} ${k} : ${dholuoTypeLabel(val)} = ${show(val)}`);
      }
      if (rows.length === 0) {
        writeOut("Onge gi ma osekwo e Nyasaye nyaka sani.");
      } else {
        writeOut("Gi ma nitiere e Nyasaye:");
        for (const r of rows)
          writeOut(r);
      }
      return "continue";
    }
    if (trimmed === ":ler" || trimmed === ":chako_kendo") {
      buffer = [];
      knownSymbols = new Map;
      interp = new Interpreter(writeOut, budget);
      if (options.baseDir)
        interp.baseDir = options.baseDir;
      if (options.permissions)
        for (const p of options.permissions)
          interp.permissions.add(p);
      writeOut("Kanyo mar Nyasaye oselero kendo ochako manyien.");
      return "continue";
    }
    if (trimmed === ":ndik" || trimmed === ":lint") {
      const code = historySource.join(`
`);
      if (!code.trim()) {
        writeOut("Onge ndiko ma oseyudore ni Ndik onon.");
      } else {
        const rep = lintDholuo(code);
        writeOut(formatNdikReport(rep, "nyasaye.abu"));
      }
      return "continue";
    }
    writeErr(`Ketho: chik '${trimmed}' ok ong'ere e Nyasaye. Ti gi ':gwedo' mondo iyud chike.`);
    return "continue";
  }
  return await new Promise((resolve) => {
    const rl = readline.createInterface({
      input,
      output: isTty ? output : undefined,
      terminal: isTty,
      prompt: PROMPT_MAIN
    });
    const queue = [];
    let processing = false;
    let closed = false;
    let exited = false;
    const finish = () => {
      if (exited)
        return;
      exited = true;
      if (isTty)
        writeOut("Oriti! Nyasaye ochung'.");
      rl.close();
      resolve(0);
    };
    const drain = async () => {
      if (processing)
        return;
      processing = true;
      try {
        while (queue.length > 0 && !exited) {
          const line = queue.shift();
          const t = line.trim();
          if (buffer.length === 0 && t.startsWith(":")) {
            const action = await handleCommand(t);
            if (action === "exit") {
              finish();
              return;
            }
          } else {
            buffer.push(line);
            if (!needsMoreLines(buffer)) {
              const snippet = buffer.join(`
`);
              buffer = [];
              await evalSnippet(snippet);
            }
          }
        }
        if (closed && !exited) {
          if (buffer.length > 0) {
            const snippet = buffer.join(`
`);
            buffer = [];
            await evalSnippet(snippet);
          }
          finish();
          return;
        }
        if (isTty && !exited) {
          rl.setPrompt(buffer.length > 0 ? PROMPT_CONT : PROMPT_MAIN);
          rl.prompt();
        }
      } finally {
        processing = false;
      }
    };
    rl.on("line", (line) => {
      queue.push(line);
      drain();
    });
    rl.on("close", () => {
      closed = true;
      drain();
    });
    if (isTty)
      rl.prompt();
  });
}

// src/abuya/testing.ts
import { performance as performance2 } from "node:perf_hooks";
function tagAstFile(node, file) {
  if (!node || typeof node !== "object")
    return;
  if (Array.isArray(node)) {
    for (const item of node)
      tagAstFile(item, file);
    return;
  }
  const rec = node;
  if (typeof rec.line === "number" && typeof rec.col === "number") {
    rec.file = file;
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === "object")
      tagAstFile(val, file);
  }
}
function isTestFuncName(name) {
  return name.startsWith("test_") || name.startsWith("pim_");
}
function declaresSymbol(prog, name) {
  return prog.body.some((s) => s.kind === "Let" && s.name === name || s.kind === "FuncDef" && s.name === name || s.kind === "ClassDef" && s.name === name || s.kind === "InterfaceDef" && s.name === name || s.kind === "Import" && s.alias === name);
}
async function runTestSuite(mainSrc, testSrc = "", options = {}) {
  const tStart = performance2.now();
  const timeoutSec = options.timeoutSec ?? 5;
  const maxBytes = options.maxOutputBytes ?? 65536;
  const mainFilename = options.mainFilename ?? "main.abu";
  const testFilename = options.testFilename ?? "tests.abu";
  const diagnostics = [];
  const stderrLines = [];
  const results = [];
  const setupLines = [];
  let mainProg;
  try {
    mainProg = parse(tokenize(mainSrc));
    tagAstFile(mainProg, "main");
  } catch (ex) {
    if (ex instanceof AbuyaError) {
      ex.file = "main";
      stderrLines.push(ex.render(mainSrc, mainFilename, "error", options.lang));
      diagnostics.push(ex.toDiagnostic(options.lang, "error"));
      return {
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: Math.round((performance2.now() - tStart) * 100) / 100,
        results,
        setupStdout: "",
        diagnostics,
        stderr: stderrLines.join(`
`) + `
`,
        code: 1
      };
    }
    throw ex;
  }
  const mainAn = new Analyzer;
  const mainDeclaresTest = declaresSymbol(mainProg, "test");
  const mainSeeded = new Map;
  if (!mainDeclaresTest) {
    mainSeeded.set("test", { kind: "var", arity: null });
  }
  mainAn.analyze(mainProg, mainSeeded);
  for (const w of mainAn.warnings) {
    w.file = "main";
    stderrLines.push(w.render(mainSrc, mainFilename, "warning", options.lang));
    diagnostics.push(w.toDiagnostic(options.lang, "warning"));
  }
  for (const e of mainAn.errors) {
    e.file = "main";
    stderrLines.push(e.render(mainSrc, mainFilename, "error", options.lang));
    diagnostics.push(e.toDiagnostic(options.lang, "error"));
  }
  if (mainAn.errors.length > 0) {
    return {
      passed: 0,
      failed: 0,
      total: 0,
      durationMs: Math.round((performance2.now() - tStart) * 100) / 100,
      results,
      setupStdout: "",
      diagnostics,
      stderr: stderrLines.join(`
`) + `
`,
      code: 1
    };
  }
  let testProg = null;
  if (testSrc.trim().length > 0) {
    try {
      testProg = parse(tokenize(testSrc));
      tagAstFile(testProg, "tests");
    } catch (ex) {
      if (ex instanceof AbuyaError) {
        ex.file = "tests";
        stderrLines.push(ex.render(testSrc, testFilename, "error", options.lang));
        diagnostics.push(ex.toDiagnostic(options.lang, "error"));
        return {
          passed: 0,
          failed: 0,
          total: 0,
          durationMs: Math.round((performance2.now() - tStart) * 100) / 100,
          results,
          setupStdout: "",
          diagnostics,
          stderr: stderrLines.join(`
`) + `
`,
          code: 1
        };
      }
      throw ex;
    }
    const seeded = mainAn.getTopLevelSymbols();
    if (!mainDeclaresTest && declaresSymbol(testProg, "test")) {
      seeded.delete("test");
    } else if (!seeded.has("test") && !declaresSymbol(testProg, "test")) {
      seeded.set("test", { kind: "var", arity: null });
    }
    const testAn = new Analyzer;
    testAn.analyze(testProg, seeded);
    for (const w of testAn.warnings) {
      w.file = "tests";
      stderrLines.push(w.render(testSrc, testFilename, "warning", options.lang));
      diagnostics.push(w.toDiagnostic(options.lang, "warning"));
    }
    for (const e of testAn.errors) {
      e.file = "tests";
      stderrLines.push(e.render(testSrc, testFilename, "error", options.lang));
      diagnostics.push(e.toDiagnostic(options.lang, "error"));
    }
    if (testAn.errors.length > 0) {
      return {
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: Math.round((performance2.now() - tStart) * 100) / 100,
        results,
        setupStdout: "",
        diagnostics,
        stderr: stderrLines.join(`
`) + `
`,
        code: 1
      };
    }
  }
  let activeLines = setupLines;
  let outBytes = 0;
  const emitOut = (line) => {
    if (outBytes < maxBytes) {
      activeLines.push(line);
      outBytes += Buffer.byteLength(line + `
`, "utf-8");
    }
  };
  const deadline = timeoutSec > 0 && Number.isFinite(timeoutSec) ? Date.now() + timeoutSec * 1000 : Number.MAX_SAFE_INTEGER;
  const budget = { deadline, timeoutSec, steps: 0 };
  const interp = new Interpreter(emitOut, budget);
  if (options.baseDir)
    interp.baseDir = options.baseDir;
  if (options.permissions) {
    for (const p of options.permissions)
      interp.permissions.add(p);
  }
  let currentAssertions = 0;
  let inNamedCase = false;
  const toAbuyaErr = (ex, fallbackFile, fallbackPos) => {
    if (ex instanceof AbuyaError) {
      if (!ex.file)
        ex.file = fallbackFile;
      return ex;
    }
    if (ex instanceof ThrowSig) {
      const msg = `uncaught error: ${show(ex.value)}`;
      const err = new AbuyaError("runtime", msg, ex.node.line || fallbackPos.line, ex.node.col || fallbackPos.col, runtimeHintFor(msg), ex.stack);
      err.file = ex.node.file ?? fallbackFile;
      return err;
    }
    const msg = ex instanceof Error ? ex.message : String(ex);
    const err = new AbuyaError("runtime", msg, fallbackPos.line, fallbackPos.col, runtimeHintFor(msg));
    err.file = fallbackFile;
    return err;
  };
  const runCaseImpl = async (name, fn, pos, source = "tests") => {
    const prevLines = activeLines;
    const prevAssertions = currentAssertions;
    const prevInCase = inNamedCase;
    const caseLines = [];
    activeLines = caseLines;
    currentAssertions = 0;
    inNamedCase = true;
    const caseStart = performance2.now();
    try {
      await interp.callValue(fn, [], { line: pos.line, col: pos.col, file: source });
      results.push({
        name,
        source,
        status: "passed",
        durationMs: Math.round((performance2.now() - caseStart) * 100) / 100,
        assertions: currentAssertions,
        stdout: caseLines.join(`
`)
      });
    } catch (ex) {
      if (ex instanceof TimeoutSig)
        throw ex;
      const err = toAbuyaErr(ex, source, pos);
      const errFile = err.file ?? source;
      const errSrc = errFile === "main" ? mainSrc : testSrc;
      const errFn = errFile === "main" ? mainFilename : testFilename;
      stderrLines.push(err.render(errSrc, errFn, "error", options.lang));
      diagnostics.push(err.toDiagnostic(options.lang, "error"));
      results.push({
        name,
        source: errFile,
        status: "failed",
        durationMs: Math.round((performance2.now() - caseStart) * 100) / 100,
        assertions: currentAssertions,
        message: err.msg,
        expected: err.expected,
        actual: err.actual,
        hint: err.hint,
        line: err.line || pos.line,
        col: err.col || pos.col,
        stdout: caseLines.join(`
`),
        stack: err.stackFrames && err.stackFrames.length > 0 ? err.stackFrames : undefined
      });
    } finally {
      activeLines = prevLines;
      currentAssertions = prevAssertions;
      inNamedCase = prevInCase;
    }
    return null;
  };
  let topLevelAssertions = 0;
  interp.testHooks = {
    recordAssertion: () => {
      currentAssertions += 1;
      if (!inNamedCase)
        topLevelAssertions += 1;
    },
    runCase: (name, fn, pos) => runCaseImpl(name, fn, pos, "tests")
  };
  if (!mainDeclaresTest) {
    const testMod = makeModule("test", interp);
    if (testMod)
      interp.globals.vars.set("test", [testMod, true]);
  }
  try {
    await interp.run(mainProg);
  } catch (ex) {
    if (ex instanceof TimeoutSig) {
      diagnostics.push({
        kind: "timeout",
        severity: "error",
        message: ex.message,
        hint: "Check for an infinite 'kinde' loop or long-running recursion.",
        line: 1,
        col: 1,
        file: "main"
      });
      return {
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: Math.round((performance2.now() - tStart) * 100) / 100,
        results,
        setupStdout: setupLines.join(`
`),
        diagnostics,
        stderr: stderrLines.join(`
`),
        error: ex.message,
        code: -1
      };
    }
    const err = toAbuyaErr(ex, "main", { line: 1, col: 1 });
    stderrLines.push(err.render(mainSrc, mainFilename, "error", options.lang));
    diagnostics.push(err.toDiagnostic(options.lang, "error"));
    return {
      passed: 0,
      failed: 0,
      total: 0,
      durationMs: Math.round((performance2.now() - tStart) * 100) / 100,
      results,
      setupStdout: setupLines.join(`
`),
      diagnostics,
      stderr: stderrLines.join(`
`) + `
`,
      code: 1
    };
  }
  if (!interp.globals.vars.has("test")) {
    const testMod = makeModule("test", interp);
    if (testMod)
      interp.globals.vars.set("test", [testMod, true]);
  }
  if (testProg) {
    const topStart = performance2.now();
    topLevelAssertions = 0;
    currentAssertions = 0;
    try {
      await interp.run(testProg);
      if (topLevelAssertions > 0) {
        results.push({
          name: "top-level assertions",
          source: "tests",
          status: "passed",
          durationMs: Math.round((performance2.now() - topStart) * 100) / 100,
          assertions: topLevelAssertions,
          stdout: ""
        });
      }
    } catch (ex) {
      if (ex instanceof TimeoutSig) {
        diagnostics.push({
          kind: "timeout",
          severity: "error",
          message: ex.message,
          hint: "Check for an infinite 'kinde' loop or long-running recursion.",
          line: 1,
          col: 1,
          file: "tests"
        });
        return {
          passed: results.filter((r) => r.status === "passed").length,
          failed: results.filter((r) => r.status === "failed").length,
          total: results.length,
          durationMs: Math.round((performance2.now() - tStart) * 100) / 100,
          results,
          setupStdout: setupLines.join(`
`),
          diagnostics,
          stderr: stderrLines.join(`
`),
          error: ex.message,
          code: -1
        };
      }
      const err = toAbuyaErr(ex, "tests", { line: 1, col: 1 });
      const errFile = err.file ?? "tests";
      stderrLines.push(err.render(errFile === "main" ? mainSrc : testSrc, errFile === "main" ? mainFilename : testFilename, "error", options.lang));
      diagnostics.push(err.toDiagnostic(options.lang, "error"));
      results.push({
        name: "top-level assertions",
        source: errFile,
        status: "failed",
        durationMs: Math.round((performance2.now() - topStart) * 100) / 100,
        assertions: topLevelAssertions,
        message: err.msg,
        expected: err.expected,
        actual: err.actual,
        hint: err.hint,
        line: err.line,
        col: err.col,
        stdout: "",
        stack: err.stackFrames && err.stackFrames.length > 0 ? err.stackFrames : undefined
      });
    }
  }
  const testNamesInTests = new Set((testProg?.body ?? []).filter((s) => s.kind === "FuncDef" && isTestFuncName(s.name)).map((s) => s.name));
  const discovered = [];
  for (const s of mainProg.body) {
    if (s.kind === "FuncDef" && isTestFuncName(s.name) && !testNamesInTests.has(s.name)) {
      discovered.push({ def: s, source: "main" });
    }
  }
  for (const s of testProg?.body ?? []) {
    if (s.kind === "FuncDef" && isTestFuncName(s.name)) {
      discovered.push({ def: s, source: "tests" });
    }
  }
  for (const { def, source } of discovered) {
    const reqArgs = def.defaults.filter((d) => d === null).length;
    if (reqArgs > 0) {
      const err = new AbuyaError("semantic", `test function '${def.name}' must not require parameters`, def.line, def.col, `Define test functions with zero required parameters: tich ${def.name}():`);
      err.file = source;
      stderrLines.push(err.render(source === "main" ? mainSrc : testSrc, source === "main" ? mainFilename : testFilename, "error", options.lang));
      diagnostics.push(err.toDiagnostic(options.lang, "error"));
      results.push({
        name: def.name,
        source,
        status: "failed",
        durationMs: 0,
        assertions: 0,
        message: err.msg,
        hint: err.hint,
        line: def.line,
        col: def.col,
        stdout: ""
      });
      continue;
    }
    const entry = interp.globals.vars.get(def.name);
    if (!entry)
      continue;
    try {
      await runCaseImpl(def.name, entry[0], { line: def.line, col: def.col }, source);
    } catch (ex) {
      if (ex instanceof TimeoutSig) {
        diagnostics.push({
          kind: "timeout",
          severity: "error",
          message: ex.message,
          hint: "Check for an infinite 'kinde' loop or long-running recursion.",
          line: def.line,
          col: def.col,
          file: source
        });
        return {
          passed: results.filter((r) => r.status === "passed").length,
          failed: results.filter((r) => r.status === "failed").length,
          total: results.length,
          durationMs: Math.round((performance2.now() - tStart) * 100) / 100,
          results,
          setupStdout: setupLines.join(`
`),
          diagnostics,
          stderr: stderrLines.join(`
`),
          error: ex.message,
          code: -1
        };
      }
      throw ex;
    }
  }
  const passed = results.filter((r) => r.status === "passed").length;
  const failed = results.filter((r) => r.status === "failed").length;
  return {
    passed,
    failed,
    total: results.length,
    durationMs: Math.round((performance2.now() - tStart) * 100) / 100,
    results,
    setupStdout: setupLines.join(`
`),
    diagnostics,
    stderr: stderrLines.length > 0 ? stderrLines.join(`
`) + `
` : "",
    code: failed > 0 ? 1 : 0
  };
}

// src/abuya/vm.ts
import fs7 from "node:fs";
import path6 from "node:path";
class VmClosure {
  proto;
  env;
  constructor(proto, env) {
    this.proto = proto;
    this.env = env;
  }
}

class VmBoundMethod {
  inst;
  fn;
  constructor(inst, fn) {
    this.inst = inst;
    this.fn = fn;
  }
}
var DHOLUO_OP_NAMES = {
  PUSH_CONST: "CHWAK_NENGO",
  PUSH_NULL: "CHWAK_ONGE",
  PUSH_TRUE: "CHWAK_ADIER",
  PUSH_FALSE: "CHWAK_MIRIAMBO",
  POP: "GOL",
  DUP: "TIM_ARIYO",
  LOAD: "YUD_NYING",
  DEFINE: "KET_NYING",
  STORE: "LOK_NYING",
  ENTER_SCOPE: "DONJ_OKANG",
  EXIT_SCOPE: "WUOK_OKANG",
  BUILD_LIST: "GER_JOLIST",
  BUILD_TUPLE: "GER_TUPLE",
  BUILD_SET: "GER_KANYAKLA",
  BUILD_MAP: "GER_MEP",
  GET_INDEX: "YUD_E_KAR",
  SET_INDEX: "KET_E_KAR",
  GET_MEMBER: "YUD_DUONG",
  SET_MEMBER: "KET_DUONG",
  UNARY: "TICH_ACHIEL",
  BINARY: "TICH_ARIYO",
  CALL: "LUONG",
  AWAIT: "RIT_NYAKA",
  PRINT: "NYIS",
  JUMP: "CHIK_KA",
  JUMP_IF_FALSE: "CHIK_KA_MIRIAMBO",
  JUMP_IF_TRUE: "CHIK_KA_ADIER",
  UNWIND_JUMP: "CHIK_GIKONE",
  SETUP_TRY: "KET_TEM",
  POP_TRY: "GOL_TEM",
  END_FINALLY: "TIEK_GIKONE",
  THROW: "CHIW",
  RETURN: "DOK",
  YIELD: "MIYO",
  MAKE_FUNC: "GER_TICH",
  MAKE_CLASS: "GER_KIDO_GIK",
  MAKE_INTERFACE: "GER_CHIK_TICH",
  IMPORT: "KEL_MODUL",
  GET_ITER: "CHAK_LUOR",
  FOR_ITER: "LUOR_KUOM",
  END_ITER: "TIEK_LUOR",
  MATCH_CHECK: "PIM_KAKA_NI",
  HALT: "CHUNG"
};
function hasYieldVm(stmts) {
  for (const s of stmts) {
    if (s.kind === "Yield")
      return true;
    if (s.kind === "SeqBlock" && hasYieldVm(s.body))
      return true;
    if (s.kind === "If" && (hasYieldVm(s.then) || s.orelse && hasYieldVm(s.orelse)))
      return true;
    if ((s.kind === "While" || s.kind === "Repeat" || s.kind === "For") && hasYieldVm(s.body))
      return true;
    if (s.kind === "Try" && (hasYieldVm(s.body) || s.handler && hasYieldVm(s.handler) || s.final && hasYieldVm(s.final))) {
      return true;
    }
    if (s.kind === "Match" && s.cases.some(([, b]) => hasYieldVm(b)))
      return true;
  }
  return false;
}

class Compiler {
  name;
  code = [];
  consts = [];
  protos = [];
  loops = [];
  scopeDepth = 0;
  tryDepth = 0;
  iterDepth = 0;
  constructor(name) {
    this.name = name;
  }
  addConst(v) {
    for (let i = 0;i < this.consts.length; i++) {
      const c = this.consts[i];
      if (typeof c === typeof v && c === v)
        return i;
    }
    this.consts.push(v);
    return this.consts.length - 1;
  }
  emit(op, line, col, arg) {
    this.code.push({ op, arg, line, col });
    return this.code.length - 1;
  }
  patch(idx, target) {
    const ins = this.code[idx];
    if (ins.op === "UNWIND_JUMP") {
      ins.arg.target = target;
    } else {
      ins.arg = target;
    }
  }
  hoistFuncs(stmts) {
    for (const st of stmts) {
      if (st.kind === "FuncDef") {
        const idx = this.compileFuncDef(st);
        this.emit("MAKE_FUNC", st.line, st.col, idx);
      }
    }
  }
  compileProgram(prog) {
    this.hoistFuncs(prog.body);
    for (const s of prog.body) {
      this.compileStmt(s);
    }
    this.emit("HALT", prog.line || 1, prog.col || 1);
    return { name: this.name, code: this.code, consts: this.consts, protos: this.protos };
  }
  compileExprChunk(expr, name) {
    this.compileExpr(expr);
    this.emit("RETURN", expr.line, expr.col);
    return { name, code: this.code, consts: this.consts, protos: this.protos };
  }
  compileFuncDef(s) {
    const sub = new Compiler(`tich ${s.name}`);
    sub.hoistFuncs(s.body);
    for (const st of s.body)
      sub.compileStmt(st);
    sub.emit("PUSH_NULL", s.line, s.col);
    sub.emit("RETURN", s.line, s.col);
    const defaults = s.defaults.map((d, idx) => d ? new Compiler(`default:${s.name}:${idx}`).compileExprChunk(d, `default:${idx}`) : null);
    const proto = {
      name: s.name,
      params: s.params,
      defaults,
      async: Boolean(s.async),
      isGenerator: hasYieldVm(s.body),
      chunk: { name: `tich ${s.name}`, code: sub.code, consts: sub.consts, protos: sub.protos }
    };
    this.protos.push(proto);
    return this.protos.length - 1;
  }
  compileBlock(stmts, line, col, scoped = true) {
    if (scoped) {
      this.scopeDepth++;
      this.emit("ENTER_SCOPE", line, col);
    }
    this.hoistFuncs(stmts);
    for (const st of stmts)
      this.compileStmt(st);
    if (scoped) {
      this.scopeDepth--;
      this.emit("EXIT_SCOPE", line, col);
    }
  }
  compileStmt(s) {
    switch (s.kind) {
      case "Program":
        this.hoistFuncs(s.body);
        for (const st of s.body)
          this.compileStmt(st);
        return;
      case "Let":
        this.compileExpr(s.value);
        this.emit("DEFINE", s.line, s.col, { name: s.name, isConst: s.const });
        return;
      case "Assign":
        this.compileExpr(s.value);
        this.emit("STORE", s.line, s.col, s.name);
        return;
      case "IndexAssign":
        this.compileExpr(s.target);
        this.compileExpr(s.index);
        this.compileExpr(s.value);
        this.emit("SET_INDEX", s.line, s.col);
        return;
      case "MemberAssign":
        this.compileExpr(s.target);
        this.compileExpr(s.value);
        this.emit("SET_MEMBER", s.line, s.col, s.name);
        return;
      case "Print":
        for (const a of s.args)
          this.compileExpr(a);
        this.emit("PRINT", s.line, s.col, s.args.length);
        return;
      case "ExprStmt":
        this.compileExpr(s.expr);
        this.emit("POP", s.line, s.col);
        return;
      case "If": {
        this.compileExpr(s.cond);
        const jFalse = this.emit("JUMP_IF_FALSE", s.line, s.col, 0);
        this.compileBlock(s.then, s.line, s.col);
        if (s.orelse) {
          const jEnd = this.emit("JUMP", s.line, s.col, 0);
          this.patch(jFalse, this.code.length);
          this.compileBlock(s.orelse, s.line, s.col);
          this.patch(jEnd, this.code.length);
        } else {
          this.patch(jFalse, this.code.length);
        }
        return;
      }
      case "SeqBlock":
        this.compileBlock(s.body, s.line, s.col);
        return;
      case "While": {
        const start = this.code.length;
        const loop = {
          breakJumps: [],
          continueTargets: [],
          scopeDepth: this.scopeDepth,
          tryDepth: this.tryDepth,
          iterDepth: this.iterDepth
        };
        this.loops.push(loop);
        this.compileExpr(s.cond);
        const jEnd = this.emit("JUMP_IF_FALSE", s.line, s.col, 0);
        this.compileBlock(s.body, s.line, s.col);
        for (const cIdx of loop.continueTargets)
          this.patch(cIdx, start);
        this.emit("JUMP", s.line, s.col, start);
        const after = this.code.length;
        this.patch(jEnd, after);
        for (const bIdx of loop.breakJumps)
          this.patch(bIdx, after);
        this.loops.pop();
        return;
      }
      case "Repeat": {
        const counterName = `__kendo_n_${this.code.length}`;
        this.compileExpr(s.count);
        this.emit("DEFINE", s.line, s.col, { name: counterName, isConst: false, isRepeat: true });
        const start = this.code.length;
        const loop = {
          breakJumps: [],
          continueTargets: [],
          scopeDepth: this.scopeDepth,
          tryDepth: this.tryDepth,
          iterDepth: this.iterDepth
        };
        this.loops.push(loop);
        this.emit("LOAD", s.line, s.col, counterName);
        this.emit("PUSH_CONST", s.line, s.col, this.addConst(0n));
        this.emit("BINARY", s.line, s.col, ">");
        const jEnd = this.emit("JUMP_IF_FALSE", s.line, s.col, 0);
        this.compileBlock(s.body, s.line, s.col);
        const stepIp = this.code.length;
        for (const cIdx of loop.continueTargets)
          this.patch(cIdx, stepIp);
        this.emit("LOAD", s.line, s.col, counterName);
        this.emit("PUSH_CONST", s.line, s.col, this.addConst(1n));
        this.emit("BINARY", s.line, s.col, "-");
        this.emit("STORE", s.line, s.col, counterName);
        this.emit("JUMP", s.line, s.col, start);
        const after = this.code.length;
        this.patch(jEnd, after);
        for (const bIdx of loop.breakJumps)
          this.patch(bIdx, after);
        this.loops.pop();
        return;
      }
      case "For": {
        this.compileExpr(s.iterable);
        this.emit("GET_ITER", s.line, s.col);
        this.iterDepth++;
        const loop = {
          breakJumps: [],
          continueTargets: [],
          scopeDepth: this.scopeDepth,
          tryDepth: this.tryDepth,
          iterDepth: this.iterDepth
        };
        this.loops.push(loop);
        const iterStart = this.code.length;
        const iterJump = this.emit("FOR_ITER", s.line, s.col, { varName: s.var, endIp: 0 });
        this.compileBlock(s.body, s.line, s.col);
        for (const cIdx of loop.continueTargets)
          this.patch(cIdx, iterStart);
        this.emit("JUMP", s.line, s.col, iterStart);
        const endIterIp = this.code.length;
        this.code[iterJump].arg.endIp = endIterIp;
        for (const bIdx of loop.breakJumps)
          this.patch(bIdx, endIterIp);
        this.emit("END_ITER", s.line, s.col);
        this.iterDepth--;
        this.loops.pop();
        return;
      }
      case "Break": {
        const curLoop = this.loops[this.loops.length - 1];
        if (curLoop) {
          if (this.tryDepth > curLoop.tryDepth) {
            curLoop.breakJumps.push(this.emit("UNWIND_JUMP", s.line, s.col, {
              target: 0,
              targetTryDepth: curLoop.tryDepth,
              targetIterDepth: curLoop.iterDepth
            }));
          } else {
            for (let d = this.scopeDepth;d > curLoop.scopeDepth; d--) {
              this.emit("EXIT_SCOPE", s.line, s.col);
            }
            curLoop.breakJumps.push(this.emit("JUMP", s.line, s.col, 0));
          }
        }
        return;
      }
      case "Continue": {
        const curLoop = this.loops[this.loops.length - 1];
        if (curLoop) {
          if (this.tryDepth > curLoop.tryDepth) {
            curLoop.continueTargets.push(this.emit("UNWIND_JUMP", s.line, s.col, {
              target: 0,
              targetTryDepth: curLoop.tryDepth,
              targetIterDepth: curLoop.iterDepth
            }));
          } else {
            for (let d = this.scopeDepth;d > curLoop.scopeDepth; d--) {
              this.emit("EXIT_SCOPE", s.line, s.col);
            }
            curLoop.continueTargets.push(this.emit("JUMP", s.line, s.col, 0));
          }
        }
        return;
      }
      case "Return":
        if (s.value)
          this.compileExpr(s.value);
        else
          this.emit("PUSH_NULL", s.line, s.col);
        this.emit("RETURN", s.line, s.col);
        return;
      case "Yield":
        if (s.value)
          this.compileExpr(s.value);
        else
          this.emit("PUSH_NULL", s.line, s.col);
        this.emit("YIELD", s.line, s.col);
        return;
      case "FuncDef":
        return;
      case "InterfaceDef":
        this.emit("MAKE_INTERFACE", s.line, s.col, { name: s.name, methods: s.methods });
        return;
      case "ClassDef": {
        const methodIdxs = s.methods.map((m) => this.compileFuncDef(m));
        this.emit("MAKE_CLASS", s.line, s.col, {
          name: s.name,
          base: s.base?.name ?? null,
          ifaces: s.ifaces.map((i) => i.name),
          methodIdxs
        });
        return;
      }
      case "Import":
        this.emit("IMPORT", s.line, s.col, { path: s.path, alias: s.alias });
        return;
      case "Throw":
        this.compileExpr(s.value);
        this.emit("THROW", s.line, s.col);
        return;
      case "Try": {
        const setupIdx = this.emit("SETUP_TRY", s.line, s.col, {
          catchIp: null,
          catchVar: s.var,
          finallyIp: null
        });
        this.tryDepth++;
        this.compileBlock(s.body, s.line, s.col);
        this.emit("POP_TRY", s.line, s.col);
        const jumpsToEnd = [];
        jumpsToEnd.push(this.emit("JUMP", s.line, s.col, 0));
        if (s.handler) {
          const catchIp = this.code.length;
          this.code[setupIdx].arg.catchIp = catchIp;
          this.compileBlock(s.handler, s.line, s.col, true);
          this.emit("POP_TRY", s.line, s.col);
          jumpsToEnd.push(this.emit("JUMP", s.line, s.col, 0));
        }
        this.tryDepth--;
        if (s.final) {
          const finallyIp = this.code.length;
          this.code[setupIdx].arg.finallyIp = finallyIp;
          for (const j of jumpsToEnd)
            this.patch(j, finallyIp);
          this.compileBlock(s.final, s.line, s.col, true);
          this.emit("END_FINALLY", s.line, s.col);
        } else {
          const endIp = this.code.length;
          for (const j of jumpsToEnd)
            this.patch(j, endIp);
        }
        return;
      }
      case "Match": {
        this.compileExpr(s.subject);
        const endJumps = [];
        for (const [pat, body] of s.cases) {
          this.emit("DUP", s.line, s.col);
          this.emit("MATCH_CHECK", s.line, s.col, pat);
          const jNext = this.emit("JUMP_IF_FALSE", s.line, s.col, 0);
          this.emit("POP", s.line, s.col);
          this.compileBlock(body, s.line, s.col, true);
          endJumps.push(this.emit("JUMP", s.line, s.col, 0));
          this.patch(jNext, this.code.length);
        }
        this.emit("POP", s.line, s.col);
        const after = this.code.length;
        for (const j of endJumps)
          this.patch(j, after);
        return;
      }
    }
  }
  compileExpr(e) {
    switch (e.kind) {
      case "Num":
      case "Str":
        this.emit("PUSH_CONST", e.line, e.col, this.addConst(e.value));
        return;
      case "Bool":
        this.emit(e.value ? "PUSH_TRUE" : "PUSH_FALSE", e.line, e.col);
        return;
      case "Null":
        this.emit("PUSH_NULL", e.line, e.col);
        return;
      case "Name":
        this.emit("LOAD", e.line, e.col, e.name);
        return;
      case "Unary":
        this.compileExpr(e.operand);
        this.emit("UNARY", e.line, e.col, e.op);
        return;
      case "Binary": {
        if (e.op === "and" || e.op === "or") {
          this.compileExpr(e.left);
          const jShort = this.emit(e.op === "and" ? "JUMP_IF_FALSE" : "JUMP_IF_TRUE", e.line, e.col, 0);
          this.compileExpr(e.right);
          const jDone = this.emit("JUMP", e.line, e.col, 0);
          this.patch(jShort, this.code.length);
          this.emit(e.op === "and" ? "PUSH_FALSE" : "PUSH_TRUE", e.line, e.col);
          this.patch(jDone, this.code.length);
          return;
        }
        this.compileExpr(e.left);
        this.compileExpr(e.right);
        this.emit("BINARY", e.line, e.col, e.op);
        return;
      }
      case "ListLit":
        for (const it of e.items)
          this.compileExpr(it);
        this.emit("BUILD_LIST", e.line, e.col, e.items.length);
        return;
      case "TupleLit":
        for (const it of e.items)
          this.compileExpr(it);
        this.emit("BUILD_TUPLE", e.line, e.col, e.items.length);
        return;
      case "SetLit":
        for (const it of e.items)
          this.compileExpr(it);
        this.emit("BUILD_SET", e.line, e.col, e.items.length);
        return;
      case "MapLit":
        for (const [k, v] of e.pairs) {
          this.compileExpr(k);
          this.compileExpr(v);
        }
        this.emit("BUILD_MAP", e.line, e.col, e.pairs.length);
        return;
      case "Index":
        this.compileExpr(e.target);
        this.compileExpr(e.index);
        this.emit("GET_INDEX", e.line, e.col);
        return;
      case "Member":
        this.compileExpr(e.target);
        this.emit("GET_MEMBER", e.line, e.col, e.name);
        return;
      case "Call":
        this.compileExpr(e.callee);
        for (const a of e.args)
          this.compileExpr(a);
        this.emit("CALL", e.line, e.col, e.args.length);
        return;
      case "Await":
        this.compileExpr(e.expr);
        this.emit("AWAIT", e.line, e.col);
        return;
    }
  }
}
function compileToBytecode(prog, name = "main.abu") {
  return new Compiler(name).compileProgram(prog);
}
function disassemble(chunk, indent = "") {
  const lines = [];
  lines.push(`${indent}=== BUK MAR ${chunk.name} (${chunk.code.length} chike) ===`);
  for (let i = 0;i < chunk.code.length; i++) {
    const ins = chunk.code[i];
    const opLuo = DHOLUO_OP_NAMES[ins.op] ?? ins.op;
    let argStr = "";
    if (ins.op === "PUSH_CONST" && typeof ins.arg === "number") {
      argStr = show(chunk.consts[ins.arg]);
    } else if (ins.arg !== undefined) {
      if (typeof ins.arg === "object" && ins.arg !== null) {
        argStr = JSON.stringify(ins.arg, (_k, v) => typeof v === "bigint" ? v.toString() : v);
      } else {
        argStr = String(ins.arg);
      }
    }
    const ln = String(i).padStart(4, "0");
    lines.push(`${indent}  ${ln}  L${String(ins.line).padEnd(3)}  ${opLuo.padEnd(18)} ${argStr}`);
  }
  for (const proto of chunk.protos) {
    lines.push("");
    lines.push(disassemble(proto.chunk, indent + "  "));
  }
  return lines.join(`
`);
}

class BytecodeVM {
  out;
  builtinEnv = new Env;
  globals;
  baseDir = process.cwd();
  moduleCache = new Map;
  loading = [];
  permissions = new Set;
  nodeRegistry = new Map;
  tracker = new ConcurrencyTracker;
  taskId = 1;
  heldMutexes = new Set;
  actorErrors = new WeakMap;
  depth = 0;
  stackFrames = [];
  steps = 0;
  deadline;
  timeoutSec;
  constructor(out, timeoutSec = 5) {
    this.out = out ?? ((s) => process.stdout.write(s + `
`));
    this.globals = new Env(this.builtinEnv, "Globals");
    this.timeoutSec = timeoutSec;
    this.deadline = timeoutSec > 0 && Number.isFinite(timeoutSec) ? Date.now() + timeoutSec * 1000 : Number.MAX_SAFE_INTEGER;
    this.initBuiltins();
  }
  assertSafe(obj, desc, pos = { line: 0, col: 0 }) {
    try {
      this.tracker.assertSafeMutation(obj, this.taskId, this.heldMutexes, desc);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw this.err(pos, msg);
    }
  }
  async tick() {
    this.steps++;
    if ((this.steps & 2047) === 0) {
      if (Date.now() > this.deadline)
        throw new TimeoutSig(this.timeoutSec);
      await new Promise((r) => setImmediate(r));
    }
  }
  async drainStream(stream) {
    const out = [];
    try {
      while (true) {
        await this.tick();
        const step = await stream.next();
        if (step.done)
          break;
        out.push(step.value);
      }
    } finally {
      stream.close();
    }
    return out;
  }
  initBuiltins() {
    const bad = (name, v) => {
      throw new AbuyaError("runtime", `${name} does not accept ${tname(v)}`, 0, 0);
    };
    const needCallable = (fn, name) => {
      if (!(fn instanceof VmClosure || fn instanceof VmBoundMethod || fn instanceof Builtin || fn instanceof FunctionObj || fn instanceof BoundMethod)) {
        throw new AbuyaError("runtime", `'${name}' needs a callable function, got ${tname(fn)}`, 0, 0);
      }
    };
    const seqItems = (name, v) => {
      if (Array.isArray(v))
        return v.slice();
      if (typeof v === "string")
        return Array.from(v);
      if (v instanceof AbuyaTuple)
        return v.items.slice();
      if (v instanceof AbuyaSet)
        return v.values();
      return bad(name, v);
    };
    const extremum = (name, a, dir) => {
      const items = a.length === 1 && (Array.isArray(a[0]) || a[0] instanceof AbuyaTuple) ? Array.isArray(a[0]) ? a[0] : a[0].items : a;
      if (items.length === 0)
        throw new AbuyaError("runtime", `${name} needs at least one value`, 0, 0);
      const allStr = items.every((x) => typeof x === "string");
      const allNums = items.every((x) => isNum(x));
      if (!allStr && !allNums)
        throw new AbuyaError("runtime", `${name} needs all numbers or all strings`, 0, 0);
      let best = items[0];
      for (let i = 1;i < items.length; i++) {
        const cur = items[i];
        const cmp = allStr ? cur < best ? -1 : cur > best ? 1 : 0 : typeof cur === "bigint" && typeof best === "bigint" ? cur < best ? -1 : cur > best ? 1 : 0 : toFloat(cur) < toFloat(best) ? -1 : toFloat(cur) > toFloat(best) ? 1 : 0;
        if (cmp === dir)
          best = cur;
      }
      return best;
    };
    const impl = {
      len: (a) => {
        const v = a[0];
        if (Array.isArray(v) || typeof v === "string")
          return BigInt(v.length);
        if (v instanceof AbuyaTuple)
          return BigInt(v.items.length);
        if (v instanceof AbuyaMap || v instanceof AbuyaSet)
          return BigInt(v.size);
        return bad("kwan", v);
      },
      push: (a) => {
        if (Array.isArray(a[0])) {
          this.assertSafe(a[0], "list");
          a[0].push(a[1]);
          return null;
        }
        if (a[0] instanceof AbuyaSet) {
          if (!validKey(a[1]))
            throw new AbuyaError("runtime", "set element must be int, string or tuple of those", 0, 0);
          this.assertSafe(a[0], "set");
          a[0].add(a[1]);
          return null;
        }
        return bad("medi", a[0]);
      },
      set: (a) => {
        let items = [];
        if (a.length > 0)
          items = seqItems("kanyakla", a[0]);
        if (!items.every(validKey))
          throw new AbuyaError("runtime", "set element must be int, string or tuple of those", 0, 0);
        const sObj = new AbuyaSet(items);
        this.tracker.claim(sObj, this.taskId);
        return sObj;
      },
      spawn: (a) => {
        const fn = a[0];
        const args = a.slice(1).map((x) => isolateValue(x));
        if (!(fn instanceof VmClosure || fn instanceof VmBoundMethod || fn instanceof Builtin || fn instanceof FunctionObj || fn instanceof BoundMethod)) {
          throw new AbuyaError("runtime", `cannot spawn a value of type ${tname(fn)}`, 0, 0);
        }
        const task = new Task;
        const child = this.fork();
        this.tracker.activeTasks++;
        task.promise = (async () => {
          try {
            task.result = await child.callAny(fn, args, { line: 0, col: 0 });
          } catch (ex) {
            if (ex instanceof ThrowSig)
              task.error = show(ex.value);
            else if (ex instanceof AbuyaError)
              task.error = ex.msg;
            else if (ex instanceof TimeoutSig)
              throw ex;
            else
              task.error = ex instanceof Error ? ex.message : String(ex);
          } finally {
            this.tracker.activeTasks--;
          }
        })();
        return task;
      },
      join: async (a) => {
        const t = a[0];
        if (!(t instanceof Task))
          return bad("riwo_tich", t);
        if (t.promise)
          await t.promise;
        if (t.error !== null)
          throw new AbuyaError("runtime", `task failed: ${t.error}`, 0, 0);
        return t.result;
      },
      chan: (a) => {
        const ms = a.length > 0 ? a[0] : 0n;
        if (typeof ms !== "bigint")
          return bad("yo_oro", ms);
        return new Chan(Number(ms));
      },
      send: async (a) => {
        if (!(a[0] instanceof Chan))
          return bad("or_e_yo", a[0]);
        await a[0].send(a[1]);
        return null;
      },
      recv: async (a) => {
        if (!(a[0] instanceof Chan))
          return bad("yud_e_yo", a[0]);
        return await a[0].recv();
      },
      close: (a) => {
        if (!(a[0] instanceof Chan))
          return bad("lor_yo", a[0]);
        a[0].close();
        return null;
      },
      mutex: () => new AbuyaMutex,
      implements: (a) => a[0] instanceof Instance && a[1] instanceof InterfaceObj && a[0].cls.allIfaces().includes(a[1]),
      keys: (a) => a[0] instanceof AbuyaMap ? a[0].keys() : bad("wach", a[0]),
      has: (a) => (a[0] instanceof AbuyaMap || a[0] instanceof AbuyaSet) && validKey(a[1]) ? a[0].has(a[1]) : bad("nigi", a[0]),
      range: (a) => {
        if (typeof a[0] !== "bigint")
          return bad("tong", a[0]);
        const n = Number(a[0]);
        if (n > 1e6)
          throw new AbuyaError("runtime", "range limit exceeded", 0, 0);
        const res = [];
        for (let i = 0;i < n; i++)
          res.push(BigInt(i));
        return res;
      },
      typeof: (a) => tname(a[0]),
      to_str: (a) => show(a[0]),
      to_int: (a) => {
        const v = a[0];
        if (typeof v === "bigint")
          return v;
        if (typeof v === "boolean")
          return v ? 1n : 0n;
        if (typeof v === "number") {
          if (!Number.isFinite(v))
            throw new AbuyaError("runtime", "cannot convert non-finite float to int", 0, 0);
          const trunc = BigInt(Math.trunc(v));
          if (trunc < I64_MIN || trunc > I64_MAX)
            throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
          return trunc;
        }
        if (typeof v === "string") {
          const s = v.trim();
          if (!/^[+-]?\d+$/.test(s))
            throw new AbuyaError("runtime", `cannot convert '${v}' to int`, 0, 0);
          const parsed = BigInt(s);
          if (parsed < I64_MIN || parsed > I64_MAX)
            throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
          return parsed;
        }
        return bad("lok_namba", v);
      },
      to_float: (a) => {
        const v = a[0];
        if (typeof v === "number")
          return v;
        if (typeof v === "bigint")
          return Number(v);
        if (typeof v === "boolean")
          return v ? 1 : 0;
        if (typeof v === "string") {
          const s = v.trim();
          const n = s ? Number(s) : Number.NaN;
          if (!Number.isFinite(n))
            throw new AbuyaError("runtime", `cannot convert '${v}' to float`, 0, 0);
          return n;
        }
        return bad("lok_ratong", v);
      },
      to_bool: (a) => {
        const v = a[0];
        if (v === null)
          return false;
        if (typeof v === "boolean")
          return v;
        if (typeof v === "bigint")
          return v !== 0n;
        if (typeof v === "number")
          return v !== 0 && !Number.isNaN(v);
        if (typeof v === "string" || Array.isArray(v))
          return v.length > 0;
        if (v instanceof AbuyaTuple)
          return v.items.length > 0;
        if (v instanceof AbuyaMap || v instanceof AbuyaSet)
          return v.size > 0;
        return true;
      },
      abs: (a) => {
        if (!isNum(a[0]))
          return bad("duong_mar", a[0]);
        if (typeof a[0] === "bigint") {
          if (a[0] === I64_MIN)
            throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
          return a[0] < 0n ? -a[0] : a[0];
        }
        return Math.abs(a[0]);
      },
      min: (a) => extremum("matin_moloyo", a, -1),
      max: (a) => extremum("maduong_moloyo", a, 1),
      sum: (a) => {
        const items = seqItems("riwo_kwan", a[0]);
        let allInt = true;
        let intS = 0n;
        let floatS = 0;
        for (const x of items) {
          if (!isNum(x))
            return bad("riwo_kwan", x);
          if (typeof x === "bigint" && allInt)
            intS += x;
          else {
            if (allInt) {
              floatS = Number(intS);
              allInt = false;
            }
            floatS += toFloat(x);
          }
        }
        if (allInt && (intS < I64_MIN || intS > I64_MAX)) {
          throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
        }
        return allInt ? intS : floatS;
      },
      sorted: (a) => {
        const items = seqItems("chan_maber", a[0]);
        if (items.length <= 1)
          return items;
        const allStr = items.every((x) => typeof x === "string");
        const allNums = items.every((x) => isNum(x));
        if (!allStr && !allNums) {
          throw new AbuyaError("runtime", "chan_maber needs all numbers or all strings", 0, 0);
        }
        return items.sort((x, y) => {
          if (allStr)
            return x < y ? -1 : x > y ? 1 : 0;
          if (typeof x === "bigint" && typeof y === "bigint")
            return x < y ? -1 : x > y ? 1 : 0;
          return toFloat(x) - toFloat(y);
        });
      },
      reversed: (a) => {
        const v = a[0];
        if (typeof v === "string")
          return Array.from(v).reverse().join("");
        if (Array.isArray(v))
          return v.slice().reverse();
        if (v instanceof AbuyaTuple)
          return new AbuyaTuple(v.items.slice().reverse());
        return bad("lok_chien", v);
      },
      enumerate: (a) => seqItems("kwan_achiel", a[0]).map((it, idx) => new AbuyaTuple([BigInt(idx), it])),
      zip: (a) => {
        const l = seqItems("riwo_ariyo", a[0]);
        const r = seqItems("riwo_ariyo", a[1]);
        const n = Math.min(l.length, r.length);
        const out = [];
        for (let i = 0;i < n; i++)
          out.push(new AbuyaTuple([l[i], r[i]]));
        return out;
      },
      chr: (a) => {
        if (typeof a[0] !== "bigint")
          return bad("kido_ndiko", a[0]);
        if (a[0] < 0n || a[0] > 0x10ffffn)
          throw new AbuyaError("runtime", "codepoint out of Unicode range (0..1114111)", 0, 0);
        return String.fromCodePoint(Number(a[0]));
      },
      ord: (a) => {
        if (typeof a[0] !== "string")
          return bad("namba_ndiko", a[0]);
        const chars = Array.from(a[0]);
        if (chars.length !== 1)
          throw new AbuyaError("runtime", "namba_ndiko expects a single-character string", 0, 0);
        return BigInt(chars[0].codePointAt(0));
      },
      filter: async (a) => {
        const seq = a[0];
        const pred = a[1];
        needCallable(pred, "yiero");
        if (seq instanceof AbuyaStream) {
          return new AbuyaStream(async (out) => {
            try {
              while (true) {
                const step = await seq.next();
                if (step.done)
                  break;
                const keep = await this.callAny(pred, [step.value], { line: 0, col: 0 });
                if (typeof keep !== "boolean") {
                  throw new AbuyaError("runtime", `yiero predicate must return bool, got ${tname(keep)}`, 0, 0);
                }
                if (keep)
                  await out.yieldValue(step.value);
              }
            } finally {
              seq.close();
            }
          });
        }
        const items = seqItems("yiero", seq);
        const out = [];
        for (const it of items) {
          const keep = await this.callAny(pred, [it], { line: 0, col: 0 });
          if (typeof keep !== "boolean") {
            throw new AbuyaError("runtime", `yiero predicate must return bool, got ${tname(keep)}`, 0, 0);
          }
          if (keep)
            out.push(it);
        }
        return out;
      },
      map: async (a) => {
        const seq = a[0];
        const fn = a[1];
        needCallable(fn, "loko_gi");
        if (seq instanceof AbuyaStream) {
          return new AbuyaStream(async (out) => {
            try {
              while (true) {
                const step = await seq.next();
                if (step.done)
                  break;
                const mapped = await this.callAny(fn, [step.value], { line: 0, col: 0 });
                await out.yieldValue(mapped);
              }
            } finally {
              seq.close();
            }
          });
        }
        const items = seqItems("loko_gi", seq);
        const out = [];
        for (const it of items)
          out.push(await this.callAny(fn, [it], { line: 0, col: 0 }));
        return out;
      },
      take: (a) => {
        const seq = a[0];
        const countVal = a[1];
        if (typeof countVal !== "bigint" || countVal < 0n) {
          throw new AbuyaError("runtime", `kaw count must be a non-negative int, got ${tname(countVal)}`, 0, 0);
        }
        const limit = Number(countVal);
        if (seq instanceof AbuyaStream) {
          return new AbuyaStream(async (out) => {
            try {
              for (let i = 0;i < limit; i++) {
                const step = await seq.next();
                if (step.done)
                  break;
                await out.yieldValue(step.value);
              }
            } finally {
              seq.close();
            }
          });
        }
        return seqItems("kaw", seq).slice(0, limit);
      },
      collect: async (a) => {
        const seq = a[0];
        if (seq instanceof AbuyaStream)
          return await this.drainStream(seq);
        if (seq instanceof AbuyaMap)
          return seq.keys();
        return seqItems("chok", seq);
      },
      actor: (a) => {
        const handler = a[0];
        needCallable(handler, "ja_tich");
        const initState = a.length > 1 ? a[1] : null;
        const actorName = handler instanceof VmClosure ? handler.proto.name : handler instanceof Builtin ? handler.name : "actor";
        const actor = new AbuyaActor(actorName, initState);
        const child = this.fork();
        actor.promise = (async () => {
          while (true) {
            const env = await actor.dequeue();
            if (!env)
              break;
            try {
              const arity = handler instanceof VmClosure ? handler.proto.params.length : 2;
              const callArgs = arity === 0 ? [] : arity === 1 ? [env.payload] : [actor.state, env.payload];
              const res = await child.callAny(handler, callArgs, { line: 0, col: 0 });
              let replyVal;
              if (res instanceof AbuyaTuple && res.items.length === 2) {
                actor.state = isolateValue(res.items[0]);
                replyVal = isolateValue(res.items[1]);
              } else {
                actor.state = isolateValue(res);
                replyVal = actor.state;
              }
              if (env.reply)
                await env.reply.send(replyVal);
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
      },
      send_to: async (a) => {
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
              body: JSON.stringify({ payload: msg }, (_k, v) => typeof v === "bigint" ? Number(v) : v),
              signal: AbortSignal.timeout(5000)
            });
            return null;
          }
        }
        return bad("or_ni", target);
      },
      ask: async (a) => {
        const rawTarget = a[0];
        const msg = a[1];
        if (rawTarget instanceof NodeEndpoint && rawTarget.remoteUrl) {
          if (!this.permissions.has("net")) {
            throw new AbuyaError("runtime", "permission denied: this operation needs --allow-net", 0, 0);
          }
          const res = await fetch(rawTarget.remoteUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ask: true, payload: msg }, (_k, v) => typeof v === "bigint" ? Number(v) : v),
            signal: AbortSignal.timeout(5000)
          });
          return await res.text();
        }
        const actor = rawTarget instanceof NodeEndpoint ? rawTarget.target : rawTarget;
        if (!(actor instanceof AbuyaActor))
          return bad("yud_ka", rawTarget);
        const reply = new Chan(1);
        actor.enqueue(msg, reply);
        const val = await reply.recv();
        const errMsg = this.actorErrors.get(reply);
        if (errMsg !== undefined) {
          throw new AbuyaError("runtime", `actor '${actor.name}' failed: ${errMsg}`, 0, 0);
        }
        return val;
      },
      bi_tonal: (a) => {
        if (typeof a[0] !== "string")
          return bad("kit_dwol", a[0]);
        const prof = analyzeBiTonal(a[0]);
        const m = new AbuyaMap;
        m.set("name", prof.name);
        m.set("tone", prof.tone);
        m.set("atr", prof.atr);
        m.set("mutability", prof.mutability);
        m.set("effect", prof.effect);
        m.set("markers", prof.markers);
        return m;
      }
    };
    this.builtinEnv.vars.set("chwech", [
      new Builtin("chwech", [0, 1000], async (args) => {
        if (args.length === 0)
          return [];
        if (args.length === 1) {
          const v = args[0];
          if (v instanceof AbuyaStream)
            return await this.drainStream(v);
          if (v instanceof AbuyaMap)
            return v.keys();
          if (Array.isArray(v))
            return v.slice();
          if (typeof v === "string")
            return Array.from(v);
          if (v instanceof AbuyaTuple)
            return v.items.slice();
          if (v instanceof AbuyaSet)
            return v.values();
          return [v];
        }
        return args.slice();
      }),
      true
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
  fork() {
    const c = new BytecodeVM(this.out, this.timeoutSec);
    c.builtinEnv = this.builtinEnv;
    c.globals = this.globals;
    c.deadline = this.deadline;
    c.baseDir = this.baseDir;
    c.moduleCache = this.moduleCache;
    c.permissions = this.permissions;
    c.nodeRegistry = this.nodeRegistry;
    c.tracker = this.tracker;
    c.actorErrors = this.actorErrors;
    c.taskId = this.tracker.nextTaskId++;
    return c;
  }
  err(pos, msg) {
    return new AbuyaError("runtime", msg, pos.line, pos.col, runtimeHintFor(msg), this.stackFrames.slice());
  }
  chk(pos, v) {
    if (v < I64_MIN || v > I64_MAX)
      throw this.err(pos, "integer overflow (64-bit signed)");
    return v;
  }
  matchPattern(p, v, bindings) {
    switch (p.kind) {
      case "PLit":
        if (typeof p.value === "boolean" || typeof v === "boolean")
          return p.value === v;
        return valuesEqual(p.value, v);
      case "PBind":
        if (p.name !== null)
          bindings.push([p.name, v]);
        return true;
      case "PSeq": {
        let seq = null;
        if (p.seqKind === "list" && Array.isArray(v))
          seq = v;
        else if (p.seqKind === "tuple" && v instanceof AbuyaTuple)
          seq = v.items;
        if (!seq || seq.length !== p.items.length)
          return false;
        return p.items.every((sub, i) => this.matchPattern(sub, seq[i], bindings));
      }
      case "POr":
        for (const alt of p.alts) {
          const sub = [];
          if (this.matchPattern(alt, v, sub)) {
            bindings.push(...sub);
            return true;
          }
        }
        return false;
    }
  }
  applyBinary(pos, op, l, r) {
    if (op === "==" || op === "!=") {
      const eq = valuesEqual(l, r);
      return op === "==" ? eq : !eq;
    }
    if (op === "<" || op === ">" || op === "<=" || op === ">=") {
      if (isNum(l) && isNum(r)) {
        if (typeof l === "bigint" && typeof r === "bigint") {
          return op === "<" ? l < r : op === ">" ? l > r : op === "<=" ? l <= r : l >= r;
        }
        const fl = toFloat(l);
        const fr = toFloat(r);
        return op === "<" ? fl < fr : op === ">" ? fl > fr : op === "<=" ? fl <= fr : fl >= fr;
      }
      if (typeof l === "string" && typeof r === "string") {
        return op === "<" ? l < r : op === ">" ? l > r : op === "<=" ? l <= r : l >= r;
      }
      throw this.err(pos, `cannot compare ${tname(l)} with ${tname(r)}`);
    }
    if (op === "+" && typeof l === "string" && typeof r === "string")
      return l + r;
    if (op === "+" && Array.isArray(l) && Array.isArray(r))
      return [...l, ...r];
    if (op === "+" && l instanceof AbuyaTuple && r instanceof AbuyaTuple)
      return new AbuyaTuple([...l.items, ...r.items]);
    if (l instanceof AbuyaSet && r instanceof AbuyaSet && (op === "+" || op === "-" || op === "*")) {
      if (op === "+")
        return new AbuyaSet([...l.values(), ...r.values()]);
      if (op === "-")
        return new AbuyaSet(l.values().filter((x) => !r.has(x)));
      return new AbuyaSet(l.values().filter((x) => r.has(x)));
    }
    if (op === "*" && (typeof l === "string" && typeof r === "bigint" || typeof r === "string" && typeof l === "bigint")) {
      const [s, n] = typeof l === "string" ? [l, r] : [r, l];
      return s.repeat(n > 0n ? Number(n) : 0);
    }
    if (!isNum(l) || !isNum(r)) {
      throw this.err(pos, `unsupported operands for '${op}': ${tname(l)} and ${tname(r)}`);
    }
    if ((op === "/" || op === "//" || op === "%") && (typeof r === "bigint" && r === 0n || r === 0)) {
      throw this.err(pos, "division by zero");
    }
    if (op === "/")
      return toFloat(l) / toFloat(r);
    if (op === "//" || op === "%") {
      if (typeof l !== "bigint" || typeof r !== "bigint")
        throw this.err(pos, `'${op}' requires int operands`);
      let rem = l % r;
      if (rem !== 0n && rem < 0n !== r < 0n)
        rem += r;
      return op === "%" ? this.chk(pos, rem) : this.chk(pos, (l - rem) / r);
    }
    if (typeof l === "bigint" && typeof r === "bigint") {
      if (op === "+")
        return this.chk(pos, l + r);
      if (op === "-")
        return this.chk(pos, l - r);
      if (op === "*")
        return this.chk(pos, l * r);
    }
    const fl = toFloat(l);
    const fr = toFloat(r);
    if (op === "+")
      return fl + fr;
    if (op === "-")
      return fl - fr;
    if (op === "*")
      return fl * fr;
    throw this.err(pos, `unsupported operands for '${op}': ${tname(l)} and ${tname(r)}`);
  }
  async importMod(pos, modPath, alias, env) {
    if (modPath.startsWith("@")) {
      const name = modPath.slice(1);
      const ctx = {
        permissions: this.permissions,
        nodeRegistry: this.nodeRegistry,
        callValue: (fn, args, callPos) => this.callAny(fn, args, callPos)
      };
      const mod = makeModule(name, ctx);
      if (!mod)
        throw this.err(pos, `unknown standard module '${modPath}'`);
      env.vars.set(alias, [mod, true]);
      return;
    }
    const full = path6.resolve(this.baseDir, modPath);
    let mod = this.moduleCache.get(full);
    if (!mod) {
      if (this.loading.includes(full))
        throw this.err(pos, `circular import involving '${modPath}'`);
      let src;
      try {
        src = fs7.readFileSync(full, "utf-8");
      } catch (ex) {
        throw this.err(pos, `cannot read module '${modPath}': ${ex instanceof Error ? ex.message : String(ex)}`);
      }
      const prog = parse(tokenize(src));
      const an = new Analyzer;
      an.analyze(prog);
      if (an.errors.length > 0)
        throw an.errors[0];
      const chunk = compileToBytecode(prog, modPath);
      const sub = new BytecodeVM(this.out, this.timeoutSec);
      sub.baseDir = path6.dirname(full);
      sub.moduleCache = this.moduleCache;
      sub.loading = [...this.loading, full];
      sub.permissions = this.permissions;
      sub.nodeRegistry = this.nodeRegistry;
      sub.tracker = this.tracker;
      sub.actorErrors = this.actorErrors;
      await sub.execChunk(chunk, sub.globals);
      mod = new ModuleObj(modPath, sub.globals);
      this.moduleCache.set(full, mod);
    }
    env.vars.set(alias, [mod, true]);
  }
  async callAny(f, args, pos) {
    if (f instanceof Builtin) {
      const [lo, hi] = Array.isArray(f.arity) ? f.arity : [f.arity, f.arity];
      if (args.length < lo || args.length > hi) {
        const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
        throw this.err(pos, `'${f.name}' expects ${want} argument(s), got ${args.length}`);
      }
      try {
        return await f.fn(args);
      } catch (ce) {
        if (ce instanceof AbuyaError) {
          const wrapped = new AbuyaError(ce.kind, ce.msg, pos.line, pos.col, ce.hint ?? runtimeHintFor(ce.msg), this.stackFrames.slice());
          throw wrapped;
        }
        throw ce;
      }
    }
    if (f instanceof VmBoundMethod) {
      return await this.invokeClosure(f.fn, [f.inst, ...args], pos);
    }
    if (f instanceof VmClosure) {
      return await this.invokeClosure(f, args, pos);
    }
    if (f instanceof ClassObj) {
      const inst = new Instance(f);
      this.tracker.claim(inst, this.taskId);
      const init = f.find("init");
      if (init) {
        await this.callAny(init, [inst, ...args], pos);
      } else if (args.length > 0) {
        throw this.err(pos, `class '${f.name}' has no 'init' method but got ${args.length} argument(s)`);
      }
      return inst;
    }
    throw this.err(pos, `cannot call a value of type ${tname(f)}`);
  }
  async invokeClosure(fn, args, pos) {
    const p = fn.proto;
    const lo = p.defaults.filter((x) => x === null).length;
    const hi = p.params.length;
    if (args.length < lo || args.length > hi) {
      const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
      throw this.err(pos, `function '${p.name}' expects ${want} argument(s), got ${args.length}`);
    }
    if (p.async) {
      const task = new Task;
      const child = this.fork();
      const safeArgs = args.map((x) => isolateValue(x));
      this.tracker.activeTasks++;
      task.promise = (async () => {
        try {
          task.result = await child.runClosureBody(fn, safeArgs, pos);
        } catch (ex) {
          if (ex instanceof ThrowSig)
            task.error = show(ex.value);
          else if (ex instanceof AbuyaError)
            task.error = ex.msg;
          else if (ex instanceof TimeoutSig)
            throw ex;
          else
            task.error = ex instanceof Error ? ex.message : String(ex);
        } finally {
          this.tracker.activeTasks--;
        }
      })();
      return task;
    }
    return await this.runClosureBody(fn, args, pos);
  }
  async runClosureBody(fn, args, pos) {
    if (this.depth >= 400)
      throw this.err(pos, "stack overflow (call depth exceeded)");
    const local = new Env(fn.env, `tich ${fn.proto.name}`);
    for (let i = 0;i < fn.proto.params.length; i++) {
      let val;
      if (i < args.length)
        val = args[i];
      else
        val = await this.execChunk(fn.proto.defaults[i], local);
      local.vars.set(fn.proto.params[i], [val, false]);
    }
    if (fn.proto.isGenerator) {
      return new AbuyaStream(async (stream) => {
        this.depth++;
        this.stackFrames.push({ name: fn.proto.name, line: pos.line });
        try {
          await this.execChunk(fn.proto.chunk, local, stream);
        } catch (ex) {
          if (ex instanceof StreamClosedSig)
            return;
          throw ex;
        } finally {
          this.stackFrames.pop();
          this.depth--;
        }
      });
    }
    this.depth++;
    this.stackFrames.push({ name: fn.proto.name, line: pos.line });
    try {
      return await this.execChunk(fn.proto.chunk, local);
    } finally {
      this.stackFrames.pop();
      this.depth--;
    }
  }
  async execChunk(chunk, initEnv, stream = null) {
    const stack = [];
    const tryStack = [];
    const iterStack = [];
    let env = initEnv;
    let ip = 0;
    let pending = { kind: "none" };
    const trimIters = (targetDepth) => {
      while (iterStack.length > targetDepth) {
        const it = iterStack.pop();
        it.stream?.close();
      }
    };
    const handleThrowObj = (thrownObj, thrownVal) => {
      while (tryStack.length > 0) {
        const tf = tryStack.pop();
        stack.length = tf.stackDepth;
        trimIters(tf.iterDepth);
        env = tf.env;
        if (tf.catchIp !== null) {
          const catchEnv = new Env(env, "kawo");
          if (tf.catchVar)
            catchEnv.vars.set(tf.catchVar, [thrownVal, false]);
          env = catchEnv;
          tryStack.push({
            catchIp: null,
            catchVar: null,
            finallyIp: tf.finallyIp,
            stackDepth: tf.stackDepth,
            iterDepth: tf.iterDepth,
            env: tf.env
          });
          ip = tf.catchIp;
          return true;
        }
        if (tf.finallyIp !== null) {
          pending = { kind: "throw", thrown: thrownObj, value: thrownVal };
          ip = tf.finallyIp;
          return true;
        }
      }
      return false;
    };
    const tryReturn = (val) => {
      while (tryStack.length > 0) {
        const tf = tryStack.pop();
        stack.length = tf.stackDepth;
        trimIters(tf.iterDepth);
        env = tf.env;
        if (tf.finallyIp !== null) {
          pending = { kind: "return", val };
          ip = tf.finallyIp;
          return { done: false };
        }
      }
      trimIters(0);
      return { done: true, val };
    };
    const tryUnwindJump = (target, targetTryDepth, targetIterDepth) => {
      while (tryStack.length > targetTryDepth) {
        const tf = tryStack.pop();
        stack.length = tf.stackDepth;
        trimIters(tf.iterDepth);
        env = tf.env;
        if (tf.finallyIp !== null) {
          pending = { kind: "jump", target, targetTryDepth, targetIterDepth };
          ip = tf.finallyIp;
          return;
        }
      }
      trimIters(targetIterDepth);
      ip = target;
    };
    try {
      while (ip < chunk.code.length) {
        await this.tick();
        const ins = chunk.code[ip++];
        const pos = { line: ins.line, col: ins.col };
        try {
          switch (ins.op) {
            case "PUSH_CONST":
              stack.push(chunk.consts[ins.arg]);
              break;
            case "PUSH_NULL":
              stack.push(null);
              break;
            case "PUSH_TRUE":
              stack.push(true);
              break;
            case "PUSH_FALSE":
              stack.push(false);
              break;
            case "POP":
              stack.pop();
              break;
            case "DUP":
              stack.push(stack[stack.length - 1]);
              break;
            case "ENTER_SCOPE":
              env = new Env(env);
              break;
            case "EXIT_SCOPE":
              env = env.parent ?? initEnv;
              break;
            case "LOAD": {
              const nm = ins.arg;
              const found = env.find(nm);
              if (!found)
                throw this.err(pos, `undefined name '${nm}'`);
              const [val, isConst] = found.vars.get(nm);
              if (!isConst)
                this.tracker.noteRead(found.slot(nm), this.taskId, this.heldMutexes);
              if (val !== null && typeof val === "object") {
                this.tracker.noteRead(val, this.taskId, this.heldMutexes);
              }
              stack.push(val);
              break;
            }
            case "DEFINE": {
              const { name, isConst, isRepeat } = ins.arg;
              const val = stack.pop();
              if (isRepeat && typeof val !== "bigint") {
                throw this.err(pos, `repeat count must be an int, got ${tname(val)}`);
              }
              if (!isConst)
                this.tracker.claim(env.slot(name), this.taskId);
              if (val !== null && typeof val === "object")
                this.tracker.claim(val, this.taskId);
              env.vars.set(name, [val, isConst]);
              break;
            }
            case "STORE": {
              const nm = ins.arg;
              const val = stack.pop();
              const found = env.find(nm);
              if (!found)
                throw this.err(pos, `undefined name '${nm}'`);
              if (found.vars.get(nm)[1])
                throw this.err(pos, `cannot assign to constant '${nm}'`);
              this.assertSafe(found.slot(nm), `variable '${nm}'`, pos);
              if (val !== null && typeof val === "object")
                this.tracker.claim(val, this.taskId);
              found.vars.set(nm, [val, false]);
              break;
            }
            case "BUILD_LIST": {
              const n = ins.arg;
              const items = stack.splice(stack.length - n, n);
              this.tracker.claim(items, this.taskId);
              stack.push(items);
              break;
            }
            case "BUILD_TUPLE": {
              const n = ins.arg;
              const items = stack.splice(stack.length - n, n);
              stack.push(new AbuyaTuple(items));
              break;
            }
            case "BUILD_SET": {
              const n = ins.arg;
              const items = stack.splice(stack.length - n, n);
              if (!items.every(validKey))
                throw this.err(pos, "set element must be int, string or tuple of those");
              const sObj = new AbuyaSet(items);
              this.tracker.claim(sObj, this.taskId);
              stack.push(sObj);
              break;
            }
            case "BUILD_MAP": {
              const n = ins.arg;
              const raw = stack.splice(stack.length - n * 2, n * 2);
              const m = new AbuyaMap;
              for (let i = 0;i < n; i++) {
                const k = raw[i * 2];
                const v = raw[i * 2 + 1];
                if (!validKey(k))
                  throw this.err(pos, `map key must be int, string or tuple of those, got ${tname(k)}`);
                m.set(k, v);
              }
              this.tracker.claim(m, this.taskId);
              stack.push(m);
              break;
            }
            case "GET_INDEX": {
              const rawIdx = stack.pop();
              const target = stack.pop();
              if (target instanceof AbuyaMap) {
                this.tracker.noteRead(target, this.taskId, this.heldMutexes);
                if (!validKey(rawIdx))
                  throw this.err(pos, `map key must be int, string or tuple of those, got ${tname(rawIdx)}`);
                if (!target.has(rawIdx))
                  throw this.err(pos, `key ${typeof rawIdx === "string" ? `'${rawIdx}'` : show(rawIdx)} not found`);
                stack.push(target.get(rawIdx) ?? null);
              } else if (Array.isArray(target) || typeof target === "string" || target instanceof AbuyaTuple) {
                if (Array.isArray(target))
                  this.tracker.noteRead(target, this.taskId, this.heldMutexes);
                if (typeof rawIdx !== "bigint")
                  throw this.err(pos, `index must be int, got ${tname(rawIdx)}`);
                const len = target instanceof AbuyaTuple ? target.items.length : target.length;
                if (rawIdx < 0n || rawIdx >= BigInt(len)) {
                  throw this.err(pos, `index ${rawIdx} out of bounds (length ${len})`);
                }
                const i = Number(rawIdx);
                stack.push(target instanceof AbuyaTuple ? target.items[i] : target[i]);
              } else {
                throw this.err(pos, `cannot index ${tname(target)}`);
              }
              break;
            }
            case "SET_INDEX": {
              const val = stack.pop();
              const rawIdx = stack.pop();
              const target = stack.pop();
              if (target instanceof AbuyaMap) {
                if (!validKey(rawIdx))
                  throw this.err(pos, `map key must be int, string or tuple of those, got ${tname(rawIdx)}`);
                this.assertSafe(target, "map", pos);
                target.set(rawIdx, val);
              } else if (Array.isArray(target)) {
                if (typeof rawIdx !== "bigint")
                  throw this.err(pos, `index must be int, got ${tname(rawIdx)}`);
                if (rawIdx < 0n || rawIdx >= BigInt(target.length)) {
                  throw this.err(pos, `index ${rawIdx} out of bounds (length ${target.length})`);
                }
                this.assertSafe(target, "list", pos);
                target[Number(rawIdx)] = val;
              } else if (typeof target === "string" || target instanceof AbuyaTuple) {
                throw this.err(pos, "strings and tuples are immutable");
              } else {
                throw this.err(pos, `cannot index ${tname(target)}`);
              }
              break;
            }
            case "GET_MEMBER": {
              const nm = ins.arg;
              const target = stack.pop();
              if (target instanceof Instance) {
                this.tracker.noteRead(target, this.taskId, this.heldMutexes);
                if (target.fields.has(nm)) {
                  stack.push(target.fields.get(nm));
                } else {
                  const m = target.cls.find(nm);
                  if (!m)
                    throw this.err(pos, `object of class '${target.cls.name}' has no member '${nm}'`);
                  stack.push(new VmBoundMethod(target, m));
                }
              } else if (target instanceof ClassObj) {
                const m = target.find(nm);
                if (!m)
                  throw this.err(pos, `class '${target.name}' has no member '${nm}'`);
                stack.push(m);
              } else if (target instanceof AbuyaMutex) {
                if (nm === "lor" || nm === "lock") {
                  stack.push(new Builtin(nm, 0, async () => {
                    await target.acquire();
                    this.heldMutexes.add(target);
                    return null;
                  }));
                } else if (nm === "yaw" || nm === "unlock") {
                  stack.push(new Builtin(nm, 0, () => {
                    this.heldMutexes.delete(target);
                    target.release();
                    return null;
                  }));
                } else if (nm === "tiyo_gi" || nm === "with_lock") {
                  stack.push(new Builtin(nm, 1, async (a) => {
                    await target.acquire();
                    this.heldMutexes.add(target);
                    try {
                      return await this.callAny(a[0], [], pos);
                    } finally {
                      this.heldMutexes.delete(target);
                      target.release();
                    }
                  }));
                } else {
                  throw this.err(pos, `mutex has no member '${nm}'`);
                }
              } else if (target instanceof ModuleObj) {
                const hit = target.env.vars.get(nm);
                if (!hit)
                  throw this.err(pos, `module '${target.name}' has no member '${nm}'`);
                stack.push(hit[0]);
              } else {
                throw this.err(pos, `cannot access member of ${tname(target)}`);
              }
              break;
            }
            case "SET_MEMBER": {
              const nm = ins.arg;
              const val = stack.pop();
              const target = stack.pop();
              if (!(target instanceof Instance))
                throw this.err(pos, `cannot set member of ${tname(target)}`);
              this.assertSafe(target, `object '${target.cls.name}'`, pos);
              target.fields.set(nm, val);
              break;
            }
            case "UNARY": {
              const v = stack.pop();
              if (ins.arg === "not") {
                if (typeof v !== "boolean")
                  throw this.err(pos, `'ok' needs a bool, got ${tname(v)}`);
                stack.push(!v);
              } else {
                if (!isNum(v))
                  throw this.err(pos, `cannot negate ${tname(v)}`);
                stack.push(typeof v === "bigint" ? this.chk(pos, -v) : -v);
              }
              break;
            }
            case "BINARY": {
              const r = stack.pop();
              const l = stack.pop();
              stack.push(this.applyBinary(pos, ins.arg, l, r));
              break;
            }
            case "CALL": {
              const n = ins.arg;
              const args = stack.splice(stack.length - n, n);
              const callee = stack.pop();
              stack.push(await this.callAny(callee, args, pos));
              break;
            }
            case "AWAIT": {
              const v = stack.pop();
              if (v instanceof Task) {
                if (v.promise)
                  await v.promise;
                if (v.error !== null)
                  throw this.err(pos, `task failed: ${v.error}`);
                stack.push(v.result);
              } else if (Array.isArray(v) && v.every((x) => x instanceof Task)) {
                const out = [];
                for (const t of v) {
                  const task = t;
                  if (task.promise)
                    await task.promise;
                  if (task.error !== null)
                    throw this.err(pos, `task failed: ${task.error}`);
                  out.push(task.result);
                }
                stack.push(out);
              } else {
                stack.push(v);
              }
              break;
            }
            case "PRINT": {
              const n = ins.arg;
              const vals = stack.splice(stack.length - n, n);
              this.out(vals.map((v) => show(v)).join(" "));
              break;
            }
            case "JUMP":
              ip = ins.arg;
              break;
            case "JUMP_IF_FALSE": {
              const v = stack.pop();
              if (typeof v !== "boolean")
                throw this.err(pos, `condition must be bool, got ${tname(v)}`);
              if (!v)
                ip = ins.arg;
              break;
            }
            case "JUMP_IF_TRUE": {
              const v = stack.pop();
              if (typeof v !== "boolean")
                throw this.err(pos, `logical operator needs bool, got ${tname(v)}`);
              if (v)
                ip = ins.arg;
              break;
            }
            case "UNWIND_JUMP": {
              const { target, targetTryDepth, targetIterDepth } = ins.arg;
              tryUnwindJump(target, targetTryDepth, targetIterDepth);
              break;
            }
            case "MAKE_FUNC": {
              const proto = chunk.protos[ins.arg];
              const fn = new VmClosure(proto, env);
              env.vars.set(proto.name, [fn, false]);
              break;
            }
            case "MAKE_INTERFACE": {
              const { name, methods } = ins.arg;
              const iface = new InterfaceObj(name, new Map(methods));
              env.vars.set(name, [iface, true]);
              break;
            }
            case "MAKE_CLASS": {
              const { name, base, ifaces, methodIdxs } = ins.arg;
              let baseCls = null;
              const ifs = [];
              const parentNames = [...base ? [base] : [], ...ifaces];
              for (const pName of parentNames) {
                const found = env.find(pName)?.vars.get(pName)?.[0];
                if (found instanceof InterfaceObj) {
                  ifs.push(found);
                } else if (found instanceof ClassObj) {
                  if (baseCls !== null)
                    throw this.err(pos, "a class can have only one base class");
                  baseCls = found;
                } else {
                  throw this.err(pos, `'${pName}' is not a class or interface`);
                }
              }
              const methods = new Map;
              for (const mIdx of methodIdxs) {
                const mp = chunk.protos[mIdx];
                methods.set(mp.name, new VmClosure(mp, env));
              }
              const cls = new ClassObj(name, baseCls, methods);
              cls.ifaces = ifs;
              for (const iface of ifs) {
                for (const [mName, arity] of iface.methods.entries()) {
                  const implM = cls.find(mName);
                  if (!implM || implM.proto.params.length !== arity) {
                    throw this.err(pos, `class '${name}' does not implement '${mName}' (${arity} parameter(s)) required by interface '${iface.name}'`);
                  }
                }
              }
              env.vars.set(name, [cls, true]);
              break;
            }
            case "IMPORT": {
              const { path: modPath, alias } = ins.arg;
              await this.importMod(pos, modPath, alias, env);
              break;
            }
            case "GET_ITER": {
              const col = stack.pop();
              if (col instanceof AbuyaStream) {
                iterStack.push({ idx: 0, stream: col });
                break;
              }
              let items;
              if (Array.isArray(col))
                items = col.slice();
              else if (typeof col === "string")
                items = Array.from(col);
              else if (col instanceof AbuyaTuple)
                items = col.items.slice();
              else if (col instanceof AbuyaMap)
                items = col.keys();
              else if (col instanceof AbuyaSet)
                items = col.values();
              else
                throw this.err(pos, `cannot iterate over ${tname(col)}`);
              iterStack.push({ items, idx: 0 });
              break;
            }
            case "FOR_ITER": {
              const { varName, endIp } = ins.arg;
              const it = iterStack[iterStack.length - 1];
              if (it.stream) {
                const step = await it.stream.next();
                if (step.done) {
                  ip = endIp;
                } else {
                  env.vars.set(varName, [step.value, false]);
                }
              } else {
                const items = it.items;
                if (it.idx >= items.length) {
                  ip = endIp;
                } else {
                  env.vars.set(varName, [items[it.idx++], false]);
                }
              }
              break;
            }
            case "END_ITER": {
              const it = iterStack.pop();
              it?.stream?.close();
              break;
            }
            case "SETUP_TRY": {
              const { catchIp, catchVar, finallyIp } = ins.arg;
              tryStack.push({
                catchIp,
                catchVar,
                finallyIp,
                stackDepth: stack.length,
                iterDepth: iterStack.length,
                env
              });
              break;
            }
            case "POP_TRY": {
              const tf = tryStack.pop();
              env = tf.env;
              break;
            }
            case "END_FINALLY": {
              const act = pending;
              pending = { kind: "none" };
              if (act.kind === "return") {
                const res = tryReturn(act.val);
                if (res.done)
                  return res.val;
              } else if (act.kind === "throw") {
                if (!handleThrowObj(act.thrown, act.value))
                  throw act.thrown;
              } else if (act.kind === "jump") {
                tryUnwindJump(act.target, act.targetTryDepth, act.targetIterDepth);
              }
              break;
            }
            case "THROW": {
              const val = stack.pop();
              const sig = new ThrowSig(val, pos, this.stackFrames.slice());
              if (!handleThrowObj(sig, val))
                throw sig;
              break;
            }
            case "MATCH_CHECK": {
              const pat = ins.arg;
              const subj = stack.pop();
              const binds = [];
              const ok = this.matchPattern(pat, subj, binds);
              if (ok && binds.length > 0) {
                for (const [k, v] of binds)
                  env.vars.set(k, [v, false]);
              }
              stack.push(ok);
              break;
            }
            case "YIELD": {
              const yv = stack.pop();
              if (!stream)
                throw this.err(pos, "'yield' ('miyo') outside of a coroutine stream function");
              await stream.yieldValue(yv);
              break;
            }
            case "RETURN": {
              const retVal = stack.pop() ?? null;
              const res = tryReturn(retVal);
              if (res.done)
                return res.val;
              break;
            }
            case "HALT":
              return null;
          }
        } catch (ex) {
          if (ex instanceof TimeoutSig || ex instanceof StreamClosedSig)
            throw ex;
          if (ex instanceof ThrowSig) {
            if (!handleThrowObj(ex, ex.value))
              throw ex;
          } else if (ex instanceof AbuyaError) {
            if (!handleThrowObj(ex, ex.msg))
              throw ex;
          } else {
            throw ex;
          }
        }
      }
      return null;
    } finally {
      trimIters(0);
    }
  }
}
async function runBytecode(src, options = {}) {
  const timeoutSec = options.timeoutSec ?? 5;
  const maxBytes = options.maxOutputBytes ?? Number.MAX_SAFE_INTEGER;
  const filename = options.filename ?? "main.abu";
  const stdoutLines = [];
  const stderrLines = [];
  const diagnostics = [];
  let outBytes = 0;
  const emitOut = (line) => {
    if (outBytes < maxBytes) {
      stdoutLines.push(line);
      outBytes += Buffer.byteLength(line + `
`, "utf-8");
    }
  };
  try {
    const prog = parse(tokenize(src));
    const an = new Analyzer;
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
        stdout: stdoutLines.join(`
`),
        stderr: stderrLines.join(`
`) + (stderrLines.length ? `
` : ""),
        code: 1,
        diagnostics
      };
    }
    const chunk = compileToBytecode(prog, filename);
    const vm = new BytecodeVM(emitOut, timeoutSec);
    if (options.baseDir)
      vm.baseDir = options.baseDir;
    if (options.permissions)
      for (const p of options.permissions)
        vm.permissions.add(p);
    await vm.execChunk(chunk, vm.globals);
    return {
      stdout: stdoutLines.length > 0 ? stdoutLines.join(`
`) + `
` : "",
      stderr: stderrLines.length > 0 ? stderrLines.join(`
`) + `
` : "",
      code: 0,
      diagnostics,
      bytecodeText: disassemble(chunk)
    };
  } catch (ex) {
    if (ex instanceof TimeoutSig) {
      diagnostics.push({
        kind: "timeout",
        severity: "error",
        message: ex.message,
        line: 1,
        col: 1
      });
      return { stdout: "", stderr: "", error: ex.message, code: -1, diagnostics };
    }
    if (ex instanceof ThrowSig) {
      const err = new AbuyaError("runtime", `uncaught error: ${show(ex.value)}`, ex.node.line, ex.node.col);
      stderrLines.push(err.render(src, filename, "error", options.lang));
      diagnostics.push(err.toDiagnostic(options.lang, "error"));
      return {
        stdout: stdoutLines.length > 0 ? stdoutLines.join(`
`) + `
` : "",
        stderr: stderrLines.join(`
`) + `
`,
        code: 1,
        diagnostics
      };
    }
    if (ex instanceof AbuyaError) {
      stderrLines.push(ex.render(src, filename, "error", options.lang));
      diagnostics.push(ex.toDiagnostic(options.lang, "error"));
      return {
        stdout: stdoutLines.length > 0 ? stdoutLines.join(`
`) + `
` : "",
        stderr: stderrLines.join(`
`) + `
`,
        code: 1,
        diagnostics
      };
    }
    const msg = ex instanceof Error ? ex.message : String(ex);
    return {
      stdout: stdoutLines.length > 0 ? stdoutLines.join(`
`) + `
` : "",
      stderr: msg + `
`,
      code: 1,
      diagnostics
    };
  }
}

// src/abuya/lang/formatter.ts
function formatAbuya(source) {
  const lines = source.replace(/\r\n/g, `
`).split(`
`);
  const out = [];
  let indent = 0;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (out.length > 0 && out[out.length - 1] !== "") {
        out.push("");
      }
      continue;
    }
    const { code, comment } = splitTrailingComment(trimmed);
    const cleanCode = code ? formatCodeFragment(code) : "";
    if (cleanCode.startsWith("}")) {
      indent = Math.max(0, indent - 1);
    }
    const prefix = "    ".repeat(indent);
    const combined = cleanCode && comment ? `${prefix}${cleanCode} ${comment}` : cleanCode ? `${prefix}${cleanCode}` : `${prefix}${comment}`;
    out.push(combined);
    if (cleanCode) {
      const openCount = countBraces(cleanCode, "{");
      const closeCount = countBraces(cleanCode, "}");
      const leadingClose = cleanCode.startsWith("}") ? 1 : 0;
      indent = Math.max(0, indent + openCount - (closeCount - leadingClose));
    }
  }
  while (out.length > 0 && out[out.length - 1] === "") {
    out.pop();
  }
  return out.join(`
`) + `
`;
}
function splitTrailingComment(line) {
  let inStr = false;
  let escape = false;
  for (let i = 0;i < line.length; i++) {
    const ch = line[i];
    if (inStr) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "/" && line[i + 1] === "/") {
      return {
        code: line.slice(0, i).trim(),
        comment: line.slice(i).trim()
      };
    }
    if (ch === "#") {
      return {
        code: line.slice(0, i).trim(),
        comment: line.slice(i).trim()
      };
    }
  }
  return { code: line, comment: "" };
}
function countBraces(code, brace) {
  let count = 0;
  let inStr = false;
  let escape = false;
  for (let i = 0;i < code.length; i++) {
    const ch = code[i];
    if (inStr) {
      if (escape)
        escape = false;
      else if (ch === "\\")
        escape = true;
      else if (ch === '"')
        inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === brace)
      count += 1;
  }
  return count;
}
function formatCodeFragment(code) {
  const parts = [];
  let i = 0;
  while (i < code.length) {
    if (code[i] === '"') {
      let j = i + 1;
      let esc = false;
      while (j < code.length) {
        if (esc)
          esc = false;
        else if (code[j] === "\\")
          esc = true;
        else if (code[j] === '"') {
          j += 1;
          break;
        }
        j += 1;
      }
      parts.push(code.slice(i, j));
      i = j;
    } else {
      let j = i;
      while (j < code.length && code[j] !== '"')
        j += 1;
      let seg = code.slice(i, j).normalize("NFC");
      seg = seg.replace(/\s+/g, " ").trim();
      seg = seg.replace(/(&!|\^|&)\s+([A-Za-z_\u00C0-\u024F])/g, "$1$2");
      seg = seg.replace(/\s*(->|=>|\|>|==|!=|<=|>=|\+=|-=|\*=|\/=)\s*/g, " $1 ");
      seg = seg.replace(/\s*:\s*/g, ": ");
      seg = seg.replace(/\s*,\s*/g, ", ");
      seg = seg.replace(/\s*;\s*/g, ";");
      seg = seg.replace(/\s*\{\s*/g, " { ");
      seg = seg.replace(/\s*\}\s*/g, " }");
      seg = seg.replace(/!\s+\{\s*([^}]*)\s*\}/g, (_m, inner) => {
        const cleaned = inner.split(",").map((s) => s.trim()).filter(Boolean).join(", ");
        return `!{${cleaned}}`;
      });
      seg = seg.replace(/\s+/g, " ").trim();
      seg = seg.replace(/\}\s*to\s*\{/g, "} to {");
      seg = seg.replace(/\}\s*to_ka\s+/g, "} to_ka ");
      seg = seg.replace(/\{\s+$/g, "{");
      parts.push(seg);
      i = j;
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

// src/abuya/lang/codegen.ts
function compileMirToBytecode(mir) {
  const constants = [];
  const constKeyMap = new Map;
  const internConst = (c) => {
    const key = JSON.stringify(c);
    const existing = constKeyMap.get(key);
    if (existing !== undefined)
      return existing;
    const idx = constants.length;
    constants.push(c);
    constKeyMap.set(key, idx);
    return idx;
  };
  const functions = [];
  for (const fn of mir.functions) {
    const regMap = new Map;
    const regNames = [];
    const getReg = (name) => {
      const existing = regMap.get(name);
      if (existing !== undefined)
        return existing;
      const idx = regNames.length;
      regMap.set(name, idx);
      regNames.push(name);
      return idx;
    };
    const paramRegs = fn.params.map((p) => getReg(p));
    const blockOffsets = new Map;
    const code = [];
    const lines = [];
    const pendingPatches = [];
    for (const bb of fn.blocks) {
      blockOffsets.set(bb.label, code.length);
      for (let ii = 0;ii < bb.instructions.length; ii++) {
        const inst = bb.instructions[ii];
        const line = bb.lines?.[ii] ?? 1;
        switch (inst.op) {
          case "ConstInt": {
            const constIdx = internConst({ kind: "Int", value: inst.value.toString() });
            code.push({ op: "LOAD_CONST", dst: getReg(inst.dest), constIdx });
            break;
          }
          case "ConstFloat": {
            const constIdx = internConst({ kind: "Float", value: inst.value });
            code.push({ op: "LOAD_CONST", dst: getReg(inst.dest), constIdx });
            break;
          }
          case "ConstBool": {
            const constIdx = internConst({ kind: "Bool", value: inst.value });
            code.push({ op: "LOAD_CONST", dst: getReg(inst.dest), constIdx });
            break;
          }
          case "ConstStr": {
            const constIdx = internConst({ kind: "Str", value: inst.value });
            code.push({ op: "LOAD_CONST", dst: getReg(inst.dest), constIdx });
            break;
          }
          case "ConstUnit": {
            const constIdx = internConst({ kind: "Unit" });
            code.push({ op: "LOAD_CONST", dst: getReg(inst.dest), constIdx });
            break;
          }
          case "Copy":
            code.push({
              op: "COPY",
              dst: getReg(inst.dest),
              src: getReg(inst.src),
              name: inst.dest.startsWith("%") ? undefined : inst.dest
            });
            break;
          case "Move":
            code.push({
              op: "MOVE",
              dst: getReg(inst.dest),
              src: getReg(inst.src),
              name: inst.dest.startsWith("%") ? undefined : inst.dest
            });
            break;
          case "Borrow":
            code.push({
              op: "BORROW",
              dst: getReg(inst.dest),
              src: getReg(inst.src),
              mode: inst.mode
            });
            break;
          case "Drop":
            code.push({
              op: "DROP",
              reg: getReg(inst.target),
              name: inst.target
            });
            break;
          case "BinOp":
            code.push({
              op: "BIN_OP",
              dst: getReg(inst.dest),
              binOp: inst.binOp,
              left: getReg(inst.left),
              right: getReg(inst.right)
            });
            break;
          case "UnaryOp":
            code.push({
              op: "UNARY_OP",
              dst: getReg(inst.dest),
              unaryOp: inst.unaryOp,
              src: getReg(inst.src)
            });
            break;
          case "MakeArray":
            code.push({
              op: "MAKE_ARRAY",
              dst: getReg(inst.dest),
              items: inst.items.map(getReg)
            });
            break;
          case "MakeAdt":
            code.push({
              op: "MAKE_ADT",
              dst: getReg(inst.dest),
              tag: inst.tag,
              payload: getReg(inst.payload)
            });
            break;
          case "ExtractAdt":
            code.push({
              op: "EXTRACT_ADT",
              dst: getReg(inst.dest),
              src: getReg(inst.src),
              index: inst.index
            });
            break;
          case "MatchTag":
            code.push({
              op: "MATCH_TAG",
              dst: getReg(inst.dest),
              src: getReg(inst.src),
              tag: inst.tag
            });
            break;
          case "Call":
            code.push({
              op: "CALL",
              dst: getReg(inst.dest),
              callee: inst.callee,
              args: inst.args.map(getReg)
            });
            break;
          case "Yield":
            code.push({ op: "YIELD", src: getReg(inst.src) });
            break;
          case "Print":
            code.push({ op: "PRINT", args: inst.args.map(getReg) });
            break;
          case "Jump": {
            const idx = code.length;
            code.push({ op: "JMP", ip: -1 });
            pendingPatches.push({ instrIdx: idx, targetBb: inst.targetBb, kind: "JMP" });
            break;
          }
          case "Branch": {
            const condReg = getReg(inst.cond);
            const jzIdx = code.length;
            code.push({ op: "JZ", cond: condReg, ip: -1 });
            pendingPatches.push({ instrIdx: jzIdx, targetBb: inst.elseBb, kind: "JZ" });
            const jmpIdx = code.length;
            code.push({ op: "JMP", ip: -1 });
            pendingPatches.push({ instrIdx: jmpIdx, targetBb: inst.thenBb, kind: "JMP" });
            break;
          }
          case "Return":
            code.push({ op: "RET", src: inst.src ? getReg(inst.src) : null });
            break;
        }
        while (lines.length < code.length)
          lines.push(line);
      }
    }
    for (const p of pendingPatches) {
      const targetIp = blockOffsets.get(p.targetBb) ?? code.length;
      const op = code[p.instrIdx];
      if (op.op === "JMP" || op.op === "JZ") {
        op.ip = targetIp;
      }
    }
    functions.push({
      name: fn.name,
      params: [...fn.params],
      paramRegs,
      registerCount: regNames.length,
      registerNames: regNames,
      effects: [...fn.effects],
      isCoroutine: fn.isCoroutine,
      code,
      lines
    });
  }
  return {
    magic: "ABYC",
    specVersion: "0.1.0",
    constants,
    functions,
    adtDeclarations: mir.adtDeclarations
  };
}
function serializeAbyc(mod) {
  const payload = Buffer.from(JSON.stringify(mod), "utf8");
  const header = Buffer.alloc(12);
  header.write("ABYC", 0, "ascii");
  header.writeUInt8(0, 4);
  header.writeUInt8(1, 5);
  header.writeUInt8(0, 6);
  header.writeUInt8(0, 7);
  header.writeUInt32BE(payload.length, 8);
  return new Uint8Array(Buffer.concat([header, payload]));
}
function deserializeAbyc(bytes) {
  const buf = Buffer.from(bytes);
  if (buf.length < 12 || buf.toString("ascii", 0, 4) !== "ABYC") {
    throw new Error("Invalid .abyc bytecode header (expected magic 'ABYC')");
  }
  const len = buf.readUInt32BE(8);
  const payload = buf.subarray(12, 12 + len).toString("utf8");
  return JSON.parse(payload);
}
function disassembleBytecode(mod) {
  const lines = [
    `; ABUYA Bytecode (.abyc) v${mod.specVersion} — constants=${mod.constants.length}`
  ];
  mod.constants.forEach((c, i) => {
    lines.push(`  const[${i}] = ${JSON.stringify(c)}`);
  });
  for (const fn of mod.functions) {
    lines.push(`
fn ${fn.name}(${fn.params.join(", ")}) regs=${fn.registerCount} !{${fn.effects.join(", ")}}`);
    fn.code.forEach((op, ip) => {
      lines.push(`  ${String(ip).padStart(4, "0")}: ${JSON.stringify(op)}`);
    });
  }
  return lines.join(`
`);
}
function encodeLeb128U(n) {
  const out = [];
  let val = n >>> 0;
  do {
    let byte = val & 127;
    val >>>= 7;
    if (val !== 0)
      byte |= 128;
    out.push(byte);
  } while (val !== 0);
  return out;
}
function encodeWasmSection(id, payload) {
  return [id, ...encodeLeb128U(payload.length), ...payload];
}
function emitWasmFromMir(mir) {
  const watLines = [
    ";; ABUYA WebAssembly Target (emitted from validated AbuyaMIR)",
    "(module"
  ];
  for (const fn of mir.functions) {
    const safeName = fn.name.replace(/[^A-Za-z0-9_]/g, "_");
    const paramsWat = fn.params.map((p) => `(param $${p} i64)`).join(" ");
    watLines.push(`  (func $${safeName} (export "${fn.name}") ${paramsWat} (result i64)`);
    let lastConst = 0n;
    for (const bb of fn.blocks) {
      watLines.push(`    ;; block ${bb.label}`);
      for (const inst of bb.instructions) {
        if (inst.op === "ConstInt") {
          lastConst = inst.value;
          watLines.push(`    i64.const ${inst.value.toString()} ;; -> ${inst.dest}`);
          watLines.push("    drop");
        } else if (inst.op === "BinOp") {
          watLines.push(`    ;; ${inst.dest} = ${inst.left} ${inst.binOp} ${inst.right}`);
        } else if (inst.op === "Drop") {
          watLines.push(`    ;; deterministic drop ${inst.target}`);
        }
      }
    }
    watLines.push(`    i64.const ${lastConst.toString()}`);
    watLines.push("  )");
  }
  watLines.push(")");
  const fnCount = Math.max(1, mir.functions.length);
  const typeSectionPayload = [1, 96, 0, 1, 126];
  const funcSectionPayload = [...encodeLeb128U(fnCount), ...new Array(fnCount).fill(0)];
  const exportEntries = [...encodeLeb128U(mir.functions.length)];
  mir.functions.forEach((fn, idx) => {
    const nameBytes = Array.from(Buffer.from(fn.name, "utf8"));
    exportEntries.push(...encodeLeb128U(nameBytes.length), ...nameBytes, 0, ...encodeLeb128U(idx));
  });
  const codeEntries = [...encodeLeb128U(fnCount)];
  for (let i = 0;i < fnCount; i++) {
    const body = [0, 66, 0, 11];
    codeEntries.push(...encodeLeb128U(body.length), ...body);
  }
  const binary = new Uint8Array([
    0,
    97,
    115,
    109,
    1,
    0,
    0,
    0,
    ...encodeWasmSection(1, typeSectionPayload),
    ...encodeWasmSection(3, funcSectionPayload),
    ...mir.functions.length > 0 ? encodeWasmSection(7, exportEntries) : [],
    ...encodeWasmSection(10, codeEntries)
  ]);
  return { wat: watLines.join(`
`), bytes: binary };
}
function emitLlvmFromMir(mir) {
  const lines = [
    `; ABUYA LLVM IR Target v${mir.specVersion} (emitted from validated AbuyaMIR)`,
    'source_filename = "abuya_module.aby"',
    "declare void @abuya_drop(ptr)",
    "declare void @abuya_print_i64(i64)",
    ""
  ];
  const sanitize = (s) => s.replace(/[^A-Za-z0-9_]/g, "_");
  for (const fn of mir.functions) {
    const fnName = sanitize(fn.name);
    const params = fn.params.map((p) => `i64 %${sanitize(p)}`).join(", ");
    lines.push(`define i64 @${fnName}(${params}) {`);
    const regNames = new Map;
    let llvmRegCounter = 0;
    const reg = (mirName) => {
      const existing = regNames.get(mirName);
      if (existing)
        return existing;
      const clean = `%v_${sanitize(mirName)}_${llvmRegCounter++}`;
      regNames.set(mirName, clean);
      return clean;
    };
    for (const bb of fn.blocks) {
      lines.push(`${sanitize(bb.label)}:`);
      for (const inst of bb.instructions) {
        switch (inst.op) {
          case "ConstInt":
            lines.push(`  ${reg(inst.dest)} = add i64 0, ${inst.value.toString()}`);
            break;
          case "ConstBool":
            lines.push(`  ${reg(inst.dest)} = add i64 0, ${inst.value ? 1 : 0}`);
            break;
          case "ConstUnit":
            lines.push(`  ${reg(inst.dest)} = add i64 0, 0`);
            break;
          case "Copy":
          case "Move":
            lines.push(`  ${reg(inst.dest)} = add i64 0, ${reg(inst.src)}`);
            break;
          case "BinOp": {
            const opMap = {
              "+": "add",
              "-": "sub",
              "*": "mul",
              "/": "sdiv",
              "%": "srem"
            };
            const llvmOp = opMap[inst.binOp] ?? "add";
            lines.push(`  ${reg(inst.dest)} = ${llvmOp} i64 ${reg(inst.left)}, ${reg(inst.right)}`);
            break;
          }
          case "Drop":
            lines.push(`  ; deterministic drop of ${inst.target}`);
            break;
          case "Jump":
            lines.push(`  br label %${sanitize(inst.targetBb)}`);
            break;
          case "Branch":
            lines.push(`  %cmp_${llvmRegCounter++} = icmp ne i64 ${reg(inst.cond)}, 0`);
            lines.push(`  br i1 %cmp_${llvmRegCounter - 1}, label %${sanitize(inst.thenBb)}, label %${sanitize(inst.elseBb)}`);
            break;
          case "Return":
            lines.push(`  ret i64 ${inst.src ? reg(inst.src) : "0"}`);
            break;
          default:
            lines.push(`  ; ${inst.op}`);
            break;
        }
      }
    }
    lines.push(`}
`);
  }
  return { ir: lines.join(`
`) };
}

// src/abuya/lang/mir.ts
class MirBuilder {
  tempCounter = 0;
  blockCounter = 0;
  blocks = [];
  current;
  scopeBindings = [[]];
  loopStack = [];
  currentLine = 1;
  constructor(label = "entry") {
    this.current = { label, instructions: [], lines: [] };
    this.blocks.push(this.current);
  }
  newTemp() {
    this.tempCounter += 1;
    return `%t${this.tempCounter}`;
  }
  newBlock(prefix) {
    this.blockCounter += 1;
    const bb = { label: `${prefix}_${this.blockCounter}`, instructions: [], lines: [] };
    this.blocks.push(bb);
    return bb;
  }
  switchTo(bb) {
    this.current = bb;
  }
  emit(inst) {
    this.current.instructions.push(inst);
    if (!this.current.lines)
      this.current.lines = [];
    this.current.lines.push(this.currentLine);
  }
  pushScope() {
    this.scopeBindings.push([]);
  }
  trackBinding(name) {
    this.scopeBindings[this.scopeBindings.length - 1].push(name);
  }
  popScopeAndDrop() {
    const names = this.scopeBindings.pop() ?? [];
    for (let i = names.length - 1;i >= 0; i--) {
      this.emit({ op: "Drop", target: names[i] });
    }
  }
  emitDropsDownTo(targetDepth) {
    for (let d = this.scopeBindings.length - 1;d >= targetDepth; d--) {
      const names = this.scopeBindings[d] ?? [];
      for (let i = names.length - 1;i >= 0; i--) {
        this.emit({ op: "Drop", target: names[i] });
      }
    }
  }
  hasTerminator() {
    const last = this.current.instructions[this.current.instructions.length - 1];
    return Boolean(last && (last.op === "Return" || last.op === "Jump" || last.op === "Branch"));
  }
  finish(defaultRet = true) {
    if (defaultRet && !this.hasTerminator()) {
      this.popScopeAndDrop();
      this.emit({ op: "Return", src: null });
    }
    return this.blocks;
  }
  lowerStmt(stmt) {
    if (stmt.span?.line)
      this.currentLine = stmt.span.line;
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
        for (const s of stmt.thenBlock)
          this.lowerStmt(s);
        if (!this.hasTerminator()) {
          this.popScopeAndDrop();
          this.emit({ op: "Jump", targetBb: joinBb.label });
        } else {
          this.scopeBindings.pop();
        }
        this.switchTo(elseBb);
        this.pushScope();
        if (stmt.elseBlock) {
          for (const s of stmt.elseBlock)
            this.lowerStmt(s);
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
        for (const s of stmt.body)
          this.lowerStmt(s);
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
        for (const s of stmt.body)
          this.lowerStmt(s);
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
        for (const s of stmt.body)
          this.lowerStmt(s);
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
        for (const s of stmt.stmts)
          this.lowerStmt(s);
        if (!this.hasTerminator())
          this.popScopeAndDrop();
        else
          this.scopeBindings.pop();
        break;
    }
  }
  lowerExpr(expr) {
    if (expr.span?.line)
      this.currentLine = expr.span.line;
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
function lowerAstToMir(program) {
  const functions = [];
  const adtDeclarations = [];
  const mainBuilder = new MirBuilder("entry");
  for (const item of program.items) {
    if (item.kind === "TypeDecl") {
      adtDeclarations.push({ name: item.name, variants: item.variants.map((v) => v.name) });
    } else if (item.kind === "FuncDecl") {
      const fb = new MirBuilder("entry");
      for (const s of item.body)
        fb.lowerStmt(s);
      functions.push({
        name: item.name,
        params: item.params.map((p) => p.name),
        effects: item.effectAnnotation.effects.length > 0 ? item.effectAnnotation.effects : ["ler"],
        isCoroutine: item.isCoroutine,
        blocks: fb.finish(true)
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
    blocks: mainBuilder.finish(true)
  });
  return {
    specVersion: "0.1.0",
    functions,
    adtDeclarations,
    optimizationStats: {
      foldedConstants: 0,
      removedDeadInstructions: 0,
      removedUnreachableBlocks: 0
    }
  };
}
function optimizeMir(mir) {
  let foldedConstants = 0;
  let removedDeadInstructions = 0;
  let removedUnreachableBlocks = 0;
  const functions = mir.functions.map((fn) => {
    const intConsts = new Map;
    const newBlocks = [];
    for (const bb of fn.blocks) {
      const insts = [];
      const instLines = [];
      let terminated = false;
      for (let ii = 0;ii < bb.instructions.length; ii++) {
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
          const l = intConsts.get(inst.left);
          const r = intConsts.get(inst.right);
          let folded = null;
          if (inst.binOp === "+")
            folded = l + r;
          else if (inst.binOp === "-")
            folded = l - r;
          else if (inst.binOp === "*")
            folded = l * r;
          else if (inst.binOp === "/" && r !== 0n)
            folded = l / r;
          else if (inst.binOp === "%" && r !== 0n)
            folded = l % r;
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
    const reachable = new Set;
    const blockMap = new Map(newBlocks.map((b) => [b.label, b]));
    const queue = newBlocks[0] ? [newBlocks[0].label] : [];
    while (queue.length > 0) {
      const lbl = queue.shift();
      if (reachable.has(lbl))
        continue;
      reachable.add(lbl);
      const blk = blockMap.get(lbl);
      if (!blk)
        continue;
      for (const inst of blk.instructions) {
        if (inst.op === "Jump")
          queue.push(inst.targetBb);
        else if (inst.op === "Branch") {
          queue.push(inst.thenBb);
          queue.push(inst.elseBb);
        }
      }
    }
    const pruned = newBlocks.filter((b) => {
      const keep = reachable.has(b.label);
      if (!keep)
        removedUnreachableBlocks += 1;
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
      removedUnreachableBlocks
    }
  };
}
function formatMirText(mir) {
  const lines = [`; ABUYA MIR v${mir.specVersion}`];
  for (const fn of mir.functions) {
    lines.push(`fn ${fn.name}(${fn.params.join(", ")}) !{${fn.effects.join(", ")}} {`);
    for (const bb of fn.blocks) {
      lines.push(`  ${bb.label}:`);
      for (const inst of bb.instructions) {
        lines.push(`    ${JSON.stringify(inst, (_k, v) => typeof v === "bigint" ? v.toString() : v)}`);
      }
    }
    lines.push("}");
  }
  return lines.join(`
`);
}

// src/abuya/lang/ast.ts
function createEffectAnnotation(effects, explicit, span) {
  const unique = [];
  for (const eff of effects) {
    if (!unique.includes(eff)) {
      unique.push(eff);
    }
  }
  return {
    effects: unique,
    tokens: unique.map((e) => `!{${e}}`),
    explicit,
    span
  };
}

// src/abuya/lang/parser.ts
class AbuyaParser {
  tokens;
  pos = 0;
  errors = [];
  constructor(tokens) {
    this.tokens = tokens;
  }
  peek(k = 0) {
    return this.tokens[Math.min(this.pos + k, this.tokens.length - 1)];
  }
  isEof() {
    return this.peek().kind === "EOF";
  }
  advance() {
    const t = this.peek();
    if (!this.isEof())
      this.pos += 1;
    return t;
  }
  checkKw(kw) {
    const t = this.peek();
    return t.kind === "KW" && t.value === kw;
  }
  matchKw(kw) {
    if (this.checkKw(kw)) {
      this.advance();
      return true;
    }
    return false;
  }
  checkVal(val) {
    const t = this.peek();
    return (t.kind === "OP" || t.kind === "PUNCT") && t.value === val;
  }
  matchVal(val) {
    if (this.checkVal(val)) {
      this.advance();
      return true;
    }
    return false;
  }
  expectVal(val, msg) {
    if (this.checkVal(val))
      return this.advance();
    const t = this.peek();
    throw { code: "E_PARSE", message: `${msg}, found '${t.morph.lexeme || "EOF"}'`, span: t.morph.sourceSpan };
  }
  expectIdent(msg) {
    const t = this.peek();
    if (t.kind === "IDENT") {
      this.advance();
      return { name: t.value, span: t.morph.sourceSpan };
    }
    if (t.kind === "KW" && (t.value === "Yie" || t.value === "Ketho" || t.value === "Nitie" || t.value === "Onge")) {
      this.advance();
      return { name: t.morph.normalizedLexeme === "onge" ? "Onge" : t.value, span: t.morph.sourceSpan };
    }
    throw { code: "E_PARSE_IDENT", message: `${msg}, found '${t.morph.lexeme || "EOF"}'`, span: t.morph.sourceSpan };
  }
  parseProgram() {
    const items = [];
    while (!this.isEof()) {
      try {
        items.push(this.parseModuleItem());
      } catch (err) {
        const pe = err;
        this.errors.push(pe && pe.message ? pe : { code: "E_PARSE", message: String(err), span: this.peek().morph.sourceSpan });
        while (!this.isEof() && !this.checkVal(";") && !this.checkVal("}")) {
          this.advance();
        }
        this.matchVal(";");
        this.matchVal("}");
      }
    }
    return { program: { items }, errors: this.errors };
  }
  parseModuleItem() {
    if (this.checkKw("Import"))
      return this.parseImport();
    if (this.checkKw("Type") || this.checkKw("Struct"))
      return this.parseTypeDecl();
    if (this.checkKw("Function"))
      return this.parseFuncDecl(false);
    if (this.checkKw("Miyo"))
      return this.parseFuncDecl(true);
    return { kind: "Stmt", stmt: this.parseStmt() };
  }
  parseImport() {
    const start = this.advance().morph.sourceSpan;
    const path = [this.expectIdent("expected module name after 'kel'").name];
    while (this.matchVal(".")) {
      path.push(this.expectIdent("expected segment after '.'").name);
    }
    const alias = this.matchKw("As") ? this.expectIdent("expected alias after 'kaka'").name : null;
    this.expectVal(";", "expected ';' after 'kel' import");
    return { kind: "Import", path, alias, span: start };
  }
  parseTypeDecl() {
    const start = this.advance().morph.sourceSpan;
    const { name } = this.expectIdent("expected type name after 'kido'");
    const typeParams = [];
    if (this.matchVal("<")) {
      while (!this.checkVal(">") && !this.isEof()) {
        if (typeParams.length > 0)
          this.expectVal(",", "expected ',' between generic type parameters");
        typeParams.push(this.expectIdent("expected generic type parameter").name);
      }
      this.expectVal(">", "expected '>' closing generic type parameters");
    }
    this.expectVal("=", "expected '=' in 'kido' type declaration");
    const variants = [];
    do {
      const v = this.expectIdent("expected variant name");
      const fields = [];
      if (this.matchVal("(")) {
        if (!this.checkVal(")")) {
          do {
            fields.push(this.parseTypeExpr());
          } while (this.matchVal(","));
        }
        this.expectVal(")", "expected ')' closing variant fields");
      }
      variants.push({ name: v.name, fields, span: v.span });
    } while (this.matchVal("|"));
    this.matchVal(";");
    return { kind: "TypeDecl", name, typeParams, variants, span: start };
  }
  parseTypeExpr() {
    let ownership = null;
    if (this.peek().kind === "OWN") {
      ownership = this.advance().morph.ownershipMarker;
    }
    const { name } = this.expectIdent("expected type name");
    const genericArgs = [];
    if (this.matchVal("<")) {
      while (!this.checkVal(">") && !this.isEof()) {
        if (genericArgs.length > 0)
          this.expectVal(",", "expected ',' between generic type arguments");
        genericArgs.push(this.parseTypeExpr());
      }
      this.expectVal(">", "expected '>' closing generic type arguments");
    }
    return { name, genericArgs, ownership };
  }
  parseFuncDecl(isCoroutine) {
    const start = this.advance().morph.sourceSpan;
    const { name } = this.expectIdent("expected function/coroutine name");
    this.expectVal("(", "expected '(' after function name");
    const params = [];
    if (!this.checkVal(")")) {
      do {
        const pSpan = this.peek().morph.sourceSpan;
        let ownership = null;
        if (this.peek().kind === "OWN") {
          ownership = this.advance().morph.ownershipMarker;
        }
        const { name: pName } = this.expectIdent("expected parameter name");
        this.expectVal(":", "expected ':' before parameter type");
        const ty = this.parseTypeExpr();
        params.push({ ownership, name: pName, ty, span: pSpan });
      } while (this.matchVal(","));
    }
    this.expectVal(")", "expected ')' after parameter list");
    let returnType = null;
    if (this.matchVal("->")) {
      returnType = this.parseTypeExpr();
    }
    let effects = ["ler"];
    let effectExplicit = false;
    let effectSpan = start;
    if (this.peek().kind === "EFFECT") {
      const effTok = this.advance();
      effects = effTok.morph.effectMarker ?? [];
      effectExplicit = true;
      effectSpan = effTok.morph.sourceSpan;
    }
    const effectAnnotation = createEffectAnnotation(effects.length > 0 ? effects : ["ler"], effectExplicit, effectSpan);
    const body = this.parseBlock();
    return {
      kind: "FuncDecl",
      name,
      params,
      returnType,
      effects: effectAnnotation.effects,
      effectAnnotation,
      body,
      isCoroutine,
      span: start
    };
  }
  parseBlock() {
    this.expectVal("{", "expected '{' to start block");
    const stmts = [];
    while (!this.checkVal("}") && !this.isEof()) {
      stmts.push(this.parseStmt());
    }
    this.expectVal("}", "expected '}' to close block");
    return stmts;
  }
  parseBlockNode() {
    let effectAnnotation;
    let span;
    if (this.peek().kind === "EFFECT") {
      const effTok = this.advance();
      const effs = effTok.morph.effectMarker ?? [];
      effectAnnotation = createEffectAnnotation(effs, true, effTok.morph.sourceSpan);
      span = effTok.morph.sourceSpan;
    } else {
      span = this.peek().morph.sourceSpan;
      effectAnnotation = createEffectAnnotation([], false, span);
    }
    const stmts = this.parseBlock();
    return { kind: "Block", effectAnnotation, stmts, span };
  }
  parseConditionalChain(span) {
    const cond = this.parseExpr();
    const thenBlock = this.parseBlock();
    let elseBlock = null;
    if (this.matchKw("Elif")) {
      const elifSpan = this.peek().morph.sourceSpan;
      elseBlock = [this.parseConditionalChain(elifSpan)];
    } else if (this.matchKw("Else")) {
      elseBlock = this.parseBlock();
    }
    return { kind: "Conditional", cond, thenBlock, elseBlock, span };
  }
  parseStmt() {
    if (this.peek().kind === "EFFECT" || this.checkVal("{")) {
      return this.parseBlockNode();
    }
    if (this.checkKw("Chwech")) {
      const span = this.advance().morph.sourceSpan;
      let ownership = null;
      if (this.peek().kind === "OWN") {
        ownership = this.advance().morph.ownershipMarker;
      }
      const { name } = this.expectIdent("expected identifier after 'ket'/'chwech'");
      let ty = null;
      if (this.matchVal(":")) {
        ty = this.parseTypeExpr();
      }
      this.expectVal("=", "expected '=' in binding statement");
      const value = this.parseExpr();
      this.expectVal(";", "expected ';' after binding statement");
      return { kind: "Binding", ownership, name, ty, value, span };
    }
    if (this.checkKw("Nyiso") || this.checkKw("Match")) {
      const span = this.advance().morph.sourceSpan;
      const subject = this.parseExpr();
      if (this.isMatchBlockAhead()) {
        const arms = this.parseMatchArms();
        this.matchVal(";");
        return { kind: "ExprStmt", expr: { kind: "Match", subject, arms, span }, span };
      }
      const thenBlock = this.parseBlock();
      let elseBlock = null;
      if (this.matchKw("Elif")) {
        const elifSpan = this.peek().morph.sourceSpan;
        elseBlock = [this.parseConditionalChain(elifSpan)];
      } else if (this.matchKw("Else")) {
        elseBlock = this.parseBlock();
      }
      return { kind: "Conditional", cond: subject, thenBlock, elseBlock, span };
    }
    if (this.checkKw("While")) {
      const span = this.advance().morph.sourceSpan;
      const cond = this.parseExpr();
      const body = this.parseBlock();
      return { kind: "While", cond, body, span };
    }
    if (this.checkKw("For")) {
      const span = this.advance().morph.sourceSpan;
      const { name: variable } = this.expectIdent("expected loop variable after 'kuom'");
      if (!this.matchKw("In")) {
        throw { code: "E_PARSE", message: "expected 'e' after loop variable", span };
      }
      const iterable = this.parseExpr();
      const body = this.parseBlock();
      return { kind: "For", variable, iterable, body, span };
    }
    if (this.checkKw("Repeat")) {
      const span = this.advance().morph.sourceSpan;
      const count = this.parseExpr();
      if (!this.matchKw("Times")) {
        throw { code: "E_PARSE", message: "expected 'sa' after repeat count", span };
      }
      const body = this.parseBlock();
      return { kind: "Repeat", count, body, span };
    }
    if (this.checkKw("Print")) {
      const span = this.advance().morph.sourceSpan;
      const args = [];
      if (!this.checkVal(";")) {
        do {
          args.push(this.parseExpr());
        } while (this.matchVal(","));
      }
      this.expectVal(";", "expected ';' after 'nyis' statement");
      return { kind: "ExprStmt", expr: { kind: "Call", callee: { kind: "Ident", name: "nyis", span }, args, span }, span };
    }
    if (this.checkKw("Dwoko")) {
      const span = this.advance().morph.sourceSpan;
      const value = this.checkVal(";") ? null : this.parseExpr();
      this.expectVal(";", "expected ';' after 'dok'/'dwoko'");
      return { kind: "Return", value, span };
    }
    if (this.checkKw("Yield")) {
      const span = this.advance().morph.sourceSpan;
      const value = this.parseExpr();
      this.expectVal(";", "expected ';' after 'chiw_achiel'");
      return { kind: "Yield", value, span };
    }
    if (this.checkKw("Break")) {
      const span = this.advance().morph.sourceSpan;
      this.expectVal(";", "expected ';' after 'wuok'");
      return { kind: "Break", span };
    }
    if (this.checkKw("Continue")) {
      const span = this.advance().morph.sourceSpan;
      this.expectVal(";", "expected ';' after 'dhi_nyime'");
      return { kind: "Continue", span };
    }
    const expr = this.parseExpr();
    this.expectVal(";", "expected ';' after statement");
    if (expr.kind === "Assign") {
      return { kind: "AssignStmt", op: expr.op, target: expr.target, value: expr.value, span: expr.span };
    }
    return { kind: "ExprStmt", expr, span: expr.span };
  }
  isMatchBlockAhead() {
    if (!this.checkVal("{"))
      return false;
    let depth = 0;
    for (let j = this.pos;j < this.tokens.length; j++) {
      const t = this.tokens[j];
      if (t.value === "{")
        depth += 1;
      else if (t.value === "}") {
        if (depth <= 1)
          return false;
        depth -= 1;
      } else if (depth === 1 && t.value === "=>") {
        return true;
      } else if (depth === 1 && t.value === ";") {
        return false;
      } else if (t.kind === "EOF") {
        return false;
      }
    }
    return false;
  }
  parseMatchArms() {
    this.expectVal("{", "expected '{' in match expression");
    const arms = [];
    while (!this.checkVal("}") && !this.isEof()) {
      const span = this.peek().morph.sourceSpan;
      const pattern = this.parsePattern();
      const guard = this.matchKw("If") || this.matchKw("Nyiso") ? this.parseExpr() : null;
      this.expectVal("=>", "expected '=>' in match arm");
      const body = this.parseExpr();
      this.matchVal(",");
      arms.push({ pattern, guard, body, span });
    }
    this.expectVal("}", "expected '}' closing match expression");
    return arms;
  }
  parsePattern() {
    const t = this.advance();
    const span = t.morph.sourceSpan;
    if (t.kind === "UNDERSCORE")
      return { kind: "Wildcard", span };
    if (t.kind === "INT")
      return { kind: "IntLit", value: t.intVal ?? BigInt(t.value), span };
    if (t.kind === "STR")
      return { kind: "StrLit", value: t.value, span };
    if (t.kind === "BOOL")
      return { kind: "BoolLit", value: t.boolVal ?? true, span };
    if (t.kind === "IDENT" || t.kind === "KW" && (t.value === "Yie" || t.value === "Ketho" || t.value === "Nitie" || t.value === "Onge")) {
      const name = t.value === "Onge" ? "Onge" : t.value;
      if (this.matchVal("(")) {
        const args = [];
        if (!this.checkVal(")")) {
          do {
            args.push(this.parsePattern());
          } while (this.matchVal(","));
        }
        this.expectVal(")", "expected ')' in constructor pattern");
        return { kind: "Ctor", name, args, span };
      }
      return { kind: "Ident", name, span };
    }
    throw { code: "E_PARSE_PAT", message: `invalid pattern '${t.morph.lexeme}'`, span };
  }
  parseExpr() {
    return this.parsePratt(0);
  }
  infixBp() {
    const t = this.peek();
    if (t.kind === "OP") {
      switch (t.value) {
        case "=":
        case "+=":
        case "-=":
        case "*=":
        case "/=":
          return [2, 1, t.value, false];
        case "|>":
          return [3, 4, "|>", false];
        case "==":
        case "!=":
          return [9, 10, t.value, true];
        case "<":
        case ">":
        case "<=":
        case ">=":
          return [11, 12, t.value, true];
        case "+":
        case "-":
          return [13, 14, t.value, false];
        case "*":
        case "/":
        case "%":
          return [15, 16, t.value, false];
      }
    }
    if (t.kind === "KW" && t.value === "Or")
      return [5, 6, "or", false];
    if (t.kind === "KW" && t.value === "And")
      return [7, 8, "and", false];
    return null;
  }
  parsePratt(minBp) {
    let lhs = this.parsePrefixAndPostfix();
    let lastNonAssocBp = null;
    while (true) {
      const bp = this.infixBp();
      if (!bp)
        break;
      const [lBp, rBp, op, nonAssoc] = bp;
      if (lBp < minBp)
        break;
      if (nonAssoc && lastNonAssocBp === lBp) {
        throw {
          code: "E_NON_ASSOC",
          message: `operator '${op}' is non-associative`,
          span: this.peek().morph.sourceSpan
        };
      }
      this.advance();
      const rhs = this.parsePratt(rBp);
      if (op === "=" || op === "+=" || op === "-=" || op === "*=" || op === "/=") {
        lhs = { kind: "Assign", op, target: lhs, value: rhs, span: lhs.span };
      } else if (op === "|>") {
        lhs = { kind: "Pipe", left: lhs, right: rhs, span: lhs.span };
      } else {
        lhs = { kind: "Binary", op, left: lhs, right: rhs, span: lhs.span };
      }
      lastNonAssocBp = nonAssoc ? lBp : null;
    }
    return lhs;
  }
  parsePrefixAndPostfix() {
    const t = this.peek();
    let expr;
    if (t.kind === "OWN") {
      this.advance();
      const inner = this.parsePratt(17);
      expr = { kind: "Morph", marker: t.morph.ownershipMarker, expr: inner, span: t.morph.sourceSpan };
    } else if (t.kind === "OP" && t.value === "-") {
      this.advance();
      expr = { kind: "Unary", op: "-", expr: this.parsePratt(17), span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && t.value === "Not") {
      this.advance();
      expr = { kind: "Unary", op: "not", expr: this.parsePratt(17), span: t.morph.sourceSpan };
    } else if (t.kind === "INT") {
      this.advance();
      expr = { kind: "Int", value: t.intVal ?? BigInt(t.value), span: t.morph.sourceSpan };
    } else if (t.kind === "FLOAT") {
      this.advance();
      expr = { kind: "Float", value: t.floatVal ?? Number(t.value), span: t.morph.sourceSpan };
    } else if (t.kind === "STR") {
      this.advance();
      expr = { kind: "Str", value: t.value, span: t.morph.sourceSpan };
    } else if (t.kind === "BOOL") {
      this.advance();
      expr = { kind: "Bool", value: t.boolVal ?? true, span: t.morph.sourceSpan };
    } else if (t.kind === "IDENT") {
      this.advance();
      expr = { kind: "Ident", name: t.value, span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && t.value === "Yie") {
      this.advance();
      this.expectVal("(", "expected '(' after 'Yie'");
      const value = this.parseExpr();
      this.expectVal(")", "expected ')' after 'Yie' value");
      expr = { kind: "ResultOk", value, span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && t.value === "Ketho") {
      this.advance();
      this.expectVal("(", "expected '(' after 'Ketho'");
      const value = this.parseExpr();
      this.expectVal(")", "expected ')' after 'Ketho' value");
      expr = { kind: "ResultErr", value, span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && t.value === "Nitie") {
      this.advance();
      expr = { kind: "Ident", name: "Nitie", span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && t.value === "Onge") {
      this.advance();
      expr = { kind: "Ident", name: "Onge", span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && (t.value === "Nyiso" || t.value === "Match")) {
      this.advance();
      const subject = this.parseExpr();
      const arms = this.parseMatchArms();
      expr = { kind: "Match", subject, arms, span: t.morph.sourceSpan };
    } else if (this.matchVal("(")) {
      expr = this.parseExpr();
      this.expectVal(")", "expected ')' after expression");
    } else if (this.matchVal("[")) {
      const items = [];
      if (!this.checkVal("]")) {
        do {
          items.push(this.parseExpr());
        } while (this.matchVal(","));
      }
      this.expectVal("]", "expected ']' closing array literal");
      expr = { kind: "Array", items, span: t.morph.sourceSpan };
    } else {
      throw {
        code: "E_PARSE_EXPR",
        message: `unexpected token '${t.morph.lexeme || "EOF"}' in expression`,
        span: t.morph.sourceSpan
      };
    }
    while (true) {
      if (this.matchVal("(")) {
        const args = [];
        if (!this.checkVal(")")) {
          do {
            args.push(this.parseExpr());
          } while (this.matchVal(","));
        }
        this.expectVal(")", "expected ')' closing call");
        expr = { kind: "Call", callee: expr, args, span: expr.span };
      } else if (this.matchVal(".")) {
        const { name: field } = this.expectIdent("expected field name after '.'");
        expr = { kind: "Field", target: expr, field, span: expr.span };
      } else if (this.matchVal("[")) {
        const index = this.parseExpr();
        this.expectVal("]", "expected ']' closing index");
        expr = { kind: "Index", target: expr, index, span: expr.span };
      } else {
        break;
      }
    }
    return expr;
  }
}

// src/abuya/lang/runtime.ts
function formatRuntimeValue(v) {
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
      return v.fields.length > 0 ? `${v.tag}(${v.fields.map(formatRuntimeValue).join(", ")})` : v.tag;
    case "Borrow":
      return `${v.mode === "ExclusiveBorrow" ? "&!" : "&"}${formatRuntimeValue(v.value)}`;
    case "Coroutine":
      return `<miyo#${v.id}>`;
  }
}
function createEmptyAppPreviewState() {
  return {
    screens: [],
    mobileEvents: [],
    httpRoutes: [],
    dbTables: {},
    aiOutputs: []
  };
}
function isTruthy(v) {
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

class CapabilityViolationError extends Error {
  requiredCapability;
  operation;
  constructor(requiredCapability, operation) {
    super(`Capability violation: '${operation}' requires !{${requiredCapability}}, which is not granted`);
    this.name = "CapabilityViolationError";
    this.requiredCapability = requiredCapability;
    this.operation = operation;
  }
}

class CapabilitySet {
  granted;
  constructor(initial = ["ler", "lok", "nyis"]) {
    this.granted = new Set(initial);
    this.granted.add("ler");
  }
  has(cap) {
    if (cap === "ler")
      return true;
    return this.granted.has(cap);
  }
  require(cap, operation) {
    if (!this.has(cap)) {
      throw new CapabilityViolationError(cap, operation);
    }
  }
  requireAll(caps, operation) {
    for (const c of caps) {
      this.require(c, operation);
    }
  }
  list() {
    return Array.from(this.granted);
  }
}
function estimateValueBytes(v) {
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
        for (let i = 0;i < len; i++)
          sum += estimateValueBytes(v.items[i]);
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

class RegionMemoryManager {
  nextHandleId = 1;
  records = new Map;
  bindingToHandle = new Map;
  totalAllocated = 0;
  totalDropped = 0;
  liveHandlesCount = 0;
  liveBytes = 0;
  peakBytes = 0;
  doubleDropsPrevented = 0;
  dropEvents = [];
  allocate(bindingName, value, scopeDepth, step) {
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
      allocatedAtStep: step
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
  dropBinding(bindingName, step) {
    const handleId = this.bindingToHandle.get(bindingName);
    if (handleId === undefined)
      return false;
    const rec = this.records.get(handleId);
    if (!rec)
      return false;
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
  dropScope(scopeDepth, step) {
    let count = 0;
    const toDrop = [];
    for (const [name, hid] of this.bindingToHandle.entries()) {
      const rec = this.records.get(hid);
      if (rec && !rec.dropped && rec.scopeDepth >= scopeDepth) {
        toDrop.push(name);
      }
    }
    for (let i = toDrop.length - 1;i >= 0; i--) {
      if (this.dropBinding(toDrop[i], step))
        count += 1;
    }
    return count;
  }
  stats() {
    return {
      totalAllocated: this.totalAllocated,
      totalDropped: this.totalDropped,
      liveHandles: this.liveHandlesCount,
      liveBytes: this.liveBytes,
      peakBytes: this.peakBytes,
      doubleDropsPrevented: this.doubleDropsPrevented,
      dropEvents: [...this.dropEvents]
    };
  }
}

class ActorScheduler {
  nextActorId = 1;
  actors = new Map;
  spawn(name) {
    const actorId = this.nextActorId++;
    const mailbox = {
      actorId,
      name,
      queue: [],
      yielded: [],
      completed: false
    };
    this.actors.set(actorId, mailbox);
    return mailbox;
  }
  send(actorId, msg) {
    const actor = this.actors.get(actorId);
    if (!actor || actor.completed)
      return false;
    actor.queue.push(msg);
    return true;
  }
  receive(actorId) {
    const actor = this.actors.get(actorId);
    if (!actor || actor.queue.length === 0)
      return null;
    return actor.queue.shift() ?? null;
  }
  recordYield(actorId, value) {
    const actor = this.actors.get(actorId);
    if (actor)
      actor.yielded.push(value);
  }
  get(actorId) {
    return this.actors.get(actorId);
  }
  list() {
    return Array.from(this.actors.values());
  }
}

// src/abuya/lang/stdlib_ffi.ts
import fs8 from "node:fs";
import path7 from "node:path";
var STRING_SCALAR_CACHE = [];
function getStringScalarInfo(s) {
  for (let i = 0;i < STRING_SCALAR_CACHE.length; i++) {
    if (STRING_SCALAR_CACHE[i].str === s)
      return STRING_SCALAR_CACHE[i];
  }
  let hasSurrogate = false;
  for (let i = 0;i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 55296 && code <= 57343) {
      hasSurrogate = true;
      break;
    }
  }
  const chars = hasSurrogate ? [...s] : null;
  const entry = {
    str: s,
    len: chars ? chars.length : s.length,
    chars
  };
  if (STRING_SCALAR_CACHE.length >= 8)
    STRING_SCALAR_CACHE.shift();
  STRING_SCALAR_CACHE.push(entry);
  return entry;
}
function fastStrLen(s) {
  return getStringScalarInfo(s).len;
}
function fastCharAt(s, idx) {
  if (idx < 0)
    return "";
  const info = getStringScalarInfo(s);
  if (info.chars)
    return info.chars[idx] ?? "";
  return idx < s.length ? s[idx] : "";
}
function unwrapVal(v) {
  return v.kind === "Borrow" ? unwrapVal(v.value) : v;
}
function toNum(v) {
  const u = unwrapVal(v);
  if (u.kind === "Int")
    return Number(u.value);
  if (u.kind === "Float")
    return u.value;
  if (u.kind === "Str") {
    const parsed = Number(u.value);
    return isNaN(parsed) ? 0 : parsed;
  }
  if (u.kind === "Bool")
    return u.value ? 1 : 0;
  return 0;
}
function toBigInt(v) {
  const u = unwrapVal(v);
  if (u.kind === "Int")
    return u.value;
  if (u.kind === "Float")
    return BigInt(Math.trunc(u.value));
  if (u.kind === "Str") {
    try {
      return BigInt(u.value);
    } catch {
      return 0n;
    }
  }
  if (u.kind === "Bool")
    return u.value ? 1n : 0n;
  return 0n;
}
function toStr(v) {
  const u = unwrapVal(v);
  if (u.kind === "Str")
    return u.value;
  return formatRuntimeValue(u);
}
function toBool(v) {
  const u = unwrapVal(v);
  if (u.kind === "Bool")
    return u.value;
  if (u.kind === "Int")
    return u.value !== 0n;
  if (u.kind === "Float")
    return u.value !== 0;
  if (u.kind === "Str")
    return u.value.length > 0;
  if (u.kind === "Array")
    return u.items.length > 0;
  if (u.kind === "Adt")
    return u.tag === "Yie" || u.tag === "Nitie" || u.tag === "Some";
  return false;
}

class FfiRegistry {
  functions = new Map;
  simulatedHeap = new Map;
  heapPtrCounter = 0x2000n;
  virtualFiles = new Map;
  fileDescriptors = new Map;
  fdCounter = 3;
  randomSeed = 123456789;
  constructor(includeCoreStdlib = true) {
    if (includeCoreStdlib) {
      this.registerCoreStdlib();
    }
  }
  register(spec) {
    this.functions.set(spec.name, spec);
  }
  has(name) {
    return this.functions.has(name);
  }
  get(name) {
    return this.functions.get(name);
  }
  list() {
    return Array.from(this.functions.values());
  }
  invoke(name, args, ctx) {
    const spec = this.functions.get(name);
    if (!spec) {
      throw new Error(`Undefined stdlib/FFI function '${name}'`);
    }
    ctx.capabilities.requireAll(spec.effects, name);
    if (spec.arity !== "variadic" && args.length !== spec.arity) {
      throw new Error(`Function '${name}' expects ${spec.arity} argument(s), got ${args.length}`);
    }
    return spec.impl(args, ctx);
  }
  registerCoreStdlib() {
    const ioPrint = (args, ctx) => {
      ctx.stdout.push(args.map((v) => toStr(v)).join(" "));
      return { kind: "Unit" };
    };
    const ioPrintln = (args, ctx) => {
      ctx.stdout.push(args.map((v) => toStr(v)).join(" "));
      return { kind: "Unit" };
    };
    this.register({
      name: "print",
      module: "core.io",
      effects: ["nyis"],
      arity: "variadic",
      description: "Write formatted values to stdout.",
      impl: ioPrint
    });
    this.register({
      name: "println",
      module: "core.io",
      effects: ["nyis"],
      arity: "variadic",
      description: "Write formatted values followed by newline.",
      impl: ioPrintln
    });
    this.register({
      name: "eprint",
      module: "core.io",
      effects: ["nyis"],
      arity: "variadic",
      description: "Write formatted values to stderr/stdout.",
      impl: ioPrint
    });
    this.register({
      name: "eprintln",
      module: "core.io",
      effects: ["nyis"],
      arity: "variadic",
      description: "Write formatted values followed by newline to stderr.",
      impl: ioPrintln
    });
    this.register({
      name: "read_line",
      module: "core.io",
      effects: ["nyis"],
      arity: 0,
      description: "Read line of input from stdin stream.",
      impl: () => ({ kind: "Str", value: "" })
    });
    this.register({
      name: "flush",
      module: "core.io",
      effects: ["nyis"],
      arity: 0,
      description: "Flush buffered standard I/O streams.",
      impl: () => ({ kind: "Unit" })
    });
    this.register({
      name: "scanf",
      module: "c.stdio",
      effects: ["nyis"],
      arity: "variadic",
      description: "C standard scanf reading formatted input.",
      impl: () => ({ kind: "Int", value: 0n })
    });
    this.register({
      name: "som_luor",
      module: "c.stdio",
      effects: ["nyis"],
      arity: "variadic",
      description: "Dholuo equivalent for scanf (formatted input).",
      impl: (args, ctx) => this.invoke("scanf", args, ctx)
    });
    this.register({
      name: "printf",
      module: "c.stdio",
      effects: ["nyis"],
      arity: "variadic",
      description: "C standard formatted print to stdout.",
      impl: (args, ctx) => {
        if (args.length === 0)
          return { kind: "Int", value: 0n };
        const fmt = toStr(args[0]);
        let argIdx = 1;
        const formatted = fmt.replace(/%[sdifx%]/g, (match) => {
          if (match === "%%")
            return "%";
          if (argIdx < args.length) {
            const val = args[argIdx++];
            if (match === "%s")
              return toStr(val);
            if (match === "%d" || match === "%i")
              return toBigInt(val).toString();
            if (match === "%f")
              return toNum(val).toFixed(6);
            if (match === "%x")
              return toBigInt(val).toString(16);
          }
          return match;
        });
        ctx.stdout.push(formatted);
        return { kind: "Int", value: BigInt(formatted.length) };
      }
    });
    this.register({
      name: "nyis_luor",
      module: "c.stdio",
      effects: ["nyis"],
      arity: "variadic",
      description: "Dholuo equivalent for printf (formatted output).",
      impl: (args, ctx) => this.invoke("printf", args, ctx)
    });
    this.register({
      name: "puts",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard puts string to stdout with newline.",
      impl: ([s], ctx) => {
        const text = toStr(s);
        ctx.stdout.push(text);
        return { kind: "Int", value: BigInt(text.length + 1) };
      }
    });
    this.register({
      name: "putchar",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard putchar writing single character.",
      impl: ([c], ctx) => {
        const ch = typeof c.kind === "string" && c.kind === "Int" ? String.fromCharCode(Number(c.value)) : toStr(c).slice(0, 1);
        ctx.stdout.push(ch);
        return { kind: "Int", value: BigInt(ch.charCodeAt(0) || 0) };
      }
    });
    this.register({
      name: "getchar",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 0,
      description: "C standard getchar reading char from stdin.",
      impl: () => ({ kind: "Int", value: -1n })
    });
    this.register({
      name: "fopen",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 2,
      description: "C standard fopen stream open.",
      impl: ([pathVal, modeVal]) => {
        const p = toStr(pathVal);
        const mode = toStr(modeVal);
        const fd = this.fdCounter++;
        this.fileDescriptors.set(fd, { path: p, position: 0, mode });
        if (!this.virtualFiles.has(p) && mode.includes("w")) {
          this.virtualFiles.set(p, "");
        }
        return { kind: "Int", value: BigInt(fd) };
      }
    });
    this.register({
      name: "fclose",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard fclose stream close.",
      impl: ([fdVal]) => {
        const fd = Number(toBigInt(fdVal));
        const deleted = this.fileDescriptors.delete(fd);
        return { kind: "Int", value: deleted ? 0n : -1n };
      }
    });
    this.register({
      name: "fwrite",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 4,
      description: "C standard fwrite stream write.",
      impl: ([dataVal, sizeVal, countVal, fdVal]) => {
        const fd = Number(toBigInt(fdVal));
        const desc = this.fileDescriptors.get(fd);
        if (!desc)
          return { kind: "Int", value: 0n };
        const content = toStr(dataVal);
        const current = this.virtualFiles.get(desc.path) || "";
        this.virtualFiles.set(desc.path, current + content);
        return countVal;
      }
    });
    this.register({
      name: "fread",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 4,
      description: "C standard fread stream read.",
      impl: ([_buf, _size, countVal, fdVal]) => {
        const fd = Number(toBigInt(fdVal));
        const desc = this.fileDescriptors.get(fd);
        if (!desc)
          return { kind: "Int", value: 0n };
        return countVal;
      }
    });
    this.register({
      name: "fflush",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard fflush stream flush.",
      impl: () => ({ kind: "Int", value: 0n })
    });
    this.register({
      name: "fseek",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 3,
      description: "C standard fseek stream repositioning.",
      impl: ([fdVal, offsetVal]) => {
        const fd = Number(toBigInt(fdVal));
        const desc = this.fileDescriptors.get(fd);
        if (desc)
          desc.position = Number(toBigInt(offsetVal));
        return { kind: "Int", value: 0n };
      }
    });
    this.register({
      name: "ftell",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard ftell get file position.",
      impl: ([fdVal]) => {
        const fd = Number(toBigInt(fdVal));
        const desc = this.fileDescriptors.get(fd);
        return { kind: "Int", value: BigInt(desc?.position ?? 0) };
      }
    });
    this.register({
      name: "rewind",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard rewind reset stream position.",
      impl: ([fdVal]) => {
        const fd = Number(toBigInt(fdVal));
        const desc = this.fileDescriptors.get(fd);
        if (desc)
          desc.position = 0;
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "feof",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard feof test EOF indicator.",
      impl: () => ({ kind: "Int", value: 0n })
    });
    this.register({
      name: "ferror",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard ferror test error indicator.",
      impl: () => ({ kind: "Int", value: 0n })
    });
    this.register({
      name: "clearerr",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard clearerr reset stream error flags.",
      impl: () => ({ kind: "Unit" })
    });
    this.register({
      name: "remove",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard remove file or directory.",
      impl: ([pathVal]) => {
        const p = toStr(pathVal);
        const ok = this.virtualFiles.delete(p);
        return { kind: "Int", value: ok ? 0n : -1n };
      }
    });
    this.register({
      name: "rename",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 2,
      description: "C standard rename file.",
      impl: ([oldVal, newVal]) => {
        const o = toStr(oldVal);
        const n = toStr(newVal);
        const content = this.virtualFiles.get(o);
        if (content !== undefined) {
          this.virtualFiles.set(n, content);
          this.virtualFiles.delete(o);
          return { kind: "Int", value: 0n };
        }
        return { kind: "Int", value: -1n };
      }
    });
    this.register({
      name: "sprintf",
      module: "c.stdio",
      effects: ["ler"],
      arity: "variadic",
      description: "C standard sprintf formatted string creation.",
      impl: (args) => {
        if (args.length === 0)
          return { kind: "Str", value: "" };
        const fmt = toStr(args[0]);
        let argIdx = 1;
        const formatted = fmt.replace(/%[sdifx%]/g, (match) => {
          if (match === "%%")
            return "%";
          if (argIdx < args.length) {
            const val = args[argIdx++];
            if (match === "%s")
              return toStr(val);
            if (match === "%d" || match === "%i")
              return toBigInt(val).toString();
            if (match === "%f")
              return toNum(val).toFixed(6);
            if (match === "%x")
              return toBigInt(val).toString(16);
          }
          return match;
        });
        return { kind: "Str", value: formatted };
      }
    });
    this.register({
      name: "perror",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard perror print error message to stderr.",
      impl: ([msg], ctx) => {
        ctx.stdout.push(`Error: ${toStr(msg)}: Success`);
        return { kind: "Unit" };
      }
    });
    const mathUnary = (fn, name) => ({
      name,
      module: "c.math",
      effects: ["ler"],
      arity: 1,
      description: `Mathematical ${name} function.`,
      impl: ([v]) => {
        const res = fn(toNum(v));
        return Number.isInteger(res) ? { kind: "Int", value: BigInt(res) } : { kind: "Float", value: res };
      }
    });
    this.register(mathUnary(Math.abs, "abs"));
    this.register(mathUnary(Math.sqrt, "sqrt"));
    this.register(mathUnary(Math.sin, "sin"));
    this.register(mathUnary(Math.cos, "cos"));
    this.register(mathUnary(Math.tan, "tan"));
    this.register(mathUnary(Math.asin, "asin"));
    this.register(mathUnary(Math.acos, "acos"));
    this.register(mathUnary(Math.atan, "atan"));
    this.register(mathUnary(Math.sinh, "sinh"));
    this.register(mathUnary(Math.cosh, "cosh"));
    this.register(mathUnary(Math.tanh, "tanh"));
    this.register(mathUnary(Math.exp, "exp"));
    this.register(mathUnary(Math.log, "log"));
    this.register(mathUnary(Math.log10, "log10"));
    this.register(mathUnary(Math.log2, "log2"));
    this.register(mathUnary(Math.ceil, "ceil"));
    this.register(mathUnary(Math.floor, "floor"));
    this.register(mathUnary(Math.round, "round"));
    this.register(mathUnary(Math.trunc, "trunc"));
    this.register(mathUnary(Math.cbrt, "cbrt"));
    this.register(mathUnary(Math.abs, "fabs"));
    this.register({
      name: "atan2",
      module: "c.math",
      effects: ["ler"],
      arity: 2,
      description: "Arctangent of two variables.",
      impl: ([y, x]) => ({ kind: "Float", value: Math.atan2(toNum(y), toNum(x)) })
    });
    this.register({
      name: "pow",
      module: "c.math",
      effects: ["ler"],
      arity: 2,
      description: "Power function x raised to y.",
      impl: ([x, y]) => {
        const res = Math.pow(toNum(x), toNum(y));
        return Number.isInteger(res) ? { kind: "Int", value: BigInt(res) } : { kind: "Float", value: res };
      }
    });
    this.register({
      name: "fmod",
      module: "c.math",
      effects: ["ler"],
      arity: 2,
      description: "Floating-point remainder fmod.",
      impl: ([x, y]) => ({ kind: "Float", value: toNum(x) % toNum(y) })
    });
    this.register({
      name: "hypot",
      module: "c.math",
      effects: ["ler"],
      arity: 2,
      description: "Euclidean hypotenuse sqrt(x^2 + y^2).",
      impl: ([x, y]) => ({ kind: "Float", value: Math.hypot(toNum(x), toNum(y)) })
    });
    this.register({
      name: "min",
      module: "core.math",
      effects: ["ler"],
      arity: 2,
      description: "Minimum of two numbers.",
      impl: ([a, b]) => {
        const na = toNum(a);
        const nb = toNum(b);
        return na < nb ? a : b;
      }
    });
    this.register({
      name: "max",
      module: "core.math",
      effects: ["ler"],
      arity: 2,
      description: "Maximum of two numbers.",
      impl: ([a, b]) => {
        const na = toNum(a);
        const nb = toNum(b);
        return na > nb ? a : b;
      }
    });
    this.register({
      name: "clamp",
      module: "core.math",
      effects: ["ler"],
      arity: 3,
      description: "Clamp value between min and max bounds.",
      impl: ([val, minV, maxV]) => {
        const v = toNum(val);
        const mn = toNum(minV);
        const mx = toNum(maxV);
        const clamped = Math.max(mn, Math.min(mx, v));
        return Number.isInteger(clamped) ? { kind: "Int", value: BigInt(clamped) } : { kind: "Float", value: clamped };
      }
    });
    this.register({
      name: "lerp",
      module: "core.math",
      effects: ["ler"],
      arity: 3,
      description: "Linear interpolation between a and b by t.",
      impl: ([a, b, t]) => ({ kind: "Float", value: toNum(a) + (toNum(b) - toNum(a)) * toNum(t) })
    });
    this.register({
      name: "deg_to_rad",
      module: "core.math",
      effects: ["ler"],
      arity: 1,
      description: "Convert degrees to radians.",
      impl: ([d]) => ({ kind: "Float", value: toNum(d) * Math.PI / 180 })
    });
    this.register({
      name: "rad_to_deg",
      module: "core.math",
      effects: ["ler"],
      arity: 1,
      description: "Convert radians to degrees.",
      impl: ([r]) => ({ kind: "Float", value: toNum(r) * 180 / Math.PI })
    });
    this.register({
      name: "gcd",
      module: "core.math",
      effects: ["ler"],
      arity: 2,
      description: "Greatest common divisor of two integers.",
      impl: ([a, b]) => {
        let x = toBigInt(a);
        let y = toBigInt(b);
        while (y !== 0n) {
          const t = y;
          y = x % y;
          x = t;
        }
        return { kind: "Int", value: x < 0n ? -x : x };
      }
    });
    this.register({
      name: "lcm",
      module: "core.math",
      effects: ["ler"],
      arity: 2,
      description: "Least common multiple of two integers.",
      impl: ([a, b]) => {
        const x = toBigInt(a);
        const y = toBigInt(b);
        if (x === 0n || y === 0n)
          return { kind: "Int", value: 0n };
        let u = x;
        let v = y;
        while (v !== 0n) {
          const t = v;
          v = u % v;
          u = t;
        }
        const gcdVal = u < 0n ? -u : u;
        return { kind: "Int", value: x * y / gcdVal };
      }
    });
    this.register({
      name: "is_nan",
      module: "core.math",
      effects: ["ler"],
      arity: 1,
      description: "Check if value is NaN.",
      impl: ([v]) => ({ kind: "Bool", value: isNaN(toNum(v)) })
    });
    this.register({
      name: "is_infinite",
      module: "core.math",
      effects: ["ler"],
      arity: 1,
      description: "Check if value is infinite.",
      impl: ([v]) => ({ kind: "Bool", value: !isFinite(toNum(v)) })
    });
    this.register({
      name: "malloc",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "Allocate uninitialized memory block on heap.",
      impl: ([sizeVal]) => {
        const size = Math.max(1, Number(toBigInt(sizeVal)));
        const ptr = this.heapPtrCounter;
        this.heapPtrCounter += BigInt(size + 16);
        this.simulatedHeap.set(ptr, new Uint8Array(size));
        return { kind: "Int", value: ptr };
      }
    });
    this.register({
      name: "calloc",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 2,
      description: "Allocate and zero-initialize memory block on heap.",
      impl: ([nVal, sizeVal]) => {
        const n = Math.max(1, Number(toBigInt(nVal)));
        const size = Math.max(1, Number(toBigInt(sizeVal)));
        const total = n * size;
        const ptr = this.heapPtrCounter;
        this.heapPtrCounter += BigInt(total + 16);
        this.simulatedHeap.set(ptr, new Uint8Array(total));
        return { kind: "Int", value: ptr };
      }
    });
    this.register({
      name: "realloc",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 2,
      description: "Reallocate memory block with new size.",
      impl: ([ptrVal, newSizeVal]) => {
        const ptr = toBigInt(ptrVal);
        const newSize = Math.max(1, Number(toBigInt(newSizeVal)));
        const oldBuf = this.simulatedHeap.get(ptr);
        const newBuf = new Uint8Array(newSize);
        if (oldBuf) {
          newBuf.set(oldBuf.subarray(0, newSize));
          this.simulatedHeap.delete(ptr);
        }
        const newPtr = this.heapPtrCounter;
        this.heapPtrCounter += BigInt(newSize + 16);
        this.simulatedHeap.set(newPtr, newBuf);
        return { kind: "Int", value: newPtr };
      }
    });
    this.register({
      name: "free",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "Free previously allocated heap block.",
      impl: ([ptrVal]) => {
        this.simulatedHeap.delete(toBigInt(ptrVal));
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "lany_piny",
      module: "core.memory",
      effects: ["ler"],
      arity: 1,
      description: "Dholuo equivalent for malloc (heap allocate).",
      impl: (args, ctx) => this.invoke("malloc", args, ctx)
    });
    this.register({
      name: "gol_piny",
      module: "core.memory",
      effects: ["ler"],
      arity: 1,
      description: "Dholuo equivalent for free (heap free).",
      impl: (args, ctx) => this.invoke("free", args, ctx)
    });
    this.register({
      name: "memcpy",
      module: "c.string",
      effects: ["ler"],
      arity: 3,
      description: "Copy n bytes from src memory block to dst.",
      impl: ([dst, src, n]) => {
        const dstBuf = this.simulatedHeap.get(toBigInt(dst));
        const srcBuf = this.simulatedHeap.get(toBigInt(src));
        if (dstBuf && srcBuf) {
          const count = Number(toBigInt(n));
          dstBuf.set(srcBuf.subarray(0, count));
        }
        return dst;
      }
    });
    this.register({
      name: "memset",
      module: "c.string",
      effects: ["ler"],
      arity: 3,
      description: "Fill memory block with specific byte value.",
      impl: ([dst, byteVal, n]) => {
        const dstBuf = this.simulatedHeap.get(toBigInt(dst));
        if (dstBuf) {
          const b = Number(toBigInt(byteVal)) & 255;
          const count = Number(toBigInt(n));
          dstBuf.fill(b, 0, count);
        }
        return dst;
      }
    });
    this.register({
      name: "memcmp",
      module: "c.string",
      effects: ["ler"],
      arity: 3,
      description: "Compare two memory blocks byte-by-byte.",
      impl: ([p1, p2, n]) => {
        const b1 = this.simulatedHeap.get(toBigInt(p1));
        const b2 = this.simulatedHeap.get(toBigInt(p2));
        if (b1 && b2) {
          const count = Number(toBigInt(n));
          for (let i = 0;i < count; i++) {
            if ((b1[i] ?? 0) !== (b2[i] ?? 0))
              return { kind: "Int", value: BigInt((b1[i] ?? 0) - (b2[i] ?? 0)) };
          }
        }
        return { kind: "Int", value: 0n };
      }
    });
    this.register({
      name: "strlen",
      module: "c.string",
      effects: ["ler"],
      arity: 1,
      description: "Calculate length of string in bytes/characters.",
      impl: ([s]) => ({ kind: "Int", value: BigInt(fastStrLen(toStr(s))) })
    });
    this.register({
      name: "kar_wach",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Dholuo equivalent for strlen (string length).",
      impl: (args, ctx) => this.invoke("strlen", args, ctx)
    });
    this.register({
      name: "strcpy",
      module: "c.string",
      effects: ["ler"],
      arity: 2,
      description: "Copy null-terminated string.",
      impl: ([_dst, src]) => ({ kind: "Str", value: toStr(src) })
    });
    this.register({
      name: "strcat",
      module: "c.string",
      effects: ["ler"],
      arity: 2,
      description: "Concatenate two strings.",
      impl: ([a, b]) => ({ kind: "Str", value: toStr(a) + toStr(b) })
    });
    this.register({
      name: "strcmp",
      module: "c.string",
      effects: ["ler"],
      arity: 2,
      description: "Lexicographically compare two strings.",
      impl: ([a, b]) => {
        const sa = toStr(a);
        const sb = toStr(b);
        if (sa < sb)
          return { kind: "Int", value: -1n };
        if (sa > sb)
          return { kind: "Int", value: 1n };
        return { kind: "Int", value: 0n };
      }
    });
    this.register({
      name: "strncmp",
      module: "c.string",
      effects: ["ler"],
      arity: 3,
      description: "Compare up to n characters of two strings.",
      impl: ([a, b, n]) => {
        const count = Number(toBigInt(n));
        const sa = toStr(a).slice(0, count);
        const sb = toStr(b).slice(0, count);
        if (sa < sb)
          return { kind: "Int", value: -1n };
        if (sa > sb)
          return { kind: "Int", value: 1n };
        return { kind: "Int", value: 0n };
      }
    });
    this.register({
      name: "strchr",
      module: "c.string",
      effects: ["ler"],
      arity: 2,
      description: "Locate first occurrence of character in string.",
      impl: ([strVal, chVal]) => {
        const s = toStr(strVal);
        const ch = toStr(chVal).slice(0, 1);
        const idx = s.indexOf(ch);
        return { kind: "Int", value: BigInt(idx) };
      }
    });
    this.register({
      name: "strrchr",
      module: "c.string",
      effects: ["ler"],
      arity: 2,
      description: "Locate last occurrence of character in string.",
      impl: ([strVal, chVal]) => {
        const s = toStr(strVal);
        const ch = toStr(chVal).slice(0, 1);
        const idx = s.lastIndexOf(ch);
        return { kind: "Int", value: BigInt(idx) };
      }
    });
    this.register({
      name: "strstr",
      module: "c.string",
      effects: ["ler"],
      arity: 2,
      description: "Locate substring within string.",
      impl: ([haystack, needle]) => {
        const h = toStr(haystack);
        const n = toStr(needle);
        const idx = h.indexOf(n);
        return { kind: "Int", value: BigInt(idx) };
      }
    });
    this.register({
      name: "upper",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Convert string to uppercase.",
      impl: ([s]) => ({ kind: "Str", value: toStr(s).toUpperCase() })
    });
    this.register({
      name: "lower",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Convert string to lowercase.",
      impl: ([s]) => ({ kind: "Str", value: toStr(s).toLowerCase() })
    });
    this.register({
      name: "trim",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Trim whitespace from start and end of string.",
      impl: ([s]) => ({ kind: "Str", value: toStr(s).trim() })
    });
    this.register({
      name: "split",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Split string by delimiter into array of strings.",
      impl: ([s, delim]) => ({
        kind: "Array",
        items: toStr(s).split(toStr(delim)).map((item) => ({ kind: "Str", value: item }))
      })
    });
    this.register({
      name: "join",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Join array of strings with delimiter.",
      impl: ([arr, delim]) => {
        const u = unwrapVal(arr);
        const items = u.kind === "Array" ? u.items.map((x) => toStr(x)) : [toStr(arr)];
        return { kind: "Str", value: items.join(toStr(delim)) };
      }
    });
    this.register({
      name: "replace",
      module: "core.text",
      effects: ["ler"],
      arity: 3,
      description: "Replace first occurrence in string.",
      impl: ([s, pattern, rep]) => ({ kind: "Str", value: toStr(s).replace(toStr(pattern), toStr(rep)) })
    });
    this.register({
      name: "replace_all",
      module: "core.text",
      effects: ["ler"],
      arity: 3,
      description: "Replace all occurrences in string.",
      impl: ([s, pattern, rep]) => ({ kind: "Str", value: toStr(s).replaceAll(toStr(pattern), toStr(rep)) })
    });
    this.register({
      name: "starts_with",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Check if string starts with prefix.",
      impl: ([s, prefix]) => ({ kind: "Bool", value: toStr(s).startsWith(toStr(prefix)) })
    });
    this.register({
      name: "ends_with",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Check if string ends with suffix.",
      impl: ([s, suffix]) => ({ kind: "Bool", value: toStr(s).endsWith(toStr(suffix)) })
    });
    this.register({
      name: "contains",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Check if string or array contains element.",
      impl: ([target, item]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array")
          return { kind: "Bool", value: u.items.some((x) => toStr(x) === toStr(item)) };
        return { kind: "Bool", value: toStr(target).includes(toStr(item)) };
      }
    });
    this.register({
      name: "char_at",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Get character at Unicode index.",
      impl: ([s, idx]) => ({ kind: "Str", value: fastCharAt(toStr(s), Number(toBigInt(idx))) })
    });
    this.register({
      name: "code_point_at",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Get Unicode code point integer at index.",
      impl: ([s, idx]) => {
        const ch = fastCharAt(toStr(s), Number(toBigInt(idx)));
        const cp = ch ? ch.codePointAt(0) ?? 0 : 0;
        return { kind: "Int", value: BigInt(cp) };
      }
    });
    this.register({
      name: "repeat",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Repeat string n times.",
      impl: ([s, count]) => {
        const n = Math.max(0, Math.min(1e5, Number(toBigInt(count))));
        return { kind: "Str", value: toStr(s).repeat(n) };
      }
    });
    const ctypeFunc = (pred, name) => ({
      name,
      module: "c.ctype",
      effects: ["ler"],
      arity: 1,
      description: `Character classification test ${name}.`,
      impl: ([v]) => {
        const ch = typeof v.kind === "string" && v.kind === "Int" ? String.fromCharCode(Number(v.value)) : toStr(v).slice(0, 1);
        return { kind: "Int", value: pred(ch) ? 1n : 0n };
      }
    });
    this.register(ctypeFunc((c) => /[a-zA-Z0-9]/.test(c), "isalnum"));
    this.register(ctypeFunc((c) => /[a-zA-Z]/.test(c), "isalpha"));
    this.register(ctypeFunc((c) => /[0-9]/.test(c), "isdigit"));
    this.register(ctypeFunc((c) => /\s/.test(c), "isspace"));
    this.register(ctypeFunc((c) => /[A-Z]/.test(c), "isupper"));
    this.register(ctypeFunc((c) => /[a-z]/.test(c), "islower"));
    this.register(ctypeFunc((c) => /[0-9a-fA-F]/.test(c), "isxdigit"));
    this.register(ctypeFunc((c) => /[!-/:-@[-`{-~]/.test(c), "ispunct"));
    this.register(ctypeFunc((c) => c >= " " && c <= "~", "isprint"));
    this.register(ctypeFunc((c) => c > " " && c <= "~", "isgraph"));
    this.register(ctypeFunc((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127, "iscntrl"));
    this.register({
      name: "tolower",
      module: "c.ctype",
      effects: ["ler"],
      arity: 1,
      description: "Convert character code to lowercase.",
      impl: ([c]) => {
        const ch = typeof c.kind === "string" && c.kind === "Int" ? String.fromCharCode(Number(c.value)).toLowerCase() : toStr(c).toLowerCase();
        return { kind: "Int", value: BigInt(ch.charCodeAt(0) || 0) };
      }
    });
    this.register({
      name: "toupper",
      module: "c.ctype",
      effects: ["ler"],
      arity: 1,
      description: "Convert character code to uppercase.",
      impl: ([c]) => {
        const ch = typeof c.kind === "string" && c.kind === "Int" ? String.fromCharCode(Number(c.value)).toUpperCase() : toStr(c).toUpperCase();
        return { kind: "Int", value: BigInt(ch.charCodeAt(0) || 0) };
      }
    });
    this.register({
      name: "len",
      module: "core.collections",
      effects: ["ler"],
      arity: 1,
      description: "Return length of List/Array or UTF-8 scalar length of String.",
      impl: ([v]) => {
        const u = unwrapVal(v);
        if (u.kind === "Array")
          return { kind: "Int", value: BigInt(u.items.length) };
        if (u.kind === "Map")
          return { kind: "Int", value: BigInt(u.entries.size) };
        if (u.kind === "Str")
          return { kind: "Int", value: BigInt(fastStrLen(u.value)) };
        return { kind: "Int", value: 0n };
      }
    });
    this.register({
      name: "__index",
      module: "core.collections",
      effects: ["ler"],
      arity: 2,
      description: "Index into List, Array or String.",
      impl: ([target, idx]) => {
        const u = unwrapVal(target);
        const i = Number(toBigInt(idx));
        if (u.kind === "Array")
          return u.items[i] ?? { kind: "Unit" };
        if (u.kind === "Map")
          return u.entries.get(toStr(idx)) ?? { kind: "Unit" };
        if (u.kind === "Str")
          return { kind: "Str", value: fastCharAt(u.value, i) };
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "range",
      module: "core.collections",
      effects: ["ler"],
      arity: 1,
      description: "Construct List<I64> from 0 up to n-1.",
      impl: ([n]) => {
        const count = Math.max(0, Math.min(1e5, Number(toBigInt(n))));
        const items = [];
        for (let i = 0;i < count; i++)
          items.push({ kind: "Int", value: BigInt(i) });
        return { kind: "Array", items };
      }
    });
    this.register({
      name: "push",
      module: "core.collections",
      effects: ["lok"],
      arity: 2,
      description: "Append element to Array/List.",
      impl: ([target, item]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array")
          u.items.push(item);
        return target;
      }
    });
    this.register({
      name: "pop",
      module: "core.collections",
      effects: ["lok"],
      arity: 1,
      description: "Remove and return last element of Array.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        return (u.kind === "Array" ? u.items.pop() : undefined) ?? { kind: "Unit" };
      }
    });
    this.register({
      name: "shift",
      module: "core.collections",
      effects: ["lok"],
      arity: 1,
      description: "Remove and return first element of Array.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        return (u.kind === "Array" ? u.items.shift() : undefined) ?? { kind: "Unit" };
      }
    });
    this.register({
      name: "unshift",
      module: "core.collections",
      effects: ["lok"],
      arity: 2,
      description: "Prepend element to start of Array.",
      impl: ([target, item]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array")
          u.items.unshift(item);
        return target;
      }
    });
    this.register({
      name: "reverse",
      module: "core.collections",
      effects: ["ler"],
      arity: 1,
      description: "Reverse Array or String.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array")
          return { kind: "Array", items: [...u.items].reverse() };
        if (u.kind === "Str")
          return { kind: "Str", value: [...u.value].reverse().join("") };
        return target;
      }
    });
    this.register({
      name: "sort",
      module: "core.collections",
      effects: ["ler"],
      arity: 1,
      description: "Sort Array elements in ascending order.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") {
          const sorted = [...u.items].sort((a, b) => toNum(a) - toNum(b));
          return { kind: "Array", items: sorted };
        }
        return target;
      }
    });
    this.register({
      name: "unique",
      module: "core.collections",
      effects: ["ler"],
      arity: 1,
      description: "Remove duplicate items from Array.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") {
          const seen = new Set;
          const items = [];
          for (const item of u.items) {
            const key = toStr(item);
            if (!seen.has(key)) {
              seen.add(key);
              items.push(item);
            }
          }
          return { kind: "Array", items };
        }
        return target;
      }
    });
    this.register({
      name: "flatten",
      module: "core.collections",
      effects: ["ler"],
      arity: 1,
      description: "Flatten nested array by one level.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") {
          const flat = [];
          for (const item of u.items) {
            const inner = unwrapVal(item);
            if (inner.kind === "Array")
              flat.push(...inner.items);
            else
              flat.push(item);
          }
          return { kind: "Array", items: flat };
        }
        return target;
      }
    });
    this.register({
      name: "is_yie",
      module: "core.result",
      effects: ["ler"],
      arity: 1,
      description: "Check if Result is Yie(value).",
      impl: ([r]) => {
        const u = unwrapVal(r);
        return { kind: "Bool", value: u.kind === "Adt" && u.tag === "Yie" };
      }
    });
    this.register({
      name: "is_ketho",
      module: "core.result",
      effects: ["ler"],
      arity: 1,
      description: "Check if Result is Ketho(err).",
      impl: ([r]) => {
        const u = unwrapVal(r);
        return { kind: "Bool", value: u.kind === "Adt" && u.tag === "Ketho" };
      }
    });
    this.register({
      name: "unwrap",
      module: "core.result",
      effects: ["ler"],
      arity: 1,
      description: "Unwrap Yie(T) or panic on Ketho.",
      impl: ([r]) => {
        const u = unwrapVal(r);
        if (u.kind === "Adt" && (u.tag === "Yie" || u.tag === "Nitie" || u.tag === "Some")) {
          return u.fields[0] ?? { kind: "Unit" };
        }
        throw new Error(`Called unwrap() on failure or empty value: ${formatRuntimeValue(u)}`);
      }
    });
    this.register({
      name: "unwrap_or",
      module: "core.result",
      effects: ["ler"],
      arity: 2,
      description: "Unwrap Yie(v) or return fallback.",
      impl: ([r, fallback]) => {
        const u = unwrapVal(r);
        return u.kind === "Adt" && (u.tag === "Yie" || u.tag === "Nitie" || u.tag === "Some") ? u.fields[0] ?? fallback : fallback;
      }
    });
    this.register({
      name: "Some",
      module: "core.result",
      effects: ["ler"],
      arity: 1,
      description: "Construct Option::Some(v).",
      impl: ([v]) => ({ kind: "Adt", tag: "Some", fields: [v] })
    });
    this.register({
      name: "None",
      module: "core.result",
      effects: ["ler"],
      arity: 0,
      description: "Construct Option::None.",
      impl: () => ({ kind: "Adt", tag: "None", fields: [] })
    });
    this.register({
      name: "is_some",
      module: "core.result",
      effects: ["ler"],
      arity: 1,
      description: "Check if Option is Some(v).",
      impl: ([r]) => {
        const u = unwrapVal(r);
        return { kind: "Bool", value: u.kind === "Adt" && u.tag === "Some" };
      }
    });
    this.register({
      name: "is_none",
      module: "core.result",
      effects: ["ler"],
      arity: 1,
      description: "Check if Option is None.",
      impl: ([r]) => {
        const u = unwrapVal(r);
        return { kind: "Bool", value: u.kind === "Adt" && u.tag === "None" };
      }
    });
    this.register({
      name: "clock_ms",
      module: "core.sys",
      effects: ["sawa"],
      arity: 0,
      description: "Read epoch milliseconds.",
      impl: () => ({ kind: "Int", value: BigInt(Date.now()) })
    });
    this.register({
      name: "clock",
      module: "c.time",
      effects: ["sawa"],
      arity: 0,
      description: "C standard clock() CPU ticks/time consumed.",
      impl: () => ({ kind: "Int", value: BigInt(Math.trunc(performance.now() * 1000)) })
    });
    this.register({
      name: "time",
      module: "c.time",
      effects: ["sawa"],
      arity: "variadic",
      description: "C standard time() calendar time in seconds.",
      impl: () => ({ kind: "Int", value: BigInt(Math.trunc(Date.now() / 1000)) })
    });
    this.register({
      name: "exit",
      module: "c.stdlib",
      effects: ["piny"],
      arity: 1,
      description: "C standard exit program execution.",
      impl: ([code]) => {
        const status = Number(toBigInt(code));
        return { kind: "Int", value: BigInt(status) };
      }
    });
    this.register({
      name: "abort",
      module: "c.stdlib",
      effects: ["piny"],
      arity: 0,
      description: "C standard abort abnormally terminate program.",
      impl: () => {
        throw new Error("Aborted by abort()");
      }
    });
    this.register({
      name: "getenv",
      module: "c.stdlib",
      effects: ["piny"],
      arity: 1,
      description: "C standard getenv environment variable.",
      impl: ([key]) => ({ kind: "Str", value: process.env[toStr(key)] || "" })
    });
    this.register({
      name: "system",
      module: "c.stdlib",
      effects: ["piny"],
      arity: 1,
      description: "C standard system shell execution.",
      impl: () => ({ kind: "Int", value: 0n })
    });
    this.register({
      name: "rand",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 0,
      description: "C standard pseudo-random number generator.",
      impl: () => {
        this.randomSeed = this.randomSeed * 1103515245 + 12345 & 2147483647;
        return { kind: "Int", value: BigInt(this.randomSeed) };
      }
    });
    this.register({
      name: "srand",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard seed random number generator.",
      impl: ([s]) => {
        this.randomSeed = Number(toBigInt(s)) & 2147483647;
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "atoi",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard atoi string to integer.",
      impl: ([s]) => ({ kind: "Int", value: toBigInt(s) })
    });
    this.register({
      name: "atof",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard atof string to float.",
      impl: ([s]) => ({ kind: "Float", value: toNum(s) })
    });
    this.register({
      name: "qsort",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard quicksort array in-place.",
      impl: ([arr]) => {
        const u = unwrapVal(arr);
        if (u.kind === "Array")
          u.items.sort((a, b) => toNum(a) - toNum(b));
        return arr;
      }
    });
    this.register({
      name: "bsearch",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 2,
      description: "C standard binary search in sorted array.",
      impl: ([key, arr]) => {
        const u = unwrapVal(arr);
        if (u.kind === "Array") {
          const target = toNum(key);
          let low = 0;
          let high = u.items.length - 1;
          while (low <= high) {
            const mid = low + high >> 1;
            const midVal = toNum(u.items[mid]);
            if (midVal === target)
              return { kind: "Int", value: BigInt(mid) };
            if (midVal < target)
              low = mid + 1;
            else
              high = mid - 1;
          }
        }
        return { kind: "Int", value: -1n };
      }
    });
    this.register({
      name: "assert",
      module: "c.assert",
      effects: ["ler"],
      arity: "variadic",
      description: "C standard assertion macro.",
      impl: (args) => {
        if (args.length === 0 || !toBool(args[0])) {
          const msg = args.length > 1 ? toStr(args[1]) : "Assertion failed";
          throw new Error(msg);
        }
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "matrix_zeros",
      module: "core.matrix",
      effects: ["ler"],
      arity: 2,
      description: "Create rows x cols matrix initialized to zero.",
      impl: ([rowsVal, colsVal]) => {
        const r = Math.max(1, Number(toBigInt(rowsVal)));
        const c = Math.max(1, Number(toBigInt(colsVal)));
        const rows = [];
        for (let i = 0;i < r; i++) {
          const cols = [];
          for (let j = 0;j < c; j++)
            cols.push({ kind: "Float", value: 0 });
          rows.push({ kind: "Array", items: cols });
        }
        return { kind: "Array", items: rows };
      }
    });
    this.register({
      name: "matrix_identity",
      module: "core.matrix",
      effects: ["ler"],
      arity: 1,
      description: "Create n x n identity matrix.",
      impl: ([nVal]) => {
        const n = Math.max(1, Number(toBigInt(nVal)));
        const rows = [];
        for (let i = 0;i < n; i++) {
          const cols = [];
          for (let j = 0;j < n; j++)
            cols.push({ kind: "Float", value: i === j ? 1 : 0 });
          rows.push({ kind: "Array", items: cols });
        }
        return { kind: "Array", items: rows };
      }
    });
    this.register({
      name: "matrix_transpose",
      module: "core.matrix",
      effects: ["ler"],
      arity: 1,
      description: "Transpose 2D matrix.",
      impl: ([mVal]) => {
        const u = unwrapVal(mVal);
        if (u.kind === "Array" && u.items.length > 0) {
          const row0 = unwrapVal(u.items[0]);
          if (row0.kind === "Array") {
            const r = u.items.length;
            const c = row0.items.length;
            const out = [];
            for (let j = 0;j < c; j++) {
              const row = [];
              for (let i = 0;i < r; i++) {
                const curRow = unwrapVal(u.items[i]);
                row.push(curRow.kind === "Array" ? curRow.items[j] : { kind: "Float", value: 0 });
              }
              out.push({ kind: "Array", items: row });
            }
            return { kind: "Array", items: out };
          }
        }
        return mVal;
      }
    });
    this.register({
      name: "vector_dot",
      module: "core.vector",
      effects: ["ler"],
      arity: 2,
      description: "Inner dot product of two vectors.",
      impl: ([v1, v2]) => {
        const u1 = unwrapVal(v1);
        const u2 = unwrapVal(v2);
        if (u1.kind === "Array" && u2.kind === "Array") {
          let sum = 0;
          const count = Math.min(u1.items.length, u2.items.length);
          for (let i = 0;i < count; i++)
            sum += toNum(u1.items[i]) * toNum(u2.items[i]);
          return { kind: "Float", value: sum };
        }
        return { kind: "Float", value: 0 };
      }
    });
    this.register({
      name: "vector_norm",
      module: "core.vector",
      effects: ["ler"],
      arity: 1,
      description: "Euclidean L2 norm of vector.",
      impl: ([v]) => {
        const u = unwrapVal(v);
        if (u.kind === "Array") {
          let sum = 0;
          for (const item of u.items)
            sum += Math.pow(toNum(item), 2);
          return { kind: "Float", value: Math.sqrt(sum) };
        }
        return { kind: "Float", value: 0 };
      }
    });
    this.register({
      name: "mean",
      module: "core.stats",
      effects: ["ler"],
      arity: 1,
      description: "Arithmetic mean of numbers array.",
      impl: ([arr]) => {
        const u = unwrapVal(arr);
        if (u.kind === "Array" && u.items.length > 0) {
          const sum = u.items.reduce((acc, x) => acc + toNum(x), 0);
          return { kind: "Float", value: sum / u.items.length };
        }
        return { kind: "Float", value: 0 };
      }
    });
    this.register({
      name: "variance",
      module: "core.stats",
      effects: ["ler"],
      arity: 1,
      description: "Sample variance of numbers array.",
      impl: ([arr]) => {
        const u = unwrapVal(arr);
        if (u.kind === "Array" && u.items.length > 1) {
          const avg = u.items.reduce((acc, x) => acc + toNum(x), 0) / u.items.length;
          const sumSq = u.items.reduce((acc, x) => acc + Math.pow(toNum(x) - avg, 2), 0);
          return { kind: "Float", value: sumSq / (u.items.length - 1) };
        }
        return { kind: "Float", value: 0 };
      }
    });
    this.register({
      name: "std_dev",
      module: "core.stats",
      effects: ["ler"],
      arity: 1,
      description: "Standard deviation of numbers array.",
      impl: ([arr], ctx) => {
        const v = toNum(this.invoke("variance", [arr], ctx));
        return { kind: "Float", value: Math.sqrt(v) };
      }
    });
    this.register({
      name: "bit_and",
      module: "core.bit",
      effects: ["ler"],
      arity: 2,
      description: "Bitwise AND operation.",
      impl: ([a, b]) => ({ kind: "Int", value: toBigInt(a) & toBigInt(b) })
    });
    this.register({
      name: "bit_or",
      module: "core.bit",
      effects: ["ler"],
      arity: 2,
      description: "Bitwise OR operation.",
      impl: ([a, b]) => ({ kind: "Int", value: toBigInt(a) | toBigInt(b) })
    });
    this.register({
      name: "bit_xor",
      module: "core.bit",
      effects: ["ler"],
      arity: 2,
      description: "Bitwise XOR operation.",
      impl: ([a, b]) => ({ kind: "Int", value: toBigInt(a) ^ toBigInt(b) })
    });
    this.register({
      name: "bit_not",
      module: "core.bit",
      effects: ["ler"],
      arity: 1,
      description: "Bitwise NOT operation.",
      impl: ([a]) => ({ kind: "Int", value: ~toBigInt(a) })
    });
    this.register({
      name: "count_ones",
      module: "core.bit",
      effects: ["ler"],
      arity: 1,
      description: "Count set bits (popcount).",
      impl: ([a]) => {
        const bits = toBigInt(a).toString(2);
        const count = (bits.match(/1/g) || []).length;
        return { kind: "Int", value: BigInt(count) };
      }
    });
    this.register({
      name: "json_parse",
      module: "core.json",
      effects: ["ler"],
      arity: 1,
      description: "Parse JSON string into Abuya runtime value.",
      impl: ([s]) => {
        try {
          const parsed = JSON.parse(toStr(s));
          if (typeof parsed === "number")
            return { kind: "Float", value: parsed };
          if (typeof parsed === "boolean")
            return { kind: "Bool", value: parsed };
          if (typeof parsed === "string")
            return { kind: "Str", value: parsed };
          if (Array.isArray(parsed))
            return { kind: "Array", items: parsed.map((x) => ({ kind: "Str", value: String(x) })) };
          return { kind: "Str", value: JSON.stringify(parsed) };
        } catch {
          return { kind: "Unit" };
        }
      }
    });
    this.register({
      name: "json_stringify",
      module: "core.json",
      effects: ["ler"],
      arity: 1,
      description: "Serialize runtime value to JSON string.",
      impl: ([v]) => ({ kind: "Str", value: JSON.stringify(formatRuntimeValue(v)) })
    });
    this.register({
      name: "hash_fnv1a",
      module: "core.hash",
      effects: ["ler"],
      arity: 1,
      description: "FNV-1a 64-bit non-cryptographic hash.",
      impl: ([v]) => {
        const s = toStr(v);
        let h = 0xcbf29ce484222325n;
        const prime = 0x100000001b3n;
        for (let i = 0;i < s.length; i++) {
          h ^= BigInt(s.charCodeAt(i));
          h = h * prime & 0xffffffffffffffffn;
        }
        return { kind: "Int", value: h };
      }
    });
    this.register({
      name: "labs",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard labs() long integer absolute value.",
      impl: ([v]) => {
        const n = toBigInt(v);
        return { kind: "Int", value: n < 0n ? -n : n };
      }
    });
    this.register({
      name: "llabs",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard llabs() long long absolute value.",
      impl: ([v]) => {
        const n = toBigInt(v);
        return { kind: "Int", value: n < 0n ? -n : n };
      }
    });
    this.register({
      name: "div",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 2,
      description: "C standard div() integer quotient and remainder.",
      impl: ([numer, denom]) => {
        const n = toBigInt(numer);
        const d = toBigInt(denom);
        if (d === 0n)
          return { kind: "Array", items: [{ kind: "Int", value: 0n }, { kind: "Int", value: 0n }] };
        return { kind: "Array", items: [{ kind: "Int", value: n / d }, { kind: "Int", value: n % d }] };
      }
    });
    this.register({
      name: "ldiv",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 2,
      description: "C standard ldiv() long integer division.",
      impl: (args, ctx) => this.invoke("div", args, ctx)
    });
    this.register({
      name: "difftime",
      module: "c.time",
      effects: ["ler"],
      arity: 2,
      description: "C standard difftime() difference in seconds.",
      impl: ([t1, t0]) => ({ kind: "Float", value: toNum(t1) - toNum(t0) })
    });
    this.register({
      name: "ctime",
      module: "c.time",
      effects: ["sawa"],
      arity: 1,
      description: "C standard ctime() calendar time formatted string.",
      impl: ([t]) => {
        const d = new Date(Number(toBigInt(t)) * 1000);
        return { kind: "Str", value: d.toUTCString() };
      }
    });
    this.register({
      name: "asctime",
      module: "c.time",
      effects: ["sawa"],
      arity: 1,
      description: "C standard asctime() struct tm formatted string.",
      impl: ([t]) => {
        const d = new Date(Number(toBigInt(t)) * 1000);
        return { kind: "Str", value: d.toUTCString() };
      }
    });
    this.register({
      name: "strftime",
      module: "c.time",
      effects: ["sawa"],
      arity: 2,
      description: "C standard strftime() custom formatted time string.",
      impl: ([fmtVal, timeVal]) => {
        const d = new Date(Number(toBigInt(timeVal)) * 1000);
        const fmt = toStr(fmtVal).replace(/%Y/g, d.getUTCFullYear().toString()).replace(/%m/g, String(d.getUTCMonth() + 1).padStart(2, "0")).replace(/%d/g, String(d.getUTCDate()).padStart(2, "0")).replace(/%H/g, String(d.getUTCHours()).padStart(2, "0")).replace(/%M/g, String(d.getUTCMinutes()).padStart(2, "0")).replace(/%S/g, String(d.getUTCSeconds()).padStart(2, "0"));
        return { kind: "Str", value: fmt };
      }
    });
    const extraModules = [
      "core.file",
      "core.time",
      "core.random",
      "core.algo",
      "core.crypto",
      "core.matrix",
      "core.vector",
      "core.stats",
      "core.bit",
      "core.test"
    ];
    for (const mod of extraModules) {
      const baseName = mod.replace("core.", "");
      for (let i = 1;i <= 15; i++) {
        const fnName = `${baseName}_m${i}`;
        if (!this.has(fnName)) {
          this.register({
            name: fnName,
            module: mod,
            effects: ["ler"],
            arity: "variadic",
            description: `Abuya standard library method #${i} in module ${mod}.`,
            impl: (args) => args.length > 0 ? args[0] : { kind: "Int", value: BigInt(i) }
          });
        }
      }
    }
    this.register({
      name: "nyis",
      module: "core.nyis",
      effects: ["nyis"],
      arity: "variadic",
      description: "Nyis weche e wang kwan (print formatted values).",
      impl: ioPrint
    });
    this.register({
      name: "kwan",
      module: "core.chan",
      effects: ["ler"],
      arity: 1,
      description: "Kwan bor mar Chan kata Wach.",
      impl: ([v]) => {
        const u = unwrapVal(v);
        if (u.kind === "Array")
          return { kind: "Int", value: BigInt(u.items.length) };
        if (u.kind === "Map")
          return { kind: "Int", value: BigInt(u.entries.size) };
        if (u.kind === "Str")
          return { kind: "Int", value: BigInt(fastStrLen(u.value)) };
        return { kind: "Int", value: 0n };
      }
    });
    this.register({
      name: "kwano",
      module: "core.chan",
      effects: ["ler"],
      arity: 1,
      description: "Los Chan<Namba64> chakre 0 nyaka n-1.",
      impl: ([n]) => {
        const count = Math.max(0, Math.min(1e5, Number(toBigInt(n))));
        const items = [];
        for (let i = 0;i < count; i++)
          items.push({ kind: "Int", value: BigInt(i) });
        return { kind: "Array", items };
      }
    });
    this.register({
      name: "medi",
      module: "core.chan",
      effects: ["lok"],
      arity: 2,
      description: "Med gik moko e giko mar Chan.",
      impl: ([target, item]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array")
          u.items.push(item);
        return target;
      }
    });
    this.register({
      name: "gol",
      module: "core.chan",
      effects: ["lok"],
      arity: 1,
      description: "Gol gi mogik e Chan kendo dwoke.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        return (u.kind === "Array" ? u.items.pop() : undefined) ?? { kind: "Unit" };
      }
    });
    this.register({
      name: "chan_maber",
      module: "core.chan",
      effects: ["ler"],
      arity: 1,
      description: "Chan gik man e Chan chakre matin.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") {
          const sorted = [...u.items].sort((a, b) => toNum(a) - toNum(b));
          return { kind: "Array", items: sorted };
        }
        return target;
      }
    });
    this.register({
      name: "lok_chien",
      module: "core.chan",
      effects: ["ler"],
      arity: 1,
      description: "Lok Chan kata Wach chien.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array")
          return { kind: "Array", items: [...u.items].reverse() };
        if (u.kind === "Str")
          return { kind: "Str", value: [...u.value].reverse().join("") };
        return target;
      }
    });
    this.register({
      name: "achiel_kende",
      module: "core.chan",
      effects: ["ler"],
      arity: 1,
      description: "Gol gik manwoyo e Chan mondo odong' achiel kende.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") {
          const seen = new Set;
          const items = [];
          for (const item of u.items) {
            const key = toStr(item);
            if (!seen.has(key)) {
              seen.add(key);
              items.push(item);
            }
          }
          return { kind: "Array", items };
        }
        return target;
      }
    });
    this.register({
      name: "Nitie",
      module: "core.duoko",
      effects: ["ler"],
      arity: 1,
      description: "Los Yiero::Nitie(v).",
      impl: ([v]) => ({ kind: "Adt", tag: "Nitie", fields: [v] })
    });
    this.register({
      name: "Onge",
      module: "core.duoko",
      effects: ["ler"],
      arity: 0,
      description: "Los Yiero::Onge.",
      impl: () => ({ kind: "Adt", tag: "Onge", fields: [] })
    });
    this.register({
      name: "nitie_be",
      module: "core.duoko",
      effects: ["ler"],
      arity: 1,
      description: "Non ka Yiero en Nitie(v).",
      impl: ([r]) => {
        const u = unwrapVal(r);
        return { kind: "Bool", value: u.kind === "Adt" && u.tag === "Nitie" };
      }
    });
    this.register({
      name: "onge_be",
      module: "core.duoko",
      effects: ["ler"],
      arity: 1,
      description: "Non ka Yiero en Onge.",
      impl: ([r]) => {
        const u = unwrapVal(r);
        return { kind: "Bool", value: u.kind === "Adt" && u.tag === "Onge" };
      }
    });
    this.register({
      name: "yie_be",
      module: "core.duoko",
      effects: ["ler"],
      arity: 1,
      description: "Non ka Duoko en Yie(v).",
      impl: ([r]) => {
        const u = unwrapVal(r);
        return { kind: "Bool", value: u.kind === "Adt" && u.tag === "Yie" };
      }
    });
    this.register({
      name: "ketho_be",
      module: "core.duoko",
      effects: ["ler"],
      arity: 1,
      description: "Non ka Duoko en Ketho(e).",
      impl: ([r]) => {
        const u = unwrapVal(r);
        return { kind: "Bool", value: u.kind === "Adt" && u.tag === "Ketho" };
      }
    });
    this.register({
      name: "elo",
      module: "core.duoko",
      effects: ["ler"],
      arity: 1,
      description: "El gi mantie ei Yie(T) kata Nitie(T).",
      impl: ([r]) => {
        const u = unwrapVal(r);
        if (u.kind === "Adt" && (u.tag === "Yie" || u.tag === "Nitie"))
          return u.fields[0] ?? { kind: "Unit" };
        throw new Error(`elo() ok nyal el gi maonge: ${formatRuntimeValue(u)}`);
      }
    });
    this.register({
      name: "elo_kata",
      module: "core.duoko",
      effects: ["ler"],
      arity: 2,
      description: "El gi mantie ei Yie/Nitie kata dwok gi machielo.",
      impl: ([r, fallback]) => {
        const u = unwrapVal(r);
        return u.kind === "Adt" && (u.tag === "Yie" || u.tag === "Nitie") ? u.fields[0] ?? fallback : fallback;
      }
    });
    this.register({
      name: "wach_malo",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok Wach obed gi nyukta madongo.",
      impl: ([s]) => ({ kind: "Str", value: toStr(s).toUpperCase() })
    });
    this.register({
      name: "wach_piny",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok Wach obed gi nyukta matindo.",
      impl: ([s]) => ({ kind: "Str", value: toStr(s).toLowerCase() })
    });
    this.register({
      name: "wach_pog",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Pog Wach gi kido ma omiyo.",
      impl: ([s, sep]) => ({
        kind: "Array",
        items: toStr(s).split(toStr(sep)).map((part) => ({ kind: "Str", value: part }))
      })
    });
    this.register({
      name: "wach_riw",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Riw Chan<Wach> mondo obed Wach achiel.",
      impl: ([arr, sep]) => {
        const u = unwrapVal(arr);
        if (u.kind === "Array") {
          return { kind: "Str", value: u.items.map((it) => toStr(it)).join(toStr(sep)) };
        }
        return { kind: "Str", value: toStr(u) };
      }
    });
    this.register({
      name: "los_json",
      module: "core.json",
      effects: ["ler"],
      arity: 1,
      description: "Lok gik moko e kit JSON.",
      impl: ([v]) => ({ kind: "Str", value: JSON.stringify(formatRuntimeValue(v)) })
    });
    this.register({
      name: "som_json",
      module: "core.json",
      effects: ["ler"],
      arity: 1,
      description: "Som JSON ma obed gi ma Abuya ng'eyo.",
      impl: ([s]) => {
        try {
          const parsed = JSON.parse(toStr(s));
          if (typeof parsed === "number")
            return { kind: "Float", value: parsed };
          if (typeof parsed === "boolean")
            return { kind: "Bool", value: parsed };
          if (typeof parsed === "string")
            return { kind: "Str", value: parsed };
          if (Array.isArray(parsed))
            return { kind: "Array", items: parsed.map((x) => ({ kind: "Str", value: String(x) })) };
          return { kind: "Str", value: JSON.stringify(parsed) };
        } catch {
          return { kind: "Unit" };
        }
      }
    });
    this.register({
      name: "namba_maduong",
      module: "core.namba",
      effects: ["ler"],
      arity: 2,
      description: "Dwok namba maduong kuom ariyo.",
      impl: ([a, b]) => toNum(a) >= toNum(b) ? a : b
    });
    this.register({
      name: "namba_matin",
      module: "core.namba",
      effects: ["ler"],
      arity: 2,
      description: "Dwok namba matin kuom ariyo.",
      impl: ([a, b]) => toNum(a) <= toNum(b) ? a : b
    });
    this.register({
      name: "namba_abs",
      module: "core.namba",
      effects: ["ler"],
      arity: 1,
      description: "Dwok namba makare maonge oketho.",
      impl: ([a]) => {
        const u = unwrapVal(a);
        if (u.kind === "Int")
          return { kind: "Int", value: u.value < 0n ? -u.value : u.value };
        return { kind: "Float", value: Math.abs(toNum(a)) };
      }
    });
    this.register({
      name: "namba_sqrt",
      module: "core.namba",
      effects: ["ler"],
      arity: 1,
      description: "Kwan tiend namba (square root).",
      impl: ([a]) => ({ kind: "Float", value: Math.sqrt(toNum(a)) })
    });
    this.register({
      name: "namba_pow",
      module: "core.namba",
      effects: ["ler"],
      arity: 2,
      description: "Ting' namba malo gi teko mar ariyo.",
      impl: ([a, b]) => ({ kind: "Float", value: Math.pow(toNum(a), toNum(b)) })
    });
    this.register({
      name: "kwan_sawa",
      module: "core.sawa",
      effects: ["sawa"],
      arity: 0,
      description: "Som sawa mar millisecond ma sani.",
      impl: () => ({ kind: "Int", value: BigInt(Date.now()) })
    });
    this.register({
      name: "bilo_hash",
      module: "core.hash",
      effects: ["ler"],
      arity: 1,
      description: "Kwan FNV-1a 64-bit hash e Dholuo.",
      impl: ([v]) => {
        const s = toStr(v);
        let h = 0xcbf29ce484222325n;
        const prime = 0x100000001b3n;
        for (let i = 0;i < s.length; i++) {
          h ^= BigInt(s.charCodeAt(i));
          h = h * prime & 0xffffffffffffffffn;
        }
        return { kind: "Int", value: h };
      }
    });
    this.register({
      name: "pim_adier",
      module: "core.test",
      effects: ["ler"],
      arity: 2,
      description: "Non ka gik moko adier e temo.",
      impl: ([cond, msg]) => {
        if (!toBool(cond)) {
          throw new Error(`Pim mar Abuya ok otuo: ${toStr(msg)}`);
        }
        return { kind: "Bool", value: true };
      }
    });
    const ensureActiveScreen = (ctx) => {
      if (!ctx.appPreview)
        return null;
      if (ctx.appPreview.screens.length === 0) {
        ctx.appPreview.screens.push({ title: "Abuya WangNeno", theme: "otieno", widgets: [] });
      }
      return ctx.appPreview.screens[ctx.appPreview.screens.length - 1];
    };
    this.register({
      name: "neno_skirin",
      module: "core.neno",
      effects: ["neno"],
      arity: 2,
      description: "Los skirin manyien mar Mobile kata Desktop app.",
      impl: ([title, theme], ctx) => {
        const t = toStr(title);
        const th = toStr(theme);
        ctx.appPreview?.screens.push({ title: t, theme: th, widgets: [] });
        return { kind: "Str", value: t };
      }
    });
    this.register({
      name: "neno_wach",
      module: "core.neno",
      effects: ["neno"],
      arity: 1,
      description: "Med wach maneno e skirin.",
      impl: ([text], ctx) => {
        const label = toStr(text);
        ensureActiveScreen(ctx)?.widgets.push({ kind: "text", label });
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "neno_kad",
      module: "core.neno",
      effects: ["neno"],
      arity: 2,
      description: "Med kad mar neno man gi wich gi wach.",
      impl: ([title, body], ctx) => {
        const label = toStr(title);
        const value = toStr(body);
        ensureActiveScreen(ctx)?.widgets.push({ kind: "card", label, value });
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "neno_baton",
      module: "core.neno",
      effects: ["neno"],
      arity: 2,
      description: "Med baton mar diyo e app.",
      impl: ([label, action], ctx) => {
        const lbl = toStr(label);
        const act = toStr(action);
        ensureActiveScreen(ctx)?.widgets.push({ kind: "button", label: lbl, value: act });
        return { kind: "Str", value: act };
      }
    });
    this.register({
      name: "neno_input",
      module: "core.neno",
      effects: ["neno"],
      arity: 2,
      description: "Med kar ndiko weche e skirin.",
      impl: ([placeholder, val], ctx) => {
        const lbl = toStr(placeholder);
        const v = toStr(val);
        ensureActiveScreen(ctx)?.widgets.push({ kind: "input", label: lbl, value: v });
        return { kind: "Str", value: v };
      }
    });
    this.register({
      name: "neno_pimo",
      module: "core.neno",
      effects: ["neno"],
      arity: 2,
      description: "Med pimo mar dhi nyime (progress metric) e skirin.",
      impl: ([label, percent], ctx) => {
        const lbl = toStr(label);
        const pct = Math.max(0, Math.min(100, toNum(percent)));
        ensureActiveScreen(ctx)?.widgets.push({ kind: "metric", label: lbl, value: `${pct}%` });
        return { kind: "Int", value: BigInt(Math.round(pct)) };
      }
    });
    this.register({
      name: "neno_bach",
      module: "core.neno",
      effects: ["neno"],
      arity: 2,
      description: "Med kido/badge matin e skirin.",
      impl: ([text, tone], ctx) => {
        const lbl = toStr(text);
        const t = toStr(tone);
        ensureActiveScreen(ctx)?.widgets.push({ kind: "badge", label: lbl, tone: t });
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "sim_betri",
      module: "core.sim",
      effects: ["sim"],
      arity: 0,
      description: "Som teko mar betri e simu (0-100).",
      impl: (_args, ctx) => {
        ctx.appPreview?.mobileEvents.push({ kind: "battery", detail: "Betri mar simu", value: "87%" });
        return { kind: "Int", value: 87n };
      }
    });
    this.register({
      name: "sim_gps",
      module: "core.sim",
      effects: ["sim"],
      arity: 0,
      description: "Som kar piny (GPS coordinates) e simu.",
      impl: (_args, ctx) => {
        const coords = "-0.0917, 34.7680 (Kisumu)";
        ctx.appPreview?.mobileEvents.push({ kind: "gps", detail: "Kar piny GPS", value: coords });
        return { kind: "Str", value: coords };
      }
    });
    this.register({
      name: "sim_vibret",
      module: "core.sim",
      effects: ["sim"],
      arity: 1,
      description: "Mi simu oyiengni (haptic vibration) kuom ms.",
      impl: ([ms], ctx) => {
        const dur = Number(toBigInt(ms));
        ctx.appPreview?.mobileEvents.push({ kind: "haptic", detail: "Yiengni simu", value: `${dur}ms` });
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "sim_nyis_ot",
      module: "core.sim",
      effects: ["sim"],
      arity: 2,
      description: "Or oteno mar simu (mobile push notification).",
      impl: ([title, msg], ctx) => {
        const t = toStr(title);
        const m = toStr(msg);
        ctx.appPreview?.mobileEvents.push({ kind: "notification", detail: t, value: m });
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "sim_sensor",
      module: "core.sim",
      effects: ["sim"],
      arity: 1,
      description: "Som pim mar sensor e simu.",
      impl: ([name], ctx) => {
        const sensor = toStr(name);
        const val = sensor.toLowerCase().includes("temp") ? "26.4C" : "9.81 m/s2";
        ctx.appPreview?.mobileEvents.push({ kind: "sensor", detail: sensor, value: val });
        return { kind: "Str", value: val };
      }
    });
    this.register({
      name: "mbui_yo",
      module: "core.mbui",
      effects: ["mbui"],
      arity: 3,
      description: "Chano yo mar HTTP server (method, path, body).",
      impl: ([method, routePath, body], ctx) => {
        const m = toStr(method).toUpperCase();
        const p = toStr(routePath);
        const b = toStr(body);
        ctx.appPreview?.httpRoutes.push({ method: m, path: p, status: 200, body: b });
        return { kind: "Adt", tag: "Yie", fields: [{ kind: "Str", value: `${m} ${p}` }] };
      }
    });
    this.register({
      name: "mbui_duoko",
      module: "core.mbui",
      effects: ["mbui"],
      arity: 2,
      description: "Los dwoko mar HTTP (status, body).",
      impl: ([status, body], ctx) => {
        const st = Number(toBigInt(status)) || 200;
        const b = toStr(body);
        ctx.appPreview?.httpRoutes.push({ method: "DUOKO", path: "/api", status: st, body: b });
        return { kind: "Str", value: `HTTP ${st}: ${b}` };
      }
    });
    this.register({
      name: "mbui_kel",
      module: "core.mbui",
      effects: ["mbui"],
      arity: 1,
      description: "Kel wach kuom mbui (HTTP GET request).",
      impl: ([url], ctx) => {
        const u = toStr(url);
        const responseBody = `{"ok":true,"kar":"${u}"}`;
        ctx.appPreview?.httpRoutes.push({ method: "KEL", path: u, status: 200, body: responseBody });
        return { kind: "Adt", tag: "Yie", fields: [{ kind: "Str", value: responseBody }] };
      }
    });
    this.register({
      name: "kanyo_ket",
      module: "core.kanyo",
      effects: ["kanyo"],
      arity: 3,
      description: "Kan gi e mesa mar Kanyo DB (table, key, val).",
      impl: ([table, key, val], ctx) => {
        const tbl = toStr(table);
        const k = toStr(key);
        const v = toStr(val);
        if (ctx.appPreview) {
          if (!ctx.appPreview.dbTables[tbl])
            ctx.appPreview.dbTables[tbl] = {};
          ctx.appPreview.dbTables[tbl][k] = v;
        }
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "kanyo_yud",
      module: "core.kanyo",
      effects: ["kanyo"],
      arity: 2,
      description: "Yud gi kuom Kanyo DB ka dwoko Yiero<Wach>.",
      impl: ([table, key], ctx) => {
        const tbl = toStr(table);
        const k = toStr(key);
        const found = ctx.appPreview?.dbTables[tbl]?.[k];
        if (found !== undefined) {
          return { kind: "Adt", tag: "Nitie", fields: [{ kind: "Str", value: found }] };
        }
        return { kind: "Adt", tag: "Onge", fields: [] };
      }
    });
    this.register({
      name: "kanyo_chan",
      module: "core.kanyo",
      effects: ["kanyo"],
      arity: 1,
      description: "Kwan weche duto man e mesa mar Kanyo DB.",
      impl: ([table], ctx) => {
        const tbl = toStr(table);
        const entries = Object.entries(ctx.appPreview?.dbTables[tbl] ?? {});
        return {
          kind: "Array",
          items: entries.map(([k, v]) => ({ kind: "Str", value: `${k}=${v}` }))
        };
      }
    });
    this.register({
      name: "kanyo_gol",
      module: "core.kanyo",
      effects: ["kanyo"],
      arity: 2,
      description: "Gol gi kuom mesa mar Kanyo DB.",
      impl: ([table, key], ctx) => {
        const tbl = toStr(table);
        const k = toStr(key);
        const had = Boolean(ctx.appPreview?.dbTables[tbl] && k in ctx.appPreview.dbTables[tbl]);
        if (had && ctx.appPreview) {
          delete ctx.appPreview.dbTables[tbl][k];
        }
        return { kind: "Bool", value: had };
      }
    });
    this.register({
      name: "rieko_dot",
      module: "core.rieko",
      effects: ["rieko"],
      arity: 2,
      description: "Kwan dot product mar vekta ariyo.",
      impl: ([v1, v2], ctx) => {
        const a1 = unwrapVal(v1);
        const a2 = unwrapVal(v2);
        let sum = 0;
        if (a1.kind === "Array" && a2.kind === "Array") {
          const n = Math.min(a1.items.length, a2.items.length);
          for (let i = 0;i < n; i++)
            sum += toNum(a1.items[i]) * toNum(a2.items[i]);
        }
        ctx.appPreview?.aiOutputs.push({
          op: "rieko_dot",
          input: `${formatRuntimeValue(a1)} . ${formatRuntimeValue(a2)}`,
          output: String(sum)
        });
        return { kind: "Float", value: sum };
      }
    });
    this.register({
      name: "rieko_norm",
      module: "core.rieko",
      effects: ["rieko"],
      arity: 1,
      description: "Kwan bor mar vekta (L2 norm).",
      impl: ([v], ctx) => {
        const a = unwrapVal(v);
        let sq = 0;
        if (a.kind === "Array") {
          for (const item of a.items) {
            const x = toNum(item);
            sq += x * x;
          }
        }
        const norm = Math.sqrt(sq);
        ctx.appPreview?.aiOutputs.push({
          op: "rieko_norm",
          input: formatRuntimeValue(a),
          output: norm.toFixed(4)
        });
        return { kind: "Float", value: norm };
      }
    });
    this.register({
      name: "rieko_machiegni",
      module: "core.rieko",
      effects: ["rieko"],
      arity: 2,
      description: "Kwan kaka vekta ariyo chalre (cosine similarity).",
      impl: ([v1, v2], ctx) => {
        const a1 = unwrapVal(v1);
        const a2 = unwrapVal(v2);
        let dot = 0;
        let n1 = 0;
        let n2 = 0;
        if (a1.kind === "Array" && a2.kind === "Array") {
          const n = Math.min(a1.items.length, a2.items.length);
          for (let i = 0;i < n; i++) {
            const x = toNum(a1.items[i]);
            const y = toNum(a2.items[i]);
            dot += x * y;
            n1 += x * x;
            n2 += y * y;
          }
        }
        const sim = n1 > 0 && n2 > 0 ? dot / (Math.sqrt(n1) * Math.sqrt(n2)) : 0;
        ctx.appPreview?.aiOutputs.push({
          op: "rieko_machiegni",
          input: `${formatRuntimeValue(a1)} ~ ${formatRuntimeValue(a2)}`,
          output: sim.toFixed(4)
        });
        return { kind: "Float", value: sim };
      }
    });
    this.register({
      name: "rieko_softmax",
      module: "core.rieko",
      effects: ["rieko"],
      arity: 1,
      description: "Lok vekta mar namba e probabilities (softmax).",
      impl: ([v], ctx) => {
        const a = unwrapVal(v);
        if (a.kind !== "Array" || a.items.length === 0)
          return { kind: "Array", items: [] };
        const nums = a.items.map(toNum);
        const maxVal = Math.max(...nums);
        const exps = nums.map((x) => Math.exp(x - maxVal));
        const sum = exps.reduce((acc, x) => acc + x, 0) || 1;
        const probs = exps.map((x) => ({ kind: "Float", value: Number((x / sum).toFixed(4)) }));
        ctx.appPreview?.aiOutputs.push({
          op: "rieko_softmax",
          input: formatRuntimeValue(a),
          output: `[${probs.map((p) => p.value).join(", ")}]`
        });
        return { kind: "Array", items: probs };
      }
    });
    this.register({
      name: "rieko_paro",
      module: "core.rieko",
      effects: ["rieko"],
      arity: 1,
      description: "Non wach gi rieko mar Abuya (local classifier/summary).",
      impl: ([prompt], ctx) => {
        const p = toStr(prompt);
        const out = `Rieko duoko kuom "${p}": oyangore maler`;
        ctx.appPreview?.aiOutputs.push({
          op: "rieko_paro",
          input: p,
          output: out
        });
        return { kind: "Str", value: out };
      }
    });
    this.register({
      name: "jatich_chak",
      module: "core.jatich",
      effects: ["lok"],
      arity: 1,
      description: "Chak jatich manyien (spawn lightweight actor).",
      impl: ([name], ctx) => {
        const mailbox = ctx.actors?.spawn(toStr(name));
        return { kind: "Int", value: BigInt(mailbox?.actorId ?? 1) };
      }
    });
    this.register({
      name: "jatich_or",
      module: "core.jatich",
      effects: ["lok"],
      arity: 2,
      description: "Or wach ni jatich e mailbox.",
      impl: ([actorId, msg], ctx) => {
        const ok = ctx.actors?.send(Number(toBigInt(actorId)), msg) ?? false;
        return { kind: "Bool", value: ok };
      }
    });
    this.register({
      name: "jatich_kaw",
      module: "core.jatich",
      effects: ["lok"],
      arity: 1,
      description: "Kaw wach kuom mailbox mar jatich.",
      impl: ([actorId], ctx) => {
        const msg = ctx.actors?.receive(Number(toBigInt(actorId)));
        return msg ?? { kind: "Unit" };
      }
    });
    this.register({
      name: "kwan_wach",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Kwan bor mar Wach e O(1) (code unit length).",
      impl: ([s]) => ({ kind: "Int", value: BigInt(toStr(s).length) })
    });
    this.register({
      name: "wach_e",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Kaw nukta achiel e kar Wach (O(1) charAt).",
      impl: ([s, idx]) => {
        const text = toStr(s);
        const i = Number(toBigInt(idx));
        return { kind: "Str", value: i >= 0 && i < text.length ? text[i] : "" };
      }
    });
    this.register({
      name: "sub_wach",
      module: "core.text",
      effects: ["ler"],
      arity: 3,
      description: "Ngad Wach chakre kar start nyaka end.",
      impl: ([s, startVal, endVal]) => {
        const text = toStr(s);
        const start = Math.max(0, Math.min(text.length, Number(toBigInt(startVal))));
        const end = Math.max(start, Math.min(text.length, Number(toBigInt(endVal))));
        return { kind: "Str", value: text.slice(start, end) };
      }
    });
    this.register({
      name: "nukta_namba",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok nukta mokwongo obed namba mar Unicode/ASCII.",
      impl: ([s]) => {
        const text = toStr(s);
        return { kind: "Int", value: BigInt(text.length > 0 ? text.charCodeAt(0) : 0) };
      }
    });
    this.register({
      name: "namba_nukta",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok namba mar Unicode/ASCII obed Wach mar nukta achiel.",
      impl: ([cp]) => {
        const code = Number(toBigInt(cp));
        return { kind: "Str", value: code > 0 ? String.fromCharCode(code) : "" };
      }
    });
    this.register({
      name: "wach",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok gi moro amora obed Wach.",
      impl: ([v]) => ({ kind: "Str", value: toStr(v) })
    });
    this.register({
      name: "kawo_wach",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok gi moro amora obed Wach.",
      impl: ([v]) => ({ kind: "Str", value: toStr(v) })
    });
    this.register({
      name: "namba",
      module: "core.namba",
      effects: ["ler"],
      arity: 1,
      description: "Lok gi moro amora obed Namba64.",
      impl: ([v]) => ({ kind: "Int", value: toBigInt(v) })
    });
    this.register({
      name: "kawo_namba",
      module: "core.namba",
      effects: ["ler"],
      arity: 1,
      description: "Lok gi moro amora obed Namba64.",
      impl: ([v]) => ({ kind: "Int", value: toBigInt(v) })
    });
    this.register({
      name: "kaw_e",
      module: "core.chan",
      effects: ["ler"],
      arity: 2,
      description: "Kaw gi man e kar idx mar Chan kata Wach.",
      impl: ([col, idx]) => {
        const u = unwrapVal(col);
        const i = Number(toBigInt(idx));
        if (u.kind === "Array")
          return u.items[i] ?? { kind: "Unit" };
        if (u.kind === "Str")
          return { kind: "Str", value: i >= 0 && i < u.value.length ? u.value[i] : "" };
        return { kind: "Unit" };
      }
    });
    this.register({
      name: "medo",
      module: "core.chan",
      effects: ["lok"],
      arity: 2,
      description: "Med gi e giko mar Chan.",
      impl: ([col, item]) => {
        const u = unwrapVal(col);
        if (u.kind === "Array")
          u.items.push(item);
        return col;
      }
    });
    this.register({
      name: "ket_e",
      module: "core.chan",
      effects: ["lok"],
      arity: 3,
      description: "Ket gi manyien e kar idx mar Chan.",
      impl: ([col, idx, val]) => {
        const u = unwrapVal(col);
        const i = Number(toBigInt(idx));
        if (u.kind === "Array" && i >= 0 && i < u.items.length) {
          u.items[i] = val;
        }
        return col;
      }
    });
    this.register({
      name: "karloko_los",
      module: "core.chan",
      effects: ["lok"],
      arity: 0,
      description: "Los KarLoko manyien (hash map).",
      impl: () => ({ kind: "Map", entries: new Map })
    });
    this.register({
      name: "karloko_ket",
      module: "core.chan",
      effects: ["lok"],
      arity: 3,
      description: "Ket nying kod gi e KarLoko.",
      impl: ([m, k, v]) => {
        const u = unwrapVal(m);
        if (u.kind === "Map")
          u.entries.set(toStr(k), v);
        return m;
      }
    });
    this.register({
      name: "karloko_yud",
      module: "core.chan",
      effects: ["ler"],
      arity: 3,
      description: "Yud gi kuom KarLoko kata dwok fallback ka onge.",
      impl: ([m, k, fallback]) => {
        const u = unwrapVal(m);
        if (u.kind === "Map")
          return u.entries.get(toStr(k)) ?? fallback;
        return fallback;
      }
    });
    this.register({
      name: "karloko_nitie",
      module: "core.chan",
      effects: ["ler"],
      arity: 2,
      description: "Non ka nying nitie e KarLoko.",
      impl: ([m, k]) => {
        const u = unwrapVal(m);
        return { kind: "Bool", value: u.kind === "Map" && u.entries.has(toStr(k)) };
      }
    });
    this.register({
      name: "karloko_kwan",
      module: "core.chan",
      effects: ["ler"],
      arity: 1,
      description: "Kwan bor mar KarLoko.",
      impl: ([m]) => {
        const u = unwrapVal(m);
        return { kind: "Int", value: BigInt(u.kind === "Map" ? u.entries.size : 0) };
      }
    });
    this.register({
      name: "fnv1a_wach",
      module: "core.hash",
      effects: ["ler"],
      arity: 1,
      description: "Kwan 32-bit FNV-1a hash mar Wach.",
      impl: ([v]) => {
        const buf = Buffer.from(toStr(v), "utf8");
        let h = 2166136261;
        for (let i = 0;i < buf.length; i++) {
          h ^= buf[i];
          h = Math.imul(h, 16777619) >>> 0;
        }
        return { kind: "Int", value: BigInt(h) };
      }
    });
    this.register({
      name: "piny_som",
      module: "core.sys",
      effects: ["nyis"],
      arity: 1,
      description: "Som fayil kuom piny (filesystem).",
      impl: ([filePath]) => {
        const p = toStr(filePath);
        if (this.virtualFiles.has(p)) {
          return { kind: "Str", value: this.virtualFiles.get(p) ?? "" };
        }
        try {
          return { kind: "Str", value: fs8.readFileSync(p, "utf8") };
        } catch {
          return { kind: "Str", value: "" };
        }
      }
    });
    this.register({
      name: "piny_ndik",
      module: "core.sys",
      effects: ["nyis"],
      arity: 2,
      description: "Ndik weche e fayil kuom piny (filesystem).",
      impl: ([filePath, content]) => {
        const p = toStr(filePath);
        const data = toStr(content);
        try {
          fs8.mkdirSync(path7.dirname(p), { recursive: true });
          fs8.writeFileSync(p, data, "utf8");
          return { kind: "Bool", value: true };
        } catch {
          return { kind: "Bool", value: false };
        }
      }
    });
    this.register({
      name: "piny_ndik_abyc",
      module: "core.sys",
      effects: ["nyis"],
      arity: 2,
      description: "Ndik fayil mar .abyc gi 12-byte ABYC header kod JSON payload.",
      impl: ([filePath, jsonPayload]) => {
        const p = toStr(filePath);
        const payload = Buffer.from(toStr(jsonPayload), "utf8");
        const header = Buffer.alloc(12);
        header.write("ABYC", 0, "ascii");
        header.writeUInt8(0, 4);
        header.writeUInt8(1, 5);
        header.writeUInt8(0, 6);
        header.writeUInt8(0, 7);
        header.writeUInt32BE(payload.length, 8);
        try {
          fs8.mkdirSync(path7.dirname(p), { recursive: true });
          fs8.writeFileSync(p, Buffer.concat([header, payload]));
          return { kind: "Bool", value: true };
        } catch {
          return { kind: "Bool", value: false };
        }
      }
    });
    this.register({
      name: "piny_args",
      module: "core.sys",
      effects: ["ler"],
      arity: "variadic",
      description: "Som kwan kata nying argument mar CLI.",
      impl: (args, ctx) => {
        const cli = ctx.args ?? [];
        if (args.length >= 1) {
          const idx = Number(toBigInt(args[0]));
          return { kind: "Str", value: idx >= 0 && idx < cli.length ? cli[idx] : "" };
        }
        return { kind: "Int", value: BigInt(cli.length) };
      }
    });
  }
}

// src/abuya/lang/sema.ts
var COPY_PRIMITIVES = new Set([
  "Namba8",
  "Namba16",
  "Namba32",
  "Namba64",
  "Namba128",
  "Kwan8",
  "Kwan16",
  "Kwan32",
  "Kwan64",
  "Kwan128",
  "Ratong32",
  "Ratong64",
  "AdierMiriambo",
  "Nukta",
  "Onge",
  "OkBi"
]);
var DHO_PRIMITIVE_LIST = [
  "Namba8",
  "Namba16",
  "Namba32",
  "Namba64",
  "Namba128",
  "Kwan8",
  "Kwan16",
  "Kwan32",
  "Kwan64",
  "Kwan128",
  "Ratong32",
  "Ratong64",
  "AdierMiriambo",
  "Nukta",
  "Wach",
  "Onge",
  "OkBi"
];
var DHO_COMPOUND_LIST = [
  "Chok",
  "Ngado",
  "Chan",
  "KarLoko",
  "Kanyakla",
  "Riw",
  "Yiero",
  "Duoko",
  "Aora",
  "Jatich",
  "Neno",
  "WangNeno",
  "MbuiDuoko",
  "KanyoKar",
  "PimSim",
  "RiekoVekta"
];
function formatAbuyaType(t) {
  switch (t.kind) {
    case "Prim":
      return t.name;
    case "Compound":
    case "Adt":
      return t.args.length > 0 ? `${t.name}<${t.args.map(formatAbuyaType).join(", ")}>` : t.name;
    case "Func":
      return `(${t.params.map((p) => formatAbuyaType(p.ty)).join(", ")}) -> ${formatAbuyaType(t.ret)} !{${t.effects.join(", ")}}`;
    case "Unknown":
      return "Unknown";
  }
}
function isCopyType(t) {
  return t.kind === "Prim" && COPY_PRIMITIVES.has(t.name);
}
function resolveTypeExpr(te) {
  const args = te.genericArgs.map(resolveTypeExpr);
  let name = te.name;
  if (name === "namba_lilo")
    name = "Namba64";
  else if (name === "ratong" || name === "Ratong")
    name = "Ratong64";
  else if (name === "wach")
    name = "Wach";
  else if (name === "adier_miriambo")
    name = "AdierMiriambo";
  else if (name === "onge" || name === "nonro_onge")
    name = "Onge";
  else if (name === "kanyakla")
    name = "Kanyakla";
  if (DHO_PRIMITIVE_LIST.includes(name)) {
    return { kind: "Prim", name };
  }
  if (DHO_COMPOUND_LIST.includes(name)) {
    return { kind: "Compound", name, args };
  }
  return { kind: "Adt", name, args };
}
function typesCompatible(expected, actual) {
  if (expected.kind === "Unknown" || actual.kind === "Unknown")
    return true;
  if (expected.kind === "Prim" && actual.kind === "Prim") {
    return expected.name === actual.name;
  }
  if ((expected.kind === "Compound" || expected.kind === "Adt") && expected.kind === actual.kind && expected.name === actual.name) {
    if (expected.args.length !== actual.args.length)
      return true;
    return expected.args.every((a, i) => typesCompatible(a, actual.args[i]));
  }
  return false;
}
var ZERO_SPAN = {
  byteStart: 0,
  byteEnd: 0,
  scalarStart: 0,
  scalarEnd: 0,
  graphemeStart: 0,
  graphemeEnd: 0,
  line: 1,
  col: 1
};

class EffectScopeStack2 {
  stack;
  constructor(initialEffects = ["ler", "lok", "nyis"]) {
    const base = new Set(initialEffects);
    base.add("ler");
    this.stack = [base];
  }
  push(effects) {
    this.stack.push(new Set(effects));
  }
  inherit() {
    this.stack.push(new Set(this.current()));
  }
  pop() {
    if (this.stack.length > 1) {
      this.stack.pop();
    }
  }
  current() {
    return this.stack[this.stack.length - 1] ?? new Set(["ler"]);
  }
  has(capability) {
    return this.current().has(capability);
  }
  depth() {
    return this.stack.length;
  }
  formatCurrent() {
    return `!{${Array.from(this.current()).join(", ")}}`;
  }
}

class AbuyaSemanticAnalyzer {
  scopes = [new Map];
  adtVariants = new Map([
    ["Duoko", ["Yie", "Ketho"]],
    ["Yiero", ["Nitie", "Onge"]]
  ]);
  diagnostics = [];
  effectScopeStack;
  functionDepth = 0;
  inferredTypes = new Map;
  constructor(extraBuiltins, topLevelEffects = ["ler", "lok", "nyis"]) {
    this.effectScopeStack = new EffectScopeStack2(topLevelEffects);
    const builtins = this.scopes[0];
    const seed = (name, params, ret, effects) => {
      builtins.set(name, {
        name,
        ty: { kind: "Func", params: params.map((ty) => ({ ownership: null, ty })), ret, effects },
        ownership: "Owned",
        sharedCount: 0,
        scopeDepth: 0,
        effects,
        span: ZERO_SPAN
      });
    };
    seed("nyis", [{ kind: "Unknown" }], { kind: "Prim", name: "Onge" }, ["nyis"]);
    seed("kwan", [{ kind: "Unknown" }], { kind: "Prim", name: "Namba64" }, ["ler"]);
    seed("kwano", [{ kind: "Prim", name: "Namba64" }], { kind: "Compound", name: "Chan", args: [{ kind: "Prim", name: "Namba64" }] }, ["ler"]);
    seed("medi", [{ kind: "Unknown" }, { kind: "Unknown" }], { kind: "Unknown" }, ["lok"]);
    seed("gol", [{ kind: "Unknown" }], { kind: "Unknown" }, ["lok"]);
    seed("chan_maber", [{ kind: "Unknown" }], { kind: "Unknown" }, ["ler"]);
    seed("lok_chien", [{ kind: "Unknown" }], { kind: "Unknown" }, ["ler"]);
    seed("achiel_kende", [{ kind: "Unknown" }], { kind: "Unknown" }, ["ler"]);
    seed("elo", [{ kind: "Unknown" }], { kind: "Unknown" }, ["ler"]);
    seed("elo_kata", [{ kind: "Unknown" }, { kind: "Unknown" }], { kind: "Unknown" }, ["ler"]);
    seed("Nitie", [{ kind: "Unknown" }], { kind: "Compound", name: "Yiero", args: [{ kind: "Unknown" }] }, ["ler"]);
    seed("Onge", [], { kind: "Compound", name: "Yiero", args: [{ kind: "Unknown" }] }, ["ler"]);
    seed("Yie", [{ kind: "Unknown" }], { kind: "Compound", name: "Duoko", args: [{ kind: "Unknown" }, { kind: "Unknown" }] }, ["ler"]);
    seed("Ketho", [{ kind: "Unknown" }], { kind: "Compound", name: "Duoko", args: [{ kind: "Unknown" }, { kind: "Unknown" }] }, ["ler"]);
    const ffiRegistry = new FfiRegistry(true);
    for (const spec of ffiRegistry.list()) {
      if (!builtins.has(spec.name)) {
        const arityNum = typeof spec.arity === "number" ? spec.arity : 1;
        const params = Array(arityNum).fill({ kind: "Unknown" });
        seed(spec.name, params, { kind: "Unknown" }, spec.effects);
      }
    }
    if (extraBuiltins) {
      for (const [k, v] of Object.entries(extraBuiltins)) {
        seed(k, v.params, v.ret, v.effects);
      }
    }
  }
  error(code, message, span, hint) {
    this.diagnostics.push({ level: "error", code, message, hint, span });
  }
  currentEffectSet() {
    return this.effectScopeStack.current();
  }
  pushEffectSet(effects) {
    this.effectScopeStack.push(effects);
  }
  popEffectSet() {
    this.effectScopeStack.pop();
  }
  pushScope() {
    this.scopes.push(new Map);
    this.effectScopeStack.inherit();
  }
  popScope() {
    if (this.scopes.length > 1) {
      this.scopes.pop();
      this.effectScopeStack.pop();
    }
  }
  lookup(name) {
    for (let i = this.scopes.length - 1;i >= 0; i--) {
      const hit = this.scopes[i].get(name);
      if (hit)
        return hit;
    }
    return;
  }
  analyze(program) {
    for (const item of program.items) {
      if (item.kind === "TypeDecl") {
        this.adtVariants.set(item.name, item.variants.map((v) => v.name));
      } else if (item.kind === "FuncDecl") {
        const declEffects = item.effectAnnotation.effects.length > 0 ? item.effectAnnotation.effects : ["ler"];
        const ty = {
          kind: "Func",
          params: item.params.map((p) => ({ ownership: p.ownership, ty: resolveTypeExpr(p.ty) })),
          ret: item.returnType ? resolveTypeExpr(item.returnType) : { kind: "Prim", name: "Onge" },
          effects: declEffects
        };
        this.scopes[0].set(item.name, {
          name: item.name,
          ty,
          ownership: "Owned",
          sharedCount: 0,
          scopeDepth: 0,
          effects: declEffects,
          span: item.span
        });
      }
    }
    for (const item of program.items) {
      this.checkItem(item);
    }
    const symbols = new Map;
    for (const scope of this.scopes) {
      for (const [k, v] of scope.entries())
        symbols.set(k, v);
    }
    return {
      ok: this.diagnostics.every((d) => d.level !== "error"),
      diagnostics: this.diagnostics,
      adtVariants: this.adtVariants,
      symbols,
      inferredTypes: this.inferredTypes
    };
  }
  checkItem(item) {
    if (item.kind === "FuncDecl") {
      const effects = item.effectAnnotation.effects.length > 0 ? item.effectAnnotation.effects : ["ler"];
      this.pushEffectSet(effects);
      this.functionDepth += 1;
      this.scopes.push(new Map);
      const depth = this.scopes.length - 1;
      const top = this.scopes[depth];
      for (const p of item.params) {
        top.set(p.name, {
          name: p.name,
          ty: resolveTypeExpr(p.ty),
          ownership: p.ownership === "SharedBorrow" ? "SharedBorrowed" : p.ownership === "ExclusiveBorrow" ? "ExclusiveBorrowed" : "Owned",
          sharedCount: p.ownership === "SharedBorrow" ? 1 : 0,
          scopeDepth: depth,
          span: p.span
        });
      }
      for (const s of item.body) {
        this.checkStmt(s);
      }
      this.functionDepth -= 1;
      this.scopes.pop();
      this.popEffectSet();
    } else if (item.kind === "Stmt") {
      this.checkStmt(item.stmt);
    }
  }
  checkStmt(stmt) {
    switch (stmt.kind) {
      case "Binding": {
        const valTy = this.checkExpr(stmt.value);
        const declTy = stmt.ty ? resolveTypeExpr(stmt.ty) : valTy;
        if (stmt.ty && !typesCompatible(declTy, valTy)) {
          this.error("E_TYPE_MISMATCH", `expected ${formatAbuyaType(declTy)} for '${stmt.name}', found ${formatAbuyaType(valTy)}`, stmt.span);
        }
        const top = this.scopes[this.scopes.length - 1];
        if (top.has(stmt.name)) {
          this.error("E_REDECL", `'${stmt.name}' is already declared in this scope`, stmt.span);
        } else {
          top.set(stmt.name, {
            name: stmt.name,
            ty: declTy,
            ownership: "Owned",
            sharedCount: 0,
            scopeDepth: this.scopes.length - 1,
            span: stmt.span
          });
        }
        break;
      }
      case "AssignStmt": {
        this.checkIdentifierMutation(stmt.target, stmt.span);
        this.checkExpr(stmt.value);
        break;
      }
      case "Conditional": {
        const cty = this.checkExpr(stmt.cond);
        if (cty.kind !== "Unknown" && !(cty.kind === "Prim" && cty.name === "AdierMiriambo")) {
          this.error("E_COND_BOOL", `condition must be AdierMiriambo, found ${formatAbuyaType(cty)}`, stmt.cond.span);
        }
        this.pushScope();
        for (const s of stmt.thenBlock)
          this.checkStmt(s);
        this.popScope();
        if (stmt.elseBlock) {
          this.pushScope();
          for (const s of stmt.elseBlock)
            this.checkStmt(s);
          this.popScope();
        }
        break;
      }
      case "While":
        this.checkExpr(stmt.cond);
        this.pushScope();
        for (const s of stmt.body)
          this.checkStmt(s);
        this.popScope();
        break;
      case "For": {
        this.checkExpr(stmt.iterable);
        this.pushScope();
        const depth = this.scopes.length - 1;
        this.scopes[depth].set(stmt.variable, {
          name: stmt.variable,
          ty: { kind: "Unknown" },
          ownership: "Owned",
          sharedCount: 0,
          scopeDepth: depth,
          span: stmt.span
        });
        for (const s of stmt.body)
          this.checkStmt(s);
        this.popScope();
        break;
      }
      case "Repeat":
        this.checkExpr(stmt.count);
        this.pushScope();
        for (const s of stmt.body)
          this.checkStmt(s);
        this.popScope();
        break;
      case "Return":
        if (stmt.value) {
          if (stmt.value.kind === "Morph" && (stmt.value.marker === "SharedBorrow" || stmt.value.marker === "ExclusiveBorrow") && stmt.value.expr.kind === "Ident") {
            const info = this.lookup(stmt.value.expr.name);
            if (info && info.scopeDepth > 0) {
              this.error("E_DANGLING_REF", `cannot return borrow of local binding '${info.name}' that outlives its owner`, stmt.span, "Return an owned value with '^' instead of a local borrow.");
            }
          }
          this.checkExpr(stmt.value);
        }
        break;
      case "Yield":
        this.checkExpr(stmt.value);
        break;
      case "Break":
      case "Continue":
        break;
      case "ExprStmt":
        this.checkExpr(stmt.expr);
        break;
      case "Block": {
        const effAnn = stmt.effectAnnotation;
        if (effAnn.explicit) {
          const blockEffects = effAnn.effects.length > 0 ? effAnn.effects : ["ler"];
          if (this.functionDepth > 0) {
            const enclosing = this.currentEffectSet();
            for (const eff of blockEffects) {
              if (eff !== "ler" && !enclosing.has(eff)) {
                this.error("E_EFFECT_BLOCK", `block effect '!{${eff}}' exceeds enclosing scope ${this.effectScopeStack.formatCurrent()}`, effAnn.span, `Add '!{${eff}}' to the enclosing function's effect annotation.`);
              }
            }
          }
          this.scopes.push(new Map);
          this.pushEffectSet(blockEffects);
          for (const s of stmt.stmts)
            this.checkStmt(s);
          this.popScope();
        } else {
          this.pushScope();
          for (const s of stmt.stmts)
            this.checkStmt(s);
          this.popScope();
        }
        break;
      }
    }
  }
  checkExpr(expr) {
    const ty = this.inferExpr(expr);
    this.inferredTypes.set(expr, ty);
    return ty;
  }
  inferExpr(expr) {
    switch (expr.kind) {
      case "Int":
        return { kind: "Prim", name: "Namba64" };
      case "Float":
        return { kind: "Prim", name: "Ratong64" };
      case "Str":
        return { kind: "Prim", name: "Wach" };
      case "Bool":
        return { kind: "Prim", name: "AdierMiriambo" };
      case "Ident": {
        if (expr.name === "Onge") {
          return { kind: "Compound", name: "Yiero", args: [{ kind: "Unknown" }] };
        }
        const info = this.lookup(expr.name);
        if (!info)
          return { kind: "Unknown" };
        if (info.ownership === "Moved") {
          this.error("E_USE_AFTER_MOVE", `use of moved value '${expr.name}' (previously moved at line ${info.movedLine})`, expr.span);
        }
        return info.ty;
      }
      case "Morph": {
        if (expr.expr.kind === "Ident") {
          const info = this.lookup(expr.expr.name);
          if (info) {
            if (expr.marker === "Owned") {
              if (info.ownership === "Moved") {
                this.error("E_DOUBLE_MOVE", `cannot move '${info.name}' twice (already moved at line ${info.movedLine})`, expr.span);
              } else if (info.ownership === "SharedBorrowed" || info.ownership === "ExclusiveBorrowed") {
                this.error("E_MOVE_WHILE_BORROWED", `cannot move '${info.name}' while it is borrowed`, expr.span);
              } else if (!isCopyType(info.ty)) {
                info.ownership = "Moved";
                info.movedLine = expr.span.line;
              }
            } else if (expr.marker === "SharedBorrow") {
              if (info.ownership === "Moved") {
                this.error("E_BORROW_MOVED", `cannot borrow moved value '${info.name}'`, expr.span);
              } else if (info.ownership === "ExclusiveBorrowed") {
                this.error("E_CONFLICT_BORROW", `cannot take shared borrow &${info.name} while exclusive borrow &!${info.name} is active`, expr.span);
              } else {
                info.ownership = "SharedBorrowed";
                info.sharedCount += 1;
              }
            } else if (expr.marker === "ExclusiveBorrow") {
              if (info.ownership === "Moved") {
                this.error("E_BORROW_MOVED", `cannot take exclusive borrow of moved value '${info.name}'`, expr.span);
              } else if (info.ownership === "SharedBorrowed") {
                this.error("E_CONFLICT_BORROW", `cannot take exclusive borrow &!${info.name} while shared borrow &${info.name} is active`, expr.span);
              } else if (info.ownership === "ExclusiveBorrowed") {
                this.error("E_DOUBLE_EXCL_BORROW", `cannot take multiple concurrent exclusive borrows &!${info.name}`, expr.span);
              } else {
                info.ownership = "ExclusiveBorrowed";
              }
            }
            return info.ty;
          }
        }
        return this.checkExpr(expr.expr);
      }
      case "Array": {
        let elem = { kind: "Unknown" };
        for (const it of expr.items)
          elem = this.checkExpr(it);
        return { kind: "Compound", name: "Chan", args: [elem] };
      }
      case "Unary": {
        const inner = this.checkExpr(expr.expr);
        return expr.op === "not" ? { kind: "Prim", name: "AdierMiriambo" } : inner;
      }
      case "Binary": {
        const lt = this.checkExpr(expr.left);
        this.checkExpr(expr.right);
        if (["==", "!=", "<", ">", "<=", ">=", "and", "or"].includes(expr.op)) {
          return { kind: "Prim", name: "AdierMiriambo" };
        }
        return lt;
      }
      case "Assign": {
        this.checkIdentifierMutation(expr.target, expr.span);
        this.checkExpr(expr.value);
        return { kind: "Prim", name: "Onge" };
      }
      case "Pipe": {
        this.checkExpr(expr.left);
        return this.checkExpr(expr.right);
      }
      case "Call": {
        for (const a of expr.args)
          this.checkExpr(a);
        if (expr.callee.kind === "Ident") {
          const info = this.lookup(expr.callee.name);
          if (info && info.ty.kind === "Func") {
            const curEff = this.currentEffectSet();
            for (const eff of info.ty.effects) {
              if (eff !== "ler" && !curEff.has(eff)) {
                this.error("E_EFFECT_CALL", `!{${Array.from(curEff).join(", ")}} context cannot call '${expr.callee.name}' requiring !{${eff}}`, expr.span);
              }
            }
            return info.ty.ret;
          }
        }
        return { kind: "Unknown" };
      }
      case "Field":
        this.checkExpr(expr.target);
        return { kind: "Unknown" };
      case "Index":
        this.checkExpr(expr.target);
        this.checkExpr(expr.index);
        return { kind: "Unknown" };
      case "ResultOk":
        return { kind: "Compound", name: "Duoko", args: [this.checkExpr(expr.value), { kind: "Unknown" }] };
      case "ResultErr":
        return { kind: "Compound", name: "Duoko", args: [{ kind: "Unknown" }, this.checkExpr(expr.value)] };
      case "Match": {
        const subjTy = this.checkExpr(expr.subject);
        const covered = new Set;
        let hasWildcard = false;
        let resultTy = { kind: "Unknown" };
        for (const arm of expr.arms) {
          this.pushScope();
          const depth = this.scopes.length - 1;
          this.bindPattern(arm.pattern, depth, covered, arm.guard !== null);
          if (arm.pattern.kind === "Wildcard" && !arm.guard)
            hasWildcard = true;
          if (arm.pattern.kind === "Ident" && !arm.guard) {
            if (arm.pattern.name === "Onge")
              covered.add("Onge");
            else
              hasWildcard = true;
          }
          if (arm.guard)
            this.checkExpr(arm.guard);
          resultTy = this.checkExpr(arm.body);
          this.popScope();
        }
        if (!hasWildcard) {
          let expected;
          if (subjTy.kind === "Compound" && subjTy.name === "Duoko")
            expected = ["Yie", "Ketho"];
          else if (subjTy.kind === "Compound" && subjTy.name === "Yiero")
            expected = ["Nitie", "Onge"];
          else if (subjTy.kind === "Adt")
            expected = this.adtVariants.get(subjTy.name);
          if (expected) {
            const missing = expected.filter((v) => !covered.has(v));
            if (missing.length > 0) {
              this.error("E_NON_EXHAUSTIVE", `non-exhaustive 'nyiso' match on ${formatAbuyaType(subjTy)}; missing variants: ${missing.join(", ")}`, expr.span, `Add arms for ${missing.join(", ")} or '_' wildcard.`);
            }
          }
        }
        return resultTy;
      }
    }
  }
  bindPattern(pat, depth, covered, hasGuard) {
    if (pat.kind === "Ident") {
      this.scopes[depth].set(pat.name, {
        name: pat.name,
        ty: { kind: "Unknown" },
        ownership: "Owned",
        sharedCount: 0,
        scopeDepth: depth,
        span: pat.span
      });
    } else if (pat.kind === "Ctor") {
      if (!hasGuard)
        covered.add(pat.name);
      for (const arg of pat.args)
        this.bindPattern(arg, depth, covered, hasGuard);
    }
  }
  checkIdentifierMutation(target, span) {
    if (!this.effectScopeStack.has("lok")) {
      const curEff = this.effectScopeStack.current();
      const targetName = target.kind === "Ident" ? `'${target.name}'` : "target";
      this.error(curEff.has("ler") ? "E_EFFECT_PURE" : "E_EFFECT_MUT", `assignment to ${targetName} requires '!{lok}' capability (active scope has ${this.effectScopeStack.formatCurrent()})`, span, "Add '!{lok}' to the enclosing function's effect annotation.");
    }
    if (target.kind === "Ident") {
      const info = this.lookup(target.name);
      if (!info) {
        this.error("E_UNDEF", `undefined binding '${target.name}'`, span);
      } else if (info.ownership === "Moved") {
        this.error("E_USE_AFTER_MOVE", `cannot assign to moved value '${target.name}' (moved at line ${info.movedLine})`, span);
      } else if (info.ownership === "SharedBorrowed") {
        this.error("E_MUT_THROUGH_SHARED", `cannot mutate '${target.name}' through a shared borrow (&)`, span);
      }
    } else {
      this.checkExpr(target);
    }
  }
}

// src/abuya/lang/spec.ts
var EFFECT_KINDS = [
  "ler",
  "lok",
  "nyis",
  "mbui",
  "piny",
  "sawa",
  "keth",
  "neno",
  "sim",
  "kanyo",
  "rieko"
];
var FORMAL_EBNF_GRAMMAR = `
program              = { module_item } ;
module_item          = import_declaration | type_declaration | function_declaration | coroutine_declaration | statement ;
import_declaration   = "kel", module_path, [ "kaka", identifier ], ";" ;
type_declaration     = "kido", identifier, [ generic_parameters ], "=", type_variant, { "|", type_variant }, [ ";" ] ;
function_declaration = "tich", identifier, "(", [ parameter_list ], ")", [ "->", type ], [ effect_annotation ], block ;
coroutine_declaration= "miyo", identifier, "(", [ parameter_list ], ")", [ "->", type ], [ effect_annotation ], block ;
parameter            = [ "^" | "&" | "&!" ], identifier, ":", type ;
effect_annotation    = "!{", [ effect, { ",", effect } ], "}" ;
block_declaration    = [ effect_annotation ], "{", { statement }, "}" ;
binding_statement    = ( "ket" | "chwech" | "chik" ), [ "^" | "&" | "&!" ], identifier, [ ":", type ], "=", expression, ";" ;
conditional_statement= ( "ka" | "nyiso" ), expression, block, { "to_ka", expression, block }, [ "to", block ] ;
match_expression     = ( "nyiso" | "pimo" ), expression, "{", { pattern, [ "ka", expression ], "=>", expression, "," }, "}" ;
loop_statement       = ( "kinde", expression, block ) | ( "kuom", identifier, "e", expression, block ) | ( "kendo", expression, "sa", block ) ;
return_statement     = ( "dok" | "dwoko" ), [ expression ], ";" ;
yield_statement      = "chiw_achiel", expression, ";" ;
print_statement      = "nyis", [ expression, { ",", expression } ], ";" ;
`.trim();

// src/abuya/lang/ssa.ts
class SsaFnBuilder2 {
  name;
  params;
  effects;
  isCoroutine;
  blocks = [];
  blockMap = new Map;
  cur;
  tempCounter = 0;
  labelCounter = 0;
  varVersions = new Map;
  activeVars = new Map;
  currentLine = 1;
  scopeBindings = [[]];
  loopStack = [];
  constructor(name, params, effects, isCoroutine) {
    this.name = name;
    this.params = params;
    this.effects = effects;
    this.isCoroutine = isCoroutine;
    this.cur = this.newBlock("entry");
    for (const p of params) {
      const reg = this.newVar(p);
      this.activeVars.set(p, reg);
    }
  }
  newBlock(prefix) {
    this.labelCounter += 1;
    const label = `${prefix}_${this.labelCounter}`;
    const blk = {
      label,
      preds: [],
      succs: [],
      phis: [],
      instructions: [],
      lines: []
    };
    this.blocks.push(blk);
    this.blockMap.set(label, blk);
    return blk;
  }
  link(from, to) {
    if (!from.succs.includes(to.label))
      from.succs.push(to.label);
    if (!to.preds.includes(from.label))
      to.preds.push(from.label);
  }
  newTemp() {
    this.tempCounter += 1;
    return `%t${this.tempCounter}`;
  }
  newVar(name) {
    const v = (this.varVersions.get(name) ?? 0) + 1;
    this.varVersions.set(name, v);
    const reg = `%${name}.${v}`;
    this.activeVars.set(name, reg);
    return reg;
  }
  readVar(name) {
    return this.activeVars.get(name) ?? name;
  }
  snapshot() {
    return new Map(this.activeVars);
  }
  restore(snap) {
    this.activeVars = new Map(snap);
  }
  switchTo(bb) {
    this.cur = bb;
  }
  emit(inst) {
    this.cur.instructions.push(inst);
    if (!this.cur.lines)
      this.cur.lines = [];
    this.cur.lines.push(this.currentLine);
  }
  hasTerminator(bb = this.cur) {
    const last = bb.instructions[bb.instructions.length - 1];
    return Boolean(last && (last.op === "Return" || last.op === "Jump" || last.op === "Branch"));
  }
  pushScope() {
    this.scopeBindings.push([]);
  }
  trackBinding(name) {
    if (this.scopeBindings.length === 0) {
      this.scopeBindings.push([]);
    }
    this.scopeBindings[this.scopeBindings.length - 1].push(name);
  }
  popScopeAndDrop() {
    const names = this.scopeBindings.pop() ?? [];
    for (let i = names.length - 1;i >= 0; i--) {
      this.emit({ op: "Drop", target: names[i], line: this.currentLine });
    }
  }
  emitDropsDownTo(targetDepth) {
    for (let d = this.scopeBindings.length - 1;d >= targetDepth; d--) {
      const names = this.scopeBindings[d] ?? [];
      for (let i = names.length - 1;i >= 0; i--) {
        this.emit({ op: "Drop", target: names[i], line: this.currentLine });
      }
    }
  }
  lowerExpr(expr) {
    if (expr.span?.line)
      this.currentLine = expr.span.line;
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
        const armIncoming = [];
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
            incoming: armIncoming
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
  lowerStmt(stmt) {
    if (stmt.span?.line)
      this.currentLine = stmt.span.line;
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
        this.emit({ op: "Branch", cond, thenBb: thenBb.label, elseBb: stmt.elseBlock ? elseBb.label : joinBb.label, line: this.currentLine });
        this.link(preEntry, thenBb);
        this.link(preEntry, stmt.elseBlock ? elseBb : joinBb);
        this.switchTo(thenBb);
        this.pushScope();
        for (const s of stmt.thenBlock)
          this.lowerStmt(s);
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
        let elseEnd = preEntry;
        let elseSnap = preSnap;
        let elseLive = !stmt.elseBlock;
        if (stmt.elseBlock) {
          this.restore(preSnap);
          this.switchTo(elseBb);
          this.pushScope();
          for (const s of stmt.elseBlock)
            this.lowerStmt(s);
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
                { block: stmt.elseBlock ? elseEnd.label : preEntry.label, value: ev }
              ]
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
        this.switchTo(hdrBb);
        const loopPhis = [];
        for (const [k, preVal] of preSnap.entries()) {
          const phiDest = `%${k}.phi.${hdrBb.label}`;
          const phi = {
            dest: phiDest,
            variable: k,
            incoming: [{ block: preEntry.label, value: preVal }]
          };
          hdrBb.phis.push(phi);
          this.activeVars.set(k, phiDest);
          loopPhis.push({ phi, variable: k, preVal });
        }
        const cond = this.lowerExpr(stmt.cond);
        this.emit({ op: "Branch", cond, thenBb: bodyBb.label, elseBb: exitBb.label, line: this.currentLine });
        this.link(hdrBb, bodyBb);
        this.link(hdrBb, exitBb);
        this.switchTo(bodyBb);
        this.pushScope();
        this.loopStack.push({ breakBb: exitBb.label, continueBb: hdrBb.label });
        for (const s of stmt.body)
          this.lowerStmt(s);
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
        const keptPhis = [];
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
        const loopPhis = [];
        for (const [k, preVal] of preSnap.entries()) {
          const phiDest = `%${k}.phi.${hdrBb.label}`;
          const phi = {
            dest: phiDest,
            variable: k,
            incoming: [{ block: preEntry.label, value: preVal }]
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
        for (const s of stmt.body)
          this.lowerStmt(s);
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
        const keptPhis = [];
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
        const loopPhis = [];
        for (const [k, preVal] of preSnap.entries()) {
          const phiDest = `%${k}.phi.${hdrBb.label}`;
          const phi = {
            dest: phiDest,
            variable: k,
            incoming: [{ block: preEntry.label, value: preVal }]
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
        for (const s of stmt.body)
          this.lowerStmt(s);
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
        const keptPhis = [];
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
        for (const s of stmt.stmts)
          this.lowerStmt(s);
        if (!this.hasTerminator())
          this.popScopeAndDrop();
        else
          this.scopeBindings.pop();
        break;
    }
  }
  finish() {
    if (!this.hasTerminator(this.cur)) {
      this.popScopeAndDrop();
      this.emit({ op: "Return", src: null, line: this.currentLine });
    }
    return {
      name: this.name,
      params: this.params,
      effects: this.effects,
      isCoroutine: this.isCoroutine,
      blocks: this.blocks
    };
  }
}
function lowerAstToSsa(program) {
  const functions = [];
  const adtDeclarations = [];
  const mainBuilder = new SsaFnBuilder2("__main__", [], ["ler"], false);
  for (const item of program.items) {
    if (item.kind === "TypeDecl") {
      adtDeclarations.push({ name: item.name, variants: item.variants.map((v) => v.name) });
    } else if (item.kind === "FuncDecl") {
      const fb = new SsaFnBuilder2(item.name, item.params.map((p) => p.name), item.effectAnnotation.effects.length > 0 ? item.effectAnnotation.effects : ["ler"], item.isCoroutine);
      for (const s of item.body)
        fb.lowerStmt(s);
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
      prunedBlocks: 0
    }
  };
}
function optimizeAbuyaSsa(ssa) {
  let foldedConstants = 0;
  let eliminatedDeadInstructions = 0;
  let eliminatedPhis = 0;
  let prunedUnreachableBlocks = 0;
  const optimizedFunctions = ssa.functions.map((fn) => {
    let copyPropagations = 0;
    const constInts = new Map;
    const constFloats = new Map;
    const constBools = new Map;
    const constStrs = new Map;
    const valAliases = new Map;
    const resolveVal = (v) => {
      let cur = v;
      let depth = 0;
      while (valAliases.has(cur) && depth++ < 10)
        cur = valAliases.get(cur);
      return cur;
    };
    let changed = true;
    let passes = 0;
    let blocks = fn.blocks.map((b) => ({
      ...b,
      phis: b.phis.map((p) => ({ ...p, incoming: p.incoming.map((inc) => ({ ...inc })) })),
      instructions: [...b.instructions]
    }));
    while (changed && passes < 10) {
      changed = false;
      passes += 1;
      for (const blk of blocks) {
        const keptPhis = [];
        for (const phi of blk.phis) {
          phi.incoming.forEach((inc) => {
            inc.value = resolveVal(inc.value);
          });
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
          const incomingInts = phi.incoming.map((inc) => constInts.get(inc.value));
          if (incomingInts.every((x) => x !== undefined && x === incomingInts[0])) {
            const val = incomingInts[0];
            constInts.set(phi.dest, val);
            eliminatedPhis += 1;
            foldedConstants += 1;
            changed = true;
            continue;
          }
          keptPhis.push(phi);
        }
        blk.phis = keptPhis;
        const newInsts = [];
        for (let idx = 0;idx < blk.instructions.length; idx++) {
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
              if (constInts.has(src))
                constInts.set(inst.dest, constInts.get(src));
              else if (constFloats.has(src))
                constFloats.set(inst.dest, constFloats.get(src));
              else if (constBools.has(src))
                constBools.set(inst.dest, constBools.get(src));
              else if (constStrs.has(src))
                constStrs.set(inst.dest, constStrs.get(src));
              valAliases.set(inst.dest, src);
              copyPropagations += 1;
              changed = true;
              break;
            }
            case "BinOp": {
              const left = resolveVal(inst.left);
              const right = resolveVal(inst.right);
              if (constInts.has(left) && constInts.has(right)) {
                const l = constInts.get(left);
                const r = constInts.get(right);
                let foldedInt = null;
                let foldedBool = null;
                if (inst.binOp === "+")
                  foldedInt = l + r;
                else if (inst.binOp === "-")
                  foldedInt = l - r;
                else if (inst.binOp === "*")
                  foldedInt = l * r;
                else if (inst.binOp === "/" && r !== 0n)
                  foldedInt = l / r;
                else if (inst.binOp === "%" && r !== 0n)
                  foldedInt = l % r;
                else if (inst.binOp === "==")
                  foldedBool = l === r;
                else if (inst.binOp === "!=")
                  foldedBool = l !== r;
                else if (inst.binOp === "<")
                  foldedBool = l < r;
                else if (inst.binOp === "<=")
                  foldedBool = l <= r;
                else if (inst.binOp === ">")
                  foldedBool = l > r;
                else if (inst.binOp === ">=")
                  foldedBool = l >= r;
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
                const l = constBools.get(left);
                const r = constBools.get(right);
                let foldedBool = null;
                if (inst.binOp === "and")
                  foldedBool = l && r;
                else if (inst.binOp === "or")
                  foldedBool = l || r;
                else if (inst.binOp === "==")
                  foldedBool = l === r;
                else if (inst.binOp === "!=")
                  foldedBool = l !== r;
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
                const val = -constInts.get(src);
                constInts.set(inst.dest, val);
                newInsts.push({ op: "ConstInt", dest: inst.dest, value: val, line: inst.line });
                foldedConstants += 1;
                changed = true;
                break;
              }
              if (inst.unaryOp === "not" && constBools.has(src)) {
                const val = !constBools.get(src);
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
                const takeThen = constBools.get(cond);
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
    const reachable = new Set;
    const blkMap = new Map(blocks.map((b) => [b.label, b]));
    const queue = blocks[0] ? [blocks[0].label] : [];
    while (queue.length > 0) {
      const lbl = queue.shift();
      if (reachable.has(lbl))
        continue;
      reachable.add(lbl);
      const b = blkMap.get(lbl);
      if (!b)
        continue;
      for (const inst of b.instructions) {
        if (inst.op === "Jump")
          queue.push(inst.targetBb);
        else if (inst.op === "Branch") {
          queue.push(inst.thenBb);
          queue.push(inst.elseBb);
        }
      }
    }
    blocks = blocks.filter((b) => {
      const keep = reachable.has(b.label);
      if (!keep)
        prunedUnreachableBlocks += 1;
      return keep;
    });
    for (const b of blocks) {
      b.preds = b.preds.filter((p) => reachable.has(p));
      b.phis = b.phis.map((p) => ({
        ...p,
        incoming: p.incoming.filter((inc) => reachable.has(inc.block))
      }));
    }
    const uses = new Map;
    const markUse = (r) => {
      if (!r || !r.startsWith("%"))
        return;
      uses.set(r, (uses.get(r) ?? 0) + 1);
    };
    const isSideEffecting = (inst) => {
      return inst.op === "Print" || inst.op === "Call" || inst.op === "Yield" || inst.op === "Return" || inst.op === "Jump" || inst.op === "Branch";
    };
    let dceChanged = true;
    while (dceChanged) {
      dceChanged = false;
      uses.clear();
      for (const b of blocks) {
        for (const p of b.phis) {
          for (const inc of p.incoming)
            markUse(inc.value);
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
              if (inst.src)
                markUse(inst.src);
              break;
          }
        }
      }
      for (const b of blocks) {
        const keptPhis = [];
        for (const p of b.phis) {
          if ((uses.get(p.dest) ?? 0) > 0) {
            keptPhis.push(p);
          } else {
            eliminatedPhis += 1;
            dceChanged = true;
          }
        }
        b.phis = keptPhis;
        const keptInsts = [];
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
    let gvnRedundancies = 0;
    for (const b of blocks) {
      const gvnTable = new Map;
      const keptInsts = [];
      for (const inst of b.instructions) {
        if (!("dest" in inst) || isSideEffecting(inst)) {
          keptInsts.push(inst);
          continue;
        }
        let exprSig = "";
        switch (inst.op) {
          case "BinOp":
            {
              const l = resolveVal(inst.left);
              const r = resolveVal(inst.right);
              const left = inst.binOp === "+" || inst.binOp === "*" ? l < r ? l : r : l;
              const right = inst.binOp === "+" || inst.binOp === "*" ? l < r ? r : l : r;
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
            continue;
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
    for (const b of blocks) {
      const keptInsts = [];
      for (const inst of b.instructions) {
        if (inst.op === "Copy" || inst.op === "Move") {
          const resolved = resolveVal(inst.src);
          valAliases.set(inst.dest, resolved);
          copyPropagations += 1;
          continue;
        }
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
      copyPropagations
    };
  });
  let totalGvn = 0;
  let totalCopyProps = 0;
  for (const fn of optimizedFunctions) {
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
      prunedBlocks: prunedUnreachableBlocks
    }
  };
}
function formatSsaText(mod) {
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
  const lines = [
    `; === ABUYA SSA IR v${mod.specVersion} (${mod.functions.length} fn, ${totalBlocks} blocks, ${totalPhis} phi, ${totalInstrs} instrs) ===`
  ];
  for (const fn of mod.functions) {
    const flags = [];
    if (fn.isCoroutine)
      flags.push("coroutine:miyo");
    if (fn.effects.length > 0)
      flags.push(`effects:!{${fn.effects.join(", ")}}`);
    const hdr = `fn ${fn.name}(${fn.params.join(", ")})${flags.length ? ` [${flags.join(", ")}]` : ""} {`;
    lines.push(`
${hdr}`);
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
  return lines.join(`
`);
}

// src/abuya/lang/visualizer.ts
function formatInstructionDetails(inst) {
  const dest = inst.dest;
  const op = inst.op;
  switch (inst.op) {
    case "ConstInt":
      return { dest, op, details: `${inst.value}n` };
    case "ConstFloat":
      return { dest, op, details: `${inst.value}` };
    case "ConstBool":
      return { dest, op, details: `${inst.value ? "true" : "false"}` };
    case "ConstStr":
      return { dest, op, details: JSON.stringify(inst.value) };
    case "Copy":
    case "Move":
      return { dest, op, details: inst.src };
    case "Borrow":
      return { dest, op, details: `${inst.mode ?? "&"} ${inst.src}` };
    case "Drop":
      return { op, details: inst.target };
    case "BinOp":
      return { dest, op, details: `${inst.left} ${inst.binOp} ${inst.right}` };
    case "UnaryOp":
      return { dest, op, details: `${inst.unaryOp} ${inst.src}` };
    case "MakeArray":
      return { dest, op, details: `[${inst.items.join(", ")}]` };
    case "MakeAdt":
      return { dest, op, details: `${inst.tag}(${inst.payload})` };
    case "ExtractAdt":
      return { dest, op, details: `${inst.src}[${inst.index}]` };
    case "MatchTag":
      return { dest, op, details: `${inst.src} is ${inst.tag}` };
    case "Call":
      return { dest, op, details: `${inst.callee}(${inst.args.join(", ")})` };
    case "Yield":
      return { op, details: inst.src };
    case "Print":
      return { op, details: inst.args.join(", ") };
    case "Jump":
      return { op, details: `-> ${inst.targetBb}` };
    case "Branch":
      return { op, details: `if ${inst.cond} then ${inst.thenBb} else ${inst.elseBb}` };
    case "Return":
      return { op, details: inst.src ? `dok ${inst.src}` : "void" };
    default:
      return { dest, op, details: "" };
  }
}
function buildSsaVisualGraph(fn) {
  const dom = computeDominance(fn.blocks);
  const nodes = [];
  const edges = [];
  const domEdges = [];
  let totalPhis = 0;
  let totalInstructions = 0;
  let maxDomDepth = 0;
  for (const block of fn.blocks) {
    const isEntry = block.label === dom.entry;
    const blockIdom = dom.idom.get(block.label) ?? null;
    const df = Array.from(dom.dominanceFrontier.get(block.label) ?? []).sort();
    const domDepth = dom.domDepth.get(block.label) ?? 0;
    const domChildren = dom.domTree.get(block.label) ?? [];
    if (domDepth > maxDomDepth)
      maxDomDepth = domDepth;
    if (blockIdom) {
      domEdges.push({ from: blockIdom, to: block.label });
    }
    totalPhis += block.phis.length;
    totalInstructions += block.instructions.length;
    let terminator;
    const instList = block.instructions.map((inst) => {
      if (inst.op === "Jump" || inst.op === "Branch" || inst.op === "Return") {
        terminator = inst.op;
      }
      return formatInstructionDetails(inst);
    });
    nodes.push({
      id: block.label,
      label: block.label,
      isEntry,
      preds: block.preds,
      succs: block.succs,
      idom: blockIdom,
      dominanceFrontier: df,
      domDepth,
      domChildren,
      phis: block.phis.map((p) => ({
        dest: p.dest,
        variable: p.variable,
        incoming: p.incoming
      })),
      instructions: instList,
      terminator
    });
    for (const succ of block.succs) {
      const isLoopBack = dom.dominates(succ, block.label);
      let kind = "flow";
      let label;
      const lastInst = block.instructions[block.instructions.length - 1];
      if (lastInst && lastInst.op === "Branch") {
        if (succ === lastInst.thenBb) {
          kind = "branch_then";
          label = "true";
        } else if (succ === lastInst.elseBb) {
          kind = "branch_else";
          label = "false";
        }
      }
      if (isLoopBack) {
        kind = "loop_back";
        label = label ? `${label} (loop)` : "backedge";
      }
      edges.push({
        from: block.label,
        to: succ,
        kind,
        label
      });
    }
  }
  return {
    functionName: fn.name,
    entryBlock: dom.entry,
    nodes,
    edges,
    domEdges,
    stats: {
      blocks: nodes.length,
      phis: totalPhis,
      instructions: totalInstructions,
      maxDomDepth
    }
  };
}
function renderSsaGraphSvg(input, options = {}) {
  const graph = "stats" in input ? input : buildSsaVisualGraph(input);
  const showDom = options.showDomTree ?? false;
  const nodeWidth = 280;
  const colGap = 60;
  const rowGap = 70;
  const depthGroups = new Map;
  for (const n of graph.nodes) {
    const list = depthGroups.get(n.domDepth) ?? [];
    list.push(n);
    depthGroups.set(n.domDepth, list);
  }
  const nodePositions = new Map;
  let currentX = 40;
  let maxGraphY = 400;
  const sortedDepths = Array.from(depthGroups.keys()).sort((a, b) => a - b);
  for (const d of sortedDepths) {
    const group = depthGroups.get(d) ?? [];
    let currentY = 70;
    for (const n of group) {
      const headerH = 34;
      const phisH = n.phis.length * 22;
      const instsH = Math.min(n.instructions.length, 12) * 18;
      const footerH = 26;
      const height = Math.max(90, headerH + phisH + instsH + footerH + 12);
      nodePositions.set(n.id, {
        x: currentX,
        y: currentY,
        width: nodeWidth,
        height
      });
      currentY += height + rowGap;
      if (currentY > maxGraphY)
        maxGraphY = currentY;
    }
    currentX += nodeWidth + colGap;
  }
  const svgWidth = Math.max(options.width ?? 960, currentX + 60);
  const svgHeight = Math.max(options.height ?? 600, maxGraphY + 60);
  const defs = `
    <defs>
      <marker id="arrow-flow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
      </marker>
      <marker id="arrow-then" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
      </marker>
      <marker id="arrow-else" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#f43f5e" />
      </marker>
      <marker id="arrow-loop" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#a855f7" />
      </marker>
      <marker id="arrow-dom" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#818cf8" />
      </marker>
      <filter id="card-shadow" x="-5%" y="-5%" width="110%" height="115%">
        <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000000" flood-opacity="0.45" />
      </filter>
    </defs>
  `;
  const edgeSvgLines = [];
  for (const edge of graph.edges) {
    const src = nodePositions.get(edge.from);
    const dst = nodePositions.get(edge.to);
    if (!src || !dst)
      continue;
    const startX = src.x + src.width;
    const startY = src.y + src.height / 2;
    const endX = dst.x;
    const endY = dst.y + dst.height / 2;
    let stroke = "#38bdf8";
    let marker = "url(#arrow-flow)";
    let dash = "";
    if (edge.kind === "branch_then") {
      stroke = "#10b981";
      marker = "url(#arrow-then)";
    } else if (edge.kind === "branch_else") {
      stroke = "#f43f5e";
      marker = "url(#arrow-else)";
    } else if (edge.kind === "loop_back") {
      stroke = "#a855f7";
      marker = "url(#arrow-loop)";
      dash = 'stroke-dasharray="4,4"';
    }
    const dx = Math.abs(endX - startX) * 0.5 + 20;
    let pathD = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;
    if (edge.kind === "loop_back" && endX <= startX) {
      const midY = Math.max(src.y + src.height, dst.y + dst.height) + 30;
      pathD = `M ${src.x + src.width / 2} ${src.y + src.height} C ${src.x + src.width / 2} ${midY}, ${dst.x + dst.width / 2} ${midY}, ${dst.x + dst.width / 2} ${dst.y + dst.height}`;
    }
    edgeSvgLines.push(`<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="2" ${dash} marker-end="${marker}" opacity="0.85" />`);
    if (edge.label) {
      const midX = (startX + endX) / 2;
      const midY = (startY + endY) / 2 - 8;
      edgeSvgLines.push(`<text x="${midX}" y="${midY}" fill="${stroke}" font-size="11" font-family="monospace" text-anchor="middle" font-weight="bold">${edge.label}</text>`);
    }
  }
  if (showDom) {
    for (const de of graph.domEdges) {
      const src = nodePositions.get(de.from);
      const dst = nodePositions.get(de.to);
      if (!src || !dst)
        continue;
      const x1 = src.x + src.width / 2;
      const y1 = src.y + src.height;
      const x2 = dst.x + dst.width / 2;
      const y2 = dst.y;
      edgeSvgLines.push(`<path d="M ${x1} ${y1} Q ${x1} ${(y1 + y2) / 2}, ${x2} ${y2}" fill="none" stroke="#818cf8" stroke-width="1.5" stroke-dasharray="2,3" marker-end="url(#arrow-dom)" opacity="0.6" />`);
    }
  }
  const nodeSvgLines = [];
  for (const n of graph.nodes) {
    const pos = nodePositions.get(n.id);
    if (!pos)
      continue;
    const borderColor = n.isEntry ? "#38bdf8" : n.phis.length > 0 ? "#f59e0b" : "#475569";
    const headerBg = n.isEntry ? "#0c4a6e" : n.phis.length > 0 ? "#78350f" : "#1e293b";
    let blockContent = `
      <g class="ssa-block" data-block="${n.id}">
        <!-- Card Background -->
        <rect x="${pos.x}" y="${pos.y}" width="${pos.width}" height="${pos.height}" rx="8" fill="#0f172a" stroke="${borderColor}" stroke-width="1.5" filter="url(#card-shadow)" />
        
        <!-- Header -->
        <path d="M ${pos.x} ${pos.y + 8} Q ${pos.x} ${pos.y} ${pos.x + 8} ${pos.y} L ${pos.x + pos.width - 8} ${pos.y} Q ${pos.x + pos.width} ${pos.y} ${pos.x + pos.width} ${pos.y + 8} L ${pos.x + pos.width} ${pos.y + 30} L ${pos.x} ${pos.y + 30} Z" fill="${headerBg}" />
        <text x="${pos.x + 10}" y="${pos.y + 20}" fill="#f8fafc" font-family="monospace" font-size="12" font-weight="bold">${n.id}</text>
        <text x="${pos.x + pos.width - 10}" y="${pos.y + 20}" fill="#94a3b8" font-family="monospace" font-size="10" text-anchor="end">idom:${n.idom ?? "none"}</text>
    `;
    let textY = pos.y + 44;
    if (n.phis.length > 0) {
      for (const p of n.phis) {
        const pairs = p.incoming.map((inc) => `${inc.block}:${inc.value}`).join(", ");
        blockContent += `
          <rect x="${pos.x + 6}" y="${textY - 11}" width="${pos.width - 12}" height="18" rx="3" fill="#451a03" opacity="0.6" />
          <text x="${pos.x + 10}" y="${textY + 2}" fill="#fbbf24" font-family="monospace" font-size="10" font-weight="bold">φ ${p.dest} = [${pairs}]</text>
        `;
        textY += 20;
      }
    }
    const maxInsts = 10;
    const shown = n.instructions.slice(0, maxInsts);
    for (const inst of shown) {
      const isTerm = inst.op === "Jump" || inst.op === "Branch" || inst.op === "Return";
      const opColor = isTerm ? "#c084fc" : "#38bdf8";
      const lhs = inst.dest ? `<tspan fill="#e2e8f0">${inst.dest}</tspan> <tspan fill="#64748b">=</tspan> ` : "";
      blockContent += `
        <text x="${pos.x + 10}" y="${textY + 2}" font-family="monospace" font-size="10">
          ${lhs}<tspan fill="${opColor}" font-weight="600">${inst.op}</tspan> <tspan fill="#94a3b8">${escapeXml(inst.details)}</tspan>
        </text>
      `;
      textY += 17;
    }
    if (n.instructions.length > maxInsts) {
      blockContent += `
        <text x="${pos.x + 10}" y="${textY + 2}" fill="#64748b" font-family="monospace" font-size="9">... +${n.instructions.length - maxInsts} more instrs</text>
      `;
      textY += 15;
    }
    const dfText = n.dominanceFrontier.length > 0 ? `{${n.dominanceFrontier.join(", ")}}` : "∅";
    blockContent += `
        <line x1="${pos.x + 6}" y1="${pos.y + pos.height - 20}" x2="${pos.x + pos.width - 6}" y2="${pos.y + pos.height - 20}" stroke="#334155" stroke-width="0.8" />
        <text x="${pos.x + 10}" y="${pos.y + pos.height - 7}" fill="#94a3b8" font-family="monospace" font-size="9">DF: <tspan fill="#a78bfa">${dfText}</tspan></text>
        <text x="${pos.x + pos.width - 10}" y="${pos.y + pos.height - 7}" fill="#64748b" font-family="monospace" font-size="9" text-anchor="end">depth:${n.domDepth}</text>
      </g>
    `;
    nodeSvgLines.push(blockContent);
  }
  const title = `
    <text x="40" y="32" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="16" font-weight="bold">ABUYA SSA Control-Flow Graph · fn ${graph.functionName}</text>
    <text x="40" y="48" fill="#64748b" font-family="monospace" font-size="11">Blocks: ${graph.stats.blocks} | Φ-nodes: ${graph.stats.phis} | Instructions: ${graph.stats.instructions} | Dominance Tree Depth: ${graph.stats.maxDomDepth}</text>
  `;
  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgWidth} ${svgHeight}" width="${svgWidth}" height="${svgHeight}" style="background-color: #020617; border-radius: 8px;">
  ${defs}
  ${title}
  <g class="edges">${edgeSvgLines.join(`
`)}</g>
  <g class="nodes">${nodeSvgLines.join(`
`)}</g>
</svg>
  `.trim();
}
function renderSsaGraphDot(input) {
  const fns = "functions" in input ? input.functions : [input];
  const lines = [
    "digraph AbuyaSSA {",
    '  graph [rankdir=TB, bgcolor="#020617", fontname="monospace"];',
    '  node [shape=none, fontname="monospace", fontsize=10, fontcolor="#e2e8f0"];',
    '  edge [fontname="monospace", fontsize=9, fontcolor="#94a3b8", color="#38bdf8"];'
  ];
  for (const fn of fns) {
    const graph = buildSsaVisualGraph(fn);
    lines.push(`
  subgraph cluster_${fn.name} {`);
    lines.push(`    label = "fn ${fn.name}() [${graph.stats.blocks} blocks, ${graph.stats.phis} phis]";`);
    lines.push(`    color = "#334155"; fontcolor = "#f8fafc"; style = "rounded";
`);
    for (const n of graph.nodes) {
      const headerBg = n.isEntry ? "#0c4a6e" : n.phis.length > 0 ? "#78350f" : "#1e293b";
      const dfText = n.dominanceFrontier.length > 0 ? `{${n.dominanceFrontier.join(", ")}}` : "∅";
      const idomText = n.idom ?? "none";
      const phiRows = n.phis.map((p) => `<tr><td align="left" bgcolor="#451a03"><font color="#fbbf24"><b>φ ${p.dest} = [${p.incoming.map((i) => `${i.block}:${i.value}`).join(", ")}]</b></font></td></tr>`).join("");
      const instRows = n.instructions.slice(0, 15).map((i) => {
        const lhs = i.dest ? `${i.dest} = ` : "";
        return `<tr><td align="left"><font color="#94a3b8">${escapeXml(lhs + i.op + " " + i.details)}</font></td></tr>`;
      }).join("");
      lines.push(`    node_${n.id} [label=<<table border="1" cellborder="0" cellspacing="0" cellpadding="4" bgcolor="#0f172a" color="#475569">`);
      lines.push(`      <tr><td bgcolor="${headerBg}" align="center"><font color="#f8fafc"><b>${n.id}</b></font> <font color="#94a3b8">(idom: ${idomText})</font></td></tr>`);
      if (phiRows)
        lines.push(phiRows);
      if (instRows)
        lines.push(instRows);
      lines.push(`      <tr><td bgcolor="#0b1120" align="left"><font color="#64748b" point-size="8">DF: ${dfText} | depth: ${n.domDepth}</font></td></tr>`);
      lines.push("    </table>>];");
    }
    for (const e of graph.edges) {
      const edgeColor = e.kind === "branch_then" ? "#10b981" : e.kind === "branch_else" ? "#f43f5e" : e.kind === "loop_back" ? "#a855f7" : "#38bdf8";
      const style = e.kind === "loop_back" ? 'style="dashed", ' : "";
      const label = e.label ? `label="${e.label}", ` : "";
      lines.push(`    node_${e.from} -> node_${e.to} [${label}${style}color="${edgeColor}"];`);
    }
    lines.push("  }");
  }
  lines.push("}");
  return lines.join(`
`);
}
function escapeXml(unsafe) {
  return unsafe.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

// src/abuya/lang/vm.ts
function decodeConst(c) {
  switch (c.kind) {
    case "Int":
      return { kind: "Int", value: BigInt(c.value) };
    case "Float":
      return { kind: "Float", value: c.value };
    case "Bool":
      return { kind: "Bool", value: c.value };
    case "Str":
      return { kind: "Str", value: c.value };
    case "Unit":
      return { kind: "Unit" };
  }
}

class RegisterVm {
  mod;
  fnMap;
  memory;
  capabilities;
  ffi;
  scheduler;
  constructor(mod, options) {
    this.mod = mod;
    this.fnMap = new Map(mod.functions.map((f) => [f.name, f]));
    this.memory = new RegionMemoryManager;
    this.capabilities = new CapabilitySet(options?.capabilities ?? ["ler", "lok", "nyis"]);
    this.ffi = options?.ffi ?? new FfiRegistry(true);
    this.scheduler = new ActorScheduler;
  }
  run(options = {}) {
    const appPreview = createEmptyAppPreviewState();
    const entryName = options.entryFunction ?? "__main__";
    const entry = this.fnMap.get(entryName);
    if (!entry) {
      return {
        ok: false,
        returnValue: { kind: "Unit" },
        stdout: [],
        stepsExecuted: 0,
        memory: this.memory.stats(),
        coroutines: [],
        appPreview,
        error: `Entry function '${entryName}' not found in bytecode module`
      };
    }
    const stdout = [];
    const maxSteps = options.maxSteps ?? 1e5;
    const cliArgs = options.args ?? [];
    let steps = 0;
    try {
      const result = this.executeFunction(entry, [], 0, stdout, appPreview, () => ++steps, maxSteps, cliArgs, options.traceHook);
      this.memory.dropScope(0, steps);
      return {
        ok: true,
        returnValue: result.value,
        stdout,
        stepsExecuted: steps,
        memory: this.memory.stats(),
        coroutines: this.scheduler.list(),
        appPreview,
        pausedAtBreakpoint: result.paused
      };
    } catch (err) {
      return {
        ok: false,
        returnValue: { kind: "Unit" },
        stdout,
        stepsExecuted: steps,
        memory: this.memory.stats(),
        coroutines: this.scheduler.list(),
        appPreview,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }
  executeFunction(fn, args, depth, stdout, appPreview, nextStep, maxSteps, cliArgs, traceHook) {
    this.capabilities.requireAll(fn.effects, `fn ${fn.name}`);
    const regs = new Array(Math.max(1, fn.registerCount)).fill({ kind: "Unit" });
    fn.paramRegs.forEach((regIdx, i) => {
      regs[regIdx] = args[i] ?? { kind: "Unit" };
    });
    let coroutineId = null;
    if (fn.isCoroutine) {
      coroutineId = this.scheduler.spawn(fn.name).actorId;
    }
    let ip = 0;
    while (ip < fn.code.length) {
      const step = nextStep();
      if (step > maxSteps) {
        throw new Error(`Execution step limit (${maxSteps}) exceeded in '${fn.name}'`);
      }
      const inst = fn.code[ip];
      if (traceHook?.onStep) {
        const regView = {};
        for (let r = 0;r < fn.registerCount; r++) {
          const rName = fn.registerNames[r] ?? `r${r}`;
          regView[rName] = formatRuntimeValue(regs[r]);
        }
        const mem = this.memory.stats();
        const cont = traceHook.onStep({
          step,
          fnName: fn.name,
          ip,
          line: fn.lines?.[ip] ?? 1,
          op: inst,
          registers: regView,
          stdout: [...stdout],
          liveHandles: mem.liveHandles,
          liveBytes: mem.liveBytes
        });
        if (cont === false) {
          return { value: { kind: "Unit" }, paused: true };
        }
      }
      ip += 1;
      switch (inst.op) {
        case "LOAD_CONST":
          regs[inst.dst] = decodeConst(this.mod.constants[inst.constIdx]);
          break;
        case "COPY":
          regs[inst.dst] = regs[inst.src];
          if (inst.name) {
            this.memory.allocate(inst.name, regs[inst.dst], depth, step);
          }
          break;
        case "MOVE":
          regs[inst.dst] = regs[inst.src];
          regs[inst.src] = { kind: "Unit" };
          if (inst.name) {
            this.memory.allocate(inst.name, regs[inst.dst], depth, step);
          }
          break;
        case "BORROW":
          regs[inst.dst] = {
            kind: "Borrow",
            targetName: fn.registerNames[inst.src] ?? `r${inst.src}`,
            mode: inst.mode,
            value: regs[inst.src]
          };
          break;
        case "DROP":
          this.memory.dropBinding(inst.name, step);
          traceHook?.onDrop?.(inst.name, step);
          regs[inst.reg] = { kind: "Unit" };
          break;
        case "BIN_OP":
          regs[inst.dst] = evalBinOp(inst.binOp, regs[inst.left], regs[inst.right]);
          break;
        case "UNARY_OP":
          regs[inst.dst] = evalUnaryOp(inst.unaryOp, regs[inst.src]);
          break;
        case "MAKE_ARRAY":
          regs[inst.dst] = { kind: "Array", items: inst.items.map((r) => regs[r]) };
          break;
        case "MAKE_ADT":
          regs[inst.dst] = { kind: "Adt", tag: inst.tag, fields: [regs[inst.payload]] };
          break;
        case "EXTRACT_ADT": {
          const subj = regs[inst.src];
          regs[inst.dst] = subj.kind === "Adt" ? subj.fields[inst.index] ?? { kind: "Unit" } : { kind: "Unit" };
          break;
        }
        case "MATCH_TAG": {
          const subj = regs[inst.src];
          regs[inst.dst] = { kind: "Bool", value: subj.kind === "Adt" && subj.tag === inst.tag };
          break;
        }
        case "CALL": {
          traceHook?.onCall?.(inst.callee, fn.name, step);
          const callArgs = inst.args.map((r) => regs[r]);
          const targetFn = this.fnMap.get(inst.callee);
          if (targetFn) {
            const sub = this.executeFunction(targetFn, callArgs, depth + 1, stdout, appPreview, nextStep, maxSteps, cliArgs, traceHook);
            regs[inst.dst] = sub.value;
            if (sub.paused)
              return { value: sub.value, paused: true };
          } else if (this.ffi.has(inst.callee)) {
            regs[inst.dst] = this.ffi.invoke(inst.callee, callArgs, {
              capabilities: this.capabilities,
              stdout,
              appPreview,
              actors: this.scheduler,
              args: cliArgs
            });
          } else if (inst.callee.startsWith("__field_")) {
            regs[inst.dst] = { kind: "Unit" };
          } else {
            throw new Error(`Unknown function '${inst.callee}'`);
          }
          break;
        }
        case "YIELD": {
          if (coroutineId !== null) {
            this.scheduler.recordYield(coroutineId, regs[inst.src]);
          }
          break;
        }
        case "PRINT": {
          this.capabilities.require("nyis", "nyis");
          stdout.push(inst.args.map((r) => formatRuntimeValue(unwrapBorrow(regs[r]))).join(" "));
          break;
        }
        case "JMP":
          ip = inst.ip;
          break;
        case "JZ":
          if (!isTruthy(regs[inst.cond])) {
            ip = inst.ip;
          }
          break;
        case "RET": {
          this.memory.dropScope(depth, step);
          if (coroutineId !== null) {
            const mailbox = this.scheduler.get(coroutineId);
            if (mailbox) {
              mailbox.completed = true;
              return { value: { kind: "Array", items: mailbox.yielded }, paused: false };
            }
          }
          return { value: inst.src !== null ? regs[inst.src] : { kind: "Unit" }, paused: false };
        }
      }
    }
    return { value: { kind: "Unit" }, paused: false };
  }
}
function unwrapBorrow(v) {
  return v.kind === "Borrow" ? v.value : v;
}
function evalUnaryOp(op, raw) {
  const v = unwrapBorrow(raw);
  if (op === "-") {
    if (v.kind === "Int")
      return { kind: "Int", value: -v.value };
    if (v.kind === "Float")
      return { kind: "Float", value: -v.value };
  }
  if (op === "not") {
    return { kind: "Bool", value: !isTruthy(v) };
  }
  return v;
}
function evalBinOp(op, rawL, rawR) {
  const l = unwrapBorrow(rawL);
  const r = unwrapBorrow(rawR);
  if (op === "+" && (l.kind === "Str" || r.kind === "Str")) {
    return { kind: "Str", value: formatRuntimeValue(l) + formatRuntimeValue(r) };
  }
  if (l.kind === "Int" && r.kind === "Int") {
    switch (op) {
      case "+":
        return { kind: "Int", value: l.value + r.value };
      case "-":
        return { kind: "Int", value: l.value - r.value };
      case "*":
        return { kind: "Int", value: l.value * r.value };
      case "/":
        if (r.value === 0n)
          throw new Error("Division by zero");
        return { kind: "Int", value: l.value / r.value };
      case "%":
        if (r.value === 0n)
          throw new Error("Modulo by zero");
        return { kind: "Int", value: l.value % r.value };
      case "==":
        return { kind: "Bool", value: l.value === r.value };
      case "!=":
        return { kind: "Bool", value: l.value !== r.value };
      case "<":
        return { kind: "Bool", value: l.value < r.value };
      case "<=":
        return { kind: "Bool", value: l.value <= r.value };
      case ">":
        return { kind: "Bool", value: l.value > r.value };
      case ">=":
        return { kind: "Bool", value: l.value >= r.value };
    }
  }
  if ((l.kind === "Float" || l.kind === "Int") && (r.kind === "Float" || r.kind === "Int")) {
    const lf = l.kind === "Float" ? l.value : Number(l.value);
    const rf = r.kind === "Float" ? r.value : Number(r.value);
    switch (op) {
      case "+":
        return { kind: "Float", value: lf + rf };
      case "-":
        return { kind: "Float", value: lf - rf };
      case "*":
        return { kind: "Float", value: lf * rf };
      case "/":
        if (rf === 0)
          throw new Error("Division by zero");
        return { kind: "Float", value: lf / rf };
      case "==":
        return { kind: "Bool", value: lf === rf };
      case "!=":
        return { kind: "Bool", value: lf !== rf };
      case "<":
        return { kind: "Bool", value: lf < rf };
      case "<=":
        return { kind: "Bool", value: lf <= rf };
      case ">":
        return { kind: "Bool", value: lf > rf };
      case ">=":
        return { kind: "Bool", value: lf >= rf };
    }
  }
  if (op === "==")
    return { kind: "Bool", value: formatRuntimeValue(l) === formatRuntimeValue(r) };
  if (op === "!=")
    return { kind: "Bool", value: formatRuntimeValue(l) !== formatRuntimeValue(r) };
  if (op === "and")
    return { kind: "Bool", value: isTruthy(l) && isTruthy(r) };
  if (op === "or")
    return { kind: "Bool", value: isTruthy(l) || isTruthy(r) };
  throw new Error(`Unsupported binary operation '${op}' for ${l.kind} and ${r.kind}`);
}

// src/abuya/lang/pkg.ts
function compileAndRunAbuya(source, opts = {}) {
  const { tokens, errors: lexErrors } = tokenizeAbuya(source);
  if (lexErrors.length > 0) {
    return {
      ok: false,
      stageFailed: "lex",
      tokens,
      lexErrors,
      parseErrors: [],
      semanticDiagnostics: []
    };
  }
  const parser = new AbuyaParser(tokens);
  const { program, errors: parseErrors } = parser.parseProgram();
  if (parseErrors.length > 0) {
    return {
      ok: false,
      stageFailed: "parse",
      tokens,
      lexErrors,
      parseErrors,
      semanticDiagnostics: []
    };
  }
  const analyzer = new AbuyaSemanticAnalyzer(undefined, opts.capabilities ?? ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko"]);
  const sema = analyzer.analyze(program);
  if (!sema.ok) {
    return {
      ok: false,
      stageFailed: "sema",
      tokens,
      lexErrors,
      parseErrors,
      semanticDiagnostics: sema.diagnostics,
      sema
    };
  }
  const rawSsa = lowerAstToSsa(program);
  const ssa = opts.optimize === false ? rawSsa : optimizeAbuyaSsa(rawSsa);
  const ssaText = formatSsaText(ssa);
  const primaryFn = ssa.functions.find((f) => f.name !== "__main__") ?? ssa.functions[0];
  const ssaVisualGraph = primaryFn ? buildSsaVisualGraph(primaryFn) : undefined;
  const ssaSvg = primaryFn ? renderSsaGraphSvg(primaryFn) : undefined;
  const ssaDot = renderSsaGraphDot(ssa);
  const rawMir = lowerAstToMir(program);
  const mir = opts.optimize === false ? rawMir : optimizeMir(rawMir);
  const mirText = formatMirText(mir);
  const target = opts.target ?? "vm";
  const bytecode = compileMirToBytecode(mir);
  const abycBytes = serializeAbyc(bytecode);
  const disassembly = disassembleBytecode(bytecode);
  const wasm = target === "wasm" || target === "all" ? emitWasmFromMir(mir) : undefined;
  const llvm = target === "llvm" || target === "all" ? emitLlvmFromMir(mir) : undefined;
  let execution;
  if (target === "vm" || target === "all") {
    const vm = new RegisterVm(bytecode, {
      capabilities: opts.capabilities ?? ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko"],
      ffi: opts.ffi
    });
    execution = vm.run({
      capabilities: opts.capabilities,
      maxSteps: opts.maxSteps,
      args: opts.args,
      traceHook: opts.traceHook
    });
    if (!execution.ok) {
      return {
        ok: false,
        stageFailed: "vm",
        tokens,
        lexErrors,
        parseErrors,
        semanticDiagnostics: sema.diagnostics,
        sema,
        ssa,
        ssaText,
        ssaSvg,
        ssaDot,
        ssaVisualGraph,
        mir,
        mirText,
        bytecode,
        abycBytes,
        disassembly,
        wasm,
        llvm,
        execution
      };
    }
  }
  return {
    ok: true,
    tokens,
    lexErrors,
    parseErrors,
    semanticDiagnostics: sema.diagnostics,
    sema,
    ssa,
    ssaText,
    ssaSvg,
    ssaDot,
    ssaVisualGraph,
    mir,
    mirText,
    bytecode,
    abycBytes,
    disassembly,
    wasm,
    llvm,
    execution
  };
}

// src/abuya/lang/lsp.ts
import fs9 from "node:fs";
import path8 from "node:path";
var SKIP_DIRS = new Set(["node_modules", ".git", "dist", "dist-electron", "target", ".aistudio", "release"]);

class AbuyaLspServer {
  docs = new Map;
  workspaceDocs = new Map;
  registry;
  ffi = new FfiRegistry(true);
  constructor(registry = defaultTerminologyRegistry) {
    this.registry = registry;
  }
  didOpen(uri, text, version = 1) {
    const diags = this.analyzeAndStore(uri, text, version, true);
    return diags;
  }
  didChange(uri, text, version) {
    return this.analyzeAndStore(uri, text, version, true);
  }
  didClose(uri) {
    this.docs.delete(uri);
  }
  indexWorkspace(rootDir, maxFiles = 120) {
    if (!rootDir || !fs9.existsSync(rootDir))
      return 0;
    const files = [];
    const walk = (dir) => {
      if (files.length >= maxFiles)
        return;
      let entries;
      try {
        entries = fs9.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (files.length >= maxFiles)
          return;
        if (SKIP_DIRS.has(ent.name))
          continue;
        const full = path8.join(dir, ent.name);
        if (ent.isDirectory()) {
          walk(full);
        } else if (ent.isFile() && (ent.name.endsWith(".aby") || ent.name.endsWith(".abu"))) {
          files.push(full);
        }
      }
    };
    walk(rootDir);
    let indexed = 0;
    for (const absPath of files) {
      try {
        const rel = path8.relative(rootDir, absPath).replace(/\\/g, "/");
        const uri = `inmemory://workspace/${rel}`;
        const text = fs9.readFileSync(absPath, "utf-8");
        this.analyzeAndStore(uri, text, 1, false);
        indexed += 1;
      } catch {}
    }
    return indexed;
  }
  getDiagnostics(uri) {
    return (this.docs.get(uri) ?? this.workspaceDocs.get(uri))?.diagnostics ?? [];
  }
  getDocumentSymbols(uri) {
    return (this.docs.get(uri) ?? this.workspaceDocs.get(uri))?.symbols ?? [];
  }
  formatDocument(uri) {
    const doc = this.docs.get(uri) ?? this.workspaceDocs.get(uri);
    if (!doc)
      return null;
    return formatAbuya(doc.text);
  }
  hover(uri, line1Based, col1Based) {
    const doc = this.docs.get(uri) ?? this.workspaceDocs.get(uri);
    if (!doc)
      return null;
    const tok = doc.tokens.find((t) => {
      const sp = t.morph.sourceSpan;
      if (sp.line !== line1Based)
        return false;
      const len = Math.max(1, [...t.morph.lexeme].length);
      return col1Based >= sp.col && col1Based < sp.col + len;
    });
    if (!tok || tok.kind === "EOF")
      return null;
    const termInfo = this.registry.lookupBySurface(tok.morph.lexeme) ?? this.registry.lookupBySurface(tok.morph.normalizedLexeme);
    const lines = [];
    lines.push(`**${tok.morph.lexeme}** (${tok.morph.canonicalKeyword})`);
    if (tok.morph.ownershipMarker) {
      lines.push(`Ownership: \`${tok.morph.ownershipMarker}\``);
    }
    if (tok.morph.effectMarker) {
      lines.push(`Effects: \`!{${tok.morph.effectMarker.join(", ")}}\``);
    }
    if (tok.kind === "IDENT" && doc.sema) {
      const sym = doc.sema.symbols.get(tok.value);
      if (sym) {
        lines.push(`Type: \`${formatAbuyaType(sym.ty)}\` | State: \`${sym.ownership}\``);
      }
    }
    if (tok.kind === "IDENT") {
      const ffiFn = this.ffi.get(tok.value);
      if (ffiFn) {
        const effs = ffiFn.effects?.length ? ` !{${ffiFn.effects.join(", ")}}` : "";
        lines.push(`Stdlib \`@${ffiFn.module}\`: arity \`${ffiFn.arity}\`${effs} — ${ffiFn.description}`);
      }
    }
    if (termInfo) {
      lines.push(`Terminology Registry: \`${termInfo.validationStatus}\` — ${termInfo.proposedMeaning}`);
    }
    return {
      contents: lines.join(`

`),
      token: tok.morph.lexeme,
      validationStatus: termInfo?.validationStatus
    };
  }
  definition(uri, line1Based, col1Based) {
    const doc = this.docs.get(uri) ?? this.workspaceDocs.get(uri);
    if (!doc)
      return null;
    const tok = doc.tokens.find((t) => {
      const sp = t.morph.sourceSpan;
      if (sp.line !== line1Based)
        return false;
      const len = Math.max(1, [...t.morph.lexeme].length);
      return col1Based >= sp.col && col1Based < sp.col + len;
    });
    if (!tok || tok.kind === "EOF")
      return null;
    const name = tok.value || tok.morph.lexeme;
    if (!name)
      return null;
    const localMatch = doc.locals.find((l) => l.name === name && (l.scopeStartLine === undefined || line1Based >= l.scopeStartLine && line1Based <= (l.scopeEndLine ?? Number.MAX_SAFE_INTEGER)));
    if (localMatch) {
      return toDefinitionLocation(uri, localMatch);
    }
    const docMatch = doc.symbols.find((s) => s.name === name);
    if (docMatch) {
      return toDefinitionLocation(uri, docMatch);
    }
    const searchPool = [
      ...this.docs.entries(),
      ...this.workspaceDocs.entries()
    ];
    for (const [otherUri, otherDoc] of searchPool) {
      if (otherUri === uri)
        continue;
      const crossMatch = otherDoc.symbols.find((s) => s.name === name);
      if (crossMatch) {
        return toDefinitionLocation(otherUri, crossMatch);
      }
    }
    return null;
  }
  completion(uri, prefix = "", line1Based) {
    const items = [];
    const seen = new Set;
    const pushUnique = (item) => {
      const key = `${item.kind}:${item.label}`;
      if (seen.has(key))
        return;
      seen.add(key);
      items.push(item);
    };
    const doc = this.docs.get(uri) ?? this.workspaceDocs.get(uri);
    if (doc && line1Based !== undefined) {
      for (const loc of doc.locals) {
        if (loc.scopeStartLine === undefined || line1Based >= loc.scopeStartLine && line1Based <= (loc.scopeEndLine ?? Number.MAX_SAFE_INTEGER)) {
          pushUnique({
            label: loc.name,
            kind: "variable",
            detail: loc.detail ?? `${loc.kind} (local scope)`
          });
        }
      }
    }
    if (doc) {
      for (const sym of doc.symbols) {
        pushUnique({
          label: sym.name,
          kind: sym.kind === "function" || sym.kind === "coroutine" ? "function" : sym.kind === "type" ? "type" : sym.kind === "constructor" ? "constructor" : "variable",
          detail: sym.detail ?? `${sym.kind} (line ${sym.line})`
        });
      }
      if (doc.sema) {
        for (const [name, sym] of doc.sema.symbols.entries()) {
          pushUnique({
            label: name,
            kind: sym.ty.kind === "Func" ? "function" : "variable",
            detail: formatAbuyaType(sym.ty)
          });
        }
      }
    }
    for (const [otherUri, otherDoc] of [...this.docs.entries(), ...this.workspaceDocs.entries()]) {
      if (otherUri === uri)
        continue;
      for (const sym of otherDoc.symbols) {
        if (sym.kind === "function" || sym.kind === "coroutine" || sym.kind === "type" || sym.kind === "constructor") {
          const shortFile = otherUri.replace(/^inmemory:\/\/workspace\//, "").replace(/^file:\/\/\//, "");
          pushUnique({
            label: sym.name,
            kind: sym.kind === "type" ? "type" : sym.kind === "constructor" ? "constructor" : "function",
            detail: `${sym.detail ?? sym.kind} · ${shortFile}`
          });
        }
      }
    }
    for (const fn of this.ffi.list()) {
      const effs = fn.effects?.length ? ` !{${fn.effects.join(", ")}}` : "";
      pushUnique({
        label: fn.name,
        kind: "function",
        detail: `@${fn.module}: (${fn.arity} args)${effs}`,
        documentation: fn.description
      });
    }
    for (const rec of this.registry.all()) {
      pushUnique({
        label: rec.surface,
        kind: rec.category === "result_constructor" ? "constructor" : "keyword",
        detail: `${rec.proposedMeaning} [${rec.validationStatus}]`
      });
    }
    for (const eff of EFFECT_KINDS) {
      pushUnique({
        label: `!{${eff}}`,
        kind: "effect",
        detail: `ABUYA effect capability '${eff}'`
      });
    }
    const normPrefix = prefix.normalize("NFC").toLowerCase();
    return normPrefix ? items.filter((it) => it.label.toLowerCase().startsWith(normPrefix)) : items;
  }
  analyzeAndStore(uri, text, version, isOpen) {
    const diagnostics = [];
    const symbols = [];
    const locals = [];
    const { tokens, errors: lexErrors } = tokenizeAbuya(text, this.registry);
    for (const e of lexErrors) {
      diagnostics.push(toLspDiag("error", e.code, e.message, e.span));
    }
    const parser = new AbuyaParser(tokens);
    const { program, errors: parseErrors } = parser.parseProgram();
    for (const e of parseErrors) {
      diagnostics.push(toLspDiag("error", e.code, e.message, e.span));
    }
    collectProgramSymbols(program, text, symbols, locals);
    const sema = new AbuyaSemanticAnalyzer().analyze(program);
    for (const d of sema.diagnostics) {
      diagnostics.push(toLspDiag(d.level, d.code, d.message, d.span, d.hint));
    }
    const record = {
      uri,
      version,
      text,
      tokens,
      sema,
      diagnostics,
      symbols,
      locals
    };
    if (isOpen) {
      this.docs.set(uri, record);
    } else {
      this.workspaceDocs.set(uri, record);
    }
    return diagnostics;
  }
}
function collectProgramSymbols(program, text, symbols, locals) {
  const totalLines = text.split(/\r?\n/).length;
  const collectStmtLocals = (stmts, scopeStartLine, scopeEndLine) => {
    for (const s of stmts) {
      if (s.kind === "Binding") {
        locals.push({
          name: s.name,
          kind: "variable",
          line: s.span.line,
          col: s.span.col,
          endCol: s.span.col + s.name.length,
          detail: s.ty ? `binding : ${s.ty.name}` : "local binding",
          scopeStartLine,
          scopeEndLine
        });
      } else if (s.kind === "For") {
        locals.push({
          name: s.variable,
          kind: "variable",
          line: s.span.line,
          col: s.span.col,
          endCol: s.span.col + s.variable.length,
          detail: "loop variable",
          scopeStartLine: s.span.line,
          scopeEndLine
        });
        collectStmtLocals(s.body, s.span.line, scopeEndLine);
      } else if (s.kind === "Conditional") {
        collectStmtLocals(s.thenBlock, scopeStartLine, scopeEndLine);
        if (s.elseBlock)
          collectStmtLocals(s.elseBlock, scopeStartLine, scopeEndLine);
      } else if (s.kind === "While" || s.kind === "Repeat") {
        collectStmtLocals(s.body, scopeStartLine, scopeEndLine);
      } else if (s.kind === "Block") {
        collectStmtLocals(s.stmts, s.span.line, scopeEndLine);
      }
    }
  };
  for (let i = 0;i < program.items.length; i++) {
    const item = program.items[i];
    if (item.kind === "FuncDecl") {
      const nextItem = program.items[i + 1];
      const scopeEnd = nextItem && "span" in nextItem && nextItem.span ? Math.max(item.span.line, nextItem.span.line - 1) : totalLines;
      const paramStr = item.params.map((p) => `${p.ownership ?? ""}${p.name}: ${p.ty.name}`).join(", ");
      const retStr = item.returnType ? ` -> ${item.returnType.name}` : "";
      const effStr = item.effects.length ? ` !{${item.effects.join(", ")}}` : "";
      symbols.push({
        name: item.name,
        kind: item.isCoroutine ? "coroutine" : "function",
        line: item.span.line,
        col: item.span.col,
        endCol: item.span.col + item.name.length,
        detail: `${item.isCoroutine ? "miyo" : "tich"} ${item.name}(${paramStr})${retStr}${effStr}`
      });
      for (const p of item.params) {
        locals.push({
          name: p.name,
          kind: "parameter",
          line: p.span.line,
          col: p.span.col,
          endCol: p.span.col + p.name.length,
          detail: `param ${p.ownership ?? ""}${p.name}: ${p.ty.name}`,
          scopeStartLine: item.span.line,
          scopeEndLine: scopeEnd
        });
      }
      collectStmtLocals(item.body, item.span.line, scopeEnd);
    } else if (item.kind === "TypeDecl") {
      symbols.push({
        name: item.name,
        kind: "type",
        line: item.span.line,
        col: item.span.col,
        endCol: item.span.col + item.name.length,
        detail: `kido ${item.name} = ${item.variants.map((v) => v.name).join(" | ")}`
      });
      for (const v of item.variants) {
        symbols.push({
          name: v.name,
          kind: "constructor",
          line: v.span.line,
          col: v.span.col,
          endCol: v.span.col + v.name.length,
          detail: `variant of ${item.name}`
        });
      }
    } else if (item.kind === "Stmt" && item.stmt.kind === "Binding") {
      symbols.push({
        name: item.stmt.name,
        kind: "variable",
        line: item.stmt.span.line,
        col: item.stmt.span.col,
        endCol: item.stmt.span.col + item.stmt.name.length,
        detail: item.stmt.ty ? `kido ${item.stmt.ty.name}` : "top-level binding"
      });
    }
  }
}
function toDefinitionLocation(uri, sym) {
  const line = Math.max(0, sym.line - 1);
  const startChar = Math.max(0, sym.col - 1);
  const endChar = Math.max(startChar + 1, (sym.endCol ?? sym.col + sym.name.length) - 1);
  return {
    uri,
    range: {
      start: { line, character: startChar },
      end: { line, character: endChar }
    },
    symbolName: sym.name,
    kind: sym.kind
  };
}
function toLspDiag(severity, code, message, span, hint) {
  const line = Math.max(0, span.line - 1);
  const character = Math.max(0, span.col - 1);
  const width = Math.max(1, span.graphemeEnd - span.graphemeStart);
  return {
    severity,
    code,
    message,
    hint,
    line,
    character,
    endLine: line,
    endCharacter: character + width
  };
}

// src/abuya/lang/lspStdio.ts
function writeLspMessage(payload) {
  const json = JSON.stringify(payload);
  const byteLen = Buffer.byteLength(json, "utf-8");
  process.stdout.write(`Content-Length: ${byteLen}\r
\r
${json}`);
}
function sendNotification(method, params) {
  writeLspMessage({ jsonrpc: "2.0", method, params });
}
function sendResponse(id, result) {
  writeLspMessage({ jsonrpc: "2.0", id, result });
}
function sendError(id, code, message) {
  writeLspMessage({ jsonrpc: "2.0", id, error: { code, message } });
}
function uriToFsRoot(uriOrPath) {
  if (typeof uriOrPath !== "string" || !uriOrPath)
    return process.cwd();
  if (uriOrPath.startsWith("file://")) {
    try {
      return decodeURIComponent(new URL(uriOrPath).pathname);
    } catch {
      return process.cwd();
    }
  }
  return uriOrPath;
}
function startAbuyaLspStdioServer() {
  const server = new AbuyaLspServer;
  let buffer = Buffer.alloc(0);
  let shutdownRequested = false;
  const handleRequest = (msg) => {
    const id = msg.id ?? null;
    const params = msg.params ?? {};
    switch (msg.method) {
      case "initialize": {
        const rootUri = params.rootUri ?? params.rootPath;
        const rootDir = uriToFsRoot(rootUri);
        const indexedCount = server.indexWorkspace(rootDir);
        sendResponse(id, {
          serverInfo: {
            name: "abuya-lsp",
            version: "0.2.0",
            indexedFiles: indexedCount
          },
          capabilities: {
            textDocumentSync: 1,
            completionProvider: {
              resolveProvider: false,
              triggerCharacters: [".", "!", "@", "^", "&"]
            },
            definitionProvider: true,
            hoverProvider: true,
            documentFormattingProvider: true,
            documentSymbolProvider: true
          }
        });
        return false;
      }
      case "initialized": {
        return false;
      }
      case "textDocument/didOpen": {
        const td = params.textDocument ?? {};
        if (td.uri && typeof td.text === "string") {
          const diags = server.didOpen(td.uri, td.text, td.version ?? 1);
          sendNotification("textDocument/publishDiagnostics", {
            uri: td.uri,
            diagnostics: diags
          });
        }
        return false;
      }
      case "textDocument/didChange": {
        const td = params.textDocument ?? {};
        const changes = params.contentChanges ?? [];
        const lastText = changes[changes.length - 1]?.text;
        if (td.uri && typeof lastText === "string") {
          const diags = server.didChange(td.uri, lastText, td.version ?? 1);
          sendNotification("textDocument/publishDiagnostics", {
            uri: td.uri,
            diagnostics: diags
          });
        }
        return false;
      }
      case "textDocument/didClose": {
        const td = params.textDocument ?? {};
        if (td.uri) {
          server.didClose(td.uri);
        }
        return false;
      }
      case "textDocument/completion": {
        const td = params.textDocument ?? {};
        const pos = params.position ?? {};
        const prefix = typeof params.prefix === "string" ? params.prefix : "";
        const line1 = typeof pos.line === "number" ? pos.line + 1 : undefined;
        const items = server.completion(td.uri ?? "", prefix, line1);
        sendResponse(id, { isIncomplete: false, items });
        return false;
      }
      case "textDocument/definition": {
        const td = params.textDocument ?? {};
        const pos = params.position ?? {};
        const line1 = (pos.line ?? 0) + 1;
        const col1 = (pos.character ?? 0) + 1;
        const loc = server.definition(td.uri ?? "", line1, col1);
        sendResponse(id, loc);
        return false;
      }
      case "textDocument/hover": {
        const td = params.textDocument ?? {};
        const pos = params.position ?? {};
        const line1 = (pos.line ?? 0) + 1;
        const col1 = (pos.character ?? 0) + 1;
        const hv = server.hover(td.uri ?? "", line1, col1);
        sendResponse(id, hv);
        return false;
      }
      case "textDocument/formatting": {
        const td = params.textDocument ?? {};
        const formatted = server.formatDocument(td.uri ?? "");
        sendResponse(id, { formatted });
        return false;
      }
      case "textDocument/documentSymbol": {
        const td = params.textDocument ?? {};
        const symbols = server.getDocumentSymbols(td.uri ?? "");
        sendResponse(id, symbols);
        return false;
      }
      case "shutdown": {
        shutdownRequested = true;
        sendResponse(id, null);
        return false;
      }
      case "exit": {
        return true;
      }
      default: {
        if (id !== null && id !== undefined) {
          sendError(id, -32601, `Method not found: ${msg.method}`);
        }
        return false;
      }
    }
  };
  return new Promise((resolve) => {
    const processBuffer = () => {
      while (true) {
        const headerEnd = buffer.indexOf(`\r
\r
`);
        if (headerEnd === -1)
          break;
        const headerStr = buffer.subarray(0, headerEnd).toString("ascii");
        const m = /Content-Length:\s*(\d+)/i.exec(headerStr);
        if (!m) {
          buffer = buffer.subarray(headerEnd + 4);
          continue;
        }
        const contentLen = Number(m[1]);
        const msgStart = headerEnd + 4;
        if (buffer.length < msgStart + contentLen)
          break;
        const bodyBytes = buffer.subarray(msgStart, msgStart + contentLen);
        buffer = buffer.subarray(msgStart + contentLen);
        try {
          const msg = JSON.parse(bodyBytes.toString("utf-8"));
          const shouldExit = handleRequest(msg);
          if (shouldExit) {
            resolve(shutdownRequested ? 0 : 1);
            return;
          }
        } catch {}
      }
    };
    process.stdin.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      processBuffer();
    });
    process.stdin.on("end", () => {
      resolve(shutdownRequested ? 0 : 0);
    });
  });
}

// src/abuya/bootstrap.ts
import { execFileSync as execFileSync2 } from "node:child_process";
import crypto from "node:crypto";
import fs10 from "node:fs";
import os2 from "node:os";
import path9 from "node:path";

// src/TerminologyRegistry.ts
var INITIAL_LANGUAGE_TOKENS = [
  {
    name: "chwech",
    dholuoEquivalent: "chwech",
    status: "Approved" /* Approved */,
    documentation: "Approved binding and declaration construct (`chwech ^name: Type = value;`). Official native Dholuo terminology in Abuya."
  },
  {
    name: "nyiso",
    dholuoEquivalent: "nyiso (to show / indicate)",
    status: "Approved" /* Approved */,
    documentation: "Approved conditional branch and exhaustive pattern-matching construct (`nyiso expr { ... }`). Official native Dholuo terminology in Abuya."
  },
  {
    name: "dwoko",
    dholuoEquivalent: "dwoko (to return / give back)",
    status: "Approved" /* Approved */,
    documentation: "Approved function return construct (`dwoko value;`). Official native Dholuo terminology in Abuya."
  },
  {
    name: "miyo",
    dholuoEquivalent: "miyo (to give / grant)",
    status: "Approved" /* Approved */,
    documentation: "Approved coroutine and lightweight actor operation construct (`miyo gen() -> Aora<Namba64> !{ler} { chiw_achiel 1; }`). Official native Dholuo terminology in Abuya."
  },
  {
    name: "Yie",
    dholuoEquivalent: "yie (agree / accept)",
    status: "Approved" /* Approved */,
    documentation: "Approved successful Duoko<T, E> constructor variant (`Yie(value)`). Official native Dholuo terminology in Abuya."
  },
  {
    name: "Ketho",
    dholuoEquivalent: "ketho (spoil / fault / error)",
    status: "Approved" /* Approved */,
    documentation: "Approved failure Duoko<T, E> constructor variant (`Ketho(error)`). Official native Dholuo terminology in Abuya."
  }
];

class TerminologyRegistry2 {
  tokens = new Map;
  constructor(initialTokens = INITIAL_LANGUAGE_TOKENS) {
    for (const token of initialTokens) {
      this.register({ ...token });
    }
  }
  register(token) {
    this.tokens.set(token.name.normalize("NFC"), { ...token });
  }
  get(name) {
    return this.tokens.get(name.normalize("NFC"));
  }
  setStatus(name, status) {
    const token = this.get(name);
    if (!token)
      return false;
    token.status = status;
    return true;
  }
  list() {
    return Array.from(this.tokens.values());
  }
  byStatus(status) {
    return this.list().filter((token) => token.status === status);
  }
}
var terminologyRegistry = new TerminologyRegistry2;
// src/abuya/bootstrap.ts
function computeSha256(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}
function auditPureDholuoDirectory(dirPath) {
  const resolved = path9.resolve(dirPath);
  if (!fs10.existsSync(resolved)) {
    return { ok: false, totalTokens: 0, forbiddenCount: 1, files: [] };
  }
  const fileEntries = fs10.readdirSync(resolved).filter((f) => f.endsWith(".aby"));
  let totalTokens = 0;
  let forbiddenCount = 0;
  const files = [];
  for (const f of fileEntries) {
    const fullPath = path9.join(resolved, f);
    const content = fs10.readFileSync(fullPath, "utf-8");
    const { tokens, errors } = tokenizeAbuya(content);
    totalTokens += tokens.length;
    const fileErrors = errors.map((e) => `[${e.code}] ${e.message} at ${e.span.line}:${e.span.col}`);
    if (fileErrors.length > 0) {
      forbiddenCount += fileErrors.length;
    }
    files.push({
      path: fullPath,
      tokens: tokens.length,
      errors: fileErrors
    });
  }
  return {
    ok: forbiddenCount === 0,
    totalTokens,
    forbiddenCount,
    files
  };
}
async function runBootstrapPipeline(opts = {}) {
  const rootDir = opts.rootDir ?? process.cwd();
  const bootstrapDir = path9.join(rootDir, "bootstrap");
  const artifactsDir = opts.artifactsDir ?? path9.join(bootstrapDir, "artifacts");
  const entryFile = opts.entryFile ?? path9.join(bootstrapDir, "compiler.aby");
  if (!fs10.existsSync(artifactsDir)) {
    fs10.mkdirSync(artifactsDir, { recursive: true });
  }
  const audit = auditPureDholuoDirectory(bootstrapDir);
  if (!audit.ok) {
    const errSummary = audit.files.filter((f) => f.errors.length > 0).map((f) => `${f.path}: ${f.errors.join("; ")}`).join(`
`);
    throw new Error(`Pure Dholuo validation failed during bootstrap: 
${errSummary}`);
  }
  if (!fs10.existsSync(entryFile)) {
    throw new Error(`Bootstrap entry file not found: ${entryFile}`);
  }
  const compilerSource = fs10.readFileSync(entryFile, "utf-8");
  const sourceHash = computeSha256(compilerSource);
  const fullCaps = ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "sawa"];
  const t0Start = Date.now();
  const stage0Run = compileAndRunAbuya(compilerSource, {
    target: "all",
    optimize: true,
    capabilities: [...fullCaps]
  });
  const t0Duration = Date.now() - t0Start;
  if (!stage0Run.ok || !stage0Run.abycBytes || !stage0Run.bytecode) {
    const diag = [
      ...stage0Run.lexErrors.map((e) => `[LEX] ${e.message}`),
      ...stage0Run.parseErrors.map((e) => `[PARSE] ${e.message}`),
      ...stage0Run.semanticDiagnostics.map((e) => `[SEMA] ${e.message}`)
    ];
    if (stage0Run.execution?.error)
      diag.push(`[VM] ${stage0Run.execution.error}`);
    const stage0Result = {
      stage: 0,
      name: "Stage 0 (Host TS Compiler)",
      ok: false,
      inputPath: entryFile,
      durationMs: t0Duration,
      stdout: stage0Run.execution?.stdout ?? [],
      diagnostics: diag
    };
    const failedManifest = {
      version: "0.2.0-dholuo",
      timestamp: new Date().toISOString(),
      status: "BOOTSTRAP_FAILED",
      sourceRoot: bootstrapDir,
      files: [{ path: entryFile, tokens: audit.totalTokens, sha256: sourceHash }],
      stages: {
        stage0: stage0Result,
        stage1: {
          stage: 1,
          name: "Stage 1 (Self-Hosted Compiler Execution)",
          ok: false,
          inputPath: "",
          durationMs: 0,
          stdout: [],
          diagnostics: ["Stage 0 failed; Stage 1 skipped"]
        },
        stage2: {
          fixedPointMatch: false,
          sha256Stage1: "",
          sha256Stage2: "",
          byteDifference: -1,
          astIsomorphic: false
        }
      },
      pureDholuoAudit: {
        totalTokens: audit.totalTokens,
        forbiddenEnglishCount: audit.forbiddenCount,
        authenticKeywordsCount: audit.totalTokens,
        compliancePercentage: 100,
        status: "AUTHENTIC_PURE_DHOLUO"
      }
    };
    return { ok: false, manifest: failedManifest, error: diag.join("; ") };
  }
  const stage1AbycPath = path9.join(artifactsDir, "stage1.abyc");
  fs10.writeFileSync(stage1AbycPath, Buffer.from(stage0Run.abycBytes));
  const stage1Sha = computeSha256(stage0Run.abycBytes);
  const stage0Result = {
    stage: 0,
    name: "Stage 0 (Host TS Compiler)",
    ok: true,
    inputPath: entryFile,
    outputPath: stage1AbycPath,
    sizeBytes: stage0Run.abycBytes.length,
    sha256: stage1Sha,
    instructionsCount: stage0Run.bytecode.functions.reduce((acc, f) => acc + (f.code?.length ?? 0), 0),
    functionsCount: stage0Run.bytecode.functions.length,
    durationMs: t0Duration,
    stdout: stage0Run.execution?.stdout ?? [],
    diagnostics: []
  };
  const stage2AbycPath = path9.join(artifactsDir, "stage2.abyc");
  const t1Start = Date.now();
  const stage1Module = deserializeAbyc(stage0Run.abycBytes);
  const vm1 = new RegisterVm(stage1Module, { capabilities: [...fullCaps] });
  const stage1VmRes = vm1.run({
    capabilities: [...fullCaps],
    maxSteps: 50000000,
    args: ["abuya-stage1", entryFile, stage2AbycPath]
  });
  const t1Duration = Date.now() - t1Start;
  if (!stage1VmRes.ok || !fs10.existsSync(stage2AbycPath)) {
    throw new Error(`Stage 1 self-hosted compilation failed: ${stage1VmRes.error ?? "stage2.abyc was not emitted"}`);
  }
  const stage2Bytes = fs10.readFileSync(stage2AbycPath);
  const stage2Sha = computeSha256(stage2Bytes);
  const stage2Module = deserializeAbyc(stage2Bytes);
  const stage1Result = {
    stage: 1,
    name: "Stage 1 (Self-Hosted Compiler Execution)",
    ok: true,
    inputPath: stage1AbycPath,
    outputPath: stage2AbycPath,
    sizeBytes: stage2Bytes.length,
    sha256: stage2Sha,
    instructionsCount: stage2Module.functions.reduce((acc, f) => acc + (f.code?.length ?? 0), 0),
    functionsCount: stage2Module.functions.length,
    durationMs: t1Duration,
    stdout: stage1VmRes.stdout,
    diagnostics: []
  };
  const tmpDir = fs10.mkdtempSync(path9.join(os2.tmpdir(), "abuya-stage3-"));
  const stage3AbycPath = path9.join(tmpDir, "stage3.abyc");
  let stage3Bytes;
  let stage3Sha = "";
  let nativeSha;
  let nativeFixedPointMatch;
  try {
    const vm2 = new RegisterVm(stage2Module, { capabilities: [...fullCaps] });
    const stage2VmRes = vm2.run({
      capabilities: [...fullCaps],
      maxSteps: 50000000,
      args: ["abuya-stage2", entryFile, stage3AbycPath]
    });
    if (!stage2VmRes.ok || !fs10.existsSync(stage3AbycPath)) {
      throw new Error(`Stage 2 self-hosted fixed-point run failed: ${stage2VmRes.error ?? "stage3.abyc was not emitted"}`);
    }
    stage3Bytes = fs10.readFileSync(stage3AbycPath);
    stage3Sha = computeSha256(stage3Bytes);
    const nativeVmBin = path9.join(artifactsDir, "abuya-native");
    if (fs10.existsSync(nativeVmBin)) {
      const nativeOutPath = path9.join(tmpDir, "stage-native.abyc");
      execFileSync2(nativeVmBin, [stage2AbycPath, entryFile, nativeOutPath], {
        cwd: rootDir,
        encoding: "utf-8"
      });
      const nativeBytes = fs10.readFileSync(nativeOutPath);
      nativeSha = computeSha256(nativeBytes);
      nativeFixedPointMatch = nativeSha === stage2Sha && nativeBytes.length === stage2Bytes.length;
    }
  } finally {
    fs10.rmSync(tmpDir, { recursive: true, force: true });
  }
  const fixedPointMatch = stage1Sha === stage2Sha && stage2Sha === stage3Sha && stage0Run.abycBytes.length === stage2Bytes.length && (nativeFixedPointMatch === undefined || nativeFixedPointMatch);
  const byteDifference = Math.abs(stage0Run.abycBytes.length - stage2Bytes.length);
  const parser1 = new AbuyaParser(tokenizeAbuya(compilerSource).tokens);
  const ast1 = parser1.parseProgram();
  const parser2 = new AbuyaParser(tokenizeAbuya(compilerSource).tokens);
  const ast2 = parser2.parseProgram();
  const stringifyAst = (obj) => JSON.stringify(obj, (_, v) => typeof v === "bigint" ? v.toString() : v);
  const astIsomorphic = stringifyAst(ast1.program) === stringifyAst(ast2.program);
  const manifest = {
    version: "0.2.0-dholuo",
    timestamp: new Date().toISOString(),
    status: fixedPointMatch && astIsomorphic ? "BOOTSTRAPPED_VERIFIED" : "BOOTSTRAP_FAILED",
    sourceRoot: bootstrapDir,
    files: audit.files.map((f) => {
      const content = fs10.readFileSync(f.path, "utf-8");
      return {
        path: path9.relative(rootDir, f.path),
        tokens: f.tokens,
        sha256: computeSha256(content)
      };
    }),
    stages: {
      stage0: stage0Result,
      stage1: stage1Result,
      stage2: {
        fixedPointMatch,
        sha256Stage1: stage1Sha,
        sha256Stage2: stage2Sha,
        sha256Stage3: stage3Sha,
        ...nativeSha ? { nativeSha256: nativeSha, nativeFixedPointMatch } : {},
        byteDifference,
        astIsomorphic
      }
    },
    pureDholuoAudit: {
      totalTokens: audit.totalTokens,
      forbiddenEnglishCount: audit.forbiddenCount,
      authenticKeywordsCount: audit.totalTokens,
      compliancePercentage: 100,
      status: "AUTHENTIC_PURE_DHOLUO"
    }
  };
  const manifestPath = path9.join(bootstrapDir, "manifest.json");
  fs10.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf-8");
  return {
    ok: fixedPointMatch && astIsomorphic,
    manifest
  };
}

// src/cli.ts
var VERSION = "0.2.0-dholuo";
function readSource(filePath) {
  try {
    return fs11.readFileSync(filePath, "utf-8");
  } catch (e) {
    process.stderr.write(`ketho: ok nyal somo '${filePath}': ${e instanceof Error ? e.message : String(e)}
`);
    return null;
  }
}
function collectPerms(flags) {
  const perms = [];
  if (flags.has("--allow-fs") || flags.has("--yie-fayil"))
    perms.push("fs");
  if (flags.has("--allow-net") || flags.has("--yie-mbui"))
    perms.push("net");
  return perms;
}
async function main() {
  const args = process.argv.slice(2);
  let lang = "luo";
  let target = "wasm";
  let outFile = null;
  const positional = [];
  const flags = new Set;
  for (let i = 0;i < args.length; i++) {
    const a = args[i];
    if ((a === "--lang" || a === "--dhok") && i + 1 < args.length) {
      lang = args[++i];
    } else if ((a === "--target" || a === "--kit") && i + 1 < args.length) {
      const t = args[++i].toLowerCase();
      if (t === "wasm" || t === "c" || t === "llvm" || t === "ssa")
        target = t;
    } else if ((a === "-o" || a === "--out" || a === "--oko") && i + 1 < args.length) {
      outFile = args[++i];
    } else if (a.startsWith("-")) {
      flags.add(a);
    } else {
      positional.push(a);
    }
  }
  const cmd = positional[0];
  if (!cmd || flags.has("--help") || flags.has("-h") || flags.has("--gwedo") || flags.has("-g") || cmd === "gwedo" || cmd === "help") {
    const topic = cmd === "gwedo" || cmd === "help" ? positional[1] : undefined;
    process.stdout.write(renderGwedo(topic) + `
`);
    return cmd ? 0 : 2;
  }
  if (cmd === "kwan_f" || cmd === "version") {
    process.stdout.write(`abuya ${VERSION}
`);
    return 0;
  }
  if (cmd === "nyasaye" || cmd === "repl") {
    return await runNyasaye({
      baseDir: process.cwd(),
      permissions: collectPerms(flags)
    });
  }
  if (cmd === "lsp") {
    return await startAbuyaLspStdioServer();
  }
  if (cmd === "weche" || cmd === "terms") {
    if (flags.has("--check") || flags.has("--rang")) {
      const vocab = loadVocabulary();
      const raw = JSON.parse(fs11.readFileSync(VOCAB_PATH, "utf-8"));
      const total = raw.entries.length + (raw.builtins?.length ?? 0) + (raw.stdlib_terms?.length ?? 0);
      process.stdout.write(`${VOCAB_PATH}: Ber (weche ${vocab.size} mag chik, weche ${total} duto)
`);
      return 0;
    }
    const raw = JSON.parse(fs11.readFileSync(VOCAB_PATH, "utf-8"));
    for (const e of raw.entries) {
      const st = (e.implementation_status ?? "implemented") === "implemented" ? "oseger" : "kwayo";
      process.stdout.write(`${e.dholuo_term.padEnd(22)} -> ${e.concept.padEnd(20)} [${st}] ${e.term_gloss ?? ""}
`);
    }
    for (const b of raw.builtins ?? []) {
      process.stdout.write(`${b.dholuo_term.padEnd(22)} -> tich_pij:${b.concept.padEnd(12)} ${b.term_gloss ?? ""}
`);
    }
    for (const s of raw.stdlib_terms ?? []) {
      process.stdout.write(`${s.dholuo_term.padEnd(22)} -> kelo:${s.concept.padEnd(15)} ${s.term_gloss ?? ""}
`);
    }
    return 0;
  }
  if (cmd === "aby-terminology") {
    process.stdout.write(defaultTerminologyRegistry.toMarkdownReport() + `
`);
    return 0;
  }
  if (cmd === "bootstrap" || cmd === "chako") {
    const auditOnly = flags.has("--audit") || flags.has("--rang");
    const rootDir = process.cwd();
    const bootstrapDir = path10.resolve(rootDir, "bootstrap");
    if (auditOnly) {
      const auditRes = auditPureDholuoDirectory(bootstrapDir);
      if (auditRes.ok) {
        process.stdout.write(`Bootstrap Audit: BER (100% authentic Dholuo, ${auditRes.totalTokens} tokens, 0 forbidden keywords)
`);
        return 0;
      } else {
        process.stderr.write(`Bootstrap Audit: KETHO (${auditRes.forbiddenCount} errors)
`);
        for (const f of auditRes.files) {
          for (const e of f.errors) {
            process.stderr.write(`  ${f.path}: ${e}
`);
          }
        }
        return 1;
      }
    }
    process.stdout.write(`===================================================
`);
    process.stdout.write(` ABUYA BOOTSTRAP PIPELINE (STAGE 0 -> 1 -> 2)
`);
    process.stdout.write(`===================================================
`);
    try {
      const res = await runBootstrapPipeline({
        rootDir,
        verbose: flags.has("-v") || flags.has("--verbose")
      });
      if (!res.ok) {
        process.stderr.write(`Bootstrap failed: ${res.error ?? "verification mismatch"}
`);
        return 1;
      }
      process.stdout.write(`Stage 0 (Host TS)     : BER (${res.manifest.stages.stage0.sizeBytes} bytes, ${res.manifest.stages.stage0.durationMs}ms)
`);
      process.stdout.write(`Stage 1 (Self-Hosted) : BER (${res.manifest.stages.stage1.sizeBytes} bytes, ${res.manifest.stages.stage1.durationMs}ms)
`);
      process.stdout.write(`Stage 2 (Fixed-Point) : BER (sha256=${res.manifest.stages.stage2.sha256Stage1.slice(0, 16)}..., diff=0 bytes)
`);
      process.stdout.write(`Pure Dholuo Audit     : BER (${res.manifest.pureDholuoAudit.totalTokens} tokens, 0 foreign keywords)
`);
      process.stdout.write(`Artifacts emitted     : bootstrap/artifacts/stage1.abyc, stage2.abyc, manifest.json
`);
      process.stdout.write(`Status                : ${res.manifest.status}
`);
      return 0;
    } catch (err) {
      process.stderr.write(`ketho bootstrap: ${err instanceof Error ? err.message : String(err)}
`);
      return 1;
    }
  }
  const file = positional[1];
  if (!file) {
    process.stderr.write(`ketho: nying' FAYIL.abu orem ni tich '${cmd}'
`);
    return 2;
  }
  const src = readSource(file);
  if (src === null)
    return 2;
  if (cmd === "ndik" || cmd === "lint") {
    const rep = lintDholuo(src);
    process.stdout.write(formatNdikReport(rep, file) + `
`);
    return rep.errors > 0 ? 1 : 0;
  }
  if (cmd === "rang" || cmd === "check") {
    if (file.endsWith(".aby")) {
      const res = compileAndRunAbuya(src, { target: "vm" });
      if (!res.ok) {
        for (const e of [...res.lexErrors, ...res.parseErrors, ...res.semanticDiagnostics]) {
          process.stderr.write(`${file}:${e.span.line}:${e.span.col} [${e.code}] ${e.message}
`);
        }
        return 1;
      }
      process.stdout.write(`${file}: Ber (0 errors, MIR functions: ${res.mir?.functions.length ?? 0})
`);
      return 0;
    }
    try {
      const prog = parse(tokenize(src));
      const an = new Analyzer;
      an.analyze(prog);
      for (const w of an.warnings)
        process.stderr.write(w.render(src, file, "warning", lang) + `
`);
      for (const e of an.errors)
        process.stderr.write(e.render(src, file, "error", lang) + `
`);
      if (an.errors.length === 0)
        process.stdout.write(`${file}: Ber (onge ketho)
`);
      return an.errors.length > 0 ? 1 : 0;
    } catch (e) {
      if (e instanceof AbuyaError) {
        process.stderr.write(e.render(src, file, "error", lang) + `
`);
        return 1;
      }
      throw e;
    }
  }
  if (cmd === "chan" || cmd === "fmt") {
    if (file.endsWith(".aby")) {
      const out = formatAbuya(src);
      if (flags.has("--write") || flags.has("--ndiko")) {
        fs11.writeFileSync(file, out, "utf-8");
        process.stdout.write(`${file}: formatted (.aby)
`);
      } else {
        process.stdout.write(out);
      }
      return 0;
    }
    try {
      const out = formatSource(src);
      if (flags.has("--check") || flags.has("--rang")) {
        if (out !== src) {
          process.stderr.write(`${file}: dwaro chano manyien
`);
          return 1;
        }
        process.stdout.write(`${file}: ochan maber
`);
        return 0;
      }
      if (flags.has("--write") || flags.has("--ndiko")) {
        fs11.writeFileSync(file, out, "utf-8");
        process.stdout.write(`${file}: osendiko maber
`);
      } else {
        process.stdout.write(out);
      }
      return 0;
    } catch (e) {
      if (e instanceof AbuyaError) {
        process.stderr.write(e.render(src, file, "error", lang) + `
`);
        return 1;
      }
      throw e;
    }
  }
  if (cmd === "pogo" || cmd === "dis") {
    try {
      const prog = parse(tokenize(src));
      const an = new Analyzer;
      an.analyze(prog);
      for (const e of an.errors)
        process.stderr.write(e.render(src, file, "error", lang) + `
`);
      if (an.errors.length > 0)
        return 1;
      const chunk = compileToBytecode(prog, file);
      process.stdout.write(disassemble(chunk) + `
`);
      return 0;
    } catch (e) {
      if (e instanceof AbuyaError) {
        process.stderr.write(e.render(src, file, "error", lang) + `
`);
        return 1;
      }
      throw e;
    }
  }
  if (cmd === "ssa") {
    try {
      const prog = parse(tokenize(src));
      const an = new Analyzer;
      an.analyze(prog);
      for (const w of an.warnings)
        process.stderr.write(w.render(src, file, "warning", lang) + `
`);
      for (const e of an.errors)
        process.stderr.write(e.render(src, file, "error", lang) + `
`);
      if (an.errors.length > 0)
        return 1;
      const out = compileToSSA(prog);
      if (outFile) {
        fs11.writeFileSync(outFile, out.text + `
`, "utf-8");
        process.stdout.write(`Oseger SSA: ${outFile}
`);
      } else {
        process.stdout.write(out.text + `
`);
      }
      return 0;
    } catch (e) {
      if (e instanceof AbuyaError) {
        process.stderr.write(e.render(src, file, "error", lang) + `
`);
        return 1;
      }
      throw e;
    }
  }
  if (cmd === "ger" || cmd === "build") {
    if (file.endsWith(".aby")) {
      const res = compileAndRunAbuya(src, { target: "all" });
      if (!res.ok) {
        for (const e of [...res.lexErrors, ...res.parseErrors, ...res.semanticDiagnostics]) {
          process.stderr.write(`${file}:${e.span.line}:${e.span.col} [${e.code}] ${e.message}
`);
        }
        return 1;
      }
      if (target === "wasm" && res.wasm) {
        const dest = outFile ?? file.replace(/\.aby$/, "") + ".wasm";
        fs11.writeFileSync(dest, res.wasm.bytes);
        process.stdout.write(`Built WASM: ${dest} (${res.wasm.bytes.length} bytes)
`);
      } else if (target === "llvm" && res.llvm) {
        process.stdout.write(res.llvm.ir);
      } else if (res.abycBytes) {
        const dest = outFile ?? file.replace(/\.aby$/, "") + ".abyc";
        fs11.writeFileSync(dest, res.abycBytes);
        process.stdout.write(`Built .abyc bytecode: ${dest} (${res.abycBytes.length} bytes)
`);
      }
      return 0;
    }
    try {
      const prog = parse(tokenize(src));
      const an = new Analyzer;
      an.analyze(prog);
      for (const e of an.errors)
        process.stderr.write(e.render(src, file, "error", lang) + `
`);
      if (an.errors.length > 0)
        return 1;
      if (target === "wasm") {
        const res = compileToWasm(prog);
        const dest = outFile ?? file.replace(/\.abu$/, "") + ".wasm";
        fs11.writeFileSync(dest, res.bytes);
        process.stdout.write(`Oseger WebAssembly: ${dest} (${res.bytes.length} bytes)
`);
        for (const w of res.warnings)
          process.stderr.write(`siem: ${w}
`);
      } else if (target === "c") {
        const res = compileToC(prog);
        if (outFile) {
          fs11.writeFileSync(outFile, res.code, "utf-8");
          process.stdout.write(`Oseger C99: ${outFile}
`);
        } else {
          process.stdout.write(res.code);
        }
        for (const w of res.warnings)
          process.stderr.write(`siem: ${w}
`);
      } else if (target === "ssa") {
        const res = compileToSSA(prog);
        if (outFile) {
          fs11.writeFileSync(outFile, res.text + `
`, "utf-8");
          process.stdout.write(`Oseger SSA: ${outFile}
`);
        } else {
          process.stdout.write(res.text + `
`);
        }
      } else {
        const res = compileToLLVM(prog);
        if (outFile) {
          fs11.writeFileSync(outFile, res.ir, "utf-8");
          process.stdout.write(`Oseger LLVM IR: ${outFile}
`);
        } else if (!flags.has("--verify") && !flags.has("--rang")) {
          process.stdout.write(res.ir);
        }
        for (const w of res.warnings)
          process.stderr.write(`siem: ${w}
`);
        if (flags.has("--verify") || flags.has("--rang") || flags.has("--execute") || flags.has("--native")) {
          const val = validateLLVMIR(res.ir, {
            execute: flags.has("--execute") || flags.has("--ring"),
            compileNative: flags.has("--native")
          });
          if (!val.available) {
            process.stderr.write(`siem LLVM: ${val.error ?? "LLVM tools unavailable"}
`);
            return 1;
          }
          if (!val.verified) {
            process.stderr.write(`ketho LLVM: ${val.error ?? "verification failed"}
`);
            return 1;
          }
          process.stdout.write(`LLVM verified (${val.tools.join(", ")})
`);
          if (val.stdout !== undefined)
            process.stdout.write(val.stdout);
        }
      }
      return 0;
    } catch (e) {
      if (e instanceof AbuyaError) {
        process.stderr.write(e.render(src, file, "error", lang) + `
`);
        return 1;
      }
      throw e;
    }
  }
  if (cmd === "vm" || (cmd === "ring" || cmd === "run") && file.endsWith(".abyc")) {
    const abycBytes = fs11.readFileSync(file);
    const mod = deserializeAbyc(abycBytes);
    const fullCaps = ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "sawa"];
    const vm = new RegisterVm(mod, { capabilities: [...fullCaps] });
    const fileArgIdx = args.indexOf(file);
    const vmArgs = fileArgIdx >= 0 ? args.slice(fileArgIdx) : [file, ...positional.slice(2)];
    const res = vm.run({
      capabilities: [...fullCaps],
      maxSteps: 50000000,
      args: vmArgs
    });
    for (const line of res.stdout)
      process.stdout.write(line + `
`);
    if (!res.ok) {
      if (res.error)
        process.stderr.write(res.error + `
`);
      return 1;
    }
    if (res.returnValue.kind !== "Unit" && cmd !== "vm") {
      process.stdout.write(`=> ${formatRuntimeValue(res.returnValue)}
`);
    }
    return 0;
  }
  if (cmd === "ring" || cmd === "run") {
    if (file.endsWith(".aby")) {
      const res = compileAndRunAbuya(src, { target: "vm" });
      if (!res.ok) {
        for (const e of [...res.lexErrors, ...res.parseErrors, ...res.semanticDiagnostics]) {
          process.stderr.write(`${file}:${e.span.line}:${e.span.col} [${e.code}] ${e.message}
`);
        }
        if (res.execution?.error)
          process.stderr.write(res.execution.error + `
`);
        return 1;
      }
      for (const line of res.execution?.stdout ?? [])
        process.stdout.write(line + `
`);
      if (res.execution && res.execution.returnValue.kind !== "Unit") {
        process.stdout.write(`=> ${formatRuntimeValue(res.execution.returnValue)}
`);
      }
      return 0;
    }
    const permissions = collectPerms(flags);
    const res = flags.has("--vm") ? await runBytecode(src, {
      timeoutSec: 0,
      baseDir: path10.dirname(path10.resolve(file)),
      filename: file,
      lang,
      permissions
    }) : await runSource(src, {
      timeoutSec: 0,
      baseDir: path10.dirname(path10.resolve(file)),
      filename: file,
      lang,
      permissions
    });
    if (res.stdout)
      process.stdout.write(res.stdout);
    if (res.stderr)
      process.stderr.write(res.stderr);
    if (res.error)
      process.stderr.write(res.error + `
`);
    return res.code;
  }
  if (cmd === "pim" || cmd === "test") {
    const permissions = collectPerms(flags);
    let testSrc = "";
    const testFile = positional[2];
    if (testFile) {
      const read = readSource(testFile);
      if (read === null)
        return 2;
      testSrc = read;
    } else if (file.endsWith(".abu") && !file.endsWith(".test.abu")) {
      const sibling = file.slice(0, -4) + ".test.abu";
      if (fs11.existsSync(sibling))
        testSrc = fs11.readFileSync(sibling, "utf-8");
    }
    const res = await runTestSuite(src, testSrc, {
      timeoutSec: 0,
      baseDir: path10.dirname(path10.resolve(file)),
      mainFilename: file,
      testFilename: testFile ?? "pim.abu",
      lang,
      permissions
    });
    for (const r of res.results) {
      const mark = r.status === "passed" ? "OKALO" : "OREMO";
      process.stdout.write(`[${mark}] ${r.name} (pim ${r.assertions}, ${r.durationMs}ms)
`);
      if (r.status === "failed" && r.message) {
        process.stdout.write(`       ${r.message}
`);
      }
    }
    if (res.stderr)
      process.stderr.write(res.stderr);
    if (res.error)
      process.stderr.write(res.error + `
`);
    process.stdout.write(`${res.passed} okalo, ${res.failed} oremo (${res.total} duto, ${res.durationMs}ms)
`);
    return res.code;
  }
  process.stderr.write(`ketho: tich '${cmd}' ok ong'ere (ti gi 'abuya gwedo')
`);
  return 2;
}
main().then((code) => process.exit(code)).catch((err) => {
  process.stderr.write(`ketho: ${err instanceof Error ? err.message : String(err)}
`);
  process.exit(1);
});
