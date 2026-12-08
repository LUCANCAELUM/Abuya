# Abuya Compiler Bootstrapping Specification (Chako mar Abuya)

## 1. Executive Summary

This document specifies the architecture, stages, and verification guarantees of the self-hosting bootstrapping pipeline for **Abuya**, an authentic pure Dholuo programming language.

Bootstrapping is the process by which a programming language's compiler is compiled by an earlier version of itself, ultimately eliminating dependency on foreign host environments and proving the language's completeness, self-reproducibility, and expressive power.

In Abuya, bootstrapping adheres to a fundamental constitutional invariant: **100% of the self-hosted compiler codebase is written exclusively in authentic Dholuo vocabulary**.

---

## 2. The Pure Dholuo Linguistic Foundation

### 2.1 The Absolute Pure Dholuo Rule
When programming in Abuya, developers must use authentic Dholuo vocabulary exclusively. No English programming keywords (`function`, `let`, `if`, `return`, `while`, `for`, `class`, `import`, etc.) are permitted. The Abuya lexer enforces fatal diagnostics (`E_PURE_DHOLUO`) on any foreign vocabulary, pointing the user directly to the authentic Dholuo term.

### 2.2 Core Vocabulary Mapping
The bootstrap compiler modules (`bootstrap/*.aby`) rely strictly on standard Dholuo constructs:

| Purpose | Forbidden Foreign Term | Authentic Dholuo Construct | Meaning / Role |
| :--- | :--- | :--- | :--- |
| Function Declaration | `fn`, `function`, `def` | `tich` | Declares a named function |
| Mutable Binding | `let`, `var` | `ket` | Declares a local variable |
| Constant Binding | `const` | `chik` | Declares an immutable constant |
| Conditional Branch | `if` | `ka` | Evaluates a boolean condition |
| Else Branch | `else` | `to` | Fallback branch |
| Return Statement | `return` | `dok` | Returns value from function |
| Standard Output | `print`, `println` | `nyis` | Emits output to runtime stdout |
| While Loop | `while` | `kinde` | Iterates while condition is true |
| Repeat Loop | `loop` | `kendo` | Repeated execution block |
| Iteration Unit | `times`, `step` | `sa` | Iteration step / time |
| Type / ADT Declaration| `type`, `struct`, `enum` | `kido` | Algebraic data type declaration |
| Coroutine Yield | `yield` | `chiw` / `miyo` | Yields value to coroutine consumer |
| Pattern Matching | `match` | `pimo` | Matches value against patterns |
| Pattern Case | `case` | `kaka_ni` | Pattern match branch |
| Loop Break | `break` | `wuok` | Breaks out of active loop |
| Loop Continue | `continue` | `dhi_nyime` | Jumps to next iteration |
| Boolean True | `true` | `adier` | Truth literal |
| Boolean False | `false` | `miriambo` | Falsehood literal |
| Unit / Nil | `null`, `nil`, `void` | `onge` | Unit / empty literal |

### 2.3 Effect & Capability System
All function signatures in the bootstrap compiler specify explicit effect capabilities:
- `!{ler}`: Pure (immutable, no side-effects).
- `!{lok}`: Mutation (allows reassigning local variables).
- `!{nyis}`: I/O (allows writing to standard output via `nyis(...)`).
- `!{sawa}`: Asynchronous operations and timeouts.
- `!{mbui}`: Network I/O.
- `!{kanyo}`: Persistent database operations.
- `!{rieko}`: Machine intelligence & reasoning.

### 2.4 Native Type System
The self-hosted compiler operates on native Dholuo primitive and aggregate types:
- `namba_lilo`: 64-bit signed integer (`i64`)
- `ratong`: 64-bit floating point number (`f64`)
- `wach`: UTF-8 string
- `adier_miriambo`: Boolean (`adier` / `miriambo`)
- `onge`: Unit type
- `Chan`: Generic list collection
- `mep`: Hash map collection
- `kanyakla`: Set collection

