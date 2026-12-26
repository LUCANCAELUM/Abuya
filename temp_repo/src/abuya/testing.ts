import { performance } from "node:perf_hooks";
import * as A from "./ast.js";
import { AbuyaError, type DiagnosticInfo, type StackFrame } from "./errors.js";
import { Interpreter, type Budget, runtimeHintFor } from "./interpreter.js";
import { tokenize } from "./lexer.js";
import { parse } from "./parser.js";
import { show, TimeoutSig, ThrowSig, type AbuyaVal } from "./runtime.js";
import { Analyzer } from "./semantic.js";
import { makeModule } from "./stdlib.js";

export interface TestCaseResult {
  name: string;
  source: "main" | "tests";
  status: "passed" | "failed";
  durationMs: number;
  assertions: number;
  message?: string;
  expected?: string;
  actual?: string;
  hint?: string;
  line?: number;
  col?: number;
  stdout: string;
  stack?: StackFrame[];
}

export interface TestRunResult {
  passed: number;
  failed: number;
  total: number;
  durationMs: number;
  results: TestCaseResult[];
  setupStdout: string;
  diagnostics: DiagnosticInfo[];
  stderr: string;
  error?: string;
  code: number;
}

function tagAstFile(node: unknown, file: "main" | "tests"): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) tagAstFile(item, file);
    return;
  }
  const rec = node as Record<string, unknown>;
  if (typeof rec.line === "number" && typeof rec.col === "number") {
    rec.file = file;
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === "object") tagAstFile(val, file);
  }
}

function isTestFuncName(name: string): boolean {
  return name.startsWith("test_") || name.startsWith("pim_");
}

function declaresSymbol(prog: A.Program, name: string): boolean {
  return prog.body.some(
    (s) =>
      (s.kind === "Let" && s.name === name) ||
      (s.kind === "FuncDef" && s.name === name) ||
      (s.kind === "ClassDef" && s.name === name) ||
      (s.kind === "InterfaceDef" && s.name === name) ||
      (s.kind === "Import" && s.alias === name),
  );
}

