# ABUYA — Algorithmic Bi-tonal Unified Yield Architecture

> **Authoritative Specification:** `v1.0.0` (December 2026)  
> **Primary Source Language:** Authentic Dholuo (Luo)  
> **Source Extensions / Binaries:** `.aby` (primary) · `.abu` (legacy/testing) · `.abyc` (bytecode) · `Abuya.toml` · `Abuya.lock`  
> **Compiler Architecture:** Single-Source-of-Truth Compiler Pipeline (`Lexer -> Parser -> Semantic Analyzer & EffectScopeStack -> SSA AbuyaMIR`) targeting **Register VM (`.abyc`)**, **WebAssembly (`wasm`)**, and **LLVM IR (native)**  
> **IDE & Toolchain:** Abuya Studio Desktop & Web IDE (Monaco + Monarch + Three.js + XTerm PTY)

---

## 1. Introduction: The ABUYA Acronym Deconstructed

**ABUYA** is not a cosmetic syntax skin or keyword translation over an existing runtime. It is an independent, statically typed, memory-safe, capability-secure systems and general-purpose programming language whose computational model is rooted in the phonological, morphological, and syntactic structures of **Dholuo**.

The name **ABUYA** is an acronym defining the five architectural pillars of the language:

```
     A — Algorithmic    (Expression-oriented SSA Control Flow & Deterministic Transitions)
     B — Bi-tonal       (Tone & ATR Morphological Semantics, Ownership Sigils & Effect Scopes)
     U — Unified        (Imperative, Functional Dataflow, Actor Concurrency & Dual-Target IR)
     Y — Yield          (First-Class Cooperative Coroutines, Reactive Streams & Backpressure)
     A — Architecture   (Capability Sandboxing, Region Memory Safety & Self-Hosting Toolchain)
```

### A — Algorithmic
* **Conceptual Meaning:** In computer science, an algorithm is a well-defined sequence of rigorous, deterministic steps that transforms an input state into an output state. In Dholuo culture, algorithmic reasoning is deeply embedded in ancestral counting, spatial grid navigation, cattle lineage tracking, and procedural craftsmanship (*chwech*).
* **Language Implementation:**
  - Abuya is **expression-oriented**: every statement, block, and conditional branch resolves to a typed value.
  - The language lowers directly into a **Static Single Assignment (SSA) Mid-Level Intermediate Representation (`AbuyaMIR`)**, featuring explicit Basic Blocks, predecessor/successor graph edges, and $\phi$ (phi) merge nodes at convergence points.
  - Algorithmic control flow uses canonical Dholuo constructs:
    - `chwech` (creation / allocation / ownership binding): introduces scoped immutable or owned variables.
    - `ka` (if) and `to` (then / else): structured branching with exhaustive type analysis.
    - `kinde` / `kinde_ma` (while / during): condition-tested iteration.
    - `kuom ... e` (for ... in): collection traversal and lazy generator drainage.
    - `dwoko` / `dok` (return / give back / step): explicit function yield or loop recurrence step.
  - The optimizer executes deterministic SSA passes, including **Constant Folding**, **Dead-Code Elimination (DCE)**, and **Copy Propagation** to eliminate redundant register-to-register moves before bytecode or native lowering.

