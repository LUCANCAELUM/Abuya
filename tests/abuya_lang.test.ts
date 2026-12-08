import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { terminologyRegistry, TokenStatus } from "../src/TerminologyRegistry.js";
import { TerminologyRegistry } from "../src/abuya/TerminologyRegistry.js";
import { tokenize } from "../src/abuya/lexer.js";
import { analyzePhase1Source } from "../src/abuya/morphological.js";
import { parse } from "../src/abuya/parser.js";
import { Analyzer, EffectScopeStack as LegacyEffectScopeStack } from "../src/abuya/semantic.js";
import { deserializeAbyc, disassembleBytecode } from "../src/abuya/lang/codegen.js";
import { AbuyaDebuggerProfiler } from "../src/abuya/lang/debugger.js";
import { formatAbuya } from "../src/abuya/lang/formatter.js";
import { tokenizeAbuya } from "../src/abuya/lang/lexer.js";
import { AbuyaLspServer } from "../src/abuya/lang/lsp.js";
import { formatMirText } from "../src/abuya/lang/mir.js";
import { AbuyaParser } from "../src/abuya/lang/parser.js";
import {
  buildAbuyaProject,
  compileAndRunAbuya,
  createDefaultManifest,
  generateAbuyaLockfile,
  parseAbuyaToml,
  serializeAbuyaToml,
  verifyAbuyaLockfile,
} from "../src/abuya/lang/pkg.js";
import { CapabilitySet, CapabilityViolationError, formatRuntimeValue, RegionMemoryManager } from "../src/abuya/lang/runtime.js";
import { AbuyaSemanticAnalyzer, EffectScopeStack } from "../src/abuya/lang/sema.js";
import {
  ABUYA_LANGUAGE_IDENTITY,
  ABUYA_PHASE_SPECS,
  FORMAL_EBNF_GRAMMAR,
  PRATT_PRECEDENCE_TABLE,
} from "../src/abuya/lang/spec.js";
import { FfiRegistry } from "../src/abuya/lang/stdlib_ffi.js";

test("0. TerminologyRegistry tracks validation statuses, allomorphs, and updates", () => {
  const reg = TerminologyRegistry.fromVocabularyFile();
  const chwech = reg.lookupBySurface("chwech");
  assert.ok(chwech);
  assert.equal(chwech.validationStatus, "pending");
  assert.equal(reg.lookupBySurface("chwɛch")?.id, "kw.chwech");
  assert.equal(reg.lookupBySurface("^")?.validationStatus, "formal_convention");
  assert.equal(reg.lookupBySurface("adiera")?.validationStatus, "provisional");

  assert.equal(reg.setValidationStatus("kw.chwech", "verified", "Confirmed by speaker panel"), true);
  assert.equal(reg.get("kw.chwech")?.validationStatus, "verified");
  assert.ok(reg.summary().verifiedTerms.includes("chwech"));
  assert.ok(reg.toMarkdownReport().includes("`chwech`"));
});

test("1. Language Specification defines identity, precedence table, and EBNF", () => {
  assert.equal(ABUYA_LANGUAGE_IDENTITY.sourceExtension, ".aby");
  assert.equal(ABUYA_LANGUAGE_IDENTITY.bytecodeExtension, ".abyc");
  assert.equal(ABUYA_LANGUAGE_IDENTITY.manifestFile, "Abuya.toml");
  assert.equal(PRATT_PRECEDENCE_TABLE.length, 10);
  assert.ok(FORMAL_EBNF_GRAMMAR.includes("match_expression"));
});

test("2. Lexer handles UTF-8, NFC normalization, ATR allomorphs, multi-unit spans, and 'ma adiera'", () => {
  const src = 'chwech ^x: String = "a\\u{1}" + "cafe\u0301"; nyiso x == ma adiera {}';
  // Test NFD identifier normalized to NFC while string literal stays intact
  const nfdIdentSrc = 'chwech cafe\u0301: String = "keep_e\u0301";\nnyiso ma adiera { dwoko 1; }';
  const { tokens, errors } = tokenizeAbuya(nfdIdentSrc);
  assert.equal(errors.length, 0);

  const identTok = tokens.find((t) => t.kind === "IDENT");
  assert.equal(identTok?.value, "café"); // NFC normalized

  const strTok = tokens.find((t) => t.kind === "STR");
  assert.equal(strTok?.value, "keep_e\u0301"); // string literal preserves NFD codepoints

  const maAdieraTok = tokens.find((t) => t.kind === "BOOL" && t.value === "MaAdiera");
  assert.ok(maAdieraTok);

  // ATR allomorph equivalence
  const atrLex = tokenizeAbuya("chwêch ^a: I64 = 1; chwɛch ^b: I64 = 2;");
  const chwechs = atrLex.tokens.filter((t) => t.kind === "KW" && t.value === "Chwech");
  assert.equal(chwechs.length, 2);
  assert.equal(chwechs[0].morph.atrClass, "Positive");
  assert.equal(chwechs[1].morph.atrClass, "Negative");
});

