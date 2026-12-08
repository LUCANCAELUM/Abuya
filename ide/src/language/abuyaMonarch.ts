import type * as monaco from "monaco-editor";

export const ABUYA_KEYWORDS = [
  "chwech",
  "chwêch",
  "chwɛch",
  "ket",
  "chik",
  "nyis",
  "nyiso",
  "nyîso",
  "nyïso",
  "ka",
  "to",
  "tich",
  "dok",
  "dwoko",
  "dwôko",
  "dwɔkɔ",
  "miyo",
  "mîyo",
  "mïyo",
  "chiw",
  "chiw_achiel",
  "kido",
  "kel",
  "kaka",
  "as",
  "kinde",
  "kuom",
  "e",
  "kendo",
  "sa",
  "wuok",
  "dhi_nyime",
  "tem",
  "kawo",
  "gikone",
  "pimo",
  "kaka_ni",
  "kido_gik",
  "chik_tich",
  "tich_machiegni",
  "rit_nyaka",
];

export const ABUYA_FORBIDDEN_ENGLISH = [
  "type",
  "function",
  "fn",
  "func",
  "def",
  "let",
  "var",
  "const",
  "if",
  "else",
  "elif",
  "while",
  "for",
  "in",
  "repeat",
  "times",
  "return",
  "yield",
  "print",
  "println",
  "echo",
  "break",
  "continue",
  "true",
  "false",
  "null",
  "nil",
  "none",
  "import",
  "export",
  "class",
  "struct",
  "interface",
  "match",
  "switch",
  "case",
  "try",
  "catch",
  "throw",
  "finally",
  "async",
  "await",
];

export const ABUYA_TYPES = [
  "I8",
  "I16",
  "I32",
  "I64",
  "I128",
  "U8",
  "U16",
  "U32",
  "U64",
  "U128",
  "F32",
  "F64",
  "Bool",
  "Char",
  "String",
  "Unit",
  "Never",
  "Array",
  "Slice",
  "List",
  "Map",
  "Set",
  "Tuple",
  "Option",
  "Result",
  "Stream",
  "Actor",
  "Yie",
  "yie",
  "Ketho",
  "ketho",
  "namba_lilo",
  "ratong",
  "wach",
  "adier_miriambo",
  "jolist",
  "mep",
  "kanyakla",
];

export const ABUYA_WORD_OPERATORS = ["kod", "kata", "ok", "moloyo", "and", "or", "not"];

export const ABUYA_LITERALS = ["adier", "adiera", "miriambo", "onge"];

export const ABUYA_BUILTINS = [
  "len",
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
  "yo_oro",
  "or_e_yo",
  "yud_e_yo",
  "lor_yo",
  "kiful_tich",
  "luwo_chik_mar",
  "duong_mar",
  "matin_moloyo",
  "maduong_moloyo",
  "riwo_kwan",
  "chan_maber",
  "lok_chien",
];

