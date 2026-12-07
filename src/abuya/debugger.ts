import * as A from "./ast.js";
import { AbuyaError, type DiagnosticInfo, type StackFrame } from "./errors.js";
import { type Budget, type DebugHook, Interpreter, runtimeHintFor } from "./interpreter.js";
import { tokenize } from "./lexer.js";
import { parse } from "./parser.js";
import {
  AbuyaMap,
  AbuyaSet,
  AbuyaTuple,
  AbuyaVal,
  BoundMethod,
  Builtin,
  Chan,
  ClassObj,
  Env,
  FunctionObj,
  Instance,
  InterfaceObj,
  ModuleObj,
  Task,
  TimeoutSig,
  show,
  tname,
} from "./runtime.js";
import { Analyzer } from "./semantic.js";

export interface DebugVar {
  name: string;
  value: string;
  type: string;
  isConst: boolean;
  changed?: boolean;
  children?: DebugVar[];
}

export interface DebugScope {
  name: string;
  vars: DebugVar[];
}

export interface DebugFrame {
  step: number;
  event: "step" | "finished" | "error";
  line: number;
  col: number;
  stmtLabel: string;
  depth: number;
  stack: StackFrame[];
  scopes: DebugScope[];
  stdout: string;
  errorMessage?: string;
  errorHint?: string;
}

export interface DebugResult {
  ok: boolean;
  steps: DebugFrame[];
  truncated: boolean;
  maxSteps: number;
  stdout: string;
  stderr: string;
  error?: string;
  code: number;
  diagnostics: DiagnosticInfo[];
}

export class DebugLimitSig extends Error {
  constructor(public readonly maxSteps: number) {
    super(`debug trace reached ${maxSteps} steps`);
  }
}

const MAX_CHILDREN = 50;
const MAX_INSPECT_DEPTH = 3;

function describeType(v: AbuyaVal): string {
  if (v instanceof Instance) return `object (${v.cls.name})`;
  if (v instanceof ClassObj) return `class (${v.name})`;
  if (v instanceof ModuleObj) return `module (${v.name})`;
  if (v instanceof FunctionObj) return `tich (${v.def.params.join(", ")})`;
  if (v instanceof BoundMethod) return `method (${v.fn.def.name})`;
  if (v instanceof InterfaceObj) return `interface (${v.name})`;
  if (Array.isArray(v)) return `list[${v.length}]`;
  if (v instanceof AbuyaTuple) return `tuple[${v.items.length}]`;
  if (v instanceof AbuyaMap) return `map[${v.size}]`;
  if (v instanceof AbuyaSet) return `set[${v.size}]`;
  return tname(v);
}

