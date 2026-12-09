import type * as monacoNs from "monaco-editor";

export const ABUYA_KEYWORDS = [
  // Binding & Declaration
  "ket",
  "chwech",
  "chwêch",
  "chwɛch",
  "chik",
  // Control Flow
  "ka",
  "nyis",
  "nyiso",
  "nyîso",
  "nyïso",
  "to",
  "to_ka",
  "pimo",
  "kaka_ni",
  // Functions & Returns
  "tich",
  "tich_machiegni",
  "rit_nyaka",
  "dok",
  "dwoko",
  "dwôko",
  "dwɔkɔ",
  // Coroutines & Streams
  "miyo",
  "mîyo",
  "mïyo",
  "chiw_achiel",
  "chiw_oko",
  // Loops & Iteration
  "kinde",
  "kuom",
  "e",
  "kendo",
  "sa",
  "wuok",
  "dhi_nyime",
  // Errors
  "tem",
  "kawo",
  "chiw",
  "gikone",
  // Types, Modules & Objects
  "kido",
  "kido_kit",
  "kido_gik",
  "chik_tich",
  "kel",
  "kaka",
];

export const ABUYA_DHOLUO_FN_KEYWORDS = [
  "tich",
  "tich_machiegni",
  "rit_nyaka",
  "dok",
  "dwoko",
  "dwôko",
  "dwɔkɔ",
];

export const ABUYA_DHOLUO_YIELD_KEYWORDS = [
  "miyo",
  "mîyo",
  "mïyo",
  "chiw_achiel",
  "chiw_oko",
  "chiw",
];

export const ABUYA_DHOLUO_CONTROL_KEYWORDS = [
  "ka",
  "to",
  "to_ka",
  "pimo",
  "kaka_ni",
  "nyis",
  "nyiso",
  "nyîso",
  "nyïso",
  "kinde",
  "kuom",
  "e",
  "kendo",
  "sa",
  "wuok",
  "dhi_nyime",
];

export const ABUYA_DHOLUO_BINDING_KEYWORDS = [
  "ket",
  "chik",
  "chwech",
  "chwêch",
  "chwɛch",
];

export const ABUYA_DHOLUO_STRUCTURE_KEYWORDS = [
  "kido",
  "kido_kit",
  "kido_gik",
  "chik_tich",
  "kel",
  "kaka",
  "tem",
  "kawo",
  "gikone",
];

export const ABUYA_TYPES = [
  // Primitive .aby Dholuo types
  "Namba8",
  "Namba16",
  "Namba32",
  "Namba64",
  "Namba128",
  "Kwan8",
  "Kwan16",
  "Kwan32",
  "Kwan64",
  "Kwan128",
  "Ratong32",
  "Ratong64",
  "AdierMiriambo",
  "Nukta",
  "Wach",
  "Onge",
  "OkBi",
  // Compound .aby Dholuo types
  "Chok",
  "Ngado",
  "Chan",
  "KarLoko",
  "Kanyakla",
  "Riw",
  "Yiero",
  "Duoko",
  "Aora",
  "Jatich",
  "KanoGik",
  "Neno",
  "WangNeno",
  "MbuiDuoko",
  "KanyoKar",
  "PimSim",
  "RiekoVekta",
  "YathFasta",
  "YathMatrix",
  // Legacy .abu types
  "namba_lilo",
  "ratong",
  "wach",
  "adier_miriambo",
  "jolist",
  "mep",
  "kanyakla",
];

export const ABUYA_CONSTRUCTORS = ["Yie", "yie", "Ketho", "ketho", "Nitie", "nitie", "Onge", "onge"];

export const ABUYA_LITERALS = ["adiera", "adier", "miriambo", "onge"];

export const ABUYA_WORD_OPERATORS = ["kod", "kata", "ok", "moloyo"];

export const ABUYA_EFFECT_KINDS = [
  "ler",
  "lok",
  "nyis",
  "mbui",
  "piny",
  "sawa",
  "keth",
  "neno",
  "sim",
  "kanyo",
  "rieko",
  "yath",
];