### B — Bi-tonal
* **Conceptual Meaning:** Dholuo is a tonal language characterized by lexical pitch contrasts (High tone vs. Low tone) and Advanced Tongue Root (**ATR**) vowel harmony ($\pm\text{ATR}$). Tone and vowel retraction in Nilotic linguistics distinguish grammatical mood, aspect, case, and lexical meaning.
* **Language Implementation:**
  - **Morphological Ownership & Mutability:** Rather than relying on verbose modifier keywords, Abuya embeds ownership semantics directly into prefix and sigil morphology:
    - `^val` / `ma_x` / `x-a`: Transfers ownership (**Move** semantics for heap-allocated resources; duplicate moves trigger `E_DOUBLE_MOVE` / `E_USE_AFTER_MOVE`).
    - `&val` / `x`: Shared, immutable borrow (**Borrow**; read-only access).
    - `&!val` / `mo_x` / `x-o`: Exclusive mutable borrow (**MutBorrow**; strictly enforces one active writer).
  - **Tone & ATR Harmony Resilience:** The compiler's UTF-8 lexer accepts both unaccented ASCII spellings and canonical tonal/ATR Unicode allomorphs (e.g., `chwech` / `chwêch` / `chwɛch`, `nyis` / `nyîso` / `nyïso`, `dwok` / `dwôko` / `dwɔkɔ`). Identifiers are compared using **Unicode NFC Normalization**, ensuring zero acoustic ambiguity and lossless round-tripping across standard keyboards and native orthography.
  - **Effect Scope Distinctions:** Functions declare their side-effect authority in tonal effect annotations `!{...}` (e.g., `!{ler}` pure zero-side-effects vs. `!{lok}` mutable state, `!{nyis}` stream output, `!{neno}` UI, `!{sim}` hardware sensors, `!{mbui}` networking, `!{kanyo}` database, `!{rieko}` AI vectors).

### U — Unified
* **Conceptual Meaning:** Modern software engineering is typically fragmented between low-level systems programming (C, Rust), high-level application scripting (Python, JavaScript), and distributed actor frameworks (Erlang, Go). "Unified" signifies the synthesis of imperative execution, functional data transformations, and asynchronous concurrency under one cohesive syntax.
* **Language Implementation:**
  - **Multi-Paradigm Synthesis:** Pure declarative pipelines (`|>`), imperative mutable structures (`ket`), pattern-matching over Algebraic Data Types (`Duoko<T, E> = Yie(T) | Ketho(E)`), and lightweight actor tasks (`cwako_tich`, `yo_oro`, `or_e_yo`, `yud_e_yo`).
  - **Single Mid-Level IR:** All program paradigms lower to `AbuyaMIR`. There are no secondary interpreters or disparate language frontends; whether code targets embedded microcontrollers, browser WebAssembly, or cloud microservices, the semantic analysis and IR representation are identical.
  - **Bilingual Developer Ergonomics:** The compiler core enforces 100% pure Dholuo syntax, while compiler diagnostics and IDE tooling leverage the authoritative `keyword_map.json` to provide crystal-clear diagnostic reporting in both authentic Dholuo and international reference terminology.

### Y — Yield
* **Conceptual Meaning:** Computational workflows often operate on continuous streams of events (sensors, network sockets, user interactions, audio/video frames) where eager in-memory materialization would cause out-of-memory panics. "Yield" embodies cooperative, backpressure-aware coroutines that generate data on demand.
* **Language Implementation:**
  - First-class coroutine functions declared via `miyo` (yield / give):
    ```abuya
    miyo kwan_sawa() -> Chiwruok<Namba64> !{ler} {
        ket i: Namba64 = 0;
        kinde i < 1000 {
            chiw_achiel i;
            i = i + 1;
        }
    }
    ```
  - Coroutines produce lazy `Chiwruok<T>` (Stream) iterators that suspend execution state without thread blocking, managed by the lightweight `ActorScheduler` in `src/abuya/lang/runtime.ts`.
  - Structured concurrency primitives allow consumer pipelines to pull values on demand (`kuom item e stream`), with deterministic early-exit resource cleanup guaranteed by `gikone` (finally) handlers.
  - Asynchronous non-blocking tasks (`tich_machiegni`) synchronize cooperatively via `rit_nyaka` (await).

### A — Architecture
* **Conceptual Meaning:** A programming language is only as robust as its foundational architecture. Rather than depending on an opaque runtime or host interpreter, Abuya features an end-to-end, capability-sandboxed, deterministic systems architecture designed for self-hosting.
* **Language Implementation:**
  - **Non-Tracing Memory Architecture:** Memory safety is achieved through lexical ownership, borrow scoping, and deterministic `DROP` instructions emitted by the compiler. No stop-the-world tracing garbage collection (GC) pauses exist.
  - **Capability-Based Security:** Programs are denied ambient access to the environment, clock, filesystem, networking, or hardware by default. Access requires explicit capability tokens (`CapabilitySet`) passed down from program entry and declared in `Abuya.toml`.
  - **Multi-Target Codegen:** The backend supports binary Register VM bytecode (`.abyc` with a 32-bit verified instruction set), WebAssembly (`.wasm`), and native LLVM IR (`.ll`).
  - **Flagship Developer Environment:** A desktop and web IDE (Abuya Studio) complete with custom Monaco syntax highlighting, live compiler pipeline inspector, XTerm PTY terminal, and a procedural 3D emblem studio.