function serializeVal(
  v: AbuyaVal,
  depth = 0,
  seen: WeakSet<object> = new WeakSet(),
): { value: string; type: string; children?: DebugVar[] } {
  const type = describeType(v);
  const value = show(v);
  if (depth >= MAX_INSPECT_DEPTH) {
    return { value, type };
  }

  if (v !== null && typeof v === "object") {
    if (seen.has(v)) {
      return { value: `${value} (circular)`, type };
    }
    seen.add(v);
  }

  let children: DebugVar[] | undefined;

  if (Array.isArray(v)) {
    children = [];
    const lim = Math.min(v.length, MAX_CHILDREN);
    for (let i = 0; i < lim; i++) {
      const sub = serializeVal(v[i], depth + 1, seen);
      children.push({ name: `[${i}]`, value: sub.value, type: sub.type, isConst: false, children: sub.children });
    }
    if (v.length > MAX_CHILDREN) {
      children.push({
        name: "...",
        value: `${v.length - MAX_CHILDREN} more item(s)`,
        type: "info",
        isConst: false,
      });
    }
  } else if (v instanceof AbuyaTuple) {
    children = [];
    const lim = Math.min(v.items.length, MAX_CHILDREN);
    for (let i = 0; i < lim; i++) {
      const sub = serializeVal(v.items[i], depth + 1, seen);
      children.push({ name: `[${i}]`, value: sub.value, type: sub.type, isConst: true, children: sub.children });
    }
  } else if (v instanceof AbuyaMap) {
    children = [];
    const entries = v.entries();
    const lim = Math.min(entries.length, MAX_CHILDREN);
    for (let i = 0; i < lim; i++) {
      const [k, val] = entries[i];
      const sub = serializeVal(val, depth + 1, seen);
      children.push({
        name: typeof k === "string" ? JSON.stringify(k) : show(k),
        value: sub.value,
        type: sub.type,
        isConst: false,
        children: sub.children,
      });
    }
    if (entries.length > MAX_CHILDREN) {
      children.push({
        name: "...",
        value: `${entries.length - MAX_CHILDREN} more key(s)`,
        type: "info",
        isConst: false,
      });
    }
  } else if (v instanceof AbuyaSet) {
    children = [];
    const vals = v.values();
    const lim = Math.min(vals.length, MAX_CHILDREN);
    for (let i = 0; i < lim; i++) {
      const sub = serializeVal(vals[i], depth + 1, seen);
      children.push({ name: `{${i}}`, value: sub.value, type: sub.type, isConst: false, children: sub.children });
    }
  } else if (v instanceof Instance) {
    children = [];
    for (const [k, val] of v.fields.entries()) {
      const sub = serializeVal(val, depth + 1, seen);
      children.push({ name: k, value: sub.value, type: sub.type, isConst: false, children: sub.children });
    }
  } else if (v instanceof ModuleObj) {
    children = [];
    let count = 0;
    for (const [k, [val, isConst]] of v.env.vars.entries()) {
      if (val instanceof Builtin || val instanceof FunctionObj) continue;
      if (count >= MAX_CHILDREN) break;
      const sub = serializeVal(val, depth + 1, seen);
      children.push({ name: k, value: sub.value, type: sub.type, isConst, children: sub.children });
      count++;
    }
  } else if (v instanceof Task) {
    children = [
      { name: "result", value: show(v.result), type: describeType(v.result), isConst: true },
      { name: "error", value: v.error ?? "onge", type: v.error ? "string" : "null", isConst: true },
    ];
  } else if (v instanceof Chan) {
    children = [
      { name: "closed", value: v.closed ? "adier" : "miriambo", type: "bool", isConst: true },
      { name: "maxsize", value: String(v.maxsize), type: "int", isConst: true },
    ];
  }

  if (v !== null && typeof v === "object") {
    seen.delete(v);
  }
  return children && children.length > 0 ? { value, type, children } : { value, type };
}

function summarizeStmt(s: A.Stmt): string {
  switch (s.kind) {
    case "Let":
      return `${s.const ? "chik" : "ket"} ${s.name} = ...`;
    case "Assign":
      return `${s.name} = ...`;
    case "IndexAssign":
      return "index assignment [...] = ...";
    case "MemberAssign":
      return `member assignment .${s.name} = ...`;
    case "Print":
      return "nyis ...";
    case "If":
      return "ka ...:";
    case "While":
      return "kinde ...:";
    case "Repeat":
      return "kendo ... sa:";
    case "For":
      return `kuom ${s.var} e ...:`;
    case "Return":
      return s.value ? "dok ..." : "dok";
    case "Break":
      return "wuok";
    case "Continue":
      return "dhi_nyime";
    case "Try":
      return "tem:";
    case "Throw":
      return "chiw ...";
    case "Import":
      return `kel "${s.path}" kaka ${s.alias}`;
    case "ClassDef":
      return `kido_gik ${s.name}`;
    case "InterfaceDef":
      return `chik_tich ${s.name}`;
    case "Match":
      return "pimo ...:";
    case "FuncDef":
      return `tich ${s.name}(...)`;
    case "Yield":
      return s.value ? "miyo ..." : "miyo";
    case "SeqBlock":
      return s.label ? `chwech ${s.label}:` : "chwech:";
    case "ExprStmt":
      if (s.expr.kind === "Call" && s.expr.callee.kind === "Name") {
        return `${s.expr.callee.name}(...)`;
      }
      if (s.expr.kind === "Call" && s.expr.callee.kind === "Member") {
        return `.${s.expr.callee.name}(...)`;
      }
      return "expression";
    default:
      return "statement";
  }
}

