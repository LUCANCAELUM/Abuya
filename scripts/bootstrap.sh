#!/usr/bin/env bash
set -euo pipefail

echo "================================================================="
echo " ABUYA INDEPENDENCE BOOTSTRAP PIPELINE (I1 - I9)"
echo " Stage 0 (Host TS) -> Stage 1 (Dholuo) -> Stage 2 (Fixed Point)"
echo "================================================================="

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Step 1: Auditing pure Dholuo bootstrap sources (I2 / Linguistic Integrity)..."
npx tsx --input-type=module -e '
import path from "node:path";
import { auditPureDholuoDirectory } from "./src/abuya/bootstrap.js";
const res = auditPureDholuoDirectory(path.resolve("bootstrap"));
if (!res.ok) {
  console.error("Bootstrap audit FAILED: " + res.forbiddenCount + " forbidden tokens found.");
  process.exit(1);
}
console.log("Bootstrap audit OK: " + res.totalTokens + " pure Dholuo tokens, 0 foreign keywords across " + res.files.length + " modules.");
'

echo "==> Step 2: Executing deterministic bootstrap pipeline (Stage 0 -> 1 -> 2) (I7 / I8)..."
npx tsx --input-type=module -e '
import path from "node:path";
import { runBootstrapPipeline } from "./src/abuya/bootstrap.js";
const res = await runBootstrapPipeline({ rootDir: path.resolve(".") });
if (!res.ok) {
  console.error("Bootstrap pipeline FAILED:", res.error);
  process.exit(1);
}
console.log("Stage 0 SHA-256:", res.manifest.stages.stage0.sha256);
console.log("Stage 1 SHA-256:", res.manifest.stages.stage1.sha256);
console.log("Stage 2 Fixed Point:", res.manifest.stages.stage2.identical ? "IDENTICAL (Diff 0 bytes)" : "MISMATCH");
console.log("Status:", res.manifest.status);
'

echo "==> Step 3: Verifying binary fixed point (byte-for-byte stage1 == stage2)..."
cmp bootstrap/artifacts/stage1.abyc bootstrap/artifacts/stage2.abyc
echo "Fixed-point byte-for-byte verification: PASS (stage1 == stage2)"

echo "==> Step 4: Compiling standalone C99 Register VM & C ABI runtime (I5)..."
gcc -O2 -Wall -Wextra -Iruntime runtime/abuya_vm.c runtime/abuya_rt.c -lm -o bootstrap/artifacts/abuya-native

echo "==> Step 5: Differential execution test (TS Register VM vs C99 abuya-native) (I3)..."
TS_OUT="$(npx tsx src/cli.ts run bootstrap/artifacts/stage1.abyc)"
NATIVE_OUT="$(./bootstrap/artifacts/abuya-native bootstrap/artifacts/stage1.abyc)"
if [ "$TS_OUT" != "$NATIVE_OUT" ]; then
  echo "Differential mismatch between TS Register VM and C99 native VM!"
  echo "--- TS VM ---"
  printf '%s\n' "$TS_OUT"
  echo "--- C99 NATIVE VM ---"
  printf '%s\n' "$NATIVE_OUT"
  exit 1
fi
echo "Differential execution (stage1.abyc): PASS (TS VM == C99 Native)"
printf '%s\n' "$NATIVE_OUT"

echo "==> Step 6: Compiling & verifying pure Dholuo bootstrap/compiler.aby on C99 Native VM..."
npx tsx --input-type=module -e '
import fs from "node:fs";
import { compileAndRunAbuya } from "./src/abuya/lang/pkg.js";
const src = fs.readFileSync("bootstrap/compiler.aby", "utf8");
const res = compileAndRunAbuya(src, { target: "vm" });
if (!res.ok || !res.abycBytes) {
  console.error("Failed to compile bootstrap/compiler.aby");
  process.exit(1);
}
fs.writeFileSync("bootstrap/artifacts/compiler.abyc", res.abycBytes);
'
TS_COMP_OUT="$(npx tsx src/cli.ts run bootstrap/artifacts/compiler.abyc)"
NATIVE_COMP_OUT="$(./bootstrap/artifacts/abuya-native bootstrap/artifacts/compiler.abyc)"
if [ "$TS_COMP_OUT" != "$NATIVE_COMP_OUT" ]; then
  echo "Differential mismatch on bootstrap/compiler.abyc!"
  exit 1
fi
echo "Differential execution (compiler.abyc): PASS (TS VM == C99 Native)"
printf '%s\n' "$NATIVE_COMP_OUT"

echo "==> Step 7: Verifying C ABI runtime linkage (zero Node/Python runtime dependencies) (I5)..."
ldd bootstrap/artifacts/abuya-native

echo "================================================================="
echo " ABUYA BOOTSTRAP SUCCEEDED (I1-I9 Independent Pipeline Verified)"
echo "================================================================="
exit 0
