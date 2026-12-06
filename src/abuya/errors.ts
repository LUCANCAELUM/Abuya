import { translate } from "./messages.js";

export interface StackFrame {
  name: string;
  line: number;
}

export interface DiagnosticInfo {
  kind: string;
  severity: "error" | "warning";
  message: string;
  hint?: string;
  line: number;
  col: number;
  file?: "main" | "tests";
  stack?: StackFrame[];
}

const CONCEPT_TO_DHOLUO: Record<string, string> = {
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
  finally: "PENDING_FINALLY",
  match: "PENDING_MATCH",
  case: "PENDING_CASE",
  class: "PENDING_CLASS",
  interface: "PENDING_INTERFACE",
};

const ENGLISH_ALIAS_SUGGESTIONS: Record<string, string> = {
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
  finally: "PENDING_FINALLY",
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
  class: "PENDING_CLASS",
  interface: "PENDING_INTERFACE",
  match: "PENDING_MATCH",
  switch: "PENDING_MATCH",
  case: "PENDING_CASE",
};

export function formatConceptTerm(concept: string): string {
  const term = CONCEPT_TO_DHOLUO[concept];
  return term ? `'${term}' (${concept})` : `'${concept}'`;
}

export function suggestAbuyaConstruct(name: string): string | undefined {
  const mapped = ENGLISH_ALIAS_SUGGESTIONS[name];
  if (mapped) {
    return `Abuya uses Dholuo-inspired keywords: use '${mapped}' instead of '${name}'.`;
  }
  return undefined;
}

export class AbuyaError extends Error {
  readonly kind: string;
  readonly msg: string;
  readonly line: number;
  readonly col: number;
  hint?: string;
  stackFrames?: StackFrame[];
  file?: "main" | "tests";
  expected?: string;
  actual?: string;

  constructor(
    kind: string,
    msg: string,
    line = 0,
    col = 0,
    hint?: string,
    stackFrames?: StackFrame[],
  ) {
    super(msg);
    this.kind = kind;
    this.msg = msg;
    this.line = line;
    this.col = col;
    this.hint = hint;
    this.stackFrames = stackFrames;
  }

  toDiagnostic(lang?: string, severity: "error" | "warning" = "error"): DiagnosticInfo {
    return {
      kind: this.kind,
      severity,
      message: translate(this.msg, lang),
      hint: this.hint,
      line: this.line,
      col: this.col,
      file: this.file,
      stack: this.stackFrames && this.stackFrames.length > 0 ? this.stackFrames : undefined,
    };
  }

  render(source?: string, filename = "<stdin>", severity = "error", lang?: string): string {
    const out = [
      `${severity}[${this.kind}]: ${translate(this.msg, lang)}`,
      `  --> ${filename}:${this.line}:${this.col}`,
    ];
    if (source !== undefined) {
      const lines = source.split("\n");
      if (this.line >= 1 && this.line <= lines.length) {
        const text = lines[this.line - 1].replace(/\r$/, "");
        const lnStr = String(this.line).padStart(3, " ");
        out.push("   |", `${lnStr}| ${text}`, "   | " + " ".repeat(Math.max(this.col - 1, 0)) + "^");
      }
    }
    if (this.stackFrames && this.stackFrames.length > 0) {
      const trace = this.stackFrames.map((f) => `tich ${f.name} (line ${f.line})`).join(" -> ");
      out.push(`  = stack: ${trace}`);
    }
    if (this.hint) {
      out.push(`  = hint: ${this.hint}`);
    }
    return out.join("\n");
  }
}
