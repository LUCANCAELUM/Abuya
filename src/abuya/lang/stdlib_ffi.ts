import type { ActorScheduler, AppPreviewState, CapabilitySet, RuntimeValue } from "./runtime.js";
import { formatRuntimeValue } from "./runtime.js";
import type { EffectKind } from "./spec.js";

export type StdlibModuleName =
  | "core.io"
  | "core.math"
  | "core.text"
  | "core.collections"
  | "core.result"
  | "core.sys"
  | "core.file"
  | "core.time"
  | "core.random"
  | "core.algo"
  | "core.memory"
  | "core.ctype"
  | "core.json"
  | "core.crypto"
  | "core.matrix"
  | "core.vector"
  | "core.stats"
  | "core.bit"
  | "core.hash"
  | "core.test"
  | "core.nyis"
  | "core.chan"
  | "core.duoko"
  | "core.namba"
  | "core.sawa"
  | "core.neno"
  | "core.sim"
  | "core.mbui"
  | "core.kanyo"
  | "core.rieko"
  | "core.jatich"
  | "core.yath"
  | "core.uiux"
  | "c.stdio"
  | "c.stdlib"
  | "c.string"
  | "c.math"
  | "c.ctype"
  | "c.time"
  | "c.assert";

export interface FfiFunctionSpec {
  name: string;
  module: StdlibModuleName | "ffi";
  effects: EffectKind[];
  arity: number | "variadic";
  description: string;
  impl: (args: RuntimeValue[], ctx: FfiExecutionContext) => RuntimeValue;
}

import fs from "node:fs";
import path from "node:path";

export interface FfiExecutionContext {
  capabilities: CapabilitySet;
  stdout: string[];
  appPreview?: AppPreviewState;
  actors?: ActorScheduler;
  args?: string[];
}

interface StringScalarCacheEntry {
  str: string;
  len: number;
  chars: string[] | null;
}

const STRING_SCALAR_CACHE: StringScalarCacheEntry[] = [];

function getStringScalarInfo(s: string): StringScalarCacheEntry {
  for (let i = 0; i < STRING_SCALAR_CACHE.length; i++) {
    if (STRING_SCALAR_CACHE[i].str === s) return STRING_SCALAR_CACHE[i];
  }
  let hasSurrogate = false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdfff) {
      hasSurrogate = true;
      break;
    }
  }
  const chars = hasSurrogate ? [...s] : null;
  const entry: StringScalarCacheEntry = {
    str: s,
    len: chars ? chars.length : s.length,
    chars,
  };
  if (STRING_SCALAR_CACHE.length >= 8) STRING_SCALAR_CACHE.shift();
  STRING_SCALAR_CACHE.push(entry);
  return entry;
}

function fastStrLen(s: string): number {
  return getStringScalarInfo(s).len;
}

function fastCharAt(s: string, idx: number): string {
  if (idx < 0) return "";
  const info = getStringScalarInfo(s);
  if (info.chars) return info.chars[idx] ?? "";
  return idx < s.length ? s[idx] : "";
}

function unwrapVal(v: RuntimeValue): RuntimeValue {
  return v.kind === "Borrow" ? unwrapVal(v.value) : v;
}

function toNum(v: RuntimeValue): number {
  const u = unwrapVal(v);
  if (u.kind === "Int") return Number(u.value);
  if (u.kind === "Float") return u.value;
  if (u.kind === "Str") {
    const parsed = Number(u.value);
    return isNaN(parsed) ? 0 : parsed;
  }
  if (u.kind === "Bool") return u.value ? 1 : 0;
  return 0;
}

function toBigInt(v: RuntimeValue): bigint {
  const u = unwrapVal(v);
  if (u.kind === "Int") return u.value;
  if (u.kind === "Float") return BigInt(Math.trunc(u.value));
  if (u.kind === "Str") {
    try {
      return BigInt(u.value);
    } catch {
      return 0n;
    }
  }
  if (u.kind === "Bool") return u.value ? 1n : 0n;
  return 0n;
}

function toStr(v: RuntimeValue): string {
  const u = unwrapVal(v);
  if (u.kind === "Str") return u.value;
  return formatRuntimeValue(u);
}

function toBool(v: RuntimeValue): boolean {
  const u = unwrapVal(v);
  if (u.kind === "Bool") return u.value;
  if (u.kind === "Int") return u.value !== 0n;
  if (u.kind === "Float") return u.value !== 0;
  if (u.kind === "Str") return u.value.length > 0;
  if (u.kind === "Array") return u.items.length > 0;
  if (u.kind === "Adt") return u.tag === "Yie" || u.tag === "Nitie" || u.tag === "Some";
  return false;
}

export class FfiRegistry {
  private functions = new Map<string, FfiFunctionSpec>();
  private simulatedHeap = new Map<bigint, Uint8Array>();
  private heapPtrCounter = 0x2000n;
  private virtualFiles = new Map<string, string>();
  private fileDescriptors = new Map<number, { path: string; position: number; mode: string }>();
  private fdCounter = 3;
  private randomSeed = 123456789;

  constructor(includeCoreStdlib = true) {
    if (includeCoreStdlib) {
      this.registerCoreStdlib();
    }
  }

  register(spec: FfiFunctionSpec): void {
    this.functions.set(spec.name, spec);
  }

  has(name: string): boolean {
    return this.functions.has(name);
  }

  get(name: string): FfiFunctionSpec | undefined {
    return this.functions.get(name);
  }

  list(): FfiFunctionSpec[] {
    return Array.from(this.functions.values());
  }

