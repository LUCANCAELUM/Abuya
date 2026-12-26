import fs from "node:fs";
import path from "node:path";
import * as A from "./ast.js";
import { AbuyaError, type DiagnosticInfo, type StackFrame } from "./errors.js";
import { runtimeHintFor } from "./interpreter.js";
import { I64_MAX, I64_MIN, loadBuiltinAliases, loadBuiltins, tokenize } from "./lexer.js";
import { parse } from "./parser.js";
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
  Builtin,
  Chan,
  ClassObj,
  ConcurrencyTracker,
  Env,
  FunctionObj,
  Instance,
  InterfaceObj,
  ModuleObj,
  NodeEndpoint,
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
import { Analyzer } from "./semantic.js";
import { makeModule, type InterpContext } from "./stdlib.js";

export type OpCode =
  | "PUSH_CONST"
  | "PUSH_NULL"
  | "PUSH_TRUE"
  | "PUSH_FALSE"
  | "POP"
  | "DUP"
  | "LOAD"
  | "DEFINE"
  | "STORE"
  | "ENTER_SCOPE"
  | "EXIT_SCOPE"
  | "BUILD_LIST"
  | "BUILD_TUPLE"
  | "BUILD_SET"
  | "BUILD_MAP"
  | "GET_INDEX"
  | "SET_INDEX"
  | "GET_MEMBER"
  | "SET_MEMBER"
  | "UNARY"
  | "BINARY"
  | "CALL"
  | "AWAIT"
  | "PRINT"
  | "JUMP"
  | "JUMP_IF_FALSE"
  | "JUMP_IF_TRUE"
  | "UNWIND_JUMP"
  | "SETUP_TRY"
  | "POP_TRY"
  | "END_FINALLY"
  | "THROW"
  | "RETURN"
  | "YIELD"
  | "MAKE_FUNC"
  | "MAKE_CLASS"
  | "MAKE_INTERFACE"
  | "IMPORT"
  | "GET_ITER"
  | "FOR_ITER"
  | "END_ITER"
  | "MATCH_CHECK"
  | "HALT";

export interface VmFuncProto {
  name: string;
  params: string[];
  defaults: Array<BytecodeChunk | null>;
  async: boolean;
  isGenerator: boolean;
  chunk: BytecodeChunk;
}

export interface Instr {
  op: OpCode;
  arg?: unknown;
  line: number;
  col: number;
}

export interface BytecodeChunk {
  name: string;
  code: Instr[];
  consts: AbuyaVal[];
  protos: VmFuncProto[];
}

class VmClosure {
  constructor(public readonly proto: VmFuncProto, public readonly env: Env) {}
}

class VmBoundMethod {
  constructor(public readonly inst: Instance, public readonly fn: VmClosure) {}
}

interface TryFrame {
  catchIp: number | null;
  catchVar: string | null;
  finallyIp: number | null;
  stackDepth: number;
  iterDepth: number;
  env: Env;
}

type PendingAction =
  | { kind: "none" }
  | { kind: "return"; val: AbuyaVal }
  | { kind: "throw"; thrown: unknown; value: AbuyaVal }
  | { kind: "jump"; target: number; targetTryDepth: number; targetIterDepth: number };

interface LoopContext {
  breakJumps: number[];
  continueTargets: number[];
  scopeDepth: number;
  tryDepth: number;
  iterDepth: number;
}

const DHOLUO_OP_NAMES: Record<OpCode, string> = {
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
  HALT: "CHUNG",
};

function hasYieldVm(stmts: A.Stmt[]): boolean {
  for (const s of stmts) {
    if (s.kind === "Yield") return true;
    if (s.kind === "SeqBlock" && hasYieldVm(s.body)) return true;
    if (s.kind === "If" && (hasYieldVm(s.then) || (s.orelse && hasYieldVm(s.orelse)))) return true;
    if ((s.kind === "While" || s.kind === "Repeat" || s.kind === "For") && hasYieldVm(s.body)) return true;
    if (
      s.kind === "Try" &&
      (hasYieldVm(s.body) || (s.handler && hasYieldVm(s.handler)) || (s.final && hasYieldVm(s.final)))
    ) {
      return true;
    }
    if (s.kind === "Match" && s.cases.some(([, b]) => hasYieldVm(b))) return true;
  }
  return false;
}

class Compiler {
  readonly code: Instr[] = [];
  readonly consts: AbuyaVal[] = [];
  readonly protos: VmFuncProto[] = [];
  private loops: LoopContext[] = [];
  private scopeDepth = 0;
  private tryDepth = 0;
  private iterDepth = 0;

  constructor(private readonly name: string) {}

  private addConst(v: AbuyaVal): number {
    for (let i = 0; i < this.consts.length; i++) {
      const c = this.consts[i];
      if (typeof c === typeof v && c === v) return i;
    }
    this.consts.push(v);
    return this.consts.length - 1;
  }

  private emit(op: OpCode, line: number, col: number, arg?: unknown): number {
    this.code.push({ op, arg, line, col });
    return this.code.length - 1;
  }

  private patch(idx: number, target: number): void {
    const ins = this.code[idx];
    if (ins.op === "UNWIND_JUMP") {
      (ins.arg as { target: number }).target = target;
    } else {
      ins.arg = target;
    }
  }

  private hoistFuncs(stmts: A.Stmt[]): void {
    for (const st of stmts) {
      if (st.kind === "FuncDef") {
        const idx = this.compileFuncDef(st);
        this.emit("MAKE_FUNC", st.line, st.col, idx);
      }
    }
  }

  compileProgram(prog: A.Program): BytecodeChunk {
    this.hoistFuncs(prog.body);
    for (const s of prog.body) {
      this.compileStmt(s);
    }
    this.emit("HALT", prog.line || 1, prog.col || 1);
    return { name: this.name, code: this.code, consts: this.consts, protos: this.protos };
  }

  compileExprChunk(expr: A.Expr, name: string): BytecodeChunk {
    this.compileExpr(expr);
    this.emit("RETURN", expr.line, expr.col);
    return { name, code: this.code, consts: this.consts, protos: this.protos };
  }

  private compileFuncDef(s: A.FuncDef): number {
    const sub = new Compiler(`tich ${s.name}`);
    sub.hoistFuncs(s.body);
    for (const st of s.body) sub.compileStmt(st);
    sub.emit("PUSH_NULL", s.line, s.col);
    sub.emit("RETURN", s.line, s.col);
    const defaults: Array<BytecodeChunk | null> = s.defaults.map((d, idx) =>
      d ? new Compiler(`default:${s.name}:${idx}`).compileExprChunk(d, `default:${idx}`) : null,
    );
    const proto: VmFuncProto = {
      name: s.name,
      params: s.params,
      defaults,
      async: Boolean(s.async),
      isGenerator: hasYieldVm(s.body),
      chunk: { name: `tich ${s.name}`, code: sub.code, consts: sub.consts, protos: sub.protos },
    };
    this.protos.push(proto);
    return this.protos.length - 1;
  }

