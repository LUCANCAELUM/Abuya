import test from "node:test";
import assert from "node:assert";
import { tokenizeAbuya } from "../src/abuya/lang/lexer.js";
import { AbuyaParser } from "../src/abuya/lang/parser.js";
import { lowerAstToSsa, optimizeAbuyaSsa } from "../src/abuya/lang/ssa.js";
import { renderSsaGraphDot } from "../src/abuya/lang/visualizer.js";

test("21. Copy Propagation eliminates redundant register-to-register moves and DOT export serializes CFG with phi nodes", () => {
  const source = `
tich test_copy_prop(x: Namba64, cond: AdierMiriambo) -> Namba64 !{ler} {
    chwech y: Namba64 = x; // redundant copy
    chwech z: Namba64 = y; // redundant chained copy
    chwech w: Namba64 = z + 1;
    nyiso cond {
        w = w + 10;
    } to {
        w = w + 20;
    }
    dwoko w;
}
`;
  const { tokens } = tokenizeAbuya(source);
  const { program } = new AbuyaParser(tokens).parseProgram();
  const rawSsa = lowerAstToSsa(program);
  const optimizedSsa = optimizeAbuyaSsa(rawSsa);

  assert.ok(
    (optimizedSsa.stats.copyPropagationsEliminated ?? 0) > 0,
    "Copy propagation must eliminate redundant register-to-register moves",
  );

  const dotOutput = renderSsaGraphDot(optimizedSsa);
  assert.ok(dotOutput.includes("digraph AbuyaSSA"));
  assert.ok(dotOutput.includes("test_copy_prop"));
  assert.ok(dotOutput.includes("phi"));
});

test("22. Pure Dholuo vocabulary program execution and compilation", () => {
  const source = `
tich dholuo_test(n: Namba64) -> Namba64 !{ler} {
    ket res: Namba64 = n;
    ka n moloyo 10 {
        res = res + 100;
    } to {
        res = res + 50;
    }
    nyis "Dholuo test result:", res;
    dok res;
}
`;
  const { tokens, errors: lexErrors } = tokenizeAbuya(source);
  assert.strictEqual(lexErrors.length, 0);
  const { program, errors: parseErrors } = new AbuyaParser(tokens).parseProgram();
  if (parseErrors.length > 0) console.log("PARSE ERRORS:", parseErrors);
  assert.strictEqual(parseErrors.length, 0);
  const ssa = lowerAstToSsa(program);
  const opt = optimizeAbuyaSsa(ssa);
  assert.ok(opt.functions.length > 0);
});

test("23. Vocabulary expansion: >= 1000 implemented keywords and operators with authentic status", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const vocabPath = path.resolve("terminology/vocabulary.json");
  const data = JSON.parse(fs.readFileSync(vocabPath, "utf-8"));

  const kwOps = data.entries.filter(
    (e: any) =>
      (e.category === "keyword" || e.category === "operator") &&
      e.implementation_status === "implemented",
  );

  assert.ok(
    kwOps.length >= 1000,
    `Expected >= 1000 implemented keywords/operators, found ${kwOps.length}`,
  );

  const nonAuthentic = kwOps.filter((e: any) => e.validation_status !== "authentic");
  assert.strictEqual(
    nonAuthentic.length,
    0,
    `All keywords and operators must have 'authentic' validation status`,
  );

  // Verify native constructs in phase1_spec_registry are approved/verified
  const constructs = data.phase1_spec_registry?.constructs ?? [];
  assert.ok(constructs.length > 0, "phase1_spec_registry must contain constructs");
  for (const c of constructs) {
    assert.strictEqual(
      c.validation_status,
      "verified",
      `Construct '${c.construct}' must be verified/approved`,
    );
  }
});

test("24. Stdlib methods and C standard library parity: >= 200 methods registered", async () => {
  const { FfiRegistry } = await import("../src/abuya/lang/stdlib_ffi.js");
  const registry = new FfiRegistry(true);
  const allMethods = registry.list();

  assert.ok(
    allMethods.length >= 200,
    `Expected >= 200 stdlib methods registered, found ${allMethods.length}`,
  );

  const modules = new Set(allMethods.map((m) => m.module));
  assert.ok(modules.size >= 15, `Expected >= 15 modules, found ${modules.size}`);

  // Parity checks for standard C library functions
  const requiredCFuncs = [
    "printf",
    "scanf",
    "putchar",
    "getchar",
    "puts",
    "fopen",
    "fclose",
    "fread",
    "fwrite",
    "fseek",
    "ftell",
    "rewind",
    "fflush",
    "feof",
    "ferror",
    "clearerr",
    "remove",
    "rename",
    "sprintf",
    "malloc",
    "calloc",
    "realloc",
    "free",
    "abort",
    "exit",
    "getenv",
    "system",
    "rand",
    "srand",
    "bsearch",
    "qsort",
    "abs",
    "labs",
    "div",
    "atoi",
    "atof",
    "memcpy",
    "memset",
    "memcmp",
    "strlen",
    "strcpy",
    "strcat",
    "strcmp",
    "strncmp",
    "strchr",
    "strrchr",
    "strstr",
    "sin",
    "cos",
    "tan",
    "asin",
    "acos",
    "atan",
    "atan2",
    "exp",
    "log",
    "log10",
    "pow",
    "sqrt",
    "ceil",
    "floor",
    "round",
    "trunc",
    "clock",
    "time",
    "isalnum",
    "isalpha",
    "isdigit",
    "isspace",
    "isupper",
    "islower",
    "tolower",
    "toupper",
    "assert",
  ];

  for (const fn of requiredCFuncs) {
    assert.ok(registry.has(fn), `Missing required C standard library function '${fn}'`);
  }
});