export const ABUYA_BUILTINS = [
  "nyis",
  "nyis_luor",
  "lany_piny",
  "gol_piny",
  "kar_wach",
  "neno_skirin",
  "neno_wach",
  "neno_kad",
  "neno_pimo",
  "sim_nyis_ot",
  "sim_betri",
  "kanyo_ket",
  "kanyo_yud",
  "mbui_yo",
  "rieko_machiegni",
  "kwan",
  "medi",
  "tong",
  "nigi",
  "kit_gi",
  "lok_wach",
  "lok_namba",
  "lok_ratong",
  "lok_adier",
  "yiero",
  "loko_gi",
  "kaw",
  "chok",
  "ja_tich",
  "or_ni",
  "yud_ka",
  "cwako_tich",
  "riwo_tich",
  "yath_som_fasta",
  "som_FASTA",
  "yath_fasta_kwan",
  "yath_fasta_nying",
  "yath_fasta_sura",
  "yath_kwan_base",
  "yath_gc",
  "yath_gc_percent",
  "yath_lok_rna",
  "yath_kien_dna",
  "yath_pimo_nuk",
  "yath_loko_nuk",
  "yath_align",
  "pim_bor",
  "yath_p_bor",
  "yath_matrix_bor",
  "yath_nj",
  "yath_NJ",
  "yath_ndik_newick",
  "yath_analyze_fasta",
  "ui_token",
  "neno_token",
  "ui_contrast",
  "neno_pimo_rangi",
  "ui_rangi_kit",
  "ui_type_scale",
  "neno_chan_ndiko",
  "ui_grid",
  "neno_grid",
  "ui_component",
  "neno_kido_ui",
  "ui_flow",
  "neno_yo_tich",
  "ui_a11y_score",
  "neno_non_ber",
  "ui_audit_report",
  "neno_skirin",
  "neno_wach",
  "neno_kad",
  "neno_baton",
  "neno_input",
  "neno_pimo",
  "neno_bach",
];

export const ABUYA_FORBIDDEN_ENGLISH = [
  "let",
  "const",
  "var",
  "fn",
  "function",
  "return",
  "if",
  "else",
  "elif",
  "while",
  "for",
  "in",
  "break",
  "continue",
  "print",
  "type",
  "struct",
  "import",
  "as",
  "true",
  "false",
  "and",
  "or",
  "not",
  "yield",
];

export const ABUYA_SYMBOLIC_OPERATORS = [
  "|>",
  "->",
  "=>",
  "==",
  "!=",
  "<=",
  ">=",
  "+=",
  "-=",
  "*=",
  "/=",
  "//",
  "+",
  "-",
  "*",
  "/",
  "%",
  "<",
  ">",
  "=",
  "|",
];