---

## 2. Architectural Invariants

Abuya satisfies nine non-negotiable independence criteria:

| Invariant | Meaning & Guarantee | Verification Command |
| :--- | :--- | :--- |
| **I1. One Specification** | Lexical grammar, Pratt precedence, type rules, and operational semantics are defined in authoritative specs. | `npm test` (Suite 21–29) |
| **I2. One Compiler Core** | Front-end lexer, parser, semantic analyzer, effect scope stack, and IR lowering live in one unified codebase (`src/abuya/lang/`). | `npm run lint` |
| **I3. Unified IR** | Bytecode VM, WebAssembly, and LLVM backends consume the exact same `AbuyaMIR` SSA representation. | `abuya build --target wasm` & `abuya build --target llvm` |
| **I4. Single Browser Engine** | The web playground and desktop IDE run the authoritative core compiler pipeline, not an ad-hoc JS evaluator. | `curl -I http://localhost:3000/` (HTTP 200) |
| **I5. Zero Host Dependency** | Programs do not depend on Python or Node.js at runtime; they compile to standalone bytecode (`.abyc`) or native binaries. | `abuya run examples/abuya_independent.aby` |
| **I6. All-in-One CLI** | Compiler, build system, test runner, formatter, linter, and package manager ship in one binary: `abuya`. | `abuya --help` |
| **I7. Self-Hosting Path** | The IR and runtime are structured to allow Abuya compiler stages to be self-hosted in pure Dholuo source. | `scripts/bootstrap.sh` |
| **I8. Reproducible Builds** | Compilation is hermetic and deterministic; identical source files produce bit-for-bit identical `.abyc` binaries. | `Abuya.lock` SHA-256 verification |
| **I9. Pure Dholuo Syntax** | English keyword placeholders are rejected with `E_PURE_DHOLUO`; all syntax is 100% authentic Dholuo. | `npm test` (Test 26 pass) |

---

## 3. Pure Dholuo Language Syntax (`.aby`)

Abuya mandates **100% authentic Dholuo terminologies** in source syntax. Attempting to use English keywords (`function`, `let`, `if`, `while`, `return`, `class`, `import`) immediately emits error `E_PURE_DHOLUO` with the correct Dholuo replacement.

### 3.1 Core Keywords & Vocabulary