test("3. Pratt Parser builds ADTs, functions with effects, coroutines, pipelines, and nyiso matches", () => {
  const src = `
type Result<T, E> = Yie(T) | Ketho(E);

function double(n: I64) -> I64 !{pure} {
    dwoko n * 2;
}

function main() -> I64 !{io} {
    chwech ^res: Result<I64, String> = Yie(21);
    chwech v: I64 = nyiso res {
        Yie(x) => x |> double(),
        Ketho(e) => 0
    };
    print(v);
    dwoko v;
}
`;
  const { tokens, errors: lexErrors } = tokenizeAbuya(src);
  assert.equal(lexErrors.length, 0);
  const { program, errors: parseErrors } = new AbuyaParser(tokens).parseProgram();
  assert.equal(parseErrors.length, 0);
  assert.equal(program.items.length, 3);
});

test("4. Semantic Analyzer catches use-after-move, conflicting borrows, effect leaks, and non-exhaustive match", () => {
  // Use-after-move on non-Copy String
  const moveSrc = `
function bad_move() -> Unit !{pure} {
    chwech ^s: String = "hello";
    chwech ^t: String = ^s;
    chwech ^u: String = ^s;
}
`;
  const r1 = compileAndRunAbuya(moveSrc);
  assert.equal(r1.ok, false);
  assert.equal(r1.stageFailed, "sema");
  assert.ok(r1.semanticDiagnostics.some((d) => d.code === "E_DOUBLE_MOVE" || d.code === "E_USE_AFTER_MOVE"));

  // Exclusive borrow while shared borrow active
  const borrowSrc = `
function bad_borrow() -> Unit !{pure} {
    chwech ^s: String = "hello";
    chwech r1 = &s;
    chwech r2 = &!s;
}
`;
  const r2 = compileAndRunAbuya(borrowSrc);
  assert.equal(r2.ok, false);
  assert.ok(r2.semanticDiagnostics.some((d) => d.code === "E_CONFLICT_BORROW"));

  // Pure function calling !{io} print
  const pureSrc = `
function nope() -> Unit !{pure} {
    print("illegal");
}
`;
  const r3 = compileAndRunAbuya(pureSrc);
  assert.equal(r3.ok, false);
  assert.ok(r3.semanticDiagnostics.some((d) => d.code === "E_EFFECT_CALL"));

  // Non-exhaustive nyiso on Result<T, E>
  const matchSrc = `
function partial(r: Result<I64, String>) -> I64 !{pure} {
    dwoko nyiso r {
        Yie(v) => v
    };
}
`;
  const r4 = compileAndRunAbuya(matchSrc);
  assert.equal(r4.ok, false);
  assert.ok(r4.semanticDiagnostics.some((d) => d.code === "E_NON_EXHAUSTIVE"));
});

test("5-6. MIR Optimizer, Register Bytecode (.abyc), WASM, LLVM IR, and Register VM execute single source of truth", () => {
  const src = `
function compute(x: I64) -> I64 !{pure} {
    chwech a: I64 = 10 + 5 * 2;
    dwoko a + x;
}

chwech ^res: Result<I64, String> = Yie(22);
chwech out: I64 = nyiso res {
    Yie(v) => v |> compute(),
    Ketho(e) => 0
};
print(out);
`;
  const res = compileAndRunAbuya(src, { target: "all", capabilities: ["pure", "mut", "io"] });
  assert.equal(res.ok, true);
  assert.ok(res.mir);
  assert.ok((res.mir?.optimizationStats.foldedConstants ?? 0) >= 2);
  assert.ok(formatMirText(res.mir!).includes("ABUYA MIR"));

  // .abyc binary round-trip
  assert.ok(res.abycBytes);
  const decoded = deserializeAbyc(res.abycBytes!);
  assert.equal(decoded.magic, "ABYC");
  assert.ok(disassembleBytecode(decoded).includes("compute"));

  // WASM and LLVM IR emitted from the same MIR
  assert.ok(res.wasm);
  assert.deepEqual(Array.from(res.wasm!.bytes.slice(0, 4)), [0x00, 0x61, 0x73, 0x6d]);
  assert.ok(res.wasm!.wat.includes("(func $compute"));
  assert.ok(res.llvm?.ir.includes("define i64 @compute"));

  // VM output
  assert.deepEqual(res.execution?.stdout, ["42"]);
  assert.equal(res.execution?.memory.liveHandles, 0);
  assert.ok((res.execution?.memory.totalDropped ?? 0) >= 1);
});

