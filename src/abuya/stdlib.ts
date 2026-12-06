import fs from "node:fs";
import { createRequire } from "node:module";
import { AbuyaError } from "./errors.js";
import {
  AbuyaMap,
  AbuyaSet,
  AbuyaTuple,
  AbuyaVal,
  BoundMethod,
  Builtin,
  Env,
  FunctionObj,
  ModuleObj,
  ThrowSig,
  TimeoutSig,
  isNum,
  show,
  tname,
  toFloat,
  validKey,
  valuesEqual,
} from "./runtime.js";

const require = createRequire(import.meta.url);

export interface TestRunHooks {
  recordAssertion: () => void;
  runCase?: (name: string, fn: AbuyaVal, pos: { line: number; col: number }) => Promise<AbuyaVal>;
}

export interface InterpContext {
  permissions: Set<string>;
  callValue?: (
    f: AbuyaVal,
    args: AbuyaVal[],
    pos: { line: number; col: number; file?: "main" | "tests" },
  ) => Promise<AbuyaVal>;
  testHooks?: TestRunHooks;
}

function rt(msg: string): AbuyaError {
  return new AbuyaError("runtime", msg, 0, 0);
}

function failAssert(msg: string, hint?: string, expected?: string, actual?: string): AbuyaError {
  const err = new AbuyaError("assertion", msg, 0, 0, hint);
  if (expected !== undefined) err.expected = expected;
  if (actual !== undefined) err.actual = actual;
  return err;
}

function needNum(v: AbuyaVal, fn: string): number {
  if (!isNum(v)) throw rt(`${fn} needs a number, got ${tname(v)}`);
  return toFloat(v);
}

function needStr(v: AbuyaVal, fn: string): string {
  if (typeof v !== "string") throw rt(`${fn} needs a string, got ${tname(v)}`);
  return v;
}

function needNums(v: AbuyaVal, fn: string): number[] {
  return needNumVals(v, fn).map(toFloat);
}

function needNumVals(v: AbuyaVal, fn: string): Array<bigint | number> {
  let arr: AbuyaVal[];
  if (Array.isArray(v)) arr = v;
  else if (v instanceof AbuyaTuple) arr = v.items;
  else throw rt(`${fn} needs a non-empty list of numbers`);
  if (arr.length === 0) throw rt(`${fn} needs a non-empty list of numbers`);
  return arr.map((x) => {
    if (!isNum(x)) throw rt(`${fn} needs a number, got ${tname(x)}`);
    return x;
  });
}

class Reg {
  readonly fns = new Map<string, [number, number, (args: AbuyaVal[]) => AbuyaVal | Promise<AbuyaVal>]>();
  readonly consts = new Map<string, AbuyaVal>();

  addFn(name: string, lo: number, hi: number | null, fn: (args: AbuyaVal[]) => AbuyaVal | Promise<AbuyaVal>): void {
    this.fns.set(name, [lo, hi ?? lo, fn]);
  }
}

const MATH = new Reg();
const STATS = new Reg();
const STR = new Reg();
const JSON_MOD = new Reg();
const BIO = new Reg();
const LIN = new Reg();
const ML = new Reg();
const FS_MOD = new Reg();
const DB_MOD = new Reg();
const NET_MOD = new Reg();
const TEST_MOD = new Reg();

MATH.consts.set("pi", Math.PI);
MATH.consts.set("euler", Math.E);

for (const [nm, f] of [
  ["sqrt", Math.sqrt],
  ["sin", Math.sin],
  ["cos", Math.cos],
  ["exp", Math.exp],
  ["floor", Math.floor],
  ["ceil", Math.ceil],
] as const) {
  MATH.addFn(nm, 1, 1, (a) => {
    const x = needNum(a[0], nm);
    if (nm === "sqrt" && x < 0) throw rt(`math domain error in ${nm}: math domain error`);
    const r = f(x);
    if (!Number.isFinite(r) || Number.isNaN(r)) {
      throw rt(`math domain error in ${nm}: math range error`);
    }
    return nm === "floor" || nm === "ceil" ? BigInt(Math.trunc(r)) : r;
  });
}

