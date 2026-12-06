import fs from "node:fs";
import path from "node:path";
import express from "express";
import { debugSource } from "./abuya/debugger.js";
import { runSource } from "./abuya/interpreter.js";
import { VOCAB_PATH } from "./abuya/lexer.js";
import { runTestSuite } from "./abuya/testing.js";

const ROOT = process.cwd();
const EXAMPLES_DIR = path.join(ROOT, "examples");
const PORT = 3000;

function loadExamples(): { main: Record<string, string>; tests: Record<string, string> } {
  const main: Record<string, string> = {};
  const tests: Record<string, string> = {};
  try {
    const files = fs
      .readdirSync(EXAMPLES_DIR)
      .filter((f) => f.endsWith(".abu") && !f.endsWith(".test.abu"))
      .sort();
    for (const file of files) {
      main[file] = fs.readFileSync(path.join(EXAMPLES_DIR, file), "utf-8");
      const testPath = path.join(EXAMPLES_DIR, file.slice(0, -4) + ".test.abu");
      if (fs.existsSync(testPath)) {
        tests[file] = fs.readFileSync(testPath, "utf-8");
      }
    }
  } catch {
    // examples directory missing or empty
  }
  return { main, tests };
}

interface SyntaxGuideSection {
  id: string;
  title: string;
  dholuoKeywords: string;
  summary: string;
  code: string;
  target: "main" | "tests";
}

const SYNTAX_GUIDES: SyntaxGuideSection[] = [
  {
    id: "vars",
    title: "Variables & Constants",
    dholuoKeywords: "ket · chik",
    summary: "Use ket (put/place) for mutable bindings and chik (fixed law) for constants that cannot be reassigned.",
    code: "ket higa = 20\nhiga = 21\nchik PI = 3.14159\nnyis higa, PI",
    target: "main",
  },
  {
    id: "cond",
    title: "Conditionals & Boolean Logic",
    dholuoKeywords: "ka · to · kod · kata · ok · moloyo · adier · miriambo",
    summary: "Conditions require explicit booleans (adier or miriambo). Combine checks with kod (and), kata (or), ok (not), and moloyo (>).",
    code: "ket score = 85\nka score moloyo 80 kod ok miriambo:\n    nyis \"Distinction\"\nto:\n    nyis \"Keep going\"",
    target: "main",
  },
  {
    id: "loops",
    title: "Loops & Iteration",
    dholuoKeywords: "kinde · kendo ... sa · kuom ... e · wuok · dhi_nyime",
    summary: "Abuya supports condition loops (kinde), fixed-count loops (kendo N sa:), and collection iteration (kuom item e items:), with wuok (break) and dhi_nyime (continue).",
    code: "kendo 3 sa:\n    nyis \"Hello\"\n\nkuom i e tong(5):\n    ka i == 3:\n        dhi_nyime\n    nyis i",
    target: "main",
  },
  {
    id: "funcs",
    title: "Functions & Recursion",
    dholuoKeywords: "tich · dok",
    summary: "Define functions with tich (work/task) and return values with dok (return). Functions support default parameter values and recursion.",
    code: "tich greet(name, prefix = \"Ber\"):\n    dok prefix + \", \" + name\n\nnyis greet(\"Abuya\")",
    target: "main",
  },
  {
    id: "errors",
    title: "Error Handling",
    dholuoKeywords: "tem · kawo · chiw · PENDING_FINALLY / gikone",
    summary: "Wrap risky code in tem: (try), catch errors with kawo err: (catch), raise errors with chiw (throw), and run cleanup in gikone: (finally).",
    code: "tem:\n    chiw \"invalid input\"\nkawo err:\n    nyis \"Caught:\", err\ngikone:\n    nyis \"Cleanup complete\"",
    target: "main",
  },
  {
    id: "modules",
    title: "Imports & Standard Library",
    dholuoKeywords: "kel ... kaka",
    summary: "Import built-in modules (@math, @stats, @string, @json, @bio, @linalg, @ml, @test, @sqlite) or local .abu files with kel path kaka alias.",
    code: "kel \"@math\" kaka math\nkel \"@stats\" kaka st\nnyis math.sqrt(81), st.mean([10, 20, 30])",
    target: "main",
  },
  {
    id: "oop-match",
    title: "Classes, Interfaces & Pattern Matching",
    dholuoKeywords: "kido_gik / PENDING_CLASS · chik_tich / PENDING_INTERFACE · pimo / PENDING_MATCH · kaka_ni / PENDING_CASE",
    summary: "Define classes and interfaces or structurally match values using either the proposed Dholuo keywords or legacy PENDING_* identifiers.",
    code: "kido_gik Point:\n    tich init(self, x, y):\n        self.x = x\n        self.y = y\n\nket p = Point(3, 4)\npimo p.x:\n    kaka_ni 3:\n        nyis \"x is three\"\n    kaka_ni _:\n        nyis \"other\"",
    target: "main",
  },
  {
    id: "testing",
    title: "Automated Testing",
    dholuoKeywords: "@test · tich test_* · tich pim_*",
    summary: "Write test functions prefixed with test_ or pim_ in tests.abu and click Run Tests to verify assertions.",
    code: "kel \"@test\" kaka test\n\ntich test_math():\n    test.assert_eq(2 + 3, 5)\n    test.assert(10 moloyo 2)\n\ntich pim_list():\n    test.assert_contains([1, 2, 3], 2)",
    target: "tests",
  },
];

function loadDocsPayload() {
  const raw = JSON.parse(fs.readFileSync(VOCAB_PATH, "utf-8")) as {
    disclaimer?: string;
    status?: string;
    entries: Array<Record<string, unknown>>;
    builtins?: Array<Record<string, unknown>>;
    stdlib_terms?: Array<Record<string, unknown>>;
  };
  const entries = raw.entries ?? [];
  const builtins = raw.builtins ?? [];
  const stdlib_terms = raw.stdlib_terms ?? [];
  return {
    disclaimer:
      raw.disclaimer ??
      "Meanings are intended as conceptual glosses, not authoritative linguistic definitions.",
    status: raw.status ?? "",
    counts: {
      entries: entries.length,
      builtins: builtins.length,
      stdlib_terms: stdlib_terms.length,
      total: entries.length + builtins.length + stdlib_terms.length,
    },
    entries,
    builtins,
    stdlib_terms,
    syntaxGuides: SYNTAX_GUIDES,
  };
}

const DEFAULT_TEST_TEMPLATE = [
  'kel "@test" kaka test',
  "",
  "tich test_example():",
  "    test.assert_eq(1 + 1, 2)",
].join("\n");

