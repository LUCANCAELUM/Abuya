export const ABUYA_LANGUAGE_IDENTITY = {
  name: "ABUYA",
  specVersion: "0.2.0",
  family: "Independent general-purpose Dholuo language",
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
  concurrencyModel: "Structured lightweight actors (Jatich) and coroutines (miyo)",
  errorModel: "Algebraic results (Duoko<T, E> = Yie(T) | Ketho(E), Yiero<T> = Nitie(T) | Onge)",
} as const;

export const PRIMITIVE_TYPES = [
  "Namba8", "Namba16", "Namba32", "Namba64", "Namba128",
  "Kwan8", "Kwan16", "Kwan32", "Kwan64", "Kwan128",
  "Ratong32", "Ratong64",
  "AdierMiriambo", "Nukta", "Wach", "Onge", "OkBi",
] as const;

export const COMPOUND_TYPES = [
  "Chok", "Ngado", "Chan", "KarLoko", "Kanyakla",
  "Riw", "Yiero", "Duoko", "Aora", "Jatich",
  "Neno", "WangNeno", "MbuiDuoko", "KanyoKar", "PimSim", "RiekoVekta",
  "YathFasta", "YathMatrix",
] as const;

export const EFFECT_KINDS = [
  "ler",   // Pure / clean computation
  "lok",   // Mutable state / exclusive borrow mutation
  "nyis",  // Console / stream I/O
  "mbui",  // Web / HTTP / network sockets
  "piny",  // OS / filesystem / memory system calls
  "sawa",  // Monotonic & wall clock
  "keth",  // Unsafe / unchecked memory & FFI
  "neno",  // Declarative Mobile / Web / Desktop GUI screens & widgets
  "sim",   // Mobile device hardware: battery, GPS, haptics, notifications, sensors
  "kanyo", // Persistent key-value & relational table DB store
  "rieko", // AI / vector / tensor / softmax / inference compute
  "yath",  // Bioinformatics / sequence parsing / nucleotide analysis & clustering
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
  { level: 3, operators: ["kata"], associativity: "left" },
  { level: 4, operators: ["kod"], associativity: "left" },
  { level: 5, operators: ["==", "!="], associativity: "none" },
  { level: 6, operators: ["<", ">", "<=", ">=", "moloyo"], associativity: "none" },
  { level: 7, operators: ["+", "-"], associativity: "left" },
  { level: 8, operators: ["*", "/", "%"], associativity: "left" },
  { level: 9, operators: ["-", "ok", "^", "&", "&!"], associativity: "right" },
  { level: 10, operators: ["()", "[]", "."], associativity: "left" },
];

export const FORMAL_EBNF_GRAMMAR = `
program              = { module_item } ;
module_item          = import_declaration | type_declaration | function_declaration | coroutine_declaration | statement ;
import_declaration   = "kel", module_path, [ "kaka", identifier ], ";" ;
type_declaration     = "kido", identifier, [ generic_parameters ], "=", type_variant, { "|", type_variant }, [ ";" ] ;
function_declaration = "tich", identifier, "(", [ parameter_list ], ")", [ "->", type ], [ effect_annotation ], block ;
coroutine_declaration= "miyo", identifier, "(", [ parameter_list ], ")", [ "->", type ], [ effect_annotation ], block ;
parameter            = [ "^" | "&" | "&!" ], identifier, ":", type ;
effect_annotation    = "!{", [ effect, { ",", effect } ], "}" ;
block_declaration    = [ effect_annotation ], "{", { statement }, "}" ;
binding_statement    = ( "ket" | "chwech" | "chik" ), [ "^" | "&" | "&!" ], identifier, [ ":", type ], "=", expression, ";" ;
conditional_statement= ( "ka" | "nyiso" ), expression, block, { "to_ka", expression, block }, [ "to", block ] ;
match_expression     = ( "nyiso" | "pimo" ), expression, "{", { pattern, [ "ka", expression ], "=>", expression, "," }, "}" ;
loop_statement       = ( "kinde", expression, block ) | ( "kuom", identifier, "e", expression, block ) | ( "kendo", expression, "sa", block ) ;
return_statement     = ( "dok" | "dwoko" ), [ expression ], ";" ;
yield_statement      = "chiw_achiel", expression, ";" ;
print_statement      = "nyis", [ expression, { ",", expression } ], ";" ;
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
  "100% pure Dholuo surface syntax, types, and capability effects",
  "Single authoritative compiler frontend",
  "Every backend consumes the same validated AbuyaMIR",
  "No runtime GC required for statically owned values",
  "Explicit control of unsafe and multi-domain capability effects",
  "Runtime capability enforcement at sandbox boundaries",
  "Deterministic semantics across Mobile (neno/sim), Web (mbui), DB (kanyo), and AI (rieko)",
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
    summary: "Defines 100% pure Dholuo language identity, computational morphology (^, &, &!, !{...}), and linguistic validation.",
  },
  {
    phase: 2,
    title: "Lexical Analysis, UTF-8 / NFC Normalization & Source Mapping",
    status: "complete",
    docPath: "docs/ABUYA_PHASE2_SPEC.md",
    modules: ["src/abuya/lang/lexer.ts"],
    summary: "Strict UTF-8 validation, NFC normalization, strict pure-Dholuo vocabulary enforcement (E_PURE_DHOLUO), and triple-unit spans.",
  },
  {
    phase: 3,
    title: "Parser, Abstract Syntax Tree & Pratt Precedence",
    status: "complete",
    docPath: "docs/ABUYA_PHASE3_SPEC.md",
    modules: ["src/abuya/lang/ast.ts", "src/abuya/lang/parser.ts"],
    summary: "10-level Pratt expression parser with Dholuo operators (kod, kata, ok, moloyo), ADTs (Duoko, Yiero), coroutines, and pipelines.",
  },
  {
    phase: 4,
    title: "Semantic Analysis, Ownership / Borrowing & Effect Verification",
    status: "complete",
    docPath: "docs/ABUYA_PHASE4_SPEC.md",
    modules: ["src/abuya/lang/sema.ts"],
    summary: "Type checking, move/borrow exclusivity, dangling borrow prevention, !{ler}.. !{rieko} effect enforcement, and exhaustive match checks.",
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
    title: "Runtime System, Multi-Domain Capabilities, Mobile/Web/DB/AI & Actors",
    status: "complete",
    docPath: "docs/ABUYA_PHASE7_SPEC.md",
    modules: ["src/abuya/lang/runtime.ts", "src/abuya/lang/stdlib_ffi.ts"],
    summary: "Deterministic RegionMemoryManager, CapabilitySet sandboxing, ActorScheduler (Jatich), and Mobile/Web/DB/AI pure Dholuo stdlib.",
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
    summary: "Abuya.toml/Abuya.lock builds, deterministic formatter, LSP diagnostics/hover/completion, live app preview, and test suite.",
  },
];

