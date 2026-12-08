# ABUYA Language Specification (`SPEC.md`)

**Version:** 1.0.0-draft  
**Status:** Authoritative Reference  
**Compiler Pipeline:** Rust Frontend (`AST` → `HIR` → `SSA MIR`) → `LLVM` / `Bytecode VM` / `WASM`  
**Runtime ABI:** `libabuya_rt` (`extern "C"`)

---

## 1. Design Philosophy & Five Pillars

Abuya is a statically typed, memory-safe, capability-secure systems and application language grounded in the phonological and morphological structures of **Dholuo**. Rather than acting as a lexical skin over C or Python, Abuya encodes ownership, mutability, and effect scopes directly into morphological markers and Advanced Tongue Root (ATR) vowel harmony.

1. **Algorithmic (`chwech`, `nyiso`, `dwoko`):** Expression-oriented control flow lowering uniformly to Static Single Assignment (SSA) Mid-Level IR.
2. **Bi-tonal & Morphological:** Lexical tone markers and ATR vowel harmony distinguish mutability, borrow lifetimes, and side-effect scopes.
3. **Unified Paradigms:** Seamless interoperation between imperative state mutation, pure declarative expressions, and isolated actor concurrency.
4. **Yield (`miyo`):** First-class cooperative coroutines and lazy pull-streams compiled into deterministic state machines.
5. **Architecture:** Zero-implicit-authority capability sandboxing, deterministic region/ownership memory safety, and multi-target portability (Native, Bytecode VM, WebAssembly).

---

## 2. Lexical Structure & Phonological Rules

### 2.1 Character Set & Encoding
All Abuya source files (`.aby`) MUST be valid UTF-8. Identifiers support Unicode NFC normalization, including Dholuo orthographic characters (`ŋ`, `ny`, `th`, `dh`, `ch`, `sh`) and diacritical tone markers.

### 2.2 Comments
```abuya
// Single-line comment
/* Multi-line /* nested */ block comment */
/// Documentation comment attached to the following declaration
```

### 2.3 Keywords & Reserved Vocabulary
| Dholuo Keyword | English Concept | Semantic Role |
|---|---|---|
| `ket` | let | Mutable / owned binding |
| `chik` | const | Immutable compile-time binding |
| `siko` | fixed | Persistent region-allocated state |
| `loko` | mutable | Mutable shared reference |
| `nyis` | print | Console output intrinsic |
| `ka` / `nyiso` | if | Conditional branching |
| `to` | else | Alternative branch |
| `kinde` | while | Conditional loop |
| `kendo` | repeat | Bounded iteration (`n sa`) |
| `tich` | function | Subroutine definition |
| `tich_machiegni` | async | Asynchronous coroutine |
| `rit_nyaka` | await | Coroutine synchronization point |
| `dok` | return | Function return |
| `miyo` | yield | Stream / generator yield |
| `wuok` | break | Loop termination |
| `dhi_nyime` | continue | Loop iteration advance |
| `tem` / `kawo` / `gikone` | try / catch / finally | Structured exception handling |
| `pimo` | match | Exhaustive pattern matching |
| `kido_gik` | class | Nominal object type |
| `chik_tich` | interface | Structural trait / interface |
| `kel` / `kaka` | import / as | Module importation |

---

## 3. Syntax & Grammar (EBNF)

```ebnf
program        ::= { statement } ;
statement      ::= let_stmt | assign_stmt | print_stmt | if_stmt | while_stmt | repeat_stmt | func_def | return_stmt | yield_stmt | expr_stmt ;
let_stmt       ::= ("ket" | "chik" | "siko" | "loko") IDENT [ ":" type_ann ] "=" expr ;
assign_stmt    ::= expr "=" expr ;
print_stmt     ::= "nyis" expr { "," expr } ;
if_stmt        ::= ("ka" | "nyiso") expr ":" block [ "to" ":" block | "to" if_stmt ] ;
while_stmt     ::= "kinde" expr ":" block ;
repeat_stmt    ::= "kendo" expr "sa" ":" block ;
func_def       ::= "tich" IDENT "(" [ param_list ] ")" [ "->" type_ann ] ":" block ;
return_stmt    ::= "dok" [ expr ] ;
yield_stmt     ::= "miyo" [ expr ] ;
expr_stmt      ::= expr ;
expr           ::= pipe_expr ;
pipe_expr      ::= or_expr { "|>" or_expr } ;
or_expr        ::= and_expr { ("or" | "kata") and_expr } ;
and_expr       ::= not_expr { ("and" | "kod") not_expr } ;
not_expr       ::= "ok" not_expr | comparison ;
comparison     ::= arith_expr [ cmp_op arith_expr ] ;
arith_expr     ::= term { ("+" | "-") term } ;
term           ::= factor { ("*" | "/" | "//" | "%") factor } ;
factor         ::= primary { arg_suffix } ;
primary        ::= NUMBER | STRING | "adier" | "miriambo" | "onge" | IDENT | "(" expr ")" | "[" [ expr { "," expr } ] "]" ;
```

---

## 4. Type System, Ownership & Effect Analysis

Abuya enforces static type safety combined with zero-GC ownership rules:
- **ATR Vowel Harmony:** `+ATR` stems default to immutable owned values (`chik`), whereas `-ATR` stems indicate mutable shared state (`loko`).
- **Effect Tracking:** Functions declare capability requirements (`fs`, `net`, `sys`) ensuring sandboxed containment.

---

## 5. Intermediate Representation & SSA Semantics

All control flow lowers into Static Single Assignment (SSA) Mid-Level Intermediate Representation (`abuya-mir`), consisting of basic blocks, phi nodes, stack slots, and drop flags. Optimizations include constant propagation, dead-code elimination, and closure lifting.

---

## 6. Runtime System & Memory Architecture

- **Zero-GC Memory Manager:** Region and arena allocation with deterministic RAII drop semantics.
- **M:N Work-Stealing Scheduler:** Cooperative concurrency engine powering `miyo` coroutines and bounded actor mailboxes.
- **Capability Sandbox:** Kernel-level permission checks restricting unauthorized file or network operations.

---

## 7. Standard Library & FFI

- **`core`:** Primitives, UTF-8 string slices, math intrinsics, iterators.
- **`std`:** File system operations (`yie_fayil`), networking (`yie_mbui`), synchronization, and JSON serialization.
- **FFI:** Zero-cost `extern "C"` foreign function interface interoperating with C and WebAssembly host environments.

---

## 8. Tooling Ecosystem (CLI, LSP, Formatter, Debugger)

- **`abuya` CLI:** Commands for `init`, `run`, `build`, `test`, `fmt`, `doc`, `repl`.
- **`abuya-lsp`:** Real-time diagnostics, semantic hover types, and autocompletion.
- **Debugger & Profiler:** Time-travel debugging and execution tracing for performance analysis.
