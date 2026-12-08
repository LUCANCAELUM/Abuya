export const ABUYA_LANGUAGE_IDENTITY = {
  name: "ABUYA",
  specVersion: "0.1.0",
  family: "Independent general-purpose language",
  humanLanguage: "Dholuo",
  sourceEncoding: "UTF-8",
  unicodeNormalization: "NFC",
  sourceExtension: ".aby",
  bytecodeExtension: ".abyc",
  manifestFile: "Abuya.toml",
  lockfileFile: "Abuya.lock",
  executionModel: "Register-based VM",
  nativeBackend: "LLVM IR",
  portableBackend: "WebAssembly",
  memoryModel: "Static ownership and deterministic destruction",
  concurrencyModel: "Structured lightweight actors and coroutines",
  errorModel: "Algebraic results (Result<T, E> = Yie(T) | Ketho(E))",
} as const;

export const PRIMITIVE_TYPES = [
  "I8", "I16", "I32", "I64", "I128",
  "U8", "U16", "U32", "U64", "U128",
  "F32", "F64",
  "Bool", "Char", "String", "Unit", "Never",
] as const;

export const COMPOUND_TYPES = [
  "Array", "Slice", "List", "Map", "Set",
  "Tuple", "Option", "Result", "Stream", "Actor",
] as const;

export const EFFECT_KINDS = [
  "pure", "mut", "io", "net", "sys", "clock", "unsafe",
] as const;

export type EffectKind = (typeof EFFECT_KINDS)[number];

export interface PrecedenceEntry {
  level: number;
  operators: string[];
  associativity: "left" | "right" | "none";
}

export const PRATT_PRECEDENCE_TABLE: PrecedenceEntry[] = [
  { level: 1, operators: ["=", "+=", "-=", "*=", "/="], associativity: "right" },
  { level: 2, operators: ["|>"], associativity: "left" },
  { level: 3, operators: ["or"], associativity: "left" },
  { level: 4, operators: ["and"], associativity: "left" },
  { level: 5, operators: ["==", "!="], associativity: "none" },
  { level: 6, operators: ["<", ">", "<=", ">="], associativity: "none" },
  { level: 7, operators: ["+", "-"], associativity: "left" },
  { level: 8, operators: ["*", "/", "%"], associativity: "left" },
  { level: 9, operators: ["-", "not", "^", "&", "&!"], associativity: "right" },
  { level: 10, operators: ["()", "[]", "."], associativity: "left" },
];

export const FORMAL_EBNF_GRAMMAR = `
program              = { module_item } ;
module_item          = import_declaration | type_declaration | function_declaration | coroutine_declaration | constant_declaration | statement ;
import_declaration   = "import", module_path, [ "as", identifier ], ";" ;
type_declaration     = "type", identifier, [ generic_parameters ], "=", type_variant, { "|", type_variant }, [ ";" ] ;
function_declaration = "function", identifier, "(", [ parameter_list ], ")", [ "->", type ], [ effect_annotation ], block ;
coroutine_declaration= "miyo", identifier, "(", [ parameter_list ], ")", [ "->", type ], [ effect_annotation ], block ;
parameter            = [ "^" | "&" | "&!" ], identifier, ":", type ;
effect_annotation    = "!{", [ effect, { ",", effect } ], "}" ;
block_declaration    = [ effect_annotation ], "{", { statement }, "}" ;
binding_statement    = "chwech", [ "^" | "&" | "&!" ], identifier, [ ":", type ], "=", expression, ";" ;
conditional_statement= "nyiso", expression, block, [ "else", block ] ;
match_expression     = "nyiso", expression, "{", { pattern, [ "if", expression ], "=>", expression, "," }, "}" ;
return_statement     = "dwoko", [ expression ], ";" ;
yield_statement      = "yield", expression, ";" ;
`.trim();

export const OWNERSHIP_INVARIANTS = [
  "No use-after-move",
  "No invalid double ownership",
  "No dangling references or borrows outliving owner",
  "No conflicting mutable (&!) and shared (&) borrows",
  "No mutation through shared (&) borrows",
  "No unsafe aliasing in safe code",
  "No data races in safe concurrent execution",
] as const;

