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
