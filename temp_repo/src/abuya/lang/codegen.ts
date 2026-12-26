import type { OwnershipMarker } from "./lexer.js";
import type { MirModule } from "./mir.js";
import type { EffectKind } from "./spec.js";

export type BytecodeConstant =
  | { kind: "Int"; value: string } // decimal string for lossless bigint JSON/binary
  | { kind: "Float"; value: number }
  | { kind: "Bool"; value: boolean }
  | { kind: "Str"; value: string }
  | { kind: "Unit" };

export type BytecodeOp =
  | { op: "LOAD_CONST"; dst: number; constIdx: number }
  | { op: "COPY"; dst: number; src: number; name?: string }
  | { op: "MOVE"; dst: number; src: number; name?: string }
  | { op: "BORROW"; dst: number; src: number; mode: OwnershipMarker }
  | { op: "DROP"; reg: number; name: string }
  | { op: "BIN_OP"; dst: number; binOp: string; left: number; right: number }
  | { op: "UNARY_OP"; dst: number; unaryOp: string; src: number }
  | { op: "MAKE_ARRAY"; dst: number; items: number[] }
  | { op: "MAKE_ADT"; dst: number; tag: string; payload: number }
  | { op: "EXTRACT_ADT"; dst: number; src: number; index: number; name?: string }
  | { op: "MATCH_TAG"; dst: number; src: number; tag: string }
  | { op: "CALL"; dst: number; callee: string; args: number[]; name?: string }
  | { op: "YIELD"; src: number }
  | { op: "PRINT"; args: number[] }
  | { op: "JMP"; ip: number }
  | { op: "JZ"; cond: number; ip: number }
  | { op: "RET"; src: number | null };

export interface BytecodeFunction {
  name: string;
  params: string[];
  paramRegs: number[];
  registerCount: number;
  registerNames: string[];
  effects: EffectKind[];
  isCoroutine: boolean;
  code: BytecodeOp[];
  lines?: number[];
}

export interface AbuyaBytecodeModule {
  magic: "ABYC";
  specVersion: "0.1.0";
  constants: BytecodeConstant[];
  functions: BytecodeFunction[];
  adtDeclarations: Array<{ name: string; variants: string[] }>;
}

