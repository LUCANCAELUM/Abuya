# ABUYA — Complete 8-Phase Specification Index (`v0.1.0`)

| Phase | Title | Status | Specification Document | Primary Implementation |
| --- | --- | --- | --- | --- |
| Phase 1 | Formal Language Specification & Morphological Semantics | Active / Complete | `docs/ABUYA_PHASE1_SPEC.md` | `src/abuya/lang/spec.ts`, `src/TerminologyRegistry.ts`, `src/abuya/TerminologyRegistry.ts` |
| Phase 2 | Lexical Analysis, UTF-8 / NFC Normalization & Source Mapping | Complete | `docs/ABUYA_PHASE2_SPEC.md` | `src/abuya/lang/lexer.ts` |
| Phase 3 | Parser, Abstract Syntax Tree & Pratt Precedence | Complete | `docs/ABUYA_PHASE3_SPEC.md` | `src/abuya/lang/ast.ts`, `src/abuya/lang/parser.ts` |
| Phase 4 | Semantic Analysis, Ownership / Borrowing & Effect Verification | Complete | `docs/ABUYA_PHASE4_SPEC.md` | `src/abuya/lang/sema.ts` |
| Phase 5 | Intermediate Representation (ABUYA MIR), SSA Lowering & Optimization | Complete | `docs/ABUYA_PHASE5_SPEC.md` | `src/abuya/lang/mir.ts` |
| Phase 6 | Multi-Target Code Generation (`.abyc`, WebAssembly & LLVM IR) | Complete | `docs/ABUYA_PHASE6_SPEC.md` | `src/abuya/lang/codegen.ts`, `src/abuya/lang/vm.ts` |
| Phase 7 | Runtime System, Deterministic Memory, Capabilities, Actors & FFI | Complete | `docs/ABUYA_PHASE7_SPEC.md` | `src/abuya/lang/runtime.ts`, `src/abuya/lang/stdlib_ffi.ts` |
| Phase 8 | Developer Ecosystem, Build System, LSP, Formatter, Debugger & Governance | Complete | `docs/ABUYA_PHASE8_SPEC.md` | `src/abuya/lang/pkg.ts`, `src/abuya/lang/formatter.ts`, `src/abuya/lang/lsp.ts`, `src/abuya/lang/debugger.ts`, `tests/abuya_lang.test.ts` |
