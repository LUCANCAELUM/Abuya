import { defaultTerminologyRegistry, type TerminologyRegistry } from "../TerminologyRegistry.js";
import type { EffectKind } from "./spec.js";

export type AtrClass = "Positive" | "Negative";
export type TonePattern = "High" | "Low" | "Contour";
export type OwnershipMarker = "Owned" | "SharedBorrow" | "ExclusiveBorrow";

export interface SourceSpan {
  byteStart: number;
  byteEnd: number;
  scalarStart: number;
  scalarEnd: number;
  graphemeStart: number;
  graphemeEnd: number;
  line: number;
  col: number;
}

export type Keyword =
  | "Chwech"
  | "Nyiso"
  | "Dwoko"
  | "Miyo"
  | "Yie"
  | "Ketho"
  | "Nitie"
  | "Onge"
  | "Adiera"
  | "MaAdiera"
  | "Miriambo"
  | "Import"
  | "Export"
  | "As"
  | "Function"
  | "Type"
  | "Struct"
  | "Else"
  | "Elif"
  | "While"
  | "For"
  | "In"
  | "Repeat"
  | "Times"
  | "Yield"
  | "If"
  | "And"
  | "Or"
  | "Not"
  | "Print"
  | "Break"
  | "Continue"
  | "Try"
  | "Catch"
  | "Throw"
  | "Finally"
  | "Match"
  | "Case"
  | "Class"
  | "Interface"
  | "Async"
  | "Await";

export interface MorphologicalToken {
  canonicalKeyword: Keyword | "Identifier" | "Literal" | "Operator" | "Punctuation" | "Eof";
  atrClass: AtrClass | null;
  toneMetadata: TonePattern | null;
  ownershipMarker: OwnershipMarker | null;
  effectMarker: EffectKind[] | null;
  lexeme: string;
  normalizedLexeme: string;
  sourceSpan: SourceSpan;
  validationStatus?: string;
}

export type TokenKind =
  | "KW"
  | "IDENT"
  | "INT"
  | "FLOAT"
  | "STR"
  | "BOOL"
  | "OWN"
  | "EFFECT"
  | "OP"
  | "PUNCT"
  | "UNDERSCORE"
  | "EOF";

export interface AbuyaToken {
  kind: TokenKind;
  value: string;
  intVal?: bigint;
  floatVal?: number;
  boolVal?: boolean;
  morph: MorphologicalToken;
}

export interface LexError {
  code: string;
  message: string;
  span: SourceSpan;
}

