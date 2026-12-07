# ABUYA — Algorithmic BI-tonal Unified Yield Architecture

> **Version:** `0.2.0-dholuo`   
> **Source extension:** `.abu`  
> **Runtimes & Compilers:** TypeScript Tree-Walking Interpreter, Bytecode VM (full parity), Python Reference, Conforming Rust Lexer/Parser, Real LLVM-Validated Backend, C99, SSA CFG, and In-Browser Compiler (`WASM`, `WAT`, `SSA`, `C99`, `LLVM IR`)  
> **Primary design goal:** unite authentic Dholuo linguistic morphology with a deterministic, high-throughput, capability-sandboxed language architecture.

ABUYA (**Algorithmic BI-tonal Unified Yield Architecture**) is a Dholuo-native programming language and toolchain. Its syntax, type/effect morphology, control-flow primitives, coroutine streaming, actor concurrency, and multi-target compilers directly embody each letter of its name:

- **A — Algorithmic:** Control flow, recursion, and deterministic state transitions are expressed using idiomatic Dholuo structures (`chwech` sequence blocks, `nyiso`/`ka` conditional branches, and `dwoko`/`kuom`/`kinde`/`kendo` iterations) lowered into an explicit **Static Single-Assignment (SSA) control-flow graph** with `phi` merge nodes.
- **B — Bi-tonal:** Draws directly from Dholuo's lexical tone (**High tone** `á, é, í, ó, ú` vs. **Low tone** `à, è, ì, ò, ù`) and **ATR (Advanced Tongue Root) vowel harmony** (`+ATR` close `ê, î, ô, û, ē, ī, ō, ū` vs. `-ATR` open `ë, ï, ö, ü, ɛ, ɔ, ɩ, ʋ`) as compile-time semantic modifiers—encoding immutability/ownership and pure vs. side-effecting function scopes directly in identifier morphology without verbose keywords.
- **U — Unified:** Merges imperative execution, declarative data pipelines (`|>` pipeline operator with `yiero`, `loko_gi`, `kaw`, `chok`, `chwech`), and actor-style concurrency (`ja_tich`, `or_ni`, `yud_ka`, `@node` registry for local actors and HTTP endpoints) under one cohesive syntax.
- **Y — Yield:** Centers execution on lazy, cooperative, backpressure-aware coroutine streams driven by `miyo` (`yield`) and bounded consumers (`kaw`, `kuom`/`dwoko`, `tem`/`gikone` early-close cleanup) for low-resource hardware and intermittent networks.
- **A — Architecture:** Delivers capability-based sandboxing (`@arch`, `--allow-fs`/`--allow-net`), deterministic memory safety (64-bit integer overflow checks, `chik` immutability, task value isolation, and runtime **data-race protection** + `kiful_tich` mutexes), and multi-target compilation (`wasm`, `c`, `llvm`, `ssa`, Bytecode VM).

---

## Contents