| English Concept | Canonical Dholuo | Pronunciation Gloss | Conceptual Role in Abuya |
| :--- | :--- | :--- | :--- |
| `function` / `fn` | `tich` | *tee-ch* (work / function) | Declares a typed function with effect scope |
| `let` / `var` | `ket` | *keht* (put / place) | Declares a mutable local variable binding |
| `const` | `chik` | *cheek* (law / fixed rule) | Declares an immutable constant binding |
| `ownership let` | `chwech` | *chwetch* (creation) | Introduces a scoped ownership or algorithmic block |
| `if` | `ka` | *kah* (if / when) | Conditional expression branch |
| `else` / `then` | `to` | *toh* (and then / but) | Alternative branch of a conditional |
| `while` | `kinde` / `kinde_ma` | *keen-deh* (during / time) | Loop while condition evaluates to `adier` |
| `for ... in` | `kuom ... e` | *kwoh-m ... eh* (through / in) | Iteration over collections or `Chiwruok` streams |
| `return` | `dwoko` / `dok` | *dwoh-koh* (give back / return) | Returns a value from a function or loop |
| `yield` | `chiw_achiel` | *chee-w ah-chee-ehl* (offer one) | Yields a single item from a `miyo` coroutine stream |
| `coroutine` | `miyo` | *mee-yoh* (yield / grant) | Declares a lazy coroutine generator |
| `match` | `pimo` | *pee-moh* (compare / measure) | Pattern matches against algebraic data types |
| `case` | `kaka_ni` | *kah-kah nee* (like this) | Arm within a `pimo` pattern block |
| `type` / `class` | `kido_gik` | *kee-doh geek* (nature of things) | Blueprint or composite data structure |
| `interface` | `chik_tich` | *cheek tee-ch* (rules of work) | Structural trait or interface contract |
| `import` | `kel` | *kehl* (bring / fetch) | Imports a module or package namespace |
| `export` | `chiw` | *chee-w* (offer / share) | Exports declarations from a module |
| `try` | `tem` | *tehm* (try / attempt) | Protected exception handling block |
| `catch` | `kawo` | *kah-woh* (take / handle) | Catches error variant |
| `finally` | `gikone` | *gee-koh-neh* (at the end) | Guaranteed cleanup block |
| `async` | `tich_machiegni` | *tee-ch mah-chee-ehg-nee* | Non-blocking asynchronous task |
| `await` | `rit_nyaka` | *reet nyah-kah* (wait until) | Awaits task completion |
| `print` | `nyis` | *nyeese* (show / tell) | Standard stream output |
| `true` | `adier` / `adiera` | *ah-dee-ehr* (true) | Boolean literal true |
| `false` | `miriambo` | *mee-ree-ahm-boh* (false) | Boolean literal false |
| `null` / `unit` | `onge` | *ohn-geh* (none / empty) | Empty unit value |

### 3.2 Native Type Annotations

| Abuya Dholuo Type | Machine Representation | Description |
| :--- | :--- | :--- |
| `Namba8` .. `Namba64` / `namba_lilo` | 8-bit to 64-bit Signed Int (`i64`) | Two's-complement integer with overflow trapping |
| `Kwan8` .. `Kwan64` | 8-bit to 64-bit Unsigned Int (`u64`)| Unsigned counting integer |
| `Ratong32` / `Ratong64` / `ratong` | 32-bit / 64-bit Float (`f64`) | IEEE 754 floating-point number |
| `Wach` / `wach` | UTF-8 Byte Slice (`String`) | Immutable, validated UTF-8 string |
| `Nukta` | Unicode Scalar (`char`) | 32-bit Unicode codepoint |
| `AdierMiriambo` / `adier_miriambo` | 1-bit Boolean (`bool`) | Truth value (`adier` or `miriambo`) |
| `Nonono` | 0-bit Unit (`()`) | Zero-sized unit value (`onge`) |
| `Duoko<T, E>` | Algebraic Sum Type (`Result<T, E>`)| `Yie(T)` (Success) or `Ketho(E)` (Error) |
| `Yiero<T>` | Nullable Algebraic Type (`Option<T>`)| `Nitie(T)` (Some) or `Onge` (None) |
| `Kanyakla<T>` / `kanyakla` | Unique Hash Set (`Set<T>`) | Collection of unique hashable items |
| `KanoGik<K, V>` / `kano_gik` | Hash Map (`Map<K, V>`) | Associative key-value dictionary |
| `KwanGik<T>` / `kwan_gik` | Dynamic Vector (`List<T>`) | Growable contiguous array |
| `Chiwruok<T>` | Coroutine Stream (`Stream<T>`) | Lazy pull-driven generator stream |

---

## 4. Multi-Domain Application Capabilities

Abuya is engineered for universal application programming—from low-level system kernels to cross-platform mobile apps, cloud microservices, and AI vector workflows:

