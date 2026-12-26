import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as A from "./ast.js";
import { formatSSAGraph, lowerToSSA, optimizeSSA, type SsaModule } from "./ssa.js";

export type CompileTarget = "wasm" | "c" | "llvm" | "ssa";

export function compileToSSA(
  prog: A.Program,
  options?: { optimize?: boolean },
): { ssa: SsaModule; text: string } {
  const rawSsa = lowerToSSA(prog);
  const ssa = options?.optimize !== false ? optimizeSSA(rawSsa) : rawSsa;
  return { ssa, text: formatSSAGraph(ssa) };
}

// WebAssembly value types
const WASM_I32 = 0x7f;
const WASM_I64 = 0x7e;
const WASM_F64 = 0x7c;
const WASM_VOID = 0x40;

type WType = "i64" | "f64" | "i32" | "str" | "void";

function encodeU32(n: number): number[] {
  const out: number[] = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function encodeS64(v: bigint): number[] {
  const out: number[] = [];
  let n = BigInt.asIntN(64, v);
  while (true) {
    const byte = Number(n & 0x7fn);
    n >>= 7n;
    const done = (n === 0n && (byte & 0x40) === 0) || (n === -1n && (byte & 0x40) !== 0);
    out.push(done ? byte : byte | 0x80);
    if (done) break;
  }
  return out;
}

function encodeS32(v: number): number[] {
  return encodeS64(BigInt(Math.trunc(v)));
}

function encodeF64(v: number): number[] {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, v, true);
  return Array.from(new Uint8Array(buf));
}

function encodeStr(s: string): number[] {
  const bytes = Array.from(Buffer.from(s, "utf-8"));
  return [...encodeU32(bytes.length), ...bytes];
}

function encodeVec(items: number[][]): number[] {
  const out = encodeU32(items.length);
  for (const it of items) out.push(...it);
  return out;
}

function encodeSection(id: number, payload: number[]): number[] {
  return [id, ...encodeU32(payload.length), ...payload];
}

function wtypeByte(t: WType): number {
  if (t === "f64") return WASM_F64;
  if (t === "i32" || t === "str") return WASM_I32;
  return WASM_I64;
}

function mapTypeAnn(ann?: string | null): WType | null {
  if (!ann) return null;
  if (ann === "int" || ann === "namba_lilo" || ann.startsWith("Namba") || ann.startsWith("Kwan")) return "i64";
  if (ann === "float" || ann === "ratong" || ann.startsWith("Ratong")) return "f64";
  if (ann === "bool" || ann === "adier_miriambo" || ann === "AdierMiriambo") return "i32";
  if (ann === "string" || ann === "wach" || ann === "Wach") return "str";
  return null;
}

interface WFuncSig {
  idx: number;
  name: string;
  params: string[];
  paramTypes: WType[];
  retType: WType;
  def?: A.FuncDef;
}

interface WLoopTarget {
  breakAbsDepth: number;
  continueAbsDepth: number;
}

class WasmBuilder {
  readonly warnings: string[] = [];
  private readonly strings: Array<{ ptr: number; len: number; bytes: number[] }> = [];
  private readonly strMap = new Map<string, { ptr: number; len: number }>();
  private dataOffset = 0;

  private readonly globals: Array<{ name: string; type: WType; idx: number }> = [];
  private readonly globalByName = new Map<string, { type: WType; idx: number }>();
  private readonly funcs: WFuncSig[] = [];
  private readonly funcByName = new Map<string, WFuncSig>();
  private readonly importCount = 6; // print_i64, print_f64, print_bool, print_str, print_space, print_nl

  private internStr(s: string): { ptr: number; len: number } {
    const hit = this.strMap.get(s);
    if (hit) return hit;
    const bytes = Array.from(Buffer.from(s, "utf-8"));
    const entry = { ptr: this.dataOffset, len: bytes.length, bytes };
    this.strings.push(entry);
    const loc = { ptr: entry.ptr, len: entry.len };
    this.strMap.set(s, loc);
    this.dataOffset += bytes.length;
    return loc;
  }

