import fs from "node:fs";
import { createRequire } from "node:module";
import { AbuyaError } from "./errors.js";
import {
  AbuyaActor,
  AbuyaMap,
  AbuyaSet,
  AbuyaTuple,
  AbuyaVal,
  BoundMethod,
  Builtin,
  Chan,
  Env,
  FunctionObj,
  ModuleObj,
  NodeEndpoint,
  ThrowSig,
  TimeoutSig,
  isNum,
  show,
  tname,
  toFloat,
  validKey,
  valuesEqual,
} from "./runtime.js";
import { analyzeBiTonal } from "./bitonal.js";

const require = createRequire(import.meta.url);

export interface TestRunHooks {
  recordAssertion: () => void;
  runCase?: (name: string, fn: AbuyaVal, pos: { line: number; col: number }) => Promise<AbuyaVal>;
}

export interface InterpContext {
  permissions: Set<string>;
  nodeRegistry?: Map<string, AbuyaActor | Chan>;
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
const GPU_MOD = new Reg();
const FS_MOD = new Reg();
const DB_MOD = new Reg();
const NET_MOD = new Reg();
const TEST_MOD = new Reg();
const NODE_MOD = new Reg();
const ARCH_MOD = new Reg();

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

function parseFastqRecords(raw: string): AbuyaTuple[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length % 4 !== 0) {
    throw rt("FASTQ records must consist of 4-line groups (@id, seq, +, qual)");
  }
  const recs: AbuyaTuple[] = [];
  for (let i = 0; i < lines.length; i += 4) {
    const hdr = lines[i];
    const seq = lines[i + 1];
    const sep = lines[i + 2];
    const qual = lines[i + 3];
    if (!hdr.startsWith("@")) throw rt(`FASTQ record at line ${i + 1} must start with '@'`);
    if (!sep.startsWith("+")) throw rt(`FASTQ separator at line ${i + 3} must start with '+'`);
    if (seq.length !== qual.length) {
      throw rt(`FASTQ sequence and quality lengths differ (${seq.length} vs ${qual.length})`);
    }
    for (let k = 0; k < qual.length; k++) {
      const code = qual.charCodeAt(k);
      if (code < 33 || code > 126) {
        throw rt(`FASTQ Phred quality score out of range (ASCII ${code}) in record '${hdr.slice(1).trim()}'`);
      }
    }
    recs.push(new AbuyaTuple([hdr.slice(1).trim(), seq, qual]));
  }
  return recs;
}