```
+----------------------------------------------------------------------------------------------------+
|                                    ABUYA APPLICATION PLATFORMS                                     |
+-------------------+--------------------+--------------------+-------------------+------------------+
|    Mobile Apps    |  Hardware Sensors  |  HTTP & Web APIs   | Embedded Database |  AI Vector Math  |
|  `!{neno}` UI     |    `!{sim}` Bus    |   `!{mbui}` Net    |  `!{kanyo}` Store |  `!{rieko}` SIMD |
+-------------------+--------------------+--------------------+-------------------+------------------+
| • neno_skirin     | • sim_betri        | • mbui_yo (routes) | • kanyo_ket       | • rieko_dot      |
| • neno_wach       | • sim_gps          | • mbui_kel (fetch) | • kanyo_yud       | • rieko_norm     |
| • neno_kad        | • sim_vibret       | • los_json         | • kanyo_chan      | • rieko_machiegni|
| • neno_baton      | • sim_nyis_ot      | • som_json         | • kanyo_gol       | • rieko_softmax  |
| • neno_pimo       | • sim_sensor       | • mbui_duoko       | • kano_pimo       | • rieko_paro     |
+-------------------+--------------------+--------------------+-------------------+------------------+
```

### Complete Multi-Domain Program Example (`examples/abuya_independent.aby`)

```abuya
// Chenro mar Abuya (.aby) — 100% Pure Dholuo Syntax
// Lowered to AbuyaMIR SSA -> Executed on Register VM (.abyc) / WASM / LLVM

tich dupl_ler(n: Namba64) -> Namba64 !{ler} {
    dwoko n * 2;
}

tich chan_kwan(total: Namba64, delta: Namba64) -> Namba64 !{lok} {
    chwech acc: Namba64 = total;
    acc = acc + delta;
    dwoko acc;
}

tich __main__() -> Namba64 !{ler, lok, nyis, neno, sim, mbui, kanyo, rieko} {
    chwech doubled: Namba64 = dupl_ler(21);
    chwech count: Namba64 = 3;
    chwech updated: Namba64 = chan_kwan(doubled, count);
    nyis "Wiye mar Abuya:", "ABUYA v1.0.0", "Duoko:", updated;

    // 1. Mobile UI Application Component Tree
    neno_skirin("Skirin mar Abuya", "otieno");
    neno_wach("Mhalo Abuya Studio — Pure Dholuo!");
    neno_kad("Tekinjia", "Multi-domain software & mobile apps");
    neno_pimo("Teko mar Chenro", 100);

    // 2. Mobile Hardware Device Sensors
    sim_nyis_ot("Giko Tich", "App ochako maber");
    ket bat: Namba64 = sim_betri();

    // 3. Embedded Key-Value Database Storage
    kanyo_ket("chenro", "version", "1.0.0");
    kanyo_ket("chenro", "piny", "Kenya");

    // 4. Web Services & REST HTTP Routing
    mbui_yo("GET", "/api/abuya/status", "ok");
    
    // 5. Rieko AI: Vector Cosine Similarity & Neural Inference
    ket simScore: Ratong64 = rieko_machiegni([1, 2, 3], [1, 2, 3]);
    nyis "Score mar Rieko AI:", simScore;

    dok updated;
}
```

---

## 5. Compiler Architecture & SSA Pipeline

The Abuya compiler translates high-level Dholuo AST into machine execution across five deterministic pipeline stages:

```
[ Source Code (.aby) ]
         │
         ▼
[ 1. Lexer (UTF-8 / NFC Normalization / Tone Tracking) ]
         │
         ▼
[ 2. Pratt Parser (EBNF Grammar / Concrete & Abstract Syntax Tree) ]
         │
         ▼
[ 3. Semantic Analyzer & EffectScopeStack (Type & Borrow Checking) ]
         │
         ▼
[ 4. AbuyaMIR Lowering (SSA Form / Explicit DROP Emission) ]
         │
         ├──► [ Optimizer: Constant Folding / Dead-Code / Copy Propagation ]
         │
         ▼
[ 5. Unified Multi-Target Codegen ]
         ├──► Register VM Bytecode (.abyc)
         ├──► WebAssembly (.wasm / .wat)
         └──► Native Code via LLVM IR (.ll -> clang -> ELF / Mach-O / PE)
```