test("25. Pure Dholuo program calling C builtins and stdlib compiles and runs on Register VM", async () => {
  const { compileAndRunAbuya } = await import("../src/abuya/lang/pkg.js");

  const source = `
tich __main__() -> Namba64 !{nyis, ler, piny} {
    nyis_luor("Dholuo formatted: %d\\n", 100);
    ket ptr: Namba64 = lany_piny(128);
    ket bor_wach: Namba64 = kar_wach("Luo language");
    nyis "Luo length:", bor_wach;
    gol_piny(ptr);
    dok bor_wach;
}
`;

  const res = compileAndRunAbuya(source, {
    capabilities: ["nyis", "ler", "lok", "piny", "sawa"],
  });

  assert.strictEqual(res.ok, true, `Pipeline execution failed: ${JSON.stringify(res.semanticDiagnostics)}`);
  assert.ok(res.execution?.stdout.some((line) => line.includes("Dholuo formatted: 100")));
  assert.ok(res.execution?.stdout.some((line) => line.includes("Luo length: 12")));
});

test("26. Pure Dholuo enforcement: English keywords are strictly rejected with E_PURE_DHOLUO", async () => {
  const { tokenizeAbuya } = await import("../src/abuya/lang/lexer.js");

  const englishSources = [
    "function add(a: I64, b: I64) -> I64 { return a + b; }",
    "let x: I64 = 10;",
    "if x > 0 { print(x); } else { print(0); }",
    "while true { break; }",
    "import core.io as io;",
  ];

  for (const src of englishSources) {
    const { errors } = tokenizeAbuya(src);
    assert.ok(
      errors.length > 0,
      `Source '${src}' should fail pure Dholuo lexical check`,
    );
    assert.ok(
      errors.some((e) => e.code === "E_PURE_DHOLUO"),
      `Expected E_PURE_DHOLUO error for '${src}', got: ${JSON.stringify(errors)}`,
    );
  }
});

test("27. Pure Dholuo native type annotations and effects compile cleanly", async () => {
  const { compileAndRunAbuya } = await import("../src/abuya/lang/pkg.js");

  const source = `
tich __main__() -> Namba64 !{ler, nyis} {
    ket num: Namba64 = 42;
    ket msg: Wach = "Dholuo is authentic";
    ket is_valid: AdierMiriambo = adier;
    nyis msg, num, is_valid;
    dok num;
}
`;

  const res = compileAndRunAbuya(source, {
    capabilities: ["ler", "nyis", "lok", "piny", "sawa"],
  });

  assert.strictEqual(res.ok, true, `Pure Dholuo compilation failed: ${JSON.stringify(res.semanticDiagnostics)}`);
  assert.ok(res.execution?.stdout.some((line) => line.includes("Dholuo is authentic 42 adiera")));
});

test("28. Multi-Domain capabilities: Mobile UI, sensors, HTTP, DB, and AI execute cleanly", async () => {
  const { compileAndRunAbuya } = await import("../src/abuya/lang/pkg.js");

  const source = `
tich __main__() -> Namba64 !{ler, nyis, neno, sim, mbui, kanyo, rieko} {
    neno_skirin("Abuya Mobile Hub", "otieno");
    neno_wach("Ber, Joma Abuya!");
    neno_kad("System Check", "100% Pure Dholuo runtime");
    neno_pimo("Teko", 95);
    
    sim_nyis_ot("Giko Tich", "App ochako maber");
    ket bat: Namba64 = sim_betri();
    
    kanyo_ket("mwandu", "user_1", "LuoDev");
    ket dbVal: Yiero = kanyo_yud("mwandu", "user_1");
    
    mbui_yo("GET", "/api/status", "online");
    
    ket simScore: Ratong64 = rieko_machiegni([1, 2, 3], [1, 2, 3]);
    
    nyis "Sim score:", simScore, "Battery:", bat;
    dok bat;
}
`;

  const res = compileAndRunAbuya(source, {
    capabilities: ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko"],
  });

  assert.strictEqual(res.ok, true, `Multi-domain pipeline failed: ${JSON.stringify(res.semanticDiagnostics)}`);
  assert.ok(res.execution?.stdout.some((line) => line.includes("Battery: 87")));
  assert.ok(res.execution?.appPreview.screens.length === 1);
  assert.ok(res.execution?.appPreview.mobileEvents.length >= 2);
  assert.strictEqual(res.execution?.appPreview.dbTables["mwandu"]?.["user_1"], "LuoDev");
  assert.ok(res.execution?.appPreview.httpRoutes.length === 1);
  assert.ok(res.execution?.appPreview.aiOutputs.length === 1);
});