  private inferExprType(e: A.Expr, locals: Map<string, { type: WType }>): WType {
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
        if (["==", "!=", "<", ">", "<=", ">=", "and", "or"].includes(e.op)) return "i32";
        if (e.op === "/") return "f64";
        const lt = this.inferExprType(e.left, locals);
        const rt = this.inferExprType(e.right, locals);
        if (lt === "f64" || rt === "f64") return "f64";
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

  private coerceTo(bytes: number[], from: WType, to: WType): void {
    if (from === to) return;
    if (from === "i64" && to === "f64") {
      bytes.push(0xb9); // f64.convert_i64_s
    } else if (from === "f64" && to === "i64") {
      bytes.push(0xb0); // i64.trunc_f64_s
    } else if (from === "i32" && to === "i64") {
      bytes.push(0xac); // i64.extend_i32_s
    } else if (from === "i64" && to === "i32") {
      bytes.push(0xa7); // i32.wrap_i64
    }
  }

  private emitExpr(
    e: A.Expr,
    bytes: number[],
    locals: Map<string, { idx: number; type: WType }>,
    inFunction: boolean,
  ): WType {
    switch (e.kind) {
      case "Num":
        if (typeof e.value === "bigint") {
          bytes.push(0x42, ...encodeS64(e.value)); // i64.const
          return "i64";
        }
        bytes.push(0x44, ...encodeF64(e.value)); // f64.const
        return "f64";
      case "Bool":
        bytes.push(0x41, ...encodeS32(e.value ? 1 : 0)); // i32.const
        return "i32";
      case "Null":
        bytes.push(0x42, 0x00);
        return "i64";
      case "Str": {
        const loc = this.internStr(e.value);
        // Pack (ptr << 32) | len if needed for general value, or store ptr+len on demand
        // Wait: for WASM expressions of type "str" we push i32 ptr only? No, push packed i64 or resolve in nyis!
        // Let's push i32 ptr if we store len in a parallel table, OR pack ptr (hi32) | len (lo32) in i64!
        //Wait: i32 works for passing/returning strings too! Let's pack strings as i64 = (BigInt(ptr) << 32n) | BigInt(len)!!
        //Wait if Str is WType "i64"-backed pointer-length pair? Let's check:
        bytes.push(0x41, ...encodeS32(loc.ptr));
        return "str";
      }
      case "Name": {
        const loc = locals.get(e.name);
        if (loc) {
          bytes.push(0x20, ...encodeU32(loc.idx)); // local.get
          return loc.type;
        }
        const g = this.globalByName.get(e.name);
        if (g) {
          bytes.push(0x23, ...encodeU32(g.idx)); // global.get
          return g.type;
        }
        this.warnings.push(`WASM compiler: unknown variable '${e.name}', defaulting to 0`);
        bytes.push(0x42, 0x00);
        return "i64";
      }
      case "Unary": {
        if (e.op === "not") {
          const t = this.emitExpr(e.operand, bytes, locals, inFunction);
          this.coerceTo(bytes, t, "i32");
          bytes.push(0x45); // i32.eqz
          return "i32";
        }
        const t = this.emitExpr(e.operand, bytes, locals, inFunction);
        if (t === "f64") {
          bytes.push(0x9a); // f64.neg
          return "f64";
        }
        // Multiply already-emitted i64 operand by -1
        bytes.push(0x42, ...encodeS64(-1n), 0x7e); // i64.mul
        return "i64";
      }
      case "Binary": {
        if (e.op === "and" || e.op === "or") {
          const lt = this.emitExpr(e.left, bytes, locals, inFunction);
          this.coerceTo(bytes, lt, "i32");
          bytes.push(0x04, WASM_I32); // if -> i32
          if (e.op === "and") {
            const rt = this.emitExpr(e.right, bytes, locals, inFunction);
            this.coerceTo(bytes, rt, "i32");
            bytes.push(0x05, 0x41, 0x00, 0x0b); // else i32.const 0 end
          } else {
            bytes.push(0x41, 0x01, 0x05); // i32.const 1 else
            const rt = this.emitExpr(e.right, bytes, locals, inFunction);
            this.coerceTo(bytes, rt, "i32");
            bytes.push(0x0b); // end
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
            const fops: Record<string, number> = { "==": 0x61, "!=": 0x62, "<": 0x63, ">": 0x64, "<=": 0x65, ">=": 0x66 };
            bytes.push(fops[e.op]);
            return "i32";
          }
          if (lt === "i32" && rt === "i32") {
            this.emitExpr(e.left, bytes, locals, inFunction);
            this.emitExpr(e.right, bytes, locals, inFunction);
            const i32ops: Record<string, number> = { "==": 0x46, "!=": 0x47, "<": 0x48, ">": 0x4a, "<=": 0x4c, ">=": 0x4e };
            bytes.push(i32ops[e.op]);
            return "i32";
          }
          const actualL = this.emitExpr(e.left, bytes, locals, inFunction);
          this.coerceTo(bytes, actualL, "i64");
          const actualR = this.emitExpr(e.right, bytes, locals, inFunction);
          this.coerceTo(bytes, actualR, "i64");
          const i64ops: Record<string, number> = { "==": 0x51, "!=": 0x52, "<": 0x53, ">": 0x55, "<=": 0x57, ">=": 0x59 };
          bytes.push(i64ops[e.op]);
          return "i32";
        }

        if (e.op === "/") {
          const al = this.emitExpr(e.left, bytes, locals, inFunction);
          this.coerceTo(bytes, al, "f64");
          const ar = this.emitExpr(e.right, bytes, locals, inFunction);
          this.coerceTo(bytes, ar, "f64");
          bytes.push(0xa3); // f64.div
          return "f64";
        }

        const lt = this.inferExprType(e.left, locals);
        const rt = this.inferExprType(e.right, locals);
        if ((lt === "f64" || rt === "f64") && (e.op === "+" || e.op === "-" || e.op === "*")) {
          const al = this.emitExpr(e.left, bytes, locals, inFunction);
          this.coerceTo(bytes, al, "f64");
          const ar = this.emitExpr(e.right, bytes, locals, inFunction);
          this.coerceTo(bytes, ar, "f64");
          bytes.push(e.op === "+" ? 0xa0 : e.op === "-" ? 0xa1 : 0xa2);
          return "f64";
        }

        const al = this.emitExpr(e.left, bytes, locals, inFunction);
        this.coerceTo(bytes, al, "i64");
        const ar = this.emitExpr(e.right, bytes, locals, inFunction);
        this.coerceTo(bytes, ar, "i64");
        const iops: Record<string, number> = { "+": 0x7c, "-": 0x7d, "*": 0x7e, "//": 0x7f, "%": 0x81 };
        bytes.push(iops[e.op] ?? 0x7c);
        return "i64";
      }
      case "Call": {
        if (e.callee.kind === "Name") {
          const fn = this.funcByName.get(e.callee.name);
          if (fn) {
            for (let i = 0; i < fn.params.length; i++) {
              if (i < e.args.length) {
                const at = this.emitExpr(e.args[i], bytes, locals, inFunction);
                this.coerceTo(bytes, at, fn.paramTypes[i]);
              } else {
                bytes.push(0x42, 0x00);
              }
            }
            bytes.push(0x10, ...encodeU32(fn.idx)); // call
            return fn.retType;
          }
          if (e.callee.name === "duong_mar" && e.args.length === 1) {
            const at = this.emitExpr(e.args[0], bytes, locals, inFunction);
            if (at === "f64") {
              bytes.push(0x99); // f64.abs
              return "f64";
            }
            this.warnings.push("WASM compiler: duong_mar integer fallback evaluated as float abs");
            this.coerceTo(bytes, at, "f64");
            bytes.push(0x99, 0xb0);
            return "i64";
          }
        }
        this.warnings.push(`WASM compiler: unsupported call expression at line ${e.line}, emitted 0`);
        bytes.push(0x42, 0x00);
        return "i64";
      }
      default:
        this.warnings.push(`WASM compiler: expression kind '${e.kind}' at line ${e.line} fell back to 0`);
        bytes.push(0x42, 0x00);
        return "i64";
    }
  }

  private emitStmt(
    s: A.Stmt,
    bytes: number[],
    locals: Map<string, { idx: number; type: WType }>,
    nextLocalIdx: { n: number; extraTypes: number[] },
    inFunction: boolean,
    depth: { n: number },
    loops: WLoopTarget[],
    retType: WType,
  ): void {
    switch (s.kind) {
      case "FuncDef":
        return; // compiled separately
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
          bytes.push(0x21, ...encodeU32(loc.idx)); // local.set
        } else {
          let g = this.globalByName.get(s.name);
          if (!g) {
            const idx = this.globals.length;
            g = { type: inferred, idx };
            this.globals.push({ name: s.name, type: inferred, idx });
            this.globalByName.set(s.name, g);
          }
          bytes.push(0x24, ...encodeU32(g.idx)); // global.set
        }
        return;
      }
      case "Assign": {
        const loc = locals.get(s.name);
        if (loc) {
          const t = this.emitExpr(s.value, bytes, locals, inFunction);
          this.coerceTo(bytes, t, loc.type);
          bytes.push(0x21, ...encodeU32(loc.idx));
          return;
        }
        const g = this.globalByName.get(s.name);
        if (g) {
          const t = this.emitExpr(s.value, bytes, locals, inFunction);
          this.coerceTo(bytes, t, g.type);
          bytes.push(0x24, ...encodeU32(g.idx));
          return;
        }
        this.warnings.push(`WASM compiler: assignment to unknown '${s.name}' ignored`);
        return;
      }
      case "Print": {
        for (let i = 0; i < s.args.length; i++) {
          if (i > 0) bytes.push(0x10, 0x04); // call print_space (idx 4)
          const a = s.args[i];
          if (a.kind === "Str") {
            const loc = this.internStr(a.value);
            bytes.push(0x41, ...encodeS32(loc.ptr), 0x41, ...encodeS32(loc.len), 0x10, 0x03); // print_str (idx 3)
          } else {
            const t = this.emitExpr(a, bytes, locals, inFunction);
            if (t === "i64") bytes.push(0x10, 0x00); // print_i64
            else if (t === "f64") bytes.push(0x10, 0x01); // print_f64
            else if (t === "i32") bytes.push(0x10, 0x02); // print_bool
            else {
              // str pointer fallback: print as i64 or length unknown
              bytes.push(0xac, 0x10, 0x00);
            }
          }
        }
        bytes.push(0x10, 0x05); // print_nl (idx 5)
        return;
      }
      case "ExprStmt": {
        this.emitExpr(s.expr, bytes, locals, inFunction);
        bytes.push(0x1a); // drop
        return;
      }
      case "If": {
        const ct = this.emitExpr(s.cond, bytes, locals, inFunction);
        this.coerceTo(bytes, ct, "i32");
        bytes.push(0x04, WASM_VOID); // if void
        depth.n++;
        for (const st of s.then) this.emitStmt(st, bytes, locals, nextLocalIdx, inFunction, depth, loops, retType);
        if (s.orelse && s.orelse.length > 0) {
          bytes.push(0x05); // else
          for (const st of s.orelse) this.emitStmt(st, bytes, locals, nextLocalIdx, inFunction, depth, loops, retType);
        }
        depth.n--;
        bytes.push(0x0b); // end
        return;
      }
      case "While": {
        bytes.push(0x02, WASM_VOID); // block (break target)
        const breakDepth = depth.n;
        depth.n++;
        bytes.push(0x03, WASM_VOID); // loop (continue target)
        const continueDepth = depth.n;
        depth.n++;
        loops.push({ breakAbsDepth: breakDepth, continueAbsDepth: continueDepth });
        const ct = this.emitExpr(s.cond, bytes, locals, inFunction);
        this.coerceTo(bytes, ct, "i32");
        bytes.push(0x45, 0x0d, 0x01); // i32.eqz; br_if 1 (break outer block)
        for (const st of s.body) this.emitStmt(st, bytes, locals, nextLocalIdx, inFunction, depth, loops, retType);
        bytes.push(0x0c, 0x00); // br 0 (loop)
        loops.pop();
        depth.n -= 2;
        bytes.push(0x0b, 0x0b); // end loop; end block
        return;
      }
      case "Repeat": {
        const cntIdx = nextLocalIdx.n++;
        nextLocalIdx.extraTypes.push(WASM_I64);
        const ct = this.emitExpr(s.count, bytes, locals, inFunction);
        this.coerceTo(bytes, ct, "i64");
        bytes.push(0x21, ...encodeU32(cntIdx));

        bytes.push(0x02, WASM_VOID); // block
        const breakDepth = depth.n;
        depth.n++;
        bytes.push(0x03, WASM_VOID); // loop
        const continueDepth = depth.n;
        depth.n++;
        loops.push({ breakAbsDepth: breakDepth, continueAbsDepth: continueDepth });
        bytes.push(0x20, ...encodeU32(cntIdx), 0x42, 0x00, 0x57, 0x0d, 0x01); // cnt <= 0 -> br_if 1
        bytes.push(0x20, ...encodeU32(cntIdx), 0x42, 0x01, 0x7d, 0x21, ...encodeU32(cntIdx)); // cnt -= 1
        for (const st of s.body) this.emitStmt(st, bytes, locals, nextLocalIdx, inFunction, depth, loops, retType);
        bytes.push(0x0c, 0x00); // br 0
        loops.pop();
        depth.n -= 2;
        bytes.push(0x0b, 0x0b);
        return;
      }
      case "Break": {
        const lp = loops[loops.length - 1];
        if (lp) bytes.push(0x0c, ...encodeU32(depth.n - lp.breakAbsDepth - 1));
        return;
      }
      case "Continue": {
        const lp = loops[loops.length - 1];
        if (lp) bytes.push(0x0c, ...encodeU32(depth.n - lp.continueAbsDepth - 1));
        return;
      }
      case "Return": {
        if (retType !== "void") {
          if (s.value) {
            const t = this.emitExpr(s.value, bytes, locals, inFunction);
            this.coerceTo(bytes, t, retType);
          } else {
            bytes.push(0x42, 0x00);
          }
        }
        bytes.push(0x0f); // return
        return;
      }
      default:
        this.warnings.push(`WASM compiler: statement '${s.kind}' at line ${s.line} is not compiled natively`);
        return;
    }
  }

  build(prog: A.Program): { bytes: Uint8Array; text: string; warnings: string[] } {
    // 1. Collect function signatures
    let nextFuncIdx = this.importCount;
    for (const s of prog.body) {
      if (s.kind === "FuncDef") {
        const paramTypes: WType[] = s.params.map((_, i) => mapTypeAnn(s.paramTypes?.[i]) ?? "i64");
        const retType: WType = mapTypeAnn(s.returnType) ?? "i64";
        const sig: WFuncSig = {
          idx: nextFuncIdx++,
          name: s.name,
          params: s.params,
          paramTypes,
          retType,
          def: s,
        };
        this.funcs.push(sig);
        this.funcByName.set(s.name, sig);
      }
    }
    const mainIdx = nextFuncIdx++;

    // 2. Emit bodies (user funcs + main)
    const funcBodies: Array<{ locals: number[]; code: number[] }> = [];
    for (const sig of this.funcs) {
      const def = sig.def!;
      const locals = new Map<string, { idx: number; type: WType }>();
      for (let i = 0; i < def.params.length; i++) {
        locals.set(def.params[i], { idx: i, type: sig.paramTypes[i] });
      }
      const extra = { n: def.params.length, extraTypes: [] as number[] };
      const code: number[] = [];
      const depth = { n: 0 };
      const loops: WLoopTarget[] = [];
      for (const st of def.body) {
        this.emitStmt(st, code, locals, extra, true, depth, loops, sig.retType);
      }
      if (sig.retType === "f64") code.push(0x44, ...encodeF64(0));
      else if (sig.retType === "i32") code.push(0x41, 0x00);
      else code.push(0x42, 0x00);
      code.push(0x0b); // end
      funcBodies.push({ locals: extra.extraTypes, code });
    }

    // Main body
    const mainCode: number[] = [];
    const mainLocals = new Map<string, { idx: number; type: WType }>();
    const mainExtra = { n: 0, extraTypes: [] as number[] };
    const mainDepth = { n: 0 };
    const mainLoops: WLoopTarget[] = [];
    for (const st of prog.body) {
      this.emitStmt(st, mainCode, mainLocals, mainExtra, false, mainDepth, mainLoops, "void");
    }
    mainCode.push(0x0b);
    funcBodies.push({ locals: mainExtra.extraTypes, code: mainCode });

    // 3. Build Types section
    // Type indices:
    // 0: (i64)->()
    // 1: (f64)->()
    // 2: (i32)->()
    // 3: (i32, i32)->()
    // 4: ()->()
    // 5..: user functions
    const typeEntries: number[][] = [
      [0x60, 0x01, WASM_I64, 0x00],
      [0x60, 0x01, WASM_F64, 0x00],
      [0x60, 0x01, WASM_I32, 0x00],
      [0x60, 0x02, WASM_I32, WASM_I32, 0x00],
      [0x60, 0x00, 0x00],
    ];
    const userFuncTypeIndices: number[] = [];
    for (const sig of this.funcs) {
      const tIdx = typeEntries.length;
      const pBytes = sig.paramTypes.map(wtypeByte);
      typeEntries.push([0x60, ...encodeU32(pBytes.length), ...pBytes, 0x01, wtypeByte(sig.retType)]);
      userFuncTypeIndices.push(tIdx);
    }
    userFuncTypeIndices.push(4); // main: () -> ()

    // 4. Import section
    const importEntries: number[][] = [
      [...encodeStr("env"), ...encodeStr("print_i64"), 0x00, 0x00],
      [...encodeStr("env"), ...encodeStr("print_f64"), 0x00, 0x01],
      [...encodeStr("env"), ...encodeStr("print_bool"), 0x00, 0x02],
      [...encodeStr("env"), ...encodeStr("print_str"), 0x00, 0x03],
      [...encodeStr("env"), ...encodeStr("print_space"), 0x00, 0x04],
      [...encodeStr("env"), ...encodeStr("print_nl"), 0x00, 0x04],
    ];

    // 5. Function section
    const funcSectionPayload = encodeVec(userFuncTypeIndices.map((ti) => encodeU32(ti)));

    // 6. Memory section (1 page)
    const memSectionPayload = encodeVec([[0x00, 0x01]]);

    // 7. Global section
    const globalEntries: number[][] = this.globals.map((g) => {
      const init =
        g.type === "f64"
          ? [0x44, ...encodeF64(0), 0x0b]
          : g.type === "i32" || g.type === "str"
            ? [0x41, 0x00, 0x0b]
            : [0x42, 0x00, 0x0b];
      return [wtypeByte(g.type), 0x01, ...init];
    });

    // 8. Export section
    const exportEntries: number[][] = [
      [...encodeStr("memory"), 0x02, 0x00],
      [...encodeStr("main"), 0x00, ...encodeU32(mainIdx)],
    ];
    for (const sig of this.funcs) {
      exportEntries.push([...encodeStr(sig.name), 0x00, ...encodeU32(sig.idx)]);
    }

    // 9. Code section
    const codeEntries: number[][] = funcBodies.map((fb) => {
      const locVec = encodeVec(fb.locals.map((t) => [0x01, t]));
      const body = [...locVec, ...fb.code];
      return [...encodeU32(body.length), ...body];
    });

    // 10. Data section
    const dataEntries: number[][] = this.strings.map((st) => [
      0x00,
      0x41,
      ...encodeS32(st.ptr),
      0x0b,
      ...encodeU32(st.bytes.length),
      ...st.bytes,
    ]);

    const rawBytes: number[] = [
      0x00, 0x61, 0x73, 0x6d, // \0asm
      0x01, 0x00, 0x00, 0x00, // version 1
      ...encodeSection(1, encodeVec(typeEntries)),
      ...encodeSection(2, encodeVec(importEntries)),
      ...encodeSection(3, funcSectionPayload),
      ...encodeSection(5, memSectionPayload),
      ...(globalEntries.length > 0 ? encodeSection(6, encodeVec(globalEntries)) : []),
      ...encodeSection(7, encodeVec(exportEntries)),
      ...encodeSection(10, encodeVec(codeEntries)),
      ...(dataEntries.length > 0 ? encodeSection(11, encodeVec(dataEntries)) : []),
    ];

    const watLines: string[] = [
      "(module",
      '  (import "env" "print_i64" (func $print_i64 (param i64)))',
      '  (import "env" "print_f64" (func $print_f64 (param f64)))',
      '  (import "env" "print_bool" (func $print_bool (param i32)))',
      '  (import "env" "print_str" (func $print_str (param i32 i32)))',
      '  (import "env" "print_space" (func $print_space))',
      '  (import "env" "print_nl" (func $print_nl))',
      '  (memory (export "memory") 1)',
      ...this.globals.map((g) => `  (global $${g.name} (mut ${g.type === "str" ? "i32" : g.type}) (${g.type === "f64" ? "f64.const 0" : g.type === "i32" || g.type === "str" ? "i32.const 0" : "i64.const 0"}))`),
      ...this.funcs.map(
        (f) =>
          `  (func $${f.name} (export "${f.name}") ${f.params.map((p, i) => `(param $${p} ${f.paramTypes[i] === "str" ? "i32" : f.paramTypes[i]})`).join(" ")} (result ${f.retType === "str" ? "i32" : f.retType}))`,
      ),
      '  (func $main (export "main") ...)',
      ")",
    ];

    return {
      bytes: new Uint8Array(rawBytes),
      text: watLines.join("\n"),
      warnings: this.warnings,
    };
  }
}