1. **Lexical Analysis (`src/abuya/lang/lexer.ts`):** Validates UTF-8 encoding, calculates precise byte/line/column spans, normalizes Unicode NFC, and tokenizes authentic Dholuo keywords, ownership sigils (`^`, `&`, `&!`), and effect annotations (`!{...}`). English keywords trigger `E_PURE_DHOLUO`.
2. **Pratt Parsing (`src/abuya/lang/parser.ts`):** Expression-precedence parser constructing a clean typed Abstract Syntax Tree (AST), supporting pipeline chaining (`|>`), typed parameter signatures, and algebraic sum types.
3. **Semantic Checking (`src/abuya/lang/sema.ts`):** 
   - Resolves lexical scopes and verifies symbol declarations.
   - Enforces linear ownership: detects illegal double-moves (`E_USE_AFTER_MOVE`) and concurrent mutable borrows (`E_CONFLICT_BORROW`).
   - Maintains an `EffectScopeStack`: mutating variables requires `!{lok}`; I/O requires `!{nyis}`; calling restricted effects emits `E_EFFECT_CALL`.
4. **SSA Mid-Level IR (`src/abuya/lang/mir.ts`, `src/abuya/lang/ssa.ts`):** Lowers AST statements into Static Single Assignment basic blocks with $\phi$ nodes. Emits explicit `DROP` opcodes for all out-of-scope allocations.
5. **Optimization Passes:** 
   - Constant evaluation and folding across arithmetic and logical operations.
   - Dead-code elimination (DCE) pruning unreachable blocks.
   - **Copy Propagation** eliminating redundant register moves (`rB = rA`) across basic block transitions.

---

## 6. Abuya Studio Flagship IDE & Design System

Abuya includes **Abuya Studio**, a flagship desktop and web IDE tailored natively to the Abuya language. Its architecture adheres to the [Abuya IDE Design System Specification](docs/ABUYA_IDE_DESIGN_SYSTEM.md):

* **Scandinavian & African Minimalist Palette:**
  - Deep dark obsidian canvas (`#0A0D12` / `#0B0D10`), structural surface cards (`#101318`, `#161A21`), and crisp hairline borders (`1px solid #1F242D`).
  - High-contrast syntax tokens: Dholuo keywords in bold lavender (`#C084FC`), ownership sigils in mint teal (`#2DD4BF`), effect scopes in sky blue (`#38BDF8`), and types in amber (`#FBBF24`).
* **4px / 8px Layout Grid:**
  - Fixed 48px Activity Rail with SVG icons.
  - Resizable 260px Primary Sidebar (File Explorer, Git Source Control, Global Search, Plugin Host, Educational Hub, Settings).
  - Central Split Editor Canvas supporting Monaco split-views (horizontal/vertical) with real-time CodeLens function complexity metrics.
  - 340px Right Drawer housing the **Live Pipeline Inspector** (interactive AST tree, formatted SSA IR, and D3/Graphviz CFG flowchart).
  - 220px Bottom Drawer featuring tabbed XTerm PTY Bash terminal, build log stream, and interactive problem diagnostics.
* **Bilingual Error & Keyword Mapping Engine (`language/keyword_map.json`):**
  - Refactored `errorParser.ts` maps all compiler diagnostics, hints, and IDE notifications to authentic Dholuo.
  - Compiler diagnostics (`E_PURE_DHOLUO`, `SyntaxError`, `TypeError`, `BorrowError`, `EffectError`) display both the formal code and localized Dholuo advice (`Ketho`, `Siem`, `Paro`).
* **Hyper-3D Emblem Studio:**
  - Procedural Three.js 3D gemstone badge rendering real-time compiler telemetry (idle obsidian, compiling amber glow, error crimson, and ok emerald).
* **Puonjruok Abuya (Educational Hub):**
  - Interactive, step-by-step curriculum with one-click runnable examples teaching Dholuo programming from basic variables to coroutines and AI vector math.

---

## 7. Package & Build System (`Abuya.toml` & `Abuya.lock`)

Abuya projects use a deterministic package manifest and lockfile format:

### `Abuya.toml` Manifest
```toml
[package]
name = "chenro_mar_abuya"
version = "1.0.0"
authors = ["Abuya Core Team <dev@abuya.lang>"]
entry = "examples/abuya_independent.aby"

[capabilities]
allowed = ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko"]

[dependencies]
# Dependencies with semantic version constraints
```

