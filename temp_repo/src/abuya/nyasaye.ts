import readline from "node:readline";
import * as A from "./ast.js";
import { AbuyaError } from "./errors.js";
import { renderGwedo } from "./gwedo.js";
import { Interpreter, type Budget } from "./interpreter.js";
import { tokenize } from "./lexer.js";
import { formatNdikReport, lintDholuo } from "./ndik.js";
import { parse } from "./parser.js";
import { show, tname, type AbuyaVal } from "./runtime.js";
import { Analyzer, type SymbolEntry } from "./semantic.js";

const PROMPT_MAIN = "nyasaye> ";
const PROMPT_CONT = "...      ";

function needsMoreLines(lines: string[]): boolean {
  if (lines.length === 0) return false;
  const full = lines.join("\n");
  // Check unbalanced delimiters outside strings/comments
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let inStr = false;
  let escaped = false;
  let inComment = false;
  for (let i = 0; i < full.length; i++) {
    const ch = full[i];
    if (ch === "\n") {
      inComment = false;
      escaped = false;
      continue;
    }
    if (inComment) continue;
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === "#") {
      inComment = true;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
    else if (ch === "{") brace++;
    else if (ch === "}") brace--;
  }
  if (paren > 0 || bracket > 0 || brace > 0) return true;

  // Check multi-line block header ending with ':'
  const last = lines[lines.length - 1];
  const stripped = last.replace(/#.*$/, "").trimEnd();
  if (stripped.endsWith(":")) return true;

  // If we started a block (any line had top-level block opener or indentation > 0), keep reading until a blank line
  const firstNonEmpty = lines.find((l) => l.trim().length > 0 && !l.trim().startsWith("#")) ?? "";
  if (firstNonEmpty.replace(/#.*$/, "").trimEnd().endsWith(":")) {
    if (last.trim().length > 0) return true;
  }
  return false;
}

function dholuoTypeLabel(v: AbuyaVal): string {
  switch (tname(v)) {
    case "int":
      return "namba_lilo";
    case "float":
      return "ratong";
    case "string":
      return "wach";
    case "bool":
      return "adier_miriambo";
    case "list":
      return "jolist";
    case "map":
      return "mep";
    case "tuple":
      return "tuple";
    case "set":
      return "kanyakla";
    case "null":
      return "onge";
    case "function":
      return "tich";
    case "class":
      return "kido_gik";
    case "interface":
      return "chik_tich";
    case "object":
      return "gi";
    case "module":
      return "kelo";
    case "mutex":
      return "kiful_tich";
    case "task":
      return "tich_machi";
    case "channel":
      return "yo_oro";
    default:
      return tname(v);
  }
}

export interface NyasayeOptions {
  baseDir?: string;
  permissions?: string[];
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  error?: NodeJS.WritableStream;
}

export async function runNyasaye(options: NyasayeOptions = {}): Promise<number> {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const errorOut = options.error ?? process.stderr;
  const isTty = Boolean((input as { isTTY?: boolean }).isTTY);

  const writeOut = (s: string) => output.write(s + "\n");
  const writeErr = (s: string) => errorOut.write(s + "\n");

  const budget: Budget = { deadline: Number.MAX_SAFE_INTEGER, timeoutSec: 0, steps: 0 };
  let interp = new Interpreter(writeOut, budget);
  if (options.baseDir) interp.baseDir = options.baseDir;
  if (options.permissions) for (const p of options.permissions) interp.permissions.add(p);

  let knownSymbols = new Map<string, SymbolEntry>();
  const historySource: string[] = [];
  let buffer: string[] = [];

  if (isTty) {
    writeOut("================================================================");
    writeOut("  NYASAYE — Kanyo mar Tiyo gi Abuya (REPL mar Dholuo)");
    writeOut("  Ndik kod mar Abuya achiel achiel, kata ti gi ':gwedo' mondo iyud kony.");
    writeOut("  Ti gi ':wuok' kata ':dar' mondo iwuog.");
    writeOut("================================================================");
  }

  async function evalSnippet(src: string): Promise<void> {
    if (!src.trim()) return;
    historySource.push(src);
    try {
      const toks = tokenize(src);
      const prog = parse(toks);

      const an = new Analyzer();
      an.analyze(prog, new Map(knownSymbols));
      for (const w of an.warnings) {
        writeErr(w.render(src, "nyasaye.abu", "warning", "luo"));
      }
      if (an.errors.length > 0) {
        for (const e of an.errors) {
          writeErr(e.render(src, "nyasaye.abu", "error", "luo"));
        }
        return;
      }

      // Capture single bare expression value to display in REPL
      let captureVar: string | null = null;
      let runProg: A.Program = prog;
      if (prog.body.length === 1 && prog.body[0].kind === "ExprStmt") {
        captureVar = "__nyasaye_res";
        const exprStmt = prog.body[0];
        const letNode: A.Let = {
          kind: "Let",
          name: captureVar,
          value: exprStmt.expr,
          const: false,
          line: exprStmt.line,
          col: exprStmt.col,
        };
        runProg = { ...prog, body: [letNode] };
      }

      budget.deadline = Number.MAX_SAFE_INTEGER;
      await interp.run(runProg);

      if (captureVar) {
        const entry = interp.globals.vars.get(captureVar);
        interp.globals.vars.delete(captureVar);
        if (entry && entry[0] !== null) {
          writeOut(`=> ${show(entry[0])}`);
        }
      }

      // Persist newly declared top-level symbols for future semantic checks
      for (const [k, info] of an.getTopLevelSymbols().entries()) {
        knownSymbols.set(k, info);
      }
    } catch (ex) {
      if (ex instanceof AbuyaError) {
        writeErr(ex.render(src, "nyasaye.abu", "error", "luo"));
      } else {
        writeErr(`Ketho mar ringo: ${ex instanceof Error ? ex.message : String(ex)}`);
      }
    }
  }

  async function handleCommand(cmd: string): Promise<"continue" | "exit"> {
    const trimmed = cmd.trim();
    if (trimmed === ":wuok" || trimmed === ":dar" || trimmed === ":exit" || trimmed === ":quit") {
      return "exit";
    }
    if (trimmed === ":gwedo" || trimmed === ":help") {
      writeOut(renderGwedo("nyasaye"));
      return "continue";
    }
    if (trimmed === ":joket" || trimmed === ":vars") {
      const rows: string[] = [];
      for (const [k, [val, isConst]] of interp.globals.vars.entries()) {
        if (k.startsWith("__nyasaye_")) continue;
        rows.push(`  ${isConst ? "chik" : "ket"} ${k} : ${dholuoTypeLabel(val)} = ${show(val)}`);
      }
      if (rows.length === 0) {
        writeOut("Onge gi ma osekwo e Nyasaye nyaka sani.");
      } else {
        writeOut("Gi ma nitiere e Nyasaye:");
        for (const r of rows) writeOut(r);
      }
      return "continue";
    }
    if (trimmed === ":ler" || trimmed === ":chako_kendo") {
      buffer = [];
      knownSymbols = new Map<string, SymbolEntry>();
      interp = new Interpreter(writeOut, budget);
      if (options.baseDir) interp.baseDir = options.baseDir;
      if (options.permissions) for (const p of options.permissions) interp.permissions.add(p);
      writeOut("Kanyo mar Nyasaye oselero kendo ochako manyien.");
      return "continue";
    }
    if (trimmed === ":ndik" || trimmed === ":lint") {
      const code = historySource.join("\n");
      if (!code.trim()) {
        writeOut("Onge ndiko ma oseyudore ni Ndik onon.");
      } else {
        const rep = lintDholuo(code);
        writeOut(formatNdikReport(rep, "nyasaye.abu"));
      }
      return "continue";
    }
    writeErr(`Ketho: chik '${trimmed}' ok ong'ere e Nyasaye. Ti gi ':gwedo' mondo iyud chike.`);
    return "continue";
  }

  return await new Promise<number>((resolve) => {
    const rl = readline.createInterface({
      input,
      output: isTty ? output : undefined,
      terminal: isTty,
      prompt: PROMPT_MAIN,
    });

    const queue: string[] = [];
    let processing = false;
    let closed = false;
    let exited = false;

    const finish = () => {
      if (exited) return;
      exited = true;
      if (isTty) writeOut("Oriti! Nyasaye ochung'.");
      rl.close();
      resolve(0);
    };

    const drain = async () => {
      if (processing) return;
      processing = true;
      try {
        while (queue.length > 0 && !exited) {
          const line = queue.shift()!;
          const t = line.trim();
          if (buffer.length === 0 && t.startsWith(":")) {
            const action = await handleCommand(t);
            if (action === "exit") {
              finish();
              return;
            }
          } else {
            buffer.push(line);
            if (!needsMoreLines(buffer)) {
              const snippet = buffer.join("\n");
              buffer = [];
              await evalSnippet(snippet);
            }
          }
        }
        if (closed && !exited) {
          if (buffer.length > 0) {
            const snippet = buffer.join("\n");
            buffer = [];
            await evalSnippet(snippet);
          }
          finish();
          return;
        }
        if (isTty && !exited) {
          rl.setPrompt(buffer.length > 0 ? PROMPT_CONT : PROMPT_MAIN);
          rl.prompt();
        }
      } finally {
        processing = false;
      }
    };

    rl.on("line", (line) => {
      queue.push(line);
      void drain();
    });

    rl.on("close", () => {
      closed = true;
      void drain();
    });

    if (isTty) rl.prompt();
  });
}
