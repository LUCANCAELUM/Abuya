# ABUYA — Phase 6: Multi-Target Code Generation (Bytecode `.abyc`, WebAssembly & LLVM IR)

**Specification Version:** `0.1.0`  
**Phase:** `PHASE 6 · COMPLETE`  
**Module(s):** `src/abuya/lang/codegen.ts`, `src/abuya/lang/vm.ts`  

---

## 1. Objectives & Backend Parity

Phase 6 enforces the invariant that **every backend consumes the exact same validated `MirModule`**.

```text
                MirModule (validated + optimized)
                     /          |          \
                    v           v           v
      compileMirToBytecode  emitWasmFromMir  emitLlvmFromMir
             (.abyc)         (.wat + .wasm)     (.ll)
                |
                v
           RegisterVm
```

---

## 2. Target 1 — Register Bytecode (`.abyc`) & `RegisterVm`

- **Binary Container (`serializeAbyc` / `deserializeAbyc`):**
  - Magic header: `ABYC` (`0x41 0x42 0x59 0x43`)
  - Version bytes: `0.1.0.0`
  - Payload length (`uint32 BE`) + UTF-8 JSON module containing interned `BytecodeConstant[]`, `adtDeclarations`, and `BytecodeFunction[]`.
- **Register Bytecode Opcodes:** `LOAD_CONST`, `COPY`, `MOVE`, `BORROW`, `DROP`, `BIN_OP`, `UNARY_OP`, `MAKE_ARRAY`, `MAKE_ADT`, `EXTRACT_ADT`, `MATCH_TAG`, `CALL`, `YIELD`, `PRINT`, `JMP`, `JZ`, `RET`.
- **Execution Guarantees (`RegisterVm`):**
  - Verifies caller/callee `!{...}` effects against active `CapabilitySet` before entering any function frame.
  - Enforces configurable `maxSteps` execution ceiling to prevent runaway loops.
  - Exposes `VmTraceHook` (`onStep`, `onDrop`, `onCall`) for zero-intrusion debugging and profiling.

---

## 3. Target 2 — WebAssembly (`emitWasmFromMir`)

- Emits human-readable WAT (`(module ...)`) and a valid WASM binary (`\0asm\x01\0\0\0`) containing Type (`0x01`), Function (`0x03`), Export (`0x07`), and Code (`0x0a`) sections encoded with unsigned LEB128.
- Exports every MIR function by its canonical ABUYA identifier.

---

## 4. Target 3 — LLVM IR (`emitLlvmFromMir`)

- Emits SSA LLVM IR (`define i64 @...`) with `@abuya_drop` and `@abuya_print_i64` runtime declarations, explicit basic block labels, integer arithmetic (`add`, `sub`, `mul`, `sdiv`, `srem`), `icmp ne`, conditional `br`, and `ret i64`.

---

## 5. Verification Criteria

- `.abyc` bytes round-trip cleanly through `serializeAbyc` -> `deserializeAbyc` with magic `"ABYC"`.
- WASM output begins with `\0asm\x01\0\0\0` and exports MIR functions.
- LLVM IR output defines `define i64 @...` for user functions and `@__main__`.
- Register VM executes ADTs (`Yie`/`Ketho`), pipelines, loops, coroutines, and deterministic `DROP` hooks accurately.