### `Abuya.lock` Reproducibility
The build system generates a bit-for-bit reproducible `Abuya.lock` file containing SHA-256 hashes of every source document and dependency. Any source tampering or non-deterministic build artifact causes compilation to halt immediately.

---

## 8. Command-Line Interface (`abuya`)

The single `abuya` binary provides all development workflows:

```bash
# Execute source on Register VM (.abyc)
abuya run examples/abuya_independent.aby       # (Dholuo alias: abuya ring)

# Run static type, borrow, and effect verification
abuya check examples/abuya_independent.aby     # (Dholuo alias: abuya rang)

# Compile to WebAssembly (.wasm) or LLVM IR
abuya build examples/abuya_independent.aby --target wasm
abuya build examples/abuya_independent.aby --target llvm

# Canonical code formatting
abuya fmt examples/abuya_independent.aby --write # (Dholuo alias: abuya chan)

# Execute test assertion suites
abuya test tests/abuya_lang.test.ts            # (Dholuo alias: abuya pim)

# Start the interactive REPL
abuya repl                                     # (Dholuo alias: abuya nyasaye)

# Print terminology registry status
abuya terms                                    # (Dholuo alias: abuya weche)
```

---

## 9. Getting Started

### Prerequisites
* **Node.js 20+** or **Bun** (for the TypeScript compiler pipeline and development server)
* **LLVM 14+** (optional: `clang`, `opt`, `llvm-as`, `lli` for native codegen verification)
* **Modern Web Browser** (Chrome, Firefox, Safari, Edge with WebGL 2.0 support for Abuya Studio)

### Installation & Launch

```bash
# 1. Clone repository & install dependencies
git clone https://github.com/LUCANCAELUM/Abuya.git
cd Abuya
npm install

# 2. Run the full verification test suite (9 test suites, 0 failures)
npm test

# 3. Start the Abuya Studio Desktop & Web IDE on http://localhost:3000
npm run dev
```

Visit `http://localhost:3000` in your browser to experience Abuya Studio.

---

## 10. Repository Structure

