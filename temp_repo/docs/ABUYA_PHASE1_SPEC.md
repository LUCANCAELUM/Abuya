# ABUYA — Phase 1: Formal Language Specification & Morphological Semantics

**Specification Version:** `0.1.0`  
**Phase:** `PHASE 1 · ACTIVE`  
**Status:** Architecture Specification & Morphological Semantics  

---

## 1. Foundational Language Identity

ABUYA is an independent general-purpose programming language with its own computational identity, not an alternative spelling of another programming language.

### 1.1 Language Definition

| Property | Specification |
| --- | --- |
| Name | ABUYA |
| Language family | Independent general-purpose language |
| Primary human language | Dholuo |
| Source encoding | UTF-8 |
| Unicode normalization | NFC |
| Source extension | `.aby` |
| Bytecode extension | `.abyc` |
| Manifest | `Abuya.toml` |
| Lockfile | `Abuya.lock` |
| Compiler implementation | Rust |
| Primary execution model | Register-based VM |
| Native backend | LLVM IR |
| Portable backend | WebAssembly |
| Memory model | Static ownership and deterministic destruction |
| Concurrency | Structured lightweight actors and coroutines |
| Error model | Algebraic results and structured propagation |

### 1.2 Architectural Invariants

1. There is only one authoritative compiler frontend.
2. Rust owns lexing, parsing, semantic analysis and IR generation.
3. JavaScript is not allowed to independently parse or execute ABUYA.
4. Python is retained exclusively for testing, fuzzing, benchmarking and migration support until formally retired.
5. Every backend consumes the same validated intermediate representation.
6. No runtime garbage collector is required for ordinary statically owned values.
7. Unsafe operations must be explicitly controlled.
8. Capabilities must be enforced at runtime boundaries.
9. The language must be deterministic where its specification promises determinism.
10. The language's syntax and semantics must be formally documented before implementation.

---

## 2. Core Syntax and Linguistic Identity

### 2.1 Linguistic Principles

Dholuo's ATR vowel harmony and lexical tone are genuine linguistic features. Assigning ownership, mutability, or memory permissions directly to vowel harmony or tone would be an invented programming convention rather than an established Dholuo grammatical rule.

Accordingly:

- The compiler distinguishes actual Dholuo linguistic properties from formal computational conventions.
- Tone is **never** required to distinguish two identifiers; the first compiler release does not depend on tone marks for parsing.
- ATR vowel harmony **never** silently changes a word's meaning or mutability; ATR-positive and ATR-negative allomorphs resolve to the exact same canonical token and semantic operation.
- Ownership (`^`, `&`, `&!`) and effects (`!{...}`) are explicitly represented in the written form.
- Every proposed keyword carries an explicit linguistic validation status in `terminology/vocabulary.json`.

### 2.2 Proposed Native Constructs

| Construct | Proposed Meaning | Validation Status |
| --- | --- | --- |
| `chwech` | Binding / declaration | Pending |
| `nyiso` | Conditional / pattern selection | Pending |
| `dwoko` | Return | Pending |
| `miyo` | Coroutine / actor operation | Pending |
| `Yie` | Successful result | Pending |
| `Ketho` | Error / failure result | Pending |
| `adiera` / `ma adiera` | Boolean literals (provisional) | Provisional / Pending |

### 2.3 Compilation Pipeline

```text
ABUYA SOURCE (.aby)
     |
     v
RUST FRONTEND (abuya-lexer -> abuya-parser)
     |
     v
ABUYA AST
     |
     v
ABUYA SEMANTIC ANALYSIS (abuya-sema: types, ownership, lifetimes, effects)
     |
     v
ABUYA MIR (abuya-mir)
     |
     +----------+-----------+
     |          |           |
     v          v           v
  ABUYA VM    LLVM IR      WASM
     |          |           |
     v          v           v
  EXECUTION   NATIVE      PORTABLE
```

No backend may introduce its own independent interpretation of ABUYA semantics.

---

## 3. Formal Lexical Specification

### 3.1 Character Encoding & Spans

ABUYA source files must be valid UTF-8. Before lexical analysis:

1. Validate UTF-8 and reject malformed Unicode.
2. Normalize source identifiers to Unicode NFC.
3. Preserve original source bytes for diagnostics and source mapping.
4. Maintain original byte offsets alongside Unicode scalar positions and grapheme cluster positions.
5. Never normalize string literal contents in ways that alter their data.
6. Compare all identifiers using their NFC-normalized representation.

### 3.2 Identifier Rules

```ebnf
identifier       = identifier_start, { identifier_continue } ;
identifier_start = unicode_letter | "_" ;
identifier_continue = unicode_letter | unicode_number | "_" ;
```

### 3.3 Explicit Morphological Markers

```text
^value       Owned value / ownership transfer
&value       Shared immutable borrow
&!value      Exclusive mutable borrow

!{pure}      Pure effect
!{mut}       State mutation effect
!{io}        Input/output effect
!{net}       Network effect
!{sys}       Operating-system effect
!{clock}     Clock / time effect
!{unsafe}    Explicitly controlled unsafe effect
```

### 3.4 Canonical Morphological Token Record

