# ABUYA — Algorithmic Bi-tonal Unified Yield Architecture

> **Version:** `0.2.0-dholuo` (Spec `v1.0.0`)  
> **Primary Source Language:** 100% Authentic Dholuo (Luo)  
> **File Extensions & Artifacts:** `.aby` (primary) · `.abu` (legacy/testing) · `.abyc` (register bytecode) · `.wasm` (WebAssembly) · `.ll` (LLVM IR) · `Abuya.toml`  
> **Compiler Pipeline:** Unified Single-Core Compiler (`Lexer -> Pratt Parser -> Semantic Analyzer & EffectScopeStack -> SSA AbuyaMIR`) targeting **Register VM (`.abyc`)**, **C99 Native VM**, **WebAssembly (`.wasm`)**, and **LLVM IR (`.ll`)**  
> **IDE & Toolchain:** Abuya Studio Desktop (Electron) & Web IDE (Monaco + Monarch + Lolwe-Dusk Theme + Puonjruok Docs + Three.js 3D Emblem + XTerm PTY)

---

## Try Abuya in 60 Seconds

1. **Install the VS Code extension:** Search **Abuya (Dholuo Programming Language)** (`CALLIDUSHUMANUS.abuya-lang`) in the VS Code Marketplace for instant `.aby`/`.abu` syntax highlighting and full LSP diagnostics, hover docs, and autocomplete.
2. **Download the standalone native runtime** (zero Node.js or Python required) from [GitHub Releases (`v0.2.0`)](https://github.com/LUCANCAELUM/Abuya/releases/tag/v0.2.0):
   - Linux x86_64: `abuya-native` (`chmod +x abuya-native`)
   - Windows x86_64: `abuya-native.exe`
3. **Create `hello.aby`:**
   ```abuya
   tich main() -> Namba64 !{nyis} {
       nyis("Misawa, Piny!");
       dwoko 0;
   }
   ```
4. **Run the self-hosted compiler bytecode natively:**
   ```bash
   ./abuya-native stage1.abyc
   ```

---

## 1. Introduction: The ABUYA Acronym Deconstructed

**ABUYA** is an independent, statically typed, memory-safe, capability-secure systems and general-purpose programming language whose computational model is rooted in the phonological, morphological, and syntactic structures of **Dholuo**.

The name **ABUYA** defines the five architectural pillars of the language:

```text
     A — Algorithmic    (Expression-oriented SSA Control Flow & Deterministic Transitions)
     B — Bi-tonal       (Tone & ATR Morphological Semantics, Ownership Sigils & Effect Scopes)
     U — Unified        (Imperative, Functional Dataflow, Actor Concurrency & Multi-Target IR)
     Y — Yield          (First-Class Cooperative Coroutines, Reactive Streams & Backpressure)
     A — Architecture   (Capability Sandboxing, Region Memory Safety & Self-Hosting Toolchain)
```

### A — Algorithmic
* **Expression-Oriented Control Flow:** Every statement, block, and conditional branch resolves to a typed value.
* **SSA Mid-Level IR (`AbuyaMIR`):** Lowers directly into Static Single Assignment basic blocks with predecessor/successor edges, dominance computation, and $\phi$ (phi) merge nodes.
* **Core Control Constructs:** `chwech` (creation/ownership binding), `ka ... to_ka ... to` (conditionals), `pimo ... kaka_ni` (exhaustive pattern matching), `kinde` / `kuom ... e` / `kendo` (loops), and `dwoko` / `dok` (return).
* **Deterministic Optimization Passes:** Constant Folding, Dead-Code Elimination (DCE), and Copy Propagation across basic blocks.

### B — Bi-tonal
* **Morphological Ownership & Mutability:** Embedded directly into prefix and sigil morphology:
  * `^val` / `ma_x`: Ownership transfer (**Move** semantics; duplicate moves trigger `E_DOUBLE_MOVE` / `E_USE_AFTER_MOVE`).
  * `&val`: Shared immutable borrow (**Borrow**).
  * `&!val`: Exclusive mutable borrow (**MutBorrow**).
* **Tone & +ATR/-ATR Harmony Resilience:** The UTF-8 lexer accepts both unaccented ASCII spellings and canonical tonal/ATR Unicode allomorphs (e.g., `chwech` / `chwêch` / `chwɛch`, `nyiso` / `nyîso` / `nyïso`, `dwoko` / `dwôko` / `dwɔkɔ`, `miyo` / `mîyo` / `mïyo`) with **Unicode NFC normalization**.
* **Capability Effect Scopes (`!{...}`):** Functions declare explicit side-effect capabilities: `!{ler}` (pure), `!{lok}` (mutation), `!{nyis}` (console/stream output), `!{sawa}` (clock/time), `!{neno}` (UI/UX & accessibility), `!{sim}` (device sensors), `!{mbui}` (networking), `!{kanyo}` (storage), `!{rieko}` (AI vectors), and `!{yath}` (bioinformatics).

### U — Unified
* **Multi-Paradigm Synthesis:** Functional pipelines (`|>`), imperative mutable bindings (`ket`), algebraic data types (`Duoko<T, E> = Yie(T) | Ketho(E)`, `Yiero<T> = Nitie(T) | Onge`), and cooperative concurrency.
* **Single Authoritative IR:** Register VM bytecode (`.abyc`), C99 native runtime execution, WebAssembly (`.wasm`), and LLVM IR (`.ll`) all lower from the same `AbuyaMIR`.
* **100% Pure Dholuo Enforcement:** Source programs strictly use Dholuo vocabulary; English keyword placeholders (`function`, `let`, `if`, `while`, `return`, `class`, `import`) are rejected with `E_PURE_DHOLUO` and automatic IDE/CLI quick-fixes via `keyword_map.json`.

### Y — Yield
* **First-Class Coroutines (`miyo` / `chiw`):** Lazy generator functions suspend without OS-thread blocking and yield typed stream items (`chiw_achiel` / `chiw_oko`):
  ```abuya
  miyo kwano_nyaka(ngato: Namba64) -> Namba64 !{lok} {
      ket i: Namba64 = 0;
      kinde i < ngato {
          miyo i;
          i = i + 1;
      }
  }
  ```
* **Async Tasks & Resource Cleanup:** `tich_machiegni` (async), `rit_nyaka` (await), and guaranteed cleanup blocks via `tem ... kawo ... gikone`.

### A — Architecture
* **Zero-GC Region Memory Safety:** Lexical ownership, borrow checking, and deterministic `DROP` instruction emission eliminate tracing garbage collection pauses.
* **Self-Hosting Bootstrap (`bootstrap/*.aby`):** Compiler modules written in pure Dholuo verify fixed-point reproducibility (`Stage 1 == Stage 2` `.abyc` SHA-256 identity) and execute on the standalone C99 Register VM (`runtime/abuya_vm.c`, `runtime/abuya_rt.c`).

---

## 2. Language Syntax, Vocabulary & Standard Library

Abuya maintains **1,000+ implemented Dholuo keywords, operators, and vocabulary entries** (`terminology/vocabulary.json`), **C standard library FFI parity**, and **200+ standard library modules and methods**.

### 2.1 Core Keywords

| Concept | Canonical Dholuo | Role in Abuya |
| :--- | :--- | :--- |
| Function | `tich` | Declares a typed function with `!{...}` effects |
| Return | `dwoko` / `dok` | Returns a value and drops local region allocations |
| Coroutine / Yield | `miyo` / `chiw` / `chiw_achiel` | Declares coroutines and yields stream items |
| Variable / Const | `ket` / `chik` / `chwech` | Mutable binding (`ket`), immutable constant (`chik`), owned binding (`chwech`) |
| Conditionals | `ka` / `to_ka` / `to` | `if` / `else if` / `else` branches |
| Pattern Match | `pimo` / `kaka_ni` | Exhaustive match on ADTs (`Duoko`, `Yiero`) and values |
| Loops | `kinde` / `kuom ... e` / `kendo` | `while`, `for ... in`, fixed repeat; `wuok` (break), `dhi_nyime` (continue) |
| Error Handling | `tem` / `kawo` / `gikone` | `try` / `catch` / `finally` blocks |
| Types & Modules | `kido` / `kido_gik` / `chik_tich` / `kel` | Structs, classes, interfaces/traits, module imports |
| Output & Logic | `nyis` / `adier` / `miriambo` / `onge` | Print output, `true`, `false`, `null`/`unit` |
| Word Operators | `moloyo` / `tin_moloyo` / `romre` / `kod` / `kata` / `ok` | `>`, `<`, `==`, `&&`, `||`, `!` |

### 2.2 Native Type System

| Abuya Type | Representation | Description |
| :--- | :--- | :--- |
| `Namba8` .. `Namba128` | Signed Int (`i8`..`i128`) | Fixed-width signed integers (`Namba64` default) |
| `Kwan8` .. `Kwan128` | Unsigned Int (`u8`..`u128`) | Unsigned counting integers |
| `Ratong32` / `Ratong64` | Float (`f32` / `f64`) | IEEE-754 floating-point numbers |
| `Wach` | UTF-8 String | Owned immutable UTF-8 string |
| `Nukta` | Unicode Scalar (`char`) | 32-bit Unicode codepoint |
| `AdierMiriambo` | Boolean (`bool`) | Accepts `adier` / `adiera` and `miriambo` |
| `Onge` / `OkBi` | Unit / Never | Zero-sized unit value / diverging bottom type |
| `Duoko<T, E>` | `Result<T, E>` | Constructors `Yie(T)` and `Ketho(E)` |
| `Yiero<T>` | `Option<T>` | Constructors `Nitie(T)` and `Onge` |
| `Chan<T>` / `Chok<T>` / `Ngado<T>` | List / Tuple / Array | Ordered sequences and contiguous buffers |
| `Kanyakla<T>` / `KanoGik<K, V>` | Set / HashMap | Unique sets and key-value dictionaries |

### 2.3 Domain Standard Libraries & C FFI

* **`@c` (C Runtime Parity):** Direct VM and native C FFI bindings including `c_printf`, `c_puts`, `c_snprintf`, `c_malloc`, `c_free`, `c_qsort`, `c_strlen`, `c_memcpy`, `c_sin`, `c_cos`, `c_sqrt`, `c_pow`, `c_time`, `c_clock`, and POSIX helpers.
* **`@yath` (`!{yath}` Bioinformatics — `examples/yath_nech.aby`):** FASTA parsing (`yath_som_fasta`), GC content (`yath_gc`), DNA-to-RNA (`yath_lok_rna`), reverse complement (`yath_kien_dna`), nucleotide difference scanning (`yath_pimo_nuk`), pairwise $p$-distance matrices (`yath_p_bor`), Neighbor-Joining Newick trees (`yath_nj`), and genomic dotplot alignment analysis.
* **`@neno` (`!{neno}` UI/UX Prototyping — `examples/neno_ui_ux.aby`):** Color palettes (`ui_rangi_kit`), WCAG 2.1 AA/AAA relative luminance contrast calculation (`ui_contrast`), modular typography scales (`ui_type_scale`), responsive layout grids (`ui_grid`), components (`ui_component`), interaction flows (`ui_flow`), accessibility scoring (`ui_a11y_score`), and semantic HTML5/Tailwind CSS export (`ui_export_tailwind`).
* **Multi-Domain App Primitives (`examples/abuya_independent.aby`):** Mobile UI (`!{neno}`), hardware sensors (`!{sim}`), HTTP/REST routing (`!{mbui}`), embedded KV store (`!{kanyo}`), and AI vector math (`!{rieko}`).

---

## 3. Compiler Pipeline & Self-Hosting Bootstrap

```text
[ Source (.aby) ]
       │
       ▼
[ 1. Lexer ]        (src/abuya/lang/lexer.ts — UTF-8, NFC, +ATR/-ATR, pure Dholuo guard)
       │
       ▼
[ 2. Pratt Parser ] (src/abuya/lang/parser.ts — Typed AST, pipelines |>, ADTs)
       │
       ▼
[ 3. Sema ]         (src/abuya/lang/sema.ts — Borrow checker, EffectScopeStack)
       │
       ▼
[ 4. AbuyaMIR ]     (src/abuya/lang/mir.ts & ssa.ts — SSA CFG, phi nodes, DROP, Copy Prop)
       │
       ├──► Register VM Bytecode (.abyc) -> TypeScript VM & C99 Native VM (runtime/abuya_vm.c)
       ├──► WebAssembly (.wasm)
       └──► LLVM IR (.ll)
```

### Fixed-Point Bootstrap & C99 Native Runtime

Compiler modules in `bootstrap/*.aby` (`lexer.aby`, `parser.aby`, `sema.aby`, `ast.aby`, `codegen.aby`, `formatter.aby`, `compiler.aby`) are written in **100% pure Dholuo** with zero borrowed English keywords (**`23,794` audited tokens, `0` foreign keywords**). The self-hosted compiler (`bootstrap/compiler.aby`, 71 compiled functions) executes natively on the standalone C99 Register VM (`abuya-native` / `abuya-native.exe`) with **zero Node.js or Python runtime dependency** and achieves byte-for-byte fixed-point identity across **Stage 1 == Stage 2 == Stage 3** (`528,077` bytes each, SHA-256 `80c384256d0e63818989c2cca1a1da3d3288fc3964292fda4d31de86eb956d6d`):

```bash
# Run full Stage 0 -> Stage 1 == Stage 2 fixed-point, C99 native compile, differential check & ldd audit
./scripts/bootstrap.sh

# Run TypeScript bootstrap fixed-point & manifest generator (uses abuya-native when present)
npm run bootstrap

# Audit bootstrap sources only
npm run abuya -- bootstrap --audit

# Compile the standalone C99 Register VM + runtime ABI to bootstrap/artifacts/abuya-native
npm run build:native

# Execute compiled .abyc bytecode natively without Node.js or Python
./bootstrap/artifacts/abuya-native bootstrap/artifacts/stage1.abyc

# Self-compile bootstrap/compiler.aby directly on the standalone native VM (Linux / Windows)
./bootstrap/artifacts/abuya-native bootstrap/artifacts/stage1.abyc bootstrap/compiler.aby bootstrap/artifacts/stage2.abyc
# Windows x86_64:
./bootstrap/artifacts/abuya-native.exe bootstrap/artifacts/stage1.abyc bootstrap/compiler.aby bootstrap/artifacts/stage2.abyc
```

Verified outputs are recorded in `bootstrap/artifacts/manifest.json` (`"status": "VERIFIED"`) alongside `stage1.abyc`, `stage2.abyc`, `abuya-native` (Linux ELF), and `abuya-native.exe` (Windows x86_64 PE).

The standalone C99 runtime (`runtime/abuya_rt.h`, `runtime/abuya_rt.c`, `runtime/abuya_vm.c`) implements in-memory allocations, FNV-1a hash maps, string/array/ADT operations, file I/O, `@yath` bioinformatics (`yath_gc`, `yath_p_bor`, `yath_som_fasta`, `yath_nj`), `@neno` contrast checking (`ui_contrast`), and direct `.abyc` execution for `ring`/`run`, `ger`/`build`, `rang`/`check`, `chan`/`fmt`, and `chako`/`bootstrap`. The pure Dholuo compiler (`bootstrap/compiler.aby`) also includes emitters for `.abyc`, C99, LLVM IR (`dho_emit_llvm`), WAT (`dho_emit_wat`), WASM bytes (`dho_emit_wasm_bytes`), and source formatting (`dho_format_source`).

> **Note:** On `src/abuya/bootstrap.ts`, `runBootstrapPipeline` automatically executes Stage 1 and Stage 2 on `abuya-native` (or `abuya-native.exe` on Windows) when available, falling back to the TypeScript `RegisterVm` otherwise. The GitHub Actions workflow (`.github/workflows/abuya_cloud_ci.yml`) compiles `abuya-native` cleanly with `gcc` on `ubuntu-latest` before running the full test suite and production build.

### Language Independence Scorecard (I1–I9)

| Criterion | Status | Proof & Verification |
| :--- | :--- | :--- |
| **I1. Single Written Spec** | **Verified** | `docs/ABUYA_PHASE1_SPEC.md`–`PHASE8_SPEC.md`, `src/abuya/lang/spec.ts`, executable tests |
| **I2. Single Compiler Core** | **Verified** | Unified pipeline (`lexer.ts -> parser.ts -> sema.ts -> mir.ts`) + pure Dholuo `bootstrap/*.aby` |
| **I3. Unified IR Multi-Backend** | **Verified** | Bytecode VM, C99 `abuya-native`, WebAssembly (`WebAssembly.compile`), LLVM IR (`DRAFT` native linking) |
| **I4. Shared Playground Core** | **Verified** | Web IDE & CLI execute against the exact same compiler/VM core via `/api/abuya/*` |
| **I5. Standalone C99 Runtime** | **Verified** | `runtime/abuya_vm.c` + `abuya_rt.c` compiled with `gcc -O2` into `abuya-native` (Linux ELF) and `abuya-native.exe` (Windows x86_64 PE); `ldd` shows only `libc`/`libm` |
| **I6. Unified `abuya` Toolchain** | **Verified** | `run`/`ring`, `check`/`rang`, `build`/`ger`, `fmt`/`chan`, `lint`/`ndik`, `test`/`pim`, `repl`, `lsp`, `bootstrap` |
| **I7. Self-Hosting Bootstrap** | **Verified** | `./bootstrap/artifacts/abuya-native` compiles `bootstrap/compiler.aby` (71 functions) across Stage 1 → Stage 2 → Stage 3 with exact differential parity |
| **I8. Reproducible Builds** | **Verified** | Byte-for-byte identical SHA-256 digests (`80c384256d0e63818989c2cca1a1da3d3288fc3964292fda4d31de86eb956d6d`, `528,077` bytes) across `stage1.abyc`, `stage2.abyc`, and `stage3.abyc` |
| **I9. Legacy Isolation** | **Verified** | Standalone `.abyc` binaries execute on `abuya-native` without Node/Python at runtime |

> **Host Toolchain Verification Boundary:** `gcc 12.2.0` and `node v22.23.5` are active and verified in this environment. External native LLVM/WASM CLI binaries (`clang`, `llvm-as`, `opt`, `lli`, `wasmtime`, `rustc`) are not installed on this host, so external LLVM native assembly execution remains marked **DRAFT** while `.wasm` bytecode validates directly via Node's `WebAssembly.compile` and native execution is verified via `abuya-native`.


---

## 4. Abuya Studio IDE

Abuya ships with **Abuya Studio**, available as both a web IDE and Electron desktop application:

* **Lolwe-Dusk Theme (`abuya-lolwe-dusk`):** Tailored Monaco palette inspired by Lake Victoria dusk (`#090E17` abyss background) that distinctly color-codes Dholuo language tokens:
  * Functions & Returns (`tich`, `dok`, `dwoko`) — Sunset Coral (`#F43F5E`)
  * Coroutines & Yield (`miyo`, `chiw`, `chiw_achiel`) — Radiant Sunset Gold (`#F59E0B`)
  * Control Flow (`ka`, `to`, `nyiso`, `pimo`, `kinde`) — Twilight Amethyst (`#C084FC`)
  * Bindings (`ket`, `chik`, `chwech`) — Lake Turquoise (`#2DD4BF`)
  * Structures & Safety (`kido`, `chik_tich`, `tem`, `kawo`) — Luminous Sky Blue (`#38BDF8`)
  * Also includes **Abuya Obsidian** (`abuya-obsidian`), **Victoria Dusk** (`abuya-victoria-dusk`), and **Kisumu Solar** (`abuya-kisumu-solar`).
* **Puonjruok & Educational Hub (`ide/src/components/Puonjruok.tsx`, `EducationalHub.tsx`):** Searchable, interactive Dholuo syntax grammar reference, formal EBNF rules, type/effect catalog, `@c`/`@yath` stdlib docs, Lolwe-Dusk palette guide, quickstart lessons, and one-click snippet insertion into the editor. Accessible from the top toolbar (**Puonjruok**), Command Palette (`Ctrl+H`), and the Docs Activity Rail panel.
* **Live Pipeline & Runtime Inspectors:**
  * Smooth pulsing animations and live stage-by-stage progress bars on **Ring (Run)** and **Ger** build toolbar buttons (`ide/src/language/buildProgress.ts`).
  * Interactive AST Explorer with JSON & SVG artifact export.
  * SSA `AbuyaMIR` and Graphviz/D3 Control Flow Graph visualizer.
  * Step Debugger (`Step Over`, `Step Into`, `Step Out`, `Continue`, line breakpoints) with live Stack/Heap Memory Allocation Graph (`MemoryAllocationGraph.tsx`) and JSON trace export.
  * Specialized Bioinformatics Genomic Dotplot & UI/UX Component Prototyping Canvas + Tailwind CSS / HTML5 exporter (`ide/src/language/uiuxExport.ts`).
* **Dholuo Diagnostics & Ndik Linter:** `errorParser.ts` and `src/abuya/ndik.ts` suggest native Dholuo naming conventions, flag foreign keywords (`E_PURE_DHOLUO`), and provide Monaco quick-fix code actions.
* **Integrated Workbench Tools:** Split-pane Monaco editor, Dholuo-labeled Command Palette, Global Search & Replace, **Keybinding Customizer Modal** (`ide/src/components/KeybindingModal.tsx` with shortcut recording, conflict detection, and JSON import/export), Git commit graph viewer + safe GitHub sync, Test Explorer, XTerm PTY shell, Process Telemetry Monitor, 3D Three.js status emblem, and OS-auto-detected cross-platform desktop installer bundles.

---

## 5. Command-Line Interface (`abuya`)

Every subcommand supports both English and Dholuo aliases:

```bash
# Execute .aby or precompiled .abyc bytecode on the Register VM
npm run abuya -- run examples/abuya_independent.aby      # alias: ring

# Static type, ownership, and effect check
npm run abuya -- check examples/abuya_independent.aby    # alias: rang

# Compile to bytecode (.abyc), WebAssembly (.wasm), LLVM IR (.ll), or C99
npm run abuya -- build examples/abuya_independent.aby --target wasm   # alias: ger
npm run abuya -- build examples/abuya_independent.aby --target llvm

# Canonical formatting & Ndik linting
npm run abuya -- fmt examples/abuya_independent.aby --write           # alias: chan
npm run abuya -- lint examples/abuya_independent.aby                  # alias: ndik

# Bootstrap fixed-point pipeline & terminology inspection
npm run abuya -- bootstrap                                            # alias: chako
npm run abuya -- terms --check                                        # alias: weche --rang

# Interactive REPL & Language Server Protocol (stdio)
npm run abuya -- repl                                                 # alias: nyasaye
npm run abuya -- lsp
```

---

## 6. Getting Started

### Prerequisites
* **Node.js 22+** (or compatible runtime with `tsx` for TypeScript compiler, CI, and IDE backend)
* **GCC 12+ / MinGW-w64 / Clang** (required for `npm run build:native`, Windows cross-builds, and `./scripts/bootstrap.sh` standalone C99 native VM compilation)
* **Modern Web Browser** (for Abuya Studio IDE & WebGL 2.0 3D Emblem)

### Installation & Running

```bash
# 1. Install dependencies
npm install

# 2. Run all test suites (50 tests across 5 test files)
npm test

# 3. Typecheck compiler, IDE, and Electron targets
npm run lint

# 4. Run full independence bootstrap, C99 native build & differential check
./scripts/bootstrap.sh

# 5. Start Abuya Studio Web IDE & Backend on http://localhost:3000
npm run dev

# 6. Production build
npm run build
```

---

## 7. Repository Structure

```text
.
├── Abuya.toml                  # Root package manifest & allowed capabilities
├── package.json                # Workspace scripts & dependencies
├── README.md                   # Project overview & reference manual
├── bootstrap/                  # Pure Dholuo self-hosting compiler sources
│   ├── ast.aby                 # AST node definitions in Dholuo
│   ├── codegen.aby             # Bytecode emitter in Dholuo
│   ├── compiler.aby            # Top-level driver in Dholuo
│   ├── formatter.aby           # Pure Dholuo code formatter
│   ├── lexer.aby               # Pure Dholuo lexer
│   ├── parser.aby              # Pratt parser in Dholuo
│   ├── sema.aby                # Type & effect checker in Dholuo
│   └── artifacts/              # Verified stage1.abyc, stage2.abyc, abuya-native(.exe) & manifest.json
├── scripts/
│   └── bootstrap.sh            # Self-hosting bootstrap verification script (I7)
├── docs/                       # Phase 1-8 architecture specs & BOOTSTRAPPING.md
├── examples/                   # Runnable pure Dholuo programs (.aby & .abu)
│   ├── abuya_independent.aby   # Multi-domain pure Dholuo showcase
│   ├── yath_nech.aby           # Bioinformatics & phylogenetic analysis showcase
│   └── neno_ui_ux.aby          # UI/UX design tokens & WCAG audit showcase
├── ide/                        # Abuya Studio Frontend (React + Vite + Monaco + Three.js)
│   └── src/
│       ├── App.tsx             # Main IDE workbench shell
│       ├── components/         # Puonjruok, EducationalHub, PipelineInspector, RuntimeInspector, etc.
│       └── language/           # abuyaMonarch.ts, abuyaTheme.ts (Lolwe-Dusk), errorParser.ts
├── language/ & terminology/    # keyword_map.json, vocabulary.json (1000+ entries), messages.json
├── runtime/                    # Standalone C99 Register VM (abuya_vm.c, abuya_rt.c, abuya_rt.h)
├── src/                        # Core Compiler, CLI & Express/WS IDE Server
│   ├── cli.ts                  # Unified CLI entry point (abuya)
│   ├── server.ts               # Development & production IDE server
│   ├── ide/                    # Workspace, git, telemetry & bootstrap API routes
│   └── abuya/
│       ├── bootstrap.ts        # Stage 0/1/2 bootstrap orchestrator & Dholuo auditor
│       ├── ndik.ts             # Ndik Dholuo style & naming linter
│       └── lang/               # Lexer, Parser, Sema, MIR/SSA, Codegen, VM, Runtime, FFI, LSP
└── tests/                      # Automated test suites (npm test)
    ├── abuya_lang.test.ts      # Compiler, SSA, Lolwe-Dusk, Puonjruok, runtime & inspector tests
    ├── abuya_lexer.test.ts     # UTF-8, NFC, +ATR/-ATR morphology & token tests
    ├── bioinformatics.test.ts  # @yath genomics & !{yath} capability tests
    ├── bootstrap.test.ts       # Pure Dholuo audit & Stage1==Stage2 fixed-point tests
    └── telemetry_git.test.ts   # Git graph, folding, symbols, WASM, Ndik & UI/UX tests
```

---

## 8. Testing & Verification

Run the full verification suite with:

```bash
npm test
npm run lint
./scripts/bootstrap.sh
```

Currently verified across **50 passing tests in 5 suites**:
* `tests/abuya_lang.test.ts`: SSA copy propagation, pure Dholuo vocabulary, 1,000+ keywords/operators, 200+ stdlib methods, C FFI execution, `E_PURE_DHOLUO` enforcement, AST SVG/JSON export, syntax highlighter classification, step debugger + memory allocation graphs, **Lolwe-Dusk** theme token rules, and **Puonjruok** snippet tokenization.
* `tests/abuya_lexer.test.ts`: Canonical keyword tokenization, `+ATR`/`-ATR` allomorphs, NFD-to-NFC normalization, tonal metadata, Unicode/IPA identifiers, ownership sigils, and byte/grapheme spans.
* `tests/bioinformatics.test.ts`: FASTA parsing, GC%, RNA transcription, reverse complement, $p$-distance matrices, Neighbor-Joining Newick synthesis, `!{yath}` capability enforcement, and genomic dotplots.
* `tests/bootstrap.test.ts`: Zero-foreign-keyword audit across `bootstrap/*.aby` (7 modules, `23,794` pure Dholuo tokens), deterministic `Stage 1 == Stage 2 == Stage 3` `.abyc` SHA-256 verification (`80c38425...`), `scripts/bootstrap.sh` check, exact differential parity between TypeScript `RegisterVm` and the standalone C99 `abuya-native` binary, and `bootstrap/compiler.aby` self-host verification (`[ABUYA_BOOTSTRAP_PASS]`).
* `tests/telemetry_git.test.ts`: Git commit lane graphs, safe remote origin handling, process telemetry aggregation, Monaco folding ranges, document symbols, WASM `__main__` compilation, `ndik` linting, OS detection, `!{neno}` WCAG/Tailwind UI/UX export, Keybinding Customizer shortcuts/conflicts/JSON round-trip, and `buildProgress` stage progression.

---

## 9. License

Abuya is open-source software licensed under the MIT License. See [LICENSE](LICENSE) for full details.