MATH.addFn("abs", 1, 1, (a) => {
  const v = a[0];
  if (!isNum(v)) throw rt(`abs needs a number, got ${tname(v)}`);
  return typeof v === "bigint" ? (v < 0n ? -v : v) : Math.abs(v);
});

MATH.addFn("pow", 2, 2, (a) => {
  const r = Math.pow(needNum(a[0], "pow"), needNum(a[1], "pow"));
  if (!Number.isFinite(r) || Number.isNaN(r)) throw rt("math domain error in pow: domain/range error");
  return r;
});

MATH.addFn("log", 1, 1, (a) => {
  const x = needNum(a[0], "log");
  if (x <= 0) throw rt("math domain error in log: argument must be positive");
  return Math.log(x);
});

STATS.addFn("sum", 1, 1, (a) => {
  let items: AbuyaVal[];
  if (Array.isArray(a[0])) items = a[0];
  else if (a[0] instanceof AbuyaTuple) items = a[0].items;
  else throw rt("sum needs a non-empty list of numbers");
  if (items.length === 0) throw rt("sum needs a non-empty list of numbers");
  let allInt = true;
  let intSum = 0n;
  let floatSum = 0;
  for (const x of items) {
    if (!isNum(x)) throw rt(`sum needs a number, got ${tname(x)}`);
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
  if (n % 2 === 1) return v[Math.floor(n / 2)];
  return (toFloat(v[n / 2 - 1]) + toFloat(v[n / 2])) / 2;
});

function varianceCalc(a: AbuyaVal[]): number {
  const v = needNums(a[0], "variance");
  if (v.length < 2) throw rt("variance needs at least 2 values");
  const m = v.reduce((s, x) => s + x, 0) / v.length;
  return v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1);
}

STATS.addFn("variance", 1, 1, varianceCalc);
STATS.addFn("stdev", 1, 1, (a) => Math.sqrt(varianceCalc(a)));
STATS.addFn("min", 1, 1, (a) => {
  const v = needNumVals(a[0], "min");
  let best = v[0];
  for (let i = 1; i < v.length; i++) if (toFloat(v[i]) < toFloat(best)) best = v[i];
  return best;
});
STATS.addFn("max", 1, 1, (a) => {
  const v = needNumVals(a[0], "max");
  let best = v[0];
  for (let i = 1; i < v.length; i++) if (toFloat(v[i]) > toFloat(best)) best = v[i];
  return best;
});

STR.addFn("upper", 1, 1, (a) => needStr(a[0], "upper").toUpperCase());
STR.addFn("lower", 1, 1, (a) => needStr(a[0], "lower").toLowerCase());
STR.addFn("trim", 1, 1, (a) => needStr(a[0], "trim").trim());
STR.addFn("split", 2, 2, (a) => {
  const sep = needStr(a[1], "split");
  if (sep === "") throw rt("split separator must not be empty");
  return needStr(a[0], "split").split(sep);
});
STR.addFn("join", 2, 2, (a) => {
  const arr = Array.isArray(a[0]) ? a[0] : a[0] instanceof AbuyaTuple ? a[0].items : null;
  if (!arr || !arr.every((x) => typeof x === "string")) throw rt("join needs a list of strings");
  return (arr as string[]).join(needStr(a[1], "join"));
});
STR.addFn("replace", 3, 3, (a) =>
  needStr(a[0], "replace").replaceAll(needStr(a[1], "replace"), needStr(a[2], "replace")),
);
STR.addFn("contains", 2, 2, (a) => needStr(a[0], "contains").includes(needStr(a[1], "contains")));
STR.addFn("starts_with", 2, 2, (a) => needStr(a[0], "starts_with").startsWith(needStr(a[1], "starts_with")));
STR.addFn("ends_with", 2, 2, (a) => needStr(a[0], "ends_with").endsWith(needStr(a[1], "ends_with")));
STR.addFn("to_int", 1, 1, (a) => {
  const s = needStr(a[0], "to_int").trim();
  if (!/^[+-]?\d+$/.test(s)) throw rt(`cannot convert '${a[0]}' to int`);
  return BigInt(s);
});
STR.addFn("to_str", 1, 1, (a) => show(a[0]));