function collectScopes(
  env: Env,
  builtinEnv: Env,
  prevSnapshot: Map<string, string>,
  isInitialStep: boolean,
): { scopes: DebugScope[]; nextSnapshot: Map<string, string> } {
  const scopes: DebugScope[] = [];
  const nextSnapshot = new Map<string, string>();
  let cur: Env | null = env;
  let idx = 0;

  while (cur && cur !== builtinEnv) {
    const scopeName = cur.label ?? (cur.parent === builtinEnv ? "Globals" : `Block ${idx + 1}`);
    const vars: DebugVar[] = [];
    const deferred: DebugVar[] = [];
    const isGlobals = cur.parent === builtinEnv;
    for (const [name, [val, isConst]] of cur.vars.entries()) {
      const sub = serializeVal(val);
      const snapKey = `${scopeName}::${name}`;
      const sig = `${sub.type}|${sub.value}`;
      nextSnapshot.set(snapKey, sig);
      const prevSig = prevSnapshot.get(snapKey);
      const changed = !isInitialStep && prevSig !== sig;
      const entry: DebugVar = {
        name,
        value: sub.value,
        type: sub.type,
        isConst,
        ...(changed ? { changed: true } : {}),
        ...(sub.children ? { children: sub.children } : {}),
      };
      if (
        isGlobals &&
        (val instanceof FunctionObj || val instanceof ClassObj || val instanceof InterfaceObj || val instanceof ModuleObj)
      ) {
        deferred.push(entry);
      } else {
        vars.push(entry);
      }
    }
    const orderedVars = vars.concat(deferred);
    if (orderedVars.length > 0 || isGlobals || scopeName.startsWith("tich ")) {
      scopes.push({ name: scopeName, vars: orderedVars });
    }
    cur = cur.parent;
    idx++;
  }

  return { scopes, nextSnapshot };
}