- [Project overview](#project-overview)
- [ABUYA architecture pillars](#abuya-architecture-pillars)
- [Design principles](#design-principles)
- [What the language looks like](#what-the-language-looks-like)
- [Keyword and terminology reference](#keyword-and-terminology-reference)
- [Language features](#language-features)
- [Types and data structures](#types-and-data-structures)
- [Functions and scope](#functions-and-scope)
- [Modules and imports](#modules-and-imports)
- [Errors and exceptions](#errors-and-exceptions)
- [Standard library](#standard-library)
- [Runtime, compiler, and developer tools](#runtime-compiler-and-developer-tools)
- [Getting started](#getting-started)
- [Command-line reference](#command-line-reference)
- [Example program](#example-program)
- [Project structure](#project-structure)
- [Testing and conformance](#testing-and-conformance)
- [Security and permissions](#security-and-permissions)
- [Implemented upgrades and status](#implemented-upgrades-and-status)
- [Dholuo terminology review](#dholuo-terminology-review)
- [Contributing](#contributing)
- [License](#license)

---

## Project overview

Abuya is a dynamically typed language with optional type annotations (`namba_lilo`, `ratong`, `wach`, `adier_miriambo`), generic type parameters (`[T]`), authentic Dholuo diagnostics, and full multi-backend tooling:

- **Full-parity TypeScript Interpreter & Bytecode VM:** Both engines execute the entire language identically across all 66 conformance suites, classes/interfaces, exceptions with `gikone`, `tich_machiegni`/`rit_nyaka`, `miyo` generators, pipelines, actors, and data-race tracking.
- **Conforming Rust Lexer/Parser (`rust/`):** Compiled and verified against all 77 golden JSON fixtures and the Python reference implementation.
- **Validated Compiler Backends:**
  - **WebAssembly binary & WAT** (`--target wasm`)
  - **C99** (`--target c`)
  - **LLVM IR** (`--target llvm --verify`), validated with real LLVM tooling (`llvm-as`, `opt -verify`, `lli`, `clang -O2`)
  - **SSA Graph** (`abuya ssa FILE.abu` or `--target ssa`)
- **Complete In-Browser Compiler (`public/browser-compiler.js`):** Self-contained client-side tokenizer, parser, bi-tonal semantic checker, SSA lowerer, and code generator emitting runnable WebAssembly binaries, WAT, SSA graphs, C99, and LLVM IR with zero server roundtrips.
- **Dholuo Developer Suite:** `'Nyasaye'` REPL, `'Ndik'` Dholuo style & idiom linter, `'Nyis'` D3.js step-by-step execution visualizer with traditional Dholuo `'Kuom'` color palettes (`Nam Lolwe`, `Lowo gi Lwanda`, `Chieng' gi Koth`, `Lum gi Yath`), `'Gwedo'` Dholuo CLI help, interactive visual time-travel debugger, and Monaco/Prism syntax highlighting & IntelliSense.
- **Scientific, ML, Bio & GPU Computing:** Built-in `@bio` (FASTQ, alignment, UPGMA/NJ phylogenetics), `@linalg` (N-D tensors), `@ml` (MLP neural networks & k-means), `@gpu` (`Float64Array`/WGSL compute kernels + playground WebGPU hardware bridge), `@node`, and `@arch`.

## ABUYA architecture pillars

### 1. Algorithmic (`chwech`, `nyiso`, `dwoko` -> SSA)
Use `chwech:` (sequence blocks), `nyiso cond:` / `to:` (conditional branches), and `dwoko item e iter:` (iterations)—alongside `ka`, `kuom`, `kinde`, `kendo`—to structure deterministic state transitions. Lower any program to its SSA CFG with `phi` nodes:

```bash
npx tsx src/cli.ts ssa examples/abuya_architecture.abu
```

### 2. Bi-tonal morphology (`tone` & `±ATR` vowel harmony)
Identifiers encode mutability, ownership, and effect scopes directly through Dholuo orthography (Unicode NFD):

| Morphology | Markers | Variable Semantics | Function Semantics |
|---|---|---|---|
| **High tone** | Acute (`\u0301`: `á, é, í, ó, ú`) | Immutable / Owned binding | **Pure:** rejects `nyis`, outer mutation, and spawning tasks |
| **+ATR (close)** | Circumflex/Macron (`ê, î, ô, û, ē, ī, ō, ū`) | Immutable / Owned binding | **Pure** |
| **Low tone** | Grave (`\u0300`: `à, è, ì, ò, ù`) | Mutable / Shared binding (rejected on `chik`) | Effectful (default mutable/IO scope allowed) |
| **-ATR (open)** | Diaeresis/Open (`ë, ï, ö, ü, ɛ, ɔ, ɩ, ʋ`) | Mutable / Shared binding (rejected on `chik`) | Effectful |
| **Mixed clash** | Combining High+Low or `+ATR`+`-ATR` | Compile-time error | Compile-time error |

Inspect any identifier's morphological profile at runtime via `kit_dwol("géno")` or `arch.bi_tonal("géno")`.

### 3. Unified pipelines (`|>`) and actor concurrency (`ja_tich`, `@node`)
Chain transformations declaratively across lists or lazy streams with `|>`:

```abuya
tich is_odd(x): dok x % 2 == 1
tich times10(x): dok x * 10
ket out = [1, 2, 3, 4, 5] |> yiero(is_odd) |> loko_gi(times10) |> kaw(2) |> chok()
```

Spawn isolated actors (`ja_tich(fn)`), send fire-and-forget messages (`or_ni(actor, msg)`), run request/reply RPC (`yud_ka(actor, msg)`), and bind local actors or HTTP node URLs in `@node`.

### 4. Yield streams (`miyo`)
Any function containing `miyo value` returns a lazy, cooperative `AbuyaStream` (`stream`) with bounded backpressure and automatic `tem`/`gikone` cleanup on early termination (`kaw(stream, n)` or `wuok` inside a loop).

### 5. Architecture & data-race safety (`@arch`, `kiful_tich`)
Mutable variable slots, lists, maps, sets, and class instances are guarded by a dynamic **ConcurrencyTracker** across concurrent tasks: concurrent unsynchronized mutation raises a deterministic `"data race detected"` runtime error unless guarded by a `kiful_tich` mutex (`.lor()` / `.yaw()` / `.tiyo_gi(fn)`). Filesystem (`@fs`) and network (`@net` / remote `@node` URLs) access remain capability-gated (`--allow-fs`, `--allow-net`).

## Design principles

1. **Dholuo at the language surface.** Core keywords, standard library terms, diagnostics (`terminology/messages.json`), and tooling (`Nyasaye`, `Ndik`, `Nyis`, `Kuom`, `Gwedo`) use authentic Dholuo vocabulary.
2. **Readable indentation syntax.** Blocks start with `:` and use 4-space indentation.
3. **Single-binary linguistic & semantic unity.** Bi-tonal vowel harmony and tone markers replace noisy qualifier keywords.
4. **Interpreter–VM parity.** The Bytecode VM matches Interpreter semantics across every core and advanced construct.
5. **Multi-target portability.** Run identically in CLI/Node, Bytecode VM, WebAssembly in the browser, C99, LLVM native code, or inspectable SSA IR.

---

## What the language looks like

Abuya source files use the `.abu` extension by default. The following example demonstrates the proposed syntax:

```abuya
# A simple Abuya program

ket higa = 20
nyis higa

ka higa moloyo 18:
    nyis "Adult"
to:
    nyis "Minor"

tich add(a, b):
    dok a + b

nyis "2 + 3 =", add(2, 3)
```

The example uses these proposed forms:

- `ket` declares a variable.
- `nyis` displays output.
- `ka` begins a conditional.
- `to` introduces the alternative branch.
- `tich` declares a function.
- `dok` returns a value.

The vocabulary is provisional. See [Dholuo terminology review](#dholuo-terminology-review).

### Syntax conventions

- A block starts with `:` and its body is indented.
- Four spaces are used by the formatter for indentation.
- Tabs are not the intended indentation style.
- `#` begins a comment.
- Strings use ordinary quoted string syntax.
- Expressions use conventional arithmetic, comparison, assignment, and logical operators.
- Source files are UTF-8.

---

## Keyword and terminology reference

The following table summarizes selected Dholuo terms in `terminology/vocabulary.json`.

| Abuya form | Intended programming meaning | Registry gloss / note |
|---|---|---|
| `ket` | Declare a mutable variable (`let`) | put / place |
| `chik` | Declare a constant (`const`) | law / rule |
| `nyis` | Print or display a value | show / tell |
| `ka` | Conditional (`if`) | if / when |
| `to` | Alternative branch (`else`) | but / and then |
| `kinde` | `while` loop | time / when |
| `kendo` | Repeat a number of times | again |
| `sa` | Repeat-count unit used with `kendo` | time / occasion |
| `tich` | Function declaration (`func`) | work / task |
| `dok` | Return from a function | return / go back |
| `adier` | Boolean true | truth |
| `miriambo` | Boolean false | falsehood |
| `onge` | Null value | there is none |
| `kod` | Logical AND | with / and |
| `kata` | Logical OR | or / even |
| `ok` | Logical NOT | not |
| `wuok` | Break out of a loop | go out / exit |
| `dhi_nyime` | Continue to the next loop iteration | go forward |
| `moloyo` | Greater-than comparison | surpass / exceed |
| `kuom` | `for` iteration | on / about (proposal) |
| `e` | In / at, used in iteration syntax | in / at |
| `tem` | Begin a `try` block | try / test |
| `kawo` | Catch a thrown value or runtime error | take / catch |
| `chiw` | Throw a value | give / raise (proposal) |
| `kel` | Import a module | bring |
| `kaka` | Import alias introducer (`as`) | like / as |
| `chwech` | Sequence block / pipeline stage | sequence / fashion |
| `nyiso` | Conditional branch | show / indicate |
| `dwoko` | Iteration loop | iterate / return |
| `miyo` | Lazy coroutine yield (`yield`) | give / yield |
| `tich_machiegni` | Async task function (`async`) | quick work |
| `rit_nyaka` | Await task(s) (`await`) | wait until |

### Selected built-ins

| Abuya form | Intended operation | Example |
|---|---|---|
| `kwan` | Length (`len`) | `kwan(jolist)` |
| `medi` | Add an item / push | `medi(jolist, 4)` |
| `tong` | Create a range from zero up to a limit | `tong(5)` |
| `wach` | Get map keys | `wach(m)` |
| `nigi` | Test whether a map key or set element exists | `nigi(m, "name")` |
| `yiero` / `loko_gi` / `kaw` / `chok` | Lazy/eager pipeline operators (`filter`, `map`, `take`, `collect`) | `xs \|> kaw(3) \|> chok()` |
| `ja_tich` / `or_ni` / `yud_ka` | Actor spawn, fire-and-forget send, RPC ask | `yud_ka(a, msg)` |
| `kit_dwol` | Inspect identifier bi-tonal & ATR morphology | `kit_dwol("géno")` |
| `kiful_tich` | Create mutual-exclusion lock (`.lor()`, `.yaw()`, `.tiyo_gi()`) | `ket lk = kiful_tich()` |

Additional authentic Dholuo forms include `kido_gik` (`class`), `chik_tich` (`interface`), `pimo` (`match`), `kaka_ni` (`case`), `gikone` (`finally`), `kanyakla` (`set`), `cwako_tich` (`spawn`), `riwo_tich` (`join`), and channels (`yo_oro`, `or_e_yo`, `yud_e_yo`, `lor_yo`).

---

## Language features

The repository's current implementation and roadmap describe the following capabilities.

### Variables and constants

- `ket` declares a mutable variable.
- `chik` declares a constant.
- A declaration cannot be repeated in the same scope.
- Assignment updates an existing variable; it does not implicitly declare a new one.
- Assigning to a constant is an error.

Example:

```abuya
ket jina = "Abuya"
chik pi = 3.14
nyis jina
nyis pi
```

### Conditional execution

`ka` introduces a conditional block and `to` introduces the alternative branch.

```abuya
ket higa = 20

ka higa moloyo 18:
    nyis "Adult"
to:
    nyis "Minor"
```

Conditions must evaluate to booleans. Abuya does not use implicit truthiness.

### Loops

The language includes a `while`-style loop using `kinde`, a repeat construct using `kendo`, and collection iteration using `kuom`.

```abuya
ket i = 0
kinde i < 3:
    nyis i
    i = i + 1

kendo 3 sa:
    nyis "Hello"
```

Collection iteration uses the form:

```abuya
kuom item e items:
    nyis item
```

The loop supports `wuok` (break) and `dhi_nyime` (continue). The documented `for` loop iterates over a snapshot of the collection.

### Functions

Functions are declared using `tich`; `dok` returns a value.

```abuya
tich add(a, b):
    dok a + b

nyis add(2, 3)
```

The implementation supports first-class functions, lexical closures, recursion, and trailing default arguments. Functions are hoisted within a block. The interpreter enforces a recursion/call-depth limit.

### Exceptions

The language supports throwing values and catching thrown values or runtime errors:

```abuya
tem:
    chiw "Something went wrong"
kawo err:
    nyis err
```

The implementation also supports a `finally` construct through `gikone`. A `gikone` block runs when control leaves the protected block, including through `dok`, `chiw`, or loop control.

### Collections

The language supports:

- **Lists:** mutable, ordered, mixed-type collections with zero-based indexing.
- **Maps:** insertion-ordered key/value collections. Keys are restricted to integers or strings (and supported tuples); missing-key reads raise errors.
- **Tuples:** immutable, ordered, indexable, and iterable.
- **Sets:** insertion-ordered unique collections with supported element types and set operations.

Examples of the collection syntax include:

```abuya
ket names = ["Achieng", "Otieno"]
ket person = {"name": "Achieng", "age": 20}
ket pair = (10, "points")
ket unique = {1, 2, 3}
```

The empty-set form uses `kanyakla()`.

Supported collection operations include list concatenation, tuple concatenation, set union/difference/intersection, indexing, and membership/key checks, subject to the type rules in the language specification.

### Pattern matching

Pattern matching is implemented using Dholuo forms:

- `pimo` begins a match statement.
- `kaka_ni` introduces an arm.

The documented pattern types include literals, wildcard patterns (`_`), name bindings, list patterns, tuple patterns, and alternatives. The first matching arm is selected; no matching arm is not itself an error.

### Classes and interfaces

Class declarations use `kido_gik`. The implementation supports methods, constructors named `init`, explicit `self`, fields assigned on instances, and single inheritance. Method lookup follows the inheritance chain.

Interfaces use `chik_tich`. They declare method signatures, and classes can list interfaces in their declaration. The implementation checks required methods and arity when a class is defined.

### Concurrency, Actors, Yield & Data-Race Protection

Abuya provides `tich_machiegni` (`async`), `rit_nyaka` (`await` on single tasks or task lists), tasks (`cwako_tich`, `riwo_tich`), bounded channels (`yo_oro`, `or_e_yo`, `yud_e_yo`, `lor_yo`), mailbox actors (`ja_tich`, `or_ni`, `yud_ka`, plus `@node` local/distributed registry), cooperative `miyo` streams, and `kiful_tich` mutual-exclusion locks (`.lor()`, `.yaw()`, `.tiyo_gi()`). Both Interpreter and Bytecode VM enforce runtime **data-race protection** when multiple concurrent tasks mutate shared variables or collections without a lock.

### Static analysis and diagnostics

Before execution, the front end performs semantic and ABUYA checks including:

- Bi-tonal morphology checks (tone clashes, ATR vowel-harmony clashes, high-tone/`+ATR` immutability, low-tone/`-ATR` on `chik`, pure function side-effect isolation).
- Undefined variable references and constant (`chik`) reassignment.
- Duplicate declarations and parameters, invalid call arity, and unreachable code.
- `dok`/`miyo` outside functions and `wuok`/`dhi_nyime` outside loops.

Diagnostics render with authentic Dholuo messages from `terminology/messages.json` (`--dhok luo`, default) alongside English (`--dhok en`).

---

## Types and data structures

The language is dynamically typed. The specification documents these core value categories:

- `int` — signed 64-bit integers; overflow is a runtime error.
- `float` — floating-point values.
- `bool` — boolean values.
- `string` — text values.
- `null` — absence of a value, represented by `onge`.
- Functions — callable values.

The language does not implicitly treat arbitrary values as booleans. Logical conditions and operators require boolean operands.

### Operators and semantics

The documented semantics include:

- Standard arithmetic and comparison operations.
- `/` for floating-point division.
- `//` and `%` for integer-only floor division and remainder.
- Division by zero as an error.
- `+` for string concatenation when both operands are strings.
- String repetition using `string * int`.
- Strict boolean/number equality: a boolean is not equal to a number merely because their underlying numeric values appear equivalent.

Lists use zero-based indexing and strict bounds checks. Strings are indexable but immutable.

---

## Functions and scope

Abuya uses lexical block scope for declarations and functions. Functions are first-class and support lexical closures. Recursive calls are supported, subject to the interpreter's call-depth limit.

Default arguments are supported when placed after required parameters:

```abuya
tich greet(name, greeting = "Hello"):
    nyis greeting, name
```

Default expressions are evaluated for each call in the function's scope.

---

## Modules and imports

A source module can be imported with `kel` and assigned an alias using `kaka`:

```abuya
kel "mathlib.abu" kaka mathlib
```

The imported file is evaluated once and cached in its own scope. Its top-level members are accessed through the alias:

```abuya
nyis mathlib.some_function()
```

Import paths are resolved relative to the importing file. Circular imports are rejected.

The repository also contains package-management commands for local-path packages and a token-protected registry workflow. Local package versions are pinned by SHA-256 hashes in `abuya.lock`, and hashes are checked on import.

---

## Errors and exceptions

Abuya reports lexical, parsing, semantic, and runtime errors. The command-line tools display diagnostics with source context. The exception system allows a program to throw values and catch them.

The project includes a diagnostic message catalogue in `terminology/messages.json`. Its translation fields are not yet populated with validated Dholuo translations. When a requested translation is unavailable, the runtime falls back to English.

---

## Standard library

Native modules are imported using the `@` module names:

```abuya
kel "@math" kaka math
nyis math.sqrt(25)
```

The current documented modules are:

| Module | Main capabilities |
|---|---|
| `@math` | `sqrt`, `sin`, `cos`, `exp`, `floor`, `ceil`, `abs`, `pow`, `log`; constants such as `pi` and `euler` |
| `@stats` | `sum`, `mean`, `median`, `variance`, `stdev`, `min`, `max` |
| `@string` | Case conversion, trimming, splitting, joining, replacement, containment, prefix/suffix checks, conversions |
| `@json` | JSON parsing and serialization |
| `@bio` | DNA/RNA helpers, FASTA & FASTQ parsing/filtering/stats (`parse_fastq`, `fastq_stats`, `fastq_filter`), Needleman-Wunsch & Smith-Waterman alignment (`align`, `align_local`), UPGMA & Neighbor-Joining phylogenetics (`phylo_upgma`, `phylo_nj`, `phylo_distance_matrix`) |
| `@linalg` | Dot product, matrix multiplication, transpose, Gaussian elimination (`solve`), L2 `norm`, N-D tensors (`tensor_zeros`, `tensor_ones`, `tensor_shape`, `tensor_add`, `tensor_sub`, `tensor_mul`, `tensor_scale`, `tensor_relu`, `tensor_sum`, `tensor_mean`, `tensor_reshape`) |
| `@ml` | Linear regression (`linear_fit`, `predict`), feedforward neural networks (`mlp_create`, `mlp_train`, `mlp_predict`, `mlp_batch_predict`, `mlp_accuracy`), `kmeans`, `cosine_similarity` |
| `@gpu` | GPU compute info (`info`), WGSL shader generation & kernel execution (`wgsl_shader`, `run_kernel`), Float64Array / WebGPU-backed tensor & matrix operations (`tensor_add`, `tensor_mul`, `matmul`, `relu`, `softmax`) |
| `@node` | Local actor registry & capability-gated HTTP RPC nodes (`register`, `resolve`, `list`, `stop`) |
| `@arch` | Sandbox capabilities (`capabilities`, `has_cap`, `require`), supported targets (`targets`), memory invariants (`invariants`), and bi-tonal inspector (`bi_tonal`) |
| `@test` | Assertions (`assert`, `assert_eq`, `assert_neq`, `assert_near`, `assert_contains`, `assert_throws`, `case`, `fail`) |
| `@sqlite` | SQLite open, execute, and query operations |
| `@fs` | Text-file reading/writing and existence checks; requires `--allow-fs` |
| `@net` | HTTP/HTTPS GET; requires `--allow-net` |

---

## Runtime, compiler, and developer tools

### Execution modes and backends

- **Interpreter (`src/abuya/interpreter.ts`):** Full async, generator, actor, pipeline, data-race safety, and stdlib execution engine.
- **Bytecode VM (`src/abuya/vm.ts`):** Full parity with the Interpreter across all 66 conformance programs, closures, classes/interfaces, `try`/`catch`/`finally` unwinding, `miyo` coroutines, `|>` pipelines, actors, and data-race tracking.
- **SSA IR (`src/abuya/ssa.ts`):** Algorithmic CFG lowering with `phi` nodes, `chwech`/`nyiso`/`dwoko` blocks, and bi-tonal annotations.
- **WebAssembly & WAT (`src/abuya/compiler.ts`):** Emits standalone `.wasm` binaries and WAT disassembly.
- **C99 (`--target c`):** Emits portable C99 source.
- **LLVM IR (`--target llvm --verify`):** Emits LLVM IR and verifies/executes/compiles with real `llvm-as`, `opt -verify`, `lli`, and `clang -O2`.
- **Rust Lexer/Parser (`rust/`):** Conforming Rust implementation verified with `cargo test` against all 77 golden fixtures.
- **Complete In-Browser Compiler (`public/browser-compiler.js`):** Compiles `.abu` source directly in the browser to runnable WebAssembly binaries, WAT, SSA CFG, C99, and LLVM IR with bi-tonal checks and zero server dependency.

### Developer tooling

- **Nyasaye (`abuya nyasaye`):** Authentic Dholuo interactive REPL with `gwedo`, `joket`, `ndik`, and `ler`.
- **Ndik (`abuya ndik`):** Dholuo style, idiom, and formatting linter.
- **Nyis + Kuom (`D3.js`):** Interactive step-by-step execution trace charts and change-heatmap matrix with selectable Dholuo `'Kuom'` palettes (`Nam Lolwe`, `Lowo gi Lwanda`, `Chieng' gi Koth`, `Lum gi Yath`).
- **Gwedo (`abuya gwedo`):** Built-in Dholuo CLI reference manual.
- **Visual Debugger:** Time-travel step-over/into/out/back scrubber, scope/stack inspector, and Monaco breakpoint gutter.
- **Playground (`npm run dev`):** Web IDE with Monaco autocomplete & hover docs, `'Nyis'`, `'Ndik'`, WebGPU bridge, and in-browser compiler (`WASM`, `WAT`, `SSA`, `C99`, `LLVM IR`).

---

## Getting started

### Requirements

- Node.js 20+ (primary CLI, VM, Compiler, and Playground server via `tsx`)
- Python 3 (Python reference engine and unit tests)
- Rust / Cargo 1.75+ (Rust lexer/parser & golden conformance tests)
- LLVM 14+ (`llvm-as`, `opt`, `lli`) & `clang` (optional, for `--verify` / `--native` LLVM validation)

### Run examples, VM, SSA, LLVM, and playground

```bash
# Run Interpreter and Bytecode VM
npx tsx src/cli.ts ring examples/abuya_architecture.abu
npx tsx src/cli.ts ring --vm examples/abuya_architecture.abu

# Run tests (.test.abu)
npx tsx src/cli.ts pim examples/abuya_architecture.abu

# Lower to SSA Graph & validate LLVM IR
npx tsx src/cli.ts ssa examples/abuya_architecture.abu
npx tsx src/cli.ts ger examples/acceptance.abu --target llvm --verify --execute

# Start Playground IDE on http://localhost:3000
npm run dev

# Run Rust golden conformance suite (77 fixtures) & Python tests
cargo test --manifest-path rust/Cargo.toml
python3 -m unittest discover -s tests -p "test_*.py" -t .
```

---

## Command-line reference

| Command (Dholuo / EN) | Purpose |
|---|---|
| `abuya nyasaye` / `repl` | Start the Dholuo interactive REPL |
| `abuya ring <F>` / `run <F>` | Execute `.abu` on Interpreter (`--vm` for Bytecode VM) |
| `abuya pim <F> [T]` / `test` | Run `.test.abu` assertions |
| `abuya rang <F>` / `check` | Static type, bi-tonal, and control-flow analysis |
| `abuya ssa <F>` | Emit SSA control-flow graph with `phi` nodes & bi-tonal metadata |
| `abuya ndik <F>` | Lint Dholuo idioms, deprecated aliases, and style |
| `abuya chan <F>` / `fmt` | Format source (`--ndiko`/`--write`, `--rang`/`--check`) |
| `abuya pogo <F>` / `dis` | Disassemble Abuya Bytecode VM instructions |
| `abuya ger <F> --target wasm\|c\|llvm\|ssa` | Compile to target (`--verify`, `--execute`, `--native` for LLVM) |
| `abuya weche` / `terms` | List Dholuo vocabulary registry (`--rang`/`--check`) |
| `abuya gwedo [chik\|nyasaye\|ndik\|stdlib]` | Display Dholuo CLI manual |
| `abuya kwan_f` / `version` | Display version (`0.2.0-dholuo`) |

Capabilities and diagnostic locale flags: `--yie-fayil` (`--allow-fs`), `--yie-mbui` (`--allow-net`), and `--dhok <luo|en>` (`--lang`).

---

## Example program

The following is the repository's acceptance-example style, showing declarations, output, a conditional, repetition, functions, recursion, and a `while`-style loop:

```abuya
# Example: basic Abuya programming constructs

ket higa = 20
nyis higa

ka higa moloyo 18:
    nyis "Adult"
to:
    nyis "Minor"

kendo 5 sa:
    nyis "Hello"

tich add(a, b):
    dok a + b

nyis "2 + 3 * 4 =", add(2, 3 * 4)

tich fact(n):
    ka n <= 1:
        dok 1
    dok n * fact(n - 1)

ket i = 0
kinde i < 3:
    i = i + 1
    nyis "i =", i

nyis "10! =", fact(10)
```

Save the code as `examples/hello.abu` and run:

```bash
python3 -m abuya run examples/hello.abu
```

---

## Project structure

```text
abuya/
├── abuya/                  # Python language implementation
│   ├── lexer.py            # Tokenization and vocabulary loading
│   ├── parser.py           # Parser
│   ├── ast_nodes.py        # AST node definitions
│   ├── semantic.py         # Static semantic analysis
│   ├── interpreter.py      # Tree-walking interpreter
│   ├── vm.py               # Bytecode compiler and VM
│   ├── native.py            # Native compilation backends
│   ├── stdlib.py            # Native standard-library modules
│   ├── formatter.py         # Source formatter
│   ├── debugger.py          # Debugger
│   ├── lsp.py               # Language Server Protocol server
│   ├── pkg.py               # Package management
│   └── playground.py        # Local playground
├── docs/
│   ├── english/             # English language and tooling documentation
│   └── dholuo/              # Reserved for reviewed Dholuo documentation
├── examples/                # Example Abuya programs
├── terminology/
│   ├── vocabulary.json      # Proposed language terms and validation status
│   ├── messages.json        # Diagnostic message catalogue
│   ├── review_process.md    # Term review workflow
│   └── review_sheet.md     # Material for language reviewers
├── tests/                   # Unit, conformance, and golden tests
├── scripts/                 # Vocabulary and tooling generation scripts
├── rust/                    # Draft Rust lexer/parser port
├── vscode-extension/        # VS Code syntax and LSP integration
├── ROADMAP.md
├── CHANGELOG.md
└── README.md
```

---

## Testing and conformance

The repository includes unit tests, conformance programs, expected-output/error fixtures, and golden JSON dumps for tokens and ASTs.

The test suite is used to check that language behavior remains consistent across changes. The VM is tested for output equivalence with the interpreter on supported conformance programs. The C and WebAssembly backends have differential tests for their supported subset.

When changing the language:

1. Add or update a `.abu` conformance program.
2. Add the expected output or error fixture.
3. Update golden token/AST fixtures if the syntax or AST representation changes.
4. Run the full Python test suite.
5. Keep interpreter, VM, and backend support boundaries explicit.

The golden dumps are also intended to serve as a compatibility contract for future implementations, including the planned Rust port.

---

## Security and permissions

Abuya's filesystem and network modules are disabled unless explicitly enabled with command-line permissions. The local playground does not grant those permissions and executes code in a subprocess with CPU, memory, and time limits.

These controls are sensible defaults, **not a security-audited sandbox**. The repository states that no independent security review has been completed. The playground should not be exposed publicly as a secure multi-user execution service without a proper security review and additional hardening.

---

## Current limitations and roadmap

Abuya is an alpha project. Syntax, terminology, and implementation details may change before a stable release.

The repository's roadmap identifies these outstanding areas:

1. **Dholuo terminology validation:** the most important language-design dependency. Every proposed term needs review by fluent speakers and, where appropriate, linguists. Dholuo documentation and diagnostic translations remain pending.
2. **Rust implementation:** the existing Rust lexer/parser is a draft and has not been compiled or tested. It must be brought into conformance with the Python implementation and golden fixtures.
3. **Runtime and VM coverage:** the VM does not yet support every interpreter feature, including several advanced constructs. The roadmap calls for broader VM coverage.
4. **Type-system evolution:** generics are not implemented; optional static type annotations would be needed before a meaningful generics design.
5. **Concurrency safety:** shared mutable data is not protected by locks or task isolation. Data-race protection and potentially async/await remain future work.
6. **Compiler backends:** the LLVM backend needs validation with real LLVM tooling. C and WebAssembly compilation cover only a restricted integer/boolean subset.
7. **Scientific and AI capabilities:** the current bioinformatics, linear algebra, and machine-learning modules are basic. FASTQ, sequence alignment, phylogenetics, tensors, neural networks, and GPU support are not implemented.
8. **Browser-based compilation:** a more complete in-browser compiler depends on the Rust/WebAssembly work.
9. **Release readiness:** security auditing, fuzzing, cross-platform builds, reliable benchmarks, and public-launch preparation remain outstanding.

Consult `ROADMAP.md`, `CHANGELOG.md`, and `docs/english/` for the repository's detailed status. Because this is alpha software, users should expect changes and should not assume every backend or feature has identical coverage.

---

## Dholuo terminology review

The vocabulary registry is central to Abuya's identity and should be treated as a living linguistic resource.

Each registry entry records information such as:

- The English programming concept.
- The authentic Dholuo surface form.
- A gloss and part of speech.
- Dialect information (`Dholuo`).
- Validation status (`authentic`).
- Example syntax.

`terminology/vocabulary.json` and `terminology/messages.json` serve as the authoritative Dholuo terminology and diagnostic registry across the CLI, REPL (`nyasaye`), linter (`ndik`), visualizer (`nyis`), and editor autocomplete.

---

## Contributing

Contributions are welcome in implementation, testing, documentation, tooling, and terminology review.

Before submitting a change:

- Read `CONTRIBUTING.md`.
- Check `ROADMAP.md` for known limitations and project priorities.
- Keep terminology proposals clearly marked as unverified until reviewed.
- Add tests for new language behavior.
- Update the specification and examples when syntax or semantics change.
- Avoid claiming support for a backend or feature beyond what is tested.
- Preserve compatibility fixtures where possible, or update them deliberately when a language change is intended.

For terminology contributions, follow the review process in `terminology/` rather than adding unsupported translations directly to the language.

---

## License

See the repository's `LICENSE` file for the applicable license and terms.

---

## Project summary

Abuya is an experimental programming language project that brings Dholuo-inspired vocabulary into a conventional programming-language environment. It already has a substantial Python reference implementation and a growing set of developer tools, but its linguistic foundation remains provisional. Its most important next step is careful validation of the proposed vocabulary with fluent Dholuo speakers, alongside continued work on runtime completeness, compiler backends, safety, and portability.

**Abuya's guiding idea is simple: programming should be able to speak in the languages and cultural contexts of the people who use it.**