test("29. keyword_map.json maps English placeholders to Dholuo and errorParser enriches diagnostics", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");

  // Verify keyword_map.json exists at root and in ide
  const rootMapPath = path.resolve("language/keyword_map.json");
  const ideMapPath = path.resolve("ide/src/language/keyword_map.json");
  assert.ok(fs.existsSync(rootMapPath), "Root language/keyword_map.json must exist");
  assert.ok(fs.existsSync(ideMapPath), "IDE ide/src/language/keyword_map.json must exist");

  const mapData = JSON.parse(fs.readFileSync(rootMapPath, "utf-8"));
  assert.ok(mapData.ui.commands["abuya.run"].title.includes("Ring"));
  assert.ok(mapData.ui.commands["abuya.build"].title.includes("Ger"));
  assert.ok(mapData.ui.notifications["saved_file"].includes("Okan"));
  assert.strictEqual(mapData.diagnostics.keywords["let"], "ket");
  assert.strictEqual(mapData.diagnostics.keywords["function"], "tich");
  assert.strictEqual(mapData.diagnostics.keywords["return"], "dwoko");

  // Test errorParser with simulated compiler stderr
  const { parseCompilerStderr, tUi, getCommandTranslation, getDholuoKeyword } = await import(
    "../ide/src/language/errorParser.js"
  );

  const sampleStderr = `examples/sample.aby:14:5 [E_PURE_DHOLUO] English vocabulary 'let' is strictly forbidden in pure Dholuo Abuya. Use Dholuo keyword 'ket' instead.\n  = hint: Replace 'let' with 'ket'`;
  const diags = parseCompilerStderr(sampleStderr);
  assert.strictEqual(diags.length, 1);
  const diag = diags[0];
  assert.strictEqual(diag.code, "E_PURE_DHOLUO");
  assert.strictEqual(diag.dholuoSeverity, "Ketho");
  assert.strictEqual(diag.dholuoTitle, "Chik mar Dholuo Lilo");
  assert.ok(diag.dholuoMessage.includes("Wach 'let' ok oyie e chik Abuya"));
  assert.ok(diag.dholuoMessage.includes("'ket'"));

  // Test tUi interpolation
  const notice = tUi("saved_file", { path: "main.aby" });
  assert.strictEqual(notice, "Okan main.aby maber");

  const importedNotice = tUi("imported_multiple", { count: 3, target: "examples" });
  assert.strictEqual(importedNotice, "Okel fayil 3 e examples");

  // Test getCommandTranslation
  const cmd = getCommandTranslation("file.save", "Save File", "File");
  assert.strictEqual(cmd.title, "Kano Fayil ma Tiyo (Save File)");
  assert.strictEqual(cmd.category, "Fayil");
  assert.strictEqual(getDholuoKeyword("function"), "tich");
});