export async function runTestSuite(
  mainSrc: string,
  testSrc = "",
  options: {
    timeoutSec?: number;
    maxOutputBytes?: number;
    baseDir?: string;
    lang?: string;
    mainFilename?: string;
    testFilename?: string;
    permissions?: string[];
  } = {},
): Promise<TestRunResult> {
  const tStart = performance.now();
  const timeoutSec = options.timeoutSec ?? 5.0;
  const maxBytes = options.maxOutputBytes ?? 65536;
  const mainFilename = options.mainFilename ?? "main.abu";
  const testFilename = options.testFilename ?? "tests.abu";
  const diagnostics: DiagnosticInfo[] = [];
  const stderrLines: string[] = [];
  const results: TestCaseResult[] = [];
  const setupLines: string[] = [];

  // 1. Parse and analyze main program
  let mainProg: A.Program;
  try {
    mainProg = parse(tokenize(mainSrc));
    tagAstFile(mainProg, "main");
  } catch (ex) {
    if (ex instanceof AbuyaError) {
      ex.file = "main";
      stderrLines.push(ex.render(mainSrc, mainFilename, "error", options.lang));
      diagnostics.push(ex.toDiagnostic(options.lang, "error"));
      return {
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: Math.round((performance.now() - tStart) * 100) / 100,
        results,
        setupStdout: "",
        diagnostics,
        stderr: stderrLines.join("\n") + "\n",
        code: 1,
      };
    }
    throw ex;
  }

  const mainAn = new Analyzer();
  const mainDeclaresTest = declaresSymbol(mainProg, "test");
  const mainSeeded = new Map<string, { kind: "var" | "const" | "func" | "class" | "interface"; arity: [number, number] | null }>();
  if (!mainDeclaresTest) {
    mainSeeded.set("test", { kind: "var", arity: null });
  }
  mainAn.analyze(mainProg, mainSeeded);
  for (const w of mainAn.warnings) {
    w.file = "main";
    stderrLines.push(w.render(mainSrc, mainFilename, "warning", options.lang));
    diagnostics.push(w.toDiagnostic(options.lang, "warning"));
  }
  for (const e of mainAn.errors) {
    e.file = "main";
    stderrLines.push(e.render(mainSrc, mainFilename, "error", options.lang));
    diagnostics.push(e.toDiagnostic(options.lang, "error"));
  }
  if (mainAn.errors.length > 0) {
    return {
      passed: 0,
      failed: 0,
      total: 0,
      durationMs: Math.round((performance.now() - tStart) * 100) / 100,
      results,
      setupStdout: "",
      diagnostics,
      stderr: stderrLines.join("\n") + "\n",
      code: 1,
    };
  }

  // 2. Parse and analyze optional test buffer
  let testProg: A.Program | null = null;
  if (testSrc.trim().length > 0) {
    try {
      testProg = parse(tokenize(testSrc));
      tagAstFile(testProg, "tests");
    } catch (ex) {
      if (ex instanceof AbuyaError) {
        ex.file = "tests";
        stderrLines.push(ex.render(testSrc, testFilename, "error", options.lang));
        diagnostics.push(ex.toDiagnostic(options.lang, "error"));
        return {
          passed: 0,
          failed: 0,
          total: 0,
          durationMs: Math.round((performance.now() - tStart) * 100) / 100,
          results,
          setupStdout: "",
          diagnostics,
          stderr: stderrLines.join("\n") + "\n",
          code: 1,
        };
      }
      throw ex;
    }

    const seeded = mainAn.getTopLevelSymbols();
    if (!mainDeclaresTest && declaresSymbol(testProg, "test")) {
      seeded.delete("test");
    } else if (!seeded.has("test") && !declaresSymbol(testProg, "test")) {
      seeded.set("test", { kind: "var", arity: null });
    }
    const testAn = new Analyzer();
    testAn.analyze(testProg, seeded);
    for (const w of testAn.warnings) {
      w.file = "tests";
      stderrLines.push(w.render(testSrc, testFilename, "warning", options.lang));
      diagnostics.push(w.toDiagnostic(options.lang, "warning"));
    }
    for (const e of testAn.errors) {
      e.file = "tests";
      stderrLines.push(e.render(testSrc, testFilename, "error", options.lang));
      diagnostics.push(e.toDiagnostic(options.lang, "error"));
    }
    if (testAn.errors.length > 0) {
      return {
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: Math.round((performance.now() - tStart) * 100) / 100,
        results,
        setupStdout: "",
        diagnostics,
        stderr: stderrLines.join("\n") + "\n",
        code: 1,
      };
    }
  }

  // 3. Execute setup + tests
  let activeLines = setupLines;
  let outBytes = 0;
  const emitOut = (line: string) => {
    if (outBytes < maxBytes) {
      activeLines.push(line);
      outBytes += Buffer.byteLength(line + "\n", "utf-8");
    }
  };

  const deadline =
    timeoutSec > 0 && Number.isFinite(timeoutSec)
      ? Date.now() + timeoutSec * 1000
      : Number.MAX_SAFE_INTEGER;
  const budget: Budget = { deadline, timeoutSec, steps: 0 };
  const interp = new Interpreter(emitOut, budget);
  if (options.baseDir) interp.baseDir = options.baseDir;
  if (options.permissions) {
    for (const p of options.permissions) interp.permissions.add(p);
  }

  let currentAssertions = 0;
  let inNamedCase = false;

  const toAbuyaErr = (ex: unknown, fallbackFile: "main" | "tests", fallbackPos: A.Pos): AbuyaError => {
    if (ex instanceof AbuyaError) {
      if (!ex.file) ex.file = fallbackFile;
      return ex;
    }
    if (ex instanceof ThrowSig) {
      const msg = `uncaught error: ${show(ex.value)}`;
      const err = new AbuyaError(
        "runtime",
        msg,
        ex.node.line || fallbackPos.line,
        ex.node.col || fallbackPos.col,
        runtimeHintFor(msg),
        ex.stack,
      );
      err.file = ex.node.file ?? fallbackFile;
      return err;
    }
    const msg = ex instanceof Error ? ex.message : String(ex);
    const err = new AbuyaError("runtime", msg, fallbackPos.line, fallbackPos.col, runtimeHintFor(msg));
    err.file = fallbackFile;
    return err;
  };

  const runCaseImpl = async (
    name: string,
    fn: AbuyaVal,
    pos: { line: number; col: number },
    source: "main" | "tests" = "tests",
  ): Promise<AbuyaVal> => {
    const prevLines = activeLines;
    const prevAssertions = currentAssertions;
    const prevInCase = inNamedCase;
    const caseLines: string[] = [];
    activeLines = caseLines;
    currentAssertions = 0;
    inNamedCase = true;
    const caseStart = performance.now();
    try {
      await interp.callValue(fn, [], { line: pos.line, col: pos.col, file: source });
      results.push({
        name,
        source,
        status: "passed",
        durationMs: Math.round((performance.now() - caseStart) * 100) / 100,
        assertions: currentAssertions,
        stdout: caseLines.join("\n"),
      });
    } catch (ex) {
      if (ex instanceof TimeoutSig) throw ex;
      const err = toAbuyaErr(ex, source, pos);
      const errFile = err.file ?? source;
      const errSrc = errFile === "main" ? mainSrc : testSrc;
      const errFn = errFile === "main" ? mainFilename : testFilename;
      stderrLines.push(err.render(errSrc, errFn, "error", options.lang));
      diagnostics.push(err.toDiagnostic(options.lang, "error"));
      results.push({
        name,
        source: errFile,
        status: "failed",
        durationMs: Math.round((performance.now() - caseStart) * 100) / 100,
        assertions: currentAssertions,
        message: err.msg,
        expected: err.expected,
        actual: err.actual,
        hint: err.hint,
        line: err.line || pos.line,
        col: err.col || pos.col,
        stdout: caseLines.join("\n"),
        stack: err.stackFrames && err.stackFrames.length > 0 ? err.stackFrames : undefined,
      });
    } finally {
      activeLines = prevLines;
      currentAssertions = prevAssertions;
      inNamedCase = prevInCase;
    }
    return null;
  };

  let topLevelAssertions = 0;
  interp.testHooks = {
    recordAssertion: () => {
      currentAssertions += 1;
      if (!inNamedCase) topLevelAssertions += 1;
    },
    runCase: (name, fn, pos) => runCaseImpl(name, fn, pos, "tests"),
  };

  if (!mainDeclaresTest) {
    const testMod = makeModule("test", interp);
    if (testMod) interp.globals.vars.set("test", [testMod, true]);
  }

  try {
    await interp.run(mainProg);
  } catch (ex) {
    if (ex instanceof TimeoutSig) {
      diagnostics.push({
        kind: "timeout",
        severity: "error",
        message: ex.message,
        hint: "Check for an infinite 'kinde' loop or long-running recursion.",
        line: 1,
        col: 1,
        file: "main",
      });
      return {
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: Math.round((performance.now() - tStart) * 100) / 100,
        results,
        setupStdout: setupLines.join("\n"),
        diagnostics,
        stderr: stderrLines.join("\n"),
        error: ex.message,
        code: -1,
      };
    }
    const err = toAbuyaErr(ex, "main", { line: 1, col: 1 });
    stderrLines.push(err.render(mainSrc, mainFilename, "error", options.lang));
    diagnostics.push(err.toDiagnostic(options.lang, "error"));
    return {
      passed: 0,
      failed: 0,
      total: 0,
      durationMs: Math.round((performance.now() - tStart) * 100) / 100,
      results,
      setupStdout: setupLines.join("\n"),
      diagnostics,
      stderr: stderrLines.join("\n") + "\n",
      code: 1,
    };
  }

  if (!interp.globals.vars.has("test")) {
    const testMod = makeModule("test", interp);
    if (testMod) interp.globals.vars.set("test", [testMod, true]);
  }

  if (testProg) {
    const topStart = performance.now();
    topLevelAssertions = 0;
    currentAssertions = 0;
    try {
      await interp.run(testProg);
      if (topLevelAssertions > 0) {
        results.push({
          name: "top-level assertions",
          source: "tests",
          status: "passed",
          durationMs: Math.round((performance.now() - topStart) * 100) / 100,
          assertions: topLevelAssertions,
          stdout: "",
        });
      }
    } catch (ex) {
      if (ex instanceof TimeoutSig) {
        diagnostics.push({
          kind: "timeout",
          severity: "error",
          message: ex.message,
          hint: "Check for an infinite 'kinde' loop or long-running recursion.",
          line: 1,
          col: 1,
          file: "tests",
        });
        return {
          passed: results.filter((r) => r.status === "passed").length,
          failed: results.filter((r) => r.status === "failed").length,
          total: results.length,
          durationMs: Math.round((performance.now() - tStart) * 100) / 100,
          results,
          setupStdout: setupLines.join("\n"),
          diagnostics,
          stderr: stderrLines.join("\n"),
          error: ex.message,
          code: -1,
        };
      }
      const err = toAbuyaErr(ex, "tests", { line: 1, col: 1 });
      const errFile = err.file ?? "tests";
      stderrLines.push(
        err.render(errFile === "main" ? mainSrc : testSrc, errFile === "main" ? mainFilename : testFilename, "error", options.lang),
      );
      diagnostics.push(err.toDiagnostic(options.lang, "error"));
      results.push({
        name: "top-level assertions",
        source: errFile,
        status: "failed",
        durationMs: Math.round((performance.now() - topStart) * 100) / 100,
        assertions: topLevelAssertions,
        message: err.msg,
        expected: err.expected,
        actual: err.actual,
        hint: err.hint,
        line: err.line,
        col: err.col,
        stdout: "",
        stack: err.stackFrames && err.stackFrames.length > 0 ? err.stackFrames : undefined,
      });
    }
  }

  // Discover test_* and pim_* functions
  const testNamesInTests = new Set(
    (testProg?.body ?? [])
      .filter((s): s is A.FuncDef => s.kind === "FuncDef" && isTestFuncName(s.name))
      .map((s) => s.name),
  );

  const discovered: Array<{ def: A.FuncDef; source: "main" | "tests" }> = [];
  for (const s of mainProg.body) {
    if (s.kind === "FuncDef" && isTestFuncName(s.name) && !testNamesInTests.has(s.name)) {
      discovered.push({ def: s, source: "main" });
    }
  }
  for (const s of testProg?.body ?? []) {
    if (s.kind === "FuncDef" && isTestFuncName(s.name)) {
      discovered.push({ def: s, source: "tests" });
    }
  }

  for (const { def, source } of discovered) {
    const reqArgs = def.defaults.filter((d) => d === null).length;
    if (reqArgs > 0) {
      const err = new AbuyaError(
        "semantic",
        `test function '${def.name}' must not require parameters`,
        def.line,
        def.col,
        `Define test functions with zero required parameters: tich ${def.name}():`,
      );
      err.file = source;
      stderrLines.push(err.render(source === "main" ? mainSrc : testSrc, source === "main" ? mainFilename : testFilename, "error", options.lang));
      diagnostics.push(err.toDiagnostic(options.lang, "error"));
      results.push({
        name: def.name,
        source,
        status: "failed",
        durationMs: 0,
        assertions: 0,
        message: err.msg,
        hint: err.hint,
        line: def.line,
        col: def.col,
        stdout: "",
      });
      continue;
    }

    const entry = interp.globals.vars.get(def.name);
    if (!entry) continue;
    try {
      await runCaseImpl(def.name, entry[0], { line: def.line, col: def.col }, source);
    } catch (ex) {
      if (ex instanceof TimeoutSig) {
        diagnostics.push({
          kind: "timeout",
          severity: "error",
          message: ex.message,
          hint: "Check for an infinite 'kinde' loop or long-running recursion.",
          line: def.line,
          col: def.col,
          file: source,
        });
        return {
          passed: results.filter((r) => r.status === "passed").length,
          failed: results.filter((r) => r.status === "failed").length,
          total: results.length,
          durationMs: Math.round((performance.now() - tStart) * 100) / 100,
          results,
          setupStdout: setupLines.join("\n"),
          diagnostics,
          stderr: stderrLines.join("\n"),
          error: ex.message,
          code: -1,
        };
      }
      throw ex;
    }
  }

  const passed = results.filter((r) => r.status === "passed").length;
  const failed = results.filter((r) => r.status === "failed").length;
  return {
    passed,
    failed,
    total: results.length,
    durationMs: Math.round((performance.now() - tStart) * 100) / 100,
    results,
    setupStdout: setupLines.join("\n"),
    diagnostics,
    stderr: stderrLines.length > 0 ? stderrLines.join("\n") + "\n" : "",
    code: failed > 0 ? 1 : 0,
  };
}
