#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { compileToC, compileToLLVM, compileToSSA, compileToWasm, validateLLVMIR, type CompileTarget } from "./abuya/compiler.js";
import { AbuyaError } from "./abuya/errors.js";
import { formatSource } from "./abuya/formatter.js";
import { renderGwedo } from "./abuya/gwedo.js";
import { runSource } from "./abuya/interpreter.js";
import { loadVocabulary, tokenize, VOCAB_PATH } from "./abuya/lexer.js";
import { formatNdikReport, lintDholuo } from "./abuya/ndik.js";
import { runNyasaye } from "./abuya/nyasaye.js";
import { parse } from "./abuya/parser.js";
import { Analyzer } from "./abuya/semantic.js";
import { runTestSuite } from "./abuya/testing.js";
import { compileToBytecode, disassemble, runBytecode } from "./abuya/vm.js";
import { defaultTerminologyRegistry } from "./abuya/TerminologyRegistry.js";
import { formatAbuya } from "./abuya/lang/formatter.js";
import { deserializeAbyc } from "./abuya/lang/codegen.js";
import { compileAndRunAbuya } from "./abuya/lang/pkg.js";
import { formatRuntimeValue } from "./abuya/lang/runtime.js";
import { RegisterVm } from "./abuya/lang/vm.js";
import { startAbuyaLspStdioServer } from "./abuya/lang/lspStdio.js";
import { runBootstrapPipeline, auditPureDholuoDirectory } from "./abuya/bootstrap.js";

const VERSION = "0.2.0-dholuo";

function readSource(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, "utf-8");
  } catch (e) {
    process.stderr.write(
      `ketho: ok nyal somo '${filePath}': ${e instanceof Error ? e.message : String(e)}\n`,
    );
    return null;
  }
}

