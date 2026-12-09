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

