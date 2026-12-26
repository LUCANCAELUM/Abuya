# ABUYA — Phase 8: Developer Ecosystem, Build System, LSP, Formatter, Debugger & Governance

**Specification Version:** `0.1.0`  
**Phase:** `PHASE 8 · COMPLETE`  
**Module(s):** `src/abuya/lang/pkg.ts`, `src/abuya/lang/formatter.ts`, `src/abuya/lang/lsp.ts`, `src/abuya/lang/debugger.ts`, `src/TerminologyRegistry.ts`, `src/abuya/TerminologyRegistry.ts`, `src/cli.ts`, `src/server.ts`, `tests/abuya_lang.test.ts`  

---

## 1. Objectives & Ecosystem Completeness

Phase 8 delivers production developer tooling and formal linguistic governance around the core `.aby` compiler:

1. **Build System & Package Manager (`Abuya.toml` / `Abuya.lock`):**
   - `parseAbuyaToml` / `serializeAbuyaToml` manage package identity (`name`, `version`, `edition`, `entry`, `targets`), allowed capability sets, and dependency declarations.
   - `generateAbuyaLockfile` & `verifyAbuyaLockfile` compute deterministic SHA-256 checksums for manifest integrity and reproducible builds (`buildAbuyaProject`).
2. **Deterministic Formatter (`formatAbuya`):**
   - Enforces 4-space indentation, NFC normalization outside string literals/comments, tight morphological prefixes (`^x`, `&x`, `&!x`), and normalized spacing around `->`, `=>`, `|>`, `:`, `,`, and `;`.
3. **Language Server (`AbuyaLspServer`):**
   - Supports `didOpen`, `didChange`, zero-indexed `LspDiagnostic[]`, `hover` (showing inferred type, `OwnershipState`, effects, and `TerminologyRegistry` validation status), `completion`, `documentSymbol`, and document formatting.
4. **Time-Travel Debugger & Profiler (`AbuyaDebuggerProfiler`):**
   - Attaches `VmTraceHook` to `RegisterVm` to capture step-by-step register and memory snapshots (`getSnapshotAt`), function/IP breakpoints (`addBreakpoint`), per-opcode execution histograms, per-function step counts, call counts, deterministic drop counts, and peak live bytes.
5. **Linguistic Governance (`TerminologyRegistry.ts`):**
   - Separates unverified Dholuo lexical proposals (`Pending` / `provisional`) from compiler conventions (`formal_convention`) with auditable status transitions (`Pending -> Approved | Rejected`).

---

## 2. CLI & HTTP API Surface

- **CLI (`src/cli.ts`):** Supports `.aby` files natively in `check` (`rang`), `fmt` (`chan`), `build` (`ger` -> `.abyc` / `.wasm` / LLVM IR), `run` (`ring`), and `aby-terminology`.
- **Playground Server (`src/server.ts`):** Exposes `/api/terminology`, `/api/terminology/status`, `/api/abuya/spec`, `/api/abuya/run`, `/api/abuya/format`, `/api/abuya/lsp`, `/api/abuya/debug`, and `/api/abuya/build`.

---

## 3. Verification Criteria

- Automated test suite (`tests/abuya_lang.test.ts`, run via `npm test`) verifies all 8 phases end-to-end.
- TypeScript build (`npm run build`) and type-check lint (`npm run lint`) complete with zero errors.