const PAGE = `<!doctype html>
<meta charset=utf-8>
<title>Abuya — A Dholuo-Inspired Programming Language</title>
<meta name="description" content="Abuya — A Dholuo-Inspired Programming Language playground, compiler diagnostics, automated testing, and Dholuo reference guide">
<meta property="og:title" content="Abuya">
<meta property="og:description" content="Abuya — A Dholuo-Inspired Programming Language playground, test runner, and Dholuo documentation viewer">
<style>
  *{box-sizing:border-box}
  body{font:15px/1.5 system-ui,-apple-system,sans-serif;margin:0 auto;padding:1.25rem;max-width:76rem;color:#0f172a;background:#fff}
  h1{margin:0 0 .6rem;font-size:1.45rem;font-weight:700;letter-spacing:-.01em}
  .controls{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin-bottom:.5rem}
  select,button,input[type=search]{font:inherit;font-size:13px;padding:.38rem .7rem;border:1px solid #cbd5e1;border-radius:4px;background:#fff;color:#0f172a}
  select,button{cursor:pointer}
  button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #0f766e;outline-offset:1px}
  button.primary{background:#0f172a;color:#fff;border-color:#0f172a;font-weight:600}
  button.primary:hover{background:#1e293b}
  button.test-btn{background:#0f766e;color:#fff;border-color:#0f766e;font-weight:600}
  button.test-btn:hover{background:#0d9488}
  button.subtle{font-size:12px;padding:.24rem .55rem;background:#f8fafc}
  button.subtle:hover{background:#f1f5f9}
  button.docs-toggle{margin-left:auto;background:#f8fafc;font-weight:600}
  button.docs-toggle:hover{background:#f1f5f9}
  #lesson{margin:.25rem 0 .75rem;font-size:13px;color:#475569}
  .workspace{display:grid;grid-template-columns:1fr 1fr;gap:.85rem}
  @media(max-width:880px){.workspace{grid-template-columns:1fr}}
  .pane{border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;background:#f8fafc;display:flex;flex-direction:column}
  .pane-head{display:flex;align-items:center;justify-content:space-between;padding:.4rem .65rem;background:#f1f5f9;border-bottom:1px solid #e2e8f0;font-size:12px;font-weight:600;color:#334155}
  .pane-sub{font-weight:400;color:#64748b;margin-left:.35rem}
  #editor,#test-editor{width:100%;height:20rem}
  .toolbar{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin:.75rem 0}
  .hint{font-size:12px;color:#475569}
  .results{margin-top:.75rem;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;display:none}
  .results.visible{display:block}
  .results-head{display:flex;justify-content:space-between;align-items:center;padding:.55rem .8rem;font-size:13px;font-weight:600;border-bottom:1px solid #e2e8f0;background:#f8fafc}
  .results-head.pass{background:#ecfdf5;color:#065f46;border-bottom-color:#a7f3d0}
  .results-head.fail{background:#fef2f2;color:#991b1b;border-bottom-color:#fecaca}
  .results-head.empty{background:#fffbeb;color:#92400e;border-bottom-color:#fde68a}
  .test-list{list-style:none;margin:0;padding:0}
  .test-item{padding:.55rem .8rem;border-bottom:1px solid #f1f5f9;font-size:13px}
  .test-item:last-child{border-bottom:none}
  .test-item.clickable{cursor:pointer}
  .test-item.clickable:hover{background:#f8fafc}
  .test-row{display:flex;align-items:center;justify-content:space-between;gap:.5rem}
  .test-left{display:flex;align-items:center;gap:.5rem;min-width:0}
  .test-status{font-size:11px;font-weight:700;letter-spacing:.04em}
  .test-status.pass{color:#047857}
  .test-status.fail{color:#b91c1c}
  .test-name{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;color:#0f172a}
  .test-meta{font-size:12px;color:#64748b;white-space:nowrap}
  .test-detail{margin-top:.35rem;padding:.45rem .6rem;background:#fef2f2;border-left:3px solid #ef4444;border-radius:3px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#7f1d1d;white-space:pre-wrap}
  .test-diff{margin-top:.25rem;color:#334155}
  .test-hint{margin-top:.25rem;color:#475569;font-family:system-ui,-apple-system,sans-serif}
  .test-out{margin-top:.3rem;padding:.35rem .55rem;background:#f1f5f9;border-radius:3px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#334155;white-space:pre-wrap}
  pre#out{background:#f1f5f9;border:1px solid #e2e8f0;border-radius:6px;padding:.65rem .8rem;white-space:pre-wrap;font-size:13px;min-height:2.2rem;margin:.75rem 0 0}

  /* Visual Debugger Component */
  button.dbg-btn{background:#b45309;color:#fff;border-color:#b45309;font-weight:600}
  button.dbg-btn:hover{background:#92400e}
  button:disabled{opacity:.45;cursor:not-allowed}
  .dbg-panel{margin-top:.75rem;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;background:#fff;display:none}
  .dbg-panel.visible{display:block}
  .dbg-bar{display:flex;align-items:center;justify-content:space-between;gap:.65rem;flex-wrap:wrap;padding:.55rem .8rem;background:#fffbeb;border-bottom:1px solid #fde68a}
  .dbg-bar.finished{background:#ecfdf5;border-bottom-color:#a7f3d0}
  .dbg-bar.error{background:#fef2f2;border-bottom-color:#fecaca}
  .dbg-actions{display:flex;gap:.35rem;align-items:center;flex-wrap:wrap}
  .dbg-actions button{display:inline-flex;align-items:center;gap:.3rem;font-size:12px;padding:.3rem .6rem;background:#fff;border-color:#cbd5e1}
  .dbg-actions button:hover:not(:disabled){background:#f8fafc;border-color:#94a3b8}
  .dbg-actions button.dbg-stop{color:#991b1b;border-color:#fecaca}
  .dbg-actions button.dbg-stop:hover{background:#fef2f2}
  .dbg-status{font-size:12px;color:#334155;font-weight:500}
  .dbg-scrubber-row{display:flex;align-items:center;gap:.65rem;padding:.45rem .8rem;background:#f8fafc;border-bottom:1px solid #e2e8f0;font-size:12px;color:#475569}
  .dbg-scrubber-row input[type=range]{flex:1;min-width:8rem;accent-color:#b45309;cursor:pointer}
  .dbg-grid{display:grid;grid-template-columns:1.35fr 1fr;gap:0}
  @media(max-width:880px){.dbg-grid{grid-template-columns:1fr}}
  .dbg-col{padding:.75rem .85rem;min-width:0}
  .dbg-col+.dbg-col{border-left:1px solid #e2e8f0}
  @media(max-width:880px){.dbg-col+.dbg-col{border-left:none;border-top:1px solid #e2e8f0}}
  .dbg-sec-title{margin:0 0 .5rem;font-size:12px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.04em}
  .dbg-scope{margin-bottom:.75rem}
  .dbg-scope:last-child{margin-bottom:0}
  .dbg-scope-name{font-size:12px;font-weight:700;color:#0f172a;padding:.2rem 0;border-bottom:1px solid #e2e8f0;margin-bottom:.3rem}
  .dbg-var-list{list-style:none;margin:0;padding:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
  .dbg-var-item{padding:.22rem .35rem;border-left:2px solid transparent;border-radius:2px}
  .dbg-var-item.changed{background:#fef3c7;border-left-color:#d97706}
  .dbg-var-row{display:flex;align-items:baseline;justify-content:space-between;gap:.5rem}
  .dbg-var-left{display:flex;align-items:baseline;gap:.35rem;min-width:0;flex:1}
  .dbg-var-toggle{background:none;border:none;padding:0;width:1rem;font-size:11px;color:#64748b;cursor:pointer;flex-shrink:0;text-align:center}
  .dbg-var-name{font-weight:600;color:#6d28d9}
  .dbg-var-eq{color:#94a3b8}
  .dbg-var-val{color:#0f172a;word-break:break-word}
  .dbg-var-type{font-size:11px;color:#64748b;white-space:nowrap;font-family:system-ui,-apple-system,sans-serif}
  .dbg-var-children{list-style:none;margin:.15rem 0 .15rem 1.1rem;padding-left:.5rem;border-left:1px solid #e2e8f0}
  .dbg-stack-list,.dbg-bp-list{list-style:none;margin:0 0 .85rem;padding:0;font-size:12px}
  .dbg-stack-item,.dbg-bp-item{display:flex;align-items:center;justify-content:space-between;padding:.28rem .45rem;border-radius:4px;cursor:pointer;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .dbg-stack-item:hover,.dbg-bp-item:hover{background:#f1f5f9}
  .dbg-stack-item.top{background:#fef3c7;font-weight:600}
  .dbg-bp-remove{border:none;background:transparent;color:#991b1b;font-weight:700;padding:0 .3rem;cursor:pointer;font-size:13px}
  .dbg-out-box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;padding:.45rem .6rem;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;white-space:pre-wrap;min-height:2.2rem;max-height:10rem;overflow-y:auto;color:#0f172a}
  .dbg-err-box{margin-top:.55rem;padding:.45rem .6rem;background:#fef2f2;border-left:3px solid #ef4444;border-radius:3px;font-size:12px;color:#7f1d1d;white-space:pre-wrap}
  .dbg-empty{font-size:12px;color:#64748b;margin:0 0 .75rem}

  /* Monaco Debugger Decorations */
  .abuya-dbg-line{background:rgba(251,191,36,0.22)!important}
  .abuya-dbg-err-line{background:rgba(239,68,68,0.18)!important}
  .abuya-dbg-glyph{width:0;height:0;margin:4px 0 0 4px;border-top:6px solid transparent;border-bottom:6px solid transparent;border-left:9px solid #d97706}
  .abuya-bp-glyph{width:10px;height:10px;margin:5px 0 0 4px;border-radius:50%;background:#dc2626;box-shadow:0 0 0 2px rgba(220,38,38,0.22)}

  /* Documentation Viewer Component */
  .docs{margin-top:1.75rem;border-top:2px solid #e2e8f0;padding-top:1.25rem}
  .docs.collapsed .docs-body{display:none}
  .docs-head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap;margin-bottom:.75rem}
  .docs-title{margin:0;font-size:1.15rem;font-weight:700;color:#0f172a}
  .docs-counts{font-size:12px;color:#475569;margin-top:.15rem}
  .docs-disclaimer{margin:.35rem 0 0;font-size:12px;color:#475569;font-style:italic}
  .docs-tabs{display:flex;gap:.25rem;padding:.25rem;background:#f1f5f9;border-radius:6px;width:fit-content;flex-wrap:wrap;margin-bottom:.85rem}
  .docs-tab{border:none;background:transparent;padding:.38rem .75rem;font-size:13px;font-weight:500;color:#475569;border-radius:4px}
  .docs-tab:hover{color:#0f172a}
  .docs-tab.active{background:#fff;color:#0f172a;font-weight:600;box-shadow:0 1px 2px rgba(15,23,42,.08)}
  .docs-filters{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin-bottom:.85rem}
  .docs-search{min-width:16rem;flex:1;max-width:26rem}
  .filter-seg{display:flex;gap:.2rem;flex-wrap:wrap}
  .filter-btn{font-size:12px;padding:.3rem .6rem;border:1px solid #e2e8f0;background:#fff;color:#475569;border-radius:4px}
  .filter-btn.active{background:#0f172a;color:#fff;border-color:#0f172a}
  .syntax-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(22rem,1fr));gap:1rem}
  .syntax-card{border:1px solid #e2e8f0;border-radius:6px;padding:.85rem 1rem;background:#fff;display:flex;flex-direction:column;gap:.45rem}
  .syntax-card-head{display:flex;justify-content:space-between;align-items:flex-start;gap:.5rem}
  .syntax-card h3{margin:0;font-size:14px;font-weight:700;color:#0f172a}
  .syntax-kw{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#6d28d9}
  .syntax-desc{margin:0;font-size:13px;color:#334155}
  .syntax-code{margin:0;padding:.55rem .7rem;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;overflow-x:auto;color:#0f172a;white-space:pre}
  .vocab-table-wrap{border:1px solid #e2e8f0;border-radius:6px;overflow-x:auto;background:#fff}
  table.vocab-table{width:100%;border-collapse:collapse;font-size:13px;text-align:left}
  table.vocab-table th{background:#f8fafc;color:#475569;font-weight:600;font-size:12px;padding:.55rem .75rem;border-bottom:1px solid #e2e8f0;white-space:nowrap}
  table.vocab-table td{padding:.55rem .75rem;border-bottom:1px solid #f1f5f9;vertical-align:top}
  table.vocab-table tr:last-child td{border-bottom:none}
  table.vocab-table tr:hover td{background:#f8fafc}
  .term-dholuo{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700;color:#6d28d9}
  .term-aliases{display:block;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#0f766e;margin-top:.15rem}
  .term-meta{font-size:12px;color:#64748b}
  .term-status-impl{font-size:12px;font-weight:600;color:#047857}
  .term-status-prop{font-size:12px;color:#64748b}
  .term-example{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#0f172a;white-space:pre-wrap}
  .docs-empty{padding:1.25rem;text-align:center;color:#64748b;font-size:13px}
</style>
<h1>Abuya playground</h1>
<div class="controls">
  <select id=lang aria-label="Language"><option value=en>English</option><option value=luo>Dholuo (PENDING_TRANSLATION)</option></select>
  <select id=ex aria-label="Example program"></select>
  <button type="button" class="docs-toggle" id="toggle-docs" aria-expanded="true">Hide Reference Guide</button>
</div>
<p id=lesson></p>
<div class="workspace">
  <div class="pane">
    <div class="pane-head">
      <span>Code <span class="pane-sub">main.abu · click gutter for breakpoints</span></span>
      <span class="pane-sub">Ctrl+Enter to run</span>
    </div>
    <div id="editor"></div>
  </div>
  <div class="pane">
    <div class="pane-head">
      <span>Tests <span class="pane-sub">tests.abu</span></span>
      <button type="button" class="subtle" id="add-test">+ New Test</button>
    </div>
    <div id="test-editor"></div>
  </div>
</div>
<div class="toolbar">
  <button id=run class="primary">Run</button>
  <button id=debug-start class="dbg-btn" type="button">Debug</button>
  <button id=run-tests class="test-btn">Run Tests</button>
  <span class="hint" id="hint"></span>
</div>
<section id="dbg-panel" class="dbg-panel" aria-label="Abuya Visual Debugger">
  <div id="dbg-bar" class="dbg-bar">
    <div class="dbg-actions">
      <button type="button" id="dbg-continue" title="Continue to next breakpoint or end">Continue</button>
      <button type="button" id="dbg-over" title="Step Over current line">Step Over</button>
      <button type="button" id="dbg-into" title="Step Into function calls">Step Into</button>
      <button type="button" id="dbg-out-btn" title="Step Out of current function">Step Out</button>
      <button type="button" id="dbg-back" title="Step Back one execution step">Step Back</button>
      <button type="button" id="dbg-restart" title="Restart debug trace">Restart</button>
      <button type="button" id="dbg-stop" class="dbg-stop" title="Exit debugger">Stop</button>
    </div>
    <div id="dbg-status" class="dbg-status"></div>
  </div>
  <div class="dbg-scrubber-row">
    <span id="dbg-step-counter">Step 0 / 0</span>
    <input type="range" id="dbg-scrubber" min="0" max="0" value="0" aria-label="Timeline step scrubber">
    <span id="dbg-stmt-label"></span>
  </div>
  <div class="dbg-grid">
    <div class="dbg-col">
      <h3 class="dbg-sec-title">Variables &amp; Scopes</h3>
      <div id="dbg-scopes"></div>
    </div>
    <div class="dbg-col">
      <h3 class="dbg-sec-title">Call Stack</h3>
      <ul id="dbg-stack" class="dbg-stack-list"></ul>
      <h3 class="dbg-sec-title">Breakpoints</h3>
      <ul id="dbg-bps" class="dbg-bp-list"></ul>
      <h3 class="dbg-sec-title">Output at Step</h3>
      <div id="dbg-stdout" class="dbg-out-box"></div>
      <div id="dbg-err" class="dbg-err-box" style="display:none"></div>
    </div>
  </div>
</section>
<div id="test-results" class="results" aria-live="polite"></div>
<pre id=out></pre>

<section id="docs-panel" class="docs" aria-label="Abuya Dholuo Documentation Viewer">
  <div class="docs-head">
    <div>
      <h2 class="docs-title">Abuya Dholuo Reference Guide</h2>
      <div class="docs-counts" id="docs-counts"></div>
      <p class="docs-disclaimer" id="docs-disclaimer"></p>
    </div>
  </div>
  <div class="docs-body" id="docs-body">
    <div class="docs-tabs" role="tablist" aria-label="Reference sections">
      <button type="button" class="docs-tab active" data-tab="syntax" role="tab" aria-selected="true">Syntax Guide</button>
      <button type="button" class="docs-tab" data-tab="vocab" role="tab" aria-selected="false">Dholuo Vocabulary</button>
      <button type="button" class="docs-tab" data-tab="builtins" role="tab" aria-selected="false">Built-in Functions</button>
      <button type="button" class="docs-tab" data-tab="stdlib" role="tab" aria-selected="false">Standard Library</button>
    </div>
    <div id="docs-controls" class="docs-filters" style="display:none">
      <input type="search" id="docs-search" class="docs-search" placeholder="Search Dholuo term, Python/JS/C++ concept, or conceptual gloss..." aria-label="Search documentation">
      <div class="filter-seg" id="docs-cat-filters"></div>
    </div>
    <div id="docs-content"></div>
  </div>
</section>

<script src="/vendor/monaco/vs/loader.js"></script>
<script src="/public/monaco-abuya.js"></script>
<script>
const EX_BUNDLE=__EXAMPLES__;
const DOCS_DATA=__DOCS_DATA__;
const EX=EX_BUNDLE.main||{};
const EX_TESTS=EX_BUNDLE.tests||{};
const DEFAULT_TESTS=__DEFAULT_TESTS__;
const LESSON={
  en:"Edit main.abu or write automated tests in tests.abu using tich test_*(): (or pim_*:) and @test assertions.",
  luo:"PENDING_TRANSLATION: Edit main.abu or write automated tests in tests.abu using tich test_*(): and @test assertions."
};
const HINT={
  en:"Snippets: tich, ka-to, kinde, kendo, kuom, test, pim, assert-eq, assert-throws (Ctrl+Space)",
  luo:"PENDING_TRANSLATION: Snippets: tich, ka, kinde, kendo, kuom, test, pim, assert-eq, assert-throws"
};
const ex=document.getElementById('ex'),lang=document.getElementById('lang'),lesson=document.getElementById('lesson'),hint=document.getElementById('hint');
const outEl=document.getElementById('out'),resultsEl=document.getElementById('test-results');
for(const k of Object.keys(EX)){const o=document.createElement('option');o.textContent=k;ex.appendChild(o)}
function tr(){lesson.textContent=LESSON[lang.value];hint.textContent=HINT[lang.value]}
lang.onchange=tr;tr();

let editor=null,testEditor=null,activeEditorKind='main';
let pendingCode=EX[ex.value]||'';
let pendingTests=EX_TESTS[ex.value]||DEFAULT_TESTS;

function clearMarkers(ed){
  if(ed&&window.monaco){
    const model=ed.getModel();
    if(model)monaco.editor.setModelMarkers(model,'abuya',[]);
  }
}
function applyMarkers(ed,diags){
  if(!ed||!window.monaco)return;
  const model=ed.getModel();
  if(!model)return;
  const lineCount=model.getLineCount();
  const markers=(Array.isArray(diags)?diags:[]).map(d=>{
    const line=Math.min(Math.max(1,Number(d.line)||1),lineCount);
    const col=Math.max(1,Number(d.col)||1);
    const endCol=Math.max(col+1,model.getLineMaxColumn(line));
    const parts=[d.message||'Error'];
    if(Array.isArray(d.stack)&&d.stack.length>0){
      parts.push('Stack: '+d.stack.map(f=>'tich '+f.name+' (line '+f.line+')').join(' -> '));
    }
    if(d.hint)parts.push('Hint: '+d.hint);
    return{
      startLineNumber:line,
      startColumn:col,
      endLineNumber:line,
      endColumn:endCol,
      message:parts.join('\\n'),
      severity:d.severity==='warning'?monaco.MarkerSeverity.Warning:monaco.MarkerSeverity.Error,
      source:'abuya'+(d.kind?' ('+d.kind+')':'')
    };
  });
  monaco.editor.setModelMarkers(model,'abuya',markers);
}
function getCode(){return editor?editor.getValue():pendingCode}
function getTests(){return testEditor?testEditor.getValue():pendingTests}
function setCode(val){pendingCode=val;if(editor){editor.setValue(val);clearMarkers(editor);}}
function setTests(val){pendingTests=val;if(testEditor){testEditor.setValue(val);clearMarkers(testEditor);}}
function focusLocation(source,line,col){
  const target=source==='main'?editor:testEditor;
  if(!target)return;
  const ln=Math.max(1,Number(line)||1);
  const cl=Math.max(1,Number(col)||1);
  target.revealLineInCenter(ln);
  target.setPosition({lineNumber:ln,column:cl});
  target.focus();
}
function insertSnippetIntoEditor(text,targetKind){
  const kind=targetKind||activeEditorKind||'main';
  const ed=kind==='tests'?testEditor:editor;
  if(!ed){
    if(kind==='tests')setTests((getTests()?getTests().replace(/\\s+$/,'')+'\\n\\n':'')+text);
    else setCode((getCode()?getCode().replace(/\\s+$/,'')+'\\n\\n':'')+text);
    return;
  }
  const sel=ed.getSelection();
  ed.executeEdits('abuya-docs',[{range:sel,text:text,forceMoveMarkers:true}]);
  ed.focus();
}

ex.onchange=()=>{
  stopDebugger();
  breakpoints.clear();
  refreshDebugDecorations();
  setCode(EX[ex.value]||'');
  setTests(EX_TESTS[ex.value]||DEFAULT_TESTS);
  outEl.textContent='';
  resultsEl.className='results';
  resultsEl.replaceChildren();
};

document.getElementById('add-test').onclick=()=>{
  const cur=getTests();
  const hasImport=/\\bkel\\s+"@test"/.test(cur);
  const idx=(cur.match(/\\btich\\s+(?:test_|pim_)/g)||[]).length+1;
  const stub=(cur.trim()&&!hasImport?'kel "@test" kaka test\\n\\n':'')+(cur.trim()?cur.replace(/\\s+$/,'')+'\\n\\n':'kel "@test" kaka test\\n\\n')+'tich test_case_'+idx+'():\\n    test.assert_eq(1, 1)\\n';
  setTests(stub);
  if(testEditor){
    const model=testEditor.getModel();
    if(model)focusLocation('tests',model.getLineCount()-1,5);
  }
};

function renderTestResults(res){
  resultsEl.replaceChildren();
  resultsEl.className='results visible';

  const head=document.createElement('div');
  const statusClass=res.total===0&&res.code===0?'empty':(res.failed>0||res.code!==0?'fail':'pass');
  head.className='results-head '+statusClass;

  const summary=document.createElement('span');
  if(res.total===0&&res.code===0){
    summary.textContent='No tests discovered — define tich test_name(): or call test.assert_eq(...) in tests.abu';
  }else if(res.total===0){
    summary.textContent='Test run aborted due to compile/setup error';
  }else{
    summary.textContent=res.passed+' passed, '+res.failed+' failed ('+res.total+' total)';
  }
  const dur=document.createElement('span');
  dur.textContent=(res.durationMs||0)+' ms';
  head.appendChild(summary);
  head.appendChild(dur);
  resultsEl.appendChild(head);

  if(Array.isArray(res.results)&&res.results.length>0){
    const ul=document.createElement('ul');
    ul.className='test-list';
    for(const item of res.results){
      const li=document.createElement('li');
      li.className='test-item'+(item.line?' clickable':'');
      if(item.line){
        li.onclick=()=>focusLocation(item.source||'tests',item.line,item.col||1);
      }
      const row=document.createElement('div');
      row.className='test-row';

      const left=document.createElement('div');
      left.className='test-left';
      const status=document.createElement('span');
      status.className='test-status '+(item.status==='passed'?'pass':'fail');
      status.textContent=item.status==='passed'?'PASS':'FAIL';
      const name=document.createElement('span');
      name.className='test-name';
      name.textContent=item.name;
      left.appendChild(status);
      left.appendChild(name);

      const meta=document.createElement('span');
      meta.className='test-meta';
      const srcLabel=item.source==='main'?'main.abu':'tests.abu';
      meta.textContent=srcLabel+(item.line?':'+item.line:'')+' · '+item.assertions+' assert(s) · '+item.durationMs+' ms';

      row.appendChild(left);
      row.appendChild(meta);
      li.appendChild(row);

      if(item.status==='failed'){
        const detail=document.createElement('div');
        detail.className='test-detail';
        detail.textContent=item.message||'Test failed';
        if(item.expected!==undefined||item.actual!==undefined){
          const diff=document.createElement('div');
          diff.className='test-diff';
          diff.textContent='Expected: '+(item.expected??'')+'\\nActual:   '+(item.actual??'');
          detail.appendChild(diff);
        }
        if(Array.isArray(item.stack)&&item.stack.length>0){
          const stk=document.createElement('div');
          stk.className='test-diff';
          stk.textContent='Stack: '+item.stack.map(f=>'tich '+f.name+' (line '+f.line+')').join(' -> ');
          detail.appendChild(stk);
        }
        if(item.hint){
          const h=document.createElement('div');
          h.className='test-hint';
          h.textContent='Hint: '+item.hint;
          detail.appendChild(h);
        }
        li.appendChild(detail);
      }

      if(item.stdout){
        const sout=document.createElement('div');
        sout.className='test-out';
        sout.textContent=item.stdout;
        li.appendChild(sout);
      }

      ul.appendChild(li);
    }
    resultsEl.appendChild(ul);
  }
}

async function runCode(){
  stopDebugger();
  clearMarkers(testEditor);
  resultsEl.className='results';
  resultsEl.replaceChildren();
  const r=await fetch('/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:getCode(),lang:lang.value})});
  const j=await r.json();
  outEl.textContent=(j.stdout||'')+(j.stderr||'')+(j.error||'');
  applyMarkers(editor,j.diagnostics);
}

async function runTests(){
  stopDebugger();
  const r=await fetch('/test',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({code:getCode(),tests:getTests(),lang:lang.value})
  });
  const j=await r.json();
  const diags=Array.isArray(j.diagnostics)?j.diagnostics:[];
  applyMarkers(editor,diags.filter(d=>d.file!=='tests'));
  applyMarkers(testEditor,diags.filter(d=>d.file==='tests'));
  renderTestResults(j);
  const setupText=j.setupStdout?('[setup output]\\n'+j.setupStdout+'\\n'):'';
  outEl.textContent=setupText+(j.stderr||'')+(j.error||'');
}

document.getElementById('run').onclick=runCode;
document.getElementById('run-tests').onclick=runTests;

// Visual Debugger Logic
const dbgPanel=document.getElementById('dbg-panel');
const dbgBar=document.getElementById('dbg-bar');
const dbgStatus=document.getElementById('dbg-status');
const dbgCounter=document.getElementById('dbg-step-counter');
const dbgScrubber=document.getElementById('dbg-scrubber');
const dbgStmtLabel=document.getElementById('dbg-stmt-label');
const dbgScopesEl=document.getElementById('dbg-scopes');
const dbgStackEl=document.getElementById('dbg-stack');
const dbgBpsEl=document.getElementById('dbg-bps');
const dbgStdoutEl=document.getElementById('dbg-stdout');
const dbgErrEl=document.getElementById('dbg-err');
const dbgContinueBtn=document.getElementById('dbg-continue');
const dbgOverBtn=document.getElementById('dbg-over');
const dbgIntoBtn=document.getElementById('dbg-into');
const dbgOutBtn=document.getElementById('dbg-out-btn');
const dbgBackBtn=document.getElementById('dbg-back');
const dbgRestartBtn=document.getElementById('dbg-restart');
const dbgStopBtn=document.getElementById('dbg-stop');

const breakpoints=new Set();
const expandedVars=new Set();
let dbgSteps=[];
let dbgIdx=0;
let dbgActive=false;
let dbgTruncated=false;
let dbgDecorationIds=[];

function refreshDebugDecorations(){
  if(!editor||!window.monaco)return;
  const model=editor.getModel();
  if(!model)return;
  const lineCount=model.getLineCount();
  const decos=[];
  for(const ln of Array.from(breakpoints).sort((a,b)=>a-b)){
    if(ln>=1&&ln<=lineCount){
      decos.push({
        range:new monaco.Range(ln,1,ln,1),
        options:{isWholeLine:false,glyphMarginClassName:'abuya-bp-glyph',glyphMarginHoverMessage:{value:'Breakpoint on line '+ln}}
      });
    }else{
      breakpoints.delete(ln);
    }
  }
  if(dbgActive&&dbgSteps[dbgIdx]){
    const cur=dbgSteps[dbgIdx];
    const ln=Math.min(Math.max(1,cur.line||1),lineCount);
    if(cur.event!=='finished'){
      decos.push({
        range:new monaco.Range(ln,1,ln,1),
        options:{
          isWholeLine:true,
          className:cur.event==='error'?'abuya-dbg-err-line':'abuya-dbg-line',
          glyphMarginClassName:'abuya-dbg-glyph'
        }
      });
    }
  }
  dbgDecorationIds=editor.deltaDecorations(dbgDecorationIds,decos);
}

function toggleBreakpoint(line){
  const ln=Number(line);
  if(!ln||ln<1)return;
  if(breakpoints.has(ln))breakpoints.delete(ln);
  else breakpoints.add(ln);
  refreshDebugDecorations();
  renderBreakpointList();
}

function renderBreakpointList(){
  dbgBpsEl.replaceChildren();
  const sorted=Array.from(breakpoints).sort((a,b)=>a-b);
  if(sorted.length===0){
    const li=document.createElement('li');
    li.className='dbg-empty';
    li.textContent='None (click editor gutter to toggle)';
    dbgBpsEl.appendChild(li);
    return;
  }
  for(const ln of sorted){
    const li=document.createElement('li');
    li.className='dbg-bp-item';
    const lbl=document.createElement('span');
    lbl.textContent='main.abu:'+ln;
    lbl.onclick=()=>focusLocation('main',ln,1);
    const rm=document.createElement('button');
    rm.type='button';
    rm.className='dbg-bp-remove';
    rm.textContent='×';
    rm.title='Remove breakpoint';
    rm.onclick=(ev)=>{ev.stopPropagation();toggleBreakpoint(ln);};
    li.appendChild(lbl);
    li.appendChild(rm);
    dbgBpsEl.appendChild(li);
  }
}

function buildVarNode(v,pathKey){
  const li=document.createElement('li');
  li.className='dbg-var-item'+(v.changed?' changed':'');
  const row=document.createElement('div');
  row.className='dbg-var-row';
  const left=document.createElement('div');
  left.className='dbg-var-left';

  const hasKids=Array.isArray(v.children)&&v.children.length>0;
  const isOpen=hasKids&&expandedVars.has(pathKey);
  if(hasKids){
    const tog=document.createElement('button');
    tog.type='button';
    tog.className='dbg-var-toggle';
    tog.textContent=isOpen?'▾':'▸';
    tog.setAttribute('aria-expanded',String(isOpen));
    tog.onclick=()=>{
      if(expandedVars.has(pathKey))expandedVars.delete(pathKey);
      else expandedVars.add(pathKey);
      renderDebuggerState();
    };
    left.appendChild(tog);
  }else{
    const sp=document.createElement('span');
    sp.className='dbg-var-toggle';
    sp.textContent='';
    left.appendChild(sp);
  }

  const nm=document.createElement('span');
  nm.className='dbg-var-name';
  nm.textContent=v.name;
  const eq=document.createElement('span');
  eq.className='dbg-var-eq';
  eq.textContent='=';
  const val=document.createElement('span');
  val.className='dbg-var-val';
  val.textContent=v.value;

  left.appendChild(nm);
  left.appendChild(eq);
  left.appendChild(val);

  const tp=document.createElement('span');
  tp.className='dbg-var-type';
  tp.textContent=v.type+(v.isConst?' · chik':'');

  row.appendChild(left);
  row.appendChild(tp);
  li.appendChild(row);

  if(isOpen){
    const ul=document.createElement('ul');
    ul.className='dbg-var-children';
    for(const child of v.children){
      ul.appendChild(buildVarNode(child,pathKey+'.'+child.name));
    }
    li.appendChild(ul);
  }
  return li;
}

function renderDebuggerState(){
  if(!dbgActive||dbgSteps.length===0)return;
  const frame=dbgSteps[dbgIdx];
  const lastIdx=dbgSteps.length-1;
  const atStart=dbgIdx<=0;
  const atEnd=dbgIdx>=lastIdx;

  dbgPanel.className='dbg-panel visible';
  dbgBar.className='dbg-bar'+(frame.event==='finished'?' finished':(frame.event==='error'?' error':''));

  if(frame.event==='finished'){
    dbgStatus.textContent=dbgTruncated?('Trace limit reached ('+dbgSteps.length+' steps)'):'Finished · execution complete';
  }else if(frame.event==='error'){
    dbgStatus.textContent='Paused on error · line '+frame.line;
  }else if(breakpoints.has(frame.line)){
    dbgStatus.textContent='Paused at breakpoint · line '+frame.line;
  }else{
    dbgStatus.textContent='Paused · line '+frame.line;
  }

  dbgCounter.textContent='Step '+(dbgIdx+1)+' / '+dbgSteps.length;
  dbgScrubber.max=String(lastIdx);
  dbgScrubber.value=String(dbgIdx);
  dbgStmtLabel.textContent=frame.stmtLabel||'';

  dbgContinueBtn.disabled=atEnd;
  dbgOverBtn.disabled=atEnd;
  dbgIntoBtn.disabled=atEnd;
  dbgOutBtn.disabled=atEnd;
  dbgBackBtn.disabled=atStart;

  dbgScopesEl.replaceChildren();
  const scopes=Array.isArray(frame.scopes)?frame.scopes:[];
  if(scopes.length===0){
    const p=document.createElement('p');
    p.className='dbg-empty';
    p.textContent='No variables in scope yet.';
    dbgScopesEl.appendChild(p);
  }else{
    for(let si=0;si<scopes.length;si++){
      const sc=scopes[si];
      const box=document.createElement('div');
      box.className='dbg-scope';
      const title=document.createElement('div');
      title.className='dbg-scope-name';
      title.textContent=sc.name;
      box.appendChild(title);
      if(!sc.vars||sc.vars.length===0){
        const emp=document.createElement('p');
        emp.className='dbg-empty';
        emp.textContent='No bindings in this scope yet.';
        box.appendChild(emp);
      }else{
        const ul=document.createElement('ul');
        ul.className='dbg-var-list';
        for(const v of sc.vars){
          ul.appendChild(buildVarNode(v,sc.name+'::'+v.name));
        }
        box.appendChild(ul);
      }
      dbgScopesEl.appendChild(box);
    }
  }

  dbgStackEl.replaceChildren();
  const frames=(Array.isArray(frame.stack)?frame.stack.slice().reverse():[]);
  const stackItems=frames.map(f=>({label:'tich '+f.name,line:f.line,isTop:false}));
  stackItems.push({label:'<module> main.abu',line:frame.line,isTop:false});
  if(stackItems.length>0)stackItems[0].isTop=true;
  for(const sf of stackItems){
    const li=document.createElement('li');
    li.className='dbg-stack-item'+(sf.isTop?' top':'');
    const left=document.createElement('span');
    left.textContent=sf.label;
    const right=document.createElement('span');
    right.className='dbg-var-type';
    right.textContent='line '+sf.line;
    li.appendChild(left);
    li.appendChild(right);
    if(sf.line>0)li.onclick=()=>focusLocation('main',sf.line,1);
    dbgStackEl.appendChild(li);
  }

  renderBreakpointList();
  dbgStdoutEl.textContent=frame.stdout||'(no output yet)';
  if(frame.event==='error'&&frame.errorMessage){
    dbgErrEl.style.display='block';
    dbgErrEl.textContent=frame.errorMessage+(frame.errorHint?'\\nHint: '+frame.errorHint:'');
  }else{
    dbgErrEl.style.display='none';
    dbgErrEl.textContent='';
  }

  refreshDebugDecorations();
  if(editor&&frame.line>0&&frame.event!=='finished'){
    editor.revealLineInCenter(frame.line);
  }
}

function stopDebugger(){
  dbgActive=false;
  dbgSteps=[];
  dbgIdx=0;
  dbgPanel.className='dbg-panel';
  refreshDebugDecorations();
}

function findInitialStepIndex(){
  if(breakpoints.size>0){
    for(let i=0;i<dbgSteps.length;i++){
      if(dbgSteps[i].event==='step'&&breakpoints.has(dbgSteps[i].line))return i;
    }
  }
  return 0;
}

async function startDebugger(){
  clearMarkers(testEditor);
  resultsEl.className='results';
  resultsEl.replaceChildren();
  const r=await fetch('/debug',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({code:getCode(),lang:lang.value})
  });
  const j=await r.json();
  applyMarkers(editor,j.diagnostics);
  outEl.textContent=(j.stdout||'')+(j.stderr||'')+(j.error||'');
  if(!Array.isArray(j.steps)||j.steps.length===0){
    stopDebugger();
    return;
  }
  dbgSteps=j.steps;
  dbgTruncated=Boolean(j.truncated);
  dbgActive=true;
  dbgIdx=findInitialStepIndex();
  renderDebuggerState();
}

function stepInto(){
  if(!dbgActive||dbgIdx>=dbgSteps.length-1)return;
  dbgIdx+=1;
  renderDebuggerState();
}
function stepBack(){
  if(!dbgActive||dbgIdx<=0)return;
  dbgIdx-=1;
  renderDebuggerState();
}
function stepOver(){
  if(!dbgActive||dbgIdx>=dbgSteps.length-1)return;
  const curDepth=dbgSteps[dbgIdx].depth;
  for(let i=dbgIdx+1;i<dbgSteps.length;i++){
    const f=dbgSteps[i];
    if(f.event==='finished'||f.event==='error'||breakpoints.has(f.line)||f.depth<=curDepth){
      dbgIdx=i;
      renderDebuggerState();
      return;
    }
  }
  dbgIdx=dbgSteps.length-1;
  renderDebuggerState();
}
function stepOut(){
  if(!dbgActive||dbgIdx>=dbgSteps.length-1)return;
  const curDepth=dbgSteps[dbgIdx].depth;
  for(let i=dbgIdx+1;i<dbgSteps.length;i++){
    const f=dbgSteps[i];
    if(f.event==='finished'||f.event==='error'||breakpoints.has(f.line)||f.depth<curDepth){
      dbgIdx=i;
      renderDebuggerState();
      return;
    }
  }
  dbgIdx=dbgSteps.length-1;
  renderDebuggerState();
}
function continueDebug(){
  if(!dbgActive||dbgIdx>=dbgSteps.length-1)return;
  for(let i=dbgIdx+1;i<dbgSteps.length;i++){
    const f=dbgSteps[i];
    if(f.event==='finished'||f.event==='error'||breakpoints.has(f.line)){
      dbgIdx=i;
      renderDebuggerState();
      return;
    }
  }
  dbgIdx=dbgSteps.length-1;
  renderDebuggerState();
}

document.getElementById('debug-start').onclick=startDebugger;
dbgContinueBtn.onclick=continueDebug;
dbgOverBtn.onclick=stepOver;
dbgIntoBtn.onclick=stepInto;
dbgOutBtn.onclick=stepOut;
dbgBackBtn.onclick=stepBack;
dbgRestartBtn.onclick=()=>{if(dbgActive){dbgIdx=0;renderDebuggerState();}};
dbgStopBtn.onclick=stopDebugger;
dbgScrubber.oninput=()=>{
  if(!dbgActive)return;
  dbgIdx=Math.min(Math.max(0,Number(dbgScrubber.value)||0),dbgSteps.length-1);
  renderDebuggerState();
};

// Documentation Viewer Logic
const docsPanel=document.getElementById('docs-panel');
const toggleDocsBtn=document.getElementById('toggle-docs');
const docsCountsEl=document.getElementById('docs-counts');
const docsDisclaimerEl=document.getElementById('docs-disclaimer');
const docsControlsEl=document.getElementById('docs-controls');
const docsSearchEl=document.getElementById('docs-search');
const docsFiltersEl=document.getElementById('docs-cat-filters');
const docsContentEl=document.getElementById('docs-content');

let docsTab='syntax';
let docsFilter='all';
let docsQuery='';

docsCountsEl.textContent=
  DOCS_DATA.counts.total+' total Dholuo terminologies ('+
  DOCS_DATA.counts.entries+' keywords & operators · '+
  DOCS_DATA.counts.builtins+' built-in functions · '+
  DOCS_DATA.counts.stdlib_terms+' stdlib modules & methods)';
docsDisclaimerEl.textContent=DOCS_DATA.disclaimer;

toggleDocsBtn.onclick=()=>{
  const collapsed=docsPanel.classList.toggle('collapsed');
  toggleDocsBtn.textContent=collapsed?'Show Reference Guide':'Hide Reference Guide';
  toggleDocsBtn.setAttribute('aria-expanded',String(!collapsed));
};

document.querySelectorAll('.docs-tab').forEach(btn=>{
  btn.onclick=()=>{
    docsTab=btn.dataset.tab;
    docsFilter='all';
    document.querySelectorAll('.docs-tab').forEach(b=>{
      const on=b===btn;
      b.classList.toggle('active',on);
      b.setAttribute('aria-selected',String(on));
    });
    renderDocs();
  };
});

docsSearchEl.oninput=()=>{
  docsQuery=docsSearchEl.value.trim().toLowerCase();
  renderDocs();
};

function renderFilterButtons(options){
  docsFiltersEl.replaceChildren();
  for(const [val,label] of options){
    const b=document.createElement('button');
    b.type='button';
    b.className='filter-btn'+(docsFilter===val?' active':'');
    b.textContent=label;
    b.onclick=()=>{docsFilter=val;renderDocs();};
    docsFiltersEl.appendChild(b);
  }
}

function matchesQuery(item){
  if(!docsQuery)return true;
  const hay=[
    item.dholuo_term,
    ...(item.aliases||[]),
    item.english_concept,
    item.concept,
    item.term_gloss,
    item.proposed_dholuo_gloss,
    item.category,
    item.notes,
    item.example
  ].filter(Boolean).join(' ').toLowerCase();
  return hay.includes(docsQuery);
}

function renderTermTable(items,showArity){
  if(items.length===0){
    const empty=document.createElement('div');
    empty.className='docs-empty';
    empty.textContent='No matching Dholuo terms found.';
    docsContentEl.appendChild(empty);
    return;
  }
  const wrap=document.createElement('div');
  wrap.className='vocab-table-wrap';
  const tbl=document.createElement('table');
  tbl.className='vocab-table';
  const thead=document.createElement('thead');
  const hrow=document.createElement('tr');
  for(const h of ['Dholuo Term','Conceptual Gloss','Language Concept','Status',showArity?'Arity & Example':'Example','']){
    const th=document.createElement('th');
    th.textContent=h;
    hrow.appendChild(th);
  }
  thead.appendChild(hrow);
  tbl.appendChild(thead);

  const tbody=document.createElement('tbody');
  for(const it of items){
    const tr=document.createElement('tr');

    const tdTerm=document.createElement('td');
    const mainTerm=document.createElement('span');
    mainTerm.className='term-dholuo';
    mainTerm.textContent=it.dholuo_term;
    tdTerm.appendChild(mainTerm);
    if(Array.isArray(it.aliases)&&it.aliases.length>0){
      const al=document.createElement('span');
      al.className='term-aliases';
      al.textContent='alias: '+it.aliases.join(', ');
      tdTerm.appendChild(al);
    }else if(it.proposed_dholuo_gloss){
      const al=document.createElement('span');
      al.className='term-aliases';
      al.textContent=it.proposed_dholuo_gloss;
      tdTerm.appendChild(al);
    }

    const tdGloss=document.createElement('td');
    const gText=document.createElement('div');
    gText.textContent=it.term_gloss||'';
    const gMeta=document.createElement('div');
    gMeta.className='term-meta';
    gMeta.textContent=[it.category,it.part_of_speech].filter(Boolean).join(' · ');
    tdGloss.appendChild(gText);
    if(gMeta.textContent)tdGloss.appendChild(gMeta);

    const tdConcept=document.createElement('td');
    const cMain=document.createElement('div');
    cMain.textContent=it.english_concept||it.concept||'';
    tdConcept.appendChild(cMain);
    if(it.notes){
      const cNote=document.createElement('div');
      cNote.className='term-meta';
      cNote.textContent=it.notes;
      tdConcept.appendChild(cNote);
    }

    const tdStatus=document.createElement('td');
    const isImpl=(it.implementation_status||'implemented')==='implemented';
    tdStatus.className=isImpl?'term-status-impl':'term-status-prop';
    tdStatus.textContent=isImpl?'Implemented':'Proposed gloss';

    const tdEx=document.createElement('td');
    if(showArity&&it.arity!==undefined){
      const ar=document.createElement('div');
      ar.className='term-meta';
      ar.textContent=Array.isArray(it.arity)?('arity: '+it.arity[0]+'..'+it.arity[1]):('arity: '+it.arity);
      tdEx.appendChild(ar);
    }
    const exCode=document.createElement('div');
    exCode.className='term-example';
    exCode.textContent=it.example||'';
    tdEx.appendChild(exCode);

    const tdAct=document.createElement('td');
    const insBtn=document.createElement('button');
    insBtn.type='button';
    insBtn.className='subtle';
    insBtn.textContent='Insert';
    insBtn.onclick=()=>{
      const snippet=it.example||it.dholuo_term;
      const isTestTerm=String(it.dholuo_term||'').startsWith('test.')||it.concept==='stdlib_test';
      insertSnippetIntoEditor(snippet,isTestTerm?'tests':undefined);
    };
    tdAct.appendChild(insBtn);

    tr.appendChild(tdTerm);
    tr.appendChild(tdGloss);
    tr.appendChild(tdConcept);
    tr.appendChild(tdStatus);
    tr.appendChild(tdEx);
    tr.appendChild(tdAct);
    tbody.appendChild(tr);
  }
  tbl.appendChild(tbody);
  wrap.appendChild(tbl);
  docsContentEl.appendChild(wrap);
}

function renderDocs(){
  docsContentEl.replaceChildren();

  if(docsTab==='syntax'){
    docsControlsEl.style.display='none';
    const grid=document.createElement('div');
    grid.className='syntax-grid';
    for(const sec of DOCS_DATA.syntaxGuides||[]){
      const card=document.createElement('article');
      card.className='syntax-card';

      const head=document.createElement('div');
      head.className='syntax-card-head';
      const titleWrap=document.createElement('div');
      const h3=document.createElement('h3');
      h3.textContent=sec.title;
      const kw=document.createElement('div');
      kw.className='syntax-kw';
      kw.textContent=sec.dholuoKeywords;
      titleWrap.appendChild(h3);
      titleWrap.appendChild(kw);

      const ins=document.createElement('button');
      ins.type='button';
      ins.className='subtle';
      ins.textContent=sec.target==='tests'?'Insert in Tests':'Insert in Code';
      ins.onclick=()=>insertSnippetIntoEditor(sec.code,sec.target);

      head.appendChild(titleWrap);
      head.appendChild(ins);

      const desc=document.createElement('p');
      desc.className='syntax-desc';
      desc.textContent=sec.summary;

      const pre=document.createElement('pre');
      pre.className='syntax-code';
      pre.textContent=sec.code;

      card.appendChild(head);
      card.appendChild(desc);
      card.appendChild(pre);
      grid.appendChild(card);
    }
    docsContentEl.appendChild(grid);
    return;
  }

  docsControlsEl.style.display='flex';

  if(docsTab==='vocab'){
    renderFilterButtons([
      ['all','All ('+DOCS_DATA.counts.total+')'],
      ['implemented','Implemented'],
      ['proposed','Proposed'],
      ['keyword','Keywords'],
      ['operator','Operators'],
      ['literal','Literals'],
      ['type','Types'],
      ['builtin','Built-ins'],
      ['stdlib','Stdlib']
    ]);
    const allItems=[
      ...DOCS_DATA.entries,
      ...DOCS_DATA.builtins,
      ...DOCS_DATA.stdlib_terms
    ];
    const filtered=allItems.filter(it=>{
      if(!matchesQuery(it))return false;
      if(docsFilter==='all')return true;
      if(docsFilter==='implemented')return (it.implementation_status||'implemented')==='implemented';
      if(docsFilter==='proposed')return it.implementation_status==='proposed';
      return it.category===docsFilter;
    });
    renderTermTable(filtered,false);
    return;
  }

  if(docsTab==='builtins'){
    renderFilterButtons([
      ['all','All Built-ins ('+DOCS_DATA.builtins.length+')'],
      ['core','Core & Conversions'],
      ['concurrency','Concurrency & Interfaces']
    ]);
    const filtered=DOCS_DATA.builtins.filter(it=>{
      if(!matchesQuery(it))return false;
      if(docsFilter==='core')return !String(it.dholuo_term).startsWith('PENDING_');
      if(docsFilter==='concurrency')return String(it.dholuo_term).startsWith('PENDING_');
      return true;
    });
    renderTermTable(filtered,true);
    return;
  }

  if(docsTab==='stdlib'){
    renderFilterButtons([
      ['all','All Stdlib ('+DOCS_DATA.stdlib_terms.length+')'],
      ['module','Modules (@...)'],
      ['function','Module Functions']
    ]);
    const filtered=DOCS_DATA.stdlib_terms.filter(it=>{
      if(!matchesQuery(it))return false;
      if(docsFilter==='all')return true;
      return it.part_of_speech===docsFilter;
    });
    renderTermTable(filtered,false);
  }
}

renderDocs();

require.config({paths:{vs:'/vendor/monaco/vs'}});
require(['vs/editor/editor.main'],function(){
  if(window.registerAbuyaMonaco){window.registerAbuyaMonaco(monaco);}
  const commonOpts={
    language:'abuya',
    theme:'abuya-light',
    fontSize:14,
    tabSize:4,
    insertSpaces:true,
    automaticLayout:true,
    minimap:{enabled:false},
    scrollBeyondLastLine:false,
    snippetSuggestions:'top'
  };
  editor=monaco.editor.create(document.getElementById('editor'),Object.assign({value:pendingCode,glyphMargin:true},commonOpts));
  testEditor=monaco.editor.create(document.getElementById('test-editor'),Object.assign({value:pendingTests},commonOpts));
  editor.onDidFocusEditorWidget(()=>{activeEditorKind='main';});
  testEditor.onDidFocusEditorWidget(()=>{activeEditorKind='tests';});
  editor.onDidChangeModelContent(()=>{
    clearMarkers(editor);
    if(dbgActive)stopDebugger();
    refreshDebugDecorations();
  });
  editor.onMouseDown(e=>{
    if(e.target&&e.target.type===monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN&&e.target.position){
      toggleBreakpoint(e.target.position.lineNumber);
    }
  });
  testEditor.onDidChangeModelContent(()=>clearMarkers(testEditor));
  editor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.Enter,runCode);
  testEditor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.Enter,runTests);
});
</script>`;