test("7-8. Runtime Memory Manager, Capabilities, Coroutines, and Stdlib/FFI enforcement", () => {
  const mem = new RegionMemoryManager();
  mem.allocate("buf", { kind: "Str", value: "abuya" }, 1, 1);
  assert.equal(mem.stats().liveHandles, 1);
  mem.dropScope(1, 2);
  assert.equal(mem.stats().liveHandles, 0);
  assert.equal(mem.dropBinding("buf", 3), false);

  const ffi = new FfiRegistry(true);
  ffi.register({
    name: "native_sum",
    module: "ffi",
    effects: ["pure"],
    arity: 2,
    description: "Add two I64 values",
    impl: ([a, b]) => ({
      kind: "Int",
      value: (a.kind === "Int" ? a.value : 0n) + (b.kind === "Int" ? b.value : 0n),
    }),
  });

  const caps = new CapabilitySet(["pure"]);
  assert.throws(() => ffi.invoke("clock_ms", [], { capabilities: caps, stdout: [] }), CapabilityViolationError);

  const coroSrc = `
miyo ticks() -> Stream<I64> !{pure} {
    yield 10;
    yield 20;
    yield 30;
}
chwech xs = ticks();
print(len(xs), native_sum(4, 5));
`;
  const tokensRes = tokenizeAbuya(coroSrc);
  const { program } = new AbuyaParser(tokensRes.tokens).parseProgram();
  const sema = new AbuyaSemanticAnalyzer({
    native_sum: {
      params: [{ kind: "Prim", name: "I64" }, { kind: "Prim", name: "I64" }],
      ret: { kind: "Prim", name: "I64" },
      effects: ["pure"],
    },
  }).analyze(program);
  assert.equal(sema.ok, true);

  const run = compileAndRunAbuya(
    `
miyo ticks() -> Stream<I64> !{pure} {
    yield 10;
    yield 20;
    yield 30;
}
chwech xs = ticks();
print(len(xs));
`,
    { target: "vm", ffi },
  );
  assert.equal(run.ok, true);
  assert.deepEqual(run.execution?.stdout, ["3"]);
  assert.equal(run.execution?.coroutines[0]?.yielded.map(formatRuntimeValue).join(","), "10,20,30");
});

test("9. Package Manager generates and verifies Abuya.toml & Abuya.lock", () => {
  const manifest = createDefaultManifest("dholuo-demo");
  manifest.dependencies["core-math"] = { version: "0.1.0", source: "registry+abuya" };
  const toml = serializeAbuyaToml(manifest);
  const parsed = parseAbuyaToml(toml);
  assert.equal(parsed.package.name, "dholuo-demo");
  assert.equal(parsed.dependencies["core-math"].version, "0.1.0");

  const lock = generateAbuyaLockfile(parsed);
  assert.equal(verifyAbuyaLockfile(parsed, lock).valid, true);

  const built = buildAbuyaProject(toml, 'chwech msg: String = "Ber"; print(msg);', lock);
  assert.equal(built.ok, true);
  assert.deepEqual(built.pipeline.execution?.stdout, ["Ber"]);
});

test("10. Formatter and Language Server (LSP) provide diagnostics, hover, symbols, and completion", () => {
  const raw = 'function   demo(  & x : I64 )->I64  !{ pure }{\ndwoko x+1;\n}';
  const formatted = formatAbuya(raw);
  assert.ok(formatted.includes("&x: I64"));
  assert.ok(formatted.includes("-> I64"));

  const lsp = new AbuyaLspServer();
  const code = `chwech ^n: I64 = 7;\nfunction id(x: I64) -> I64 !{pure} { dwoko x; }`;
  const diags = lsp.didOpen("file:///main.aby", code, 1);
  assert.equal(diags.length, 0);

  const hover = lsp.hover("file:///main.aby", 1, 1);
  assert.ok(hover?.contents.includes("Chwech"));
  assert.equal(hover?.validationStatus, "pending");

  const syms = lsp.getDocumentSymbols("file:///main.aby");
  assert.ok(syms.some((s) => s.name === "id" && s.kind === "function"));

  const completions = lsp.completion("file:///main.aby", "chw");
  assert.ok(completions.some((c) => c.label === "chwech"));
});

