import test from "node:test";
import assert from "node:assert";
import path from "node:path";
import { tokenizeAbuya } from "../src/abuya/lang/lexer.js";
import { AbuyaParser } from "../src/abuya/lang/parser.js";
import { AbuyaSemanticAnalyzer } from "../src/abuya/lang/sema.js";
import { AbuyaLspServer } from "../src/abuya/lang/lsp.js";
import { ExternalAbuyaLspBridge } from "../src/ide/lspBridge.js";
import { autoFixCode, computeDiagnosticFix } from "../ide/src/language/autoFix.js";
import type { ParsedDiagnostic } from "../ide/src/language/errorParser.js";

function collectRealDiagnostics(source: string, file = "main.aby"): ParsedDiagnostic[] {
  const diags: ParsedDiagnostic[] = [];
  const { tokens, errors: lexErrors } = tokenizeAbuya(source);
  for (let i = 0; i < lexErrors.length; i++) {
    const e = lexErrors[i];
    diags.push({
      id: `lex:${i}`,
      file,
      line: e.span.line,
      col: e.span.col,
      code: e.code,
      severity: "error",
      message: e.message,
      source: "compiler",
    });
  }
  const { program, errors: parseErrors } = new AbuyaParser(tokens).parseProgram();
  for (let i = 0; i < parseErrors.length; i++) {
    const e = parseErrors[i];
    diags.push({
      id: `parse:${i}`,
      file,
      line: e.span.line,
      col: e.span.col,
      code: e.code,
      severity: "error",
      message: e.message,
      source: "compiler",
    });
  }
  const sema = new AbuyaSemanticAnalyzer().analyze(program);
  for (let i = 0; i < sema.diagnostics.length; i++) {
    const d = sema.diagnostics[i];
    diags.push({
      id: `sema:${i}`,
      file,
      line: d.span.line,
      col: d.span.col,
      code: d.code,
      severity: d.level,
      message: d.message,
      hint: d.hint,
      source: "compiler",
    });
  }
  return diags;
}

test("LSP-1. AbuyaLspServer provides completion, hover, local & cross-file jump-to-definition", () => {
  const lsp = new AbuyaLspServer();
  const helperUri = "inmemory://workspace/helper.aby";
  const mainUri = "inmemory://workspace/main.aby";

  lsp.didOpen(
    helperUri,
    [
      "kido YieroTest = NitieTest(Namba64) | OngeTest;",
      "tich kwan_bende(v: Namba64) -> Namba64 !{ler} {",
      "    dok v * 2;",
      "}",
    ].join("\n"),
    1,
  );

  lsp.didOpen(
    mainUri,
    [
      "tich __main__(param_x: Namba64) -> Namba64 !{nyis, ler} {",
      "    ket local_y: Namba64 = param_x + 1;",
      "    ket res: Namba64 = kwan_bende(local_y);",
      "    dok res;",
      "}",
    ].join("\n"),
    1,
  );

  // Jump to parameter inside function
  const paramDef = lsp.definition(mainUri, 2, 29);
  assert.ok(paramDef, "Expected definition for param_x");
  assert.strictEqual(paramDef.uri, mainUri);
  assert.strictEqual(paramDef.range.start.line, 0);
  assert.strictEqual(paramDef.symbolName, "param_x");

  // Jump to local variable
  const localDef = lsp.definition(mainUri, 3, 36);
  assert.ok(localDef, "Expected definition for local_y");
  assert.strictEqual(localDef.uri, mainUri);
  assert.strictEqual(localDef.range.start.line, 1);
  assert.strictEqual(localDef.symbolName, "local_y");

  // Cross-file jump to function in helper.aby
  const crossDef = lsp.definition(mainUri, 3, 25);
  assert.ok(crossDef, "Expected cross-file definition for kwan_bende");
  assert.strictEqual(crossDef.uri, helperUri);
  assert.strictEqual(crossDef.range.start.line, 1);
  assert.strictEqual(crossDef.symbolName, "kwan_bende");

  // Completions include local variable + workspace function + FFI
  const completions = lsp.completion(mainUri, "", 3);
  const labels = new Set(completions.map((c) => c.label));
  assert.ok(labels.has("local_y"), "Completion should include in-scope local variable");
  assert.ok(labels.has("kwan_bende"), "Completion should include cross-file workspace function");
  assert.ok(labels.has("NitieTest"), "Completion should include ADT constructor from workspace");

  // Hover provides type and ownership metadata
  const hover = lsp.hover(mainUri, 2, 29);
  assert.ok(hover && hover.contents.includes("param_x"));
});

test("LSP-2. ExternalAbuyaLspBridge communicates over JSON-RPC 2.0 stdio with abuya lsp", async () => {
  const rootDir = path.resolve(process.cwd());
  const bridge = new ExternalAbuyaLspBridge(rootDir);

  try {
    const started = await bridge.ensureStarted();
    const status = bridge.getStatus();
    assert.strictEqual(started, true, `External LSP failed to start: ${status.lastError}`);
    assert.strictEqual(status.transport, "external-stdio");
    assert.strictEqual(status.connected, true);
    assert.ok(status.indexedFiles > 0, "Expected external LSP to index workspace .aby files");

    const uri = "inmemory://workspace/__bridge_test.aby";
    const code = [
      "tich double_num(n: Namba64) -> Namba64 !{ler} {",
      "    dok n + n;",
      "}",
      "tich __main__() -> Namba64 !{ler} {",
      "    dok double_num(21);",
      "}",
    ].join("\n");

    const opened = await bridge.didOpen(uri, code, 1);
    assert.strictEqual(opened.diagnostics.length, 0);
    assert.ok(opened.symbols.some((s) => s.name === "double_num"));

    const defLoc = await bridge.definition(uri, 5, 10);
    assert.ok(defLoc, "Expected definition location over stdio JSON-RPC");
    assert.strictEqual(defLoc.symbolName, "double_num");
    assert.strictEqual(defLoc.range.start.line, 0);

    const items = await bridge.completion(uri, 5, 8, "double");
    assert.ok(items.some((it) => it.label === "double_num"));

    const hover = await bridge.hover(uri, 5, 10);
    assert.ok(hover && hover.token === "double_num");
  } finally {
    bridge.disposeProcess();
  }
});