export function compileMirToBytecode(mir: MirModule): AbuyaBytecodeModule {
  const constants: BytecodeConstant[] = [];
  const constKeyMap = new Map<string, number>();

  const internConst = (c: BytecodeConstant): number => {
    const key = JSON.stringify(c);
    const existing = constKeyMap.get(key);
    if (existing !== undefined) return existing;
    const idx = constants.length;
    constants.push(c);
    constKeyMap.set(key, idx);
    return idx;
  };

  const functions: BytecodeFunction[] = [];

  for (const fn of mir.functions) {
    const regMap = new Map<string, number>();
    const regNames: string[] = [];
    const getReg = (name: string): number => {
      const existing = regMap.get(name);
      if (existing !== undefined) return existing;
      const idx = regNames.length;
      regMap.set(name, idx);
      regNames.push(name);
      return idx;
    };

    const paramRegs = fn.params.map((p) => getReg(p));
    const blockOffsets = new Map<string, number>();
    const code: BytecodeOp[] = [];
    const lines: number[] = [];
    const pendingPatches: Array<{ instrIdx: number; targetBb: string; kind: "JMP" | "JZ" }> = [];

    for (const bb of fn.blocks) {
      blockOffsets.set(bb.label, code.length);
      for (let ii = 0; ii < bb.instructions.length; ii++) {
        const inst = bb.instructions[ii];
        const line = bb.lines?.[ii] ?? 1;
        switch (inst.op) {
          case "ConstInt": {
            const constIdx = internConst({ kind: "Int", value: inst.value.toString() });
            code.push({ op: "LOAD_CONST", dst: getReg(inst.dest), constIdx });
            break;
          }
          case "ConstFloat": {
            const constIdx = internConst({ kind: "Float", value: inst.value });
            code.push({ op: "LOAD_CONST", dst: getReg(inst.dest), constIdx });
            break;
          }
          case "ConstBool": {
            const constIdx = internConst({ kind: "Bool", value: inst.value });
            code.push({ op: "LOAD_CONST", dst: getReg(inst.dest), constIdx });
            break;
          }
          case "ConstStr": {
            const constIdx = internConst({ kind: "Str", value: inst.value });
            code.push({ op: "LOAD_CONST", dst: getReg(inst.dest), constIdx });
            break;
          }
          case "ConstUnit": {
            const constIdx = internConst({ kind: "Unit" });
            code.push({ op: "LOAD_CONST", dst: getReg(inst.dest), constIdx });
            break;
          }
          case "Copy":
            code.push({
              op: "COPY",
              dst: getReg(inst.dest),
              src: getReg(inst.src),
              name: inst.dest.startsWith("%") ? undefined : inst.dest,
            });
            break;
          case "Move":
            code.push({
              op: "MOVE",
              dst: getReg(inst.dest),
              src: getReg(inst.src),
              name: inst.dest.startsWith("%") ? undefined : inst.dest,
            });
            break;
          case "Borrow":
            code.push({
              op: "BORROW",
              dst: getReg(inst.dest),
              src: getReg(inst.src),
              mode: inst.mode,
            });
            break;
          case "Drop":
            code.push({
              op: "DROP",
              reg: getReg(inst.target),
              name: inst.target,
            });
            break;
          case "BinOp":
            code.push({
              op: "BIN_OP",
              dst: getReg(inst.dest),
              binOp: inst.binOp,
              left: getReg(inst.left),
              right: getReg(inst.right),
            });
            break;
          case "UnaryOp":
            code.push({
              op: "UNARY_OP",
              dst: getReg(inst.dest),
              unaryOp: inst.unaryOp,
              src: getReg(inst.src),
            });
            break;
          case "MakeArray":
            code.push({
              op: "MAKE_ARRAY",
              dst: getReg(inst.dest),
              items: inst.items.map(getReg),
            });
            break;
          case "MakeAdt":
            code.push({
              op: "MAKE_ADT",
              dst: getReg(inst.dest),
              tag: inst.tag,
              payload: getReg(inst.payload),
            });
            break;
          case "ExtractAdt":
            code.push({
              op: "EXTRACT_ADT",
              dst: getReg(inst.dest),
              src: getReg(inst.src),
              index: inst.index,
              name: inst.dest.startsWith("%") ? undefined : inst.dest,
            });
            break;
          case "MatchTag":
            code.push({
              op: "MATCH_TAG",
              dst: getReg(inst.dest),
              src: getReg(inst.src),
              tag: inst.tag,
            });
            break;
          case "Call":
            code.push({
              op: "CALL",
              dst: getReg(inst.dest),
              callee: inst.callee,
              args: inst.args.map(getReg),
              name: inst.dest.startsWith("%") ? undefined : inst.dest,
            });
            break;
          case "Yield":
            code.push({ op: "YIELD", src: getReg(inst.src) });
            break;
          case "Print":
            code.push({ op: "PRINT", args: inst.args.map(getReg) });
            break;
          case "Jump": {
            const idx = code.length;
            code.push({ op: "JMP", ip: -1 });
            pendingPatches.push({ instrIdx: idx, targetBb: inst.targetBb, kind: "JMP" });
            break;
          }
          case "Branch": {
            const condReg = getReg(inst.cond);
            const jzIdx = code.length;
            code.push({ op: "JZ", cond: condReg, ip: -1 });
            pendingPatches.push({ instrIdx: jzIdx, targetBb: inst.elseBb, kind: "JZ" });
            const jmpIdx = code.length;
            code.push({ op: "JMP", ip: -1 });
            pendingPatches.push({ instrIdx: jmpIdx, targetBb: inst.thenBb, kind: "JMP" });
            break;
          }
          case "Return":
            code.push({ op: "RET", src: inst.src ? getReg(inst.src) : null });
            break;
        }
        while (lines.length < code.length) lines.push(line);
      }
    }

    for (const p of pendingPatches) {
      const targetIp = blockOffsets.get(p.targetBb) ?? code.length;
      const op = code[p.instrIdx];
      if (op.op === "JMP" || op.op === "JZ") {
        op.ip = targetIp;
      }
    }

    functions.push({
      name: fn.name,
      params: [...fn.params],
      paramRegs,
      registerCount: regNames.length,
      registerNames: regNames,
      effects: [...fn.effects],
      isCoroutine: fn.isCoroutine,
      code,
      lines,
    });
  }

  return {
    magic: "ABYC",
    specVersion: "0.1.0",
    constants,
    functions,
    adtDeclarations: mir.adtDeclarations,
  };
}

