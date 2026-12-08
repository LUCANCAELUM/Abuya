import type { CapabilitySet, RuntimeValue } from "./runtime.js";
import { formatRuntimeValue } from "./runtime.js";
import type { EffectKind } from "./spec.js";

export type StdlibModuleName =
  | "core.io"
  | "core.math"
  | "core.text"
  | "core.collections"
  | "core.result"
  | "core.sys";

export interface FfiFunctionSpec {
  name: string;
  module: StdlibModuleName | "ffi";
  effects: EffectKind[];
  arity: number | "variadic";
  description: string;
  impl: (args: RuntimeValue[], ctx: FfiExecutionContext) => RuntimeValue;
}

export interface FfiExecutionContext {
  capabilities: CapabilitySet;
  stdout: string[];
}

export class FfiRegistry {
  private functions = new Map<string, FfiFunctionSpec>();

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
    this.register({
      name: "print",
      module: "core.io",
      effects: ["io"],
      arity: "variadic",
      description: "Write formatted values to stdout.",
      impl: (args, ctx) => {
        ctx.stdout.push(args.map((v) => formatRuntimeValue(v.kind === "Borrow" ? v.value : v)).join(" "));
        return { kind: "Unit" };
      },
    });

    this.register({
      name: "println",
      module: "core.io",
      effects: ["io"],
      arity: "variadic",
      description: "Write formatted values followed by newline.",
      impl: (args, ctx) => {
        ctx.stdout.push(args.map((v) => formatRuntimeValue(v.kind === "Borrow" ? v.value : v)).join(" "));
        return { kind: "Unit" };
      },
    });

    this.register({
      name: "len",
      module: "core.collections",
      effects: ["pure"],
      arity: 1,
      description: "Return length of List/Array or UTF-8 scalar length of String.",
      impl: ([v]) => {
        if (v.kind === "Array") return { kind: "Int", value: BigInt(v.items.length) };
        if (v.kind === "Str") return { kind: "Int", value: BigInt([...v.value].length) };
        if (v.kind === "Borrow") {
          if (v.value.kind === "Array") return { kind: "Int", value: BigInt(v.value.items.length) };
          if (v.value.kind === "Str") return { kind: "Int", value: BigInt([...v.value.value].length) };
        }
        return { kind: "Int", value: 0n };
      },
    });

    this.register({
      name: "__index",
      module: "core.collections",
      effects: ["pure"],
      arity: 2,
      description: "Index into a List/Array or String.",
      impl: ([target, idx]) => {
        const i = idx.kind === "Int" ? Number(idx.value) : 0;
        if (target.kind === "Array") {
          return target.items[i] ?? { kind: "Unit" };
        }
        if (target.kind === "Str") {
          const chars = [...target.value];
          return { kind: "Str", value: chars[i] ?? "" };
        }
        return { kind: "Unit" };
      },
    });

    this.register({
      name: "range",
      module: "core.collections",
      effects: ["pure"],
      arity: 1,
      description: "Build List<I64> from 0 up to n-1.",
      impl: ([n]) => {
        const count = n.kind === "Int" ? Math.max(0, Math.min(100_000, Number(n.value))) : 0;
        const items: RuntimeValue[] = [];
        for (let i = 0; i < count; i++) {
          items.push({ kind: "Int", value: BigInt(i) });
        }
        return { kind: "Array", items };
      },
    });

    this.register({
      name: "abs",
      module: "core.math",
      effects: ["pure"],
      arity: 1,
      description: "Absolute value of integer or float.",
      impl: ([v]) => {
        if (v.kind === "Int") return { kind: "Int", value: v.value < 0n ? -v.value : v.value };
        if (v.kind === "Float") return { kind: "Float", value: Math.abs(v.value) };
        return v;
      },
    });

