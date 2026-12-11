import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildGitCommitGraph } from "../ide/src/language/gitGraph.js";
import { summarizeTelemetry } from "../ide/src/language/runtimeTelemetry.js";
import { computeAbuyaFoldingRanges } from "../ide/src/language/abuyaTheme.js";
import {
  detectDesktopOs,
  extractAbuyaSymbols,
  findEnclosingSymbol,
  flattenWorkspaceFiles,
} from "../ide/src/language/vscodeHelpers.js";
import { collectProcessTreeMetrics } from "../src/ide/processMonitor.js";
import { compileAndRunAbuya } from "../src/abuya/lang/pkg.js";
import { emitWasmFromMir } from "../src/abuya/lang/codegen.js";
import { lintDholuo } from "../src/abuya/ndik.js";
import {
  BUILTIN_UI_LIBRARY,
  generateAbuyaCodeSnippet,
  generateTailwindHtml,
} from "../ide/src/language/uiuxExport.js";
import {
  DEFAULT_KEYBINDINGS,
  exportKeybindingsToJson,
  findKeybindingConflicts,
  getEffectiveKey,
  importKeybindingsFromJson,
  matchesKeybinding,
  normalizeKeyboardEvent,
} from "../ide/src/language/keybindingManager.js";
import { getGitRemoteUrl } from "../src/ide/ideRoutes.js";
import {
  BUILD_PROGRESS_STAGES,
  RUN_PROGRESS_STAGES,
  clampProgress,
  getExecutionStages,
  getStageForTick,
} from "../ide/src/language/buildProgress.js";

test("Telemetry & Git 1: buildGitCommitGraph constructs lanes and parent edges cleanly", () => {
  const { nodes, laneCount } = buildGitCommitGraph([
    {
      hash: "aaaa1111",
      shortHash: "aaaa111",
      parents: ["bbbb2222", "cccc3333"],
      author: "Otieno",
      date: "2026-12-09",
      message: "Merge feature",
      refs: "HEAD -> main",
    },
    {
      hash: "bbbb2222",
      shortHash: "bbbb222",
      parents: ["dddd4444"],
      author: "Otieno",
      date: "2026-12-08",
      message: "Core fix",
      refs: "",
    },
    {
      hash: "cccc3333",
      shortHash: "cccc333",
      parents: ["dddd4444"],
      author: "Akinyi",
      date: "2026-12-08",
      message: "Feature Yath",
      refs: "feat/yath",
    },
    {
      hash: "dddd4444",
      shortHash: "dddd444",
      parents: [],
      author: "Otieno",
      date: "2026-12-07",
      message: "Initial commit",
      refs: "",
    },
  ]);

  assert.equal(nodes.length, 4);
  assert.ok(laneCount >= 2);
  assert.equal(nodes[0].edges.length, 2);
  assert.notEqual(nodes[1].lane, nodes[2].lane);
});

test("Telemetry & Git 2: summarizeTelemetry aggregates CPU% and RSS MB correctly", () => {
  const empty = summarizeTelemetry([]);
  assert.equal(empty.sampleCount, 0);
  assert.equal(empty.peakCpuPercent, 0);

  const summary = summarizeTelemetry([
    { timestampMs: 1000, elapsedMs: 10, cpuPercent: 12.4, rssBytes: 18 * 1024 * 1024, rssMb: 18, processCount: 1 },
    { timestampMs: 1060, elapsedMs: 70, cpuPercent: 45.6, rssBytes: 24 * 1024 * 1024, rssMb: 24, processCount: 2 },
  ]);
  assert.equal(summary.sampleCount, 2);
  assert.equal(summary.peakCpuPercent, 45.6);
  assert.equal(summary.avgCpuPercent, 29);
  assert.equal(summary.peakRssMb, 24);
  assert.equal(summary.latestRssMb, 24);
  assert.equal(summary.durationMs, 70);
});

test("Telemetry & Git 3: collectProcessTreeMetrics samples current Node process metrics", () => {
  const snap = collectProcessTreeMetrics(process.pid);
  assert.ok(snap !== null);
  assert.ok(snap.rssBytes > 1024 * 1024, "Expected real RSS > 1 MB");
  assert.ok(snap.processCount >= 1);
});