export const ABUYA_HOVER_DOCS: Record<string, { title: string; body: string }> = {
  tich: {
    title: "tich — Function Declaration",
    body: "Declares a pure or effect-annotated Abuya function: `tich name(a: Namba64) -> Namba64 !{ler} { ... }`",
  },
  chwech: {
    title: "chwech — Variable / Sequence Binding",
    body: "Binds a variable with optional ownership sigil (`^`, `&`, `&!`) and static type.",
  },
  ket: {
    title: "ket — Mutable Variable Binding",
    body: "Declares a binding: `ket count: Namba64 = 0;`",
  },
  chik: {
    title: "chik — Constant Declaration",
    body: "Declares an immutable binding.",
  },
  nyiso: {
    title: "nyiso — Conditional / Pattern Match",
    body: "Conditional branch (`nyiso cond { ... } to { ... }`) or pattern match (`nyiso res { Yie(v) => v, ... }`).",
  },
  dwoko: {
    title: "dwoko — Return Value",
    body: "Returns a value from the enclosing function and drops owned region handles cleanly.",
  },
  dok: {
    title: "dok — Return Value",
    body: "Returns a value from the enclosing function.",
  },
  Namba64: {
    title: "Namba64 — Signed 64-bit Integer",
    body: "Primitive 64-bit signed integer type in pure Dholuo Abuya.",
  },
  Ratong64: {
    title: "Ratong64 — 64-bit Floating Point",
    body: "IEEE-754 double-precision float type.",
  },
  Wach: {
    title: "Wach — UTF-8 String",
    body: "Owned immutable UTF-8 string value.",
  },
  AdierMiriambo: {
    title: "AdierMiriambo — Boolean Type",
    body: "Boolean type accepting `adiera` (`adier`) or `miriambo`.",
  },
  Duoko: {
    title: "Duoko<T, E> — Result Sum Type",
    body: "Algebraic error handling type with constructors `Yie(T)` and `Ketho(E)`.",
  },
  Yiero: {
    title: "Yiero<T> — Option Sum Type",
    body: "Optional value type with constructors `Nitie(T)` and `Onge`.",
  },
  moloyo: {
    title: "moloyo — Greater Than (`>`)",
    body: "Dholuo infix relational operator equivalent to `>`.",
  },
  kod: {
    title: "kod — Logical AND",
    body: "Short-circuiting boolean conjunction.",
  },
  kata: {
    title: "kata — Logical OR",
    body: "Short-circuiting boolean disjunction.",
  },
  ok: {
    title: "ok — Logical NOT",
    body: "Unary boolean negation operator.",
  },
  yath_som_fasta: {
    title: "yath_som_fasta(raw: Wach) -> YathFasta !{yath}",
    body: "Parses multi-record FASTA text into Abuya bioinformatics sequence records and registers them in the Yath Bio visualizer.",
  },
  yath_gc: {
    title: "yath_gc(seq: Wach) -> Ratong64 !{yath}",
    body: "Computes GC% composition `(G+C)/(A+C+G+T+U) * 100` for a nucleotide sequence.",
  },
  yath_pimo_nuk: {
    title: "yath_pimo_nuk(refSeq: Wach, altSeq: Wach) -> Chan<KarLoko> !{yath}",
    body: "Compares two aligned nucleotide sequences position-by-position and records substitutions (transitions & transversions).",
  },
  yath_nj: {
    title: "yath_nj(labels: Chan<Wach>, matrix: YathMatrix) -> Wach !{yath}",
    body: "Builds an unrooted phylogenetic tree using Saitou–Nei Neighbor-Joining and outputs a Newick string.",
  },
  ui_rangi_kit: {
    title: "ui_rangi_kit(bg: Wach, fg: Wach, accent: Wach) -> Wach !{neno}",
    body: "Registers primary surface/ink/accent color tokens and runs automated WCAG 2.1 AA/AAA contrast audits.",
  },
  ui_contrast: {
    title: "ui_contrast(fg: Wach, bg: Wach) -> Ratong64 !{neno}",
    body: "Computes exact WCAG 2.1 relative luminance contrast ratio (1.0 - 21.0) between two hex colors.",
  },
  ui_type_scale: {
    title: "ui_type_scale(basePx: Namba64, ratio: Ratong64, font: Wach) -> Chan !{neno}",
    body: "Generates a modular typography hierarchy (display, h1, h2, body, caption) for the UI/UX preview.",
  },
  ui_grid: {
    title: "ui_grid(name: Wach, cols: Namba64, gutterPx: Namba64, bp: Wach) -> Wach !{neno}",
    body: "Defines a responsive layout grid (mobile / tablet / desktop) visualized inside the Studio UI/UX panel.",
  },
  ui_component: {
    title: "ui_component(name: Wach, kind: Wach, variant: Wach, label: Wach) -> Wach !{neno}",
    body: "Registers a reusable UI component blueprint (nav, hero, card, button, form, modal) in the UI/UX design system.",
  },
  ui_flow: {
    title: "ui_flow(from: Wach, trigger: Wach, to: Wach, transition: Wach) -> Wach !{neno}",
    body: "Defines a UX interaction flow transition between two wireframe screens.",
  },
  ui_a11y_score: {
    title: "ui_a11y_score() -> Namba64 !{neno}",
    body: "Audits all contrast ratios, typography sizes, grids, and components to produce an accessibility score (0-100).",
  },
};

export const abuyaLanguageConfiguration: monacoNs.languages.LanguageConfiguration = {
  comments: {
    lineComment: "//",
    blockComment: ["/*", "*/"],
  },
  brackets: [
    ["{", "}"],
    ["[", "]"],
    ["(", ")"],
  ],
  autoClosingPairs: [
    { open: "{", close: "}" },
    { open: "[", close: "]" },
    { open: "(", close: ")" },
    { open: '"', close: '"', notIn: ["string"] },
  ],
  surroundingPairs: [
    { open: "{", close: "}" },
    { open: "[", close: "]" },
    { open: "(", close: ")" },
    { open: '"', close: '"' },
  ],
  wordPattern: /[\p{L}_][\p{L}\p{M}\p{N}_]*/u,
};