export function compileToWasm(prog: A.Program): { bytes: Uint8Array; text: string; warnings: string[] } {
  return new WasmBuilder().build(prog);
}

export async function runWasmBytes(bytes: Uint8Array): Promise<{ stdout: string; error?: string }> {
  const stdoutLines: string[] = [];
  let curLine = "";
  let mem: WebAssembly.Memory | null = null;
  const dec = new TextDecoder("utf-8");

  const imports = {
    env: {
      print_i64: (v: bigint) => {
        curLine += v.toString();
      },
      print_f64: (v: number) => {
        curLine += Number.isInteger(v) ? `${v}.0` : String(v);
      },
      print_bool: (v: number) => {
        curLine += v ? "adier" : "miriambo";
      },
      print_str: (ptr: number, len: number) => {
        if (mem) {
          curLine += dec.decode(new Uint8Array(mem.buffer, ptr, len));
        }
      },
      print_space: () => {
        curLine += " ";
      },
      print_nl: () => {
        stdoutLines.push(curLine);
        curLine = "";
      },
    },
  };

  try {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const mod = await WebAssembly.compile(ab);
    const inst = await WebAssembly.instantiate(mod, imports);
    const exports = inst.exports as { memory?: WebAssembly.Memory; main?: () => void };
    mem = exports.memory ?? null;
    if (exports.main) exports.main();
    if (curLine.length > 0) stdoutLines.push(curLine);
    return { stdout: stdoutLines.length > 0 ? stdoutLines.join("\n") + "\n" : "" };
  } catch (ex) {
    return {
      stdout: stdoutLines.join("\n"),
      error: ex instanceof Error ? ex.message : String(ex),
    };
  }
}

