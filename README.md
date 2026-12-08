# ABUYA — Independent Programming Language & Compiler Architecture

> **Specification Version:** `0.1.0` (December 2026)  
> **Primary Human Language:** Dholuo  
> **Source / Bytecode / Manifest:** `.aby` · `.abyc` · `Abuya.toml` · `Abuya.lock`  
> **Compiler Pipeline:** Single-Source-of-Truth Frontend (`Lexer -> Parser -> Semantic Analyzer & EffectScopeStack -> AbuyaMIR`) targeting **Register VM (`.abyc`)**, **WebAssembly**, and **LLVM IR**

ABUYA is an independent, statically checked, Dholuo-inspired general-purpose programming language with explicit ownership (`^`, `&`, `&!`), capability-scoped effect sets (`!{pure, mut, io, net, sys, clock, unsafe}`), algebraic data types (`Result<T, E> = Yie(T) | Ketho(E)`), structured `miyo` coroutines, deterministic region-based memory destruction, and a single authoritative compiler pipeline.

---

## Contents

- [Architectural invariants](#architectural-invariants)
- [Linguistic policy & TerminologyRegistry](#linguistic-policy--terminologyregistry)
- [Language overview (`.aby`)](#language-overview-aby)
- [Ownership, EffectScopeStack & Memory Model](#ownership-effectscopestack--memory-model)
- [8-Phase Specification Roadmap](#8-phase-specification-roadmap)
- [Core Compiler & Tooling Modules](#core-compiler--tooling-modules)
- [Getting Started](#getting-started)
- [Command-Line Interface](#command-line-interface)
- [HTTP & Playground API](#http--playground-api)
- [Project Structure](#project-structure)
- [Testing & Verification](#testing--verification)
- [Security & Capabilities](#security--capabilities)
- [ABUYA Dholuo-Native Toolchain (`0.2.0-dholuo` · `.abu`)](#abuya-dholuo-native-toolchain-020-dholuo--abu)
- [License](#license)

---

## Architectural invariants

ABUYA transitions from a multi-engine prototype to an independent language built around one authoritative compiler pipeline:

1. **Single authoritative frontend:** Lexing, parsing, semantic checking, ownership/effect validation, and `AbuyaMIR` lowering live in one canonical frontend.
2. **Single-source-of-truth IR:** Every backend—the Register VM (`.abyc`), WebAssembly (`wasm`), and LLVM IR (`llvm`)—consumes the same validated and optimized `AbuyaMIR`. No backend defines independent semantics.
3. **No independent JS execution of `.aby`:** `.aby` programs in both the CLI and Web Playground execute strictly through the authoritative compiler + MIR + Register VM pipeline (`/api/abuya/*`), never via an independent JS evaluator.
4. **No tracing GC required:** Ordinary statically owned values follow lexical scope ownership and deterministic `DROP` emission.
5. **Explicit capability boundaries:** Side effects (`!{mut}`, `!{io}`, `!{net}`, `!{sys}`, `!{clock}`, `!{unsafe}`) are checked at compile time via `EffectScopeStack` and enforced at runtime by `CapabilitySet`.
6. **UTF-8 & Unicode NFC:** Source files are UTF-8; identifiers are compared using Unicode NFC normalization while string literals preserve exact codepoints.

---

## Linguistic policy & TerminologyRegistry

Dholuo's ATR vowel harmony and lexical tone are genuine linguistic properties, but assigning ownership or mutability silently via vowel harmony or tone would misrepresent Dholuo grammar. Accordingly:

- **Tone diacritics** are never required to parse or disambiguate identifiers.
- **ATR allomorphs** (such as `chwech` / `chwêch` / `chwɛch`) normalize to the same canonical keyword without silently changing semantics.
- **Ownership and effects** are always written explicitly (`^`, `&`, `&!`, `!{...}`).
- **Terminology validation** is tracked programmatically in `src/TerminologyRegistry.ts` (`LanguageToken`, `TokenStatus`) and `src/abuya/TerminologyRegistry.ts`:

| Construct | Proposed Meaning | Status | Notes |
|---|---|---|---|
| `chwech` | Binding / declaration | `Pending` | Architectural proposal awaiting native Dholuo review |
| `nyiso` | Conditional / pattern selection | `Pending` | Used for branching and exhaustive ADT matching |
| `dwoko` | Return from function | `Pending` | Control-flow return |
| `miyo` | Coroutine / actor stream | `Pending` | Declares lazy `Stream<T>` / coroutine functions |
| `Yie` | Successful `Result<T, E>` constructor | `Pending` | Paired with `Ketho(E)` |
| `Ketho` | Error/failure `Result<T, E>` constructor | `Pending` | Paired with `Yie(T)` |

All other language surface terminology entries and diagnostic catalogs reside in `terminology/vocabulary.json` and `terminology/messages.json`.

---

## Language overview (`.aby`)

See `examples/abuya_independent.aby` for a complete runnable program:

```abuya
type Result<T, E> = Yie(T) | Ketho(E);

function double_pure(n: I64) -> I64 !{pure} {
    dwoko n * 2;
}

function accumulate(&!total: I64, delta: I64) -> I64 !{mut} {
    chwech acc: I64 = total;
    acc += delta;
    dwoko acc;
}

miyo emit_steps() -> Stream<I64> !{pure} {
    yield 10;
    yield 20;
    yield 30;
}

function run_demo(&label: String) -> I64 !{mut, io} {
    chwech ^res: Result<I64, String> = Yie(21);
    chwech doubled: I64 = nyiso res {
        Yie(v) => v |> double_pure(),
        Ketho(err) => 0
    };
    chwech ^steps = emit_steps();
    chwech count: I64 = len(steps);
    chwech updated: I64 = accumulate(doubled, count);
    print(label, updated);
    dwoko updated;
}

chwech ^title: String = "ABUYA v0.1.0";
chwech final_score: I64 = run_demo(&title);
print("Result:", final_score);
```

Core `.aby` features implemented in `src/abuya/lang/`:

- **Types & ADTs:** Signed/unsigned integers (`I8`–`I128`, `U8`–`U128`), floats (`F32`, `F64`), `Bool` (`adiera`, `ma adiera`), `Char`, `String`, `Unit`, `Never`, compound collections (`Array`, `List`, `Map`, `Set`, `Tuple`, `Stream`, `Actor`), and generic sum types (`Result<T, E>`, `Option<T>`).
- **Exhaustive `nyiso` matching:** Verifies variant coverage (`E_NON_EXHAUSTIVE`) over algebraic data types.
- **Pipelines (`|>`):** Left-to-right stage threading (`x |> fn(...)`).
- **Coroutines (`miyo` / `yield`):** Structured `Stream<T>` execution on the Register VM actor/coroutine scheduler.

---

## Ownership, EffectScopeStack & Memory Model

- **Explicit Ownership & Borrowing:**
  - `^value` transfers ownership (`Move` for non-`Copy` types such as `String`, caught by `E_DOUBLE_MOVE` / `E_USE_AFTER_MOVE`).
  - `&value` creates a shared immutable borrow; `&!value` creates an exclusive mutable borrow (`E_CONFLICT_BORROW` rejects simultaneous exclusive and shared borrows).
- **`EffectScopeStack` Mutation Enforcement:**
  - Both `AbuyaSemanticAnalyzer` (`src/abuya/lang/sema.ts`) and the `.abu` `Analyzer` (`src/abuya/semantic.ts`) maintain an explicit `EffectScopeStack` tracking active `EffectSet` capabilities across functions and nested blocks.
  - Identifier assignments (`=`, `+=`, `-=`, `*=`, `/=`, index/member mutations) check `effectScopeStack.has("mut")`. Attempting mutation inside `!{pure}` or `!{io}` without `mut` emits a compile-time diagnostic (`E_EFFECT_PURE` / `E_EFFECT_MUT`).
  - Calling effectful functions from a more restricted scope emits `E_EFFECT_CALL`.
- **Deterministic Destruction:**
  - `RegionMemoryManager` (`src/abuya/lang/runtime.ts`) tracks allocations and lexical `DROP` instructions emitted during MIR lowering, verifying zero live handles at program termination.

---

## 8-Phase Specification Roadmap

Every subsystem is formally specified in `docs/` and mirrored programmatically in `src/abuya/lang/spec.ts`:

| Phase | Specification | Document |
|---|---|---|
| Phase 1 | Language Specification, Lexical Rules & Morphological Semantics | `docs/ABUYA_PHASE1_SPEC.md` |
| Phase 2 | UTF-8/NFC Lexer, AST & Pratt Parser | `docs/ABUYA_PHASE2_SPEC.md` |
| Phase 3 | Semantic Analyzer, Type Checker & `EffectScopeStack` | `docs/ABUYA_PHASE3_SPEC.md` |
| Phase 4 | `AbuyaMIR` & SSA Optimization Passes | `docs/ABUYA_PHASE4_SPEC.md` |
| Phase 5 | Register Bytecode (`.abyc`), WebAssembly & LLVM IR Codegen | `docs/ABUYA_PHASE5_SPEC.md` |
| Phase 6 | Runtime System, Deterministic Region Memory & `CapabilitySet` | `docs/ABUYA_PHASE6_SPEC.md` |
| Phase 7 | Standard Library (`core.*`), FFI & `Abuya.toml` / `Abuya.lock` Package System | `docs/ABUYA_PHASE7_SPEC.md` |
| Phase 8 | Language Server (LSP), Formatter & VM Debugger/Profiler | `docs/ABUYA_PHASE8_SPEC.md` |

See `docs/ABUYA_SPEC_ROADMAP.md` and `docs/ABUYA_ARCHITECTURE.md` for the full architectural overview.

---

## Core Compiler & Tooling Modules

All 11 subsystems of the independent `.aby` architecture live under `src/abuya/lang/` (re-exported via `src/abuya/lang/index.ts`):

1. **Specification (`spec.ts`):** Language identity, Pratt precedence table, formal EBNF grammar, and 8-phase metadata.
2. **Lexer (`lexer.ts`):** UTF-8 validation, NFC identifier normalization, byte/scalar/grapheme spans, ATR & tone metadata, and explicit `^`/`&`/`&!` markers.
3. **AST & Pratt Parser (`ast.ts`, `parser.ts`):** ADTs, generics, effect signatures, `chwech`, `nyiso`, `dwoko`, `miyo`, and pipelines.
4. **Semantic Analyzer (`sema.ts`):** Type checking, move/borrow tracking, `EffectScopeStack` capability enforcement, and `nyiso` exhaustiveness.
5. **MIR & Optimizer (`mir.ts`):** CFG lowering, constant folding, and dead-code elimination.
6. **Codegen & Register VM (`codegen.ts`, `vm.ts`):** Binary `.abyc` bytecode serializer/disassembler, WebAssembly (`wasm`/`wat`), LLVM IR emitter, and Register VM.
7. **Runtime & Memory (`runtime.ts`):** `RegionMemoryManager`, `ActorScheduler`, and `CapabilitySet`.
8. **Standard Library & FFI (`stdlib_ffi.ts`):** Capability-gated `core.io`, `core.math`, `core.text`, `core.collections`, `core.result`, `core.sys`, and custom host FFI registration.
9. **Package & Build System (`pkg.ts`):** `Abuya.toml` parser/serializer, SHA-256 `Abuya.lock` generator/verifier, and unified `compileAndRunAbuya` / `buildAbuyaProject` pipeline.
10. **LSP & Formatter (`lsp.ts`, `formatter.ts`):** Diagnostics, hover with validation status, document symbols, completions, and canonical `.aby` formatting.
11. **Debugger & Profiler (`debugger.ts`):** `AbuyaDebuggerProfiler` capturing per-step register snapshots, breakpoints, opcode counts, call counts, and `DROP` telemetry.

---

## Getting Started

### Requirements

- **Node.js 20+** (runs the TypeScript compiler pipeline, CLI, test suite, and Playground server via `tsx`)
- **LLVM 14+** (`llvm-as`, `opt`, `lli`, `clang`) — optional, for native LLVM verification on `--target llvm --verify`
- **Rust / Cargo 1.75+** — optional, for the multi-crate Rust compiler workspace in `rust/`

### Installation & Running

```bash
npm install

# Run the independent .aby showcase on the Register VM
npm run abuya -- run examples/abuya_independent.aby

# Static semantic, ownership & EffectScopeStack check
npm run abuya -- check examples/abuya_independent.aby

# Build .abyc bytecode, WebAssembly (.wasm), or LLVM IR
npm run abuya -- build examples/abuya_independent.aby --target wasm
npm run abuya -- build examples/abuya_independent.aby --target llvm

# Format .aby source
npm run abuya -- fmt examples/abuya_independent.aby

# Inspect TerminologyRegistry validation report
npm run abuya -- aby-terminology

# Start the Web Playground IDE on http://localhost:3000
npm run dev
```

---

## Command-Line Interface

`src/cli.ts` supports both the `.aby` independent pipeline and legacy `.abu` commands (with Dholuo and English command aliases):

| Command | Action |
|---|---|
| `abuya run <file.aby\|file.abu>` (`ring`) | Execute `.aby` via MIR + Register VM, or `.abu` via Interpreter / `--vm` |
| `abuya check <file.aby\|file.abu>` (`rang`) | Run static type, ownership, and `EffectScopeStack` verification |
| `abuya build <file> --target wasm\|llvm\|c\|ssa` (`ger`) | Emit `.abyc`, `.wasm`, LLVM IR, C99, or SSA CFG |
| `abuya fmt <file> [--write]` (`chan`) | Format `.aby` or `.abu` source (`--check` supported for `.abu`) |
| `abuya test <file.abu> [tests.abu]` (`pim`) | Run `@test` assertion suites |
| `abuya lint <file.abu>` (`ndik`) | Lint Dholuo style and idioms |
| `abuya ssa <file.abu>` | Emit SSA CFG with `phi` nodes |
| `abuya dis <file.abu>` (`pogo`) | Disassemble `.abu` VM bytecode |
| `abuya repl` (`nyasaye`) | Start the interactive REPL |
| `abuya terms` (`weche`) | List `terminology/vocabulary.json` entries |
| `abuya aby-terminology` | Print `TerminologyRegistry` validation report |
| `abuya gwedo [topic]` | Display CLI documentation |

---

## HTTP & Playground API

`src/server.ts` serves the Monaco-based Playground IDE on `http://0.0.0.0:3000` along with the authoritative compiler endpoints:

- `GET /api/abuya/spec` — Language identity, Pratt precedence table, EBNF, and 8 phase specs
- `GET /api/abuya/phases` — Phase 1–8 specification summaries
- `POST /api/abuya/run` — Compile and execute `.aby` through `AbuyaMIR` -> Register VM / WASM / LLVM IR
- `POST /api/abuya/format` — Format `.aby` source
- `POST /api/abuya/lsp` — Diagnostics, symbols, hover, and completions
- `POST /api/abuya/debug` — Step snapshots, breakpoints, and profiler report
- `POST /api/abuya/build` — Build from `Abuya.toml` manifest and produce `Abuya.lock`
- `GET /api/terminology` & `POST /api/terminology/status` — Inspect or update construct validation status
- `POST /api/phase1/analyze` — Morphological, ownership (`^`, `&`, `&!`), and `!{...}` scope analyzer
- `POST /run`, `/compile`, `/debug`, `/test`, `/ndik`, `GET /api/docs` — Playground routes for `.abu` programs and reference docs

---

## Project Structure

```text
.
├── Abuya.toml                  # Root package manifest (entry = examples/abuya_independent.aby)
├── Abuya.lock                  # Reproducible SHA-256 package lockfile
├── package.json                # Scripts (dev, build, start, lint, abuya, test)
├── docs/
│   ├── ABUYA_ARCHITECTURE.md   # Single-core architecture overview
│   ├── ABUYA_SPEC_ROADMAP.md   # 8-phase engineering roadmap
│   └── ABUYA_PHASE1_SPEC.md .. ABUYA_PHASE8_SPEC.md
├── examples/
│   ├── abuya_independent.aby   # Independent .aby showcase program
│   ├── abuya_architecture.abu  # .abu architecture demo & test suite
│   └── acceptance.abu          # .abu acceptance demo & test suite
├── public/
│   ├── monaco-abuya.js         # Monaco syntax highlighting & IntelliSense
│   ├── prism-abuya.js          # Prism grammar definitions
│   └── browser-compiler.js     # Client-side compiler utilities for legacy .abu mode
├── rust/                       # Multi-crate Rust compiler workspace (lexer, parser, hir, sema, mir, vm, wasm, llvm, rt, lsp, cli)
├── src/
│   ├── TerminologyRegistry.ts  # LanguageToken / TokenStatus registry (Pending, Approved, Rejected)
│   ├── cli.ts                  # Unified ABUYA CLI
│   ├── server.ts               # Express playground server & API endpoints
│   ├── repl.ts                 # REPL launcher
│   └── abuya/
│       ├── TerminologyRegistry.ts
│       ├── morphological.ts    # Phase 1 morphological & effect checker
│       ├── semantic.ts         # .abu semantic analyzer with EffectScopeStack
│       ├── lang/               # Core .aby compiler & runtime pipeline
│       │   ├── index.ts
│       │   ├── spec.ts
│       │   ├── lexer.ts
│       │   ├── ast.ts
│       │   ├── parser.ts
│       │   ├── sema.ts
│       │   ├── mir.ts
│       │   ├── codegen.ts
│       │   ├── vm.ts
│       │   ├── runtime.ts
│       │   ├── stdlib_ffi.ts
│       │   ├── pkg.ts
│       │   ├── lsp.ts
│       │   ├── formatter.ts
│       │   └── debugger.ts
│       └── ...                 # .abu interpreter, VM, SSA, compiler, debugger, linter
├── terminology/
│   ├── vocabulary.json         # Dholuo vocabulary registry & Phase 1 construct table
│   └── messages.json           # Diagnostic message catalog
├── tests/
│   └── abuya_lang.test.ts      # Compiler, VM, EffectScopeStack, Phase 1–8 & pkg test suite
└── abuya/                      # Legacy Python parser/interpreter reference (retained until retired)
```

---

## Testing & Verification

```bash
# Run TypeScript typechecking
npm run lint

# Compile TypeScript to dist/
npm run build

# Run the full test suite (Lexer, Parser, Sema/EffectScopeStack, MIR, VM, WASM, LLVM, Runtime, FFI, Pkg, LSP, Formatter, Debugger, TerminologyRegistry)
npm test
```

---

## Security & Capabilities

- Filesystem, network, clock, and unsafe operations are capability-gated (`CapabilitySet`) and denied unless declared in source effects and granted by the host/manifest (`Abuya.toml` `[capabilities]`).
- The Playground runs with a restricted `pure`, `mut`, `io` capability set and enforces request size and execution step limits.
- These controls provide bounded execution defaults, not an independently audited multi-tenant OS sandbox.

---

## ABUYA Dholuo-Native Toolchain (`0.2.0-dholuo` · `.abu`)

- **Version:** `0.2.0-dholuo`
- **Source extension:** `.abu`
- **Runtimes & Compilers:** TypeScript Tree-Walking Interpreter, Bytecode VM (full parity), Python Reference, Conforming Rust Lexer/Parser, Real LLVM-Validated Backend, C99, SSA CFG, and In-Browser Compiler (WASM, WAT, SSA, C99, LLVM IR)
- **Primary design goal:** unite authentic Dholuo linguistic morphology with a deterministic, high-throughput, capability-sandboxed language architecture.

**ABUYA (Algorithmic BI-tonal Unified Yield Architecture)** is a Dholuo-native programming language and toolchain. Its syntax, type/effect morphology, control-flow primitives, coroutine streaming, actor concurrency, and multi-target compilers directly embody each letter of its name:

- **A — Algorithmic:** Control flow, recursion, and deterministic state transitions are expressed using idiomatic Dholuo structures (`chwech` sequence blocks, `nyiso`/`ka` conditional branches, and `dwoko`/`kuom`/`kinde`/`kendo` iterations) lowered into an explicit Static Single-Assignment (SSA) control-flow graph with `phi` merge nodes.
- **B — Bi-tonal:** Draws directly from Dholuo's lexical tone (High tone `á`, `é`, `í`, `ó`, `ú` vs. Low tone `à`, `è`, `ì`, `ò`, `ù`) and ATR (Advanced Tongue Root) vowel harmony (`+ATR` close `ê`, `î`, `ô`, `û`, `ē`, `ī`, `ō`, `ū` vs. `-ATR` open `ë`, `ï`, `ö`, `ü`, `ɛ`, `ɔ`, `ɩ`, `ʋ`) as compile-time semantic modifiers—encoding immutability/ownership and pure vs. side-effecting function scopes directly in identifier morphology without verbose keywords.
- **U — Unified:** Merges imperative execution, declarative data pipelines (`|>` pipeline operator with `yiero`, `loko_gi`, `kaw`, `chok`, `chwech`), and actor-style concurrency (`ja_tich`, `or_ni`, `yud_ka`, `@node` registry for local actors and HTTP endpoints) under one cohesive syntax.
- **Y — Yield:** Centers execution on lazy, cooperative, backpressure-aware coroutine streams driven by `miyo` (yield) and bounded consumers (`kaw`, `kuom`/`dwoko`, `tem`/`gikone` early-close cleanup) for low-resource hardware and intermittent networks.
- **A — Architecture:** Delivers capability-based sandboxing (`@arch`, `--allow-fs`/`--allow-net`), deterministic memory safety (64-bit integer overflow checks, `chik` immutability, task value isolation, and runtime data-race protection + `kiful_tich` mutexes), and multi-target compilation (`wasm`, `c`, `llvm`, `ssa`, Bytecode VM).

- `.abu` examples (`examples/acceptance.abu`, `examples/abuya_architecture.abu`) and tools (`Ndik`, `Nyis`, `Nyasaye`, `Gwedo`, `@test`) remain supported in the CLI and Playground alongside `.aby`.
- Files under `abuya/` (`lexer.py`, `parser.py`, `ast_nodes.py`, `interpreter.py`, `dump.py`) are Python reference artifacts retained for migration comparison until Rust frontend parity is finalized.
- Proposed Dholuo keywords (`chwech`, `nyiso`, `dwoko`, `miyo`, `Yie`, `Ketho`) remain `Pending` in `TerminologyRegistry` pending review by fluent Dholuo speakers.

---

## License

See `LICENSE` for license terms.