function fromJson(v: unknown): AbuyaVal {
  if (v === null || typeof v === "boolean" || typeof v === "string") return v;
  if (typeof v === "number") return Number.isInteger(v) ? BigInt(v) : v;
  if (Array.isArray(v)) return v.map(fromJson);
  if (typeof v === "object") {
    const m = new AbuyaMap();
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      m.set(k, fromJson(val));
    }
    return m;
  }
  return null;
}

function dumpJsonPy(v: AbuyaVal): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw rt("cannot serialise non-finite float to JSON");
    return Number.isInteger(v) ? `${Object.is(v, -0) ? "-0" : v}.0` : String(v);
  }
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(dumpJsonPy).join(", ")}]`;
  if (v instanceof AbuyaTuple) return `[${v.items.map(dumpJsonPy).join(", ")}]`;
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

const COMP: Record<string, string> = { A: "T", T: "A", C: "G", G: "C", N: "N" };

function dna(s: AbuyaVal, fn: string): string {
  const upper = needStr(s, fn).toUpperCase();
  for (const ch of upper) {
    if (!(ch in COMP)) throw rt(`invalid DNA base '${ch}' in ${fn}`);
  }
  return upper;
}

BIO.addFn("complement", 1, 1, (a) =>
  Array.from(dna(a[0], "complement"), (c) => COMP[c]).join(""),
);
BIO.addFn("revcomp", 1, 1, (a) =>
  Array.from(dna(a[0], "revcomp")).reverse().map((c) => COMP[c]).join(""),
);
BIO.addFn("transcribe", 1, 1, (a) => dna(a[0], "transcribe").replaceAll("T", "U"));
BIO.addFn("gc_content", 1, 1, (a) => {
  const s = dna(a[0], "gc_content");
  if (!s) throw rt("gc_content needs a non-empty sequence");
  let gc = 0;
  for (const c of s) if (c === "G" || c === "C") gc++;
  return gc / s.length;
});
BIO.addFn("hamming", 2, 2, (a) => {
  const x = dna(a[0], "hamming");
  const y = dna(a[1], "hamming");
  if (x.length !== y.length) throw rt("hamming needs sequences of equal length");
  let d = 0;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) d++;
  return BigInt(d);
});
const CODON = "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG";
BIO.addFn("translate", 1, 1, (a) => {
  const raw = needStr(a[0], "translate").toUpperCase().replaceAll("U", "T");
  const s = dna(raw, "translate");
  const out: string[] = [];
  const bases = "TCAG";
  for (let i = 0; i <= s.length - 3; i += 3) {
    const c = s.slice(i, i + 3);
    out.push(
      c.includes("N")
        ? "X"
        : CODON[bases.indexOf(c[0]) * 16 + bases.indexOf(c[1]) * 4 + bases.indexOf(c[2])],
    );
  }
  return out.join("");
});
BIO.addFn("kmers", 2, 2, (a) => {
  const s = dna(a[0], "kmers");
  const k = a[1];
  if (typeof k !== "bigint" || k < 1n) throw rt("kmers needs a positive int k");
  const kn = Number(k);
  const m = new AbuyaMap();
  for (let i = 0; i <= s.length - kn; i++) {
    const sub = s.slice(i, i + kn);
    const cur = (m.get(sub) as bigint | undefined) ?? 0n;
    m.set(sub, cur + 1n);
  }
  return m;
});
BIO.addFn("parse_fasta", 1, 1, (a) => {
  const recs: AbuyaTuple[] = [];
  let cur: string | null = null;
  let seq: string[] = [];
  for (const rawLn of needStr(a[0], "parse_fasta").split(/\r?\n/)) {
    const ln = rawLn.trim();
    if (!ln) continue;
    if (ln.startsWith(">")) {
      if (cur !== null) recs.push(new AbuyaTuple([cur, seq.join("")]));
      cur = ln.slice(1).trim();
      seq = [];
    } else if (cur === null) {
      throw rt("FASTA data must start with a '>' header line");
    } else {
      seq.push(ln);
    }
  }
  if (cur !== null) recs.push(new AbuyaTuple([cur, seq.join("")]));
  return recs;
});

function addNumVals(acc: bigint | number, val: bigint | number): bigint | number {
  if (typeof acc === "bigint" && typeof val === "bigint") return acc + val;
  return toFloat(acc) + toFloat(val);
}

function mulNumVals(x: bigint | number, y: bigint | number): bigint | number {
  if (typeof x === "bigint" && typeof y === "bigint") return x * y;
  return toFloat(x) * toFloat(y);
}

LIN.addFn("dot", 2, 2, (a) => {
  const x = needNumVals(a[0], "dot");
  const y = needNumVals(a[1], "dot");
  if (x.length !== y.length) throw rt("dot needs vectors of equal length");
  let s: bigint | number = 0n;
  for (let i = 0; i < x.length; i++) s = addNumVals(s, mulNumVals(x[i], y[i]));
  return s;
});

function matVals(m: AbuyaVal, fn: string): Array<Array<bigint | number>> {
  if (!Array.isArray(m) || m.length === 0) throw rt(`${fn} needs a non-empty rectangular list of lists`);
  const firstLen = Array.isArray(m[0]) ? m[0].length : -1;
  if (firstLen <= 0) throw rt(`${fn} needs a non-empty rectangular list of lists`);
  const out: Array<Array<bigint | number>> = [];
  for (const r of m) {
    if (!Array.isArray(r) || r.length !== firstLen) {
      throw rt(`${fn} needs a non-empty rectangular list of lists`);
    }
    out.push(
      r.map((x) => {
        if (!isNum(x)) throw rt(`${fn} needs a number, got ${tname(x)}`);
        return x;
      }),
    );
  }
  return out;
}

LIN.addFn("transpose", 1, 1, (a) => {
  const m = matVals(a[0], "transpose");
  const rows = m.length;
  const cols = m[0].length;
  const out: AbuyaVal[][] = [];
  for (let c = 0; c < cols; c++) {
    const row: AbuyaVal[] = [];
    for (let r = 0; r < rows; r++) row.push(m[r][c]);
    out.push(row);
  }
  return out;
});

LIN.addFn("matmul", 2, 2, (a) => {
  const x = matVals(a[0], "matmul");
  const y = matVals(a[1], "matmul");
  if (x[0].length !== y.length) throw rt("matmul: inner dimensions do not match");
  const out: AbuyaVal[][] = [];
  for (let i = 0; i < x.length; i++) {
    const row: AbuyaVal[] = [];
    for (let j = 0; j < y[0].length; j++) {
      let s: bigint | number = 0n;
      for (let k = 0; k < y.length; k++) s = addNumVals(s, mulNumVals(x[i][k], y[k][j]));
      row.push(s);
    }
    out.push(row);
  }
  return out;
});

ML.addFn("linear_fit", 2, 2, (a) => {
  const x = needNums(a[0], "linear_fit");
  const y = needNums(a[1], "linear_fit");
  if (x.length !== y.length || x.length < 2) throw rt("linear_fit needs two lists of equal length >= 2");
  const mx = x.reduce((s, v) => s + v, 0) / x.length;
  const my = y.reduce((s, v) => s + v, 0) / y.length;
  const den = x.reduce((s, p) => s + (p - mx) ** 2, 0);
  if (den === 0) throw rt("linear_fit: x values are all identical");
  const s = x.reduce((acc, p, i) => acc + (p - mx) * (y[i] - my), 0) / den;
  return new AbuyaTuple([s, my - s * mx]);
});

ML.addFn("predict", 2, 2, (a) => {
  if (!(a[0] instanceof AbuyaTuple) || a[0].items.length !== 2) {
    throw rt("predict needs the (slope, intercept) tuple from linear_fit");
  }
  return needNum(a[0].items[0], "predict") * needNum(a[1], "predict") + needNum(a[0].items[1], "predict");
});

const MODULES = new Map<string, Reg>([
  ["math", MATH],
  ["stats", STATS],
  ["string", STR],
  ["json", JSON_MOD],
  ["bio", BIO],
  ["linalg", LIN],
  ["ml", ML],
  ["fs", FS_MOD],
  ["sqlite", DB_MOD],
  ["net", NET_MOD],
  ["test", TEST_MOD],
]);

function needPerm(interp: InterpContext, p: string): void {
  if (!interp.permissions.has(p)) {
    throw rt(`permission denied: this operation needs --allow-${p}`);
  }
}

function put(env: Env, name: string, lo: number, hi: number, f: (args: AbuyaVal[]) => AbuyaVal | Promise<AbuyaVal>): void {
  env.vars.set(name, [new Builtin(name, [lo, hi], f), true]);
}

function addFs(env: Env, interp: InterpContext): void {
  put(env, "read_text", 1, 1, (a) => {
    needPerm(interp, "fs");
    try {
      return fs.readFileSync(needStr(a[0], "read_text"), "utf-8");
    } catch (e) {
      throw rt(`file error: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  put(env, "write_text", 2, 2, (a) => {
    needPerm(interp, "fs");
    try {
      fs.writeFileSync(needStr(a[0], "write_text"), needStr(a[1], "write_text"), "utf-8");
      return null;
    } catch (e) {
      throw rt(`file error: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  put(env, "exists", 1, 1, (a) => {
    needPerm(interp, "fs");
    return fs.existsSync(needStr(a[0], "exists"));
  });
}

interface SqliteDbLike {
  prepare(sql: string): {
    run(...params: unknown[]): { changes: number | bigint };
    all(...params: unknown[]): Array<Record<string, unknown>>;
  };
}

function addDb(env: Env, interp: InterpContext): void {
  const conns: SqliteDbLike[] = [];

  function getConn(h: AbuyaVal): SqliteDbLike {
    if (typeof h !== "bigint" || h < 0n || h >= BigInt(conns.length)) {
      throw rt("invalid database handle");
    }
    return conns[Number(h)];
  }

  function sqlParams(p: AbuyaVal): Array<string | number | bigint | null> {
    const arr = Array.isArray(p) ? p : p instanceof AbuyaTuple ? p.items : null;
    if (!arr) throw rt("SQL parameters must be a list of int, float, string or null");
    const out: Array<string | number | bigint | null> = [];
    for (const v of arr) {
      if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "bigint") {
        out.push(v);
      } else {
        throw rt("SQL parameters must be a list of int, float, string or null");
      }
    }
    return out;
  }

  function convertSqlOut(v: unknown): AbuyaVal {
    if (v === null || v === undefined) return null;
    if (typeof v === "bigint") return v;
    if (typeof v === "number") return Number.isInteger(v) ? BigInt(v) : v;
    if (typeof v === "string") return v;
    return String(v);
  }

  put(env, "open", 1, 1, (a) => {
    const p = needStr(a[0], "open");
    if (p !== ":memory:") needPerm(interp, "fs");
    try {
      const { DatabaseSync } = require("node:sqlite") as { DatabaseSync: new (path: string) => SqliteDbLike };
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

function addNet(env: Env, interp: InterpContext): void {
  put(env, "get", 1, 1, async (a) => {
    needPerm(interp, "net");
    const url = needStr(a[0], "get");
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      throw rt("only http(s) URLs are allowed");
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      const text = await res.text();
      return text.slice(0, 1_000_000);
    } catch (e) {
      throw rt(`network error: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
}

function addTest(env: Env, interp: InterpContext): void {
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
      throw failAssert(
        customMsg ?? "assertion failed (expected 'adier', got 'miriambo')",
        "Verify the condition passed to test.assert(...) evaluates to 'adier'.",
        "adier",
        "miriambo",
      );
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
      throw failAssert(
        customMsg ? `${customMsg}: ${base}` : base,
        "Check both values and types (for example, int 1 vs float 1.0 or string \"1\").",
        expStr,
        actStr,
      );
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
      throw failAssert(
        customMsg ? `${customMsg}: ${base}` : base,
        "test.assert_neq(a, b) passes only when a != b.",
        `!= ${valStr}`,
        valStr,
      );
    }
    recordOk();
    return true;
  });

  put(env, "assert_near", 2, 4, (a) => {
    const actual = needNum(a[0], "assert_near");
    const expected = needNum(a[1], "assert_near");
    const tol = a.length > 2 && a[2] !== null ? needNum(a[2], "assert_near") : 1e-6;
    const customMsg = a.length > 3 && a[3] !== null ? needStr(a[3], "assert_near") : undefined;
    if (tol < 0) throw rt("assert_near tolerance must be non-negative");
    if (Math.abs(actual - expected) > tol) {
      const base = `expected ${expected} (±${tol}), got ${actual}`;
      throw failAssert(
        customMsg ? `${customMsg}: ${base}` : base,
        "Adjust the computation or pass a wider tolerance as the 3rd argument.",
        String(expected),
        String(actual),
      );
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
      if (typeof item !== "string") throw rt(`assert_contains on string needs string item, got ${tname(item)}`);
      found = col.includes(item);
    } else if (Array.isArray(col)) {
      found = col.some((x) => valuesEqual(x, item));
    } else if (col instanceof AbuyaTuple) {
      found = col.items.some((x) => valuesEqual(x, item));
    } else if (col instanceof AbuyaSet || col instanceof AbuyaMap) {
      if (!validKey(item)) {
        throw failAssert(
          customMsg ?? `key ${show(item)} cannot exist in ${tname(col)}`,
          "Map keys and set elements must be int, string, or tuples of those.",
        );
      }
      found = col.has(item);
    } else {
      throw rt(`assert_contains does not support ${tname(col)}`);
    }
    if (!found) {
      const base = `expected ${show(col)} to contain ${show(item)}`;
      throw failAssert(
        customMsg ? `${customMsg}: ${base}` : base,
        "Verify the element or key is present in the collection.",
      );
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
      if (ex instanceof TimeoutSig) throw ex;
      let errMsg: string;
      if (ex instanceof ThrowSig) {
        errMsg = show(ex.value);
      } else if (ex instanceof AbuyaError) {
        if (ex.kind === "assertion") throw ex;
        errMsg = ex.msg;
      } else {
        errMsg = ex instanceof Error ? ex.message : String(ex);
      }
      if (expectedSub !== undefined && !errMsg.includes(expectedSub)) {
        throw failAssert(
          `expected error containing '${expectedSub}', got '${errMsg}'`,
          "Check the expected error message substring passed to test.assert_throws(fn, msg).",
          expectedSub,
          errMsg,
        );
      }
      recordOk();
      return errMsg;
    }
    throw failAssert(
      expectedSub
        ? `expected function to throw error containing '${expectedSub}', but it returned normally`
        : "expected function to throw an error, but it returned normally",
      "Ensure the function passed to test.assert_throws(fn) raises an error ('chiw' or runtime error).",
    );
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

export function makeModule(name: string, interp: InterpContext): ModuleObj | null {
  const reg = MODULES.get(name);
  if (!reg) return null;
  const env = new Env();
  for (const [k, v] of reg.consts.entries()) env.vars.set(k, [v, true]);
  for (const [k, [lo, hi, f]] of reg.fns.entries()) env.vars.set(k, [new Builtin(k, [lo, hi], f), true]);
  if (name === "fs") addFs(env, interp);
  if (name === "sqlite") addDb(env, interp);
  if (name === "net") addNet(env, interp);
  if (name === "test") addTest(env, interp);
  return new ModuleObj(`@${name}`, env);
}
