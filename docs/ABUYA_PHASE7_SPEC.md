# ABUYA — Phase 7: Runtime System, Deterministic Memory, Capabilities, Actors & FFI

**Specification Version:** `0.1.0`  
**Phase:** `PHASE 7 · COMPLETE`  
**Module(s):** `src/abuya/lang/runtime.ts`, `src/abuya/lang/stdlib_ffi.ts`  

---

## 1. Objectives & Safety Boundaries

Phase 7 provides the deterministic execution runtime without requiring a tracing garbage collector for statically owned values.

1. **Deterministic Region Memory Manager (`RegionMemoryManager`):** Tracks every owned allocation handle (`handleId`, `bindingName`, `sizeBytes`, `scopeDepth`, `allocatedAtStep`, `droppedAtStep`). Scope exits and `DROP` instructions deterministically free handles in reverse order and prevent double-drops (`doubleDropsPrevented`).
2. **Runtime Capability Sandbox (`CapabilitySet`):** Enforces effect permissions (`pure`, `mut`, `io`, `net`, `sys`, `clock`, `unsafe`) at every function entry and FFI/stdlib boundary. Missing permissions raise `CapabilityViolationError`.
3. **Structured Actors & Coroutines (`ActorScheduler`):** Manages `miyo` generator mailboxes (`actorId`, `queue`, `yielded`, `completed`) with structured suspension and yield capture.
4. **Core Standard Library & Typed FFI (`FfiRegistry`):** Organizes built-ins by capability-scoped module and lets host applications register typed FFI bindings checked dynamically at call time.

---

## 2. Core Standard Library Modules

| Module | Functions | Required Effect |
| --- | --- | --- |
| `core.io` | `print`, `println` | `!{io}` |
| `core.math` | `abs`, `sqrt`, `min`, `max` | `!{pure}` |
| `core.text` | `upper`, `lower`, `concat` | `!{pure}` |
| `core.collections` | `len`, `__index`, `range` | `!{pure}` |
| `core.result` | `is_yie`, `is_ketho`, `unwrap_or`, `Some`, `None` | `!{pure}` |
| `core.sys` | `clock_ms` | `!{clock}` |

---

## 3. Runtime Value Algebra (`RuntimeValue`)

`Int(bigint)` | `Float(number)` | `Bool(boolean)` | `Str(string)` | `Unit` | `Array(RuntimeValue[])` | `Adt(tag, fields[])` | `Borrow(targetName, mode, value)` | `Coroutine(id)`

Boolean formatting renders `adiera` / `miriambo` consistently with ABUYA's surface literals.

---

## 4. Verification Criteria

- Exiting a lexical scope drops all owned bindings (`liveHandles === 0`), and repeated drops on a freed handle safely no-op while incrementing `doubleDropsPrevented`.
- Invoking `clock_ms()` with only `["pure"]` capability throws `CapabilityViolationError`.
- `miyo` coroutines record yielded values sequentially inside `ActorScheduler` and return collected results on completion.