export const ARCHITECTURAL_INVARIANTS = [
  "Single authoritative compiler frontend",
  "Every backend consumes the same validated AbuyaMIR",
  "No runtime GC required for statically owned values",
  "Explicit control of unsafe and effectful operations",
  "Runtime capability enforcement at sandbox boundaries",
  "Deterministic semantics where promised by specification",
] as const;

export interface PhaseSpec {
  phase: number;
  title: string;
  status: "active" | "complete";
  docPath: string;
  modules: string[];
  summary: string;
}

export const ABUYA_PHASE_SPECS: PhaseSpec[] = [
  {
    phase: 1,
    title: "Formal Language Specification & Morphological Semantics",
    status: "complete",
    docPath: "docs/ABUYA_PHASE1_SPEC.md",
    modules: ["src/abuya/lang/spec.ts", "src/TerminologyRegistry.ts", "src/abuya/TerminologyRegistry.ts"],
    summary: "Defines language identity, computational morphology (^, &, &!, !{...}), and linguistic validation separation.",
  },
  {
    phase: 2,
    title: "Lexical Analysis, UTF-8 / NFC Normalization & Source Mapping",
    status: "complete",
    docPath: "docs/ABUYA_PHASE2_SPEC.md",
    modules: ["src/abuya/lang/lexer.ts"],
    summary: "Strict UTF-8 validation, NFC identifier normalization, string byte preservation, ATR allomorphs, and triple-unit spans.",
  },
  {
    phase: 3,
    title: "Parser, Abstract Syntax Tree & Pratt Precedence",
    status: "complete",
    docPath: "docs/ABUYA_PHASE3_SPEC.md",
    modules: ["src/abuya/lang/ast.ts", "src/abuya/lang/parser.ts"],
    summary: "10-level Pratt expression parser, panic-mode recovery, ADTs, nyiso matching, coroutines, and pipelines.",
  },
  {
    phase: 4,
    title: "Semantic Analysis, Ownership / Borrowing & Effect Verification",
    status: "complete",
    docPath: "docs/ABUYA_PHASE4_SPEC.md",
    modules: ["src/abuya/lang/sema.ts"],
    summary: "Type checking, move/borrow exclusivity, dangling borrow prevention, !{pure} effect enforcement, and exhaustive match checks.",
  },
  {
    phase: 5,
    title: "Intermediate Representation (ABUYA MIR), SSA Lowering & Optimization",
    status: "complete",
    docPath: "docs/ABUYA_PHASE5_SPEC.md",
    modules: ["src/abuya/lang/mir.ts"],
    summary: "Single-source-of-truth SSA MIR lowering with LIFO scope-exit Drop insertion, constant folding, DCE, and block pruning.",
  },
  {
    phase: 6,
    title: "Multi-Target Code Generation (.abyc, WebAssembly & LLVM IR)",
    status: "complete",
    docPath: "docs/ABUYA_PHASE6_SPEC.md",
    modules: ["src/abuya/lang/codegen.ts", "src/abuya/lang/vm.ts"],
    summary: "Emits .abyc register bytecode, WebAssembly binary/WAT, and LLVM IR from validated MIR, executed by RegisterVm.",
  },
  {
    phase: 7,
    title: "Runtime System, Deterministic Memory, Capabilities, Actors & FFI",
    status: "complete",
    docPath: "docs/ABUYA_PHASE7_SPEC.md",
    modules: ["src/abuya/lang/runtime.ts", "src/abuya/lang/stdlib_ffi.ts"],
    summary: "Deterministic RegionMemoryManager, CapabilitySet sandboxing, ActorScheduler coroutines, and core stdlib/FFI registry.",
  },
  {
    phase: 8,
    title: "Developer Ecosystem, Build System, LSP, Formatter, Debugger & Governance",
    status: "complete",
    docPath: "docs/ABUYA_PHASE8_SPEC.md",
    modules: [
      "src/abuya/lang/pkg.ts",
      "src/abuya/lang/formatter.ts",
      "src/abuya/lang/lsp.ts",
      "src/abuya/lang/debugger.ts",
      "tests/abuya_lang.test.ts",
    ],
    summary: "Abuya.toml/Abuya.lock builds, deterministic formatter, LSP diagnostics/hover/completion, time-travel debugger/profiler, and tests.",
  },
];