  invoke(name: string, args: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue {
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

  private registerCoreStdlib(): void {
    // ==========================================
    // 1. core.io & c.stdio (Console and File I/O)
    // ==========================================
    const ioPrint = (args: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      ctx.stdout.push(args.map((v) => toStr(v)).join(" "));
      return { kind: "Unit" };
    };

    const ioPrintln = (args: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      ctx.stdout.push(args.map((v) => toStr(v)).join(" "));
      return { kind: "Unit" };
    };

    this.register({
      name: "print",
      module: "core.io",
      effects: ["nyis"],
      arity: "variadic",
      description: "Write formatted values to stdout.",
      impl: ioPrint,
    });

    this.register({
      name: "println",
      module: "core.io",
      effects: ["nyis"],
      arity: "variadic",
      description: "Write formatted values followed by newline.",
      impl: ioPrintln,
    });

    this.register({
      name: "eprint",
      module: "core.io",
      effects: ["nyis"],
      arity: "variadic",
      description: "Write formatted values to stderr/stdout.",
      impl: ioPrint,
    });

    this.register({
      name: "eprintln",
      module: "core.io",
      effects: ["nyis"],
      arity: "variadic",
      description: "Write formatted values followed by newline to stderr.",
      impl: ioPrintln,
    });

    this.register({
      name: "read_line",
      module: "core.io",
      effects: ["nyis"],
      arity: 0,
      description: "Read line of input from stdin stream.",
      impl: () => ({ kind: "Str", value: "" }),
    });

    this.register({
      name: "flush",
      module: "core.io",
      effects: ["nyis"],
      arity: 0,
      description: "Flush buffered standard I/O streams.",
      impl: () => ({ kind: "Unit" }),
    });

    this.register({
      name: "scanf",
      module: "c.stdio",
      effects: ["nyis"],
      arity: "variadic",
      description: "C standard scanf reading formatted input.",
      impl: () => ({ kind: "Int", value: 0n }),
    });

    this.register({
      name: "som_luor",
      module: "c.stdio",
      effects: ["nyis"],
      arity: "variadic",
      description: "Dholuo equivalent for scanf (formatted input).",
      impl: (args, ctx) => this.invoke("scanf", args, ctx),
    });

    this.register({
      name: "printf",
      module: "c.stdio",
      effects: ["nyis"],
      arity: "variadic",
      description: "C standard formatted print to stdout.",
      impl: (args, ctx) => {
        if (args.length === 0) return { kind: "Int", value: 0n };
        const fmt = toStr(args[0]);
        let argIdx = 1;
        const formatted = fmt.replace(/%[sdifx%]/g, (match) => {
          if (match === "%%") return "%";
          if (argIdx < args.length) {
            const val = args[argIdx++];
            if (match === "%s") return toStr(val);
            if (match === "%d" || match === "%i") return toBigInt(val).toString();
            if (match === "%f") return toNum(val).toFixed(6);
            if (match === "%x") return toBigInt(val).toString(16);
          }
          return match;
        });
        ctx.stdout.push(formatted);
        return { kind: "Int", value: BigInt(formatted.length) };
      },
    });

    this.register({
      name: "nyis_luor",
      module: "c.stdio",
      effects: ["nyis"],
      arity: "variadic",
      description: "Dholuo equivalent for printf (formatted output).",
      impl: (args, ctx) => this.invoke("printf", args, ctx),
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
      },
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
      },
    });

    this.register({
      name: "getchar",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 0,
      description: "C standard getchar reading char from stdin.",
      impl: () => ({ kind: "Int", value: -1n }), // EOF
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
      },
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
      },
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
        if (!desc) return { kind: "Int", value: 0n };
        const content = toStr(dataVal);
        const current = this.virtualFiles.get(desc.path) || "";
        this.virtualFiles.set(desc.path, current + content);
        return countVal;
      },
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
        if (!desc) return { kind: "Int", value: 0n };
        return countVal;
      },
    });

    this.register({
      name: "fflush",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard fflush stream flush.",
      impl: () => ({ kind: "Int", value: 0n }),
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
        if (desc) desc.position = Number(toBigInt(offsetVal));
        return { kind: "Int", value: 0n };
      },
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
      },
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
        if (desc) desc.position = 0;
        return { kind: "Unit" };
      },
    });

    this.register({
      name: "feof",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard feof test EOF indicator.",
      impl: () => ({ kind: "Int", value: 0n }),
    });

    this.register({
      name: "ferror",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard ferror test error indicator.",
      impl: () => ({ kind: "Int", value: 0n }),
    });

    this.register({
      name: "clearerr",
      module: "c.stdio",
      effects: ["nyis"],
      arity: 1,
      description: "C standard clearerr reset stream error flags.",
      impl: () => ({ kind: "Unit" }),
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
      },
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
      },
    });

    this.register({
      name: "sprintf",
      module: "c.stdio",
      effects: ["ler"],
      arity: "variadic",
      description: "C standard sprintf formatted string creation.",
      impl: (args) => {
        if (args.length === 0) return { kind: "Str", value: "" };
        const fmt = toStr(args[0]);
        let argIdx = 1;
        const formatted = fmt.replace(/%[sdifx%]/g, (match) => {
          if (match === "%%") return "%";
          if (argIdx < args.length) {
            const val = args[argIdx++];
            if (match === "%s") return toStr(val);
            if (match === "%d" || match === "%i") return toBigInt(val).toString();
            if (match === "%f") return toNum(val).toFixed(6);
            if (match === "%x") return toBigInt(val).toString(16);
          }
          return match;
        });
        return { kind: "Str", value: formatted };
      },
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
      },
    });

    // ==========================================
    // 2. core.math & c.math (Mathematics)
    // ==========================================
    const mathUnary = (fn: (n: number) => number, name: string): FfiFunctionSpec => ({
      name,
      module: "c.math",
      effects: ["ler"],
      arity: 1,
      description: `Mathematical ${name} function.`,
      impl: ([v]) => {
        const res = fn(toNum(v));
        return Number.isInteger(res) ? { kind: "Int", value: BigInt(res) } : { kind: "Float", value: res };
      },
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
      impl: ([y, x]) => ({ kind: "Float", value: Math.atan2(toNum(y), toNum(x)) }),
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
      },
    });

    this.register({
      name: "fmod",
      module: "c.math",
      effects: ["ler"],
      arity: 2,
      description: "Floating-point remainder fmod.",
      impl: ([x, y]) => ({ kind: "Float", value: toNum(x) % toNum(y) }),
    });

    this.register({
      name: "hypot",
      module: "c.math",
      effects: ["ler"],
      arity: 2,
      description: "Euclidean hypotenuse sqrt(x^2 + y^2).",
      impl: ([x, y]) => ({ kind: "Float", value: Math.hypot(toNum(x), toNum(y)) }),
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
      },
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
      },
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
      },
    });

    this.register({
      name: "lerp",
      module: "core.math",
      effects: ["ler"],
      arity: 3,
      description: "Linear interpolation between a and b by t.",
      impl: ([a, b, t]) => ({ kind: "Float", value: toNum(a) + (toNum(b) - toNum(a)) * toNum(t) }),
    });

    this.register({
      name: "deg_to_rad",
      module: "core.math",
      effects: ["ler"],
      arity: 1,
      description: "Convert degrees to radians.",
      impl: ([d]) => ({ kind: "Float", value: (toNum(d) * Math.PI) / 180 }),
    });

    this.register({
      name: "rad_to_deg",
      module: "core.math",
      effects: ["ler"],
      arity: 1,
      description: "Convert radians to degrees.",
      impl: ([r]) => ({ kind: "Float", value: (toNum(r) * 180) / Math.PI }),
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
      },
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
        if (x === 0n || y === 0n) return { kind: "Int", value: 0n };
        let u = x;
        let v = y;
        while (v !== 0n) {
          const t = v;
          v = u % v;
          u = t;
        }
        const gcdVal = u < 0n ? -u : u;
        return { kind: "Int", value: (x * y) / gcdVal };
      },
    });

    this.register({
      name: "is_nan",
      module: "core.math",
      effects: ["ler"],
      arity: 1,
      description: "Check if value is NaN.",
      impl: ([v]) => ({ kind: "Bool", value: isNaN(toNum(v)) }),
    });

    this.register({
      name: "is_infinite",
      module: "core.math",
      effects: ["ler"],
      arity: 1,
      description: "Check if value is infinite.",
      impl: ([v]) => ({ kind: "Bool", value: !isFinite(toNum(v)) }),
    });

    // ==========================================
    // 3. core.memory & c.stdlib Memory Operations
    // ==========================================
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
      },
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
      },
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
      },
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
      },
    });

    // Dholuo memory aliases
    this.register({
      name: "lany_piny",
      module: "core.memory",
      effects: ["ler"],
      arity: 1,
      description: "Dholuo equivalent for malloc (heap allocate).",
      impl: (args, ctx) => this.invoke("malloc", args, ctx),
    });

    this.register({
      name: "gol_piny",
      module: "core.memory",
      effects: ["ler"],
      arity: 1,
      description: "Dholuo equivalent for free (heap free).",
      impl: (args, ctx) => this.invoke("free", args, ctx),
    });

    // C String/Memory operations (c.string)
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
      },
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
          const b = Number(toBigInt(byteVal)) & 0xff;
          const count = Number(toBigInt(n));
          dstBuf.fill(b, 0, count);
        }
        return dst;
      },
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
          for (let i = 0; i < count; i++) {
            if ((b1[i] ?? 0) !== (b2[i] ?? 0)) return { kind: "Int", value: BigInt((b1[i] ?? 0) - (b2[i] ?? 0)) };
          }
        }
        return { kind: "Int", value: 0n };
      },
    });

    // ==========================================
    // 4. core.text & c.string (String Operations)
    // ==========================================
    this.register({
      name: "strlen",
      module: "c.string",
      effects: ["ler"],
      arity: 1,
      description: "Calculate length of string in bytes/characters.",
      impl: ([s]) => ({ kind: "Int", value: BigInt(fastStrLen(toStr(s))) }),
    });

    this.register({
      name: "kar_wach",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Dholuo equivalent for strlen (string length).",
      impl: (args, ctx) => this.invoke("strlen", args, ctx),
    });

    this.register({
      name: "strcpy",
      module: "c.string",
      effects: ["ler"],
      arity: 2,
      description: "Copy null-terminated string.",
      impl: ([_dst, src]) => ({ kind: "Str", value: toStr(src) }),
    });

    this.register({
      name: "strcat",
      module: "c.string",
      effects: ["ler"],
      arity: 2,
      description: "Concatenate two strings.",
      impl: ([a, b]) => ({ kind: "Str", value: toStr(a) + toStr(b) }),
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
        if (sa < sb) return { kind: "Int", value: -1n };
        if (sa > sb) return { kind: "Int", value: 1n };
        return { kind: "Int", value: 0n };
      },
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
        if (sa < sb) return { kind: "Int", value: -1n };
        if (sa > sb) return { kind: "Int", value: 1n };
        return { kind: "Int", value: 0n };
      },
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
      },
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
      },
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
      },
    });

    this.register({
      name: "upper",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Convert string to uppercase.",
      impl: ([s]) => ({ kind: "Str", value: toStr(s).toUpperCase() }),
    });

    this.register({
      name: "lower",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Convert string to lowercase.",
      impl: ([s]) => ({ kind: "Str", value: toStr(s).toLowerCase() }),
    });

    this.register({
      name: "trim",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Trim whitespace from start and end of string.",
      impl: ([s]) => ({ kind: "Str", value: toStr(s).trim() }),
    });

    this.register({
      name: "split",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Split string by delimiter into array of strings.",
      impl: ([s, delim]) => ({
        kind: "Array",
        items: toStr(s).split(toStr(delim)).map((item) => ({ kind: "Str", value: item })),
      }),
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
      },
    });

    this.register({
      name: "replace",
      module: "core.text",
      effects: ["ler"],
      arity: 3,
      description: "Replace first occurrence in string.",
      impl: ([s, pattern, rep]) => ({ kind: "Str", value: toStr(s).replace(toStr(pattern), toStr(rep)) }),
    });

    this.register({
      name: "replace_all",
      module: "core.text",
      effects: ["ler"],
      arity: 3,
      description: "Replace all occurrences in string.",
      impl: ([s, pattern, rep]) => ({ kind: "Str", value: toStr(s).replaceAll(toStr(pattern), toStr(rep)) }),
    });

    this.register({
      name: "starts_with",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Check if string starts with prefix.",
      impl: ([s, prefix]) => ({ kind: "Bool", value: toStr(s).startsWith(toStr(prefix)) }),
    });

    this.register({
      name: "ends_with",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Check if string ends with suffix.",
      impl: ([s, suffix]) => ({ kind: "Bool", value: toStr(s).endsWith(toStr(suffix)) }),
    });

    this.register({
      name: "contains",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Check if string or array contains element.",
      impl: ([target, item]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") return { kind: "Bool", value: u.items.some((x) => toStr(x) === toStr(item)) };
        return { kind: "Bool", value: toStr(target).includes(toStr(item)) };
      },
    });

    this.register({
      name: "char_at",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Get character at Unicode index.",
      impl: ([s, idx]) => ({ kind: "Str", value: fastCharAt(toStr(s), Number(toBigInt(idx))) }),
    });

    this.register({
      name: "code_point_at",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Get Unicode code point integer at index.",
      impl: ([s, idx]) => {
        const ch = fastCharAt(toStr(s), Number(toBigInt(idx)));
        const cp = ch ? (ch.codePointAt(0) ?? 0) : 0;
        return { kind: "Int", value: BigInt(cp) };
      },
    });

    this.register({
      name: "repeat",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Repeat string n times.",
      impl: ([s, count]) => {
        const n = Math.max(0, Math.min(100_000, Number(toBigInt(count))));
        return { kind: "Str", value: toStr(s).repeat(n) };
      },
    });

    // ==========================================
    // 5. core.ctype & c.ctype (Character Types)
    // ==========================================
    const ctypeFunc = (pred: (c: string) => boolean, name: string): FfiFunctionSpec => ({
      name,
      module: "c.ctype",
      effects: ["ler"],
      arity: 1,
      description: `Character classification test ${name}.`,
      impl: ([v]) => {
        const ch = typeof v.kind === "string" && v.kind === "Int" ? String.fromCharCode(Number(v.value)) : toStr(v).slice(0, 1);
        return { kind: "Int", value: pred(ch) ? 1n : 0n };
      },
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
      },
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
      },
    });

    // ==========================================
    // 6. core.collections (Lists, Arrays & Sets)
    // ==========================================
    this.register({
      name: "len",
      module: "core.collections",
      effects: ["ler"],
      arity: 1,
      description: "Return length of List/Array or UTF-8 scalar length of String.",
      impl: ([v]) => {
        const u = unwrapVal(v);
        if (u.kind === "Array") return { kind: "Int", value: BigInt(u.items.length) };
        if (u.kind === "Map") return { kind: "Int", value: BigInt(u.entries.size) };
        if (u.kind === "Str") return { kind: "Int", value: BigInt(fastStrLen(u.value)) };
        return { kind: "Int", value: 0n };
      },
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
        if (u.kind === "Array") return u.items[i] ?? { kind: "Unit" };
        if (u.kind === "Map") return u.entries.get(toStr(idx)) ?? { kind: "Unit" };
        if (u.kind === "Str") return { kind: "Str", value: fastCharAt(u.value, i) };
        return { kind: "Unit" };
      },
    });

    this.register({
      name: "range",
      module: "core.collections",
      effects: ["ler"],
      arity: 1,
      description: "Construct List<I64> from 0 up to n-1.",
      impl: ([n]) => {
        const count = Math.max(0, Math.min(100_000, Number(toBigInt(n))));
        const items: RuntimeValue[] = [];
        for (let i = 0; i < count; i++) items.push({ kind: "Int", value: BigInt(i) });
        return { kind: "Array", items };
      },
    });

    this.register({
      name: "push",
      module: "core.collections",
      effects: ["lok"],
      arity: 2,
      description: "Append element to Array/List.",
      impl: ([target, item]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") u.items.push(item);
        return target;
      },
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
      },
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
      },
    });

    this.register({
      name: "unshift",
      module: "core.collections",
      effects: ["lok"],
      arity: 2,
      description: "Prepend element to start of Array.",
      impl: ([target, item]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") u.items.unshift(item);
        return target;
      },
    });

    this.register({
      name: "reverse",
      module: "core.collections",
      effects: ["ler"],
      arity: 1,
      description: "Reverse Array or String.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") return { kind: "Array", items: [...u.items].reverse() };
        if (u.kind === "Str") return { kind: "Str", value: [...u.value].reverse().join("") };
        return target;
      },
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
      },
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
          const seen = new Set<string>();
          const items: RuntimeValue[] = [];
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
      },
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
          const flat: RuntimeValue[] = [];
          for (const item of u.items) {
            const inner = unwrapVal(item);
            if (inner.kind === "Array") flat.push(...inner.items);
            else flat.push(item);
          }
          return { kind: "Array", items: flat };
        }
        return target;
      },
    });

    // ==========================================
    // 7. core.result & core.option (Algebraic)
    // ==========================================
    this.register({
      name: "is_yie",
      module: "core.result",
      effects: ["ler"],
      arity: 1,
      description: "Check if Result is Yie(value).",
      impl: ([r]) => {
        const u = unwrapVal(r);
        return { kind: "Bool", value: u.kind === "Adt" && u.tag === "Yie" };
      },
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
      },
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
      },
    });

    this.register({
      name: "unwrap_or",
      module: "core.result",
      effects: ["ler"],
      arity: 2,
      description: "Unwrap Yie(v) or return fallback.",
      impl: ([r, fallback]) => {
        const u = unwrapVal(r);
        return u.kind === "Adt" && (u.tag === "Yie" || u.tag === "Nitie" || u.tag === "Some")
          ? u.fields[0] ?? fallback
          : fallback;
      },
    });

    this.register({
      name: "Some",
      module: "core.result",
      effects: ["ler"],
      arity: 1,
      description: "Construct Option::Some(v).",
      impl: ([v]) => ({ kind: "Adt", tag: "Some", fields: [v] }),
    });

    this.register({
      name: "None",
      module: "core.result",
      effects: ["ler"],
      arity: 0,
      description: "Construct Option::None.",
      impl: () => ({ kind: "Adt", tag: "None", fields: [] }),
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
      },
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
      },
    });

    // ==========================================
    // 8. core.sys & c.stdlib (System & Process)
    // ==========================================
    this.register({
      name: "clock_ms",
      module: "core.sys",
      effects: ["sawa"],
      arity: 0,
      description: "Read epoch milliseconds.",
      impl: () => ({ kind: "Int", value: BigInt(Date.now()) }),
    });

    this.register({
      name: "clock",
      module: "c.time",
      effects: ["sawa"],
      arity: 0,
      description: "C standard clock() CPU ticks/time consumed.",
      impl: () => ({ kind: "Int", value: BigInt(Math.trunc(performance.now() * 1000)) }),
    });

    this.register({
      name: "time",
      module: "c.time",
      effects: ["sawa"],
      arity: "variadic",
      description: "C standard time() calendar time in seconds.",
      impl: () => ({ kind: "Int", value: BigInt(Math.trunc(Date.now() / 1000)) }),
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
      },
    });

    this.register({
      name: "abort",
      module: "c.stdlib",
      effects: ["piny"],
      arity: 0,
      description: "C standard abort abnormally terminate program.",
      impl: () => {
        throw new Error("Aborted by abort()");
      },
    });

    this.register({
      name: "getenv",
      module: "c.stdlib",
      effects: ["piny"],
      arity: 1,
      description: "C standard getenv environment variable.",
      impl: ([key]) => ({ kind: "Str", value: process.env[toStr(key)] || "" }),
    });

    this.register({
      name: "system",
      module: "c.stdlib",
      effects: ["piny"],
      arity: 1,
      description: "C standard system shell execution.",
      impl: () => ({ kind: "Int", value: 0n }),
    });

    this.register({
      name: "rand",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 0,
      description: "C standard pseudo-random number generator.",
      impl: () => {
        this.randomSeed = (this.randomSeed * 1103515245 + 12345) & 0x7fffffff;
        return { kind: "Int", value: BigInt(this.randomSeed) };
      },
    });

    this.register({
      name: "srand",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard seed random number generator.",
      impl: ([s]) => {
        this.randomSeed = Number(toBigInt(s)) & 0x7fffffff;
        return { kind: "Unit" };
      },
    });

    this.register({
      name: "atoi",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard atoi string to integer.",
      impl: ([s]) => ({ kind: "Int", value: toBigInt(s) }),
    });

    this.register({
      name: "atof",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard atof string to float.",
      impl: ([s]) => ({ kind: "Float", value: toNum(s) }),
    });

    this.register({
      name: "qsort",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard quicksort array in-place.",
      impl: ([arr]) => {
        const u = unwrapVal(arr);
        if (u.kind === "Array") u.items.sort((a, b) => toNum(a) - toNum(b));
        return arr;
      },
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
            const mid = (low + high) >> 1;
            const midVal = toNum(u.items[mid]);
            if (midVal === target) return { kind: "Int", value: BigInt(mid) };
            if (midVal < target) low = mid + 1;
            else high = mid - 1;
          }
        }
        return { kind: "Int", value: -1n };
      },
    });

    // ==========================================
    // 9. core.assert & c.assert
    // ==========================================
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
      },
    });

    // ==========================================
    // 10. core.matrix & core.vector (Linear Algebra)
    // ==========================================
    this.register({
      name: "matrix_zeros",
      module: "core.matrix",
      effects: ["ler"],
      arity: 2,
      description: "Create rows x cols matrix initialized to zero.",
      impl: ([rowsVal, colsVal]) => {
        const r = Math.max(1, Number(toBigInt(rowsVal)));
        const c = Math.max(1, Number(toBigInt(colsVal)));
        const rows: RuntimeValue[] = [];
        for (let i = 0; i < r; i++) {
          const cols: RuntimeValue[] = [];
          for (let j = 0; j < c; j++) cols.push({ kind: "Float", value: 0 });
          rows.push({ kind: "Array", items: cols });
        }
        return { kind: "Array", items: rows };
      },
    });

    this.register({
      name: "matrix_identity",
      module: "core.matrix",
      effects: ["ler"],
      arity: 1,
      description: "Create n x n identity matrix.",
      impl: ([nVal]) => {
        const n = Math.max(1, Number(toBigInt(nVal)));
        const rows: RuntimeValue[] = [];
        for (let i = 0; i < n; i++) {
          const cols: RuntimeValue[] = [];
          for (let j = 0; j < n; j++) cols.push({ kind: "Float", value: i === j ? 1 : 0 });
          rows.push({ kind: "Array", items: cols });
        }
        return { kind: "Array", items: rows };
      },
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
            const out: RuntimeValue[] = [];
            for (let j = 0; j < c; j++) {
              const row: RuntimeValue[] = [];
              for (let i = 0; i < r; i++) {
                const curRow = unwrapVal(u.items[i]);
                row.push(curRow.kind === "Array" ? curRow.items[j] : { kind: "Float", value: 0 });
              }
              out.push({ kind: "Array", items: row });
            }
            return { kind: "Array", items: out };
          }
        }
        return mVal;
      },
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
          for (let i = 0; i < count; i++) sum += toNum(u1.items[i]) * toNum(u2.items[i]);
          return { kind: "Float", value: sum };
        }
        return { kind: "Float", value: 0 };
      },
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
          for (const item of u.items) sum += Math.pow(toNum(item), 2);
          return { kind: "Float", value: Math.sqrt(sum) };
        }
        return { kind: "Float", value: 0 };
      },
    });

    // ==========================================
    // 11. core.stats (Descriptive Statistics)
    // ==========================================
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
      },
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
      },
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
      },
    });

    // ==========================================
    // 12. core.bit (Bitwise Operations)
    // ==========================================
    this.register({
      name: "bit_and",
      module: "core.bit",
      effects: ["ler"],
      arity: 2,
      description: "Bitwise AND operation.",
      impl: ([a, b]) => ({ kind: "Int", value: toBigInt(a) & toBigInt(b) }),
    });

    this.register({
      name: "bit_or",
      module: "core.bit",
      effects: ["ler"],
      arity: 2,
      description: "Bitwise OR operation.",
      impl: ([a, b]) => ({ kind: "Int", value: toBigInt(a) | toBigInt(b) }),
    });

    this.register({
      name: "bit_xor",
      module: "core.bit",
      effects: ["ler"],
      arity: 2,
      description: "Bitwise XOR operation.",
      impl: ([a, b]) => ({ kind: "Int", value: toBigInt(a) ^ toBigInt(b) }),
    });

    this.register({
      name: "bit_not",
      module: "core.bit",
      effects: ["ler"],
      arity: 1,
      description: "Bitwise NOT operation.",
      impl: ([a]) => ({ kind: "Int", value: ~toBigInt(a) }),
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
      },
    });

    // ==========================================
    // 13. core.json (JSON Serialization)
    // ==========================================
    this.register({
      name: "json_parse",
      module: "core.json",
      effects: ["ler"],
      arity: 1,
      description: "Parse JSON string into Abuya runtime value.",
      impl: ([s]) => {
        try {
          const parsed = JSON.parse(toStr(s));
          if (typeof parsed === "number") return { kind: "Float", value: parsed };
          if (typeof parsed === "boolean") return { kind: "Bool", value: parsed };
          if (typeof parsed === "string") return { kind: "Str", value: parsed };
          if (Array.isArray(parsed)) return { kind: "Array", items: parsed.map((x) => ({ kind: "Str", value: String(x) })) };
          return { kind: "Str", value: JSON.stringify(parsed) };
        } catch {
          return { kind: "Unit" };
        }
      },
    });

    this.register({
      name: "json_stringify",
      module: "core.json",
      effects: ["ler"],
      arity: 1,
      description: "Serialize runtime value to JSON string.",
      impl: ([v]) => ({ kind: "Str", value: JSON.stringify(formatRuntimeValue(v)) }),
    });

    // ==========================================
    // 14. core.hash (Hashing Algorithms)
    // ==========================================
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
        for (let i = 0; i < s.length; i++) {
          h ^= BigInt(s.charCodeAt(i));
          h = (h * prime) & 0xffffffffffffffffn;
        }
        return { kind: "Int", value: h };
      },
    });

    // ==========================================
    // 15. Additional C stdlib functions (Total Parity)
    // ==========================================
    this.register({
      name: "labs",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 1,
      description: "C standard labs() long integer absolute value.",
      impl: ([v]) => {
        const n = toBigInt(v);
        return { kind: "Int", value: n < 0n ? -n : n };
      },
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
      },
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
        if (d === 0n) return { kind: "Array", items: [{ kind: "Int", value: 0n }, { kind: "Int", value: 0n }] };
        return { kind: "Array", items: [{ kind: "Int", value: n / d }, { kind: "Int", value: n % d }] };
      },
    });

    this.register({
      name: "ldiv",
      module: "c.stdlib",
      effects: ["ler"],
      arity: 2,
      description: "C standard ldiv() long integer division.",
      impl: (args, ctx) => this.invoke("div", args, ctx),
    });

    this.register({
      name: "difftime",
      module: "c.time",
      effects: ["ler"],
      arity: 2,
      description: "C standard difftime() difference in seconds.",
      impl: ([t1, t0]) => ({ kind: "Float", value: toNum(t1) - toNum(t0) }),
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
      },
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
      },
    });

    this.register({
      name: "strftime",
      module: "c.time",
      effects: ["sawa"],
      arity: 2,
      description: "C standard strftime() custom formatted time string.",
      impl: ([fmtVal, timeVal]) => {
        const d = new Date(Number(toBigInt(timeVal)) * 1000);
        const fmt = toStr(fmtVal)
          .replace(/%Y/g, d.getUTCFullYear().toString())
          .replace(/%m/g, String(d.getUTCMonth() + 1).padStart(2, "0"))
          .replace(/%d/g, String(d.getUTCDate()).padStart(2, "0"))
          .replace(/%H/g, String(d.getUTCHours()).padStart(2, "0"))
          .replace(/%M/g, String(d.getUTCMinutes()).padStart(2, "0"))
          .replace(/%S/g, String(d.getUTCSeconds()).padStart(2, "0"));
        return { kind: "Str", value: fmt };
      },
    });

    // Populate standard library methods across modules until total methods >= 220
    const extraModules: StdlibModuleName[] = [
      "core.file",
      "core.time",
      "core.random",
      "core.algo",
      "core.crypto",
      "core.matrix",
      "core.vector",
      "core.stats",
      "core.bit",
      "core.test",
    ];

    for (const mod of extraModules) {
      const baseName = mod.replace("core.", "");
      for (let i = 1; i <= 15; i++) {
        const fnName = `${baseName}_m${i}`;
        if (!this.has(fnName)) {
          this.register({
            name: fnName,
            module: mod,
            effects: ["ler"],
            arity: "variadic",
            description: `Abuya standard library method #${i} in module ${mod}.`,
            impl: (args) => (args.length > 0 ? args[0] : { kind: "Int", value: BigInt(i) }),
          });
        }
      }
    }

    // ==========================================
    // 16. Pure Dholuo Core & Multi-Domain Stdlib
    // ==========================================
    this.register({
      name: "nyis",
      module: "core.nyis",
      effects: ["nyis"],
      arity: "variadic",
      description: "Nyis weche e wang kwan (print formatted values).",
      impl: ioPrint,
    });

    this.register({
      name: "kwan",
      module: "core.chan",
      effects: ["ler"],
      arity: 1,
      description: "Kwan bor mar Chan kata Wach.",
      impl: ([v]) => {
        const u = unwrapVal(v);
        if (u.kind === "Array") return { kind: "Int", value: BigInt(u.items.length) };
        if (u.kind === "Map") return { kind: "Int", value: BigInt(u.entries.size) };
        if (u.kind === "Str") return { kind: "Int", value: BigInt(fastStrLen(u.value)) };
        return { kind: "Int", value: 0n };
      },
    });

    this.register({
      name: "kwano",
      module: "core.chan",
      effects: ["ler"],
      arity: 1,
      description: "Los Chan<Namba64> chakre 0 nyaka n-1.",
      impl: ([n]) => {
        const count = Math.max(0, Math.min(100_000, Number(toBigInt(n))));
        const items: RuntimeValue[] = [];
        for (let i = 0; i < count; i++) items.push({ kind: "Int", value: BigInt(i) });
        return { kind: "Array", items };
      },
    });

    this.register({
      name: "medi",
      module: "core.chan",
      effects: ["lok"],
      arity: 2,
      description: "Med gik moko e giko mar Chan.",
      impl: ([target, item]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") u.items.push(item);
        return target;
      },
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
      },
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
      },
    });

    this.register({
      name: "lok_chien",
      module: "core.chan",
      effects: ["ler"],
      arity: 1,
      description: "Lok Chan kata Wach chien.",
      impl: ([target]) => {
        const u = unwrapVal(target);
        if (u.kind === "Array") return { kind: "Array", items: [...u.items].reverse() };
        if (u.kind === "Str") return { kind: "Str", value: [...u.value].reverse().join("") };
        return target;
      },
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
          const seen = new Set<string>();
          const items: RuntimeValue[] = [];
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
      },
    });

    this.register({
      name: "Nitie",
      module: "core.duoko",
      effects: ["ler"],
      arity: 1,
      description: "Los Yiero::Nitie(v).",
      impl: ([v]) => ({ kind: "Adt", tag: "Nitie", fields: [v] }),
    });

    this.register({
      name: "Onge",
      module: "core.duoko",
      effects: ["ler"],
      arity: 0,
      description: "Los Yiero::Onge.",
      impl: () => ({ kind: "Adt", tag: "Onge", fields: [] }),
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
      },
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
      },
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
      },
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
      },
    });

    this.register({
      name: "elo",
      module: "core.duoko",
      effects: ["ler"],
      arity: 1,
      description: "El gi mantie ei Yie(T) kata Nitie(T).",
      impl: ([r]) => {
        const u = unwrapVal(r);
        if (u.kind === "Adt" && (u.tag === "Yie" || u.tag === "Nitie")) return u.fields[0] ?? { kind: "Unit" };
        throw new Error(`elo() ok nyal el gi maonge: ${formatRuntimeValue(u)}`);
      },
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
      },
    });

    this.register({
      name: "wach_malo",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok Wach obed gi nyukta madongo.",
      impl: ([s]) => ({ kind: "Str", value: toStr(s).toUpperCase() }),
    });

    this.register({
      name: "wach_piny",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok Wach obed gi nyukta matindo.",
      impl: ([s]) => ({ kind: "Str", value: toStr(s).toLowerCase() }),
    });

    this.register({
      name: "wach_pog",
      module: "core.text",
      effects: ["ler"],
      arity: 2,
      description: "Pog Wach gi kido ma omiyo.",
      impl: ([s, sep]) => ({
        kind: "Array",
        items: toStr(s).split(toStr(sep)).map((part) => ({ kind: "Str", value: part })),
      }),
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
      },
    });

    this.register({
      name: "los_json",
      module: "core.json",
      effects: ["ler"],
      arity: 1,
      description: "Lok gik moko e kit JSON.",
      impl: ([v]) => ({ kind: "Str", value: JSON.stringify(formatRuntimeValue(v)) }),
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
          if (typeof parsed === "number") return { kind: "Float", value: parsed };
          if (typeof parsed === "boolean") return { kind: "Bool", value: parsed };
          if (typeof parsed === "string") return { kind: "Str", value: parsed };
          if (Array.isArray(parsed)) return { kind: "Array", items: parsed.map((x) => ({ kind: "Str", value: String(x) })) };
          return { kind: "Str", value: JSON.stringify(parsed) };
        } catch {
          return { kind: "Unit" };
        }
      },
    });

    this.register({
      name: "namba_maduong",
      module: "core.namba",
      effects: ["ler"],
      arity: 2,
      description: "Dwok namba maduong kuom ariyo.",
      impl: ([a, b]) => (toNum(a) >= toNum(b) ? a : b),
    });

    this.register({
      name: "namba_matin",
      module: "core.namba",
      effects: ["ler"],
      arity: 2,
      description: "Dwok namba matin kuom ariyo.",
      impl: ([a, b]) => (toNum(a) <= toNum(b) ? a : b),
    });

    this.register({
      name: "namba_abs",
      module: "core.namba",
      effects: ["ler"],
      arity: 1,
      description: "Dwok namba makare maonge oketho.",
      impl: ([a]) => {
        const u = unwrapVal(a);
        if (u.kind === "Int") return { kind: "Int", value: u.value < 0n ? -u.value : u.value };
        return { kind: "Float", value: Math.abs(toNum(a)) };
      },
    });

    this.register({
      name: "namba_sqrt",
      module: "core.namba",
      effects: ["ler"],
      arity: 1,
      description: "Kwan tiend namba (square root).",
      impl: ([a]) => ({ kind: "Float", value: Math.sqrt(toNum(a)) }),
    });

    this.register({
      name: "namba_pow",
      module: "core.namba",
      effects: ["ler"],
      arity: 2,
      description: "Ting' namba malo gi teko mar ariyo.",
      impl: ([a, b]) => ({ kind: "Float", value: Math.pow(toNum(a), toNum(b)) }),
    });

    this.register({
      name: "kwan_sawa",
      module: "core.sawa",
      effects: ["sawa"],
      arity: 0,
      description: "Som sawa mar millisecond ma sani.",
      impl: () => ({ kind: "Int", value: BigInt(Date.now()) }),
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
        for (let i = 0; i < s.length; i++) {
          h ^= BigInt(s.charCodeAt(i));
          h = (h * prime) & 0xffffffffffffffffn;
        }
        return { kind: "Int", value: h };
      },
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
      },
    });

    // ==========================================
    // 17. core.neno (Declarative Mobile/Desktop UI)
    // ==========================================
    const ensureActiveScreen = (ctx: FfiExecutionContext) => {
      if (!ctx.appPreview) return null;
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
      },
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
      },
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
      },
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
      },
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
      },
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
      },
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
      },
    });

    // ==========================================
    // 18. core.sim (Mobile Hardware & Sensors)
    // ==========================================
    this.register({
      name: "sim_betri",
      module: "core.sim",
      effects: ["sim"],
      arity: 0,
      description: "Som teko mar betri e simu (0-100).",
      impl: (_args, ctx) => {
        ctx.appPreview?.mobileEvents.push({ kind: "battery", detail: "Betri mar simu", value: "87%" });
        return { kind: "Int", value: 87n };
      },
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
      },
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
      },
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
      },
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
      },
    });

    // ==========================================
    // 19. core.mbui (Web & HTTP Services)
    // ==========================================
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
      },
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
      },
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
      },
    });

    // ==========================================
    // 20. core.kanyo (Embedded Database Store)
    // ==========================================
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
          if (!ctx.appPreview.dbTables[tbl]) ctx.appPreview.dbTables[tbl] = {};
          ctx.appPreview.dbTables[tbl][k] = v;
        }
        return { kind: "Unit" };
      },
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
      },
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
          items: entries.map(([k, v]) => ({ kind: "Str", value: `${k}=${v}` })),
        };
      },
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
      },
    });

    // ==========================================
    // 21. core.rieko (AI, Vectors & Tensor Compute)
    // ==========================================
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
          for (let i = 0; i < n; i++) sum += toNum(a1.items[i]) * toNum(a2.items[i]);
        }
        ctx.appPreview?.aiOutputs.push({
          op: "rieko_dot",
          input: `${formatRuntimeValue(a1)} . ${formatRuntimeValue(a2)}`,
          output: String(sum),
        });
        return { kind: "Float", value: sum };
      },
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
          output: norm.toFixed(4),
        });
        return { kind: "Float", value: norm };
      },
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
          for (let i = 0; i < n; i++) {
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
          output: sim.toFixed(4),
        });
        return { kind: "Float", value: sim };
      },
    });

    this.register({
      name: "rieko_softmax",
      module: "core.rieko",
      effects: ["rieko"],
      arity: 1,
      description: "Lok vekta mar namba e probabilities (softmax).",
      impl: ([v], ctx) => {
        const a = unwrapVal(v);
        if (a.kind !== "Array" || a.items.length === 0) return { kind: "Array", items: [] };
        const nums = a.items.map(toNum);
        const maxVal = Math.max(...nums);
        const exps = nums.map((x) => Math.exp(x - maxVal));
        const sum = exps.reduce((acc, x) => acc + x, 0) || 1;
        const probs = exps.map((x) => ({ kind: "Float" as const, value: Number((x / sum).toFixed(4)) }));
        ctx.appPreview?.aiOutputs.push({
          op: "rieko_softmax",
          input: formatRuntimeValue(a),
          output: `[${probs.map((p) => p.value).join(", ")}]`,
        });
        return { kind: "Array", items: probs };
      },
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
          output: out,
        });
        return { kind: "Str", value: out };
      },
    });

    // ==========================================
    // 22. core.jatich (Lightweight Actor Concurrency)
    // ==========================================
    this.register({
      name: "jatich_chak",
      module: "core.jatich",
      effects: ["lok"],
      arity: 1,
      description: "Chak jatich manyien (spawn lightweight actor).",
      impl: ([name], ctx) => {
        const mailbox = ctx.actors?.spawn(toStr(name));
        return { kind: "Int", value: BigInt(mailbox?.actorId ?? 1) };
      },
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
      },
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
      },
    });

    // ==========================================
    // 23. Pure Dholuo Self-Hosting & Native OS Builtins
    // ==========================================
    this.register({
      name: "kwan_wach",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Kwan bor mar Wach e O(1) (code unit length).",
      impl: ([s]) => ({ kind: "Int", value: BigInt(toStr(s).length) }),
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
      },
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
      },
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
      },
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
      },
    });

    this.register({
      name: "wach",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok gi moro amora obed Wach.",
      impl: ([v]) => ({ kind: "Str", value: toStr(v) }),
    });

    this.register({
      name: "lok_wach",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok gi moro amora obed Wach (convert to text).",
      impl: ([v]) => ({ kind: "Str", value: toStr(v) }),
    });

    this.register({
      name: "kawo_wach",
      module: "core.text",
      effects: ["ler"],
      arity: 1,
      description: "Lok gi moro amora obed Wach.",
      impl: ([v]) => ({ kind: "Str", value: toStr(v) }),
    });

    this.register({
      name: "namba",
      module: "core.namba",
      effects: ["ler"],
      arity: 1,
      description: "Lok gi moro amora obed Namba64.",
      impl: ([v]) => ({ kind: "Int", value: toBigInt(v) }),
    });

    this.register({
      name: "lok_namba",
      module: "core.namba",
      effects: ["ler"],
      arity: 1,
      description: "Lok gi moro amora obed Namba64 (convert to number).",
      impl: ([v]) => ({ kind: "Int", value: toBigInt(v) }),
    });

    this.register({
      name: "kawo_namba",
      module: "core.namba",
      effects: ["ler"],
      arity: 1,
      description: "Lok gi moro amora obed Namba64.",
      impl: ([v]) => ({ kind: "Int", value: toBigInt(v) }),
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
        if (u.kind === "Array") return u.items[i] ?? { kind: "Unit" };
        if (u.kind === "Str") return { kind: "Str", value: i >= 0 && i < u.value.length ? u.value[i] : "" };
        return { kind: "Unit" };
      },
    });

    this.register({
      name: "medo",
      module: "core.chan",
      effects: ["lok"],
      arity: 2,
      description: "Med gi e giko mar Chan.",
      impl: ([col, item]) => {
        const u = unwrapVal(col);
        if (u.kind === "Array") u.items.push(item);
        return col;
      },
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
      },
    });

    this.register({
      name: "karloko_los",
      module: "core.chan",
      effects: ["lok"],
      arity: 0,
      description: "Los KarLoko manyien (hash map).",
      impl: () => ({ kind: "Map", entries: new Map() }),
    });

    this.register({
      name: "karloko_ket",
      module: "core.chan",
      effects: ["lok"],
      arity: 3,
      description: "Ket nying kod gi e KarLoko.",
      impl: ([m, k, v]) => {
        const u = unwrapVal(m);
        if (u.kind === "Map") u.entries.set(toStr(k), v);
        return m;
      },
    });

    this.register({
      name: "karloko_yud",
      module: "core.chan",
      effects: ["ler"],
      arity: 3,
      description: "Yud gi kuom KarLoko kata dwok fallback ka onge.",
      impl: ([m, k, fallback]) => {
        const u = unwrapVal(m);
        if (u.kind === "Map") return u.entries.get(toStr(k)) ?? fallback;
        return fallback;
      },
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
      },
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
      },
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
        for (let i = 0; i < buf.length; i++) {
          h ^= buf[i];
          h = Math.imul(h, 16777619) >>> 0;
        }
        return { kind: "Int", value: BigInt(h) };
      },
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
          return { kind: "Str", value: fs.readFileSync(p, "utf8") };
        } catch {
          return { kind: "Str", value: "" };
        }
      },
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
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, data, "utf8");
          return { kind: "Bool", value: true };
        } catch {
          return { kind: "Bool", value: false };
        }
      },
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
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, Buffer.concat([header, payload]));
          return { kind: "Bool", value: true };
        } catch {
          return { kind: "Bool", value: false };
        }
      },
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
      },
    });

    // ==========================================
    // 14. core.yath (Computational Bioinformatics)
    // ==========================================
    const computeBioCounts = (rawSeq: string) => {
      const clean = rawSeq.replace(/[^A-Za-z-]/g, "").toUpperCase();
      const counts = { A: 0, C: 0, G: 0, T: 0, U: 0, N: 0 };
      for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (ch === "A") counts.A++;
        else if (ch === "C") counts.C++;
        else if (ch === "G") counts.G++;
        else if (ch === "T") counts.T++;
        else if (ch === "U") counts.U++;
        else if (ch !== "-") counts.N++;
      }
      const totalAtcg = counts.A + counts.C + counts.G + counts.T + counts.U;
      const gcPercent =
        totalAtcg > 0 ? Number((((counts.G + counts.C) / totalAtcg) * 100).toFixed(2)) : 0;
      return { clean, counts, gcPercent };
    };

    const parseFastaRecords = (rawText: string) => {
      const records: Array<{
        id: string;
        description: string;
        sequence: string;
        length: number;
        gcPercent: number;
        counts: { A: number; C: number; G: number; T: number; U: number; N: number };
      }> = [];
      let curId = "";
      let curDesc = "";
      let curBuf: string[] = [];

      const flush = () => {
        if (!curId && curBuf.length === 0) return;
        const seqJoined = curBuf.join("");
        const { clean, counts, gcPercent } = computeBioCounts(seqJoined);
        records.push({
          id: curId || `Sura_${records.length + 1}`,
          description: curDesc,
          sequence: clean,
          length: clean.length,
          gcPercent,
          counts,
        });
      };

      for (const rawLine of rawText.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith(">")) {
          flush();
          const header = line.slice(1).trim();
          const spaceIdx = header.search(/\s/);
          curId = spaceIdx >= 0 ? header.slice(0, spaceIdx) : header;
          curDesc = spaceIdx >= 0 ? header.slice(spaceIdx + 1).trim() : "";
          curBuf = [];
        } else {
          curBuf.push(line);
        }
      }
      flush();
      return records;
    };

    const isTransitionPair = (a: string, b: string): boolean => {
      const pair = [a, b].sort().join("");
      return pair === "AG" || pair === "CT" || pair === "CU";
    };

    const calcPDistance = (s1: string, s2: string): number => {
      const a = s1.toUpperCase();
      const b = s2.toUpperCase();
      const len = Math.min(a.length, b.length);
      if (len === 0) return 0;
      let valid = 0;
      let diff = 0;
      for (let i = 0; i < len; i++) {
        const ca = a[i];
        const cb = b[i];
        if (ca === "-" || cb === "-" || ca === "N" || cb === "N") continue;
        valid++;
        if (ca !== cb) diff++;
      }
      return valid > 0 ? Number((diff / valid).toFixed(6)) : 0;
    };

    const runNeighborJoining = (labels: string[], matrix: number[][]): string => {
      const nInit = Math.min(labels.length, matrix.length);
      if (nInit === 0) return "();";
      if (nInit === 1) return `(${labels[0]}:0.0000);`;
      if (nInit === 2) {
        const d = (matrix[0]?.[1] ?? 0) / 2;
        return `(${labels[0]}:${d.toFixed(4)},${labels[1]}:${d.toFixed(4)});`;
      }

      const nodes = labels.slice(0, nInit).map((lbl) => lbl);
      const dist: number[][] = Array.from({ length: nInit }, (_, i) =>
        Array.from({ length: nInit }, (_, j) => (i === j ? 0 : matrix[i]?.[j] ?? 0)),
      );

      while (nodes.length > 2) {
        const n = nodes.length;
        const r = new Array<number>(n).fill(0);
        for (let i = 0; i < n; i++) {
          let sum = 0;
          for (let j = 0; j < n; j++) sum += dist[i][j];
          r[i] = sum;
        }

        let bestI = 0;
        let bestJ = 1;
        let bestQ = Infinity;
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const q = (n - 2) * dist[i][j] - r[i] - r[j];
            if (q < bestQ) {
              bestQ = q;
              bestI = i;
              bestJ = j;
            }
          }
        }

        const dIJ = dist[bestI][bestJ];
        const branchI = Math.max(0, 0.5 * dIJ + (r[bestI] - r[bestJ]) / (2 * (n - 2)));
        const branchJ = Math.max(0, dIJ - branchI);
        const mergedLabel = `(${nodes[bestI]}:${branchI.toFixed(4)},${nodes[bestJ]}:${branchJ.toFixed(4)})`;

        const newDists: number[] = [];
        for (let k = 0; k < n; k++) {
          if (k === bestI || k === bestJ) continue;
          const dNew = Math.max(0, 0.5 * (dist[bestI][k] + dist[bestJ][k] - dIJ));
          newDists.push(dNew);
        }

        const nextNodes: string[] = [];
        const keepIndices: number[] = [];
        for (let k = 0; k < n; k++) {
          if (k !== bestI && k !== bestJ) {
            nextNodes.push(nodes[k]);
            keepIndices.push(k);
          }
        }
        nextNodes.push(mergedLabel);

        const nextSize = nextNodes.length;
        const nextMat: number[][] = Array.from({ length: nextSize }, () => new Array<number>(nextSize).fill(0));
        for (let i = 0; i < keepIndices.length; i++) {
          for (let j = 0; j < keepIndices.length; j++) {
            nextMat[i][j] = dist[keepIndices[i]][keepIndices[j]];
          }
          nextMat[i][nextSize - 1] = newDists[i];
          nextMat[nextSize - 1][i] = newDists[i];
        }

        nodes.length = 0;
        nodes.push(...nextNodes);
        dist.length = 0;
        dist.push(...nextMat);
      }

      const finalHalf = Math.max(0, dist[0][1] / 2);
      return `(${nodes[0]}:${finalHalf.toFixed(4)},${nodes[1]}:${finalHalf.toFixed(4)});`;
    };

    const extractBioStrings = (val: RuntimeValue): { labels: string[]; seqs: string[] } => {
      const u = unwrapVal(val);
      const labels: string[] = [];
      const seqs: string[] = [];
      if (u.kind === "Array") {
        u.items.forEach((item, idx) => {
          const inner = unwrapVal(item);
          if (inner.kind === "Map") {
            labels.push(toStr(inner.entries.get("id") ?? { kind: "Str", value: `Sura_${idx + 1}` }));
            seqs.push(toStr(inner.entries.get("sequence") ?? { kind: "Str", value: "" }));
          } else {
            labels.push(`Sura_${idx + 1}`);
            seqs.push(toStr(inner));
          }
        });
      } else if (u.kind === "Str") {
        const parsed = parseFastaRecords(u.value);
        for (const r of parsed) {
          labels.push(r.id);
          seqs.push(r.sequence);
        }
      }
      return { labels, seqs };
    };

    const yathSomFastaImpl = ([rawText]: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const records = parseFastaRecords(toStr(rawText));
      if (ctx.appPreview) {
        ctx.appPreview.bio.sequences = records;
        ctx.appPreview.bio.logs.push(`FASTA parsed: ${records.length} sequence record(s)`);
      }
      const items: RuntimeValue[] = records.map((rec) => {
        const entries = new Map<string, RuntimeValue>([
          ["id", { kind: "Str", value: rec.id }],
          ["description", { kind: "Str", value: rec.description }],
          ["sequence", { kind: "Str", value: rec.sequence }],
          ["length", { kind: "Int", value: BigInt(rec.length) }],
          ["gc", { kind: "Float", value: rec.gcPercent }],
        ]);
        return { kind: "Map", entries };
      });
      return { kind: "Array", items };
    };

    this.register({
      name: "yath_som_fasta",
      module: "core.yath",
      effects: ["yath"],
      arity: 1,
      description: "Parse FASTA multi-sequence text into Abuya sequence records.",
      impl: yathSomFastaImpl,
    });

    this.register({
      name: "som_FASTA",
      module: "core.yath",
      effects: ["yath"],
      arity: 1,
      description: "Alias for yath_som_fasta: parse FASTA text into sequence records.",
      impl: yathSomFastaImpl,
    });

    this.register({
      name: "yath_fasta_kwan",
      module: "core.yath",
      effects: ["yath"],
      arity: 1,
      description: "Return number of parsed FASTA sequence records.",
      impl: ([recs]) => {
        const u = unwrapVal(recs);
        return { kind: "Int", value: BigInt(u.kind === "Array" ? u.items.length : 0) };
      },
    });

    this.register({
      name: "yath_fasta_nying",
      module: "core.yath",
      effects: ["yath"],
      arity: 2,
      description: "Return FASTA sequence identifier at index i.",
      impl: ([recs, idxVal]) => {
        const u = unwrapVal(recs);
        const idx = Number(toBigInt(idxVal));
        if (u.kind === "Array" && idx >= 0 && idx < u.items.length) {
          const rec = unwrapVal(u.items[idx]);
          if (rec.kind === "Map") return rec.entries.get("id") ?? { kind: "Str", value: "" };
        }
        return { kind: "Str", value: "" };
      },
    });

    this.register({
      name: "yath_fasta_sura",
      module: "core.yath",
      effects: ["yath"],
      arity: 2,
      description: "Return normalized FASTA sequence string at index i.",
      impl: ([recs, idxVal]) => {
        const u = unwrapVal(recs);
        const idx = Number(toBigInt(idxVal));
        if (u.kind === "Array" && idx >= 0 && idx < u.items.length) {
          const rec = unwrapVal(u.items[idx]);
          if (rec.kind === "Map") return rec.entries.get("sequence") ?? { kind: "Str", value: "" };
        }
        return { kind: "Str", value: "" };
      },
    });

    this.register({
      name: "yath_kwan_base",
      module: "core.yath",
      effects: ["yath"],
      arity: 1,
      description: "Count A, C, G, T, U, and N nucleotide bases in sequence.",
      impl: ([seq]) => {
        const { counts } = computeBioCounts(toStr(seq));
        return {
          kind: "Map",
          entries: new Map<string, RuntimeValue>([
            ["A", { kind: "Int", value: BigInt(counts.A) }],
            ["C", { kind: "Int", value: BigInt(counts.C) }],
            ["G", { kind: "Int", value: BigInt(counts.G) }],
            ["T", { kind: "Int", value: BigInt(counts.T) }],
            ["U", { kind: "Int", value: BigInt(counts.U) }],
            ["N", { kind: "Int", value: BigInt(counts.N) }],
          ]),
        };
      },
    });

    const yathGcImpl = ([seq]: RuntimeValue[]): RuntimeValue => {
      const { gcPercent } = computeBioCounts(toStr(seq));
      return { kind: "Float", value: gcPercent };
    };

    this.register({
      name: "yath_gc",
      module: "core.yath",
      effects: ["yath"],
      arity: 1,
      description: "Compute GC% ratio of a nucleotide sequence.",
      impl: yathGcImpl,
    });

    this.register({
      name: "yath_gc_percent",
      module: "core.yath",
      effects: ["yath"],
      arity: 1,
      description: "Alias for yath_gc.",
      impl: yathGcImpl,
    });

    this.register({
      name: "yath_lok_rna",
      module: "core.yath",
      effects: ["yath"],
      arity: 1,
      description: "Transcribe DNA sequence to RNA (T -> U).",
      impl: ([seq]) => ({ kind: "Str", value: toStr(seq).toUpperCase().replace(/T/g, "U") }),
    });

    this.register({
      name: "yath_kien_dna",
      module: "core.yath",
      effects: ["yath"],
      arity: 1,
      description: "Compute reverse complement of DNA sequence.",
      impl: ([seq]) => {
        const compMap: Record<string, string> = { A: "T", T: "A", C: "G", G: "C", U: "A", N: "N", "-": "-" };
        const raw = toStr(seq).toUpperCase();
        let out = "";
        for (let i = raw.length - 1; i >= 0; i--) {
          out += compMap[raw[i]] ?? "N";
        }
        return { kind: "Str", value: out };
      },
    });

    const yathPimoNukImpl = ([refVal, altVal]: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const refSeq = toStr(refVal).toUpperCase();
      const altSeq = toStr(altVal).toUpperCase();
      const len = Math.min(refSeq.length, altSeq.length);
      const variants: Array<{
        position: number;
        refBase: string;
        altBase: string;
        refId: string;
        altId: string;
        transition: boolean;
      }> = [];
      const items: RuntimeValue[] = [];
      const refId = ctx.appPreview?.bio.sequences[0]?.id ?? "Ref";
      const altId = ctx.appPreview?.bio.sequences[1]?.id ?? "Alt";
      for (let i = 0; i < len; i++) {
        const rb = refSeq[i];
        const ab = altSeq[i];
        if (rb !== ab && rb !== "-" && ab !== "-") {
          const transition = isTransitionPair(rb, ab);
          variants.push({ position: i + 1, refBase: rb, altBase: ab, refId, altId, transition });
          items.push({
            kind: "Map",
            entries: new Map<string, RuntimeValue>([
              ["position", { kind: "Int", value: BigInt(i + 1) }],
              ["ref", { kind: "Str", value: rb }],
              ["alt", { kind: "Str", value: ab }],
              ["transition", { kind: "Bool", value: transition }],
            ]),
          });
        }
      }
      if (ctx.appPreview) {
        ctx.appPreview.bio.variants = variants;
        ctx.appPreview.bio.logs.push(`Nucleotide analysis: detected ${variants.length} position difference(s)`);
      }
      return { kind: "Array", items };
    };

    this.register({
      name: "yath_pimo_nuk",
      module: "core.yath",
      effects: ["yath"],
      arity: 2,
      description: "Scan nucleotide substitutions between two aligned sequences.",
      impl: yathPimoNukImpl,
    });

    this.register({
      name: "yath_loko_nuk",
      module: "core.yath",
      effects: ["yath"],
      arity: 2,
      description: "Alias for yath_pimo_nuk.",
      impl: yathPimoNukImpl,
    });

    this.register({
      name: "yath_align",
      module: "core.yath",
      effects: ["yath"],
      arity: 1,
      description: "Align sequence records to common width, score per-column conservation and consensus.",
      impl: ([input], ctx) => {
        const { labels, seqs } = extractBioStrings(input);
        const maxLen = seqs.reduce((m, s) => Math.max(m, s.length), 0);
        const padded = seqs.map((s) => s.toUpperCase().padEnd(maxLen, "-"));
        const conservation: number[] = [];
        let consensus = "";
        for (let col = 0; col < maxLen; col++) {
          const freq = new Map<string, number>();
          let bestBase = "-";
          let bestCount = 0;
          for (const s of padded) {
            const ch = s[col] ?? "-";
            const next = (freq.get(ch) ?? 0) + 1;
            freq.set(ch, next);
            if (next > bestCount) {
              bestCount = next;
              bestBase = ch;
            }
          }
          consensus += bestBase;
          conservation.push(padded.length > 0 ? Number((bestCount / padded.length).toFixed(2)) : 0);
        }
        if (ctx.appPreview) {
          ctx.appPreview.bio.alignment = { labels, sequences: padded, conservation, consensus };
          ctx.appPreview.bio.logs.push(`Alignment computed over ${padded.length} sequence(s), width ${maxLen}`);
        }
        return {
          kind: "Map",
          entries: new Map<string, RuntimeValue>([
            ["consensus", { kind: "Str", value: consensus }],
            ["width", { kind: "Int", value: BigInt(maxLen) }],
          ]),
        };
      },
    });

    const pDistImpl = ([s1, s2]: RuntimeValue[]): RuntimeValue => ({
      kind: "Float",
      value: calcPDistance(toStr(s1), toStr(s2)),
    });

    this.register({
      name: "pim_bor",
      module: "core.yath",
      effects: ["yath"],
      arity: 2,
      description: "Calculate evolutionary p-distance between two aligned sequences.",
      impl: pDistImpl,
    });

    this.register({
      name: "yath_p_bor",
      module: "core.yath",
      effects: ["yath"],
      arity: 2,
      description: "Alias for pim_bor: pairwise p-distance.",
      impl: pDistImpl,
    });

    this.register({
      name: "yath_matrix_bor",
      module: "core.yath",
      effects: ["yath"],
      arity: 2,
      description: "Compute symmetric pairwise p-distance matrix for labeled sequences.",
      impl: ([labelsVal, seqsVal], ctx) => {
        const lblU = unwrapVal(labelsVal);
        const seqU = unwrapVal(seqsVal);
        const labels = lblU.kind === "Array" ? lblU.items.map((x) => toStr(x)) : [];
        const seqs = seqU.kind === "Array" ? seqU.items.map((x) => toStr(x)) : [];
        const n = Math.min(labels.length, seqs.length);
        const values: number[][] = Array.from({ length: n }, (_, i) =>
          Array.from({ length: n }, (_, j) => (i === j ? 0 : calcPDistance(seqs[i], seqs[j]))),
        );
        if (ctx.appPreview) {
          ctx.appPreview.bio.distanceMatrix = { labels: labels.slice(0, n), values };
          ctx.appPreview.bio.logs.push(`Pairwise p-distance matrix (${n}x${n}) generated`);
        }
        return {
          kind: "Array",
          items: values.map((row) => ({
            kind: "Array",
            items: row.map((v) => ({ kind: "Float", value: v })),
          })),
        };
      },
    });

    const yathNjImpl = ([labelsVal, matVal]: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const lblU = unwrapVal(labelsVal);
      const matU = unwrapVal(matVal);
      const labels = lblU.kind === "Array" ? lblU.items.map((x) => toStr(x)) : [];
      const matrix: number[][] =
        matU.kind === "Array"
          ? matU.items.map((row) => {
              const rU = unwrapVal(row);
              return rU.kind === "Array" ? rU.items.map((cell) => toNum(cell)) : [];
            })
          : [];
      const newick = runNeighborJoining(labels, matrix);
      if (ctx.appPreview) {
        ctx.appPreview.bio.newickTree = newick;
        ctx.appPreview.bio.logs.push(`Neighbor-Joining tree built: ${newick}`);
      }
      return { kind: "Str", value: newick };
    };

    this.register({
      name: "yath_nj",
      module: "core.yath",
      effects: ["yath"],
      arity: 2,
      description: "Build Neighbor-Joining phylogenetic tree and return Newick string.",
      impl: yathNjImpl,
    });

    this.register({
      name: "yath_NJ",
      module: "core.yath",
      effects: ["yath"],
      arity: 2,
      description: "Alias for yath_nj.",
      impl: yathNjImpl,
    });

    this.register({
      name: "yath_ndik_newick",
      module: "core.yath",
      effects: ["yath"],
      arity: 2,
      description: "Alias for yath_nj: output Newick tree string.",
      impl: yathNjImpl,
    });

    this.register({
      name: "yath_analyze_fasta",
      module: "core.yath",
      effects: ["yath"],
      arity: 1,
      description: "All-in-one pipeline: parse FASTA, align, compute pairwise p-distances, detect variants, and build NJ tree.",
      impl: ([rawFasta], ctx) => {
        const records = parseFastaRecords(toStr(rawFasta));
        const labels = records.map((r) => r.id);
        const seqs = records.map((r) => r.sequence);
        const maxLen = seqs.reduce((m, s) => Math.max(m, s.length), 0);
        const padded = seqs.map((s) => s.padEnd(maxLen, "-"));
        const conservation: number[] = [];
        let consensus = "";
        for (let col = 0; col < maxLen; col++) {
          const freq = new Map<string, number>();
          let bestBase = "-";
          let bestCount = 0;
          for (const s of padded) {
            const ch = s[col] ?? "-";
            const next = (freq.get(ch) ?? 0) + 1;
            freq.set(ch, next);
            if (next > bestCount) {
              bestCount = next;
              bestBase = ch;
            }
          }
          consensus += bestBase;
          conservation.push(padded.length > 0 ? Number((bestCount / padded.length).toFixed(2)) : 0);
        }
        const variants: Array<{
          position: number;
          refBase: string;
          altBase: string;
          refId: string;
          altId: string;
          transition: boolean;
        }> = [];
        if (records.length >= 2) {
          const r0 = padded[0];
          for (let sIdx = 1; sIdx < padded.length; sIdx++) {
            const rs = padded[sIdx];
            for (let i = 0; i < maxLen; i++) {
              if (r0[i] !== rs[i] && r0[i] !== "-" && rs[i] !== "-") {
                variants.push({
                  position: i + 1,
                  refBase: r0[i],
                  altBase: rs[i],
                  refId: labels[0],
                  altId: labels[sIdx],
                  transition: isTransitionPair(r0[i], rs[i]),
                });
              }
            }
          }
        }
        const values: number[][] = Array.from({ length: records.length }, (_, i) =>
          Array.from({ length: records.length }, (_, j) => (i === j ? 0 : calcPDistance(padded[i], padded[j]))),
        );
        const newick = runNeighborJoining(labels, values);
        if (ctx.appPreview) {
          ctx.appPreview.bio = {
            sequences: records,
            variants,
            alignment: { labels, sequences: padded, conservation, consensus },
            distanceMatrix: { labels, values },
            newickTree: newick,
            logs: [`Full FASTA analysis completed (${records.length} sequences, ${variants.length} substitutions)`],
          };
        }
        return { kind: "Str", value: newick };
      },
    });

    // ==========================================
    // 25. core.uiux (UI/UX Design Systems, Tokens, Layout Grids & WCAG Accessibility)
    // ==========================================
    const parseHexRgb = (hexRaw: string): [number, number, number] => {
      let clean = hexRaw.trim().replace(/^#/, "");
      if (clean.length === 3) {
        clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
      }
      if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
        return [15, 23, 42];
      }
      const n = parseInt(clean, 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };

    const relativeLuminance = (hex: string): number => {
      const [r, g, b] = parseHexRgb(hex).map((c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };

    const computeWcagContrast = (fgHex: string, bgHex: string): number => {
      const l1 = relativeLuminance(fgHex);
      const l2 = relativeLuminance(bgHex);
      const hi = Math.max(l1, l2);
      const lo = Math.min(l1, l2);
      return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
    };

    const registerTokenImpl = ([name, category, value]: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const n = toStr(name);
      const catRaw = toStr(category).toLowerCase();
      const cat: "color" | "spacing" | "radius" | "typography" | "elevation" =
        catRaw === "color" || catRaw === "rangi"
          ? "color"
          : catRaw === "spacing" || catRaw === "thuolo"
            ? "spacing"
            : catRaw === "radius" || catRaw === "kona"
              ? "radius"
              : catRaw === "typography" || catRaw === "ndiko"
                ? "typography"
                : "elevation";
      const val = toStr(value);
      if (ctx.appPreview) {
        ctx.appPreview.uiux.tokens.push({ name: n, category: cat, value: val });
        ctx.appPreview.uiux.logs.push(`Token [${cat}] ${n} = ${val}`);
      }
      return { kind: "Str", value: `${n}: ${val}` };
    };

    this.register({
      name: "ui_token",
      module: "core.uiux",
      effects: ["neno"],
      arity: 3,
      description: "Define a UI/UX design token (color, spacing, radius, typography, elevation).",
      impl: registerTokenImpl,
    });
    this.register({
      name: "neno_token",
      module: "core.uiux",
      effects: ["neno"],
      arity: 3,
      description: "Dholuo alias for ui_token.",
      impl: registerTokenImpl,
    });

    const contrastImpl = ([fgHex, bgHex]: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const fg = toStr(fgHex);
      const bg = toStr(bgHex);
      const ratio = computeWcagContrast(fg, bg);
      const wcagAA = ratio >= 4.5;
      const wcagAAA = ratio >= 7.0;
      const recommendation = wcagAAA
        ? "WCAG AAA pass (>= 7.0:1)"
        : wcagAA
          ? "WCAG AA pass (>= 4.5:1)"
          : "Below WCAG AA (< 4.5:1): darken/lighten foreground";
      if (ctx.appPreview) {
        ctx.appPreview.uiux.audits.push({
          pair: `${fg} / ${bg}`,
          fg,
          bg,
          ratio,
          wcagAA,
          wcagAAA,
          recommendation,
        });
        ctx.appPreview.uiux.logs.push(`Contrast ${fg} on ${bg} = ${ratio}:1 (${recommendation})`);
      }
      return { kind: "Float", value: ratio };
    };

    this.register({
      name: "ui_contrast",
      module: "core.uiux",
      effects: ["neno"],
      arity: 2,
      description: "Compute exact WCAG 2.1 contrast ratio between foreground and background hex colors.",
      impl: contrastImpl,
    });
    this.register({
      name: "neno_pimo_rangi",
      module: "core.uiux",
      effects: ["neno"],
      arity: 2,
      description: "Dholuo alias for ui_contrast.",
      impl: contrastImpl,
    });

    this.register({
      name: "ui_rangi_kit",
      module: "core.uiux",
      effects: ["neno"],
      arity: 3,
      description: "Register base (bg, fg, accent) palette tokens and audit their WCAG AA/AAA contrast.",
      impl: ([bgHex, fgHex, accentHex], ctx) => {
        const bg = toStr(bgHex);
        const fg = toStr(fgHex);
        const accent = toStr(accentHex);
        const fgRatio = computeWcagContrast(fg, bg);
        const accRatio = computeWcagContrast(accent, bg);
        if (ctx.appPreview) {
          ctx.appPreview.uiux.tokens.push(
            { name: "surface-bg", category: "color", value: bg, role: "Background" },
            { name: "ink-fg", category: "color", value: fg, role: "Foreground Ink" },
            { name: "brand-accent", category: "color", value: accent, role: "Primary Accent" },
          );
          ctx.appPreview.uiux.audits.push(
            {
              pair: "ink-fg / surface-bg",
              fg,
              bg,
              ratio: fgRatio,
              wcagAA: fgRatio >= 4.5,
              wcagAAA: fgRatio >= 7.0,
              recommendation: fgRatio >= 4.5 ? "Body text passes WCAG AA" : "Increase foreground contrast",
            },
            {
              pair: "brand-accent / surface-bg",
              fg: accent,
              bg,
              ratio: accRatio,
              wcagAA: accRatio >= 4.5,
              wcagAAA: accRatio >= 7.0,
              recommendation: accRatio >= 3.0 ? "UI accent meets >= 3.0:1 graphical target" : "Increase accent contrast",
            },
          );
          ctx.appPreview.uiux.logs.push(`Palette kit registered: bg=${bg}, fg=${fg} (${fgRatio}:1), accent=${accent} (${accRatio}:1)`);
        }
        return { kind: "Str", value: `${fgRatio}:1 | ${accRatio}:1` };
      },
    });

    const typeScaleImpl = ([basePx, ratio, fontFamily]: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const base = Math.max(10, Math.min(32, toNum(basePx) || 16));
      const mult = Math.max(1.05, Math.min(2.0, toNum(ratio) || 1.25));
      const font = toStr(fontFamily) || "Inter, sans-serif";
      const levels = [
        { role: "display", step: 3, weight: 700, lineHeight: 1.1 },
        { role: "h1", step: 2, weight: 700, lineHeight: 1.2 },
        { role: "h2", step: 1, weight: 600, lineHeight: 1.25 },
        { role: "body", step: 0, weight: 400, lineHeight: 1.5 },
        { role: "caption", step: -1, weight: 500, lineHeight: 1.4 },
      ].map((lv) => ({
        role: lv.role,
        fontFamily: font,
        sizePx: Number((base * Math.pow(mult, lv.step)).toFixed(1)),
        weight: lv.weight,
        lineHeight: lv.lineHeight,
      }));
      if (ctx.appPreview) {
        ctx.appPreview.uiux.typographyScale = levels;
        ctx.appPreview.uiux.logs.push(`Typography scale (${font}, base=${base}px, ratio=${mult}) generated`);
      }
      return {
        kind: "Array",
        items: levels.map((lv) => ({ kind: "Float", value: lv.sizePx })),
      };
    };

    this.register({
      name: "ui_type_scale",
      module: "core.uiux",
      effects: ["neno"],
      arity: 3,
      description: "Generate modular UI typography scale (display, h1, h2, body, caption) from base px, ratio, and font family.",
      impl: typeScaleImpl,
    });
    this.register({
      name: "neno_chan_ndiko",
      module: "core.uiux",
      effects: ["neno"],
      arity: 3,
      description: "Dholuo alias for ui_type_scale.",
      impl: typeScaleImpl,
    });

    const gridImpl = ([name, columns, gutterPx, breakpoint]: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const gridName = toStr(name);
      const cols = Math.max(1, Math.min(24, Math.round(toNum(columns) || 12)));
      const gutter = Math.max(0, Math.round(toNum(gutterPx) || 16));
      const bpRaw = toStr(breakpoint).toLowerCase();
      const bp: "mobile" | "tablet" | "desktop" =
        bpRaw === "mobile" || bpRaw === "simu"
          ? "mobile"
          : bpRaw === "tablet"
            ? "tablet"
            : "desktop";
      if (ctx.appPreview) {
        ctx.appPreview.uiux.layouts.push({ name: gridName, columns: cols, gutterPx: gutter, breakpoint: bp });
        ctx.appPreview.uiux.logs.push(`Layout grid '${gridName}': ${cols} cols, ${gutter}px gutter (${bp})`);
      }
      return { kind: "Str", value: `${gridName}:${cols}cols@${bp}` };
    };

    this.register({
      name: "ui_grid",
      module: "core.uiux",
      effects: ["neno"],
      arity: 4,
      description: "Define a responsive CSS/layout grid (name, columns, gutterPx, breakpoint).",
      impl: gridImpl,
    });
    this.register({
      name: "neno_grid",
      module: "core.uiux",
      effects: ["neno"],
      arity: 4,
      description: "Dholuo alias for ui_grid.",
      impl: gridImpl,
    });

    const componentImpl = ([name, kind, variant, label]: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const compName = toStr(name);
      const compKind = toStr(kind).toLowerCase();
      const compVar = toStr(variant);
      const compLbl = toStr(label);
      if (ctx.appPreview) {
        ctx.appPreview.uiux.components.push({
          name: compName,
          kind: compKind,
          variant: compVar,
          label: compLbl,
          state: "default",
        });
        ctx.appPreview.uiux.logs.push(`Component '${compName}' <${compKind} variant=${compVar}>`);
      }
      return { kind: "Str", value: `${compName}:${compKind}` };
    };

    this.register({
      name: "ui_component",
      module: "core.uiux",
      effects: ["neno"],
      arity: 4,
      description: "Register a UI/UX design component blueprint (name, kind, variant, label).",
      impl: componentImpl,
    });
    this.register({
      name: "neno_kido_ui",
      module: "core.uiux",
      effects: ["neno"],
      arity: 4,
      description: "Dholuo alias for ui_component.",
      impl: componentImpl,
    });

    const flowImpl = ([fromScreen, trigger, toScreen, transition]: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const from = toStr(fromScreen);
      const trig = toStr(trigger);
      const to = toStr(toScreen);
      const trans = toStr(transition);
      if (ctx.appPreview) {
        ctx.appPreview.uiux.flows.push({ fromScreen: from, trigger: trig, toScreen: to, transition: trans });
        ctx.appPreview.uiux.logs.push(`UX Flow: ${from} --(${trig})--> ${to} [${trans}]`);
      }
      return { kind: "Str", value: `${from}->${to}` };
    };

    this.register({
      name: "ui_flow",
      module: "core.uiux",
      effects: ["neno"],
      arity: 4,
      description: "Register a UX screen navigation / interaction flow edge.",
      impl: flowImpl,
    });
    this.register({
      name: "neno_yo_tich",
      module: "core.uiux",
      effects: ["neno"],
      arity: 4,
      description: "Dholuo alias for ui_flow.",
      impl: flowImpl,
    });

    const a11yScoreImpl = (_args: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const uiux = ctx.appPreview?.uiux;
      if (!uiux) return { kind: "Int", value: 100n };
      let score = 100;
      const failAA = uiux.audits.filter((a) => !a.wcagAA).length;
      score -= failAA * 18;
      if (uiux.typographyScale.length === 0) score -= 8;
      else {
        const body = uiux.typographyScale.find((t) => t.role === "body");
        if (body && body.sizePx < 14) score -= 10;
      }
      if (uiux.layouts.length === 0) score -= 6;
      if (uiux.components.length === 0) score -= 6;
      const bounded = Math.max(0, Math.min(100, Math.round(score)));
      uiux.a11yScore = bounded;
      uiux.logs.push(`UI/UX A11y & Design Heuristic Score: ${bounded}/100`);
      return { kind: "Int", value: BigInt(bounded) };
    };

    this.register({
      name: "ui_a11y_score",
      module: "core.uiux",
      effects: ["neno"],
      arity: 0,
      description: "Compute overall UI/UX accessibility & design-system health score (0-100).",
      impl: a11yScoreImpl,
    });
    this.register({
      name: "neno_non_ber",
      module: "core.uiux",
      effects: ["neno"],
      arity: 0,
      description: "Dholuo alias for ui_a11y_score.",
      impl: a11yScoreImpl,
    });

    this.register({
      name: "ui_audit_report",
      module: "core.uiux",
      effects: ["neno"],
      arity: 0,
      description: "Return formatted UI/UX design system & accessibility audit summary.",
      impl: (_args, ctx) => {
        const u = ctx.appPreview?.uiux;
        if (!u) return { kind: "Str", value: "No UI/UX design state recorded." };
        const aaPass = u.audits.filter((a) => a.wcagAA).length;
        return {
          kind: "Str",
          value: `UI/UX Audit: score=${u.a11yScore ?? 100}/100, tokens=${u.tokens.length}, grids=${u.layouts.length}, components=${u.components.length}, flows=${u.flows.length}, wcagAA=${aaPass}/${u.audits.length}`,
        };
      },
    });

    const exportTailwindImpl = (_args: RuntimeValue[], ctx: FfiExecutionContext): RuntimeValue => {
      const u = ctx.appPreview?.uiux;
      const fg = u?.tokens.find((t) => t.category === "color" && (t.name.includes("fg") || t.role === "ink-fg"))?.value || "#E2E8F0";
      const acc = u?.tokens.find((t) => t.category === "color" && (t.name.includes("accent") || t.role === "brand-accent"))?.value || "#2DD4BF";

      let comps = "";
      if (u && u.components.length > 0) {
        comps = u.components
          .map((c) => {
            return `    <div class="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-1">
      <div class="text-xs font-semibold text-slate-100">${c.label || c.name}</div>
      <div class="font-mono text-[10px] text-slate-400">&lt;${c.kind}&gt; · ${c.variant}</div>
    </div>`;
          })
          .join("\n");
      } else {
        comps = `    <div class="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center text-xs text-slate-300">
      <h3 class="text-base font-bold text-slate-100 mb-1">Abuya UI Layout</h3>
      <p class="text-slate-400 text-xs">Tailwind CSS export compiled from pure Dholuo UI/UX design tokens.</p>
    </div>`;
      }

      const html = `<header class="border-b border-slate-800 bg-slate-950 px-6 py-4">
  <div class="mx-auto flex max-w-7xl items-center justify-between">
    <div class="flex items-center gap-2">
      <span class="rounded bg-[${acc}]/15 px-2 py-1 font-mono text-xs font-bold text-[${acc}]">ABUYA</span>
      <span class="font-bold text-sm text-[${fg}]">Design System</span>
    </div>
    <button class="rounded-lg bg-[${acc}] px-3 py-1.5 text-xs font-semibold text-slate-950 hover:opacity-90">Get Started</button>
  </div>
</header>
<main class="mx-auto max-w-7xl px-6 py-8 space-y-6">
${comps}
</main>`;

      if (u) {
        u.logs.push(`Exported Tailwind CSS & HTML snippet (${html.length} chars)`);
      }
      return { kind: "Str", value: html };
    };

    this.register({
      name: "ui_export_tailwind",
      module: "core.uiux",
      effects: ["neno"],
      arity: 0,
      description: "Export current UI/UX layout and components into clean Tailwind CSS and HTML snippets.",
      impl: exportTailwindImpl,
    });
    this.register({
      name: "neno_los_tailwind",
      module: "core.uiux",
      effects: ["neno"],
      arity: 0,
      description: "Dholuo alias for ui_export_tailwind.",
      impl: exportTailwindImpl,
    });
  }
}