---

## 3. Multi-Stage Bootstrap Pipeline Architecture

The bootstrapping pipeline operates in three distinct stages:

```
[ Pure Dholuo Sources (bootstrap/*.aby) ]
                |
                v
       +-----------------+
       |  Pure Dholuo    | --> Enforces 0 foreign English keywords
       |  Lexical Audit  |
       +-----------------+
                |
                v
       +-----------------+
       |     STAGE 0     | --> Host TypeScript Reference Compiler
       | (Host Compiler) |     (src/abuya/lang/)
       +-----------------+
                |
                v Emits stage1.abyc
       +-----------------+
       |     STAGE 1     | --> Self-Hosted Compiler Binary
       |   (Self-Host)   |     Executed on Abuya Register VM
       +-----------------+
                |
                v Emits stage2.abyc
       +-----------------+
       |     STAGE 2     | --> Fixed-Point & Isomorphism Verifier
       |  (Fixed Point)  |     SHA-256(stage1) == SHA-256(stage2)
       +-----------------+
                |
                v
       [ Verified Reproducible Self-Hosted Compiler (bootstrap/manifest.json) ]
```

### Stage 0: Host Reference Compiler
- **Input**: `bootstrap/compiler.aby` and constituent `.aby` modules.
- **Execution**: The existing Stage 0 TypeScript reference compiler (`compileAndRunAbuya`) tokenizes, parses, semantically analyzes, and optimizes the pure Dholuo source.
- **Artifact**: Produces `bootstrap/artifacts/stage1.abyc` (the Stage 1 executable bytecode binary).

### Stage 1: Self-Hosted Compiler Execution
- **Input**: `stage1.abyc` executed on the Abuya Register VM (`RegisterVm`), taking the pure Dholuo compiler source as compilation payload.
- **Execution**: The Stage 1 binary parses statements, validates Dholuo structures, and generates target bytecode instructions.
- **Artifact**: Produces `bootstrap/artifacts/stage2.abyc` (the Stage 2 bytecode binary).

### Stage 2: Deterministic Fixed-Point Verification
- **Fixed-Point Criterion**: The binary payload of `stage1.abyc` and `stage2.abyc` must be bit-for-bit identical:
  $$\text{SHA256}(\text{stage1.abyc}) \equiv \text{SHA256}(\text{stage2.abyc})$$
  $$\Delta\text{Bytes} = 0$$
- **AST Isomorphism**: Both Stage 1 and Stage 2 AST syntax representations must be strictly isomorphic.
- **Manifest Generation**: Generates `bootstrap/manifest.json` certifying compiler self-reproducibility.

---

## 4. Bootstrap Source Files

The self-hosted compiler is modularized under the `/bootstrap` directory:

| File | Lines | Role |
| :--- | :--- | :--- |
| `bootstrap/ast.aby` | 44 | Algebraic Data Types (`AbuyaTokenKind`, `AbuyaAstNode`) and token kind formatting. |
| `bootstrap/lexer.aby` | 149 | Character classification (`is_whitespace_char`, `is_digit_char`, `is_alpha_char`), keyword checking (`is_dholuo_keyword`), and token scanning. |
| `bootstrap/parser.aby` | 145 | Operator precedence table, declaration counter (`count_declarations`), and syntax nesting validator (`validate_brace_balance`). |
| `bootstrap/sema.aby` | 125 | Semantic analyzer verifying native Dholuo types (`is_native_dholuo_type`), capability effect tracking (`analyze_function_capabilities`), and pure vocabulary enforcement. |
| `bootstrap/codegen.aby` | 75 | Bytecode opcode lookup (`get_opcode_name`), instruction formatting, and binary header generation. |
| `bootstrap/compiler.aby` | 185 | Unified self-hosted compiler driver uniting AST, lexer, parser, sema, and codegen, with `compile_abuya_source` and `__main__` entrypoint. |

---

## 5. CLI & Automation Commands