  private compileBlock(stmts: A.Stmt[], line: number, col: number, scoped = true): void {
    if (scoped) {
      this.scopeDepth++;
      this.emit("ENTER_SCOPE", line, col);
    }
    this.hoistFuncs(stmts);
    for (const st of stmts) this.compileStmt(st);
    if (scoped) {
      this.scopeDepth--;
      this.emit("EXIT_SCOPE", line, col);
    }
  }

  private compileStmt(s: A.Stmt): void {
    switch (s.kind) {
      case "Program":
        this.hoistFuncs(s.body);
        for (const st of s.body) this.compileStmt(st);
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
        for (const a of s.args) this.compileExpr(a);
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
        const loop: LoopContext = {
          breakJumps: [],
          continueTargets: [],
          scopeDepth: this.scopeDepth,
          tryDepth: this.tryDepth,
          iterDepth: this.iterDepth,
        };
        this.loops.push(loop);
        this.compileExpr(s.cond);
        const jEnd = this.emit("JUMP_IF_FALSE", s.line, s.col, 0);
        this.compileBlock(s.body, s.line, s.col);
        for (const cIdx of loop.continueTargets) this.patch(cIdx, start);
        this.emit("JUMP", s.line, s.col, start);
        const after = this.code.length;
        this.patch(jEnd, after);
        for (const bIdx of loop.breakJumps) this.patch(bIdx, after);
        this.loops.pop();
        return;
      }
      case "Repeat": {
        const counterName = `__kendo_n_${this.code.length}`;
        this.compileExpr(s.count);
        this.emit("DEFINE", s.line, s.col, { name: counterName, isConst: false, isRepeat: true });
        const start = this.code.length;
        const loop: LoopContext = {
          breakJumps: [],
          continueTargets: [],
          scopeDepth: this.scopeDepth,
          tryDepth: this.tryDepth,
          iterDepth: this.iterDepth,
        };
        this.loops.push(loop);
        this.emit("LOAD", s.line, s.col, counterName);
        this.emit("PUSH_CONST", s.line, s.col, this.addConst(0n));
        this.emit("BINARY", s.line, s.col, ">");
        const jEnd = this.emit("JUMP_IF_FALSE", s.line, s.col, 0);
        this.compileBlock(s.body, s.line, s.col);
        const stepIp = this.code.length;
        for (const cIdx of loop.continueTargets) this.patch(cIdx, stepIp);
        this.emit("LOAD", s.line, s.col, counterName);
        this.emit("PUSH_CONST", s.line, s.col, this.addConst(1n));
        this.emit("BINARY", s.line, s.col, "-");
        this.emit("STORE", s.line, s.col, counterName);
        this.emit("JUMP", s.line, s.col, start);
        const after = this.code.length;
        this.patch(jEnd, after);
        for (const bIdx of loop.breakJumps) this.patch(bIdx, after);
        this.loops.pop();
        return;
      }
      case "For": {
        this.compileExpr(s.iterable);
        this.emit("GET_ITER", s.line, s.col);
        this.iterDepth++;
        const loop: LoopContext = {
          breakJumps: [],
          continueTargets: [],
          scopeDepth: this.scopeDepth,
          tryDepth: this.tryDepth,
          iterDepth: this.iterDepth,
        };
        this.loops.push(loop);
        const iterStart = this.code.length;
        const iterJump = this.emit("FOR_ITER", s.line, s.col, { varName: s.var, endIp: 0 });
        this.compileBlock(s.body, s.line, s.col);
        for (const cIdx of loop.continueTargets) this.patch(cIdx, iterStart);
        this.emit("JUMP", s.line, s.col, iterStart);
        const endIterIp = this.code.length;
        (this.code[iterJump].arg as { endIp: number }).endIp = endIterIp;
        for (const bIdx of loop.breakJumps) this.patch(bIdx, endIterIp);
        this.emit("END_ITER", s.line, s.col);
        this.iterDepth--;
        this.loops.pop();
        return;
      }
      case "Break": {
        const curLoop = this.loops[this.loops.length - 1];
        if (curLoop) {
          if (this.tryDepth > curLoop.tryDepth) {
            curLoop.breakJumps.push(
              this.emit("UNWIND_JUMP", s.line, s.col, {
                target: 0,
                targetTryDepth: curLoop.tryDepth,
                targetIterDepth: curLoop.iterDepth,
              }),
            );
          } else {
            for (let d = this.scopeDepth; d > curLoop.scopeDepth; d--) {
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
            curLoop.continueTargets.push(
              this.emit("UNWIND_JUMP", s.line, s.col, {
                target: 0,
                targetTryDepth: curLoop.tryDepth,
                targetIterDepth: curLoop.iterDepth,
              }),
            );
          } else {
            for (let d = this.scopeDepth; d > curLoop.scopeDepth; d--) {
              this.emit("EXIT_SCOPE", s.line, s.col);
            }
            curLoop.continueTargets.push(this.emit("JUMP", s.line, s.col, 0));
          }
        }
        return;
      }
      case "Return":
        if (s.value) this.compileExpr(s.value);
        else this.emit("PUSH_NULL", s.line, s.col);
        this.emit("RETURN", s.line, s.col);
        return;
      case "Yield":
        if (s.value) this.compileExpr(s.value);
        else this.emit("PUSH_NULL", s.line, s.col);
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
          methodIdxs,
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
          finallyIp: null,
        });
        this.tryDepth++;
        this.compileBlock(s.body, s.line, s.col);
        this.emit("POP_TRY", s.line, s.col);
        const jumpsToEnd: number[] = [];
        jumpsToEnd.push(this.emit("JUMP", s.line, s.col, 0));
        if (s.handler) {
          const catchIp = this.code.length;
          (this.code[setupIdx].arg as { catchIp: number | null }).catchIp = catchIp;
          this.compileBlock(s.handler, s.line, s.col, true);
          this.emit("POP_TRY", s.line, s.col);
          jumpsToEnd.push(this.emit("JUMP", s.line, s.col, 0));
        }
        this.tryDepth--;
        if (s.final) {
          const finallyIp = this.code.length;
          (this.code[setupIdx].arg as { finallyIp: number | null }).finallyIp = finallyIp;
          for (const j of jumpsToEnd) this.patch(j, finallyIp);
          this.compileBlock(s.final, s.line, s.col, true);
          this.emit("END_FINALLY", s.line, s.col);
        } else {
          const endIp = this.code.length;
          for (const j of jumpsToEnd) this.patch(j, endIp);
        }
        return;
      }
      case "Match": {
        this.compileExpr(s.subject);
        const endJumps: number[] = [];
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
        for (const j of endJumps) this.patch(j, after);
        return;
      }
    }
  }

  private compileExpr(e: A.Expr): void {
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
        for (const it of e.items) this.compileExpr(it);
        this.emit("BUILD_LIST", e.line, e.col, e.items.length);
        return;
      case "TupleLit":
        for (const it of e.items) this.compileExpr(it);
        this.emit("BUILD_TUPLE", e.line, e.col, e.items.length);
        return;
      case "SetLit":
        for (const it of e.items) this.compileExpr(it);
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
        for (const a of e.args) this.compileExpr(a);
        this.emit("CALL", e.line, e.col, e.args.length);
        return;
      case "Await":
        this.compileExpr(e.expr);
        this.emit("AWAIT", e.line, e.col);
        return;
    }
  }
}

