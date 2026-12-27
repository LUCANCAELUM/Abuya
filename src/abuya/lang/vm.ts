import type { AbuyaBytecodeModule, BytecodeConstant, BytecodeFunction, BytecodeOp } from "./codegen.js";
import {
  ActorScheduler,
  CapabilitySet,
  createEmptyAppPreviewState,
  estimateValueBytes,
  formatRuntimeValue,
  isTruthy,
  RegionMemoryManager,
  type AllocationRecord,
  type AppPreviewState,
  type MemoryStats,
  type RuntimeValue,
} from "./runtime.js";
import type { EffectKind } from "./spec.js";
import { FfiRegistry } from "./stdlib_ffi.js";

export interface RuntimeVariableEntry {
  name: string;
  register: string;
  kind: string;
  value: string;
  ownership: "owned" | "borrow-shared" | "borrow-mut" | "value";
  bytes: number;
  handleId?: number;
  scopeDepth: number;
  isParam: boolean;
}

export interface RuntimeScopeFrame {
  frameId: string;
  fnName: string;
  depth: number;
  line: number;
  ip: number;
  entryStep: number;
  effects: EffectKind[];
  variables: RuntimeVariableEntry[];
}

export interface VmStepSnapshot {
  step: number;
  fnName: string;
  ip: number;
  line: number;
  op: BytecodeOp;
  registers: Record<string, string>;
  temps: Record<string, string>;
  scopes: RuntimeScopeFrame[];
  allocations: AllocationRecord[];
  memory: MemoryStats;
  stdout: string[];
  liveHandles: number;
  liveBytes: number;
}

export interface VmTraceHook {
  onStep?: (snap: VmStepSnapshot) => boolean | void; // return false to pause/break
  onDrop?: (bindingName: string, step: number) => void;
  onCall?: (callee: string, fnName: string, step: number) => void;
}

export interface VmExecutionOptions {
  entryFunction?: string;
  capabilities?: EffectKind[];
  maxSteps?: number;
  args?: string[];
  traceHook?: VmTraceHook;
}

export interface VmExecutionResult {
  ok: boolean;
  returnValue: RuntimeValue;
  stdout: string[];
  stepsExecuted: number;
  memory: MemoryStats;
  coroutines: ReturnType<ActorScheduler["list"]>;
  appPreview: AppPreviewState;
  pausedAtBreakpoint?: boolean;
  error?: string;
}

