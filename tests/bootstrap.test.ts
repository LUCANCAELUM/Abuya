import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import {
  runBootstrapPipeline,
  auditPureDholuoDirectory,
} from "../src/abuya/bootstrap.js";
import { compileAndRunAbuya, tokenizeAbuya } from "../src/abuya/lang/index.js";

describe("Abuya Pure Dholuo Bootstrapping Pipeline", () => {
  const rootDir = process.cwd();
  const bootstrapDir = path.join(rootDir, "bootstrap");

  it("Test 1: verifies all bootstrap files adhere 100% to Pure Dholuo vocabulary", () => {
    const audit = auditPureDholuoDirectory(bootstrapDir);
    assert.equal(audit.ok, true, "Audit must pass with no foreign keywords");
    assert.equal(audit.forbiddenCount, 0, "No forbidden English keywords allowed in bootstrap");
    assert.ok(audit.totalTokens >= 2000, `Expected >= 2000 tokens, got ${audit.totalTokens}`);

    const expectedFiles = [
      "ast.aby",
      "codegen.aby",
      "compiler.aby",
      "lexer.aby",
      "parser.aby",
      "sema.aby",
    ];

    const auditedNames = audit.files.map((f) => path.basename(f.path)).sort();
    for (const exp of expectedFiles) {
      assert.ok(auditedNames.includes(exp), `Expected ${exp} to be present in bootstrap dir`);
    }
  });

  it("Test 2: compiles each pure Dholuo bootstrap module cleanly with zero errors", () => {
    const files = [
      "ast.aby",
      "lexer.aby",
      "parser.aby",
      "sema.aby",
      "codegen.aby",
      "compiler.aby",
    ];

    for (const fileName of files) {
      const filePath = path.join(bootstrapDir, fileName);
      const source = fs.readFileSync(filePath, "utf-8");
      const res = compileAndRunAbuya(source, {
        target: "vm",
        capabilities: ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "sawa"],
      });

      assert.equal(res.ok, true, `Module ${fileName} failed to compile: ${JSON.stringify(res.semanticDiagnostics)}`);
      assert.equal(res.lexErrors.length, 0, `Module ${fileName} had lex errors`);
      assert.equal(res.parseErrors.length, 0, `Module ${fileName} had parse errors`);
      assert.equal(res.semanticDiagnostics.length, 0, `Module ${fileName} had semantic diagnostics`);
    }
  });

  it("Test 3: executes the unified self-hosted compiler on Register VM", () => {
    const compilerPath = path.join(bootstrapDir, "compiler.aby");
    const compilerSource = fs.readFileSync(compilerPath, "utf-8");
    const res = compileAndRunAbuya(compilerSource, {
      target: "vm",
      capabilities: ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "sawa"],
    });

    assert.equal(res.ok, true, "Compiler driver must compile successfully");
    assert.ok(res.execution, "VM execution result must be present");
    assert.equal(res.execution.ok, true, "VM execution must succeed without traps");

    const stdoutStr = res.execution.stdout.join("\n");
    assert.ok(stdoutStr.includes("ABUYA BOOTSTRAP COMPILER"), "Output must contain bootstrap banner");
    assert.ok(stdoutStr.includes("Bootstrap compilation successful"), "Output must confirm compilation success");
  });

  it("Test 4: runs full 3-stage bootstrap pipeline and verifies deterministic fixed-point", async () => {
    const res = await runBootstrapPipeline({ rootDir });
    assert.equal(res.ok, true, `Bootstrap pipeline failed: ${res.error}`);
    assert.equal(res.manifest.status, "BOOTSTRAPPED_VERIFIED");

    // Stage 0 & Stage 1 checks
    assert.equal(res.manifest.stages.stage0.ok, true);
    assert.equal(res.manifest.stages.stage1.ok, true);
    assert.ok((res.manifest.stages.stage0.sizeBytes ?? 0) > 0);

    // Fixed-point equality checks
    assert.equal(res.manifest.stages.stage2.fixedPointMatch, true);
    assert.equal(res.manifest.stages.stage2.astIsomorphic, true);
    assert.equal(res.manifest.stages.stage2.byteDifference, 0);
    assert.equal(
      res.manifest.stages.stage2.sha256Stage1,
      res.manifest.stages.stage2.sha256Stage2,
      "Stage 1 and Stage 2 SHA-256 hashes must be bit-for-bit identical"
    );

    // Artifact verification
    const stage1Path = path.join(bootstrapDir, "artifacts", "stage1.abyc");
    const stage2Path = path.join(bootstrapDir, "artifacts", "stage2.abyc");
    const manifestPath = path.join(bootstrapDir, "manifest.json");

    assert.ok(fs.existsSync(stage1Path), "stage1.abyc artifact must exist");
    assert.ok(fs.existsSync(stage2Path), "stage2.abyc artifact must exist");
    assert.ok(fs.existsSync(manifestPath), "manifest.json artifact must exist");

    const stage1Bytes = fs.readFileSync(stage1Path);
    const stage2Bytes = fs.readFileSync(stage2Path);
    assert.equal(stage1Bytes.length, stage2Bytes.length);
    assert.deepEqual(stage1Bytes, stage2Bytes, "Bytecode binaries must be bit-for-bit identical");
  });

  it("Test 5: strictly rejects foreign English keywords with E_PURE_DHOLUO", () => {
    const foreignSnippets = [
      "function test() { return 1; }",
      "let x = 10;",
      "if (x > 5) { print('hi'); }",
      "while (x < 10) { x = x + 1; }",
      "const pi = 3.14;",
    ];

    for (const code of foreignSnippets) {
      const { errors } = tokenizeAbuya(code);
      assert.ok(errors.length > 0, `Foreign code should produce lex errors: ${code}`);
      const hasPureDholuoError = errors.some((e) => e.code === "E_PURE_DHOLUO");
      assert.ok(hasPureDholuoError, `Expected E_PURE_DHOLUO on: ${code}`);
    }
  });

  it("Test 6: verifies CLI 'chako --audit' and 'bootstrap' exit cleanly", () => {
    const auditOutput = execSync("npx tsx src/cli.ts chako --audit", {
      cwd: rootDir,
      encoding: "utf-8",
    });
    assert.ok(auditOutput.includes("Bootstrap Audit: BER"), `Audit output mismatch: ${auditOutput}`);
    assert.ok(auditOutput.includes("100% authentic Dholuo"));

    const bootstrapOutput = execSync("npx tsx src/cli.ts bootstrap", {
      cwd: rootDir,
      encoding: "utf-8",
    });
    assert.ok(bootstrapOutput.includes("Stage 0 (Host TS)     : BER"));
    assert.ok(bootstrapOutput.includes("Stage 1 (Self-Hosted) : BER"));
    assert.ok(bootstrapOutput.includes("Stage 2 (Fixed-Point) : BER"));
    assert.ok(bootstrapOutput.includes("Status                : BOOTSTRAPPED_VERIFIED"));
  });

  it("Test 7: verifies Stage 2 self-hosted compiler compiles standalone .aby programs and rejects English", async () => {
    const { deserializeAbyc, RegisterVm } = await import("../src/abuya/lang/index.js");
    const os = await import("node:os");
    const stage2Bytes = fs.readFileSync(path.join(bootstrapDir, "artifacts", "stage2.abyc"));
    const stage2Mod = deserializeAbyc(stage2Bytes);
    const fullCaps = ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "sawa"] as const;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "abuya-selfhost-test-"));
    try {
      const outAbyc = path.join(tmpDir, "indep.abyc");
      const compileRes = new RegisterVm(stage2Mod, { capabilities: [...fullCaps] }).run({
        capabilities: [...fullCaps],
        maxSteps: 50_000_000,
        args: ["abuya-stage2", path.join(rootDir, "examples", "abuya_independent.aby"), outAbyc],
      });
      assert.equal(compileRes.ok, true, `Self-hosted compile failed: ${compileRes.error}`);
      assert.ok(fs.existsSync(outAbyc), "Compiled .abyc must be emitted by stage2.abyc");

      const compiledMod = deserializeAbyc(fs.readFileSync(outAbyc));
      const appRun = new RegisterVm(compiledMod, { capabilities: [...fullCaps] }).run({
        capabilities: [...fullCaps],
        maxSteps: 5_000_000,
      });
      assert.equal(appRun.ok, true, `Executed compiled app failed: ${appRun.error}`);
      assert.ok(appRun.stdout.join("\n").includes("Wiye mar Abuya: ABUYA v0.1.0"));

      // Verify Pure Dholuo enforcement inside the self-hosted compiler
      const badFile = path.join(tmpDir, "bad_english.aby");
      fs.writeFileSync(badFile, "function bad() { return 1; }", "utf-8");
      const badAbyc = path.join(tmpDir, "bad.abyc");
      const rejectRes = new RegisterVm(stage2Mod, { capabilities: [...fullCaps] }).run({
        capabilities: [...fullCaps],
        maxSteps: 5_000_000,
        args: ["abuya-stage2", badFile, badAbyc],
      });
      assert.equal(rejectRes.ok, true);
      assert.ok(
        rejectRes.stdout.join("\n").includes("E_PURE_DHOLUO"),
        `Expected E_PURE_DHOLUO from self-hosted compiler, got: ${rejectRes.stdout.join("\n")}`,
      );
      assert.equal(fs.existsSync(badAbyc), false, "Invalid program must not emit .abyc");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("Test 8: verifies standalone native C VM runs stage2.abyc & compiles without Node.js/TypeScript", async () => {
    const os = await import("node:os");
    const crypto = await import("node:crypto");
    const { execFileSync } = await import("node:child_process");

    const nativeBin = path.join(bootstrapDir, "artifacts", "abuya-native");
    assert.ok(fs.existsSync(nativeBin), "Native C VM binary bootstrap/artifacts/abuya-native must exist");

    const stage2Path = path.join(bootstrapDir, "artifacts", "stage2.abyc");
    const stage2Bytes = fs.readFileSync(stage2Path);
    const stage2Sha = crypto.createHash("sha256").update(stage2Bytes).digest("hex");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "abuya-native-test-"));
    try {
      // 1. Native VM runs stage2.abyc to recompile bootstrap/compiler.aby -> native-stage3.abyc
      const nativeStage3 = path.join(tmpDir, "native-stage3.abyc");
      const out = execFileSync(
        nativeBin,
        [stage2Path, path.join(bootstrapDir, "compiler.aby"), nativeStage3],
        { cwd: rootDir, encoding: "utf-8" },
      );
      assert.ok(out.includes("ABUYA_SELF_HOST_OK"));
      const nativeStage3Bytes = fs.readFileSync(nativeStage3);
      const nativeStage3Sha = crypto.createHash("sha256").update(nativeStage3Bytes).digest("hex");
      assert.equal(nativeStage3Sha, stage2Sha, "Native C VM self-compilation must match stage2.abyc bit-for-bit");

      // 2. Native VM runs stage2.abyc with --c to emit standalone C99, compiles with gcc, and runs native binary
      const indepC = path.join(tmpDir, "indep.c");
      const indepBin = path.join(tmpDir, "indep_bin");
      execFileSync(
        nativeBin,
        [stage2Path, path.join(rootDir, "examples", "abuya_independent.aby"), indepC, "--c"],
        { cwd: rootDir, encoding: "utf-8" },
      );
      execFileSync(
        "gcc",
        ["-O2", `-I${path.join(rootDir, "runtime")}`, indepC, path.join(rootDir, "runtime", "abuya_rt.c"), "-lm", "-o", indepBin],
        { cwd: rootDir, encoding: "utf-8" },
      );
      let exitCode = 0;
      let binOut = "";
      try {
        binOut = execFileSync(indepBin, [], { encoding: "utf-8" });
      } catch (e: unknown) {
        const err = e as { status?: number; stdout?: Buffer | string };
        exitCode = err.status ?? 0;
        binOut = String(err.stdout ?? "");
      }
      assert.equal(exitCode, 45, "Compiled C99 binary of abuya_independent.aby should return 45");
      assert.ok(binOut.includes("Wiye mar Abuya: ABUYA v0.1.0"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
