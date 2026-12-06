#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { AbuyaError } from "./abuya/errors.js";
import { formatSource } from "./abuya/formatter.js";
import { runSource } from "./abuya/interpreter.js";
import { loadVocabulary, tokenize, VOCAB_PATH } from "./abuya/lexer.js";
import { parse } from "./abuya/parser.js";
import { Analyzer } from "./abuya/semantic.js";
import { runTestSuite } from "./abuya/testing.js";

const VERSION = "0.1.0-alpha";

function readSource(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, "utf-8");
  } catch (e) {
    process.stderr.write(`error: cannot read ${filePath}: ${e instanceof Error ? e.message : String(e)}\n`);
    return null;
  }
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  let lang: string | undefined;
  const positional: string[] = [];
  const flags = new Set<string>();

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--lang" && i + 1 < args.length) {
      lang = args[++i];
    } else if (a.startsWith("--")) {
      flags.add(a);
    } else {
      positional.push(a);
    }
  }

  const cmd = positional[0];
  if (!cmd || flags.has("--help") || cmd === "help") {
    process.stdout.write(
      "Usage: abuya <run|test|check|fmt|terms|version> [FILE.abu] [TEST.abu] [--allow-fs] [--allow-net] [--lang en|luo]\n",
    );
    return cmd ? 0 : 2;
  }

  if (cmd === "version") {
    process.stdout.write(`abuya ${VERSION}\n`);
    return 0;
  }

  if (cmd === "terms") {
    if (flags.has("--check")) {
      const vocab = loadVocabulary();
      const raw = JSON.parse(fs.readFileSync(VOCAB_PATH, "utf-8")) as {
        entries: unknown[];
        builtins?: unknown[];
        stdlib_terms?: unknown[];
      };
      const total = raw.entries.length + (raw.builtins?.length ?? 0) + (raw.stdlib_terms?.length ?? 0);
      process.stdout.write(`${VOCAB_PATH}: OK (${vocab.size} keyword forms, ${total} total terms)\n`);
      return 0;
    }
    const raw = JSON.parse(fs.readFileSync(VOCAB_PATH, "utf-8")) as {
      entries: Array<{ concept: string; dholuo_term: string; term_gloss?: string; implementation_status?: string }>;
      builtins?: Array<{ concept: string; dholuo_term: string; term_gloss?: string }>;
      stdlib_terms?: Array<{ concept: string; dholuo_term: string; term_gloss?: string }>;
    };
    for (const e of raw.entries) {
      process.stdout.write(
        `${e.dholuo_term.padEnd(22)} -> ${e.concept.padEnd(20)} [${e.implementation_status ?? "implemented"}] ${e.term_gloss ?? ""}\n`,
      );
    }
    for (const b of raw.builtins ?? []) {
      process.stdout.write(`${b.dholuo_term.padEnd(22)} -> builtin:${b.concept.padEnd(12)} ${b.term_gloss ?? ""}\n`);
    }
    for (const s of raw.stdlib_terms ?? []) {
      process.stdout.write(`${s.dholuo_term.padEnd(22)} -> stdlib:${s.concept.padEnd(13)} ${s.term_gloss ?? ""}\n`);
    }
    return 0;
  }

  const file = positional[1];
  if (!file) {
    process.stderr.write(`error: missing FILE.abu for '${cmd}'\n`);
    return 2;
  }

  const src = readSource(file);
  if (src === null) return 2;

  if (cmd === "check") {
    try {
      const prog = parse(tokenize(src));
      const an = new Analyzer();
      an.analyze(prog);
      for (const w of an.warnings) process.stderr.write(w.render(src, file, "warning", lang) + "\n");
      for (const e of an.errors) process.stderr.write(e.render(src, file, "error", lang) + "\n");
      if (an.errors.length === 0) process.stdout.write(`${file}: OK\n`);
      return an.errors.length > 0 ? 1 : 0;
    } catch (e) {
      if (e instanceof AbuyaError) {
        process.stderr.write(e.render(src, file, "error", lang) + "\n");
        return 1;
      }
      throw e;
    }
  }

  if (cmd === "fmt") {
    try {
      const out = formatSource(src);
      if (flags.has("--check")) {
        if (out !== src) {
          process.stderr.write(`${file}: needs formatting\n`);
          return 1;
        }
        process.stdout.write(`${file}: formatted\n`);
        return 0;
      }
      if (flags.has("--write")) {
        fs.writeFileSync(file, out, "utf-8");
      } else {
        process.stdout.write(out);
      }
      return 0;
    } catch (e) {
      if (e instanceof AbuyaError) {
        process.stderr.write(e.render(src, file, "error", lang) + "\n");
        return 1;
      }
      throw e;
    }
  }

  if (cmd === "run") {
    const permissions: string[] = [];
    if (flags.has("--allow-fs")) permissions.push("fs");
    if (flags.has("--allow-net")) permissions.push("net");
    const res = await runSource(src, {
      timeoutSec: 0,
      baseDir: path.dirname(path.resolve(file)),
      filename: file,
      lang,
      permissions,
    });
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    if (res.error) process.stderr.write(res.error + "\n");
    return res.code;
  }

  if (cmd === "test") {
    const permissions: string[] = [];
    if (flags.has("--allow-fs")) permissions.push("fs");
    if (flags.has("--allow-net")) permissions.push("net");
    let testSrc = "";
    const testFile = positional[2];
    if (testFile) {
      const read = readSource(testFile);
      if (read === null) return 2;
      testSrc = read;
    } else if (file.endsWith(".abu") && !file.endsWith(".test.abu")) {
      const sibling = file.slice(0, -4) + ".test.abu";
      if (fs.existsSync(sibling)) testSrc = fs.readFileSync(sibling, "utf-8");
    }
    const res = await runTestSuite(src, testSrc, {
      timeoutSec: 0,
      baseDir: path.dirname(path.resolve(file)),
      mainFilename: file,
      testFilename: testFile ?? "tests.abu",
      lang,
      permissions,
    });
    for (const r of res.results) {
      const mark = r.status === "passed" ? "PASS" : "FAIL";
      process.stdout.write(`[${mark}] ${r.name} (${r.assertions} assertion(s), ${r.durationMs}ms)\n`);
      if (r.status === "failed" && r.message) {
        process.stdout.write(`       ${r.message}\n`);
      }
    }
    if (res.stderr) process.stderr.write(res.stderr);
    if (res.error) process.stderr.write(res.error + "\n");
    process.stdout.write(`${res.passed} passed, ${res.failed} failed (${res.total} total, ${res.durationMs}ms)\n`);
    return res.code;
  }

  process.stderr.write(`error: unknown command '${cmd}'\n`);
  return 2;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