test("AUTOFIX-1. Repairs pure-Dholuo keywords, types, and effects cleanly without '(kata ...)' text", () => {
  const badCode = [
    "tich __main__() -> I64 !{pure} {",
    "    let val: I64 = 41;",
    "    dok val + 1;",
    "}",
  ].join("\n");

  const initialDiags = collectRealDiagnostics(badCode);
  assert.ok(initialDiags.length >= 3, `Expected diagnostics for English syntax, got ${initialDiags.length}`);

  // Run multi-pass auto-fix (as IDE updates code)
  let current = badCode;
  for (let pass = 0; pass < 3; pass++) {
    const diags = collectRealDiagnostics(current);
    if (diags.length === 0) break;
    const { fixedCode, fixedCount } = autoFixCode(current, diags);
    if (fixedCount === 0) break;
    current = fixedCode;
  }

  assert.ok(!current.includes("(kata"), "Fixed code must never contain '(kata ...)' hint text");
  assert.ok(current.includes("ket val: Namba64 = 41;"));
  assert.ok(current.includes("!{ler}"));

  const afterDiags = collectRealDiagnostics(current);
  assert.strictEqual(afterDiags.length, 0, `Expected 0 diagnostics after fix, got: ${JSON.stringify(afterDiags)}`);
});

test("AUTOFIX-2. Repairs missing semicolon, missing effect capability, dangling ref, shared mut borrow, and duplicate decl", () => {
  // Missing semicolon + missing effect !{nyis}
  const missingSemiAndEff = [
    "tich greet() -> Onge !{ler} {",
    '    nyis("Ber")',
    "}",
  ].join("\n");
  let code1 = missingSemiAndEff;
  for (let i = 0; i < 3; i++) {
    const d = collectRealDiagnostics(code1);
    if (d.length === 0) break;
    const res = autoFixCode(code1, d);
    if (res.fixedCount === 0) break;
    code1 = res.fixedCode;
  }
  assert.ok(code1.includes('nyis("Ber");'), "Should insert missing semicolon");
  assert.ok(code1.includes("!{ler, nyis}"), `Should add nyis effect to enclosing function, got:\n${code1}`);
  assert.strictEqual(collectRealDiagnostics(code1).length, 0);

  // Shared borrow mutated -> upgrade &x to &!x
  const mutThroughShared = [
    "tich bump(&x: Namba64) -> Namba64 !{ler} {",
    "    x = x + 1;",
    "    dok x;",
    "}",
  ].join("\n");
  const mutDiags = collectRealDiagnostics(mutThroughShared);
  const mutErr = mutDiags.find((d) => d.code === "E_MUT_THROUGH_SHARED");
  assert.ok(mutErr, "Expected E_MUT_THROUGH_SHARED diagnostic");
  const mutFix = computeDiagnosticFix(mutThroughShared, mutErr);
  assert.ok(mutFix, "Expected automatic fix for E_MUT_THROUGH_SHARED");
  const fixedMut = autoFixCode(mutThroughShared, mutDiags).fixedCode;
  assert.ok(fixedMut.includes("&!x: Namba64"), `Expected &!x upgrade, got:\n${fixedMut}`);

  // Duplicate declaration -> reassignment
  const redeclCode = [
    "tich redecl_test() -> Namba64 !{ler} {",
    "    ket n: Namba64 = 1;",
    "    ket n: Namba64 = 2;",
    "    dok n;",
    "}",
  ].join("\n");
  const redeclDiags = collectRealDiagnostics(redeclCode);
  assert.ok(redeclDiags.some((d) => d.code === "E_REDECL"), "Expected E_REDECL diagnostic");
  let fixedRedecl = autoFixCode(redeclCode, redeclDiags).fixedCode;
  for (let i = 0; i < 2; i++) {
    const d = collectRealDiagnostics(fixedRedecl);
    if (d.length === 0) break;
    fixedRedecl = autoFixCode(fixedRedecl, d).fixedCode;
  }
  assert.strictEqual(collectRealDiagnostics(fixedRedecl).length, 0);

  // Dangling ref return -> ^local
  const danglingCode = [
    "tich mk() -> Namba64 !{ler} {",
    "    chwech ^x: Namba64 = 7;",
    "    dok &x;",
    "}",
  ].join("\n");
  const danglingDiags = collectRealDiagnostics(danglingCode);
  assert.ok(danglingDiags.some((d) => d.code === "E_DANGLING_REF"), "Expected E_DANGLING_REF diagnostic");
  const fixedDangling = autoFixCode(danglingCode, danglingDiags).fixedCode;
  assert.ok(fixedDangling.includes("dok ^x;"), `Expected dok ^x;, got:\n${fixedDangling}`);
  assert.strictEqual(collectRealDiagnostics(fixedDangling).length, 0);
});
