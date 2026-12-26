# ABUYA — Phase 3: Parser, Abstract Syntax Tree & Pratt Precedence

**Specification Version:** `0.1.0`  
**Phase:** `PHASE 3 · COMPLETE`  
**Module(s):** `src/abuya/lang/ast.ts`, `src/abuya/lang/parser.ts`  

---

## 1. Objectives & Architectural Guarantees

Phase 3 lowers `AbuyaToken[]` streams into a strongly typed `ProgramAst` without side effects or runtime assumptions.

1. **Panic-Mode Error Recovery:** Syntax errors record structured `ParseError` diagnostics and synchronize to the next statement/declaration boundary (`;`, `}`, or module-level keyword) so multiple diagnostics are surfaced in one pass.
2. **10-Level Pratt Expression Precedence:** Expressions obey deterministic binding power across assignment, pipelines (`|>`), boolean logic, comparisons, arithmetic, unary/morphological prefixes (`^`, `&`, `&!`, `-`, `not`), and postfix calls/indexing/field access.
3. **Algebraic Data Types & Exhaustive Match:** First-class `type Name<T...> = Variant(...) | ...;` declarations and `nyiso` pattern-matching expressions with optional `if` guards.
4. **Structured Coroutines & Loops:** `miyo` generator/actor functions (`yield expr;`), `while`, `for x in iter`, and `repeat count times`.

---

## 2. AST Node Taxonomy (`src/abuya/lang/ast.ts`)

- **Module Items (`ModuleItem`):**
  - `Import`: `import path.to.mod [as alias];`
  - `TypeDecl`: `type Result<T, E> = Yie(T) | Ketho(E);`
  - `FuncDecl` (`FuncDeclNode`): `function` / `miyo` declarations with `ParamDecl[]` (including `^`/`&`/`&!` ownership markers), optional `-> TypeExpr`, mandatory `effectAnnotation: EffectAnnotation` (`!{pure}`, `!{mut}`, `!{io}`, `!{net}`, `!{sys}`, `!{clock}`, `!{unsafe}`), `isCoroutine` flag, and `StmtNode[]` body
  - `Stmt`: top-level statements
- **Statements (`StmtNode`):**
  - `Binding` (`chwech [^|&|&!] name [: Type] = expr;`)
  - `AssignStmt` (`=`, `+=`, `-=`, `*=`, `/=`)
  - `Conditional` (`nyiso cond { ... } [else { ... }]`)
  - `While`, `For`, `Repeat`, `Return` (`dwoko`), `Yield` (`yield`), `ExprStmt`, `Block` (`BlockNode` with mandatory `effectAnnotation: EffectAnnotation`, supporting explicit `!{...} { ... }` blocks)
- **Expressions (`ExprNode`):**
  - Literals (`Int`, `Float`, `Str`, `Bool`), `Ident`, `Array`
  - `Unary`, `Morph` (`^`/`&`/`&!`), `Binary`, `Assign`, `Pipe` (`|>`)
  - `Call`, `Field`, `Index`, `Match` (`nyiso expr { pat [if guard] => body, ... }`), `ResultOk` (`Yie`), `ResultErr` (`Ketho`)
- **Patterns (`PatternNode`):**
  - `Wildcard` (`_`), `Ident`, `IntLit`, `StrLit`, `BoolLit`, `Ctor` (`Yie(x)`, `Ketho(e)`)

---

## 3. Pratt Precedence & Associativity Contract

| Level | Operators | Associativity | Notes |
| --- | --- | --- | --- |
| 1 | `=`, `+=`, `-=`, `*=`, `/=` | Right | L-value target checked downstream |
| 2 | `\|>` | Left | Pipeline desugaring in MIR (`lhs \|> f(a)` -> `f(lhs, a)`) |
| 3 | `or` | Left | Logical disjunction |
| 4 | `and` | Left | Logical conjunction |
| 5 | `==`, `!=` | None | Non-associative equality |
| 6 | `<`, `>`, `<=`, `>=` | None | Non-associative relational |
| 7 | `+`, `-` | Left | Additive |
| 8 | `*`, `/`, `%` | Left | Multiplicative |
| 9 | `-`, `not`, `^`, `&`, `&!` | Right (Prefix) | Unary & morphological ownership/borrow operators |
| 10 | `(...)`, `[...]`, `.field` | Left (Postfix) | Call, index, field projection |

---

## 4. Parser Disambiguation Rules

- **`nyiso` Conditional vs `nyiso` Match:** Following the subject expression after `nyiso`, the parser checks lookahead tokens inside `{ ... }`. Presence of a `=>` arm arrow at top brace depth selects `Match`; otherwise it parses a conditional `Block` with optional `else { ... }`.
- **Pipeline RHS:** Supports both `lhs |> fn(arg2, ...)` and bare identifier stage `lhs |> fn`.

---

## 5. Verification Criteria

- All ADTs (`Result<T, E>`, `Option<T>`, custom enums), generic type parameters, effect sets (`!{pure, io}`), and `nyiso` match arms parse cleanly with zero ambiguity.
- Malformed statements recover at `;` / `}` boundaries and report `E_PARSE` / `E_PARSE_IDENT` with accurate `SourceSpan`.