export const FORBIDDEN_ENGLISH_KEYWORDS: Record<string, string> = {
  // Control flow & declarations
  function: "tich",
  def: "tich",
  fn: "tich",
  func: "tich",
  let: "ket (kata chwech)",
  var: "ket",
  const: "chik",
  if: "ka (kata nyiso)",
  else: "to",
  elif: "to_ka",
  while: "kinde",
  for: "kuom",
  in: "e",
  repeat: "kendo",
  times: "sa",
  loop: "kendo",
  return: "dok (kata dwoko)",
  yield: "chiw_achiel (kata miyo)",
  print: "nyis",
  println: "nyis",
  echo: "nyis",
  break: "wuok",
  continue: "dhi_nyime",
  true: "adier (kata adiera)",
  false: "miriambo",
  null: "onge",
  nil: "onge",
  none: "Onge",
  None: "Onge",
  Some: "Nitie",
  some: "Nitie",
  undefined: "Onge",
  and: "kod",
  or: "kata",
  not: "ok",
  import: "kel",
  as: "kaka",
  export: "chiw_oko",
  type: "kido",
  class: "kido_gik",
  struct: "kido_kit",
  interface: "chik_tich",
  trait: "kido_chwech",
  impl: "kido_tim",
  enum: "kido_nyisi",
  match: "nyiso (kata pimo)",
  switch: "pimo",
  case: "kaka_ni",
  default: "moromore",
  try: "tem",
  catch: "kawo",
  throw: "chiw",
  finally: "gikone",
  async: "tich_machiegni",
  await: "rit_nyaka",

  // English & loanword type names (strictly forbidden -> use pure Dholuo)
  I8: "Namba8",
  i8: "Namba8",
  I16: "Namba16",
  i16: "Namba16",
  I32: "Namba32",
  i32: "Namba32",
  I64: "Namba64 (kata namba_lilo)",
  i64: "Namba64 (kata namba_lilo)",
  I128: "Namba128",
  i128: "Namba128",
  U8: "Kwan8",
  u8: "Kwan8",
  U16: "Kwan16",
  u16: "Kwan16",
  U32: "Kwan32",
  u32: "Kwan32",
  U64: "Kwan64",
  u64: "Kwan64",
  U128: "Kwan128",
  u128: "Kwan128",
  F32: "Ratong32",
  f32: "Ratong32",
  F64: "Ratong64 (kata ratong)",
  f64: "Ratong64 (kata ratong)",
  Int: "Namba64",
  int: "Namba64",
  Float: "Ratong64",
  float: "Ratong64",
  Bool: "AdierMiriambo (kata adier_miriambo)",
  bool: "AdierMiriambo (kata adier_miriambo)",
  Char: "Nukta",
  char: "Nukta",
  String: "Wach (kata wach)",
  string: "Wach (kata wach)",
  str: "Wach",
  Unit: "Onge (kata nonro_onge)",
  unit: "Onge",
  Void: "Onge",
  void: "Onge",
  Never: "OkBi",
  never: "OkBi",
  Array: "Chok",
  array: "Chok",
  Slice: "Ngado",
  slice: "Ngado",
  List: "Chan",
  list: "Chan",
  jolist: "Chan",
  Map: "KarLoko",
  map: "KarLoko",
  mep: "KarLoko",
  Set: "Kanyakla",
  set: "Kanyakla",
  Tuple: "Riw",
  tuple: "Riw",
  tup: "Riw",
  Option: "Yiero",
  option: "Yiero",
  Result: "Duoko",
  result: "Duoko",
  Stream: "Aora",
  stream: "Aora",
  Actor: "Jatich",
  actor: "Jatich",

  // English stdlib helper names
  len: "kwan",
  range: "kwano",
  unwrap: "elo",
  unwrap_or: "elo_kata",
};

export const FORBIDDEN_ENGLISH_EFFECTS: Record<string, string> = {
  pure: "ler",
  mut: "lok",
  io: "nyis",
  net: "mbui",
  sys: "piny",
  clock: "sawa",
  unsafe: "keth",
  ui: "neno",
  mobile: "sim",
  db: "kanyo",
  ai: "rieko",
};

const KEYWORD_MAP: Record<string, Keyword> = {
  // Binding & Declaration
  ket: "Chwech",
  chwech: "Chwech",
  "chwêch": "Chwech",
  "chwɛch": "Chwech",
  chik: "Chwech",

  // Output / Print
  nyis: "Print",
  nyiso: "Nyiso",
  "nyîso": "Nyiso",
  "nyïso": "Nyiso",

  // Conditional Branching
  ka: "Nyiso",
  to: "Else",
  to_ka: "Elif",

  // Functions & Return
  tich: "Function",
  dok: "Dwoko",
  dwoko: "Dwoko",
  "dwôko": "Dwoko",
  "dwɔkɔ": "Dwoko",

  // Coroutines, Actors & Generators
  miyo: "Miyo",
  "mîyo": "Miyo",
  "mïyo": "Miyo",
  chiw: "Throw",
  chiw_achiel: "Yield",
  chiw_oko: "Export",

  // Algebraic Result & Option Constructors
  Yie: "Yie",
  yie: "Yie",
  Ketho: "Ketho",
  ketho: "Ketho",
  Nitie: "Nitie",
  nitie: "Nitie",
  Onge: "Onge",
  onge: "Onge",

  // Boolean Literals
  adiera: "Adiera",
  adier: "Adiera",
  miriambo: "Miriambo",

  // Types & Modules
  kido: "Type",
  kido_kit: "Struct",
  kel: "Import",
  kaka: "As",

  // Loops & Iteration
  kinde: "While",
  kuom: "For",
  e: "In",
  kendo: "Repeat",
  sa: "Times",
  wuok: "Break",
  dhi_nyime: "Continue",

  // Word Logical Operators
  kod: "And",
  kata: "Or",
  ok: "Not",

  // Error Handling
  tem: "Try",
  kawo: "Catch",
  gikone: "Finally",

  // Pattern Matching & Objects
  pimo: "Match",
  kaka_ni: "Case",
  kido_gik: "Class",
  chik_tich: "Interface",

  // Concurrency
  tich_machiegni: "Async",
  rit_nyaka: "Await",
};