test("Editor 4: computeAbuyaFoldingRanges detects functions, loops, and conditional blocks", () => {
  const lines = [
    "tich soma(n: Namba64) -> Namba64 !{ler} {",
    "    ka n moloyo 0 {",
    "        kinde n moloyo 1 {",
    "            n = n - 1;",
    "        }",
    "    }",
    "    dok n;",
    "}",
  ];
  const fakeModel = {
    getLineCount: () => lines.length,
    getLineContent: (ln: number) => lines[ln - 1] ?? "",
  } as unknown as Parameters<typeof computeAbuyaFoldingRanges>[0];
  const fakeMonaco = {
    languages: {
      FoldingRangeKind: { Comment: 1, Region: 3 },
    },
  } as unknown as Parameters<typeof computeAbuyaFoldingRanges>[1];

  const ranges = computeAbuyaFoldingRanges(fakeModel, fakeMonaco);
  assert.equal(ranges.length, 3);
  assert.deepEqual(
    ranges.map((r) => [r.start, r.end]),
    [
      [3, 5],
      [2, 6],
      [1, 8],
    ],
  );
});

test("VSCode Helpers 5: extractAbuyaSymbols, findEnclosingSymbol, and flattenWorkspaceFiles work accurately", () => {
  const src = [
    "kido Jathuon {",
    "    nying: Weche;",
    "}",
    "chwech giko: Namba64 = 42;",
    "tich soma(n: Namba64) -> Namba64 !{ler} {",
    "    chwech x: Namba64 = n + 1;",
    "    dwoko x;",
    "}",
  ].join("\n");

  const symbols = extractAbuyaSymbols(src);
  assert.equal(symbols.length, 4);
  assert.equal(symbols[0].name, "Jathuon");
  assert.equal(symbols[0].kind, "type");
  assert.equal(symbols[1].name, "giko");
  assert.equal(symbols[1].kind, "variable");
  assert.equal(symbols[2].name, "soma");
  assert.equal(symbols[2].kind, "function");
  assert.equal(symbols[3].name, "x");
  assert.equal(symbols[3].kind, "variable");

  const enc = findEnclosingSymbol(symbols, 7);
  assert.ok(enc !== null);
  assert.equal(enc.name, "soma");

  const flat = flattenWorkspaceFiles([
    {
      name: "examples",
      path: "examples",
      type: "dir",
      children: [
        { name: "acceptance.abu", path: "examples/acceptance.abu", type: "file" },
        { name: "yath_nech.aby", path: "examples/yath_nech.aby", type: "file" },
      ],
    },
    { name: "README.md", path: "README.md", type: "file" },
  ]);
  assert.deepEqual(
    flat.map((f) => f.path),
    ["examples/acceptance.abu", "examples/yath_nech.aby", "README.md"],
  );
});

test("WASM Codegen 6: emitWasmFromMir deduplicates __main__ exports and passes WebAssembly.compile", async () => {
  const source = `
tich helper(x: Namba64) -> Namba64 !{ler} {
    dwoko x + 1;
}

tich __main__() -> Namba64 !{ler} {
    chwech a: Namba64 = helper(41);
    dwoko a;
}
`;
  const compiled = compileAndRunAbuya(source, { target: "wasm", trace: false });
  assert.ok(compiled.mir, "Expected MIR module to be produced");
  const wasm = emitWasmFromMir(compiled.mir);
  const mainExportMatches = wasm.wat.match(/\(export "__main__"\)/g) ?? [];
  assert.equal(mainExportMatches.length, 1, "WAT must export __main__ at most once");

  const mod = await WebAssembly.compile(wasm.bytes);
  const instance = await WebAssembly.instantiate(mod);
  assert.equal(typeof instance.exports.__main__, "function");
});

test("Ndik Linter 7: lintDholuo handles both .abu semicolon rules and pure .aby Dholuo files", () => {
  const badAbu = "ket x = 1;\n";
  const abuReport = lintDholuo(badAbu);
  assert.equal(abuReport.ok, false);
  assert.ok(
    abuReport.findings.some((f) => f.code === "NDK003"),
    "Expected .abu semicolon to trigger NDK003",
  );

  const abyPath = path.resolve(process.cwd(), "examples/abuya_independent.aby");
  const abySrc = fs.readFileSync(abyPath, "utf8");
  const abyReport = lintDholuo(abySrc);
  assert.equal(abyReport.ok, true, `Expected .aby sample to pass Ndik, got: ${JSON.stringify(abyReport.findings)}`);
  assert.equal(abyReport.errors, 0);
});