export async function debugSource(
  src: string,
  options: {
    timeoutSec?: number;
    maxOutputBytes?: number;
    maxSteps?: number;
    baseDir?: string;
    lang?: string;
    filename?: string;
    permissions?: string[];
  } = {},
): Promise<DebugResult> {
  const timeoutSec = options.timeoutSec ?? 5.0;
  const maxBytes = options.maxOutputBytes ?? 65536;
  const maxSteps = options.maxSteps ?? 1500;
  const filename = options.filename ?? "main.abu";
  const stdoutLines: string[] = [];
  const stderrLines: string[] = [];
  const diagnostics: DiagnosticInfo[] = [];
  const steps: DebugFrame[] = [];
  let outBytes = 0;
  let truncated = false;
  let prevSnapshot = new Map<string, string>();
  let lastLine = 1;
  let lastCol = 1;
  let lastEnv: Env | null = null;
  let lastStack: StackFrame[] = [];
  let lastDepth = 0;

  const emitOut = (line: string) => {
    if (outBytes < maxBytes) {
      stdoutLines.push(line);
      outBytes += Buffer.byteLength(line + "\n", "utf-8");
    }
  };

  const currentStdout = () => (stdoutLines.length > 0 ? stdoutLines.join("\n") + "\n" : "");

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
        ok: false,
        steps: [],
        truncated: false,
        maxSteps,
        stdout: "",
        stderr: stderrLines.join("\n") + (stderrLines.length ? "\n" : ""),
        code: 1,
        diagnostics,
      };
    }

    const deadline =
      timeoutSec > 0 && Number.isFinite(timeoutSec) ? Date.now() + timeoutSec * 1000 : Number.MAX_SAFE_INTEGER;
    const budget: Budget = { deadline, timeoutSec, steps: 0 };
    const interp = new Interpreter(emitOut, budget);
    if (options.baseDir) interp.baseDir = options.baseDir;
    if (options.permissions) {
      for (const p of options.permissions) interp.permissions.add(p);
    }

    lastEnv = interp.globals;

    const hook: DebugHook = {
      onBeforeExec(stmt, env, depth, stack) {
        if (stmt.kind === "FuncDef") return;
        if (steps.length >= maxSteps) {
          truncated = true;
          throw new DebugLimitSig(maxSteps);
        }
        const isInitial = steps.length === 0;
        const { scopes, nextSnapshot } = collectScopes(env, interp.builtinEnv, prevSnapshot, isInitial);
        prevSnapshot = nextSnapshot;
        lastLine = stmt.line || 1;
        lastCol = stmt.col || 1;
        lastEnv = env;
        lastStack = stack.slice();
        lastDepth = depth;
        steps.push({
          step: steps.length,
          event: "step",
          line: lastLine,
          col: lastCol,
          stmtLabel: summarizeStmt(stmt),
          depth,
          stack: lastStack,
          scopes,
          stdout: currentStdout(),
        });
      },
    };
    interp.debugHook = hook;

    await interp.run(prog);

    const finalScopes = collectScopes(interp.globals, interp.builtinEnv, prevSnapshot, steps.length === 0);
    steps.push({
      step: steps.length,
      event: "finished",
      line: lastLine,
      col: lastCol,
      stmtLabel: "Program finished",
      depth: 0,
      stack: [],
      scopes: finalScopes.scopes,
      stdout: currentStdout(),
    });

    return {
      ok: true,
      steps,
      truncated,
      maxSteps,
      stdout: currentStdout(),
      stderr: stderrLines.length > 0 ? stderrLines.join("\n") + "\n" : "",
      code: 0,
      diagnostics,
    };
  } catch (ex) {
    if (ex instanceof DebugLimitSig) {
      const capScopes = collectScopes(lastEnv ?? new Env(), new Env(), prevSnapshot, false);
      steps.push({
        step: steps.length,
        event: "finished",
        line: lastLine,
        col: lastCol,
        stmtLabel: `Trace stopped at ${maxSteps} step limit`,
        depth: lastDepth,
        stack: lastStack,
        scopes: capScopes.scopes,
        stdout: currentStdout(),
      });
      return {
        ok: true,
        steps,
        truncated: true,
        maxSteps,
        stdout: currentStdout(),
        stderr: stderrLines.length > 0 ? stderrLines.join("\n") + "\n" : "",
        code: 0,
        diagnostics,
      };
    }
    if (ex instanceof TimeoutSig) {
      diagnostics.push({
        kind: "timeout",
        severity: "error",
        message: ex.message,
        hint: "Check for an infinite 'kinde' loop or long-running recursion.",
        line: lastLine,
        col: lastCol,
      });
      return {
        ok: steps.length > 0,
        steps,
        truncated: true,
        maxSteps,
        stdout: currentStdout(),
        stderr: "",
        error: ex.message,
        code: -1,
        diagnostics,
      };
    }
    if (ex instanceof AbuyaError) {
      stderrLines.push(ex.render(src, filename, "error", options.lang));
      const diag = ex.toDiagnostic(options.lang, "error");
      diagnostics.push(diag);
      if (steps.length > 0 && lastEnv) {
        const errScopes = collectScopes(lastEnv, new Env(), prevSnapshot, false);
        steps.push({
          step: steps.length,
          event: "error",
          line: ex.line || lastLine,
          col: ex.col || lastCol,
          stmtLabel: `${ex.kind} error`,
          depth: ex.stackFrames ? ex.stackFrames.length : lastDepth,
          stack: ex.stackFrames && ex.stackFrames.length > 0 ? ex.stackFrames : lastStack,
          scopes: errScopes.scopes,
          stdout: currentStdout(),
          errorMessage: ex.msg,
          errorHint: ex.hint ?? runtimeHintFor(ex.msg),
        });
      }
      return {
        ok: false,
        steps,
        truncated,
        maxSteps,
        stdout: currentStdout(),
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
      line: lastLine,
      col: lastCol,
    });
    return {
      ok: false,
      steps,
      truncated,
      maxSteps,
      stdout: currentStdout(),
      stderr: msg + "\n",
      code: 1,
      diagnostics,
    };
  }
}