```text
.
├── Abuya.toml                  # Root package manifest
├── Abuya.lock                  # Hermetic SHA-256 package lockfile
├── package.json                # Scripts & workspace configuration
├── SPEC.md                     # Authoritative language specification
├── README.md                   # Complete architectural reference manual
├── docs/                       # Formal Specification Documents
│   ├── ABUYA_ARCHITECTURE.md   # Single-source compiler pipeline specification
│   ├── ABUYA_IDE_DESIGN_SYSTEM.md # Authoritative IDE visual & design system spec
│   ├── ABUYA_SPEC_ROADMAP.md   # 8-phase implementation roadmap
│   ├── ABUYA_PHASE1_SPEC.md    # Phase 1: Lexical rules & morphology
│   ├── ABUYA_PHASE2_SPEC.md    # Phase 2: Parser, AST & EBNF grammar
│   ├── ABUYA_PHASE3_SPEC.md    # Phase 3: Semantic analysis & EffectScopeStack
│   ├── ABUYA_PHASE4_SPEC.md    # Phase 4: AbuyaMIR SSA & optimizer
│   ├── ABUYA_PHASE5_SPEC.md    # Phase 5: Register VM, WASM & LLVM IR
│   ├── ABUYA_PHASE6_SPEC.md    # Phase 6: Runtime system & region memory
│   ├── ABUYA_PHASE7_SPEC.md    # Phase 7: Standard library & package manager
│   └── ABUYA_PHASE8_SPEC.md    # Phase 8: LSP, formatter & debugger
├── examples/                   # Reference programs
│   ├── abuya_independent.aby   # 100% pure Dholuo multi-domain showcase
│   ├── abuya_architecture.abu  # Architecture verification suite
│   └── acceptance.abu          # Compiler acceptance tests
├── ide/                        # Abuya Studio Desktop & Web IDE
│   ├── index.html              # HTML5 application shell
│   ├── src/
│   │   ├── App.tsx             # Workbench layout & state management
│   │   ├── components/         # TitleBar, EditorSplitView, PipelineInspector, etc.
│   │   │   ├── three/          # 3D Emblem Studio (Three.js procedural mesh)
│   │   ├── language/           # Monarch tokenizer, themes, errorParser
│   │   │   ├── abuyaMonarch.ts # Monarch syntax rules for Dholuo
│   │   │   ├── abuyaTheme.ts   # Obsidian, Lolwe Dusk, Daylight themes
│   │   │   ├── errorParser.ts  # Bilingual diagnostic parser & translator
│   │   │   └── keyword_map.json# Authoritative Dholuo keyword translation map
│   │   └── styles/tokens.css   # CSS design tokens & Tailwind imports
├── language/
│   └── keyword_map.json        # Root mirror of Dholuo keyword map
├── src/                        # Core Compiler & Runtime Source
│   ├── cli.ts                  # Unified CLI executable
│   ├── server.ts               # Express & WebSocket PTY backend server
│   ├── ide/                    # Backend API routes for workspace & CLI
│   └── abuya/
│       └── lang/               # Authoritative Single-Core Compiler Pipeline
│           ├── ast.ts          # AST nodes & type hierarchy
│           ├── lexer.ts        # UTF-8, NFC, and pure Dholuo lexer
│           ├── parser.ts       # Pratt precedence parser
│           ├── sema.ts         # Type checker & EffectScopeStack
│           ├── mir.ts          # AbuyaMIR SSA representation
│           ├── ssa.ts          # SSA CFG optimization & copy propagation
│           ├── codegen.ts      # Bytecode, WASM & LLVM IR emitters
│           ├── vm.ts           # Register VM execution engine
│           ├── runtime.ts      # RegionMemoryManager & ActorScheduler
│           ├── stdlib_ffi.ts   # Multi-domain standard library & FFI
│           ├── pkg.ts          # Package manager & lockfile generator
│           ├── lsp.ts          # Language server protocol implementation
│           ├── formatter.ts    # Canonical source code formatter
│           ├── debugger.ts     # Step debugger & telemetry profiler
│           └── visualizer.ts   # Graphviz DOT & SVG CFG generator
├── terminology/
│   ├── vocabulary.json         # 1000+ authentic Dholuo entries
│   └── messages.json           # Localized diagnostic message catalog
└── tests/
    └── abuya_lang.test.ts      # Comprehensive compiler & runtime test suite
```

---

## 11. Testing & Verification

The codebase includes an adversarial test suite validating each compiler stage:

```bash
# Execute test suite
npm test
```

### Verified Test Matrix:
* **Test 21:** Copy Propagation eliminates redundant register moves & serializes SSA CFG with $\phi$ nodes.
* **Test 22:** Pure Dholuo vocabulary program execution and compilation.
* **Test 23:** Vocabulary expansion: 1,000+ implemented keywords and operators with authentic status.
* **Test 24:** Standard library parity: 200+ methods registered across 15+ modules.
* **Test 25:** Pure Dholuo program calling C builtins and stdlib runs on Register VM.
* **Test 26:** Pure Dholuo enforcement: English keywords strictly rejected with `E_PURE_DHOLUO`.
* **Test 27:** Pure Dholuo native type annotations and effect signatures compile cleanly.
* **Test 28:** Multi-Domain capabilities: Mobile UI, sensors, HTTP REST, DB, and AI execute cleanly.
* **Test 29:** `keyword_map.json` translations and `errorParser` Dholuo diagnostics enrichment verified.

---

## 12. Linguistic Integrity & Community Engagement

Abuya treats Dholuo as a living, structured natural language:
- All linguistic data is cataloged in `terminology/vocabulary.json` with part of speech, semantic gloss, and validation status (`authentic` / `implemented`).
- No invented vocabulary is presented as historical Dholuo.
- The community is actively invited to review and contribute to vocabulary refinements via pull requests and issue discussions.

---

## 13. License

Abuya is open-source software licensed under the MIT License. See [LICENSE](LICENSE) for full details.
