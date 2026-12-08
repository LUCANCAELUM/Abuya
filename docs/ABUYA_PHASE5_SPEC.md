# ABUYA — Phase 5: Intermediate Representation (ABUYA MIR), SSA Lowering & Optimization

**Specification Version:** `0.1.0`  
**Phase:** `PHASE 5 · COMPLETE`  
**Module(s):** `src/abuya/lang/mir.ts`  

---

## 1. Objectives & Single Source of Truth

Phase 5 defines **ABUYA MIR (`MirModule`)** as the sole intermediate representation consumed by every compiler backend (Register Bytecode VM, WebAssembly, and LLVM IR).

1. **Validated AST Input Only:** MIR lowering never executes on code with lexical, parse, or semantic errors.
2. **Explicit Control-Flow Graph:** All functions (plus synthesized entry `__main__`) lower into labeled basic blocks (`MirBasicBlock`) ending in `Jump`, `Branch`, or `Return` terminators.
3. **Deterministic Destruction:** Scope exits (`Block`, `Conditional`, `While`, `For`, `Repeat`, `Match` arms, function returns) emit explicit `Drop { target }` instructions in reverse declaration order (LIFO).
4. **Pipeline Desugaring:** `lhs |> fn(args...)` lowers strictly to `Call { callee: fn, args: [lhs, ...args] }`.

---

## 2. MIR Instruction Set

| Opcode | Operands | Semantics |
| --- | --- | --- |
| `ConstInt`, `ConstFloat`, `ConstBool`, `ConstStr`, `ConstUnit` | `dest`, literal value | Materialize SSA temporary constant |
| `Copy` / `Move` | `dest`, `src` | Copy or ownership-transfer value |
| `Borrow` | `dest`, `src`, `mode` (`SharedBorrow` / `ExclusiveBorrow`) | Construct tracked borrow handle |
| `Drop` | `target` | Deterministic end-of-scope destruction |
| `BinOp` / `UnaryOp` | `dest`, op, operands | Arithmetic, comparison, boolean operations |
| `MakeArray` | `dest`, `items[]` | Construct ordered `List`/`Array` |
| `MakeAdt` / `ExtractAdt` / `MatchTag` | `dest`, `tag`, `src`, `index` | Algebraic `Yie`/`Ketho` & custom ADT construction/matching |
| `Call` / `Yield` / `Print` | callee/args/src | Function/FFI invocation, coroutine yield, stdout IO |
| `Jump` / `Branch` / `Return` | target labels, `cond`, `src` | Basic-block control-flow terminators |

---

## 3. Optimization Pipeline (`optimizeMir`)

1. **Integer Constant Folding:** Evaluates compile-time `BinOp` (`+`, `-`, `*`, `/`, `%` with non-zero divisor guard) on constant operands into `ConstInt` and records `foldedConstants`.
2. **Dead-Code Elimination After Terminators:** Strips unreachable trailing instructions emitted after `Return`, `Jump`, or `Branch` within any basic block (`removedDeadInstructions`).
3. **Unreachable Basic-Block Pruning:** Performs BFS reachability from each function's `entry` block and removes unreachable blocks (`removedUnreachableBlocks`).

---

## 4. Verification Criteria

- Arithmetic expressions like `10 + 5 * 2` fold deterministically before codegen.
- Scope-exit `Drop` instructions appear in LIFO order before block joins and function exits.
- `formatMirText(mir)` serializes BigInt constants losslessly as strings.