function decodeConst(c: BytecodeConstant): RuntimeValue {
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

export class RegisterVm {
  private readonly mod: AbuyaBytecodeModule;
  private readonly fnMap: Map<string, BytecodeFunction>;
  private readonly memory: RegionMemoryManager;
  private readonly capabilities: CapabilitySet;
  private readonly ffi: FfiRegistry;
  private readonly scheduler: ActorScheduler;
  private scopeStack: RuntimeScopeFrame[] = [];
  private frameCounter = 0;
  private lastStep = 0;

  constructor(
    mod: AbuyaBytecodeModule,
    options?: {
      capabilities?: EffectKind[];
      ffi?: FfiRegistry;
    },
  ) {
    this.mod = mod;
    this.fnMap = new Map(mod.functions.map((f) => [f.name, f]));
    this.memory = new RegionMemoryManager();
    this.capabilities = new CapabilitySet(options?.capabilities ?? ["ler", "lok", "nyis"]);
    this.ffi = options?.ffi ?? new FfiRegistry(true);
    this.scheduler = new ActorScheduler();
  }

  run(options: VmExecutionOptions = {}): VmExecutionResult {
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
        error: `Entry function '${entryName}' not found in bytecode module`,
      };
    }

    const stdout: string[] = [];
    const maxSteps = options.maxSteps ?? 100_000;
    const cliArgs = options.args ?? [];
    let steps = 0;
    this.scopeStack = [];
    this.frameCounter = 0;
    this.lastStep = 0;

    try {
      const result = this.executeFunction(
        entry,
        [],
        0,
        stdout,
        appPreview,
        () => {
          steps += 1;
          this.lastStep = steps;
          return steps;
        },
        maxSteps,
        cliArgs,
        options.traceHook,
      );
      this.memory.dropScope(0, steps);
      return {
        ok: true,
        returnValue: result.value,
        stdout,
        stepsExecuted: steps,
        memory: this.memory.stats(),
        coroutines: this.scheduler.list(),
        appPreview,
        pausedAtBreakpoint: result.paused,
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
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private buildFrameVariables(
    fn: BytecodeFunction,
    regs: RuntimeValue[],
    depth: number,
    paramSet: Set<string>,
    activeBindings: Set<string>,
  ): RuntimeVariableEntry[] {
    const vars: RuntimeVariableEntry[] = [];
    for (let r = 0; r < fn.registerCount; r++) {
      const rName = fn.registerNames[r] ?? `r${r}`;
      if (rName.startsWith("%")) continue;
      const val = regs[r] ?? { kind: "Unit" };
      if (!paramSet.has(rName) && !activeBindings.has(rName) && val.kind === "Unit") {
        continue;
      }
      const handleId = this.memory.getHandleForBinding(rName, depth);
      let ownership: RuntimeVariableEntry["ownership"] = "value";
      if (val.kind === "Borrow") {
        ownership = val.mode === "ExclusiveBorrow" ? "borrow-mut" : "borrow-shared";
      } else if (handleId !== undefined) {
        ownership = "owned";
      }
      vars.push({
        name: rName,
        register: `r${r}`,
        kind: val.kind,
        value: formatRuntimeValue(val),
        ownership,
        bytes: estimateValueBytes(val),
        handleId,
        scopeDepth: depth,
        isParam: paramSet.has(rName),
      });
    }
    return vars;
  }

  private executeFunction(
    fn: BytecodeFunction,
    args: RuntimeValue[],
    depth: number,
    stdout: string[],
    appPreview: AppPreviewState,
    nextStep: () => number,
    maxSteps: number,
    cliArgs: string[],
    traceHook?: VmTraceHook,
  ): { value: RuntimeValue; paused: boolean } {
    this.capabilities.requireAll(fn.effects, `fn ${fn.name}`);

    const regs: RuntimeValue[] = new Array(Math.max(1, fn.registerCount)).fill({ kind: "Unit" });
    const paramSet = new Set<string>(fn.params);
    const activeBindings = new Set<string>(fn.params);

    fn.paramRegs.forEach((regIdx, i) => {
      const paramName = fn.params[i] ?? fn.registerNames[regIdx] ?? `arg${i}`;
      const val = args[i] ?? { kind: "Unit" };
      regs[regIdx] = val;
      this.memory.allocate(paramName, val, depth, this.lastStep, fn.name);
    });

    const frame: RuntimeScopeFrame = {
      frameId: `${fn.name}@${depth}#${++this.frameCounter}`,
      fnName: fn.name,
      depth,
      line: fn.lines?.[0] ?? 1,
      ip: 0,
      entryStep: this.lastStep,
      effects: [...fn.effects],
      variables: this.buildFrameVariables(fn, regs, depth, paramSet, activeBindings),
    };
    this.scopeStack.push(frame);

    // If coroutine, spawn an actor/coroutine mailbox and collect yielded values
    let coroutineId: number | null = null;
    if (fn.isCoroutine) {
      coroutineId = this.scheduler.spawn(fn.name).actorId;
    }

    try {
      let ip = 0;
      while (ip < fn.code.length) {
        const step = nextStep();
        if (step > maxSteps) {
          throw new Error(`Execution step limit (${maxSteps}) exceeded in '${fn.name}'`);
        }

        const inst = fn.code[ip];
        const line = fn.lines?.[ip] ?? 1;
        frame.line = line;
        frame.ip = ip;

        if (traceHook?.onStep) {
          frame.variables = this.buildFrameVariables(fn, regs, depth, paramSet, activeBindings);
          const regView: Record<string, string> = {};
          const temps: Record<string, string> = {};
          for (let r = 0; r < fn.registerCount; r++) {
            const rName = fn.registerNames[r] ?? `r${r}`;
            const formatted = formatRuntimeValue(regs[r]);
            regView[rName] = formatted;
            if (rName.startsWith("%") && regs[r].kind !== "Unit") {
              temps[rName] = formatted;
            }
          }
          const mem = this.memory.stats();
          const cont = traceHook.onStep({
            step,
            fnName: fn.name,
            ip,
            line,
            op: inst,
            registers: regView,
            temps,
            scopes: this.scopeStack.map((f) => ({
              ...f,
              effects: [...f.effects],
              variables: f.variables.map((v) => ({ ...v })),
            })),
            allocations: this.memory.snapshotAllocations(),
            memory: mem,
            stdout: [...stdout],
            liveHandles: mem.liveHandles,
            liveBytes: mem.liveBytes,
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
              activeBindings.add(inst.name);
              this.memory.allocate(inst.name, regs[inst.dst], depth, step, fn.name);
            }
            break;
          case "MOVE":
            regs[inst.dst] = regs[inst.src];
            regs[inst.src] = { kind: "Unit" };
            if (inst.name) {
              activeBindings.add(inst.name);
              this.memory.allocate(inst.name, regs[inst.dst], depth, step, fn.name);
            }
            break;
          case "BORROW":
            regs[inst.dst] = {
              kind: "Borrow",
              targetName: fn.registerNames[inst.src] ?? `r${inst.src}`,
              mode: inst.mode,
              value: regs[inst.src],
            };
            break;
          case "DROP":
            this.memory.dropBinding(inst.name, step);
            activeBindings.delete(inst.name);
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
            regs[inst.dst] = subj.kind === "Adt" ? (subj.fields[inst.index] ?? { kind: "Unit" }) : { kind: "Unit" };
            if (inst.name) {
              activeBindings.add(inst.name);
              this.memory.allocate(inst.name, regs[inst.dst], depth, step, fn.name);
            }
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
              if (inst.name) {
                activeBindings.add(inst.name);
                this.memory.allocate(inst.name, regs[inst.dst], depth, step, fn.name);
              }
              if (sub.paused) return { value: sub.value, paused: true };
            } else if (this.ffi.has(inst.callee)) {
              regs[inst.dst] = this.ffi.invoke(inst.callee, callArgs, {
                capabilities: this.capabilities,
                stdout,
                appPreview,
                actors: this.scheduler,
                args: cliArgs,
              });
              if (inst.name) {
                activeBindings.add(inst.name);
                this.memory.allocate(inst.name, regs[inst.dst], depth, step, fn.name);
              }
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
    } finally {
      this.scopeStack.pop();
    }
  }
}

function unwrapBorrow(v: RuntimeValue): RuntimeValue {
  return v.kind === "Borrow" ? v.value : v;
}

function evalUnaryOp(op: string, raw: RuntimeValue): RuntimeValue {
  const v = unwrapBorrow(raw);
  if (op === "-") {
    if (v.kind === "Int") return { kind: "Int", value: -v.value };
    if (v.kind === "Float") return { kind: "Float", value: -v.value };
  }
  if (op === "not") {
    return { kind: "Bool", value: !isTruthy(v) };
  }
  return v;
}

function evalBinOp(op: string, rawL: RuntimeValue, rawR: RuntimeValue): RuntimeValue {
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
        if (r.value === 0n) throw new Error("Division by zero");
        return { kind: "Int", value: l.value / r.value };
      case "%":
        if (r.value === 0n) throw new Error("Modulo by zero");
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
        if (rf === 0) throw new Error("Division by zero");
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

  if (op === "==") return { kind: "Bool", value: formatRuntimeValue(l) === formatRuntimeValue(r) };
  if (op === "!=") return { kind: "Bool", value: formatRuntimeValue(l) !== formatRuntimeValue(r) };
  if (op === "and") return { kind: "Bool", value: isTruthy(l) && isTruthy(r) };
  if (op === "or") return { kind: "Bool", value: isTruthy(l) || isTruthy(r) };

  throw new Error(`Unsupported binary operation '${op}' for ${l.kind} and ${r.kind}`);
}
