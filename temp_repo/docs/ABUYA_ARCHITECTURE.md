# ABUYA Independent Language Architecture (`v0.1.0`)

ABUYA is structured as an independent general-purpose language architecture with explicit computational morphology, static ownership, capability-checked effects, single-source-of-truth MIR lowering, and multi-target execution.

## Subsystems & Modules

| # | Subsystem | Module | Responsibility |
| --- | --- | --- | --- |
| 0 | Terminology Registry | `src/abuya/TerminologyRegistry.ts` | Tracks `pending`, `provisional`, `verified`, `rejected`, and `formal_convention` validation statuses, ATR allomorphs, and linguistic review notes for Dholuo-inspired constructs (`chwech`, `nyiso`, `dwoko`, `miyo`, `Yie`, `Ketho`, `adiera`, `ma adiera`, `miriambo`, `^`, `&`, `&!`, `!{...}`). |
| 1 | Language Specification | `src/abuya/lang/spec.ts` | Defines `ABUYA_LANGUAGE_IDENTITY` (`.aby`, `.abyc`, `Abuya.toml`, `Abuya.lock`), primitive/compound types, 7 effect kinds, 10-level Pratt operator precedence table, formal EBNF grammar, and architectural/ownership invariants. |
| 2 | Lexer (Tokenizer) | `src/abuya/lang/lexer.ts` | Strict UTF-8 decoding (`decodeUtf8Strict`), NFC normalization for identifiers (preserving string literal contents), byte/scalar/grapheme `SourceSpan`, ATR allomorph canonicalization (`chwêch`/`chwɛch` → `Chwech`), tone metadata preservation, and explicit markers (`^`, `&`, `&!`, `!{...}`). |
| 3 | Parser & AST | `src/abuya/lang/ast.ts`, `src/abuya/lang/parser.ts` | Panic-mode error-recovering recursive-descent + 10-level Pratt expression parser supporting ADTs (`Yie`/`Ketho`), typed bindings, `nyiso` conditionals/pattern matches, `miyo` coroutines, loops (`while`, `for`, `repeat`), and pipelines (`\|>`). |
| 4 | Semantic Analyzer & Type Checker | `src/abuya/lang/sema.ts` | Checks $\Gamma; \Omega; \Lambda \vdash e : T \;!\; \epsilon$, ownership/move/borrow exclusivity (`E_USE_AFTER_MOVE`, `E_DOUBLE_MOVE`, `E_CONFLICT_BORROW`, `E_DOUBLE_EXCL_BORROW`, `E_MUT_THROUGH_SHARED`, `E_DANGLING_REF`), `!{pure}` effect safety, and ADT match exhaustiveness (`E_NON_EXHAUSTIVE`). |
| 5 | Intermediate Representation & Optimizer | `src/abuya/lang/mir.ts` | SSA-style `MirModule` lowering from validated AST with explicit scope-exit `Drop` instructions, constant folding, dead instruction elimination, and unreachable block pruning. |
| 6 | Code Generator & Register VM | `src/abuya/lang/codegen.ts`, `src/abuya/lang/vm.ts` | Single-source-of-truth emission from validated `MirModule` to `.abyc` register bytecode (`ABYC` binary), WebAssembly (WAT + `.wasm`), and LLVM IR (`.ll`); `RegisterVm` executes `.abyc` directly. |
| 7 | Runtime System & Memory Manager | `src/abuya/lang/runtime.ts` | `RegionMemoryManager` deterministic ownership tracking and scope-exit drops, `CapabilitySet` runtime boundary enforcement (`pure`, `mut`, `io`, `net`, `sys`, `clock`, `unsafe`), and `ActorScheduler` for `miyo` coroutines/actors. |
| 8 | Standard Library & FFI | `src/abuya/lang/stdlib_ffi.ts` | Core modules (`core.io`, `core.math`, `core.text`, `core.collections`, `core.result`, `core.sys`) and capability-verified `FfiRegistry`. |
| 9 | Build System & Package Manager | `src/abuya/lang/pkg.ts` | `Abuya.toml` manifest parser/serializer, deterministic SHA-256 `Abuya.lock` generation/verification, `buildAbuyaProject()`, and unified `compileAndRunAbuya()`. |
| 10 | Language Server (LSP) & Formatter | `src/abuya/lang/lsp.ts`, `src/abuya/lang/formatter.ts` | `AbuyaLspServer` (`didOpen`, `didChange`, diagnostics, hover with inferred types + ownership + `TerminologyRegistry` validation status, completion, document symbols) and deterministic `formatAbuya()`. |
| 11 | Debugger & Profiler | `src/abuya/lang/debugger.ts` | `AbuyaDebuggerProfiler` capturing time-travel register/memory snapshots, breakpoint pauses, opcode frequency histograms, call counts, and peak live memory telemetry. |
| 12 | Documentation & Test Suite | `docs/ABUYA_ARCHITECTURE.md`, `tests/abuya_lang.test.ts` | Architecture reference and end-to-end automated verification across all 12 subsystems. |