const VALID_EFFECTS = new Set<EffectKind>([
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
]);

function detectAtrClass(nfc: string): AtrClass | null {
  const nfd = nfc.normalize("NFD");
  const pos = /[\u0302\u0304]/.test(nfd);
  const neg = /[\u0308\u025B\u0254\u0269\u028B]/.test(nfd);
  if (pos && !neg) return "Positive";
  if (neg && !pos) return "Negative";
  return null;
}

function detectToneMetadata(nfc: string): TonePattern | null {
  const nfd = nfc.normalize("NFD");
  const high = /\u0301/.test(nfd);
  const low = /\u0300/.test(nfd);
  if (high && low) return "Contour";
  if (high) return "High";
  if (low) return "Low";
  return null;
}

export function decodeUtf8Strict(bytes: Uint8Array): string {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  return decoder.decode(bytes);
}

function buildOffsetTables(src: string) {
  const encoder = new TextEncoder();
  const charToByte: number[] = [];
  const charToScalar: number[] = [];
  const charToGrapheme: number[] = [];

  const segmenter =
    typeof Intl !== "undefined" && "Segmenter" in Intl
      ? new Intl.Segmenter("en", { granularity: "grapheme" })
      : null;

  const graphemeStarts = new Set<number>();
  if (segmenter) {
    for (const seg of segmenter.segment(src)) {
      graphemeStarts.add(seg.index);
    }
  }

  let byteOffset = 0;
  let scalarOffset = 0;
  let graphemeOffset = -1;
  let utf16Pos = 0;

  for (const ch of src) {
    if (!segmenter || graphemeStarts.has(utf16Pos)) {
      graphemeOffset += 1;
    }
    const len16 = ch.length;
    const lenBytes = encoder.encode(ch).length;
    for (let k = 0; k < len16; k++) {
      charToByte[utf16Pos + k] = byteOffset;
      charToScalar[utf16Pos + k] = scalarOffset;
      charToGrapheme[utf16Pos + k] = Math.max(0, graphemeOffset);
    }
    byteOffset += lenBytes;
    scalarOffset += 1;
    utf16Pos += len16;
  }
  charToByte[utf16Pos] = byteOffset;
  charToScalar[utf16Pos] = scalarOffset;
  charToGrapheme[utf16Pos] = Math.max(0, graphemeOffset + (src.length > 0 ? 1 : 0));

  const span = (start16: number, end16: number, line: number, col: number): SourceSpan => ({
    byteStart: charToByte[start16] ?? byteOffset,
    byteEnd: charToByte[end16] ?? byteOffset,
    scalarStart: charToScalar[start16] ?? scalarOffset,
    scalarEnd: charToScalar[end16] ?? scalarOffset,
    graphemeStart: charToGrapheme[start16] ?? 0,
    graphemeEnd: charToGrapheme[end16] ?? 0,
    line,
    col,
  });

  return { span, byteOffset, scalarOffset, totalGraphemes: charToGrapheme[utf16Pos] ?? 0 };
}

