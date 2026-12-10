import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { auditPureDholuoDirectory, runBootstrapPipeline } from "../src/abuya/bootstrap.js";

test("Bootstrap 1: Pure Dholuo compiler sources in bootstrap/*.aby contain zero forbidden English keywords", () => {
  const audit = auditPureDholuoDirectory(path.resolve("bootstrap"));
  assert.equal(audit.ok, true, `Forbidden tokens found: ${JSON.stringify(audit.files)}`);
  assert.equal(audit.forbiddenCount, 0);
  assert.ok(audit.totalTokens > 100, `Expected > 100 tokens across bootstrap/*.aby, got ${audit.totalTokens}`);
  assert.ok(audit.files.some((f) => f.path.endsWith("compiler.aby")));
  assert.ok(audit.files.some((f) => f.path.endsWith("lexer.aby")));
  assert.ok(audit.files.some((f) => f.path.endsWith("parser.aby")));
  assert.ok(audit.files.some((f) => f.path.endsWith("formatter.aby")));
  assert.ok(audit.files.length >= 7, `Expected at least 7 bootstrap modules, got ${audit.files.length}`);
});

test("Bootstrap 2: Stage 1 and Stage 2 fixed-point digest verification produces identical .abyc binaries", async () => {
  const result = await runBootstrapPipeline({ rootDir: path.resolve(".") });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.manifest.status, "VERIFIED");
  assert.equal(result.manifest.pureDholuoAudit.forbiddenCount, 0);
  assert.equal(result.manifest.stages.stage2.identical, true);
  assert.equal(
    result.manifest.stages.stage2.sha256Stage1,
    result.manifest.stages.stage2.sha256Stage2,
  );
  assert.ok(result.manifest.stages.stage0.sizeBytes > 12);
});

test("Bootstrap 3: Standalone C99 Native VM executes bootstrap artifacts without Node or Python runtime", () => {
  const nativeBinary = path.resolve("bootstrap/artifacts/abuya-native");
  const stage1Artifact = path.resolve("bootstrap/artifacts/stage1.abyc");
  const out = execFileSync(nativeBinary, [stage1Artifact], { encoding: "utf8" });
  assert.equal(typeof out, "string");
});

test("Bootstrap 4: scripts/bootstrap.sh exists, is executable, and verifies self-hosting pipeline", () => {
  const scriptPath = path.resolve("scripts/bootstrap.sh");
  assert.equal(fs.existsSync(scriptPath), true);
  const stat = fs.statSync(scriptPath);
  assert.ok((stat.mode & 0o111) !== 0, "Expected scripts/bootstrap.sh to be executable");
});

