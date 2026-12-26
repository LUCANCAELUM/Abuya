import assert from "node:assert/strict";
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