const KEYWORD_DOCS: Record<string, [string, string]> = {
  chwech: ["chwech — Binding / Sequence Block", "Declares a scoped binding (`chwech ^x: I64 = 10;`) or algorithmic sequence block."],
  ket: ["ket — Mutable Binding", "Declares a mutable variable (`ket x = 10`)."],
  chik: ["chik — Immutable Constant", "Declares a constant (`chik PI = 3.14159`)."],
  tich: ["tich — Function Declaration", "Declares a typed function with optional ownership params & `!{...}` effects."],
  miyo: ["miyo — Lazy Coroutine / Stream", "Declares a pull-driven backpressure coroutine yielding values via `chiw_achiel` / `yield`."],
  nyiso: ["nyiso — Branch / Exhaustive Match", "Conditional branch or algebraic pattern match expression (`nyiso res { Yie(v) => ..., Ketho(e) => ... }`)."],
  dwoko: ["dwoko — Return / Iteration", "Returns a value from a function (`dwoko acc;`) or iterates in `.abu` algorithmic loops."],
  dok: ["dok — Return", "Returns a value from a function (`dok x * 2`)."],
  kido: ["kido — Algebraic Data Type", "Declares a sum or product type (`kido Result<T, E> = Yie(T) | Ketho(E)`)."],
  Yie: ["Yie(T) — Ok Variant", "Success constructor of `Result<T, E>`."],
  Ketho: ["Ketho(E) — Error Variant", "Failure constructor of `Result<T, E>`."],
  kel: ["kel — Module Import", "Imports a standard library `@math`, `@bio`, `@linalg`, `@ml`, `@gpu`, `@test`, or `.aby`/`.abu` file."],
  nyis: ["nyis — Output / Print", "Emits values to standard output (`!{io}` effect)."],
  adier: ["adier — Boolean True", "Boolean literal `true`."],
  adiera: ["adiera — Boolean True", "Canonical `.aby` boolean literal `true`."],
  miriambo: ["miriambo — Boolean False", "Boolean literal `false`."],
  onge: ["onge — Unit / Null", "Empty unit value."],
  pimo: ["pimo — Pattern Match", "Matches a value against `kaka_ni` pattern arms."],
  tem: ["tem / kawo / gikone — Exception Handling", "Structured `try / catch / finally` block with guaranteed cleanup."],
  kinde: ["kinde — While Loop", "Executes a loop while condition evaluates to `adier`/`adiera`."],
  kuom: ["kuom ... e — For-Each Loop", "Iterates over collections or lazy `miyo` streams."],
  tich_machiegni: ["tich_machiegni — Async Task", "Defines an asynchronous task awaited via `rit_nyaka`."],
};

let registered = false;