export function compileToBytecode(prog: A.Program, name = "main.abu"): BytecodeChunk {
  return new Compiler(name).compileProgram(prog);
}

export function disassemble(chunk: BytecodeChunk, indent = ""): string {
  const lines: string[] = [];
  lines.push(`${indent}=== BUK MAR ${chunk.name} (${chunk.code.length} chike) ===`);
  for (let i = 0; i < chunk.code.length; i++) {
    const ins = chunk.code[i];
    const opLuo = DHOLUO_OP_NAMES[ins.op] ?? ins.op;
    let argStr = "";
    if (ins.op === "PUSH_CONST" && typeof ins.arg === "number") {
      argStr = show(chunk.consts[ins.arg]);
    } else if (ins.arg !== undefined) {
      if (typeof ins.arg === "object" && ins.arg !== null) {
        argStr = JSON.stringify(ins.arg, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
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
  return lines.join("\n");
}

interface IterState {
  items?: AbuyaVal[];
  idx: number;
  stream?: AbuyaStream;
}

export class BytecodeVM {
  readonly out: (line: string) => void;
  readonly builtinEnv = new Env();
  readonly globals: Env;
  baseDir = process.cwd();
  moduleCache = new Map<string, ModuleObj>();
  loading: string[] = [];
  permissions = new Set<string>();
  nodeRegistry = new Map<string, AbuyaActor | Chan>();
  private tracker = new ConcurrencyTracker();
  private taskId = 1;
  private heldMutexes = new Set<AbuyaMutex>();
  private actorErrors = new WeakMap<Chan, string>();
  private depth = 0;
  private stackFrames: StackFrame[] = [];
  private steps = 0;
  private deadline: number;
  private timeoutSec: number;

  constructor(out?: (line: string) => void, timeoutSec = 5.0) {
    this.out = out ?? ((s) => process.stdout.write(s + "\n"));
    this.globals = new Env(this.builtinEnv, "Globals");
    this.timeoutSec = timeoutSec;
    this.deadline =
      timeoutSec > 0 && Number.isFinite(timeoutSec) ? Date.now() + timeoutSec * 1000 : Number.MAX_SAFE_INTEGER;
    this.initBuiltins();
  }

  private assertSafe(obj: object, desc: string, pos: A.Pos = { line: 0, col: 0 }): void {
    try {
      this.tracker.assertSafeMutation(obj, this.taskId, this.heldMutexes, desc);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw this.err(pos, msg);
    }
  }

  private async tick(): Promise<void> {
    this.steps++;
    if ((this.steps & 2047) === 0) {
      if (Date.now() > this.deadline) throw new TimeoutSig(this.timeoutSec);
      await new Promise<void>((r) => setImmediate(r));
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

  private initBuiltins(): void {
    const bad = (name: string, v: AbuyaVal): never => {
      throw new AbuyaError("runtime", `${name} does not accept ${tname(v)}`, 0, 0);
    };
    const needCallable = (fn: AbuyaVal, name: string): void => {
      if (!(fn instanceof VmClosure || fn instanceof VmBoundMethod || fn instanceof Builtin || fn instanceof FunctionObj || fn instanceof BoundMethod)) {
        throw new AbuyaError("runtime", `'${name}' needs a callable function, got ${tname(fn)}`, 0, 0);
      }
    };
    const seqItems = (name: string, v: AbuyaVal): AbuyaVal[] => {
      if (Array.isArray(v)) return v.slice();
      if (typeof v === "string") return Array.from(v);
      if (v instanceof AbuyaTuple) return v.items.slice();
      if (v instanceof AbuyaSet) return v.values();
      return bad(name, v);
    };
    const extremum = (name: string, a: AbuyaVal[], dir: -1 | 1): AbuyaVal => {
      const items =
        a.length === 1 && (Array.isArray(a[0]) || a[0] instanceof AbuyaTuple)
          ? Array.isArray(a[0])
            ? a[0]
            : a[0].items
          : a;
      if (items.length === 0) throw new AbuyaError("runtime", `${name} needs at least one value`, 0, 0);
      const allStr = items.every((x) => typeof x === "string");
      const allNums = items.every((x) => isNum(x));
      if (!allStr && !allNums) throw new AbuyaError("runtime", `${name} needs all numbers or all strings`, 0, 0);
      let best = items[0];
      for (let i = 1; i < items.length; i++) {
        const cur = items[i];
        const cmp = allStr
          ? (cur as string) < (best as string)
            ? -1
            : (cur as string) > (best as string)
              ? 1
              : 0
          : typeof cur === "bigint" && typeof best === "bigint"
            ? cur < best
              ? -1
              : cur > best
                ? 1
                : 0
            : toFloat(cur as number | bigint) < toFloat(best as number | bigint)
              ? -1
              : toFloat(cur as number | bigint) > toFloat(best as number | bigint)
                ? 1
                : 0;
        if (cmp === dir) best = cur;
      }
      return best;
    };

    const impl: Record<string, (args: AbuyaVal[]) => AbuyaVal | Promise<AbuyaVal>> = {
      len: (a) => {
        const v = a[0];
        if (Array.isArray(v) || typeof v === "string") return BigInt(v.length);
        if (v instanceof AbuyaTuple) return BigInt(v.items.length);
        if (v instanceof AbuyaMap || v instanceof AbuyaSet) return BigInt(v.size);
        return bad("kwan", v);
      },
      push: (a) => {
        if (Array.isArray(a[0])) {
          this.assertSafe(a[0], "list");
          a[0].push(a[1]);
          return null;
        }
        if (a[0] instanceof AbuyaSet) {
          if (!validKey(a[1])) throw new AbuyaError("runtime", "set element must be int, string or tuple of those", 0, 0);
          this.assertSafe(a[0], "set");
          a[0].add(a[1]);
          return null;
        }
        return bad("medi", a[0]);
      },
      set: (a) => {
        let items: AbuyaVal[] = [];
        if (a.length > 0) items = seqItems("kanyakla", a[0]);
        if (!items.every(validKey)) throw new AbuyaError("runtime", "set element must be int, string or tuple of those", 0, 0);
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
        const task = new Task();
        const child = this.fork();
        this.tracker.activeTasks++;
        task.promise = (async () => {
          try {
            task.result = await child.callAny(fn, args, { line: 0, col: 0 });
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
      },
      join: async (a) => {
        const t = a[0];
        if (!(t instanceof Task)) return bad("riwo_tich", t);
        if (t.promise) await t.promise;
        if (t.error !== null) throw new AbuyaError("runtime", `task failed: ${t.error}`, 0, 0);
        return t.result;
      },
      chan: (a) => {
        const ms = a.length > 0 ? a[0] : 0n;
        if (typeof ms !== "bigint") return bad("yo_oro", ms);
        return new Chan(Number(ms));
      },
      send: async (a) => {
        if (!(a[0] instanceof Chan)) return bad("or_e_yo", a[0]);
        await a[0].send(a[1]);
        return null;
      },
      recv: async (a) => {
        if (!(a[0] instanceof Chan)) return bad("yud_e_yo", a[0]);
        return await a[0].recv();
      },
      close: (a) => {
        if (!(a[0] instanceof Chan)) return bad("lor_yo", a[0]);
        a[0].close();
        return null;
      },
      mutex: () => new AbuyaMutex(),
      implements: (a) =>
        a[0] instanceof Instance && a[1] instanceof InterfaceObj && a[0].cls.allIfaces().includes(a[1]),
      keys: (a) => (a[0] instanceof AbuyaMap ? a[0].keys() : bad("wach", a[0])),
      has: (a) =>
        (a[0] instanceof AbuyaMap || a[0] instanceof AbuyaSet) && validKey(a[1]) ? a[0].has(a[1]) : bad("nigi", a[0]),
      range: (a) => {
        if (typeof a[0] !== "bigint") return bad("tong", a[0]);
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
        return bad("lok_namba", v);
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
        return bad("lok_ratong", v);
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
        if (!isNum(a[0])) return bad("duong_mar", a[0]);
        if (typeof a[0] === "bigint") {
          if (a[0] === I64_MIN) throw new AbuyaError("runtime", "integer overflow (64-bit signed)", 0, 0);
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
          if (!isNum(x)) return bad("riwo_kwan", x);
          if (typeof x === "bigint" && allInt) intS += x;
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
        return bad("lok_chien", v);
      },
      enumerate: (a) => seqItems("kwan_achiel", a[0]).map((it, idx) => new AbuyaTuple([BigInt(idx), it])),
      zip: (a) => {
        const l = seqItems("riwo_ariyo", a[0]);
        const r = seqItems("riwo_ariyo", a[1]);
        const n = Math.min(l.length, r.length);
        const out: AbuyaVal[] = [];
        for (let i = 0; i < n; i++) out.push(new AbuyaTuple([l[i], r[i]]));
        return out;
      },
      chr: (a) => {
        if (typeof a[0] !== "bigint") return bad("kido_ndiko", a[0]);
        if (a[0] < 0n || a[0] > 0x10ffffn) throw new AbuyaError("runtime", "codepoint out of Unicode range (0..1114111)", 0, 0);
        return String.fromCodePoint(Number(a[0]));
      },
      ord: (a) => {
        if (typeof a[0] !== "string") return bad("namba_ndiko", a[0]);
        const chars = Array.from(a[0]);
        if (chars.length !== 1) throw new AbuyaError("runtime", "namba_ndiko expects a single-character string", 0, 0);
        return BigInt(chars[0].codePointAt(0)!);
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
                if (step.done) break;
                const keep = await this.callAny(pred, [step.value], { line: 0, col: 0 });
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
        const items = seqItems("yiero", seq);
        const out: AbuyaVal[] = [];
        for (const it of items) {
          const keep = await this.callAny(pred, [it], { line: 0, col: 0 });
          if (typeof keep !== "boolean") {
            throw new AbuyaError("runtime", `yiero predicate must return bool, got ${tname(keep)}`, 0, 0);
          }
          if (keep) out.push(it);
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
                if (step.done) break;
                const mapped = await this.callAny(fn, [step.value], { line: 0, col: 0 });
                await out.yieldValue(mapped);
              }
            } finally {
              seq.close();
            }
          });
        }
        const items = seqItems("loko_gi", seq);
        const out: AbuyaVal[] = [];
        for (const it of items) out.push(await this.callAny(fn, [it], { line: 0, col: 0 }));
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
        return seqItems("kaw", seq).slice(0, limit);
      },
      collect: async (a) => {
        const seq = a[0];
        if (seq instanceof AbuyaStream) return await this.drainStream(seq);
        if (seq instanceof AbuyaMap) return seq.keys();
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
            if (!env) break;
            try {
              const arity = handler instanceof VmClosure ? handler.proto.params.length : 2;
              const callArgs = arity === 0 ? [] : arity === 1 ? [env.payload] : [actor.state, env.payload];
              const res = await child.callAny(handler, callArgs, { line: 0, col: 0 });
              let replyVal: AbuyaVal;
              if (res instanceof AbuyaTuple && res.items.length === 2) {
                actor.state = isolateValue(res.items[0]);
                replyVal = isolateValue(res.items[1]);
              } else {
                actor.state = isolateValue(res);
                replyVal = actor.state;
              }
              if (env.reply) await env.reply.send(replyVal);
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
              body: JSON.stringify({ payload: msg }, (_k, v) => (typeof v === "bigint" ? Number(v) : v)),
              signal: AbortSignal.timeout(5000),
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
            body: JSON.stringify({ ask: true, payload: msg }, (_k, v) => (typeof v === "bigint" ? Number(v) : v)),
            signal: AbortSignal.timeout(5000),
          });
          return await res.text();
        }
        const actor = rawTarget instanceof NodeEndpoint ? rawTarget.target : rawTarget;
        if (!(actor instanceof AbuyaActor)) return bad("yud_ka", rawTarget);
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
        if (typeof a[0] !== "string") return bad("kit_dwol", a[0]);
        const prof = analyzeBiTonal(a[0]);
        const m = new AbuyaMap();
        m.set("name", prof.name);
        m.set("tone", prof.tone);
        m.set("atr", prof.atr);
        m.set("mutability", prof.mutability);
        m.set("effect", prof.effect);
        m.set("markers", prof.markers);
        return m;
      },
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

  private fork(): BytecodeVM {
    const c = new BytecodeVM(this.out, this.timeoutSec);
    (c as unknown as { builtinEnv: Env; globals: Env }).builtinEnv = this.builtinEnv;
    (c as unknown as { globals: Env }).globals = this.globals;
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

  private err(pos: A.Pos, msg: string): AbuyaError {
    return new AbuyaError("runtime", msg, pos.line, pos.col, runtimeHintFor(msg), this.stackFrames.slice());
  }

  private chk(pos: A.Pos, v: bigint): bigint {
    if (v < I64_MIN || v > I64_MAX) throw this.err(pos, "integer overflow (64-bit signed)");
    return v;
  }

  private matchPattern(p: A.Pattern, v: AbuyaVal, bindings: Array<[string, AbuyaVal]>): boolean {
    switch (p.kind) {
      case "PLit":
        if (typeof p.value === "boolean" || typeof v === "boolean") return p.value === v;
        return valuesEqual(p.value, v);
      case "PBind":
        if (p.name !== null) bindings.push([p.name, v]);
        return true;
      case "PSeq": {
        let seq: AbuyaVal[] | null = null;
        if (p.seqKind === "list" && Array.isArray(v)) seq = v;
        else if (p.seqKind === "tuple" && v instanceof AbuyaTuple) seq = v.items;
        if (!seq || seq.length !== p.items.length) return false;
        return p.items.every((sub, i) => this.matchPattern(sub, seq![i], bindings));
      }
      case "POr":
        for (const alt of p.alts) {
          const sub: Array<[string, AbuyaVal]> = [];
          if (this.matchPattern(alt, v, sub)) {
            bindings.push(...sub);
            return true;
          }
        }
        return false;
    }
  }

  private applyBinary(pos: A.Pos, op: string, l: AbuyaVal, r: AbuyaVal): AbuyaVal {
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
    if (op === "+" && typeof l === "string" && typeof r === "string") return l + r;
    if (op === "+" && Array.isArray(l) && Array.isArray(r)) return [...l, ...r];
    if (op === "+" && l instanceof AbuyaTuple && r instanceof AbuyaTuple) return new AbuyaTuple([...l.items, ...r.items]);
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
      throw this.err(pos, `unsupported operands for '${op}': ${tname(l)} and ${tname(r)}`);
    }
    if ((op === "/" || op === "//" || op === "%") && ((typeof r === "bigint" && r === 0n) || r === 0)) {
      throw this.err(pos, "division by zero");
    }
    if (op === "/") return toFloat(l) / toFloat(r);
    if (op === "//" || op === "%") {
      if (typeof l !== "bigint" || typeof r !== "bigint") throw this.err(pos, `'${op}' requires int operands`);
      let rem = l % r;
      if (rem !== 0n && (rem < 0n) !== (r < 0n)) rem += r;
      return op === "%" ? this.chk(pos, rem) : this.chk(pos, (l - rem) / r);
    }
    if (typeof l === "bigint" && typeof r === "bigint") {
      if (op === "+") return this.chk(pos, l + r);
      if (op === "-") return this.chk(pos, l - r);
      if (op === "*") return this.chk(pos, l * r);
    }
    const fl = toFloat(l);
    const fr = toFloat(r);
    if (op === "+") return fl + fr;
    if (op === "-") return fl - fr;
    if (op === "*") return fl * fr;
    throw this.err(pos, `unsupported operands for '${op}': ${tname(l)} and ${tname(r)}`);
  }

  private async importMod(pos: A.Pos, modPath: string, alias: string, env: Env): Promise<void> {
    if (modPath.startsWith("@")) {
      const name = modPath.slice(1);
      const ctx: InterpContext = {
        permissions: this.permissions,
        nodeRegistry: this.nodeRegistry,
        callValue: (fn, args, callPos) => this.callAny(fn, args, callPos),
      };
      const mod = makeModule(name, ctx);
      if (!mod) throw this.err(pos, `unknown standard module '${modPath}'`);
      env.vars.set(alias, [mod, true]);
      return;
    }
    const full = path.resolve(this.baseDir, modPath);
    let mod = this.moduleCache.get(full);
    if (!mod) {
      if (this.loading.includes(full)) throw this.err(pos, `circular import involving '${modPath}'`);
      let src: string;
      try {
        src = fs.readFileSync(full, "utf-8");
      } catch (ex) {
        throw this.err(pos, `cannot read module '${modPath}': ${ex instanceof Error ? ex.message : String(ex)}`);
      }
      const prog = parse(tokenize(src));
      const an = new Analyzer();
      an.analyze(prog);
      if (an.errors.length > 0) throw an.errors[0];
      const chunk = compileToBytecode(prog, modPath);
      const sub = new BytecodeVM(this.out, this.timeoutSec);
      sub.baseDir = path.dirname(full);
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

  async callAny(f: unknown, args: AbuyaVal[], pos: A.Pos): Promise<AbuyaVal> {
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
      const init = f.find("init") as unknown as VmClosure | FunctionObj | null;
      if (init) {
        await this.callAny(init, [inst, ...args], pos);
      } else if (args.length > 0) {
        throw this.err(pos, `class '${f.name}' has no 'init' method but got ${args.length} argument(s)`);
      }
      return inst;
    }
    throw this.err(pos, `cannot call a value of type ${tname(f as AbuyaVal)}`);
  }

  private async invokeClosure(fn: VmClosure, args: AbuyaVal[], pos: A.Pos): Promise<AbuyaVal> {
    const p = fn.proto;
    const lo = p.defaults.filter((x) => x === null).length;
    const hi = p.params.length;
    if (args.length < lo || args.length > hi) {
      const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
      throw this.err(pos, `function '${p.name}' expects ${want} argument(s), got ${args.length}`);
    }
    if (p.async) {
      const task = new Task();
      const child = this.fork();
      const safeArgs = args.map((x) => isolateValue(x));
      this.tracker.activeTasks++;
      task.promise = (async () => {
        try {
          task.result = await child.runClosureBody(fn, safeArgs, pos);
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
    return await this.runClosureBody(fn, args, pos);
  }

  private async runClosureBody(fn: VmClosure, args: AbuyaVal[], pos: A.Pos): Promise<AbuyaVal> {
    if (this.depth >= 400) throw this.err(pos, "stack overflow (call depth exceeded)");
    const local = new Env(fn.env, `tich ${fn.proto.name}`);
    for (let i = 0; i < fn.proto.params.length; i++) {
      let val: AbuyaVal;
      if (i < args.length) val = args[i];
      else val = await this.execChunk(fn.proto.defaults[i]!, local);
      local.vars.set(fn.proto.params[i], [val, false]);
    }
    if (fn.proto.isGenerator) {
      return new AbuyaStream(async (stream) => {
        this.depth++;
        this.stackFrames.push({ name: fn.proto.name, line: pos.line });
        try {
          await this.execChunk(fn.proto.chunk, local, stream);
        } catch (ex) {
          if (ex instanceof StreamClosedSig) return;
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

  async execChunk(chunk: BytecodeChunk, initEnv: Env, stream: AbuyaStream | null = null): Promise<AbuyaVal> {
    const stack: unknown[] = [];
    const tryStack: TryFrame[] = [];
    const iterStack: IterState[] = [];
    let env = initEnv;
    let ip = 0;
    let pending: PendingAction = { kind: "none" } as PendingAction;

    const trimIters = (targetDepth: number): void => {
      while (iterStack.length > targetDepth) {
        const it = iterStack.pop()!;
        it.stream?.close();
      }
    };

    const handleThrowObj = (thrownObj: unknown, thrownVal: AbuyaVal): boolean => {
      while (tryStack.length > 0) {
        const tf = tryStack.pop()!;
        stack.length = tf.stackDepth;
        trimIters(tf.iterDepth);
        env = tf.env;
        if (tf.catchIp !== null) {
          const catchEnv = new Env(env, "kawo");
          if (tf.catchVar) catchEnv.vars.set(tf.catchVar, [thrownVal, false]);
          env = catchEnv;
          tryStack.push({
            catchIp: null,
            catchVar: null,
            finallyIp: tf.finallyIp,
            stackDepth: tf.stackDepth,
            iterDepth: tf.iterDepth,
            env: tf.env,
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

    const tryReturn = (val: AbuyaVal): { done: true; val: AbuyaVal } | { done: false } => {
      while (tryStack.length > 0) {
        const tf = tryStack.pop()!;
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

    const tryUnwindJump = (target: number, targetTryDepth: number, targetIterDepth: number): void => {
      while (tryStack.length > targetTryDepth) {
        const tf = tryStack.pop()!;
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
        const pos: A.Pos = { line: ins.line, col: ins.col };
        try {
          switch (ins.op) {
            case "PUSH_CONST":
              stack.push(chunk.consts[ins.arg as number]);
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
              const nm = ins.arg as string;
              const found = env.find(nm);
              if (!found) throw this.err(pos, `undefined name '${nm}'`);
              const [val, isConst] = found.vars.get(nm)!;
              if (!isConst) this.tracker.noteRead(found.slot(nm), this.taskId, this.heldMutexes);
              if (val !== null && typeof val === "object") {
                this.tracker.noteRead(val, this.taskId, this.heldMutexes);
              }
              stack.push(val);
              break;
            }
            case "DEFINE": {
              const { name, isConst, isRepeat } = ins.arg as { name: string; isConst: boolean; isRepeat?: boolean };
              const val = stack.pop() as AbuyaVal;
              if (isRepeat && typeof val !== "bigint") {
                throw this.err(pos, `repeat count must be an int, got ${tname(val)}`);
              }
              if (!isConst) this.tracker.claim(env.slot(name), this.taskId);
              if (val !== null && typeof val === "object") this.tracker.claim(val, this.taskId);
              env.vars.set(name, [val, isConst]);
              break;
            }
            case "STORE": {
              const nm = ins.arg as string;
              const val = stack.pop() as AbuyaVal;
              const found = env.find(nm);
              if (!found) throw this.err(pos, `undefined name '${nm}'`);
              if (found.vars.get(nm)![1]) throw this.err(pos, `cannot assign to constant '${nm}'`);
              this.assertSafe(found.slot(nm), `variable '${nm}'`, pos);
              if (val !== null && typeof val === "object") this.tracker.claim(val, this.taskId);
              found.vars.set(nm, [val, false]);
              break;
            }
            case "BUILD_LIST": {
              const n = ins.arg as number;
              const items = stack.splice(stack.length - n, n) as AbuyaVal[];
              this.tracker.claim(items, this.taskId);
              stack.push(items);
              break;
            }
            case "BUILD_TUPLE": {
              const n = ins.arg as number;
              const items = stack.splice(stack.length - n, n) as AbuyaVal[];
              stack.push(new AbuyaTuple(items));
              break;
            }
            case "BUILD_SET": {
              const n = ins.arg as number;
              const items = stack.splice(stack.length - n, n) as AbuyaVal[];
              if (!items.every(validKey)) throw this.err(pos, "set element must be int, string or tuple of those");
              const sObj = new AbuyaSet(items);
              this.tracker.claim(sObj, this.taskId);
              stack.push(sObj);
              break;
            }
            case "BUILD_MAP": {
              const n = ins.arg as number;
              const raw = stack.splice(stack.length - n * 2, n * 2) as AbuyaVal[];
              const m = new AbuyaMap();
              for (let i = 0; i < n; i++) {
                const k = raw[i * 2];
                const v = raw[i * 2 + 1];
                if (!validKey(k)) throw this.err(pos, `map key must be int, string or tuple of those, got ${tname(k)}`);
                m.set(k, v);
              }
              this.tracker.claim(m, this.taskId);
              stack.push(m);
              break;
            }
            case "GET_INDEX": {
              const rawIdx = stack.pop() as AbuyaVal;
              const target = stack.pop() as AbuyaVal;
              if (target instanceof AbuyaMap) {
                this.tracker.noteRead(target, this.taskId, this.heldMutexes);
                if (!validKey(rawIdx)) throw this.err(pos, `map key must be int, string or tuple of those, got ${tname(rawIdx)}`);
                if (!target.has(rawIdx)) throw this.err(pos, `key ${typeof rawIdx === "string" ? `'${rawIdx}'` : show(rawIdx)} not found`);
                stack.push(target.get(rawIdx) ?? null);
              } else if (Array.isArray(target) || typeof target === "string" || target instanceof AbuyaTuple) {
                if (Array.isArray(target)) this.tracker.noteRead(target, this.taskId, this.heldMutexes);
                if (typeof rawIdx !== "bigint") throw this.err(pos, `index must be int, got ${tname(rawIdx)}`);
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
              const val = stack.pop() as AbuyaVal;
              const rawIdx = stack.pop() as AbuyaVal;
              const target = stack.pop() as AbuyaVal;
              if (target instanceof AbuyaMap) {
                if (!validKey(rawIdx)) throw this.err(pos, `map key must be int, string or tuple of those, got ${tname(rawIdx)}`);
                this.assertSafe(target, "map", pos);
                target.set(rawIdx, val);
              } else if (Array.isArray(target)) {
                if (typeof rawIdx !== "bigint") throw this.err(pos, `index must be int, got ${tname(rawIdx)}`);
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
              const nm = ins.arg as string;
              const target = stack.pop() as AbuyaVal;
              if (target instanceof Instance) {
                this.tracker.noteRead(target, this.taskId, this.heldMutexes);
                if (target.fields.has(nm)) {
                  stack.push(target.fields.get(nm)!);
                } else {
                  const m = target.cls.find(nm) as unknown as VmClosure | null;
                  if (!m) throw this.err(pos, `object of class '${target.cls.name}' has no member '${nm}'`);
                  stack.push(new VmBoundMethod(target, m));
                }
              } else if (target instanceof ClassObj) {
                const m = target.find(nm);
                if (!m) throw this.err(pos, `class '${target.name}' has no member '${nm}'`);
                stack.push(m);
              } else if (target instanceof AbuyaMutex) {
                if (nm === "lor" || nm === "lock") {
                  stack.push(
                    new Builtin(nm, 0, async () => {
                      await target.acquire();
                      this.heldMutexes.add(target);
                      return null;
                    }),
                  );
                } else if (nm === "yaw" || nm === "unlock") {
                  stack.push(
                    new Builtin(nm, 0, () => {
                      this.heldMutexes.delete(target);
                      target.release();
                      return null;
                    }),
                  );
                } else if (nm === "tiyo_gi" || nm === "with_lock") {
                  stack.push(
                    new Builtin(nm, 1, async (a) => {
                      await target.acquire();
                      this.heldMutexes.add(target);
                      try {
                        return await this.callAny(a[0], [], pos);
                      } finally {
                        this.heldMutexes.delete(target);
                        target.release();
                      }
                    }),
                  );
                } else {
                  throw this.err(pos, `mutex has no member '${nm}'`);
                }
              } else if (target instanceof ModuleObj) {
                const hit = target.env.vars.get(nm);
                if (!hit) throw this.err(pos, `module '${target.name}' has no member '${nm}'`);
                stack.push(hit[0]);
              } else {
                throw this.err(pos, `cannot access member of ${tname(target)}`);
              }
              break;
            }
            case "SET_MEMBER": {
              const nm = ins.arg as string;
              const val = stack.pop() as AbuyaVal;
              const target = stack.pop() as AbuyaVal;
              if (!(target instanceof Instance)) throw this.err(pos, `cannot set member of ${tname(target)}`);
              this.assertSafe(target, `object '${target.cls.name}'`, pos);
              target.fields.set(nm, val);
              break;
            }
            case "UNARY": {
              const v = stack.pop() as AbuyaVal;
              if (ins.arg === "not") {
                if (typeof v !== "boolean") throw this.err(pos, `'ok' needs a bool, got ${tname(v)}`);
                stack.push(!v);
              } else {
                if (!isNum(v)) throw this.err(pos, `cannot negate ${tname(v)}`);
                stack.push(typeof v === "bigint" ? this.chk(pos, -v) : -v);
              }
              break;
            }
            case "BINARY": {
              const r = stack.pop() as AbuyaVal;
              const l = stack.pop() as AbuyaVal;
              stack.push(this.applyBinary(pos, ins.arg as string, l, r));
              break;
            }
            case "CALL": {
              const n = ins.arg as number;
              const args = stack.splice(stack.length - n, n) as AbuyaVal[];
              const callee = stack.pop();
              stack.push(await this.callAny(callee, args, pos));
              break;
            }
            case "AWAIT": {
              const v = stack.pop() as AbuyaVal;
              if (v instanceof Task) {
                if (v.promise) await v.promise;
                if (v.error !== null) throw this.err(pos, `task failed: ${v.error}`);
                stack.push(v.result);
              } else if (Array.isArray(v) && v.every((x) => x instanceof Task)) {
                const out: AbuyaVal[] = [];
                for (const t of v) {
                  const task = t as Task;
                  if (task.promise) await task.promise;
                  if (task.error !== null) throw this.err(pos, `task failed: ${task.error}`);
                  out.push(task.result);
                }
                stack.push(out);
              } else {
                stack.push(v);
              }
              break;
            }
            case "PRINT": {
              const n = ins.arg as number;
              const vals = stack.splice(stack.length - n, n) as AbuyaVal[];
              this.out(vals.map((v) => show(v)).join(" "));
              break;
            }
            case "JUMP":
              ip = ins.arg as number;
              break;
            case "JUMP_IF_FALSE": {
              const v = stack.pop() as AbuyaVal;
              if (typeof v !== "boolean") throw this.err(pos, `condition must be bool, got ${tname(v)}`);
              if (!v) ip = ins.arg as number;
              break;
            }
            case "JUMP_IF_TRUE": {
              const v = stack.pop() as AbuyaVal;
              if (typeof v !== "boolean") throw this.err(pos, `logical operator needs bool, got ${tname(v)}`);
              if (v) ip = ins.arg as number;
              break;
            }
            case "UNWIND_JUMP": {
              const { target, targetTryDepth, targetIterDepth } = ins.arg as {
                target: number;
                targetTryDepth: number;
                targetIterDepth: number;
              };
              tryUnwindJump(target, targetTryDepth, targetIterDepth);
              break;
            }
            case "MAKE_FUNC": {
              const proto = chunk.protos[ins.arg as number];
              const fn = new VmClosure(proto, env);
              env.vars.set(proto.name, [fn as unknown as AbuyaVal, false]);
              break;
            }
            case "MAKE_INTERFACE": {
              const { name, methods } = ins.arg as { name: string; methods: [string, number][] };
              const iface = new InterfaceObj(name, new Map(methods));
              env.vars.set(name, [iface, true]);
              break;
            }
            case "MAKE_CLASS": {
              const { name, base, ifaces, methodIdxs } = ins.arg as {
                name: string;
                base: string | null;
                ifaces: string[];
                methodIdxs: number[];
              };
              let baseCls: ClassObj | null = null;
              const ifs: InterfaceObj[] = [];
              const parentNames = [...(base ? [base] : []), ...ifaces];
              for (const pName of parentNames) {
                const found = env.find(pName)?.vars.get(pName)?.[0];
                if (found instanceof InterfaceObj) {
                  ifs.push(found);
                } else if (found instanceof ClassObj) {
                  if (baseCls !== null) throw this.err(pos, "a class can have only one base class");
                  baseCls = found;
                } else {
                  throw this.err(pos, `'${pName}' is not a class or interface`);
                }
              }
              const methods = new Map<string, FunctionObj>();
              for (const mIdx of methodIdxs) {
                const mp = chunk.protos[mIdx];
                methods.set(mp.name, new VmClosure(mp, env) as unknown as FunctionObj);
              }
              const cls = new ClassObj(name, baseCls, methods);
              cls.ifaces = ifs;
              for (const iface of ifs) {
                for (const [mName, arity] of iface.methods.entries()) {
                  const implM = cls.find(mName) as unknown as VmClosure | null;
                  if (!implM || implM.proto.params.length !== arity) {
                    throw this.err(
                      pos,
                      `class '${name}' does not implement '${mName}' (${arity} parameter(s)) required by interface '${iface.name}'`,
                    );
                  }
                }
              }
              env.vars.set(name, [cls, true]);
              break;
            }
            case "IMPORT": {
              const { path: modPath, alias } = ins.arg as { path: string; alias: string };
              await this.importMod(pos, modPath, alias, env);
              break;
            }
            case "GET_ITER": {
              const col = stack.pop() as AbuyaVal;
              if (col instanceof AbuyaStream) {
                iterStack.push({ idx: 0, stream: col });
                break;
              }
              let items: AbuyaVal[];
              if (Array.isArray(col)) items = col.slice();
              else if (typeof col === "string") items = Array.from(col);
              else if (col instanceof AbuyaTuple) items = col.items.slice();
              else if (col instanceof AbuyaMap) items = col.keys();
              else if (col instanceof AbuyaSet) items = col.values();
              else throw this.err(pos, `cannot iterate over ${tname(col)}`);
              iterStack.push({ items, idx: 0 });
              break;
            }
            case "FOR_ITER": {
              const { varName, endIp } = ins.arg as { varName: string; endIp: number };
              const it = iterStack[iterStack.length - 1];
              if (it.stream) {
                const step = await it.stream.next();
                if (step.done) {
                  ip = endIp;
                } else {
                  env.vars.set(varName, [step.value, false]);
                }
              } else {
                const items = it.items!;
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
              const { catchIp, catchVar, finallyIp } = ins.arg as {
                catchIp: number | null;
                catchVar: string | null;
                finallyIp: number | null;
              };
              tryStack.push({
                catchIp,
                catchVar,
                finallyIp,
                stackDepth: stack.length,
                iterDepth: iterStack.length,
                env,
              });
              break;
            }
            case "POP_TRY": {
              const tf = tryStack.pop()!;
              env = tf.env;
              break;
            }
            case "END_FINALLY": {
              const act: PendingAction = pending;
              pending = { kind: "none" };
              if (act.kind === "return") {
                const res = tryReturn(act.val);
                if (res.done) return res.val;
              } else if (act.kind === "throw") {
                if (!handleThrowObj(act.thrown, act.value)) throw act.thrown;
              } else if (act.kind === "jump") {
                tryUnwindJump(act.target, act.targetTryDepth, act.targetIterDepth);
              }
              break;
            }
            case "THROW": {
              const val = stack.pop() as AbuyaVal;
              const sig = new ThrowSig(val, pos, this.stackFrames.slice());
              if (!handleThrowObj(sig, val)) throw sig;
              break;
            }
            case "MATCH_CHECK": {
              const pat = ins.arg as A.Pattern;
              const subj = stack.pop() as AbuyaVal;
              const binds: Array<[string, AbuyaVal]> = [];
              const ok = this.matchPattern(pat, subj, binds);
              if (ok && binds.length > 0) {
                for (const [k, v] of binds) env.vars.set(k, [v, false]);
              }
              stack.push(ok);
              break;
            }
            case "YIELD": {
              const yv = stack.pop() as AbuyaVal;
              if (!stream) throw this.err(pos, "'yield' ('miyo') outside of a coroutine stream function");
              await stream.yieldValue(yv);
              break;
            }
            case "RETURN": {
              const retVal = (stack.pop() as AbuyaVal) ?? null;
              const res = tryReturn(retVal);
              if (res.done) return res.val;
              break;
            }
            case "HALT":
              return null;
          }
        } catch (ex) {
          if (ex instanceof TimeoutSig || ex instanceof StreamClosedSig) throw ex;
          if (ex instanceof ThrowSig) {
            if (!handleThrowObj(ex, ex.value)) throw ex;
          } else if (ex instanceof AbuyaError) {
            if (!handleThrowObj(ex, ex.msg)) throw ex;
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

export async function runBytecode(
  src: string,
  options: {
    timeoutSec?: number;
    maxOutputBytes?: number;
    baseDir?: string;
    lang?: string;
    filename?: string;
    permissions?: string[];
  } = {},
): Promise<{
  stdout: string;
  stderr: string;
  code: number;
  error?: string;
  diagnostics: DiagnosticInfo[];
  bytecodeText?: string;
}> {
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
    const prog = parse(tokenize(src));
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
    const chunk = compileToBytecode(prog, filename);
    const vm = new BytecodeVM(emitOut, timeoutSec);
    if (options.baseDir) vm.baseDir = options.baseDir;
    if (options.permissions) for (const p of options.permissions) vm.permissions.add(p);
    await vm.execChunk(chunk, vm.globals);
    return {
      stdout: stdoutLines.length > 0 ? stdoutLines.join("\n") + "\n" : "",
      stderr: stderrLines.length > 0 ? stderrLines.join("\n") + "\n" : "",
      code: 0,
      diagnostics,
      bytecodeText: disassemble(chunk),
    };
  } catch (ex) {
    if (ex instanceof TimeoutSig) {
      diagnostics.push({
        kind: "timeout",
        severity: "error",
        message: ex.message,
        line: 1,
        col: 1,
      });
      return { stdout: "", stderr: "", error: ex.message, code: -1, diagnostics };
    }
    if (ex instanceof ThrowSig) {
      const err = new AbuyaError("runtime", `uncaught error: ${show(ex.value)}`, ex.node.line, ex.node.col);
      stderrLines.push(err.render(src, filename, "error", options.lang));
      diagnostics.push(err.toDiagnostic(options.lang, "error"));
      return {
        stdout: stdoutLines.length > 0 ? stdoutLines.join("\n") + "\n" : "",
        stderr: stderrLines.join("\n") + "\n",
        code: 1,
        diagnostics,
      };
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
    return {
      stdout: stdoutLines.length > 0 ? stdoutLines.join("\n") + "\n" : "",
      stderr: msg + "\n",
      code: 1,
      diagnostics,
    };
  }
}
