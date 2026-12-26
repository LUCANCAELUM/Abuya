import { hintToDholuo, kindToDholuo, severityToDholuo, translate } from "./messages.js";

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
  finally: "gikone",
  match: "pimo",
  case: "kaka_ni",
  class: "kido_gik",
  interface: "chik_tich",
  async: "tich_machiegni",
  await: "rit_nyaka",
};

export const ENGLISH_ALIAS_SUGGESTIONS: Record<string, string> = {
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
  mutex: "kiful_tich",
};

export function formatConceptTerm(concept: string): string {
  const term = CONCEPT_TO_DHOLUO[concept];
  return term ? `'${term}'` : `'${concept}'`;
}

export function suggestAbuyaConstruct(name: string, lang?: string): string | undefined {
  const mapped = ENGLISH_ALIAS_SUGGESTIONS[name];
  if (mapped) {
    if (lang === "luo") {
      return `Abuya tiyo gi Dholuo: ti gi '${mapped}' kar '${name}'.`;
    }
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
    const hint = this.hint ? (lang === "luo" ? hintToDholuo(this.hint) : this.hint) : undefined;
    return {
      kind: this.kind,
      severity,
      message: translate(this.msg, lang),
      hint,
      line: this.line,
      col: this.col,
      file: this.file,
      stack: this.stackFrames && this.stackFrames.length > 0 ? this.stackFrames : undefined,
    };
  }

  render(source?: string, filename = "<stdin>", severity = "error", lang?: string): string {
    const isLuo = lang === "luo";
    const sevLabel = isLuo ? severityToDholuo(severity) : severity;
    const kindLabel = isLuo ? kindToDholuo(this.kind) : this.kind;
    const out = [
      `${sevLabel}[${kindLabel}]: ${translate(this.msg, lang)}`,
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
      const lineWord = isLuo ? "layn" : "line";
      const trace = this.stackFrames.map((f) => `tich ${f.name} (${lineWord} ${f.line})`).join(" -> ");
      out.push(`  = ${isLuo ? "lor_tich" : "stack"}: ${trace}`);
    }
    if (this.hint) {
      const renderedHint = isLuo ? hintToDholuo(this.hint) : this.hint;
      out.push(`  = ${isLuo ? "paro" : "hint"}: ${renderedHint}`);
    }
    return out.join("\n");
  }
}