const app = express();

app.use("/vendor/monaco", express.static(path.join(ROOT, "node_modules", "monaco-editor", "min")));
app.use("/vendor/prism", express.static(path.join(ROOT, "node_modules", "prismjs")));
app.use("/public", express.static(path.join(ROOT, "public")));

app.use((req, res, next) => {
  const len = Number(req.headers["content-length"] || 0);
  if (len > 100_000) {
    res.status(413).json({ error: "program too large" });
    return;
  }
  next();
});

app.use(express.json({ limit: "100kb" }));

app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({ error: "program too large" });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: "bad request" });
    return;
  }
  next(err);
});

app.get("/", (_req, res) => {
  const examples = loadExamples();
  const docs = loadDocsPayload();
  const html = PAGE
    .replace("__EXAMPLES__", JSON.stringify(examples).replace(/<\//g, "<\\/"))
    .replace("__DOCS_DATA__", JSON.stringify(docs).replace(/<\//g, "<\\/"))
    .replace("__DEFAULT_TESTS__", JSON.stringify(DEFAULT_TEST_TEMPLATE).replace(/<\//g, "<\\/"));
  res.status(200).type("text/html; charset=utf-8").send(html);
});

app.get("/api/docs", (_req, res) => {
  res.status(200).json(loadDocsPayload());
});

app.post("/run", async (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const result = await runSource(req.body.code, {
    timeoutSec: 5.0,
    maxOutputBytes: 65536,
    baseDir: EXAMPLES_DIR,
    lang: typeof req.body.lang === "string" ? req.body.lang : undefined,
  });
  res.status(200).json(result);
});

app.post("/debug", async (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const result = await debugSource(req.body.code, {
    timeoutSec: 5.0,
    maxOutputBytes: 65536,
    maxSteps: 1500,
    baseDir: EXAMPLES_DIR,
    lang: typeof req.body.lang === "string" ? req.body.lang : undefined,
  });
  res.status(200).json(result);
});

app.post("/test", async (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  if (req.body.tests !== undefined && typeof req.body.tests !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const result = await runTestSuite(req.body.code, req.body.tests ?? "", {
    timeoutSec: 5.0,
    maxOutputBytes: 65536,
    baseDir: EXAMPLES_DIR,
    lang: typeof req.body.lang === "string" ? req.body.lang : undefined,
  });
  res.status(200).json(result);
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Abuya playground listening on http://0.0.0.0:${PORT}`);
});