    this.register({
      name: "sqrt",
      module: "core.math",
      effects: ["pure"],
      arity: 1,
      description: "Square root as F64.",
      impl: ([v]) => {
        const num = v.kind === "Float" ? v.value : v.kind === "Int" ? Number(v.value) : 0;
        return { kind: "Float", value: Math.sqrt(num) };
      },
    });

    this.register({
      name: "min",
      module: "core.math",
      effects: ["pure"],
      arity: 2,
      description: "Minimum of two numeric values.",
      impl: ([a, b]) => {
        if (a.kind === "Int" && b.kind === "Int") return { kind: "Int", value: a.value < b.value ? a.value : b.value };
        const na = a.kind === "Float" ? a.value : a.kind === "Int" ? Number(a.value) : 0;
        const nb = b.kind === "Float" ? b.value : b.kind === "Int" ? Number(b.value) : 0;
        return { kind: "Float", value: Math.min(na, nb) };
      },
    });

    this.register({
      name: "max",
      module: "core.math",
      effects: ["pure"],
      arity: 2,
      description: "Maximum of two numeric values.",
      impl: ([a, b]) => {
        if (a.kind === "Int" && b.kind === "Int") return { kind: "Int", value: a.value > b.value ? a.value : b.value };
        const na = a.kind === "Float" ? a.value : a.kind === "Int" ? Number(a.value) : 0;
        const nb = b.kind === "Float" ? b.value : b.kind === "Int" ? Number(b.value) : 0;
        return { kind: "Float", value: Math.max(na, nb) };
      },
    });

    this.register({
      name: "upper",
      module: "core.text",
      effects: ["pure"],
      arity: 1,
      description: "Uppercase a UTF-8 String.",
      impl: ([s]) => ({ kind: "Str", value: formatRuntimeValue(s).toUpperCase() }),
    });

    this.register({
      name: "lower",
      module: "core.text",
      effects: ["pure"],
      arity: 1,
      description: "Lowercase a UTF-8 String.",
      impl: ([s]) => ({ kind: "Str", value: formatRuntimeValue(s).toLowerCase() }),
    });

    this.register({
      name: "concat",
      module: "core.text",
      effects: ["pure"],
      arity: 2,
      description: "Concatenate two strings.",
      impl: ([a, b]) => ({ kind: "Str", value: formatRuntimeValue(a) + formatRuntimeValue(b) }),
    });

    this.register({
      name: "is_yie",
      module: "core.result",
      effects: ["pure"],
      arity: 1,
      description: "Returns true if Result<T, E> is Yie(T).",
      impl: ([r]) => ({ kind: "Bool", value: r.kind === "Adt" && r.tag === "Yie" }),
    });

    this.register({
      name: "is_ketho",
      module: "core.result",
      effects: ["pure"],
      arity: 1,
      description: "Returns true if Result<T, E> is Ketho(E).",
      impl: ([r]) => ({ kind: "Bool", value: r.kind === "Adt" && r.tag === "Ketho" }),
    });

    this.register({
      name: "unwrap_or",
      module: "core.result",
      effects: ["pure"],
      arity: 2,
      description: "Unwrap Yie(v) or return fallback.",
      impl: ([r, fallback]) => (r.kind === "Adt" && r.tag === "Yie" ? r.fields[0] ?? fallback : fallback),
    });

    this.register({
      name: "Some",
      module: "core.result",
      effects: ["pure"],
      arity: 1,
      description: "Construct Option::Some(v).",
      impl: ([v]) => ({ kind: "Adt", tag: "Some", fields: [v] }),
    });

    this.register({
      name: "None",
      module: "core.result",
      effects: ["pure"],
      arity: 0,
      description: "Construct Option::None.",
      impl: () => ({ kind: "Adt", tag: "None", fields: [] }),
    });

    this.register({
      name: "clock_ms",
      module: "core.sys",
      effects: ["clock"],
      arity: 0,
      description: "Read epoch milliseconds (requires !{clock}).",
      impl: () => ({ kind: "Int", value: BigInt(Date.now()) }),
    });
  }
}