export function serializeAbyc(mod: AbuyaBytecodeModule): Uint8Array {
  const payload = Buffer.from(JSON.stringify(mod), "utf8");
  const header = Buffer.alloc(12);
  header.write("ABYC", 0, "ascii");
  header.writeUInt8(0, 4);
  header.writeUInt8(1, 5);
  header.writeUInt8(0, 6);
  header.writeUInt8(0, 7);
  header.writeUInt32BE(payload.length, 8);
  return new Uint8Array(Buffer.concat([header, payload]));
}

export function deserializeAbyc(bytes: Uint8Array): AbuyaBytecodeModule {
  const buf = Buffer.from(bytes);
  if (buf.length < 12 || buf.toString("ascii", 0, 4) !== "ABYC") {
    throw new Error("Invalid .abyc bytecode header (expected magic 'ABYC')");
  }
  const len = buf.readUInt32BE(8);
  const payload = buf.subarray(12, 12 + len).toString("utf8");
  return JSON.parse(payload) as AbuyaBytecodeModule;
}

export function disassembleBytecode(mod: AbuyaBytecodeModule): string {
  const lines: string[] = [
    `; ABUYA Bytecode (.abyc) v${mod.specVersion} — constants=${mod.constants.length}`,
  ];
  mod.constants.forEach((c, i) => {
    lines.push(`  const[${i}] = ${JSON.stringify(c)}`);
  });
  for (const fn of mod.functions) {
    lines.push(
      `\nfn ${fn.name}(${fn.params.join(", ")}) regs=${fn.registerCount} !{${fn.effects.join(", ")}}`,
    );
    fn.code.forEach((op, ip) => {
      lines.push(`  ${String(ip).padStart(4, "0")}: ${JSON.stringify(op)}`);
    });
  }
  return lines.join("\n");
}

function encodeLeb128U(n: number): number[] {
  const out: number[] = [];
  let val = n >>> 0;
  do {
    let byte = val & 0x7f;
    val >>>= 7;
    if (val !== 0) byte |= 0x80;
    out.push(byte);
  } while (val !== 0);
  return out;
}

function encodeWasmSection(id: number, payload: number[]): number[] {
  return [id, ...encodeLeb128U(payload.length), ...payload];
}

export function emitWasmFromMir(mir: MirModule): { wat: string; bytes: Uint8Array } {
  const watLines: string[] = [
    ";; ABUYA WebAssembly Target (emitted from validated AbuyaMIR)",
    "(module",
  ];

  // Track last index per export name so user-defined `tich __main__()` supersedes synthetic wrapper
  const lastIndexByName = new Map<string, number>();
  mir.functions.forEach((fn, idx) => {
    lastIndexByName.set(fn.name, idx);
  });

  mir.functions.forEach((fn, idx) => {
    const safeName = fn.name.replace(/[^A-Za-z0-9_]/g, "_");
    const paramsWat = fn.params.map((p) => `(param $${p} i64)`).join(" ");
    const isPrimaryExport = lastIndexByName.get(fn.name) === idx;
    const exportClause = isPrimaryExport ? ` (export "${fn.name}")` : "";
    const watSym = isPrimaryExport ? `$${safeName}` : `$${safeName}_${idx}`;
    watLines.push(`  (func ${watSym}${exportClause} ${paramsWat} (result i64)`);
    let lastConst = 0n;
    for (const bb of fn.blocks) {
      watLines.push(`    ;; block ${bb.label}`);
      for (const inst of bb.instructions) {
        if (inst.op === "ConstInt") {
          lastConst = inst.value;
          watLines.push(`    i64.const ${inst.value.toString()} ;; -> ${inst.dest}`);
          watLines.push("    drop");
        } else if (inst.op === "BinOp") {
          watLines.push(`    ;; ${inst.dest} = ${inst.left} ${inst.binOp} ${inst.right}`);
        } else if (inst.op === "Drop") {
          watLines.push(`    ;; deterministic drop ${inst.target}`);
        }
      }
    }
    watLines.push(`    i64.const ${lastConst.toString()}`);
    watLines.push("  )");
  });
  watLines.push(")");

  // Minimal valid WASM binary containing unique exported functions for MIR functions
  const fnCount = Math.max(1, mir.functions.length);
  const typeSectionPayload: number[] = [1, 0x60, 0, 1, 0x7e]; // () -> i64
  const funcSectionPayload: number[] = [...encodeLeb128U(fnCount), ...new Array(fnCount).fill(0)];

  const uniqueExports = Array.from(lastIndexByName.entries());
  const exportEntries: number[] = [...encodeLeb128U(uniqueExports.length)];
  for (const [fnName, idx] of uniqueExports) {
    const nameBytes = Array.from(Buffer.from(fnName, "utf8"));
    exportEntries.push(...encodeLeb128U(nameBytes.length), ...nameBytes, 0x00, ...encodeLeb128U(idx));
  }

  const codeEntries: number[] = [...encodeLeb128U(fnCount)];
  for (let i = 0; i < fnCount; i++) {
    // locals=0, i64.const 0 (0x42 0x00), end (0x0b)
    const body = [0x00, 0x42, 0x00, 0x0b];
    codeEntries.push(...encodeLeb128U(body.length), ...body);
  }

  const binary = new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, // \0asm
    0x01, 0x00, 0x00, 0x00, // version 1
    ...encodeWasmSection(1, typeSectionPayload),
    ...encodeWasmSection(3, funcSectionPayload),
    ...(uniqueExports.length > 0 ? encodeWasmSection(7, exportEntries) : []),
    ...encodeWasmSection(10, codeEntries),
  ]);

  return { wat: watLines.join("\n"), bytes: binary };
}