export const abuyaMonarchLanguage: monacoNs.languages.IMonarchLanguage = {
  defaultToken: "identifier",
  tokenPostfix: ".abuya",
  keywords: ABUYA_KEYWORDS,
  dholuoFnKeywords: ABUYA_DHOLUO_FN_KEYWORDS,
  dholuoYieldKeywords: ABUYA_DHOLUO_YIELD_KEYWORDS,
  dholuoControlKeywords: ABUYA_DHOLUO_CONTROL_KEYWORDS,
  dholuoBindingKeywords: ABUYA_DHOLUO_BINDING_KEYWORDS,
  dholuoStructureKeywords: ABUYA_DHOLUO_STRUCTURE_KEYWORDS,
  types: ABUYA_TYPES,
  constructors: ABUYA_CONSTRUCTORS,
  literals: ABUYA_LITERALS,
  wordOperators: ABUYA_WORD_OPERATORS,
  effects: ABUYA_EFFECT_KINDS,
  builtins: ABUYA_BUILTINS,
  forbiddenEnglish: ABUYA_FORBIDDEN_ENGLISH,
  operators: ABUYA_SYMBOLIC_OPERATORS,
  symbols: /[=><!~?:&|+\-*/%^]+/,
  escapes: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4})/,

  tokenizer: {
    root: [
      // Comments (//, /* */, #)
      [/\/\/.*$/, "comment"],
      [/#.*$/, "comment"],
      [/\/\*/, "comment", "@comment"],

      // Effect annotation blocks: !{ler, lok, nyis}
      [/!\{/, { token: "annotation.effect", bracket: "@open", next: "@effectBlock" }],

      // Function declarations: tich name / miyo name (highlighted as keyword.dholuo.function)
      [/(\b(?:tich|miyo)\s+)([\p{L}_][\p{L}\p{M}\p{N}_]*)/u, ["keyword.dholuo.function", "entity.name.function"]],

      // Type declarations: kido TypeName / kido_gik ClassName / chik_tich IfaceName
      [/(\b(?:kido|kido_kit|kido_gik|chik_tich)\s+)([\p{L}_][\p{L}\p{M}\p{N}_]*)/u, ["keyword.dholuo.structure", "type.identifier"]],

      // Ownership morphological sigils (^, &!, &)
      [/&!/, "keyword.ownership"],
      [/[\^&]/, "keyword.ownership"],

      // Stdlib module handles (@math, @bio, @gpu, etc.)
      [/@[a-zA-Z_][a-zA-Z0-9_]*/, "support.module"],

      // Identifiers, keywords, Dholuo types, word operators, and constructors
      [
        /[\p{L}_][\p{L}\p{M}\p{N}_]*/u,
        {
          cases: {
            "@dholuoFnKeywords": "keyword.dholuo.function",
            "@dholuoYieldKeywords": "keyword.dholuo.yield",
            "@dholuoControlKeywords": "keyword.dholuo.control",
            "@dholuoBindingKeywords": "keyword.dholuo.binding",
            "@dholuoStructureKeywords": "keyword.dholuo.structure",
            "@keywords": "keyword",
            "@types": "type.identifier",
            "@wordOperators": "keyword.operator",
            "@constructors": "type.constructor",
            "@literals": "constant.language",
            "@builtins": "support.function",
            "@forbiddenEnglish": "invalid.english",
            "@default": "identifier",
          },
        },
      ],

      // Whitespace
      [/[ \t\r\n]+/, "white"],

      // Numbers with optional underscores
      [/\d[\d_]*\.\d[\d_]*/, "number.float"],
      [/\d[\d_]*/, "number"],

      // Multi-char and single-char operators
      [/\|>|->|=>|==|!=|<=|>=|\+=|-=|\*=|\/=|\/\//, "operator"],
      [
        /@symbols/,
        {
          cases: {
            "@operators": "operator",
            "@default": "delimiter",
          },
        },
      ],

      // Strings
      [/"([^"\\]|\\.)*$/, "string.invalid"],
      [/"/, { token: "string.quote", bracket: "@open", next: "@string" }],

      // Delimiters & brackets
      [/[{}()[\]]/, "@brackets"],
      [/[.,:;]/, "delimiter"],
    ],

    comment: [
      [/[^/*]+/, "comment"],
      [/\*\//, "comment", "@pop"],
      [/[/*]/, "comment"],
    ],

    effectBlock: [
      [/\}/, { token: "annotation.effect", bracket: "@close", next: "@pop" }],
      [
        /[\p{L}_][\p{L}\p{M}\p{N}_]*/u,
        {
          cases: {
            "@effects": "annotation.effect",
            "@default": "invalid.effect",
          },
        },
      ],
      [/[, \t]+/, "white"],
    ],

    string: [
      [/[^\\"]+/, "string"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/"/, { token: "string.quote", bracket: "@close", next: "@pop" }],
    ],
  },
};

export type HighlightTokenCategory =
  | "keyword"
  | "type"
  | "word-operator"
  | "operator"
  | "ownership"
  | "effect"
  | "constructor"
  | "literal"
  | "builtin"
  | "number"
  | "string"
  | "comment"
  | "forbidden-english"
  | "delimiter"
  | "identifier";

export interface HighlightedAbuyaToken {
  text: string;
  category: HighlightTokenCategory;
  line: number;
  col: number;
}

const KW_SET = new Set(ABUYA_KEYWORDS.map((w) => w.normalize("NFC")));
const TYPE_SET = new Set(ABUYA_TYPES);
const WORD_OP_SET = new Set(ABUYA_WORD_OPERATORS);
const CTOR_SET = new Set(ABUYA_CONSTRUCTORS);
const LIT_SET = new Set(ABUYA_LITERALS);
const BUILTIN_SET = new Set(ABUYA_BUILTINS);
const FORBIDDEN_SET = new Set(ABUYA_FORBIDDEN_ENGLISH);

/**
 * Standalone Dholuo-aware lexical highlighter usable for verification tests and fallback renderers.
 */
export function tokenizeAbuyaForHighlight(source: string): HighlightedAbuyaToken[] {
  const tokens: HighlightedAbuyaToken[] = [];
  const lines = source.split(/\r?\n/);

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    let pos = 0;

    while (pos < line.length) {
      const rest = line.slice(pos);

      const ws = /^[ \t]+/.exec(rest);
      if (ws) {
        pos += ws[0].length;
        continue;
      }

      const cmt = /^(?:\/\/.*|#.*|\/\*[\s\S]*?\*\/)/.exec(rest);
      if (cmt) {
        tokens.push({ text: cmt[0], category: "comment", line: lineIdx + 1, col: pos + 1 });
        pos += cmt[0].length;
        continue;
      }

      const eff = /^!\{[^}]*\}/.exec(rest);
      if (eff) {
        tokens.push({ text: eff[0], category: "effect", line: lineIdx + 1, col: pos + 1 });
        pos += eff[0].length;
        continue;
      }

      const str = /^"(?:[^"\\]|\\.)*"?/.exec(rest);
      if (str) {
        tokens.push({ text: str[0], category: "string", line: lineIdx + 1, col: pos + 1 });
        pos += str[0].length;
        continue;
      }

      const num = /^\d[\d_]*(?:\.\d[\d_]*)?/.exec(rest);
      if (num) {
        tokens.push({ text: num[0], category: "number", line: lineIdx + 1, col: pos + 1 });
        pos += num[0].length;
        continue;
      }

      const own = /^(?:&!|\^|&)/.exec(rest);
      if (own) {
        tokens.push({ text: own[0], category: "ownership", line: lineIdx + 1, col: pos + 1 });
        pos += own[0].length;
        continue;
      }

      const op = /^(?:\|>|->|=>|==|!=|<=|>=|\+=|-=|\*=|\/=|\/\/|[+\-*/%<>=|])/.exec(rest);
      if (op) {
        tokens.push({ text: op[0], category: "operator", line: lineIdx + 1, col: pos + 1 });
        pos += op[0].length;
        continue;
      }

      const ident = /^[\p{L}_][\p{L}\p{M}\p{N}_]*/u.exec(rest);
      if (ident) {
        const raw = ident[0];
        const norm = raw.normalize("NFC");
        let category: HighlightTokenCategory = "identifier";
        if (KW_SET.has(norm)) category = "keyword";
        else if (TYPE_SET.has(norm)) category = "type";
        else if (WORD_OP_SET.has(norm)) category = "word-operator";
        else if (CTOR_SET.has(norm)) category = "constructor";
        else if (LIT_SET.has(norm)) category = "literal";
        else if (BUILTIN_SET.has(norm)) category = "builtin";
        else if (FORBIDDEN_SET.has(norm)) category = "forbidden-english";
        tokens.push({ text: raw, category, line: lineIdx + 1, col: pos + 1 });
        pos += raw.length;
        continue;
      }

      tokens.push({ text: rest[0], category: "delimiter", line: lineIdx + 1, col: pos + 1 });
      pos += 1;
    }
  }

  return tokens;
}