```rust
pub struct MorphologicalToken {
    pub canonical_keyword: Keyword,
    pub atr_class: Option<AtrClass>,
    pub tone_metadata: Option<TonePattern>,
    pub ownership_marker: Option<OwnershipMarker>,
    pub effect_marker: Option<EffectMarker>,
    pub source_span: SourceSpan,
}

pub enum AtrClass {
    Positive,
    Negative,
}

pub enum OwnershipMarker {
    Owned,
    SharedBorrow,
    ExclusiveBorrow,
}
```

---

## 4. Formal Grammar (ABUYA EBNF)

```ebnf
program = { module_item } ;

module_item =
      import_declaration
    | type_declaration
    | function_declaration
    | coroutine_declaration
    | constant_declaration
    | statement ;

import_declaration =
    "import", module_path, [ "as", identifier ], ";" ;

module_path = identifier, { ".", identifier } ;

constant_declaration =
    "chwech", identifier, ":", type, "=", expression, ";" ;

function_declaration =
    "function", identifier, "(", [ parameter_list ], ")",
    [ "->", type ], [ effect_annotation ], block ;

parameter_list = parameter, { ",", parameter } ;
parameter = [ ownership_marker ], identifier, ":", type ;
ownership_marker = "^" | "&" | "&!" ;

effect_annotation = "!{", [ effect_list ], "}" ;
effect_list = effect, { ",", effect } ;
effect = "pure" | "mut" | "io" | "net" | "sys" | "clock" | "unsafe" ;

statement =
      binding_statement
    | assignment_statement
    | conditional_statement
    | loop_statement
    | return_statement
    | yield_statement
    | expression_statement
    | match_expression
    | block ;

binding_statement =
    "chwech", [ ownership_marker ], identifier, [ ":", type ], "=", expression, ";" ;

assignment_statement = expression, assignment_operator, expression, ";" ;
assignment_operator = "=" | "+=" | "-=" | "*=" | "/=" ;

conditional_statement = "nyiso", expression, block, [ "else", block ] ;
return_statement = "dwoko", [ expression ], ";" ;
block = "{", { statement }, "}" ;

loop_statement = while_statement | for_statement | repeat_statement ;
while_statement = "while", expression, block ;
for_statement = "for", identifier, "in", expression, block ;
repeat_statement = "repeat", expression, "times", block ;

type_declaration =
    "type", identifier, [ generic_parameters ], "=",
    type_variant, { "|", type_variant }, [ ";" ] ;

type_variant = identifier, [ "(", [ type_list ], ")" ] ;
generic_parameters = "<", identifier, { ",", identifier }, ">" ;

match_expression = "nyiso", expression, "{", { pattern_arm }, "}" ;
pattern_arm = pattern, [ "if", expression ], "=>", expression, "," ;
pattern = identifier | literal | "_" | identifier, "(", pattern_list, ")" ;

coroutine_declaration =
    "miyo", identifier, "(", [ parameter_list ], ")",
    [ "->", type ], [ effect_annotation ], block ;
yield_statement = "yield", expression, ";" ;
```

---

## 5. Operator Precedence and Associativity (Pratt Parser)

| Precedence | Operators | Associativity |
| --- | --- | --- |
| 1 | `=`, `+=`, `-=`, `*=`, `/=` | Right |
| 2 | `\|>` | Left |
| 3 | `or` | Left |
| 4 | `and` | Left |
| 5 | `==`, `!=` | Non-associative |
| 6 | `<`, `>`, `<=`, `>=` | Non-associative |
| 7 | `+`, `-` | Left |
| 8 | `*`, `/`, `%` | Left |
| 9 | Unary (`-`, `not`, `^`, `&`, `&!`) | Right |
| 10 | Call `(...)`, index `[...]`, field `.ident` | Left |

---

## 6. Hybrid Type System & Typing Judgments

### 6.1 Primitive & Compound Types

- **Signed integers:** `I8`, `I16`, `I32`, `I64`, `I128`
- **Unsigned integers:** `U8`, `U16`, `U32`, `U64`, `U128`
- **Floating point:** `F32`, `F64`
- **Scalar & special:** `Bool`, `Char`, `String`, `Unit`, `Never`
- **Compound:** `Array<T>`, `Slice<T>`, `List<T>`, `Map<K, V>`, `Set<T>`, `Tuple<T...>`, `Option<T>`, `Result<T, E>`, `Stream<T>`, `Actor<T>`

### 6.2 Typing Judgments

$$\Gamma; \Omega; \Lambda \vdash e : T \;!\; \epsilon$$

- $\Gamma$: variable and type environment
- $\Omega$: ownership and borrowing environment
- $\Lambda$: lifetime and region environment
- $e$: expression
- $T$: inferred or declared type
- $\epsilon$: effect set

---

## 7. Ownership and Borrowing Semantics

- `^value` (**Owned**): Transfers ownership to the receiving context; previous owner becomes moved/invalid unless `Copy`.
- `&value` (**Shared Borrow**): Grants temporary immutable read access; multiple shared borrows may coexist.
- `&!value` (**Exclusive Borrow**): Grants exclusive mutable access; precludes concurrent `&` or `&!` borrows of the same binding.

### Enforced Invariants

1. No use-after-move.
2. No invalid double ownership.
3. No dangling references or references outliving their owner.
4. No conflicting mutable references.
5. No mutation through immutable (`&`) references.
6. No unsafe aliasing in safe code.
7. No data races in safe concurrent execution.