function asFastqRecords(v: AbuyaVal, fn: string): Array<[string, string, string]> {
  if (typeof v === "string") {
    return parseFastqRecords(v).map((t) => [t.items[0] as string, t.items[1] as string, t.items[2] as string]);
  }
  if (Array.isArray(v)) {
    return v.map((item) => {
      if (!(item instanceof AbuyaTuple) || item.items.length !== 3) {
        throw rt(`${fn} expects FASTQ text or list of (id, seq, qual) tuples`);
      }
      return [
        needStr(item.items[0], fn),
        needStr(item.items[1], fn),
        needStr(item.items[2], fn),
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
    for (let i = 0; i < up.length; i++) {
      if (up[i] === "G" || up[i] === "C") gcCount++;
      totalQual += qual.charCodeAt(i) - 33;
    }
  }
  const m = new AbuyaMap();
  m.set("reads", BigInt(recs.length));
  m.set("total_bases", BigInt(totalBases));
  m.set("mean_quality", totalBases > 0 ? totalQual / totalBases : 0.0);
  m.set("gc_content", totalBases > 0 ? gcCount / totalBases : 0.0);
  return m;
});

BIO.addFn("fastq_filter", 2, 2, (a) => {
  const recs = asFastqRecords(a[0], "fastq_filter");
  const minQ = needNum(a[1], "fastq_filter");
  const kept: AbuyaTuple[] = [];
  for (const [id, seq, qual] of recs) {
    if (qual.length === 0) continue;
    let sumQ = 0;
    for (let i = 0; i < qual.length; i++) sumQ += qual.charCodeAt(i) - 33;
    if (sumQ / qual.length >= minQ) {
      kept.push(new AbuyaTuple([id, seq, qual]));
    }
  }
  return kept;
});

function bioSeq(s: AbuyaVal, fn: string): string {
  const txt = needStr(s, fn).trim().toUpperCase();
  if (!txt) throw rt(`${fn} needs non-empty sequences`);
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
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) dp[i][0] = i * gap;
  for (let j = 1; j <= m; j++) dp[0][j] = j * gap;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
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
    if (
      i > 0 &&
      j > 0 &&
      dp[i][j] === dp[i - 1][j - 1] + (s1[i - 1] === s2[j - 1] ? match : mismatch)
    ) {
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
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  let bestScore = 0;
  let bestI = 0;
  let bestJ = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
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

function seqDistanceMatrix(seqs: string[], fn: string): number[][] {
  const n = seqs.length;
  if (n < 2) throw rt(`${fn} needs at least 2 aligned sequences`);
  const len = seqs[0].length;
  if (len === 0 || seqs.some((s) => s.length !== len)) {
    throw rt(`${fn} needs non-empty aligned sequences of equal length`);
  }
  const mat: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let diff = 0;
      for (let k = 0; k < len; k++) {
        if (seqs[i][k].toUpperCase() !== seqs[j][k].toUpperCase()) diff++;
      }
      const d = diff / len;
      mat[i][j] = d;
      mat[j][i] = d;
    }
  }
  return mat;
}

function resolvePhyloInput(a0: AbuyaVal, a1: AbuyaVal, fn: string): { labels: string[]; mat: number[][] } {
  const rawLabels = Array.isArray(a0) ? a0 : a0 instanceof AbuyaTuple ? a0.items : null;
  if (!rawLabels || rawLabels.length < 2 || !rawLabels.every((x) => typeof x === "string")) {
    throw rt(`${fn} needs a list of at least 2 label strings`);
  }
  const labels = rawLabels as string[];
  const n = labels.length;
  if (Array.isArray(a1) && a1.length === n && a1.every((x) => typeof x === "string")) {
    return { labels, mat: seqDistanceMatrix(a1 as string[], fn) };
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
  return seqDistanceMatrix(a[0] as string[], "phylo_distance_matrix");
});

BIO.addFn("phylo_upgma", 2, 2, (a) => {
  const { labels, mat } = resolvePhyloInput(a[0], a[1], "phylo_upgma");
  interface Cluster {
    newick: string;
    size: number;
    height: number;
  }
  const clusters: Cluster[] = labels.map((lbl) => ({ newick: lbl, size: 1, height: 0 }));
  const dist = mat.map((r) => r.slice());
  const fmt = (x: number) => Number(x.toFixed(4)).toString();

  while (clusters.length > 1) {
    let bestI = 0;
    let bestJ = 1;
    let bestD = Infinity;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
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
    const merged: Cluster = {
      newick: `(${ci.newick}:${fmt(brI)},${cj.newick}:${fmt(brJ)})`,
      size: ci.size + cj.size,
      height: newHeight,
    };
    const nextClusters: Cluster[] = [];
    const oldIndices: number[] = [];
    for (let k = 0; k < clusters.length; k++) {
      if (k !== bestI && k !== bestJ) {
        nextClusters.push(clusters[k]);
        oldIndices.push(k);
      }
    }
    const m = nextClusters.length;
    const nextDist: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(m + 1).fill(0));
    for (let r = 0; r < m; r++) {
      for (let c = 0; c < m; c++) {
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
  const fmt = (x: number) => Number(Math.max(0, x).toFixed(4)).toString();

  while (nodes.length > 2) {
    const n = nodes.length;
    const rowSum = D.map((r) => r.reduce((s, v) => s + v, 0));
    let bestI = 0;
    let bestJ = 1;
    let bestQ = Infinity;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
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

    const remaining: number[] = [];
    for (let k = 0; k < n; k++) {
      if (k !== bestI && k !== bestJ) remaining.push(k);
    }
    const m = remaining.length;
    const nextNodes = [...remaining.map((k) => nodes[k]), mergedLabel];
    const nextD: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(m + 1).fill(0));
    for (let r = 0; r < m; r++) {
      for (let c = 0; c < m; c++) {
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

function buildZeros(dims: number[], idx: number): AbuyaVal {
  if (idx === dims.length - 1) return new Array<number>(dims[idx]).fill(0.0);
  const out: AbuyaVal[] = [];
  for (let i = 0; i < dims[idx]; i++) out.push(buildZeros(dims, idx + 1));
  return out;
}

function getShape(t: AbuyaVal, fn: string): number[] {
  if (!Array.isArray(t)) {
    if (isNum(t)) return [];
    throw rt(`${fn} needs a nested numeric tensor list`);
  }
  if (t.length === 0) throw rt(`${fn}: empty tensor dimension`);
  const firstShape = getShape(t[0], fn);
  for (let i = 1; i < t.length; i++) {
    const s = getShape(t[i], fn);
    if (s.length !== firstShape.length || s.some((d, k) => d !== firstShape[k])) {
      throw rt(`${fn}: irregular tensor shape`);
    }
  }
  return [t.length, ...firstShape];
}

function flattenTensor(t: AbuyaVal, fn: string, out: number[] = []): number[] {
  if (isNum(t)) {
    out.push(toFloat(t));
    return out;
  }
  if (!Array.isArray(t)) throw rt(`${fn} needs numeric tensor elements, got ${tname(t)}`);
  for (const item of t) flattenTensor(item, fn, out);
  return out;
}

function reshapeFlat(flat: number[], dims: number[], offset: { i: number }, depth: number): AbuyaVal {
  if (depth === dims.length - 1) {
    const slice = flat.slice(offset.i, offset.i + dims[depth]);
    offset.i += dims[depth];
    return slice;
  }
  const out: AbuyaVal[] = [];
  for (let k = 0; k < dims[depth]; k++) {
    out.push(reshapeFlat(flat, dims, offset, depth + 1));
  }
  return out;
}

function mapTensor2(a: AbuyaVal, b: AbuyaVal, fn: string, op: (x: number, y: number) => number): AbuyaVal {
  if (isNum(a) && isNum(b)) return op(toFloat(a), toFloat(b));
  if (Array.isArray(a) && isNum(b)) return a.map((x) => mapTensor2(x, b, fn, op));
  if (isNum(a) && Array.isArray(b)) return b.map((y) => mapTensor2(a, y, fn, op));
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    throw rt(`${fn}: tensor shapes do not match`);
  }
  return a.map((x, i) => mapTensor2(x, b[i], fn, op));
}

function needShape(v: AbuyaVal, fn: string): number[] {
  const dims = needNumVals(v, fn).map((x) => {
    const n = Number(x);
    if (!Number.isInteger(n) || n <= 0) throw rt(`${fn} dimensions must be positive integers`);
    return n;
  });
  return dims;
}

function buildFilled(dims: number[], idx: number, fill: number): AbuyaVal {
  if (idx === dims.length - 1) return new Array<number>(dims[idx]).fill(fill);
  const out: AbuyaVal[] = [];
  for (let i = 0; i < dims[idx]; i++) out.push(buildFilled(dims, idx + 1, fill));
  return out;
}

function mapTensor1(a: AbuyaVal, fn: string, op: (x: number) => number): AbuyaVal {
  if (isNum(a)) return op(toFloat(a));
  if (!Array.isArray(a)) throw rt(`${fn} needs numeric tensor elements, got ${tname(a)}`);
  return a.map((x) => mapTensor1(x, fn, op));
}

LIN.addFn("tensor_zeros", 1, 1, (a) => buildFilled(needShape(a[0], "tensor_zeros"), 0, 0.0));
LIN.addFn("tensor_ones", 1, 1, (a) => buildFilled(needShape(a[0], "tensor_ones"), 0, 1.0));
LIN.addFn("tensor_shape", 1, 1, (a) => getShape(a[0], "tensor_shape").map((d) => BigInt(d)));
LIN.addFn("tensor_add", 2, 2, (a) => mapTensor2(a[0], a[1], "tensor_add", (x, y) => x + y));
LIN.addFn("tensor_sub", 2, 2, (a) => mapTensor2(a[0], a[1], "tensor_sub", (x, y) => x - y));
LIN.addFn("tensor_mul", 2, 2, (a) => mapTensor2(a[0], a[1], "tensor_mul", (x, y) => x * y));
LIN.addFn("tensor_scale", 2, 2, (a) => {
  const s = needNum(a[1], "tensor_scale");
  return mapTensor1(a[0], "tensor_scale", (x) => x * s);
});
LIN.addFn("tensor_relu", 1, 1, (a) => mapTensor1(a[0], "tensor_relu", (x) => (x > 0 ? x : 0)));
LIN.addFn("tensor_sum", 1, 1, (a) => {
  const flat = flattenTensor(a[0], "tensor_sum");
  return flat.reduce((s, x) => s + x, 0);
});
LIN.addFn("tensor_mean", 1, 1, (a) => {
  const flat = flattenTensor(a[0], "tensor_mean");
  if (flat.length === 0) throw rt("tensor_mean: empty tensor");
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
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) throw rt("solve: matrix is singular or ill-conditioned");
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) M[row][j] -= factor * M[col][j];
    }
  }
  return M.map((r) => r[n]);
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

ML.addFn("cosine_similarity", 2, 2, (a) => {
  const x = needNums(a[0], "cosine_similarity");
  const y = needNums(a[1], "cosine_similarity");
  if (x.length !== y.length) throw rt("cosine_similarity needs vectors of equal length");
  let dot = 0;
  let nx = 0;
  let ny = 0;
  for (let i = 0; i < x.length; i++) {
    dot += x[i] * y[i];
    nx += x[i] * x[i];
    ny += y[i] * y[i];
  }
  const denom = Math.sqrt(nx) * Math.sqrt(ny);
  if (denom === 0) throw rt("cosine_similarity: zero-magnitude vector");
  return dot / denom;
});

function readMlpModel(v: AbuyaVal, fn: string): {
  layers: number[];
  weights: number[][][];
  biases: number[][];
  map: AbuyaMap;
} {
  if (!(v instanceof AbuyaMap)) throw rt(`${fn} needs an MLP model created by mlp_create`);
  const layersVal = v.get("layers");
  const wVal = v.get("weights");
  const bVal = v.get("biases");
  if (!Array.isArray(layersVal) || !Array.isArray(wVal) || !Array.isArray(bVal)) {
    throw rt(`${fn}: invalid MLP model structure`);
  }
  const layers = layersVal.map((x) => Number(x));
  const weights = (wVal as AbuyaVal[]).map((layer) =>
    (layer as AbuyaVal[]).map((row) => (row as AbuyaVal[]).map(toFloat as (x: AbuyaVal) => number)),
  );
  const biases = (bVal as AbuyaVal[]).map((layer) =>
    (layer as AbuyaVal[]).map(toFloat as (x: AbuyaVal) => number),
  );
  return { layers, weights, biases, map: v };
}

function mlpForward(weights: number[][][], biases: number[][], input: number[]): number[][] {
  const activations: number[][] = [input.slice()];
  let cur = input.slice();
  for (let l = 0; l < weights.length; l++) {
    const W = weights[l];
    const b = biases[l];
    const next: number[] = [];
    const isLast = l === weights.length - 1;
    for (let o = 0; o < W.length; o++) {
      let z = b[o];
      for (let i = 0; i < cur.length; i++) z += W[o][i] * cur[i];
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
    if (!Number.isInteger(n) || n < 1) throw rt("mlp_create layer sizes must be positive integers");
    return n;
  });
  if (dims.length < 2) throw rt("mlp_create needs at least input and output layer sizes");
  const defaultLr = a.length > 1 ? needNum(a[1], "mlp_create") : 0.05;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  const weights: AbuyaVal[] = [];
  const biases: AbuyaVal[] = [];
  for (let l = 0; l < dims.length - 1; l++) {
    const fin = dims[l];
    const fout = dims[l + 1];
    const scale = Math.sqrt(2 / (fin + fout));
    const W: AbuyaVal[] = [];
    const B: AbuyaVal[] = [];
    for (let o = 0; o < fout; o++) {
      const row: AbuyaVal[] = [];
      for (let i = 0; i < fin; i++) row.push(rand() * scale);
      W.push(row);
      B.push(0.0);
    }
    weights.push(W);
    biases.push(B);
  }
  const m = new AbuyaMap();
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
  const lr = a.length > 4 ? needNum(a[4], "mlp_train") : (storedLr !== undefined && isNum(storedLr) ? toFloat(storedLr) : 0.05);
  if (X.length !== Y.length) throw rt("mlp_train requires equal numbers of input and target rows");
  if (X[0].length !== model.layers[0] || Y[0].length !== model.layers[model.layers.length - 1]) {
    throw rt("mlp_train sample dimensions do not match model input/output layer sizes");
  }
  let mse = 0;
  for (let ep = 0; ep < epochs; ep++) {
    mse = 0;
    for (let s = 0; s < X.length; s++) {
      const acts = mlpForward(model.weights, model.biases, X[s]);
      const L = model.weights.length;
      const out = acts[L];
      const deltas: number[][] = new Array(L);
      const lastDelta = out.map((o, k) => {
        const diff = o - Y[s][k];
        mse += diff * diff;
        return (2 * diff) / out.length;
      });
      deltas[L - 1] = lastDelta;
      for (let l = L - 2; l >= 0; l--) {
        const nextW = model.weights[l + 1];
        const nextD = deltas[l + 1];
        const h = acts[l + 1];
        const curD: number[] = new Array(h.length).fill(0);
        for (let i = 0; i < h.length; i++) {
          let sum = 0;
          for (let j = 0; j < nextD.length; j++) sum += nextD[j] * nextW[j][i];
          curD[i] = sum * (1 - h[i] * h[i]);
        }
        deltas[l] = curD;
      }
      for (let l = 0; l < L; l++) {
        const prevAct = acts[l];
        const W = model.weights[l];
        const B = model.biases[l];
        const D = deltas[l];
        for (let o = 0; o < W.length; o++) {
          for (let i = 0; i < W[o].length; i++) W[o][i] -= lr * D[o] * prevAct[i];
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
  if (k < 1 || k > pts.length) throw rt("kmeans requires 1 <= k <= number of points");
  const dims = pts[0].length;
  let centroids = pts.slice(0, k).map((p) => p.slice());
  const assign = new Array<number>(pts.length).fill(0);
  for (let it = 0; it < iters; it++) {
    let changed = false;
    for (let i = 0; i < pts.length; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        let d = 0;
        for (let j = 0; j < dims; j++) d += (pts[i][j] - centroids[c][j]) ** 2;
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
    const sums = Array.from({ length: k }, () => new Array<number>(dims).fill(0));
    const counts = new Array<number>(k).fill(0);
    for (let i = 0; i < pts.length; i++) {
      const c = assign[i];
      counts[c]++;
      for (let j = 0; j < dims; j++) sums[c][j] += pts[i][j];
    }
    centroids = sums.map((s, c) => (counts[c] > 0 ? s.map((v) => v / counts[c]) : centroids[c]));
    if (!changed) break;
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
  if (X.length !== Y.length) throw rt("mlp_accuracy requires equal number of input and target rows");
  let ok = 0;
  for (let i = 0; i < X.length; i++) {
    const acts = mlpForward(model.weights, model.biases, X[i]);
    const pred = acts[acts.length - 1];
    if (pred.length === 1) {
      if ((pred[0] >= 0.5 ? 1 : 0) === (Y[i][0] >= 0.5 ? 1 : 0)) ok++;
    } else {
      let maxP = 0;
      let maxY = 0;
      for (let k = 1; k < pred.length; k++) {
        if (pred[k] > pred[maxP]) maxP = k;
        if (Y[i][k] > Y[i][maxY]) maxY = k;
      }
      if (maxP === maxY) ok++;
    }
  }
  return ok / X.length;
});

function buildWgslShader(op: string, sizeA = 64, sizeB = 64): string {
  if (op === "add") {
    return [
      "@group(0) @binding(0) var<storage, read> a: array<f32>;",
      "@group(0) @binding(1) var<storage, read> b: array<f32>;",
      "@group(0) @binding(2) var<storage, read_write> out: array<f32>;",
      "@compute @workgroup_size(64)",
      "fn main(@builtin(global_invocation_id) gid: vec3<u32>) {",
      "    let i: u32 = gid.x;",
      "    if (i < arrayLength(&out)) { out[i] = a[i] + b[i]; }",
      "}",
    ].join("\n");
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
      "}",
    ].join("\n");
  }
  if (op === "relu") {
    return [
      "@group(0) @binding(0) var<storage, read> a: array<f32>;",
      "@group(0) @binding(1) var<storage, read_write> out: array<f32>;",
      "@compute @workgroup_size(64)",
      "fn main(@builtin(global_invocation_id) gid: vec3<u32>) {",
      "    let i: u32 = gid.x;",
      "    if (i < arrayLength(&out)) { out[i] = max(a[i], 0.0); }",
      "}",
    ].join("\n");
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
      "}",
    ].join("\n");
  }
  throw rt(`unknown WGSL kernel op '${op}' (supported: add, mul, relu, matmul)`);
}

function getGpuBackendInfo(): { webgpu: boolean; device: string; backend: string } {
  const nav = (globalThis as { navigator?: { gpu?: unknown } }).navigator;
  const hasWebGpu = Boolean(nav && typeof nav === "object" && "gpu" in nav && nav.gpu);
  if (hasWebGpu) {
    return { webgpu: true, device: "WebGPU Adapter", backend: "webgpu-wgsl" };
  }
  return { webgpu: false, device: "Abuya SIMD Float64Array Compute Engine", backend: "wgsl-simd-f64" };
}

GPU_MOD.addFn("info", 0, 0, () => {
  const info = getGpuBackendInfo();
  const m = new AbuyaMap();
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
    for (let i = 0; i < flatA.length; i++) out[i] = flatA[i] + s;
    return reshapeFlat(Array.from(out), shapeA, { i: 0 }, 0);
  }
  const shapeB = getShape(a[1], "gpu.tensor_add");
  if (shapeA.length !== shapeB.length || shapeA.some((d, k) => d !== shapeB[k])) {
    throw rt("gpu.tensor_add: tensor shapes do not match");
  }
  const flatB = new Float64Array(flattenTensor(a[1], "gpu.tensor_add"));
  const out = new Float64Array(flatA.length);
  for (let i = 0; i < flatA.length; i++) out[i] = flatA[i] + flatB[i];
  return reshapeFlat(Array.from(out), shapeA, { i: 0 }, 0);
});

GPU_MOD.addFn("tensor_mul", 2, 2, (a) => {
  const shapeA = getShape(a[0], "gpu.tensor_mul");
  const flatA = new Float64Array(flattenTensor(a[0], "gpu.tensor_mul"));
  if (isNum(a[1])) {
    const s = toFloat(a[1]);
    const out = new Float64Array(flatA.length);
    for (let i = 0; i < flatA.length; i++) out[i] = flatA[i] * s;
    return reshapeFlat(Array.from(out), shapeA, { i: 0 }, 0);
  }
  const shapeB = getShape(a[1], "gpu.tensor_mul");
  if (shapeA.length !== shapeB.length || shapeA.some((d, k) => d !== shapeB[k])) {
    throw rt("gpu.tensor_mul: tensor shapes do not match");
  }
  const flatB = new Float64Array(flattenTensor(a[1], "gpu.tensor_mul"));
  const out = new Float64Array(flatA.length);
  for (let i = 0; i < flatA.length; i++) out[i] = flatA[i] * flatB[i];
  return reshapeFlat(Array.from(out), shapeA, { i: 0 }, 0);
});

GPU_MOD.addFn("matmul", 2, 2, (a) => {
  const A = matVals(a[0], "gpu.matmul");
  const B = matVals(a[1], "gpu.matmul");
  const M = A.length;
  const K = A[0].length;
  const K2 = B.length;
  const N = B[0].length;
  if (K !== K2) throw rt("gpu.matmul: inner dimensions do not match");
  const flatA = new Float64Array(M * K);
  const flatB = new Float64Array(K * N);
  const flatC = new Float64Array(M * N);
  for (let r = 0; r < M; r++) for (let k = 0; k < K; k++) flatA[r * K + k] = toFloat(A[r][k]);
  for (let k = 0; k < K; k++) for (let c = 0; c < N; c++) flatB[k * N + c] = toFloat(B[k][c]);
  for (let r = 0; r < M; r++) {
    const rowOff = r * K;
    const outOff = r * N;
    for (let k = 0; k < K; k++) {
      const aik = flatA[rowOff + k];
      const bOff = k * N;
      for (let c = 0; c < N; c++) flatC[outOff + c] += aik * flatB[bOff + c];
    }
  }
  return reshapeFlat(Array.from(flatC), [M, N], { i: 0 }, 0);
});

GPU_MOD.addFn("relu", 1, 1, (a) => {
  const shape = getShape(a[0], "gpu.relu");
  const flat = new Float64Array(flattenTensor(a[0], "gpu.relu"));
  for (let i = 0; i < flat.length; i++) if (flat[i] < 0) flat[i] = 0;
  return shape.length === 0 ? flat[0] : reshapeFlat(Array.from(flat), shape, { i: 0 }, 0);
});

GPU_MOD.addFn("softmax", 1, 1, (a) => {
  const v = needNums(a[0], "gpu.softmax");
  let maxVal = -Infinity;
  for (const x of v) if (x > maxVal) maxVal = x;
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
    for (let i = 0; i < vecA.length; i++) out[i] = vecA[i] + vecB[i];
  } else if (/^a\[i\]\s*-\s*b\[i\]$/.test(expr) && vecB) {
    for (let i = 0; i < vecA.length; i++) out[i] = vecA[i] - vecB[i];
  } else if (/^a\[i\]\s*\*\s*b\[i\]$/.test(expr) && vecB) {
    for (let i = 0; i < vecA.length; i++) out[i] = vecA[i] * vecB[i];
  } else if (/^a\[i\]\s*\/\s*b\[i\]$/.test(expr) && vecB) {
    for (let i = 0; i < vecA.length; i++) out[i] = vecA[i] / vecB[i];
  } else if (/^max\(\s*a\[i\]\s*,\s*0(?:\.0)?\s*\)$/.test(expr)) {
    for (let i = 0; i < vecA.length; i++) out[i] = vecA[i] > 0 ? vecA[i] : 0;
  } else if (/^sqrt\(\s*a\[i\]\s*\)$/.test(expr)) {
    for (let i = 0; i < vecA.length; i++) out[i] = Math.sqrt(vecA[i]);
  } else {
    const scalarMul = /^a\[i\]\s*\*\s*(-?\d+(?:\.\d+)?)$/.exec(expr);
    const scalarAdd = /^a\[i\]\s*\+\s*(-?\d+(?:\.\d+)?)$/.exec(expr);
    if (scalarMul) {
      const k = Number(scalarMul[1]);
      for (let i = 0; i < vecA.length; i++) out[i] = vecA[i] * k;
    } else if (scalarAdd) {
      const k = Number(scalarAdd[1]);
      for (let i = 0; i < vecA.length; i++) out[i] = vecA[i] + k;
    } else {
      throw rt(`gpu.run_kernel: unsupported WGSL expression '${expr}'`);
    }
  }
  return Array.from(out);
});

const MODULES = new Map<string, Reg>([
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
  ["arch", ARCH_MOD],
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

function addNode(env: Env, interp: InterpContext): void {
  const reg = interp.nodeRegistry ?? new Map<string, AbuyaActor | Chan>();
  const stripLocal = (addr: string): string => (addr.startsWith("local://") ? addr.slice("local://".length) : addr);

  put(env, "register", 2, 2, (a) => {
    const rawName = needStr(a[0], "node.register");
    const key = stripLocal(rawName);
    if (!key) throw rt("node.register needs a non-empty endpoint name");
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
      if (t.target instanceof AbuyaActor) t.target.stop();
      else if (t.target instanceof Chan) t.target.close();
      return null;
    }
    if (t instanceof Chan) {
      t.close();
      return null;
    }
    throw rt(`node.stop expects an actor, channel, or node endpoint, got ${tname(t)}`);
  });
}

function addArch(env: Env, interp: InterpContext): void {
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
    "i64_overflow_check",
  ]);

  put(env, "bi_tonal", 1, 1, (a) => {
    const prof = analyzeBiTonal(needStr(a[0], "arch.bi_tonal"));
    const m = new AbuyaMap();
    m.set("name", prof.name);
    m.set("tone", prof.tone);
    m.set("atr", prof.atr);
    m.set("mutability", prof.mutability);
    m.set("effect", prof.effect);
    m.set("markers", prof.markers);
    return m;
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
  if (name === "node") addNode(env, interp);
  if (name === "arch") addArch(env, interp);
  return new ModuleObj(`@${name}`, env);
}
