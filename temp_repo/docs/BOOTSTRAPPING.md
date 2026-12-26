# Abuya Self-Hosting Bootstrap & Native Runtime

## Architecture

Abuya unifies one compiler core (`src/abuya/lang/*`), one C99 runtime ABI (`runtime/abuya_rt.h`, `runtime/abuya_rt.c`, `runtime/abuya_vm.c`), and pure Dholuo compiler components (`bootstrap/*.aby`).

- **Stage 0 (Host Compiler)**: Compiles Abuya source into deterministic `.abyc` register bytecode.
- **Stage 1 & Stage 2 (Fixed-Point Verification)**: `npm run bootstrap` executes `auditPureDholuoDirectory("bootstrap")` verifying `0` forbidden English keywords across all `.aby` compiler modules and asserts byte-for-byte SHA-256 equality between Stage 1 and Stage 2 `.abyc` artifacts (`bootstrap/artifacts/stage1.abyc`, `stage2.abyc`).
- **Native Execution (C99 VM)**: `npm run build:native` compiles `runtime/abuya_vm.c` and `runtime/abuya_rt.c` via `gcc -O2 -Wall -Wextra` to `bootstrap/artifacts/abuya-native`, enabling dependency-free execution of `.abyc` binaries without Node.js.
- **Unavailable Toolchains (`DRAFT`)**: Native `rustc`/`cargo`, `clang`, `llvm-as`, `opt`, `lli`, and `wasmtime` are not present on this host; LLVM IR and `.wasm` binary generation remain verified at emitter level and labeled `DRAFT` for external native linking.