function collectPerms(flags: Set<string>): string[] {
  const perms: string[] = [];
  if (flags.has("--allow-fs") || flags.has("--yie-fayil")) perms.push("fs");
  if (flags.has("--allow-net") || flags.has("--yie-mbui")) perms.push("net");
  return perms;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  let lang = "luo";
  let target: CompileTarget = "wasm";
  let outFile: string | null = null;
  const positional: string[] = [];
  const flags = new Set<string>();

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if ((a === "--lang" || a === "--dhok") && i + 1 < args.length) {
      lang = args[++i];
    } else if ((a === "--target" || a === "--kit") && i + 1 < args.length) {
      const t = args[++i].toLowerCase();
      if (t === "wasm" || t === "c" || t === "llvm" || t === "ssa") target = t;
    } else if ((a === "-o" || a === "--out" || a === "--oko") && i + 1 < args.length) {
      outFile = args[++i];
    } else if (a.startsWith("-")) {
      flags.add(a);
    } else {
      positional.push(a);
    }
  }

  const cmd = positional[0];
  if (
    !cmd ||
    flags.has("--help") ||
    flags.has("-h") ||
    flags.has("--gwedo") ||
    flags.has("-g") ||
    cmd === "gwedo" ||
    cmd === "help"
  ) {
    const topic = cmd === "gwedo" || cmd === "help" ? positional[1] : undefined;
    process.stdout.write(renderGwedo(topic) + "\n");
    return cmd ? 0 : 2;
  }

  if (cmd === "kwan_f" || cmd === "version") {
    process.stdout.write(`abuya ${VERSION}\n`);
    return 0;
  }

  if (cmd === "nyasaye" || cmd === "repl") {
    return await runNyasaye({
      baseDir: process.cwd(),
      permissions: collectPerms(flags),
    });
  }

  if (cmd === "lsp") {
    return await startAbuyaLspStdioServer();
  }

  if (cmd === "weche" || cmd === "terms") {
    if (flags.has("--check") || flags.has("--rang")) {
      const vocab = loadVocabulary();
      const raw = JSON.parse(fs.readFileSync(VOCAB_PATH, "utf-8")) as {
        entries: unknown[];
        builtins?: unknown[];
        stdlib_terms?: unknown[];
      };
      const total = raw.entries.length + (raw.builtins?.length ?? 0) + (raw.stdlib_terms?.length ?? 0);
      process.stdout.write(`${VOCAB_PATH}: Ber (weche ${vocab.size} mag chik, weche ${total} duto)\n`);
      return 0;
    }
    const raw = JSON.parse(fs.readFileSync(VOCAB_PATH, "utf-8")) as {
      entries: Array<{ concept: string; dholuo_term: string; term_gloss?: string; implementation_status?: string }>;
      builtins?: Array<{ concept: string; dholuo_term: string; term_gloss?: string }>;
      stdlib_terms?: Array<{ concept: string; dholuo_term: string; term_gloss?: string }>;
    };
    for (const e of raw.entries) {
      const st = (e.implementation_status ?? "implemented") === "implemented" ? "oseger" : "kwayo";
      process.stdout.write(
        `${e.dholuo_term.padEnd(22)} -> ${e.concept.padEnd(20)} [${st}] ${e.term_gloss ?? ""}\n`,
      );
    }
    for (const b of raw.builtins ?? []) {
      process.stdout.write(`${b.dholuo_term.padEnd(22)} -> tich_pij:${b.concept.padEnd(12)} ${b.term_gloss ?? ""}\n`);
    }
    for (const s of raw.stdlib_terms ?? []) {
      process.stdout.write(`${s.dholuo_term.padEnd(22)} -> kelo:${s.concept.padEnd(15)} ${s.term_gloss ?? ""}\n`);
    }
    return 0;
  }

  if (cmd === "aby-terminology") {
    process.stdout.write(defaultTerminologyRegistry.toMarkdownReport() + "\n");
    return 0;
  }

  if (cmd === "bootstrap" || cmd === "chako") {
    const auditOnly = flags.has("--audit") || flags.has("--rang");
    const rootDir = process.cwd();
    const bootstrapDir = path.resolve(rootDir, "bootstrap");
    if (auditOnly) {
      const auditRes = auditPureDholuoDirectory(bootstrapDir);
      if (auditRes.ok) {
        process.stdout.write(`Bootstrap Audit: BER (100% authentic Dholuo, ${auditRes.totalTokens} tokens, 0 forbidden keywords)\n`);
        return 0;
      } else {
        process.stderr.write(`Bootstrap Audit: KETHO (${auditRes.forbiddenCount} errors)\n`);
        for (const f of auditRes.files) {
          for (const e of f.errors) {
            process.stderr.write(`  ${f.path}: ${e}\n`);
          }
        }
        return 1;
      }
    }

    process.stdout.write("===================================================\n");
    process.stdout.write(" ABUYA BOOTSTRAP PIPELINE (STAGE 0 -> 1 -> 2)\n");
    process.stdout.write("===================================================\n");
    try {
      const res = await runBootstrapPipeline({
        rootDir,
        verbose: flags.has("-v") || flags.has("--verbose"),
      });
      if (!res.ok) {
        process.stderr.write(`Bootstrap failed: ${res.error ?? "verification mismatch"}\n`);
        return 1;
      }
      process.stdout.write(`Stage 0 (Host TS)     : BER (${res.manifest.stages.stage0.sizeBytes} bytes, ${res.manifest.stages.stage0.durationMs}ms)\n`);
      process.stdout.write(`Stage 1 (Self-Hosted) : BER (${res.manifest.stages.stage1.sizeBytes} bytes, ${res.manifest.stages.stage1.durationMs}ms)\n`);
      process.stdout.write(`Stage 2 (Fixed-Point) : BER (sha256=${res.manifest.stages.stage2.sha256Stage1.slice(0, 16)}..., diff=0 bytes)\n`);
      process.stdout.write(`Pure Dholuo Audit     : BER (${res.manifest.pureDholuoAudit.totalTokens} tokens, 0 foreign keywords)\n`);
      process.stdout.write(`Artifacts emitted     : bootstrap/artifacts/stage1.abyc, stage2.abyc, manifest.json\n`);
      process.stdout.write(`Status                : ${res.manifest.status}\n`);
      return 0;
    } catch (err) {
      process.stderr.write(`ketho bootstrap: ${err instanceof Error ? err.message : String(err)}\n`);
      return 1;
    }
  }

  const file = positional[1];
  if (!file) {
    process.stderr.write(`ketho: nying' FAYIL.abu orem ni tich '${cmd}'\n`);
    return 2;
  }

  const src = readSource(file);
  if (src === null) return 2;

  if (cmd === "ndik" || cmd === "lint") {
    const rep = lintDholuo(src);
    process.stdout.write(formatNdikReport(rep, file) + "\n");
    return rep.errors > 0 ? 1 : 0;
  }

  if (cmd === "rang" || cmd === "check") {
    if (file.endsWith(".aby")) {
      const res = compileAndRunAbuya(src, { target: "vm" });
      if (!res.ok) {
        for (const e of [...res.lexErrors, ...res.parseErrors, ...res.semanticDiagnostics]) {
          process.stderr.write(`${file}:${e.span.line}:${e.span.col} [${e.code}] ${e.message}\n`);
        }
        return 1;
      }
      process.stdout.write(`${file}: Ber (0 errors, MIR functions: ${res.mir?.functions.length ?? 0})\n`);
      return 0;
    }
    try {
      const prog = parse(tokenize(src));
      const an = new Analyzer();
      an.analyze(prog);
      for (const w of an.warnings) process.stderr.write(w.render(src, file, "warning", lang) + "\n");
      for (const e of an.errors) process.stderr.write(e.render(src, file, "error", lang) + "\n");
      if (an.errors.length === 0) process.stdout.write(`${file}: Ber (onge ketho)\n`);
      return an.errors.length > 0 ? 1 : 0;
    } catch (e) {
      if (e instanceof AbuyaError) {
        process.stderr.write(e.render(src, file, "error", lang) + "\n");
        return 1;
      }
      throw e;
    }
  }

  if (cmd === "chan" || cmd === "fmt") {
    if (file.endsWith(".aby")) {
      const out = formatAbuya(src);
      if (flags.has("--write") || flags.has("--ndiko")) {
        fs.writeFileSync(file, out, "utf-8");
        process.stdout.write(`${file}: formatted (.aby)\n`);
      } else {
        process.stdout.write(out);
      }
      return 0;
    }
    try {
      const out = formatSource(src);
      if (flags.has("--check") || flags.has("--rang")) {
        if (out !== src) {
          process.stderr.write(`${file}: dwaro chano manyien\n`);
          return 1;
        }
        process.stdout.write(`${file}: ochan maber\n`);
        return 0;
      }
      if (flags.has("--write") || flags.has("--ndiko")) {
        fs.writeFileSync(file, out, "utf-8");
        process.stdout.write(`${file}: osendiko maber\n`);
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

  if (cmd === "pogo" || cmd === "dis") {
    try {
      const prog = parse(tokenize(src));
      const an = new Analyzer();
      an.analyze(prog);
      for (const e of an.errors) process.stderr.write(e.render(src, file, "error", lang) + "\n");
      if (an.errors.length > 0) return 1;
      const chunk = compileToBytecode(prog, file);
      process.stdout.write(disassemble(chunk) + "\n");
      return 0;
    } catch (e) {
      if (e instanceof AbuyaError) {
        process.stderr.write(e.render(src, file, "error", lang) + "\n");
        return 1;
      }
      throw e;
    }
  }

  if (cmd === "ssa") {
    try {
      const prog = parse(tokenize(src));
      const an = new Analyzer();
      an.analyze(prog);
      for (const w of an.warnings) process.stderr.write(w.render(src, file, "warning", lang) + "\n");
      for (const e of an.errors) process.stderr.write(e.render(src, file, "error", lang) + "\n");
      if (an.errors.length > 0) return 1;
      const out = compileToSSA(prog);
      if (outFile) {
        fs.writeFileSync(outFile, out.text + "\n", "utf-8");
        process.stdout.write(`Oseger SSA: ${outFile}\n`);
      } else {
        process.stdout.write(out.text + "\n");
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

  if (cmd === "ger" || cmd === "build") {
    if (file.endsWith(".aby")) {
      const res = compileAndRunAbuya(src, { target: "all" });
      if (!res.ok) {
        for (const e of [...res.lexErrors, ...res.parseErrors, ...res.semanticDiagnostics]) {
          process.stderr.write(`${file}:${e.span.line}:${e.span.col} [${e.code}] ${e.message}\n`);
        }
        return 1;
      }
      if (target === "wasm" && res.wasm) {
        const dest = outFile ?? file.replace(/\.aby$/, "") + ".wasm";
        fs.writeFileSync(dest, res.wasm.bytes);
        process.stdout.write(`Built WASM: ${dest} (${res.wasm.bytes.length} bytes)\n`);
      } else if (target === "llvm" && res.llvm) {
        process.stdout.write(res.llvm.ir);
      } else if (res.abycBytes) {
        const dest = outFile ?? file.replace(/\.aby$/, "") + ".abyc";
        fs.writeFileSync(dest, res.abycBytes);
        process.stdout.write(`Built .abyc bytecode: ${dest} (${res.abycBytes.length} bytes)\n`);
      }
      return 0;
    }
    try {
      const prog = parse(tokenize(src));
      const an = new Analyzer();
      an.analyze(prog);
      for (const e of an.errors) process.stderr.write(e.render(src, file, "error", lang) + "\n");
      if (an.errors.length > 0) return 1;
      if (target === "wasm") {
        const res = compileToWasm(prog);
        const dest = outFile ?? file.replace(/\.abu$/, "") + ".wasm";
        fs.writeFileSync(dest, res.bytes);
        process.stdout.write(`Oseger WebAssembly: ${dest} (${res.bytes.length} bytes)\n`);
        for (const w of res.warnings) process.stderr.write(`siem: ${w}\n`);
      } else if (target === "c") {
        const res = compileToC(prog);
        if (outFile) {
          fs.writeFileSync(outFile, res.code, "utf-8");
          process.stdout.write(`Oseger C99: ${outFile}\n`);
        } else {
          process.stdout.write(res.code);
        }
        for (const w of res.warnings) process.stderr.write(`siem: ${w}\n`);
      } else if (target === "ssa") {
        const res = compileToSSA(prog);
        if (outFile) {
          fs.writeFileSync(outFile, res.text + "\n", "utf-8");
          process.stdout.write(`Oseger SSA: ${outFile}\n`);
        } else {
          process.stdout.write(res.text + "\n");
        }
      } else {
        const res = compileToLLVM(prog);
        if (outFile) {
          fs.writeFileSync(outFile, res.ir, "utf-8");
          process.stdout.write(`Oseger LLVM IR: ${outFile}\n`);
        } else if (!flags.has("--verify") && !flags.has("--rang")) {
          process.stdout.write(res.ir);
        }
        for (const w of res.warnings) process.stderr.write(`siem: ${w}\n`);
        if (flags.has("--verify") || flags.has("--rang") || flags.has("--execute") || flags.has("--native")) {
          const val = validateLLVMIR(res.ir, {
            execute: flags.has("--execute") || flags.has("--ring"),
            compileNative: flags.has("--native"),
          });
          if (!val.available) {
            process.stderr.write(`siem LLVM: ${val.error ?? "LLVM tools unavailable"}\n`);
            return 1;
          }
          if (!val.verified) {
            process.stderr.write(`ketho LLVM: ${val.error ?? "verification failed"}\n`);
            return 1;
          }
          process.stdout.write(`LLVM verified (${val.tools.join(", ")})\n`);
          if (val.stdout !== undefined) process.stdout.write(val.stdout);
        }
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

  if (cmd === "vm" || ((cmd === "ring" || cmd === "run") && file.endsWith(".abyc"))) {
    const abycBytes = fs.readFileSync(file);
    const mod = deserializeAbyc(abycBytes);
    const fullCaps = ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "sawa", "yath"] as const;
    const vm = new RegisterVm(mod, { capabilities: [...fullCaps] });
    const fileArgIdx = args.indexOf(file);
    const vmArgs = fileArgIdx >= 0 ? args.slice(fileArgIdx) : [file, ...positional.slice(2)];
    const res = vm.run({
      capabilities: [...fullCaps],
      maxSteps: 50_000_000,
      args: vmArgs,
    });
    for (const line of res.stdout) process.stdout.write(line + "\n");
    if (!res.ok) {
      if (res.error) process.stderr.write(res.error + "\n");
      return 1;
    }
    if (res.returnValue.kind !== "Unit" && cmd !== "vm") {
      process.stdout.write(`=> ${formatRuntimeValue(res.returnValue)}\n`);
    }
    return 0;
  }

  if (cmd === "ring" || cmd === "run") {
    if (file.endsWith(".aby")) {
      const res = compileAndRunAbuya(src, { target: "vm" });
      if (!res.ok) {
        for (const e of [...res.lexErrors, ...res.parseErrors, ...res.semanticDiagnostics]) {
          process.stderr.write(`${file}:${e.span.line}:${e.span.col} [${e.code}] ${e.message}\n`);
        }
        if (res.execution?.error) process.stderr.write(res.execution.error + "\n");
        return 1;
      }
      for (const line of res.execution?.stdout ?? []) process.stdout.write(line + "\n");
      if (res.execution && res.execution.returnValue.kind !== "Unit") {
        process.stdout.write(`=> ${formatRuntimeValue(res.execution.returnValue)}\n`);
      }
      return 0;
    }
    const permissions = collectPerms(flags);
    const res = flags.has("--vm")
      ? await runBytecode(src, {
          timeoutSec: 0,
          baseDir: path.dirname(path.resolve(file)),
          filename: file,
          lang,
          permissions,
        })
      : await runSource(src, {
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

  if (cmd === "pim" || cmd === "test") {
    const permissions = collectPerms(flags);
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
      testFilename: testFile ?? "pim.abu",
      lang,
      permissions,
    });
    for (const r of res.results) {
      const mark = r.status === "passed" ? "OKALO" : "OREMO";
      process.stdout.write(`[${mark}] ${r.name} (pim ${r.assertions}, ${r.durationMs}ms)\n`);
      if (r.status === "failed" && r.message) {
        process.stdout.write(`       ${r.message}\n`);
      }
    }
    if (res.stderr) process.stderr.write(res.stderr);
    if (res.error) process.stderr.write(res.error + "\n");
    process.stdout.write(
      `${res.passed} okalo, ${res.failed} oremo (${res.total} duto, ${res.durationMs}ms)\n`,
    );
    return res.code;
  }

  process.stderr.write(`ketho: tich '${cmd}' ok ong'ere (ti gi 'abuya gwedo')\n`);
  return 2;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    process.stderr.write(`ketho: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