test("11. Debugger & Profiler capture snapshots, breakpoints, opcode counts, and drop telemetry", () => {
  const res = compileAndRunAbuya(
    `
function add(a: I64, b: I64) -> I64 !{pure} {
    dwoko a + b;
}
chwech ^x: I64 = add(3, 4);
print(x);
`,
    { target: "vm" },
  );
  assert.ok(res.bytecode);

  const profiler = new AbuyaDebuggerProfiler();
  const traced = profiler.runWithTrace(res.bytecode!);
  assert.equal(traced.execution.ok, true);
  assert.ok(traced.profile.totalSteps > 0);
  assert.ok(traced.profile.callCounts["add"] === 1);
  assert.ok(traced.profile.dropCount >= 1);
  assert.ok(profiler.getSnapshotAt(1));

  // Breakpoint pause test
  profiler.addBreakpoint("add", 0);
  const paused = profiler.runWithTrace(res.bytecode!);
  assert.equal(paused.execution.pausedAtBreakpoint, true);
});

test("12. All 8 Phase specifications and src/TerminologyRegistry TokenStatus registry are complete", () => {
  assert.equal(ABUYA_PHASE_SPECS.length, 8);
  for (const spec of ABUYA_PHASE_SPECS) {
    const abs = path.resolve(process.cwd(), spec.docPath);
    assert.equal(fs.existsSync(abs), true, `Missing ${spec.docPath}`);
    assert.ok(fs.readFileSync(abs, "utf8").includes(`Phase ${spec.phase}`));
  }
  assert.equal(fs.existsSync(path.resolve(process.cwd(), "docs/ABUYA_SPEC_ROADMAP.md")), true);

  for (const kw of ["chwech", "nyiso", "dwoko", "miyo", "Yie", "Ketho"]) {
    const tok = terminologyRegistry.get(kw);
    assert.ok(tok, `Missing ${kw} in src/TerminologyRegistry.ts`);
    assert.equal(tok.status, TokenStatus.Pending);
  }
});

test("13. Phase 1 Check accepts abuya_architecture.abu and acceptance.abu cleanly while catching real Phase 1 errors", () => {
  for (const rel of ["examples/abuya_architecture.abu", "examples/acceptance.abu"]) {
    const code = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
    const res = analyzePhase1Source(code);
    assert.equal(res.ok, true, `${rel} should pass Phase 1 Check: ${JSON.stringify(res.diagnostics)}`);
    assert.equal(res.diagnostics.length, 0);
  }

  // Nested block inside !{pure} function must preserve !{pure} enforcement after inner '}'
  const pureAfterInnerBlock = `
function strict_fn(r: Result<I64, String>) -> I64 !{pure} {
    chwech x: I64 = 1;
    chwech out = nyiso r {
        Yie(v) => v,
        Ketho(e) => 0,
    };
    x = 2;
    dwoko out;
}
`;
  const bad = analyzePhase1Source(pureAfterInnerBlock);
  assert.equal(bad.ok, false);
  assert.ok(bad.diagnostics.some((d) => d.code === "E_EFFECT_PURE"));
});

test("14. Semantic EffectSet stack enforces 'mut' capability on identifier mutations across scopes", () => {
  // !{io} without 'mut' must reject identifier mutation
  const ioNoMut = `
function log_and_mutate() -> Unit !{io} {
    chwech x: I64 = 1;
    x = 2;
}
`;
  const r1 = compileAndRunAbuya(ioNoMut);
  assert.equal(r1.ok, false);
  assert.ok(r1.semanticDiagnostics.some((d) => d.code === "E_EFFECT_MUT"));

  const p1 = analyzePhase1Source(ioNoMut);
  assert.equal(p1.ok, false);
  assert.ok(p1.diagnostics.some((d) => d.code === "E_EFFECT_MUT"));

  // !{mut} permits identifier mutation even inside nested blocks
  const withMut = `
function mutate_ok() -> I64 !{mut} {
    chwech x: I64 = 1;
    nyiso adiera {
        x += 41;
    }
    dwoko x;
}
print(mutate_ok());
`;
  const r2 = compileAndRunAbuya(withMut);
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.execution?.stdout, ["42"]);
});

