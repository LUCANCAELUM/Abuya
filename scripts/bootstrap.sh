#!/usr/bin/env bash
set -euo pipefail

echo "================================================================="
echo " ABUYA INDEPENDENCE BOOTSTRAP PIPELINE (I1 - I9)"
echo " Stage 0 (Host TS) -> Stage 1 (Dholuo) -> Stage 2 (Fixed Point)"
echo "================================================================="

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Step 1: Auditing pure Dholuo bootstrap sources..."
node -e '
const { auditPureDholuoDirectory } = require("./dist/abuya/bootstrap.js");
const path = require("path");
const res = auditPureDholuoDirectory(path.resolve("bootstrap"));
if (!res.ok) {
  console.error("Bootstrap audit FAILED: " + res.forbiddenCount + " forbidden tokens found.");
  process.exit(1);
}
console.log("Bootstrap audit OK: " + res.totalTokens + " pure Dholuo tokens, 0 foreign keywords across " + res.files.length + " modules.");
'

echo "==> Step 2: Executing bootstrap pipeline (Stage 0 -> Stage 1 -> Stage 2)..."
node -e '
const { runBootstrapPipeline } = require("./dist/abuya/bootstrap.js");
const path = require("path");
(async () => {
  const res = await runBootstrapPipeline({ rootDir: path.resolve(".") });
  if (!res.ok) {
    console.error("Bootstrap pipeline FAILED:", res.error);
    process.exit(1);
  }
  console.log("Stage 0 SHA-256:", res.manifest.stages.stage0.sha256);
  console.log("Stage 1 SHA-256:", res.manifest.stages.stage1.sha256);
  console.log("Stage 2 Fixed Point:", res.manifest.stages.stage2.identical ? "IDENTICAL (Diff 0 bytes)" : "MISMATCH");
  console.log("Status:", res.manifest.status);
})();
'

echo "==> Step 3: Verifying binary fixed point..."
cmp bootstrap/artifacts/stage1.abyc bootstrap/artifacts/stage2.abyc
echo "Fixed-point byte-for-byte verification: PASS (stage1 == stage2)"

echo "==> Step 4: Compiling standalone C99 native VM..."
gcc -O2 -Wall -Wextra -Iruntime runtime/abuya_vm.c runtime/abuya_rt.c -lm -o bootstrap/artifacts/abuya-native

echo "==> Step 5: Executing stage1.abyc on standalone C99 native VM..."
./bootstrap/artifacts/abuya-native bootstrap/artifacts/stage1.abyc

echo "==> Step 6: Verifying C ABI runtime linkage..."
ldd bootstrap/artifacts/abuya-native

echo "================================================================="
echo " ABUYA BOOTSTRAP SUCCEEDED (Criteria I1-I9 Met)"
echo "================================================================="
exit 0