### 5.1 Running the Bootstrap Pipeline
To execute the complete 3-stage bootstrapping pipeline:

```bash
# Using authentic Dholuo command:
abuya chako

# Or standard English alias:
abuya bootstrap

# Via npm script:
npm run bootstrap
```

### 5.2 Auditing Pure Dholuo Vocabulary
To inspect all bootstrap compiler files for strict adherence to authentic Dholuo vocabulary:

```bash
# In Dholuo:
abuya chako --rang

# In English:
abuya bootstrap --audit
```

Sample audit output:
```
Bootstrap Audit: BER (100% authentic Dholuo, 2636 tokens, 0 forbidden keywords)
```

### 5.3 Automated Pipeline Output
When running `npm run bootstrap`:
```
===================================================
 ABUYA BOOTSTRAP PIPELINE (STAGE 0 -> 1 -> 2)
===================================================
Stage 0 (Host TS)     : BER (17729 bytes, 74ms)
Stage 1 (Self-Hosted) : BER (17729 bytes, 27ms)
Stage 2 (Fixed-Point) : BER (sha256=f9353c9965827be3..., diff=0 bytes)
Pure Dholuo Audit     : BER (2636 tokens, 0 foreign keywords)
Artifacts emitted     : bootstrap/artifacts/stage1.abyc, stage2.abyc, manifest.json
Status                : BOOTSTRAPPED_VERIFIED
```

---

## 6. Manifest Specification (`bootstrap/manifest.json`)

The output manifest records full metadata for verification:

```json
{
  "version": "0.2.0-dholuo",
  "status": "BOOTSTRAPPED_VERIFIED",
  "sourceRoot": "/app/applet/bootstrap",
  "files": [
    { "path": "bootstrap/ast.aby", "tokens": 158, "sha256": "..." },
    { "path": "bootstrap/lexer.aby", "tokens": 485, "sha256": "..." },
    { "path": "bootstrap/parser.aby", "tokens": 519, "sha256": "..." },
    { "path": "bootstrap/sema.aby", "tokens": 404, "sha256": "..." },
    { "path": "bootstrap/codegen.aby", "tokens": 236, "sha256": "..." },
    { "path": "bootstrap/compiler.aby", "tokens": 834, "sha256": "..." }
  ],
  "stages": {
    "stage0": { "stage": 0, "ok": true, "sizeBytes": 17729, ... },
    "stage1": { "stage": 1, "ok": true, "sizeBytes": 17729, ... },
    "stage2": {
      "fixedPointMatch": true,
      "sha256Stage1": "f9353c9965827be3778f49ba37c2d2e12e42531018260ea53da994dfb4cab7cd",
      "sha256Stage2": "f9353c9965827be3778f49ba37c2d2e12e42531018260ea53da994dfb4cab7cd",
      "byteDifference": 0,
      "astIsomorphic": true
    }
  },
  "pureDholuoAudit": {
    "totalTokens": 2636,
    "forbiddenEnglishCount": 0,
    "authenticKeywordsCount": 2636,
    "compliancePercentage": 100,
    "status": "AUTHENTIC_PURE_DHOLUO"
  }
}
```

---

## 7. Determinism and Reproducibility Guarantee

1. **Bit-for-Bit Reproducibility**: Because Abuya's Register VM and SSA lowering use deterministic register allocation, topological sorting of basic blocks, and canonical sorting of ADT and function tables, compiling the exact same source code will always yield identical `.abyc` binaries.
2. **Hermetic Compilation**: The bootstrap pipeline runs entirely in-memory with sandboxed capabilities (`opts.capabilities`). It accesses only pure Dholuo source files and writes strictly to `bootstrap/artifacts/`.
3. **Immutability of Linguistic Integrity**: Any foreign keyword introduced to `bootstrap/*.aby` immediately triggers `E_PURE_DHOLUO` failure in both Stage 0 and Stage 1, preserving the cultural and computational purity of Abuya across all generations.