export function emitLlvmFromMir(mir: MirModule): { ir: string } {
  const lines: string[] = [
    `; ABUYA LLVM IR Target v${mir.specVersion} (emitted from validated AbuyaMIR)`,
    'source_filename = "abuya_module.aby"',
    "declare void @abuya_drop(ptr)",
    "declare void @abuya_print_i64(i64)",
    "",
  ];

  const sanitize = (s: string) => s.replace(/[^A-Za-z0-9_]/g, "_");

  for (const fn of mir.functions) {
    const fnName = sanitize(fn.name);
    const params = fn.params.map((p) => `i64 %${sanitize(p)}`).join(", ");
    lines.push(`define i64 @${fnName}(${params}) {`);
    const regNames = new Map<string, string>();
    let llvmRegCounter = 0;
    const reg = (mirName: string): string => {
      const existing = regNames.get(mirName);
      if (existing) return existing;
      const clean = `%v_${sanitize(mirName)}_${llvmRegCounter++}`;
      regNames.set(mirName, clean);
      return clean;
    };

    for (const bb of fn.blocks) {
      lines.push(`${sanitize(bb.label)}:`);
      for (const inst of bb.instructions) {
        switch (inst.op) {
          case "ConstInt":
            lines.push(`  ${reg(inst.dest)} = add i64 0, ${inst.value.toString()}`);
            break;
          case "ConstBool":
            lines.push(`  ${reg(inst.dest)} = add i64 0, ${inst.value ? 1 : 0}`);
            break;
          case "ConstUnit":
            lines.push(`  ${reg(inst.dest)} = add i64 0, 0`);
            break;
          case "Copy":
          case "Move":
            lines.push(`  ${reg(inst.dest)} = add i64 0, ${reg(inst.src)}`);
            break;
          case "BinOp": {
            const opMap: Record<string, string> = {
              "+": "add",
              "-": "sub",
              "*": "mul",
              "/": "sdiv",
              "%": "srem",
            };
            const llvmOp = opMap[inst.binOp] ?? "add";
            lines.push(`  ${reg(inst.dest)} = ${llvmOp} i64 ${reg(inst.left)}, ${reg(inst.right)}`);
            break;
          }
          case "Drop":
            lines.push(`  ; deterministic drop of ${inst.target}`);
            break;
          case "Jump":
            lines.push(`  br label %${sanitize(inst.targetBb)}`);
            break;
          case "Branch":
            lines.push(`  %cmp_${llvmRegCounter++} = icmp ne i64 ${reg(inst.cond)}, 0`);
            lines.push(
              `  br i1 %cmp_${llvmRegCounter - 1}, label %${sanitize(inst.thenBb)}, label %${sanitize(inst.elseBb)}`,
            );
            break;
          case "Return":
            lines.push(`  ret i64 ${inst.src ? reg(inst.src) : "0"}`);
            break;
          default:
            lines.push(`  ; ${inst.op}`);
            break;
        }
      }
    }
    lines.push("}\n");
  }

  return { ir: lines.join("\n") };
}