export function registerAbuyaLanguage(m: typeof monaco): void {
  if (registered) return;
  registered = true;

  m.languages.register({
    id: "abuya",
    extensions: [".aby", ".abu", ".test.abu"],
    aliases: ["Abuya", "abuya"],
  });

  m.languages.setLanguageConfiguration("abuya", {
    comments: {
      lineComment: "//",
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
  });

  m.languages.setMonarchTokensProvider("abuya", {
    defaultToken: "",
    tokenPostfix: ".abuya",
    keywords: ABUYA_KEYWORDS,
    forbiddenKeywords: ABUYA_FORBIDDEN_ENGLISH,
    types: ABUYA_TYPES,
    wordOperators: ABUYA_WORD_OPERATORS,
    literals: ABUYA_LITERALS,
    builtins: ABUYA_BUILTINS,
    operators: [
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
    ],
    symbols: /[=><!~?:&|+\-*\/\^%]+/,
    escapes: /\\(?:[nt"\\r])/,

    tokenizer: {
      root: [
        [/\/\/.*$/, "comment"],
        [/#.*$/, "comment"],
        [/!\{[^}\n]*\}/, "annotation.effect"],
        [/&!|\^|&/, "operator.ownership"],
        [/(\b(?:tich|miyo)\s+)([\p{L}_][\p{L}\p{M}\p{N}_]*)/u, ["keyword", "entity.name.function"]],
        [/(\b(?:kido|kido_gik|chik_tich)\s+)([\p{L}_][\p{L}\p{M}\p{N}_]*)/u, ["keyword", "type.identifier"]],
        [/\bma\s+adiera\b/u, "constant.language"],
        [
          /[\p{L}_][\p{L}\p{M}\p{N}_]*/u,
          {
            cases: {
              "@forbiddenKeywords": "invalid",
              "@keywords": "keyword",
              "@types": "type.identifier",
              "@wordOperators": "keyword.operator",
              "@literals": "constant.language",
              "@builtins": "support.function",
              "@default": "identifier",
            },
          },
        ],
        [/[ \t\r\n]+/, "white"],
        [/\d[\d_]*\.\d[\d_]*/, "number.float"],
        [/\d[\d_]*/, "number"],
        [/"([^"\\]|\\.)*$/, "string.invalid"],
        [/"/, { token: "string.quote", bracket: "@open", next: "@string" }],
        [/[{}()\[\]]/, "@brackets"],
        [/[.,:;]/, "delimiter"],
        [
          /@symbols/,
          {
            cases: {
              "@operators": "operator",
              "@default": "",
            },
          },
        ],
      ],
      string: [
        [/[^\\"]+/, "string"],
        [/@escapes/, "string.escape"],
        [/\\./, "string.invalid"],
        [/"/, { token: "string.quote", bracket: "@close", next: "@pop" }],
      ],
    },
  });

  m.languages.registerHoverProvider("abuya", {
    provideHover(model, position) {
      const word = model.getWordAtPosition(position);
      if (!word) return null;
      const doc = KEYWORD_DOCS[word.word];
      if (!doc) return null;
      return {
        range: new m.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
        contents: [{ value: `**${doc[0]}**` }, { value: doc[1] }],
      };
    },
  });

  m.languages.registerCompletionItemProvider("abuya", {
    triggerCharacters: [".", "!", "@", "^", "&"],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range: monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const linePrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);

      if (linePrefix.endsWith("!{") || /!\{[\w,\s]*$/.test(linePrefix)) {
        const effects = [
          ["pure", "ler — zero side effects"],
          ["mut", "lok — mutable borrow or state"],
          ["io", "nyis — console/stream I/O"],
          ["net", "mbui — network capability"],
          ["sys", "piny — filesystem/system capability"],
          ["clock", "sawa — monotonic/wall clock"],
          ["unsafe", "keth — unchecked memory/FFI"],
        ];
        return {
          suggestions: effects.map(([name, detail]) => ({
            label: name,
            kind: m.languages.CompletionItemKind.Property,
            insertText: name,
            detail: `Effect !{${name}} — ${detail}`,
            range,
          })),
        };
      }

      const suggestions: monaco.languages.CompletionItem[] = [
        {
          label: "tich (.aby)",
          kind: m.languages.CompletionItemKind.Snippet,
          insertText: "tich ${1:nying}(${2:&x: I64}) -> ${3:I64} !{${4:pure}} {\n    dwoko ${5:x};\n}",
          insertTextRules: m.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: "Abuya typed function with effect annotation",
          range,
        },
        {
          label: "chwech",
          kind: m.languages.CompletionItemKind.Snippet,
          insertText: "chwech ${1:^val}: ${2:I64} = ${3:0};",
          insertTextRules: m.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: "Abuya ownership binding",
          range,
        },
        {
          label: "nyiso (match)",
          kind: m.languages.CompletionItemKind.Snippet,
          insertText: "nyiso ${1:res} {\n    Yie(${2:v}) => ${3:v},\n    Ketho(${4:err}) => ${5:0}\n}",
          insertTextRules: m.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: "Exhaustive Result<T, E> match expression",
          range,
        },
        {
          label: "miyo (coroutine)",
          kind: m.languages.CompletionItemKind.Snippet,
          insertText: "miyo ${1:gen}() -> Stream<${2:I64}> !{pure} {\n    chiw_achiel ${3:1};\n}",
          insertTextRules: m.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: "Lazy backpressure coroutine stream",
          range,
        },
        ...ABUYA_KEYWORDS.map((kw) => ({
          label: kw,
          kind: m.languages.CompletionItemKind.Keyword,
          insertText: kw,
          detail: KEYWORD_DOCS[kw]?.[0] ?? "Abuya keyword",
          range,
        })),
        ...ABUYA_TYPES.map((ty) => ({
          label: ty,
          kind: m.languages.CompletionItemKind.TypeParameter,
          insertText: ty,
          detail: "Abuya type",
          range,
        })),
        ...ABUYA_BUILTINS.map((fn) => ({
          label: fn,
          kind: m.languages.CompletionItemKind.Function,
          insertText: `${fn}($1)`,
          insertTextRules: m.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: "Abuya builtin",
          range,
        })),
      ];

      return { suggestions };
    },
  });
}