export function tokenizeAbuya(
  input: string | Uint8Array,
  registry: TerminologyRegistry = defaultTerminologyRegistry,
): { tokens: AbuyaToken[]; errors: LexError[] } {
  const src = typeof input === "string" ? input : decodeUtf8Strict(input);
  const { span: makeSpan, byteOffset, scalarOffset, totalGraphemes } = buildOffsetTables(src);
  const tokens: AbuyaToken[] = [];
  const errors: LexError[] = [];

  let i = 0;
  let line = 1;
  let col = 1;

  while (i < src.length) {
    const ch = src[i];
    if (ch === "\n") {
      i += 1;
      line += 1;
      col = 1;
      continue;
    }
    if (ch === "\r" || ch === " " || ch === "\t") {
      i += 1;
      col += 1;
      continue;
    }
    if (ch === "#" || (ch === "/" && src[i + 1] === "/")) {
      while (i < src.length && src[i] !== "\n") {
        i += 1;
      }
      continue;
    }

    const start16 = i;
    const startCol = col;

    // String literal (never NFC-alter content)
    if (ch === '"') {
      i += 1;
      col += 1;
      let val = "";
      let closed = false;
      while (i < src.length) {
        const c2 = src[i];
        if (c2 === '"') {
          i += 1;
          col += 1;
          closed = true;
          break;
        }
        if (c2 === "\\" && i + 1 < src.length) {
          const esc = src[i + 1];
          if (esc === "n") val += "\n";
          else if (esc === "t") val += "\t";
          else if (esc === "r") val += "\r";
          else if (esc === "0") val += "\0";
          else val += esc;
          i += 2;
          col += 2;
          continue;
        }
        if (c2 === "\n") {
          line += 1;
          col = 1;
        } else {
          col += 1;
        }
        val += c2;
        i += 1;
      }
      const sp = makeSpan(start16, i, line, startCol);
      if (!closed) {
        errors.push({ code: "E_LEX_UNTERM_STR", message: "unterminated string literal", span: sp });
      }
      tokens.push({
        kind: "STR",
        value: val,
        morph: {
          canonicalKeyword: "Literal",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: null,
          effectMarker: null,
          lexeme: src.slice(start16, i),
          normalizedLexeme: val,
          sourceSpan: sp,
        },
      });
      continue;
    }

    // Numbers (I64 / F64)
    if (/[0-9]/.test(ch)) {
      let isFloat = false;
      while (i < src.length && /[0-9_]/.test(src[i])) {
        i += 1;
        col += 1;
      }
      if (src[i] === "." && /[0-9]/.test(src[i + 1] ?? "")) {
        isFloat = true;
        i += 1;
        col += 1;
        while (i < src.length && /[0-9_]/.test(src[i])) {
          i += 1;
          col += 1;
        }
      }
      const lex = src.slice(start16, i);
      const clean = lex.replace(/_/g, "");
      const sp = makeSpan(start16, i, line, startCol);
      tokens.push({
        kind: isFloat ? "FLOAT" : "INT",
        value: clean,
        ...(isFloat ? { floatVal: Number(clean) } : { intVal: BigInt(clean) }),
        morph: {
          canonicalKeyword: "Literal",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: null,
          effectMarker: null,
          lexeme: lex,
          normalizedLexeme: clean,
          sourceSpan: sp,
        },
      });
      continue;
    }

    // Explicit ownership markers: ^, &, &!
    if (ch === "^") {
      i += 1;
      col += 1;
      tokens.push({
        kind: "OWN",
        value: "^",
        morph: {
          canonicalKeyword: "Operator",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: "Owned",
          effectMarker: null,
          lexeme: "^",
          normalizedLexeme: "^",
          sourceSpan: makeSpan(start16, i, line, startCol),
          validationStatus: registry.lookupBySurface("^")?.validationStatus,
        },
      });
      continue;
    }
    if (ch === "&") {
      const excl = src[i + 1] === "!";
      i += excl ? 2 : 1;
      col += excl ? 2 : 1;
      const lex = excl ? "&!" : "&";
      const marker: OwnershipMarker = excl ? "ExclusiveBorrow" : "SharedBorrow";
      tokens.push({
        kind: "OWN",
        value: lex,
        morph: {
          canonicalKeyword: "Operator",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: marker,
          effectMarker: null,
          lexeme: lex,
          normalizedLexeme: lex,
          sourceSpan: makeSpan(start16, i, line, startCol),
          validationStatus: registry.lookupBySurface(lex)?.validationStatus,
        },
      });
      continue;
    }

    // Effect declaration !{...}
    if (ch === "!" && src[i + 1] === "{") {
      i += 2;
      col += 2;
      let body = "";
      let closed = false;
      while (i < src.length) {
        const c2 = src[i];
        i += 1;
        col += 1;
        if (c2 === "}") {
          closed = true;
          break;
        }
        if (c2 === "\n") break;
        body += c2;
      }
      const sp = makeSpan(start16, i, line, startCol);
      if (!closed) {
        errors.push({ code: "E_LEX_EFFECT", message: "unterminated effect annotation '!{...}'", span: sp });
      }
      const effects: EffectKind[] = [];
      for (const part of body.split(",").map((s) => s.trim()).filter(Boolean)) {
        if (FORBIDDEN_ENGLISH_EFFECTS[part]) {
          errors.push({
            code: "E_PURE_DHOLUO",
            message: `English effect '${part}' is strictly forbidden in Abuya. Use authentic Dholuo effect '!{${FORBIDDEN_ENGLISH_EFFECTS[part]}}' instead.`,
            span: sp,
          });
        } else if (VALID_EFFECTS.has(part as EffectKind)) {
          effects.push(part as EffectKind);
        } else {
          errors.push({ code: "E_UNKNOWN_EFFECT", message: `unknown Dholuo effect '${part}'`, span: sp });
        }
      }
      const lex = src.slice(start16, i);
      tokens.push({
        kind: "EFFECT",
        value: lex,
        morph: {
          canonicalKeyword: "Operator",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: null,
          effectMarker: effects,
          lexeme: lex,
          normalizedLexeme: lex,
          sourceSpan: sp,
        },
      });
      continue;
    }

    // Identifiers and keywords
    const idMatch = /^[\p{L}_][\p{L}\p{N}\p{M}_]*/u.exec(src.slice(i));
    if (idMatch) {
      const raw = idMatch[0];
      i += raw.length;
      col += [...raw].filter((c) => !/\p{M}/u.test(c)).length;

      if (raw === "_") {
        tokens.push({
          kind: "UNDERSCORE",
          value: "_",
          morph: {
            canonicalKeyword: "Punctuation",
            atrClass: null,
            toneMetadata: null,
            ownershipMarker: null,
            effectMarker: null,
            lexeme: "_",
            normalizedLexeme: "_",
            sourceSpan: makeSpan(start16, i, line, startCol),
          },
        });
        continue;
      }

      let fullRaw = raw;
      let nfc = raw.normalize("NFC");
      if (nfc === "ma" && /^ adiera(?![\p{L}\p{N}_])/u.test(src.slice(i))) {
        fullRaw += " adiera";
        nfc = fullRaw.normalize("NFC");
        i += 7;
        col += 7;
      }

      const sp = makeSpan(start16, i, line, startCol);
      const atrClass = detectAtrClass(nfc);
      const toneMetadata = detectToneMetadata(nfc);

      if (nfc === "moloyo") {
        tokens.push({
          kind: "OP",
          value: ">",
          morph: {
            canonicalKeyword: "Operator",
            atrClass,
            toneMetadata,
            ownershipMarker: null,
            effectMarker: null,
            lexeme: fullRaw,
            normalizedLexeme: nfc,
            sourceSpan: sp,
          },
        });
        continue;
      }

      if (FORBIDDEN_ENGLISH_KEYWORDS[nfc]) {
        errors.push({
          code: "E_PURE_DHOLUO",
          message: `English vocabulary '${fullRaw}' is strictly forbidden in Abuya. Use the authentic Dholuo vocabulary '${FORBIDDEN_ENGLISH_KEYWORDS[nfc]}' instead.`,
          span: sp,
        });
        continue;
      }

      const kw = nfc === "ma adiera" ? "MaAdiera" : KEYWORD_MAP[nfc];
      const regRec = registry.lookupBySurface(nfc);

      if (kw === "Adiera" || kw === "MaAdiera" || kw === "Miriambo") {
        tokens.push({
          kind: "BOOL",
          value: kw,
          boolVal: kw !== "Miriambo",
          morph: {
            canonicalKeyword: kw,
            atrClass,
            toneMetadata,
            ownershipMarker: null,
            effectMarker: null,
            lexeme: fullRaw,
            normalizedLexeme: nfc,
            sourceSpan: sp,
            validationStatus: regRec?.validationStatus,
          },
        });
      } else if (kw) {
        tokens.push({
          kind: "KW",
          value: kw,
          morph: {
            canonicalKeyword: kw,
            atrClass,
            toneMetadata,
            ownershipMarker: null,
            effectMarker: null,
            lexeme: fullRaw,
            normalizedLexeme: nfc,
            sourceSpan: sp,
            validationStatus: regRec?.validationStatus,
          },
        });
      } else {
        tokens.push({
          kind: "IDENT",
          value: nfc,
          morph: {
            canonicalKeyword: "Identifier",
            atrClass,
            toneMetadata,
            ownershipMarker: null,
            effectMarker: null,
            lexeme: fullRaw,
            normalizedLexeme: nfc,
            sourceSpan: sp,
          },
        });
      }
      continue;
    }

    const two = src.slice(i, i + 2);
    if (["|>", "->", "=>", "==", "!=", "<=", ">=", "+=", "-=", "*=", "/="].includes(two)) {
      i += 2;
      col += 2;
      tokens.push({
        kind: "OP",
        value: two,
        morph: {
          canonicalKeyword: "Operator",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: null,
          effectMarker: null,
          lexeme: two,
          normalizedLexeme: two,
          sourceSpan: makeSpan(start16, i, line, startCol),
        },
      });
      continue;
    }

    if ("=<>+-*/%:;,.|(){}[]".includes(ch)) {
      i += 1;
      col += 1;
      tokens.push({
        kind: ":;,.(){}".includes(ch) ? "PUNCT" : "OP",
        value: ch,
        morph: {
          canonicalKeyword: ":;,.(){}".includes(ch) ? "Punctuation" : "Operator",
          atrClass: null,
          toneMetadata: null,
          ownershipMarker: null,
          effectMarker: null,
          lexeme: ch,
          normalizedLexeme: ch,
          sourceSpan: makeSpan(start16, i, line, startCol),
        },
      });
      continue;
    }

    i += 1;
    col += 1;
    errors.push({
      code: "E_LEX_CHAR",
      message: `unexpected character '${ch}'`,
      span: makeSpan(start16, i, line, startCol),
    });
  }

  tokens.push({
    kind: "EOF",
    value: "",
    morph: {
      canonicalKeyword: "Eof",
      atrClass: null,
      toneMetadata: null,
      ownershipMarker: null,
      effectMarker: null,
      lexeme: "",
      normalizedLexeme: "",
      sourceSpan: {
        byteStart: byteOffset,
        byteEnd: byteOffset,
        scalarStart: scalarOffset,
        scalarEnd: scalarOffset,
        graphemeStart: totalGraphemes,
        graphemeEnd: totalGraphemes,
        line,
        col,
      },
    },
  });

  return { tokens, errors };
}