test("Desktop OS Detection 8: detectDesktopOs detects Windows, macOS, and Linux accurately", () => {
  const win = detectDesktopOs({
    userAgentDataPlatform: "Windows",
    userAgentDataArch: "x64",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
  });
  assert.equal(win.osId, "windows");
  assert.equal(win.osName, "Windows");
  assert.equal(win.arch, "x64");
  assert.equal(win.confidence, "userAgentData");

  const macArm = detectDesktopOs({
    userAgentDataPlatform: "macOS",
    userAgentDataArch: "arm64",
    platform: "MacIntel",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  assert.equal(macArm.osId, "macos");
  assert.equal(macArm.osName, "macOS");
  assert.equal(macArm.arch, "arm64");

  const macIntel = detectDesktopOs({
    platform: "MacIntel",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  assert.equal(macIntel.osId, "macos");
  assert.equal(macIntel.arch, "Universal (arm64 / x64)");

  const linuxArm = detectDesktopOs({
    platform: "Linux aarch64",
    userAgent: "Mozilla/5.0 (X11; Linux aarch64)",
  });
  assert.equal(linuxArm.osId, "linux");
  assert.equal(linuxArm.osName, "Linux");
  assert.equal(linuxArm.arch, "arm64");
  assert.equal(linuxArm.confidence, "userAgent");
});

test("UI/UX Module 9: examples/neno_ui_ux.aby runs end-to-end with WCAG contrast, typography, grids, components, and flows", () => {
  const uiPath = path.resolve(process.cwd(), "examples/neno_ui_ux.aby");
  const uiSrc = fs.readFileSync(uiPath, "utf8");
  const res = compileAndRunAbuya(uiSrc, { target: "vm", trace: false });
  assert.equal(res.execution?.ok, true, `Expected neno_ui_ux.aby to succeed, got: ${res.execution?.error}`);
  const uiux = res.execution?.appPreview?.uiux;
  assert.ok(uiux, "Expected uiux appPreview state to be populated");
  assert.ok(uiux.tokens.length >= 6, "Expected color + spacing/radius/elevation tokens");
  assert.ok(uiux.audits.length >= 3, "Expected WCAG contrast audit entries");
  assert.ok(uiux.audits[0].ratio >= 12, `Expected high dark-mode contrast ratio, got ${uiux.audits[0].ratio}`);
  assert.equal(uiux.audits[0].wcagAAA, true);
  assert.equal(uiux.typographyScale.length, 5);
  assert.equal(uiux.layouts.length, 2);
  assert.equal(uiux.components.length, 3);
  assert.equal(uiux.flows.length, 2);
  assert.equal(uiux.a11yScore, 100);
});

test("UI/UX Module 10: ui_contrast enforces !{neno} capability at semantic/runtime boundary", () => {
  const missingCap = `
tich __main__() -> Namba64 !{ler} {
    ket c: Ratong64 = ui_contrast("#FFFFFF", "#000000");
    dwoko 0;
}
`;
  const res = compileAndRunAbuya(missingCap, { target: "vm", capabilities: ["ler"] });
  assert.equal(res.ok, false, "Expected !{neno} effect violation when missing !{neno}");
});

test("UI/UX Module 11: generateTailwindHtml exports clean HTML5 with semantic tags and Tailwind utility classes", () => {
  assert.ok(BUILTIN_UI_LIBRARY.length >= 7, "Expected at least 7 built-in UI component templates");

  const components = [
    {
      id: "nav_1",
      kind: "navbar" as const,
      label: "Header Navigation",
      variant: "primary" as const,
      title: "Abuya Studio",
      description: "Home · Docs · Yath Bio",
      badge: "v1.0",
      actionText: "Launch",
    },
    {
      id: "hero_1",
      kind: "hero" as const,
      label: "Hero Showcase",
      variant: "accent" as const,
      title: "Dholuo Native Language",
      description: "Native compilation to bytecode, C99, and WASM",
      actionText: "Get Started",
    },
  ];

  const htmlDoc = generateTailwindHtml(null, components, { fullDocument: true, appName: "Abuya App" });
  assert.ok(htmlDoc.includes("<!DOCTYPE html>"), "Expected complete HTML5 document doctype");
  assert.ok(htmlDoc.includes("cdn.tailwindcss.com"), "Expected Tailwind CDN inclusion");
  assert.ok(htmlDoc.includes("<header"), "Expected semantic <header> tag");
  assert.ok(htmlDoc.includes("<section"), "Expected semantic <section> tag");
  assert.ok(htmlDoc.includes("Abuya Studio"), "Expected title to be present in HTML");
  assert.ok(htmlDoc.includes("bg-"), "Expected Tailwind background utilities");

  const abuyaCode = generateAbuyaCodeSnippet(components);
  assert.ok(abuyaCode.includes("tich __main__()"), "Expected Abuya entry point");
  assert.ok(abuyaCode.includes("ui_component(\"nav_1\", \"navbar\""), "Expected ui_component call for nav");
  assert.ok(abuyaCode.includes("!{ler, nyis, neno}"), "Expected !{neno} capability annotation");
});

test("UI/UX Module 12: ui_export_tailwind stdlib produces clean Tailwind snippet directly from pure Dholuo source", () => {
  const src = `
tich __main__() -> Namba64 !{ler, nyis, neno} {
    ui_rangi_kit("#0A0D12", "#E2E8F0", "#2DD4BF");
    ui_component("card1", "hero", "accent", "Hero Title");
    chwech snippet: Wacho = ui_export_tailwind();
    nyis snippet;
    dwoko 0;
}
`;
  const res = compileAndRunAbuya(src, { target: "vm" });
  assert.equal(res.execution?.ok, true, `Expected execution to succeed, got: ${res.execution?.error}`);
  const out = res.execution?.stdout.join("\n") ?? "";
  assert.ok(out.includes("<header class="), "Expected exported HTML snippet to have <header>");
  assert.ok(out.includes("<main class="), "Expected exported HTML snippet to have <main>");
  assert.ok(out.includes("Hero Title"), "Expected component title in exported snippet");
});
test("Keybinding Customizer 13: normalizeKeyboardEvent, matchesKeybinding, and findKeybindingConflicts handle shortcuts cleanly", () => {
  // Standalone modifier press returns null
  assert.equal(normalizeKeyboardEvent({ key: "Control" } as KeyboardEvent), null);
  assert.equal(normalizeKeyboardEvent({ key: "Shift" } as KeyboardEvent), null);

  // Ctrl+S
  const ctrlS = normalizeKeyboardEvent({
    key: "s",
    ctrlKey: true,
    altKey: false,
    shiftKey: false,
    metaKey: false,
  } as KeyboardEvent);
  assert.equal(ctrlS, "Ctrl+S");

  // Shift+Alt+F
  const formatKey = normalizeKeyboardEvent({
    key: "f",
    ctrlKey: false,
    altKey: true,
    shiftKey: true,
    metaKey: false,
  } as KeyboardEvent);
  assert.equal(formatKey, "Alt+Shift+F");

  // Function keys F5 and Shift+F11
  const f5 = normalizeKeyboardEvent({ key: "F5" } as KeyboardEvent);
  assert.equal(f5, "F5");

  const shiftF11 = normalizeKeyboardEvent({
    key: "F11",
    shiftKey: true,
  } as KeyboardEvent);
  assert.equal(shiftF11, "Shift+F11");

  // matchesKeybinding check
  assert.equal(
    matchesKeybinding("Ctrl+S", { key: "s", ctrlKey: true } as KeyboardEvent),
    true,
  );
  assert.equal(
    matchesKeybinding("F5", { key: "F5" } as KeyboardEvent),
    true,
  );
  assert.equal(
    matchesKeybinding("F5", { key: "F6" } as KeyboardEvent),
    false,
  );
  assert.equal(
    matchesKeybinding("Ctrl+K Z", { key: "z", ctrlKey: true } as KeyboardEvent),
    false,
    "Chords should not match single keypresses",
  );

  // Conflict detection
  const testBindings = [
    { ...DEFAULT_KEYBINDINGS[0], customKey: "Ctrl+D" },
    { ...DEFAULT_KEYBINDINGS[1], customKey: "Ctrl+D" },
  ];
  const conflicts = findKeybindingConflicts(testBindings);
  assert.ok(conflicts.has("ctrl+d"), "Expected conflict detected for duplicate shortcut 'Ctrl+D'");
  assert.equal(conflicts.get("ctrl+d")?.length, 2);

  // getEffectiveKey
  assert.equal(getEffectiveKey(testBindings[0]), "Ctrl+D");
  assert.equal(getEffectiveKey(DEFAULT_KEYBINDINGS[0]), "Ctrl+S");
});

test("Keybinding Customizer 14: exportKeybindingsToJson and importKeybindingsFromJson round-trip serialized shortcuts", () => {
  const jsonExport = exportKeybindingsToJson(DEFAULT_KEYBINDINGS);
  assert.ok(typeof jsonExport === "string");
  const parsed = JSON.parse(jsonExport);
  assert.ok(parsed["file.save"]);
  assert.equal(parsed["file.save"].key, "Ctrl+S");
  assert.equal(parsed["debug.run"].key, "F5");

  // Import JSON customizations
  const customPayload = JSON.stringify({
    "file.save": "Ctrl+Alt+S",
    "debug.run": { key: "F6" },
  });

  const { updated, count } = importKeybindingsFromJson(customPayload, DEFAULT_KEYBINDINGS);
  assert.equal(count, 2, "Expected 2 keybindings updated from imported JSON");

  const saveBinding = updated.find((b) => b.id === "file.save");
  assert.ok(saveBinding);
  assert.equal(saveBinding.customKey, "Ctrl+Alt+S");
  assert.equal(getEffectiveKey(saveBinding), "Ctrl+Alt+S");

  const runBinding = updated.find((b) => b.id === "debug.run");
  assert.ok(runBinding);
  assert.equal(runBinding.customKey, "F6");
  assert.equal(getEffectiveKey(runBinding), "F6");
});

test("Git 15: getGitRemoteUrl safely queries origin remote without emitting unhandled errors", () => {
  const rootDir = process.cwd();
  const rootUrl = getGitRemoteUrl(rootDir, "origin");
  assert.equal(typeof rootUrl, "string");

  // Nonexistent remote returns empty string without throwing
  assert.equal(getGitRemoteUrl(rootDir, "nonexistent_remote_xyz"), "");

  // Non-git directory returns empty string
  const fakeDir = path.join(rootDir, "language");
  assert.equal(getGitRemoteUrl(fakeDir, "origin"), "");

  // Deterministic git repo with configured origin remote
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "abuya-git-test-"));
  try {
    execFileSync("git", ["init"], { cwd: tmpRepo, stdio: "pipe" });
    assert.equal(getGitRemoteUrl(tmpRepo, "origin"), "");
    execFileSync("git", ["remote", "add", "origin", "https://github.com/abuya-lang/abuya.git"], {
      cwd: tmpRepo,
      stdio: "pipe",
    });
    assert.equal(getGitRemoteUrl(tmpRepo, "origin"), "https://github.com/abuya-lang/abuya.git");
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test("UI 16: buildProgress tracks Ring (Run) and Ger compilation stages with bounded percentages", () => {
  assert.equal(getExecutionStages("idle").length, 0);
  assert.equal(getExecutionStages("running").length, RUN_PROGRESS_STAGES.length);
  assert.equal(getExecutionStages("building").length, BUILD_PROGRESS_STAGES.length);

  const run0 = getStageForTick("running", 0);
  const runLast = getStageForTick("running", 99);
  assert.ok(run0.percent > 0 && run0.percent < runLast.percent);
  assert.ok(runLast.percent < 100);

  const build0 = getStageForTick("building", 0);
  const build2 = getStageForTick("building", 2);
  assert.ok(build0.percent < build2.percent);
  assert.equal(build2.label, "SSA IR Lowering");

  assert.equal(clampProgress(-15), 0);
  assert.equal(clampProgress(64.6), 65);
  assert.equal(clampProgress(150), 100);
});