test("15. EffectScopeStack AST visitor rejects assignments without !{mut} across both .aby and .abu analyzers", () => {
  const stack = new EffectScopeStack(["pure", "mut"]);
  assert.equal(stack.has("mut"), true);
  stack.push(["pure", "io"]);
  assert.equal(stack.has("mut"), false);
  stack.inherit();
  assert.equal(stack.has("mut"), false);
  assert.equal(stack.depth(), 3);
  stack.pop();
  stack.pop();
  assert.equal(stack.has("mut"), true);

  // Legacy .abu Analyzer EffectScopeStack checks Assign, IndexAssign, and MemberAssign
  const legacyStack = new LegacyEffectScopeStack(["pure", "mut"]);
  assert.equal(legacyStack.has("mut"), true);
  legacyStack.push(["pure"]);
  assert.equal(legacyStack.has("mut"), false);
  legacyStack.pop();
  assert.equal(legacyStack.has("mut"), true);

  const abuPureAssign = [
    "ket xs = [1, 2, 3]",
    "tich update_outer(v):",
    "    xs[0] = v",
    "    dok xs[0]",
  ].join("\n");
  const an = new Analyzer(["pure"]);
  an.analyze(parse(tokenize(abuPureAssign)));
  assert.ok(an.errors.some((e) => e.msg.includes("!{mut}") || e.msg.includes("!{pure}")));

  // .aby AbuyaSemanticAnalyzer checks expression-level and statement-level assignments
  const abyPureExprAssign = `
function bad_expr_assign() -> Unit !{pure} {
    chwech x: I64 = 10;
    (x = 20);
}
`;
  const rExpr = compileAndRunAbuya(abyPureExprAssign);
  assert.equal(rExpr.ok, false);
  assert.ok(rExpr.semanticDiagnostics.some((d) => d.code === "E_EFFECT_PURE" || d.code === "E_EFFECT_MUT"));
});

test("16. Root Abuya.toml, Abuya.lock, and examples/abuya_independent.aby build and execute cleanly", () => {
  const root = process.cwd();
  const toml = fs.readFileSync(path.join(root, "Abuya.toml"), "utf8");
  const lock = JSON.parse(fs.readFileSync(path.join(root, "Abuya.lock"), "utf8"));
  const src = fs.readFileSync(path.join(root, "examples/abuya_independent.aby"), "utf8");

  const manifest = parseAbuyaToml(toml);
  assert.equal(manifest.package.entry, "examples/abuya_independent.aby");
  assert.equal(verifyAbuyaLockfile(manifest, lock).valid, true);

  const built = buildAbuyaProject(toml, src, lock);
  assert.equal(built.ok, true);
  assert.deepEqual(built.pipeline.execution?.stdout, ["ABUYA v0.1.0 45", "Result: 45"]);
  assert.equal(built.pipeline.execution?.memory.liveHandles, 0);
});