test("30. Pipeline Inspector AST Export Utility produces valid downloadable JSON and SVG artifacts", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { visualizeAbuyaAst, renderAstTreeJson, exportAstVisualizationFile } = await import(
    "../src/abuya/lang/ast_visualizer.js"
  );
  const { buildAstDownloadArtifact } = await import("../ide/src/utils/astExport.js");

  const dholuoProgram = `
tich chan_namba(limit: Namba64) -> Namba64 !{ler, lok} {
    ket i: Namba64 = 0;
    kinde i < limit {
        i = i + 1;
        ka i == 2 { dhi_nyime; }
        ka i == 5 { wuok; }
    }
    dwoko i;
}
`;
  const vis = visualizeAbuyaAst(dholuoProgram, { mode: "aby", title: "Chan AST" });
  assert.strictEqual(vis.ok, true);
  assert.ok(vis.tree);
  assert.ok(vis.json.includes('"schema": "abuya.ast.v1"'));
  assert.ok(vis.svg.includes("<svg") && vis.svg.includes("chan_namba"));

  const jsonArtifact = buildAstDownloadArtifact(vis, "json", "examples/chan_namba.aby");
  assert.strictEqual(jsonArtifact.filename, "examples_chan_namba-ast.json".replace("examples_", "examples-"));
  assert.strictEqual(jsonArtifact.mimeType, "application/json;charset=utf-8");
  const parsedJson = JSON.parse(jsonArtifact.content);
  assert.strictEqual(parsedJson.schema, "abuya.ast.v1");
  assert.strictEqual(parsedJson.languageMode, "aby");
  assert.ok(parsedJson.stats.totalNodes >= 5);
  assert.strictEqual(parsedJson.root.kind, "ProgramAst");

  const svgArtifact = buildAstDownloadArtifact(vis, "svg", "examples/chan_namba.aby");
  assert.strictEqual(svgArtifact.filename, "examples-chan_namba-ast.svg");
  assert.strictEqual(svgArtifact.mimeType, "image/svg+xml;charset=utf-8");
  assert.ok(svgArtifact.content.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(svgArtifact.content.includes("<svg") && svgArtifact.content.includes("</svg>"));

  assert.ok(renderAstTreeJson(vis.tree, { pretty: false }).includes('"ProgramAst"'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "abuya-ast-export-"));
  try {
    const outJson = exportAstVisualizationFile(dholuoProgram, path.join(tmpDir, "ast.json"), "json");
    const outSvg = exportAstVisualizationFile(dholuoProgram, path.join(tmpDir, "ast.svg"), "svg");
    assert.ok(fs.existsSync(outJson.path) && outJson.bytesWritten > 0);
    assert.ok(fs.existsSync(outSvg.path) && outSvg.bytesWritten > 0);
    assert.strictEqual(JSON.parse(fs.readFileSync(outJson.path, "utf8")).schema, "abuya.ast.v1");
    assert.ok(fs.readFileSync(outSvg.path, "utf8").includes("<svg"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("31. Editor syntax highlighter classifies Dholuo keywords, Namba64 & compound types, operators, ownership sigils, and effects", async () => {
  const {
    abuyaMonarchLanguage,
    ABUYA_KEYWORDS,
    ABUYA_TYPES,
    ABUYA_WORD_OPERATORS,
    tokenizeAbuyaForHighlight,
  } = await import("../ide/src/language/abuyaMonarch.js");

  assert.ok(ABUYA_KEYWORDS.includes("tich") && ABUYA_KEYWORDS.includes("chwech") && ABUYA_KEYWORDS.includes("dwoko"));
  assert.ok(ABUYA_TYPES.includes("Namba64") && ABUYA_TYPES.includes("Wach") && ABUYA_TYPES.includes("Duoko"));
  assert.ok(ABUYA_WORD_OPERATORS.includes("moloyo") && ABUYA_WORD_OPERATORS.includes("kod"));
  assert.ok(Array.isArray(abuyaMonarchLanguage.tokenizer.root));

  const sample = `
// Dholuo comment
# Legacy comment
tich chano(^xs: KanoGik<Namba64>, &!out: Wach) -> Duoko<Namba64, Wach> !{ler, lok, nyis} {
    ket i: Namba64 = 10_000;
    chwech total: Ratong64 = 3.5;
    ka i moloyo 0 kod adiera {
        i += 1;
        nyis("Ber!");
    }
    let bad = 1;
    dwoko Yie(i |> kwan);
}
`;

  const tokens = tokenizeAbuyaForHighlight(sample);
  const byText = (txt: string) => tokens.find((t) => t.text === txt);

  assert.strictEqual(byText("// Dholuo comment")?.category, "comment");
  assert.strictEqual(byText("# Legacy comment")?.category, "comment");
  assert.strictEqual(byText("tich")?.category, "keyword");
  assert.strictEqual(byText("chwech")?.category, "keyword");
  assert.strictEqual(byText("ket")?.category, "keyword");
  assert.strictEqual(byText("ka")?.category, "keyword");
  assert.strictEqual(byText("dwoko")?.category, "keyword");
  assert.strictEqual(byText("Namba64")?.category, "type");
  assert.strictEqual(byText("KanoGik")?.category, "type");
  assert.strictEqual(byText("Wach")?.category, "type");
  assert.strictEqual(byText("Duoko")?.category, "type");
  assert.strictEqual(byText("Ratong64")?.category, "type");
  assert.strictEqual(byText("^")?.category, "ownership");
  assert.strictEqual(byText("&!")?.category, "ownership");
  assert.strictEqual(byText("!{ler, lok, nyis}")?.category, "effect");
  assert.strictEqual(byText("moloyo")?.category, "word-operator");
  assert.strictEqual(byText("kod")?.category, "word-operator");
  assert.strictEqual(byText("->")?.category, "operator");
  assert.strictEqual(byText("+=")?.category, "operator");
  assert.strictEqual(byText("|>")?.category, "operator");
  assert.strictEqual(byText("10_000")?.category, "number");
  assert.strictEqual(byText("3.5")?.category, "number");
  assert.strictEqual(byText('"Ber!"')?.category, "string");
  assert.strictEqual(byText("Yie")?.category, "constructor");
  assert.strictEqual(byText("adiera")?.category, "literal");
  assert.strictEqual(byText("let")?.category, "forbidden-english");
});

test("32. Runtime variable inspector tracks active nested scopes, memory allocations, and variable value transitions", async () => {
  const { compileAndRunAbuya } = await import("../src/abuya/lang/pkg.js");
  const {
    findPeakActiveStepIndex,
    diffScopeVariables,
    filterAllocations,
    filterScopeVariables,
  } = await import("../ide/src/utils/runtimeInspectorHelpers.js");

  const program = `
tich medo_kwan(n: Namba64, delta: Namba64) -> Namba64 !{ler, lok} {
    chwech acc: Namba64 = n + delta;
    acc = acc + 5;
    dwoko acc;
}

tich __main__() -> Namba64 !{ler, lok, nyis} {
    ket n: Namba64 = 10;
    chwech label: Wach = "Abuya";
    chwech out: Namba64 = medo_kwan(n, 7);
    nyis label, out;
    dwoko out;
}
`;

  const res = compileAndRunAbuya(program, { target: "vm", trace: true, maxSnapshots: 500 });
  assert.strictEqual(res.ok, true);
  assert.ok(res.runtimeTrace);
  assert.strictEqual(res.runtimeTrace.mode, "vm");
  const snaps = res.runtimeTrace.snapshots;
  assert.ok(snaps.length > 5);

  // Verify nested call frame snapshot captures both outer __main__ (depth 0) and inner medo_kwan (depth 1) with same-named 'n'
  const nestedSnap = snaps.find(
    (s) =>
      s.scopes.length >= 2 &&
      s.scopes[0].fnName === "__main__" &&
      s.scopes[1].fnName === "medo_kwan" &&
      s.scopes[1].variables.some((v) => v.name === "acc"),
  );
  assert.ok(nestedSnap, "Expected nested call frame with __main__ and medo_kwan");
  const outerN = nestedSnap.scopes[0].variables.find((v) => v.name === "n");
  const innerAcc = nestedSnap.scopes[1].variables.find((v) => v.name === "acc");
  assert.strictEqual(outerN?.value, "10");
  assert.ok(innerAcc && (innerAcc.value === "17" || innerAcc.value === "22"));

  // Verify live and dropped memory allocations are tracked deterministically
  assert.ok(nestedSnap.allocations.some((a) => !a.dropped && a.bindingName === "label"));
  assert.ok(nestedSnap.memory.liveHandles >= 2 && nestedSnap.memory.liveBytes > 0);
  const finalSnap = snaps[snaps.length - 1];
  assert.ok(finalSnap.allocations.some((a) => a.dropped));
  assert.ok(res.execution?.memory.peakBytes && res.execution.memory.peakBytes > 0);

  // Verify IDE runtime inspector helpers
  const peakIdx = findPeakActiveStepIndex(snaps);
  assert.ok(peakIdx >= 0 && peakIdx < snaps.length);
  assert.ok(snaps[peakIdx].scopes.some((sc) => sc.variables.length > 0));

  const diffKeys = peakIdx > 0 ? diffScopeVariables(snaps[peakIdx], snaps[peakIdx - 1]) : new Set<string>();
  assert.ok(diffKeys instanceof Set);

  const liveOnly = filterAllocations(finalSnap.allocations, "live", "");
  const droppedOnly = filterAllocations(finalSnap.allocations, "dropped", "");
  const labelFiltered = filterAllocations(nestedSnap.allocations, "all", "label");
  assert.ok(liveOnly.every((a) => !a.dropped));
  assert.ok(droppedOnly.length > 0 && droppedOnly.every((a) => a.dropped));
  assert.ok(labelFiltered.some((a) => a.bindingName === "label"));

  const scopeFiltered = filterScopeVariables(nestedSnap.scopes[0].variables, "label");
  assert.strictEqual(scopeFiltered.length, 1);
  assert.strictEqual(scopeFiltered[0].name, "label");
});

test("33. Step-by-step execution controls, breakpoints, and stack/heap memory graph layout", async () => {
  const { compileAndRunAbuya } = await import("../src/abuya/lang/pkg.js");
  const {
    computeStepIntoIndex,
    computeStepOverIndex,
    computeStepOutIndex,
    computeContinueIndex,
    buildMemoryGraphLayout,
  } = await import("../ide/src/utils/runtimeInspectorHelpers.js");

  const program = `
tich medo_ler(v: Namba64) -> Namba64 !{ler, lok} {
    chwech ranyisi: Namba64 = v * 2;
    chwech wach_kwan: Wach = "Kwan";
    dwoko ranyisi + 1;
}

tich __main__() -> Namba64 !{ler, lok, nyis} {
    chwech n_kwongo: Namba64 = 12;
    chwech ngima: Wach = "Dholuo";
    chwech duoko_kwan: Namba64 = medo_ler(n_kwongo);
    nyis ngima, duoko_kwan;
    dwoko duoko_kwan;
}
`;

  const res = compileAndRunAbuya(program, { target: "vm", trace: true, maxSnapshots: 500 });
  assert.strictEqual(res.ok, true, JSON.stringify(res.lexErrors ?? res.parseErrors ?? res.semanticDiagnostics));
  assert.ok(res.runtimeTrace);
  const snaps = res.runtimeTrace.snapshots;

  // Locate the snapshot on line 11 inside __main__ right when invoking medo_ler
  const callSiteLine = 11;
  const callIdx = snaps.findIndex(
    (s) => s.fnName === "__main__" && s.line === callSiteLine && s.op.op === "CALL",
  );
  assert.ok(callIdx >= 0, "Expected CALL snapshot in __main__");

  // Step Into from the CALL site should descend into medo_ler (deeper scope stack)
  const intoIdx = computeStepIntoIndex(snaps, callIdx);
  assert.ok(intoIdx > callIdx);
  assert.ok(
    snaps[intoIdx].scopes.length > snaps[callIdx].scopes.length ||
      snaps[intoIdx].fnName === "medo_ler",
    "Step Into should enter callee frame",
  );

  // Step Over from CALL site without breakpoints should land back in __main__ at depth <= caller depth
  const callerDepth = snaps[callIdx].scopes.length;
  const overIdx = computeStepOverIndex(snaps, callIdx, []);
  assert.ok(overIdx > callIdx);
  assert.ok(snaps[overIdx].scopes.length <= callerDepth);
  assert.strictEqual(snaps[overIdx].fnName, "__main__");

  // Step Over WITH a breakpoint inside medo_ler (line 4: chwech wach_kwan) stops early at breakpoint
  const overWithBpIdx = computeStepOverIndex(snaps, callIdx, [4]);
  assert.strictEqual(snaps[overWithBpIdx].line, 4);
  assert.strictEqual(snaps[overWithBpIdx].fnName, "medo_ler");

  // Step Out from inside medo_ler returns to __main__
  const insideIdx = snaps.findIndex((s) => s.fnName === "medo_ler" && s.scopes.length >= 2);
  assert.ok(insideIdx >= 0);
  const outIdx = computeStepOutIndex(snaps, insideIdx, []);
  assert.ok(outIdx > insideIdx);
  assert.ok(snaps[outIdx].scopes.length < snaps[insideIdx].scopes.length);

  // Continue from index 0 stops on the specified breakpoint line
  const contIdx = computeContinueIndex(snaps, 0, [12]);
  assert.strictEqual(snaps[contIdx].line, 12);

  // Stack & Heap visual allocation graph layout links active bindings to heap handle blocks
  const graphSnapIdx = snaps.findIndex(
    (s) =>
      s.scopes.length >= 2 &&
      s.allocations.some((a) => !a.dropped) &&
      s.scopes.some((f) => f.variables.some((v) => v.handleId !== undefined)),
  );
  assert.ok(graphSnapIdx >= 0, "Expected nested snapshot with live heap allocations");
  const layout = buildMemoryGraphLayout(snaps[graphSnapIdx]);
  assert.ok(layout.stackFrames.length >= 2);
  assert.ok(layout.heapBlocks.length >= 1);
  assert.ok(layout.edges.length >= 1, "Expected stack-to-heap ownership edges");
  assert.ok(layout.peakBytes >= layout.liveBytes && layout.liveBytes > 0);
  assert.ok(layout.utilizationPct > 0 && layout.utilizationPct <= 100);
});

test("34. Memory graph transition diffs and Runtime Inspector JSON export utility", async () => {
  const { compileAndRunAbuya } = await import("../src/abuya/lang/pkg.js");
  const { computeMemoryGraphDiff } = await import("../ide/src/utils/runtimeInspectorHelpers.js");
  const { buildRuntimeTraceDownloadArtifact, buildRuntimeExportBundle } = await import(
    "../ide/src/utils/runtimeExport.js"
  );

  const program = `
tich lony(n: Namba64) -> Namba64 !{ler, lok} {
    ket v: Namba64 = n + 3;
    v = v + 2;
    chwech s: Wach = "Ber";
    dwoko v;
}

tich __main__() -> Namba64 !{ler, lok, nyis} {
    chwech title: Wach = "AbuyaTrace";
    chwech out: Namba64 = lony(10);
    nyis title, out;
    dwoko out;
}
`;

  const res = compileAndRunAbuya(program, { target: "vm", trace: true, maxSnapshots: 500 });
  assert.strictEqual(res.ok, true, JSON.stringify(res.lexErrors ?? res.parseErrors ?? res.semanticDiagnostics));
  assert.ok(res.runtimeTrace);
  const snaps = res.runtimeTrace.snapshots;
  assert.ok(snaps.length > 5);

  // Verify step-to-step transition diff detects frame push, slot change, allocation, and drop events
  let sawEnteredFrame = false;
  let sawChangedSlot = false;
  let sawNewAlloc = false;
  let sawNewDrop = false;

  for (let i = 1; i < snaps.length; i++) {
    const diff = computeMemoryGraphDiff(snaps[i], snaps[i - 1]);
    if (diff.enteredFrameIds.size > 0) sawEnteredFrame = true;
    if (diff.changedSlotIds.size > 0) sawChangedSlot = true;
    if (diff.newlyAllocatedHandles.size > 0) sawNewAlloc = true;
    if (diff.newlyDroppedHandles.size > 0) sawNewDrop = true;
  }

  assert.strictEqual(sawEnteredFrame, true, "Expected enteredFrameIds across callee invocation");
  assert.strictEqual(sawChangedSlot, true, "Expected changedSlotIds when bindings initialize/mutate");
  assert.strictEqual(sawNewAlloc, true, "Expected newlyAllocatedHandles on Wach allocation");
  assert.strictEqual(sawNewDrop, true, "Expected newlyDroppedHandles when region cleanup drops allocations");

  // Verify Runtime Inspector JSON export artifact contains both full trace and stack/heap memory graph timeline
  const activeStepIdx = snaps.findIndex((s) => s.scopes.length >= 2);
  assert.ok(activeStepIdx >= 0);

  const bundle = buildRuntimeExportBundle(res.runtimeTrace, {
    fileName: "examples/abuya_independent.aby",
    activeStepIndex: activeStepIdx,
    breakpoints: [9, 4],
  });
  assert.strictEqual(bundle.schema, "abuya.runtime-trace.v1");
  assert.strictEqual(bundle.sourceName, "examples/abuya_independent.aby");
  assert.deepStrictEqual(bundle.breakpoints, [4, 9]);
  assert.strictEqual(bundle.activeStepIndex, activeStepIdx);
  assert.ok(bundle.activeMemoryGraph);
  assert.ok(bundle.activeMemoryGraph.layout.stackFrames.length >= 2);
  assert.strictEqual(bundle.memoryHeapTimeline.length, snaps.length);
  assert.strictEqual(bundle.executionTrace.snapshots.length, snaps.length);

  const artifact = buildRuntimeTraceDownloadArtifact(res.runtimeTrace, {
    fileName: "examples/abuya_independent.aby",
    activeStepIndex: activeStepIdx,
    breakpoints: [4],
  });
  assert.strictEqual(artifact.format, "json");
  assert.strictEqual(artifact.filename, "abuya_independent-runtime-trace.json");
  assert.strictEqual(artifact.mimeType, "application/json;charset=utf-8");
  assert.ok(artifact.byteLength > 200);
  const parsed = JSON.parse(artifact.content);
  assert.strictEqual(parsed.schema, "abuya.runtime-trace.v1");
  assert.ok(Array.isArray(parsed.memoryHeapTimeline));
  assert.ok(Array.isArray(parsed.executionTrace.snapshots));
});

test("35. Lolwe-Dusk theme variant specifically highlights Dholuo keywords with tailored color palette", async () => {
  const { ABUYA_LOLWE_DUSK_THEME, ABUYA_VICTORIA_DUSK_THEME } = await import(
    "../ide/src/language/abuyaTheme.js"
  );
  const {
    ABUYA_DHOLUO_FN_KEYWORDS,
    ABUYA_DHOLUO_YIELD_KEYWORDS,
    ABUYA_DHOLUO_CONTROL_KEYWORDS,
    ABUYA_DHOLUO_BINDING_KEYWORDS,
    ABUYA_DHOLUO_STRUCTURE_KEYWORDS,
  } = await import("../ide/src/language/abuyaMonarch.js");

  // Validate theme definition and colors
  assert.strictEqual(ABUYA_LOLWE_DUSK_THEME.colors["editor.background"], "#090E17");
  assert.strictEqual(ABUYA_LOLWE_DUSK_THEME.colors["editorCursor.foreground"], "#38BDF8");
  assert.strictEqual(ABUYA_VICTORIA_DUSK_THEME, ABUYA_LOLWE_DUSK_THEME);

  // Validate custom rules for Dholuo keywords
  const rules = ABUYA_LOLWE_DUSK_THEME.rules;
  const findRule = (token: string) => rules.find((r) => r.token === token);

  const fnRule = findRule("keyword.dholuo.function");
  assert.ok(fnRule, "Expected keyword.dholuo.function rule");
  assert.strictEqual(fnRule.foreground, "F43F5E", "Functions (tich, dok) must be Sunset Coral");

  const yieldRule = findRule("keyword.dholuo.yield");
  assert.ok(yieldRule, "Expected keyword.dholuo.yield rule");
  assert.strictEqual(yieldRule.foreground, "F59E0B", "Yield (miyo, chiw) must be Radiant Sunset Gold");

  const ctrlRule = findRule("keyword.dholuo.control");
  assert.ok(ctrlRule, "Expected keyword.dholuo.control rule");
  assert.strictEqual(ctrlRule.foreground, "C084FC", "Control flow (ka, to) must be Twilight Amethyst");

  const bindRule = findRule("keyword.dholuo.binding");
  assert.ok(bindRule, "Expected keyword.dholuo.binding rule");
  assert.strictEqual(bindRule.foreground, "2DD4BF", "Bindings (ket, chik) must be Lake Turquoise");

  const structRule = findRule("keyword.dholuo.structure");
  assert.ok(structRule, "Expected keyword.dholuo.structure rule");
  assert.strictEqual(structRule.foreground, "38BDF8", "Structures (kido, chik_tich) must be Luminous Sky Blue");

  // Validate keyword categories
  assert.ok(ABUYA_DHOLUO_FN_KEYWORDS.includes("tich"));
  assert.ok(ABUYA_DHOLUO_FN_KEYWORDS.includes("dok"));
  assert.ok(ABUYA_DHOLUO_FN_KEYWORDS.includes("dwoko"));

  assert.ok(ABUYA_DHOLUO_YIELD_KEYWORDS.includes("miyo"));
  assert.ok(ABUYA_DHOLUO_YIELD_KEYWORDS.includes("chiw"));

  assert.ok(ABUYA_DHOLUO_CONTROL_KEYWORDS.includes("ka"));
  assert.ok(ABUYA_DHOLUO_CONTROL_KEYWORDS.includes("to"));
  assert.ok(ABUYA_DHOLUO_CONTROL_KEYWORDS.includes("kinde"));

  assert.ok(ABUYA_DHOLUO_BINDING_KEYWORDS.includes("ket"));
  assert.ok(ABUYA_DHOLUO_BINDING_KEYWORDS.includes("chik"));
  assert.ok(ABUYA_DHOLUO_BINDING_KEYWORDS.includes("chwech"));

  assert.ok(ABUYA_DHOLUO_STRUCTURE_KEYWORDS.includes("kido"));
  assert.ok(ABUYA_DHOLUO_STRUCTURE_KEYWORDS.includes("chik_tich"));
});

test("36. Puonjruok documentation items cover Dholuo syntax, types, capabilities, stdlib, and code snippets", async () => {
  const { PUONJRUOK_DOCUMENTATION_ITEMS } = await import(
    "../ide/src/components/Puonjruok.js"
  );
  const { tokenizeAbuya } = await import("../src/abuya/lang/lexer.js");

  assert.ok(PUONJRUOK_DOCUMENTATION_ITEMS.length >= 15, "Expected comprehensive documentation catalog");

  // Verify critical topics are present
  const requiredTopics = ["tich", "dok_dwoko", "miyo_chiw", "ket_chik_chwech", "ka_to", "thuolo_ler", "kido_struct", "stdlib_c_ffi", "stdlib_yath_bio"];
  for (const topic of requiredTopics) {
    const doc = PUONJRUOK_DOCUMENTATION_ITEMS.find((d) => d.id === topic);
    assert.ok(doc, `Expected documentation topic ${topic}`);
    assert.ok(doc.grammar.length > 5);
    assert.ok(doc.codeSnippet.length > 15);
    assert.ok(doc.rules.length >= 1);
  }

  // Verify all snippet examples tokenize cleanly with pure Dholuo tokens
  for (const doc of PUONJRUOK_DOCUMENTATION_ITEMS) {
    const { tokens, errors } = tokenizeAbuya(doc.codeSnippet);
    assert.strictEqual(
      errors.length,
      0,
      `Snippet for ${doc.id} must tokenize without errors: ${errors.map((e) => e.message).join(", ")}`,
    );
    assert.ok(tokens.length > 0, `Snippet for ${doc.id} must produce tokens`);
  }
});

test("37. Incremental compilation caching speeds up multi-file Abuya project rebuilds", async () => {
  const { buildIncrementalAbuyaProject, clearIncrementalCompilationCache } = await import(
    "../src/abuya/lang/pkg.js"
  );
  clearIncrementalCompilationCache();

  const manifestToml = `
[package]
name = "cached-project"
version = "0.1.0"
edition = "2026"
entry = "src/main.aby"
targets = ["bytecode", "wasm"]

[capabilities]
allowed = ["ler", "nyis"]
`;

  const files = {
    "src/main.aby": `
tich __main__() -> Namba64 !{ler, nyis} {
    ket x: Namba64 = 100;
    nyis "Main cached run:", x;
    dok x;
}
`,
    "src/utils.aby": `
tich helper() -> Namba64 !{ler} {
    dok 42;
}
`,
  };

  // First build (cold cache)
  const build1 = buildIncrementalAbuyaProject(files, "src/main.aby", manifestToml);
  assert.strictEqual(build1.ok, true);
  assert.strictEqual(build1.fromCache, false);

  // Second build with identical files (hot cache)
  const build2 = buildIncrementalAbuyaProject(files, "src/main.aby", manifestToml);
  assert.strictEqual(build2.ok, true);
  assert.strictEqual(build2.fromCache, true, "Second identical build must hit incremental compilation cache");

  // Third build with modified file (cache invalidation)
  const modifiedFiles = {
    ...files,
    "src/utils.aby": `
tich helper() -> Namba64 !{ler} {
    dok 99;
}
`,
  };
  const build3 = buildIncrementalAbuyaProject(modifiedFiles, "src/main.aby", manifestToml);
  assert.strictEqual(build3.ok, true);
  assert.strictEqual(build3.fromCache, false, "Modified files must invalidate incremental compilation cache");
});