export function compileToC(prog: A.Program): { code: string; warnings: string[] } {
  const warnings: string[] = [];
  const fnLines: string[] = [];
  const mainLines: string[] = [];
  const env = new Map<string, string>();
  let tmpId = 0;

  const infer = (e: A.Expr, loc: Map<string, string>): string => {
    if (e.kind === "Num") return typeof e.value === "bigint" ? "int64_t" : "double";
    if (e.kind === "Bool") return "bool";
    if (e.kind === "Str") return "const char*";
    if (e.kind === "Name") return loc.get(e.name) ?? env.get(e.name) ?? "int64_t";
    if (e.kind === "Unary") return e.op === "not" ? "bool" : infer(e.operand, loc);
    if (e.kind === "Binary") {
      if (["==", "!=", "<", ">", "<=", ">=", "and", "or"].includes(e.op)) return "bool";
      if (e.op === "/") return "double";
      return infer(e.left, loc) === "double" || infer(e.right, loc) === "double" ? "double" : "int64_t";
    }
    return "int64_t";
  };

  const mapCType = (ann?: string | null): string | null => {
    if (!ann) return null;
    if (ann === "int" || ann === "namba_lilo") return "int64_t";
    if (ann === "float" || ann === "ratong") return "double";
    if (ann === "bool" || ann === "adier_miriambo") return "bool";
    if (ann === "string" || ann === "wach") return "const char*";
    return null;
  };

  const cExpr = (e: A.Expr, loc: Map<string, string>): string => {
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
        if (e.op === "and") return `(${l} && ${r})`;
        if (e.op === "or") return `(${l} || ${r})`;
        if (e.op === "//") return `((int64_t)${l} / (int64_t)${r})`;
        if (e.op === "/") return `((double)${l} / (double)${r})`;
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

  const cStmts = (stmts: A.Stmt[], out: string[], ind: string, loc: Map<string, string>) => {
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
          for (let i = 0; i < s.args.length; i++) {
            const a = s.args[i];
            const t = infer(a, loc);
            const sp = i > 0 ? " " : "";
            if (t === "const char*") out.push(`${ind}printf("${sp}%s", ${cExpr(a, loc)});`);
            else if (t === "double") out.push(`${ind}printf("${sp}%g", (double)${cExpr(a, loc)});`);
            else if (t === "bool") out.push(`${ind}printf("${sp}%s", (${cExpr(a, loc)}) ? "adier" : "miriambo");`);
            else out.push(`${ind}printf("${sp}%lld", (long long)${cExpr(a, loc)});`);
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
      const loc = new Map<string, string>();
      const params = s.params.map((p, i) => {
        const pt = mapCType(s.paramTypes?.[i]) ?? "int64_t";
        loc.set(p, pt);
        return `${pt} ${p}`;
      });
      fnLines.push(`${rt} ${s.name}(${params.join(", ")}) {`);
      cStmts(s.body, fnLines, "    ", loc);
      fnLines.push("    return 0;\n}");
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
    "",
  ]
    .filter((l, idx, arr) => !(l === "" && arr[idx - 1] === ""))
    .join("\n");

  return { code, warnings };
}

function llvmEscapeBytes(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) {
    if (b === 0x22) out += "\\22";
    else if (b === 0x5c) out += "\\5C";
    else if (b >= 32 && b <= 126) out += String.fromCharCode(b);
    else out += "\\" + b.toString(16).toUpperCase().padStart(2, "0");
  }
  return out;
}

function llvmSafeIdent(name: string): string {
  return name.replace(/[^A-Za-z0-9_$.]/g, "_");
}

export function compileToLLVM(prog: A.Program): { ir: string; warnings: string[] } {
  const warnings: string[] = [];
  const strDecls: string[] = [
    '@.fmt_i64 = private unnamed_addr constant [5 x i8] c"%lld\\00"',
    '@.fmt_str = private unnamed_addr constant [3 x i8] c"%s\\00"',
    '@.str_true = private unnamed_addr constant [6 x i8] c"adier\\00"',
    '@.str_false = private unnamed_addr constant [9 x i8] c"miriambo\\00"',
  ];
  let strIdx = 0;
  const irFuncs: string[] = [];

  const isBoolExpr = (e: A.Expr, boolVars: Set<string>): boolean => {
    if (e.kind === "Bool") return true;
    if (e.kind === "Name") return boolVars.has(e.name);
    if (e.kind === "Unary" && e.op === "not") return true;
    if (
      e.kind === "Binary" &&
      ["==", "!=", "<", ">", "<=", ">=", "and", "or"].includes(e.op)
    ) {
      return true;
    }
    return false;
  };

  const emitFnIR = (name: string, params: string[], body: A.Stmt[], isMain: boolean) => {
    const allocas: string[] = [];
    const lines: string[] = [];
    let reg = 0;
    let lbl = 0;
    let terminated = false;
    const vars = new Map<string, string>();
    const boolVars = new Set<string>();
    const nextReg = () => `%t${reg++}`;
    const nextLbl = (prefix: string) => `${prefix}.${lbl++}`;
    const safeName = llvmSafeIdent(name);

    const startBlock = (label: string) => {
      lines.push(`${label}:`);
      terminated = false;
    };

    const ensureVar = (vName: string): string => {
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

    const evalIR = (e: A.Expr): string => {
      if (e.kind === "Num") {
        return String(typeof e.value === "bigint" ? e.value : Math.trunc(e.value));
      }
      if (e.kind === "Bool") return e.value ? "1" : "0";
      if (e.kind === "Null") return "0";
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
        const arith: Record<string, string> = {
          "+": "add",
          "-": "sub",
          "*": "mul",
          "//": "sdiv",
          "/": "sdiv",
          "%": "srem",
        };
        if (arith[e.op]) {
          lines.push(`  ${out} = ${arith[e.op]} i64 ${l}, ${r}`);
          return out;
        }
        const cmp: Record<string, string> = {
          "==": "eq",
          "!=": "ne",
          "<": "slt",
          ">": "sgt",
          "<=": "sle",
          ">=": "sge",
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

    const emitPrintBool = (vReg: string) => {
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

    const stmtsIR = (stmts: A.Stmt[], breakLbl?: string, contLbl?: string) => {
      for (const s of stmts) {
        if (s.kind === "FuncDef") continue;
        if (terminated) break;
        if (s.kind === "Let") {
          const val = evalIR(s.value);
          const ptr = ensureVar(s.name);
          if (isBoolExpr(s.value, boolVars)) boolVars.add(s.name);
          else boolVars.delete(s.name);
          lines.push(`  store i64 ${val}, i64* ${ptr}`);
        } else if (s.kind === "Assign") {
          const val = evalIR(s.value);
          const ptr = vars.get(s.name);
          if (isBoolExpr(s.value, boolVars)) boolVars.add(s.name);
          else boolVars.delete(s.name);
          if (ptr) lines.push(`  store i64 ${val}, i64* ${ptr}`);
        } else if (s.kind === "ExprStmt") {
          evalIR(s.expr);
        } else if (s.kind === "Print") {
          for (let idx = 0; idx < s.args.length; idx++) {
            if (idx > 0) lines.push("  call i32 @putchar(i32 32)");
            const a = s.args[idx];
            if (a.kind === "Str") {
              const sName = `@.str.${strIdx++}`;
              const bytes = Buffer.from(a.value, "utf-8");
              const escaped = llvmEscapeBytes(bytes);
              strDecls.push(
                `${sName} = private unnamed_addr constant [${bytes.length + 1} x i8] c"${escaped}\\00"`,
              );
              const p1 = nextReg();
              const p2 = nextReg();
              lines.push(`  ${p1} = getelementptr [3 x i8], [3 x i8]* @.fmt_str, i32 0, i32 0`);
              lines.push(
                `  ${p2} = getelementptr [${bytes.length + 1} x i8], [${bytes.length + 1} x i8]* ${sName}, i32 0, i32 0`,
              );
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
          if (!thenTerm) lines.push(`  br label %${lEnd}`);
          let elseTerm = false;
          if (s.orelse) {
            startBlock(lElse);
            stmtsIR(s.orelse, breakLbl, contLbl);
            elseTerm = terminated;
            if (!elseTerm) lines.push(`  br label %${lEnd}`);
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
          if (!terminated) lines.push(`  br label %${lCond}`);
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
          if (!terminated) lines.push(`  br label %${lStep}`);
          startBlock(lStep);
          const c2 = nextReg();
          const cNext = nextReg();
          lines.push(`  ${c2} = load i64, i64* ${cntPtr}`);
          lines.push(`  ${cNext} = sub i64 ${c2}, 1`);
          lines.push(`  store i64 ${cNext}, i64* ${cntPtr}`);
          lines.push(`  br label %${lCond}`);
          startBlock(lEnd);
        } else if (
          s.kind === "For" &&
          s.iterable.kind === "Call" &&
          s.iterable.callee.kind === "Name" &&
          (s.iterable.callee.name === "tong" || s.iterable.callee.name === "range") &&
          s.iterable.args.length === 1
        ) {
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
          if (!terminated) lines.push(`  br label %${lStep}`);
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

    const header = isMain
      ? "define i32 @main() {"
      : `define i64 @${safeName}(${params.map((p) => `i64 %arg_${llvmSafeIdent(p)}`).join(", ")}) {`;
    irFuncs.push([header, "entry:", ...allocas, ...lines, "}"].join("\n"));
  };

  for (const s of prog.body) {
    if (s.kind === "FuncDef") emitFnIR(s.name, s.params, s.body, false);
  }
  emitFnIR("main", [], prog.body, true);

  const ir = [
    "; ModuleID = 'abuya_module'",
    "declare i32 @printf(i8*, ...)",
    "declare i32 @putchar(i32)",
    ...strDecls,
    "",
    ...irFuncs,
    "",
  ].join("\n");

  return { ir, warnings };
}

export interface LlvmValidationResult {
  available: boolean;
  verified: boolean;
  tools: string[];
  stdout?: string;
  exitCode?: number;
  error?: string;
}

export function validateLLVMIR(
  ir: string,
  options: { execute?: boolean; compileNative?: boolean; timeoutMs?: number } = {},
): LlvmValidationResult {
  const timeout = options.timeoutMs ?? 5000;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "abuya-llvm-"));
  const llPath = path.join(tmpDir, "module.ll");
  const bcPath = path.join(tmpDir, "module.bc");
  const binPath = path.join(tmpDir, "module.out");
  const tools: string[] = [];

  try {
    fs.writeFileSync(llPath, ir, "utf-8");
    try {
      execFileSync("llvm-as", [llPath, "-o", bcPath], { stdio: "pipe", timeout });
      tools.push("llvm-as");
    } catch (err: unknown) {
      const e = err as { code?: string; stderr?: Buffer };
      if (e.code === "ENOENT") {
        return { available: false, verified: false, tools: [], error: "llvm-as not installed in PATH" };
      }
      return {
        available: true,
        verified: false,
        tools,
        error: e.stderr?.toString("utf-8").trim() || String(err),
      };
    }

    try {
      execFileSync("opt", ["-verify", bcPath, "-o", "/dev/null"], { stdio: "pipe", timeout });
      tools.push("opt");
    } catch (err: unknown) {
      const e = err as { code?: string; stderr?: Buffer };
      if (e.code !== "ENOENT") {
        return {
          available: true,
          verified: false,
          tools,
          error: e.stderr?.toString("utf-8").trim() || String(err),
        };
      }
    }

    let stdout: string | undefined;
    let exitCode: number | undefined;

    if (options.execute) {
      try {
        stdout = execFileSync("lli", [bcPath], { encoding: "utf-8", timeout, stdio: ["ignore", "pipe", "pipe"] });
        exitCode = 0;
        tools.push("lli");
      } catch (err: unknown) {
        const e = err as { code?: string; status?: number; stderr?: Buffer };
        if (e.code !== "ENOENT") {
          return {
            available: true,
            verified: true,
            tools,
            exitCode: e.status ?? 1,
            error: e.stderr?.toString("utf-8").trim() || String(err),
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
      } catch (err: unknown) {
        const e = err as { code?: string; stderr?: Buffer };
        if (e.code !== "ENOENT") {
          return {
            available: true,
            verified: false,
            tools,
            error: e.stderr?.toString("utf-8").trim() || String(err),
          };
        }
      }
    }

    return { available: true, verified: true, tools, stdout, exitCode };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