test("17. Mandatory EffectAnnotation on function & block AST declarations supports !{mut}, !{pure}, !{io}, !{net}, and !{sys}", () => {
  const src = `
function net_fetch() -> I64 !{net} {
    dwoko 1;
}
function sys_probe() -> I64 !{sys} {
    dwoko 2;
}
function default_pure() -> I64 {
    dwoko 3;
}
function work() -> I64 !{mut, io} {
    chwech acc: I64 = 10;
    !{mut} {
        acc += 32;
    }
    !{pure} {
        chwech tmp: I64 = acc;
    }
    {
        print(acc);
    }
    dwoko acc;
}
!{net} {
    chwech a: I64 = net_fetch();
}
!{sys} {
    chwech b: I64 = sys_probe();
}
!{mut, io} {
    print(work());
}
`;
  const { tokens, errors: lexErrors } = tokenizeAbuya(src);
  assert.equal(lexErrors.length, 0);
  const { program, errors: parseErrors } = new AbuyaParser(tokens).parseProgram();
  assert.equal(parseErrors.length, 0);

  const fns = program.items.filter((it) => it.kind === "FuncDecl");
  assert.equal(fns.length, 4);
  assert.deepEqual(fns[0].effectAnnotation.tokens, ["!{net}"]);
  assert.equal(fns[0].effectAnnotation.explicit, true);
  assert.deepEqual(fns[1].effectAnnotation.tokens, ["!{sys}"]);
  assert.deepEqual(fns[2].effectAnnotation.tokens, ["!{pure}"]);
  assert.equal(fns[2].effectAnnotation.explicit, false);
  assert.deepEqual(fns[3].effectAnnotation.tokens, ["!{mut}", "!{io}"]);

  const workBlocks = fns[3].body.filter((s) => s.kind === "Block");
  assert.equal(workBlocks.length, 3);
  assert.deepEqual(workBlocks[0].effectAnnotation.tokens, ["!{mut}"]);
  assert.equal(workBlocks[0].effectAnnotation.explicit, true);
  assert.deepEqual(workBlocks[1].effectAnnotation.tokens, ["!{pure}"]);
  assert.equal(workBlocks[2].effectAnnotation.explicit, false);
  assert.deepEqual(workBlocks[2].effectAnnotation.tokens, []);

  const topBlocks = program.items.filter((it) => it.kind === "Stmt" && it.stmt.kind === "Block");
  assert.equal(topBlocks.length, 3);
  if (topBlocks[0].kind === "Stmt" && topBlocks[0].stmt.kind === "Block") {
    assert.deepEqual(topBlocks[0].stmt.effectAnnotation.tokens, ["!{net}"]);
  }
  if (topBlocks[1].kind === "Stmt" && topBlocks[1].stmt.kind === "Block") {
    assert.deepEqual(topBlocks[1].stmt.effectAnnotation.tokens, ["!{sys}"]);
  }
  if (topBlocks[2].kind === "Stmt" && topBlocks[2].stmt.kind === "Block") {
    assert.deepEqual(topBlocks[2].stmt.effectAnnotation.tokens, ["!{mut}", "!{io}"]);
  }

  // Execution passes cleanly
  const run = compileAndRunAbuya(src, { target: "vm", capabilities: ["pure", "mut", "io", "net", "sys"] });
  assert.equal(run.ok, true);
  assert.deepEqual(run.execution?.stdout, ["42", "42"]);

  // !{io} block without !{mut} cannot call work() which requires !{mut, io}
  const ioCallsMut = compileAndRunAbuya(
    `
function work() -> I64 !{mut, io} {
    chwech x: I64 = 1;
    x += 1;
    print(x);
    dwoko x;
}
!{io} {
    print(work());
}
`,
    { target: "vm", capabilities: ["pure", "mut", "io"] },
  );
  assert.equal(ioCallsMut.ok, false);
  assert.ok(ioCallsMut.semanticDiagnostics.some((d) => d.code === "E_EFFECT_CALL"));

  // Mutation inside !{pure} block inside !{mut} function is rejected
  const pureBlockMut = `
function f() -> I64 !{mut} {
    chwech x: I64 = 1;
    !{pure} {
        x = 2;
    }
    dwoko x;
}
`;
  const rPureBlk = compileAndRunAbuya(pureBlockMut);
  assert.equal(rPureBlk.ok, false);
  assert.ok(rPureBlk.semanticDiagnostics.some((d) => d.code === "E_EFFECT_PURE"));

  // Escalating !{mut} block inside !{pure} function is rejected
  const escalateBlock = `
function f() -> I64 !{pure} {
    chwech x: I64 = 1;
    !{mut} {
        x = 2;
    }
    dwoko x;
}
`;
  const rEsc = compileAndRunAbuya(escalateBlock);
  assert.equal(rEsc.ok, false);
  assert.ok(rEsc.semanticDiagnostics.some((d) => d.code === "E_EFFECT_BLOCK"));

  // Legacy .abu AST also populates mandatory effectAnnotation on FuncDef and SeqBlock
  const abuProg = parse(
    tokenize(
      [
        "tich helper(x) !{pure}:",
        "    dok x",
        "chwech !{mut}:",
        "    ket y = 1",
      ].join("\n"),
    ),
  );
  const fnNode = abuProg.body[0];
  const blkNode = abuProg.body[1];
  assert.equal(fnNode.kind, "FuncDef");
  assert.deepEqual(fnNode.effectAnnotation.tokens, ["!{pure}"]);
  assert.equal(blkNode.kind, "SeqBlock");
  assert.deepEqual(blkNode.effectAnnotation.tokens, ["!{mut}"]);
});

