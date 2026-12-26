# ABUYA — Phase 4: Semantic Analysis, Ownership / Borrowing & Effect Verification

**Specification Version:** `0.1.0`  
**Phase:** `PHASE 4 · COMPLETE`  
**Module(s):** `src/abuya/lang/sema.ts`  

---

## 1. Objectives & Formal Judgment

Phase 4 validates types, ownership transfers, borrow exclusivity, scope lifetimes, effect boundaries, and algebraic pattern exhaustiveness over `ProgramAst`:

$$\Gamma;\; \Omega;\; \Lambda \vdash e : T \;!\; \epsilon$$

Where:
- **$\Gamma$** maps symbols and constructors to `AbuyaType` (`Prim`, `Compound`, `Adt`, `Func`, `Unknown`).
- **$\Omega$** tracks per-binding `OwnershipState`: `"Owned" | "Moved" | "SharedBorrowed" | "ExclusiveBorrowed"`.
- **$\Lambda$** enforces lexical scope depths so borrows never outlive their owners.
- **$\epsilon$** enforces explicit `!{pure | mut | io | net | sys | clock | unsafe}` effect sets.

---

## 2. Type & Copy Rules

- **Copy Primitives:** `I8..I128`, `U8..U128`, `F32`, `F64`, `Bool`, `Char`, `Unit`, `Never` copy implicitly without invalidating the source binding.
- **Move Types:** `String`, `Array<T>`, `List<T>`, `Map<K, V>`, `Set<T>`, `Stream<T>`, `Actor<T>`, and non-primitive ADTs obey single-owner move semantics (`^x`).

---

## 3. Ownership & Borrowing Invariants

| Rule | Diagnostic Code | Enforced Condition |
| --- | --- | --- |
| No use after move | `E_USE_AFTER_MOVE` | Reading or assigning a binding in `Moved` state |
| No double move | `E_DOUBLE_MOVE` | Applying `^` twice to a non-Copy moved binding |
| No move while borrowed | `E_MOVE_WHILE_BORROWED` | Applying `^` while `SharedBorrowed` or `ExclusiveBorrowed` |
| Shared/Exclusive conflict | `E_CONFLICT_BORROW` | Taking `&x` while `&!x` active, or `&!x` while `&x` active |
| Single exclusive borrow | `E_DOUBLE_EXCL_BORROW` | Taking concurrent `&!x` borrows |
| Borrow of moved value | `E_BORROW_MOVED` | Applying `&` or `&!` to a `Moved` binding |
| No mutation via `&` | `E_MUT_THROUGH_SHARED` | Assigning to a binding in `SharedBorrowed` state |
| No dangling return borrow | `E_DANGLING_REF` | Returning `&local` or `&!local` from inner scope depth `> 0` |

---

## 4. Effect & Exhaustiveness Checks

1. **Pure Function State Isolation (`E_EFFECT_PURE`):** Mutation assignments (`=`, `+=`, etc.) inside `!{pure}` functions or `!{pure}` blocks without `!{mut}` are rejected at compile time.
2. **Effect Call Propagation (`E_EFFECT_CALL`):** A `!{pure}` function or restricted block cannot invoke a callee whose signature requires any non-pure effect (`!{io}`, `!{net}`, `!{sys}`, `!{clock}`, `!{unsafe}`, `!{mut}`) absent from the active scope's `EffectSet`.
3. **Block Effect Scoping (`E_EFFECT_BLOCK`):** Explicit block declarations (`!{mut} { ... }`, `!{pure} { ... }`, `!{io} { ... }`, `!{net} { ... }`, `!{sys} { ... }`) push their declared `EffectAnnotation` onto `EffectScopeStack` and cannot escalate beyond an enclosing function's declared capabilities.
4. **Top-Level Capability Context:** Top-level scripts evaluate against the configured capability set (defaulting to `["pure", "mut", "io"]`), while explicitly annotated functions check against their declared `!{...}` signature.
5. **Exhaustive `nyiso` Matching (`E_NON_EXHAUSTIVE`):** Matching on `Result<T, E>` requires covering `Yie` and `Ketho` (or unguarded `_` / identifier wildcard); `Option<T>` requires `Some` and `None`; custom ADTs require every declared variant.

---

## 5. Verification Criteria

- Moving a `String` twice emits `E_DOUBLE_MOVE` or `E_USE_AFTER_MOVE`.
- Mixing `&x` and `&!x` emits `E_CONFLICT_BORROW`.
- Calling `print(...)` inside `!{pure}` emits `E_EFFECT_CALL`.
- Omitting `Ketho(...)` in a `nyiso` match on `Result<T, E>` emits `E_NON_EXHAUSTIVE`.
