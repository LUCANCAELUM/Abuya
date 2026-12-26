import type { Phase1AtrClass, Phase1TonePattern } from "./bitonal.js";
import { FORBIDDEN_ENGLISH_KEYWORDS } from "./lang/lexer.js";

export type OwnershipMarker = "Owned" | "SharedBorrow" | "ExclusiveBorrow";
export type EffectKind =
  | "ler"
  | "lok"
  | "nyis"
  | "mbui"
  | "piny"
  | "sawa"
  | "keth"
  | "neno"
  | "sim"
  | "kanyo"
  | "rieko";
export type EffectSet = Set<EffectKind>;

export interface SourceSpan {
  byte_start: number;
  byte_end: number;
  scalar_start: number;
  scalar_end: number;
  grapheme_start: number;
  grapheme_end: number;
  line: number;
  col: number;
}

export interface MorphologicalToken {
  canonical_keyword: string;
  atr_class: Phase1AtrClass;
  tone_metadata: Phase1TonePattern;
  ownership_marker: OwnershipMarker | null;
  effect_marker: EffectKind[] | null;
  lexeme: string;
  normalized_lexeme: string;
  source_span: SourceSpan;
}

export interface Phase1Diagnostic {
  level: "error" | "warning";
  code: string;
  message: string;
  hint?: string;
  span: SourceSpan;
}

export interface Phase1AnalysisResult {
  ok: boolean;
  specVersion: "0.2.0";
  tokens: MorphologicalToken[];
  diagnostics: Phase1Diagnostic[];
  summary: {
    tokenCount: number;
    ownershipMarkers: { owned: number; sharedBorrow: number; exclusiveBorrow: number };
    effectAnnotations: EffectKind[];
    atrAllomorphsDetected: number;
    toneMetadataTokens: number;
    adtDeclarations: string[];
    exhaustivenessChecks: number;
  };
}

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
]);

const FORBIDDEN_ENGLISH_EFFECTS: Record<string, string> = {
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

const CANONICAL_KEYWORDS: Record<string, string> = {
  // Phase 1 (.aby) independent constructs & ATR allomorphs
  chwech: "Chwech",
  "chwêch": "Chwech",
  "chwɛch": "Chwech",
  nyiso: "Nyiso",
  "nyîso": "Nyiso",
  "nyïso": "Nyiso",
  dwoko: "Dwoko",
  "dwôko": "Dwoko",
  "dwɔkɔ": "Dwoko",
  miyo: "Miyo",
  "mîyo": "Miyo",
  "mïyo": "Miyo",
  Yie: "Yie",
  Ketho: "Ketho",
  Nitie: "Nitie",
  Onge: "Onge",
  adiera: "Adiera",
  miriambo: "Miriambo",
  // Authentic Dholuo constructs
  ket: "Ket",
  chik: "Chik",
  tich: "Tich",
  ka: "Ka",
  to: "To",
  to_ka: "ToKa",
  kinde: "Kinde",
  kendo: "Kendo",
  kuom: "Kuom",
  dok: "Dok",
  nyis: "Nyis",
  moloyo: "Moloyo",
  adier: "Adier",
  onge: "Onge",
  kel: "Kel",
  kaka: "Kaka",
  kido: "Type",
  pimo: "Nyiso",
};

const COPY_TYPES = new Set([
  "Namba8", "Namba16", "Namba32", "Namba64", "Namba128", "namba_lilo",
  "Kwan8", "Kwan16", "Kwan32", "Kwan64", "Kwan128",
  "Ratong32", "Ratong64", "Ratong", "ratong",
  "AdierMiriambo", "adier_miriambo",
  "Nukta", "Onge", "onge", "nonro_onge", "OkBi",
]);

function detectAtrClass(nfc: string): Phase1AtrClass {
  const nfd = nfc.normalize("NFD");
  const pos = /[\u0302\u0304]/.test(nfd);
  const neg = /[\u0308\u025B\u0254\u0269\u028B]/.test(nfd);
  if (pos && !neg) return "Positive";
  if (neg && !pos) return "Negative";
  return null;
}

function detectToneMetadata(nfc: string): Phase1TonePattern {
  const nfd = nfc.normalize("NFD");
  const high = /\u0301/.test(nfd);
  const low = /\u0300/.test(nfd);
  if (high && low) return "Contour";
  if (high) return "High";
  if (low) return "Low";
  return null;
}

interface InternalToken {
  kind:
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
  value: string;
  morph: MorphologicalToken;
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
    byte_start: charToByte[start16] ?? byteOffset,
    byte_end: charToByte[end16] ?? byteOffset,
    scalar_start: charToScalar[start16] ?? scalarOffset,
    scalar_end: charToScalar[end16] ?? scalarOffset,
    grapheme_start: charToGrapheme[start16] ?? 0,
    grapheme_end: charToGrapheme[end16] ?? 0,
    line,
    col,
  });

  return { span, byteOffset, scalarOffset, totalGraphemes: charToGrapheme[utf16Pos] ?? 0 };
}

export function lexPhase1(src: string): { tokens: InternalToken[]; diagnostics: Phase1Diagnostic[] } {
  const { span: makeSpan, byteOffset, scalarOffset, totalGraphemes } = buildOffsetTables(src);
  const tokens: InternalToken[] = [];
  const diagnostics: Phase1Diagnostic[] = [];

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
    const startLine = line;
    const startCol = col;

    // String literal (contents preserved without NFC alteration)
    if (ch === '"') {
      i += 1;
      col += 1;
      let closed = false;
      let val = "";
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
          if (esc === "n") {
            val += "\n";
            i += 2;
            col += 2;
          } else if (esc === "t") {
            val += "\t";
            i += 2;
            col += 2;
          } else if (esc === "r") {
            val += "\r";
            i += 2;
            col += 2;
          } else if (esc === '"' || esc === "\\") {
            val += esc;
            i += 2;
            col += 2;
          } else if (esc === "u" && src[i + 2] === "{") {
            const closeBrace = src.indexOf("}", i + 3);
            if (closeBrace !== -1) {
              const hex = src.slice(i + 3, closeBrace);
              const cp = Number.parseInt(hex, 16);
              if (!Number.isNaN(cp) && cp >= 0 && cp <= 0x10ffff) {
                val += String.fromCodePoint(cp);
              } else {
                diagnostics.push({
                  level: "error",
                  code: "E_BAD_ESCAPE",
                  message: `invalid unicode escape '\\u{${hex}}'`,
                  span: makeSpan(i, closeBrace + 1, line, col),
                });
              }
              col += closeBrace + 1 - i;
              i = closeBrace + 1;
            } else {
              diagnostics.push({
                level: "error",
                code: "E_BAD_ESCAPE",
                message: "unterminated '\\u{...}' escape in string literal",
                span: makeSpan(i, i + 2, line, col),
              });
              i += 2;
              col += 2;
            }
          } else {
            diagnostics.push({
              level: "error",
              code: "E_BAD_ESCAPE",
              message: `unknown escape sequence '\\${esc}'`,
              span: makeSpan(i, i + 2, line, col),
            });
            val += esc;
            i += 2;
            col += 2;
          }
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
      const sp = makeSpan(start16, i, startLine, startCol);
      if (!closed) {
        diagnostics.push({
          level: "error",
          code: "E_LEX_STRING",
          message: "unterminated string literal",
          span: sp,
        });
      }
      tokens.push({
        kind: "STR",
        value: val,
        morph: {
          canonical_keyword: "Literal",
          atr_class: null,
          tone_metadata: null,
          ownership_marker: null,
          effect_marker: null,
          lexeme: src.slice(start16, i),
          normalized_lexeme: val,
          source_span: sp,
        },
      });
      continue;
    }

    // Numbers (supports underscores like 1_000)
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
      tokens.push({
        kind: isFloat ? "FLOAT" : "INT",
        value: lex.replace(/_/g, ""),
        morph: {
          canonical_keyword: "Literal",
          atr_class: null,
          tone_metadata: null,
          ownership_marker: null,
          effect_marker: null,
          lexeme: lex,
          normalized_lexeme: lex.replace(/_/g, ""),
          source_span: makeSpan(start16, i, startLine, startCol),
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
          canonical_keyword: "Operator",
          atr_class: null,
          tone_metadata: null,
          ownership_marker: "Owned",
          effect_marker: null,
          lexeme: "^",
          normalized_lexeme: "^",
          source_span: makeSpan(start16, i, startLine, startCol),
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
          canonical_keyword: "Operator",
          atr_class: null,
          tone_metadata: null,
          ownership_marker: marker,
          effect_marker: null,
          lexeme: lex,
          normalized_lexeme: lex,
          source_span: makeSpan(start16, i, startLine, startCol),
        },
      });
      continue;
    }

    // Effect declaration: !{...}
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
        if (c2 === "\n") {
          line += 1;
          col = 1;
          break;
        }
        body += c2;
      }
      const sp = makeSpan(start16, i, startLine, startCol);
      if (!closed) {
        diagnostics.push({
          level: "error",
          code: "E_LEX_EFFECT",
          message: "unterminated effect annotation '!{...}'",
          span: sp,
        });
      }
      const effects: EffectKind[] = [];
      for (const part of body.split(",").map((s) => s.trim()).filter(Boolean)) {
        if (FORBIDDEN_ENGLISH_EFFECTS[part]) {
          diagnostics.push({
            level: "error",
            code: "E_PURE_DHOLUO",
            message: `English effect '${part}' is strictly forbidden in Abuya. Use authentic Dholuo effect '!{${FORBIDDEN_ENGLISH_EFFECTS[part]}}' instead.`,
            hint: `Valid Dholuo effects: ler, lok, nyis, mbui, piny, sawa, keth, neno, sim, kanyo, rieko`,
            span: sp,
          });
        } else if (VALID_EFFECTS.has(part as EffectKind)) {
          effects.push(part as EffectKind);
        } else {
          diagnostics.push({
            level: "error",
            code: "E_UNKNOWN_EFFECT",
            message: `unknown effect '${part}' in !{...}`,
            hint: "Valid Dholuo effects: ler, lok, nyis, mbui, piny, sawa, keth, neno, sim, kanyo, rieko",
            span: sp,
          });
        }
      }
      const lex = src.slice(start16, i);
      tokens.push({
        kind: "EFFECT",
        value: lex,
        morph: {
          canonical_keyword: "Operator",
          atr_class: null,
          tone_metadata: null,
          ownership_marker: null,
          effect_marker: effects,
          lexeme: lex,
          normalized_lexeme: lex,
          source_span: sp,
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
            canonical_keyword: "Punctuation",
            atr_class: null,
            tone_metadata: null,
            ownership_marker: null,
            effect_marker: null,
            lexeme: "_",
            normalized_lexeme: "_",
            source_span: makeSpan(start16, i, startLine, startCol),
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

      const sp = makeSpan(start16, i, startLine, startCol);
      const atrClass = detectAtrClass(nfc);
      const toneMeta = detectToneMetadata(nfc);

      if (FORBIDDEN_ENGLISH_KEYWORDS[nfc]) {
        diagnostics.push({
          level: "error",
          code: "E_PURE_DHOLUO",
          message: `English vocabulary '${fullRaw}' is strictly forbidden in Abuya. Use authentic Dholuo vocabulary '${FORBIDDEN_ENGLISH_KEYWORDS[nfc]}' instead.`,
          span: sp,
        });
        continue;
      }

      const canonicalKw = nfc === "ma adiera" ? "MaAdiera" : CANONICAL_KEYWORDS[nfc];

      if (canonicalKw === "Adiera" || canonicalKw === "MaAdiera" || canonicalKw === "Miriambo" || canonicalKw === "Adier") {
        tokens.push({
          kind: "BOOL",
          value: canonicalKw,
          morph: {
            canonical_keyword: canonicalKw,
            atr_class: atrClass,
            tone_metadata: toneMeta,
            ownership_marker: null,
            effect_marker: null,
            lexeme: fullRaw,
            normalized_lexeme: nfc,
            source_span: sp,
          },
        });
      } else if (canonicalKw) {
        tokens.push({
          kind: "KW",
          value: canonicalKw,
          morph: {
            canonical_keyword: canonicalKw,
            atr_class: atrClass,
            tone_metadata: toneMeta,
            ownership_marker: null,
            effect_marker: null,
            lexeme: fullRaw,
            normalized_lexeme: nfc,
            source_span: sp,
          },
        });
      } else {
        tokens.push({
          kind: "IDENT",
          value: nfc,
          morph: {
            canonical_keyword: `Identifier(${nfc})`,
            atr_class: atrClass,
            tone_metadata: toneMeta,
            ownership_marker: null,
            effect_marker: null,
            lexeme: fullRaw,
            normalized_lexeme: nfc,
            source_span: sp,
          },
        });
      }
      continue;
    }

    // Two-char & single-char operators/punctuation
    const two = src.slice(i, i + 2);
    const twoOps = new Set(["|>", "->", "=>", "==", "!=", "<=", ">=", "+=", "-=", "*=", "/="]);
    if (twoOps.has(two)) {
      i += 2;
      col += 2;
      tokens.push({
        kind: "OP",
        value: two,
        morph: {
          canonical_keyword: "Operator",
          atr_class: null,
          tone_metadata: null,
          ownership_marker: null,
          effect_marker: null,
          lexeme: two,
          normalized_lexeme: two,
          source_span: makeSpan(start16, i, startLine, startCol),
        },
      });
      continue;
    }

    if ("=<>+-*/%:;,.|(){}[]@".includes(ch)) {
      i += 1;
      col += 1;
      tokens.push({
        kind: ":;,.(){}".includes(ch) ? "PUNCT" : "OP",
        value: ch,
        morph: {
          canonical_keyword: ":;,.(){}".includes(ch) ? "Punctuation" : "Operator",
          atr_class: null,
          tone_metadata: null,
          ownership_marker: null,
          effect_marker: null,
          lexeme: ch,
          normalized_lexeme: ch,
          source_span: makeSpan(start16, i, startLine, startCol),
        },
      });
      continue;
    }

    i += 1;
    col += 1;
    diagnostics.push({
      level: "error",
      code: "E_LEX_CHAR",
      message: `unexpected character '${ch}'`,
      span: makeSpan(start16, i, startLine, startCol),
    });
  }

  tokens.push({
    kind: "EOF",
    value: "",
    morph: {
      canonical_keyword: "Eof",
      atr_class: null,
      tone_metadata: null,
      ownership_marker: null,
      effect_marker: null,
      lexeme: "",
      normalized_lexeme: "",
      source_span: {
        byte_start: byteOffset,
        byte_end: byteOffset,
        scalar_start: scalarOffset,
        scalar_end: scalarOffset,
        grapheme_start: totalGraphemes,
        grapheme_end: totalGraphemes,
        line,
        col,
      },
    },
  });

  return { tokens, diagnostics };
}

interface BindingState {
  typeName: string;
  immutable: boolean;
  ownership: "Owned" | "Moved" | "SharedBorrowed" | "ExclusiveBorrowed";
  movedLine?: number;
  sharedCount: number;
  scopeDepth: number;
}

interface BorrowRecord {
  targetName: string;
  mode: "SharedBorrow" | "ExclusiveBorrow";
  scopeDepth: number;
}

export function analyzePhase1Source(src: string): Phase1AnalysisResult {
  const { tokens, diagnostics } = lexPhase1(src);

  const ownershipMarkers = { owned: 0, sharedBorrow: 0, exclusiveBorrow: 0 };
  const effectSet = new Set<EffectKind>();
  let atrAllomorphsDetected = 0;
  let toneMetadataTokens = 0;
  const adtVariants = new Map<string, string[]>([
    ["Duoko", ["Yie", "Ketho"]],
    ["Yiero", ["Nitie", "Onge"]],
  ]);
  const adtDeclarations: string[] = [];
  let exhaustivenessChecks = 0;

  for (const t of tokens) {
    if (t.morph.ownership_marker === "Owned") ownershipMarkers.owned += 1;
    if (t.morph.ownership_marker === "SharedBorrow") ownershipMarkers.sharedBorrow += 1;
    if (t.morph.ownership_marker === "ExclusiveBorrow") ownershipMarkers.exclusiveBorrow += 1;
    if (t.morph.effect_marker) {
      for (const e of t.morph.effect_marker) effectSet.add(e);
    }
    if (t.morph.atr_class) atrAllomorphsDetected += 1;
    if (t.morph.tone_metadata) toneMetadataTokens += 1;
  }

  const scopes: Array<Map<string, BindingState>> = [new Map()];
  const fnEffects = new Map<string, EffectKind[]>();
  const activeEffectStack: EffectSet[] = [new Set<EffectKind>(["ler", "lok", "nyis"])];
  const activeBorrows: BorrowRecord[] = [];

  const lookup = (name: string): BindingState | undefined => {
    for (let s = scopes.length - 1; s >= 0; s--) {
      const hit = scopes[s].get(name);
      if (hit) return hit;
    }
    return undefined;
  };

  const releaseBorrowsAtDepth = (depth: number) => {
    for (let b = activeBorrows.length - 1; b >= 0; b--) {
      if (activeBorrows[b].scopeDepth >= depth) {
        const rec = activeBorrows.splice(b, 1)[0];
        const info = lookup(rec.targetName);
        if (info) {
          if (rec.mode === "SharedBorrow") {
            info.sharedCount = Math.max(0, info.sharedCount - 1);
          }
          const stillExclusive = activeBorrows.some(
            (x) => x.targetName === rec.targetName && x.mode === "ExclusiveBorrow",
          );
          if (stillExclusive) {
            info.ownership = "ExclusiveBorrowed";
          } else if (info.sharedCount > 0) {
            info.ownership = "SharedBorrowed";
          } else if (info.ownership !== "Moved") {
            info.ownership = "Owned";
          }
        }
      }
    }
  };

  let idx = 0;
  const peek = (k = 0): InternalToken => tokens[Math.min(idx + k, tokens.length - 1)];

  const skipGenericArgs = () => {
    if (peek().value !== "<") return;
    let depth = 1;
    idx += 1;
    while (depth > 0 && peek().kind !== "EOF") {
      if (peek().value === "<") depth += 1;
      else if (peek().value === ">") depth -= 1;
      idx += 1;
    }
  };

  while (peek().kind !== "EOF") {
    const t = peek();

    // Parse ADT: type Name<...> = V1 | V2;
    if (t.kind === "KW" && t.value === "Type") {
      idx += 1;
      const typeNameTok = peek();
      if (typeNameTok.kind === "IDENT") {
        const typeName = typeNameTok.value;
        adtDeclarations.push(typeName);
        idx += 1;
        while (peek().kind !== "EOF" && peek().value !== "=" && peek().value !== ";") idx += 1;
        if (peek().value === "=") idx += 1;
        const variants: string[] = [];
        while (peek().kind !== "EOF" && peek().value !== ";" && peek().kind !== "KW") {
          const vt = peek();
          if (vt.kind === "IDENT" || vt.value === "Yie" || vt.value === "Ketho") {
            variants.push(vt.morph.normalized_lexeme);
            idx += 1;
            if (peek().value === "(") {
              let depth = 1;
              idx += 1;
              while (depth > 0 && peek().kind !== "EOF") {
                if (peek().value === "(") depth += 1;
                else if (peek().value === ")") depth -= 1;
                idx += 1;
              }
            }
          } else {
            idx += 1;
          }
          if (peek().value === "|") {
            idx += 1;
          } else if (peek().value === ";") {
            idx += 1;
            break;
          } else if (peek().kind === "KW") {
            break;
          }
        }
        if (variants.length > 0) adtVariants.set(typeName, variants);
        continue;
      }
    }

    // Track function declarations & effect annotations (.aby function/miyo and .abu tich)
    if (t.kind === "KW" && (t.value === "Function" || t.value === "Miyo" || t.value === "Tich")) {
      const isAbuTich = t.value === "Tich";
      idx += 1;
      const fnName = peek().kind === "IDENT" ? peek().value : "";
      if (fnName) idx += 1;
      skipGenericArgs();
      if (peek().value === "[") {
        let b = 1;
        idx += 1;
        while (b > 0 && peek().kind !== "EOF") {
          if (peek().value === "[") b += 1;
          else if (peek().value === "]") b -= 1;
          idx += 1;
        }
      }

      const fnParams: Array<{ name: string; ownership: OwnershipMarker | null; typeName: string }> = [];
      if (peek().value === "(") {
        let parenDepth = 1;
        idx += 1;
        while (parenDepth > 0 && peek().kind !== "EOF") {
          if (peek().value === "(") parenDepth += 1;
          else if (peek().value === ")") {
            parenDepth -= 1;
            idx += 1;
            break;
          } else {
            let pOwn: OwnershipMarker | null = null;
            if (peek().kind === "OWN") {
              pOwn = peek().morph.ownership_marker;
              idx += 1;
            }
            if (peek().kind === "IDENT") {
              const pName = peek().value;
              idx += 1;
              let pType = "Unknown";
              if (peek().value === ":") {
                idx += 1;
                if (peek().kind === "IDENT") {
                  pType = peek().value;
                  idx += 1;
                  skipGenericArgs();
                }
              }
              fnParams.push({ name: pName, ownership: pOwn, typeName: pType });
              continue;
            }
          }
          idx += 1;
        }
      }

      // Advance only through signature return type (`-> Type<...>`) or `.abu` `:` header, never past `;` or `{`
      while (
        peek().kind !== "EOF" &&
        peek().value !== "{" &&
        peek().value !== ";" &&
        peek().kind !== "EFFECT" &&
        !(isAbuTich && peek().value === ":")
      ) {
        idx += 1;
      }

      let declaredEffects: EffectKind[] = isAbuTich ? ["ler", "lok", "nyis"] : ["ler"];
      if (peek().kind === "EFFECT" && peek().morph.effect_marker) {
        declaredEffects = peek().morph.effect_marker!;
        idx += 1;
      }
      if (fnName) fnEffects.set(fnName, declaredEffects);

      if (peek().value === "{") {
        activeEffectStack.push(new Set<EffectKind>(declaredEffects));
        scopes.push(new Map());
        const top = scopes[scopes.length - 1];
        for (const p of fnParams) {
          top.set(p.name, {
            typeName: p.typeName,
            immutable: false,
            ownership:
              p.ownership === "SharedBorrow"
                ? "SharedBorrowed"
                : p.ownership === "ExclusiveBorrow"
                  ? "ExclusiveBorrowed"
                  : "Owned",
            sharedCount: p.ownership === "SharedBorrow" ? 1 : 0,
            scopeDepth: scopes.length - 1,
          });
        }
        idx += 1;
        continue;
      }

      if (isAbuTich && peek().value === ":") {
        const top = scopes[scopes.length - 1];
        for (const p of fnParams) {
          if (!top.has(p.name)) {
            top.set(p.name, {
              typeName: p.typeName,
              immutable: false,
              ownership: "Owned",
              sharedCount: 0,
              scopeDepth: scopes.length - 1,
            });
          }
        }
        idx += 1;
      }
      continue;
    }

    if (t.value === "{") {
      scopes.push(new Map());
      activeEffectStack.push(new Set<EffectKind>(activeEffectStack[activeEffectStack.length - 1]));
      idx += 1;
      continue;
    }

    if (t.value === "}") {
      const closingDepth = scopes.length - 1;
      releaseBorrowsAtDepth(closingDepth);
      if (scopes.length > 1) {
        scopes.pop();
      }
      if (activeEffectStack.length > 1) {
        activeEffectStack.pop();
      }
      idx += 1;
      continue;
    }

    // Binding: chwech [^|&|&!] ident [: Type<...>] = expr;  OR  .abu ket/chik ident [: Type] = expr
    if (t.kind === "KW" && (t.value === "Chwech" || t.value === "Ket" || t.value === "Chik")) {
      const isConst = t.value === "Chik";
      idx += 1;
      if (peek().kind === "OWN") idx += 1;
      const nameTok = peek();
      if (nameTok.kind === "IDENT") {
        const varName = nameTok.value;
        idx += 1;
        let typeName = "Unknown";
        if (peek().value === ":") {
          idx += 1;
          if (peek().kind === "IDENT") {
            typeName = peek().value;
            idx += 1;
            skipGenericArgs();
          }
        }
        if (peek().value === "=") {
          idx += 1;
          if (peek().kind === "KW" && (peek().value === "Yie" || peek().value === "Ketho")) {
            typeName = "Duoko";
          } else if (peek().kind === "KW" && (peek().value === "Nitie" || peek().value === "Onge")) {
            typeName = "Yiero";
          }
        }
        const top = scopes[scopes.length - 1];
        if (t.value === "Chwech" && top.has(varName)) {
          diagnostics.push({
            level: "error",
            code: "E_REDECL",
            message: `'${varName}' is already declared in this scope`,
            span: nameTok.morph.source_span,
          });
        } else {
          top.set(varName, {
            typeName,
            immutable: isConst,
            ownership: "Owned",
            sharedCount: 0,
            scopeDepth: scopes.length - 1,
          });
        }
        continue;
      }
    }

    // Return dangling reference check: dwoko &x / dwoko &!x;
    if (t.kind === "KW" && t.value === "Dwoko") {
      idx += 1;
      if (peek().kind === "OWN" && peek().morph.ownership_marker !== "Owned" && peek(1).kind === "IDENT") {
        const target = peek(1);
        const info = lookup(target.value);
        if (info && info.scopeDepth > 0) {
          diagnostics.push({
            level: "error",
            code: "E_DANGLING_REF",
            message: `cannot return borrow of local binding '${target.value}' that outlives its owner`,
            hint: "Transfer ownership with '^' or return a value instead of a local borrow.",
            span: peek().morph.source_span,
          });
        }
      }
      continue;
    }

    // Pattern match exhaustiveness check: nyiso subject { pat => expr, ... }
    if (t.kind === "KW" && t.value === "Nyiso") {
      const matchSpan = t.morph.source_span;
      idx += 1;
      const subjTok = peek();
      const subjName = subjTok.kind === "IDENT" ? subjTok.value : "";
      const subjType = subjName ? lookup(subjName)?.typeName : undefined;
      while (peek().kind !== "EOF" && peek().value !== "{" && peek().value !== ":") idx += 1;
      if (peek().value === "{") {
        let j = idx + 1;
        let depth = 1;
        let isMatch = false;
        while (j < tokens.length && depth > 0) {
          if (tokens[j].value === "{") depth += 1;
          else if (tokens[j].value === "}") depth -= 1;
          else if (depth === 1 && tokens[j].value === "=>") {
            isMatch = true;
            break;
          } else if (depth === 1 && tokens[j].value === ";") {
            break;
          }
          j += 1;
        }
        if (isMatch && subjType && adtVariants.has(subjType)) {
          exhaustivenessChecks += 1;
          const covered = new Set<string>();
          let hasWildcard = false;
          let k = idx + 1;
          let d = 1;
          let atArmStart = true;
          while (k < tokens.length && d > 0) {
            const tk = tokens[k];
            if (tk.value === "{") d += 1;
            else if (tk.value === "}") {
              d -= 1;
              break;
            } else if (d === 1 && atArmStart) {
              if (tk.kind === "UNDERSCORE") hasWildcard = true;
              else if (
                tk.kind === "IDENT" ||
                tk.value === "Yie" ||
                tk.value === "Ketho" ||
                tk.value === "Nitie" ||
                tk.value === "Onge"
              ) {
                covered.add(tk.morph.normalized_lexeme);
              }
              atArmStart = false;
            } else if (d === 1 && tk.value === ",") {
              atArmStart = true;
            }
            k += 1;
          }
          if (!hasWildcard) {
            const expected = adtVariants.get(subjType) ?? [];
            const missing = expected.filter((v) => !covered.has(v));
            if (missing.length > 0) {
              diagnostics.push({
                level: "error",
                code: "E_NON_EXHAUSTIVE",
                message: `non-exhaustive 'nyiso' match on ${subjType}; missing variants: ${missing.join(", ")}`,
                hint: `Add arms for ${missing.join(", ")} or a wildcard '_' arm.`,
                span: matchSpan,
              });
            }
          }
        }
      }
      continue;
    }

    // Explicit morphological operators: ^ident, &ident, &!ident
    if (t.kind === "OWN" && peek(1).kind === "IDENT") {
      const marker = t.morph.ownership_marker!;
      const target = peek(1);
      const info = lookup(target.value);
      const curDepth = scopes.length - 1;
      if (info) {
        if (marker === "Owned") {
          if (info.ownership === "Moved") {
            diagnostics.push({
              level: "error",
              code: "E_DOUBLE_MOVE",
              message: `cannot move '${target.value}' twice (already moved at line ${info.movedLine})`,
              span: t.morph.source_span,
            });
          } else if (info.ownership === "SharedBorrowed" || info.ownership === "ExclusiveBorrowed") {
            diagnostics.push({
              level: "error",
              code: "E_MOVE_WHILE_BORROWED",
              message: `cannot move '${target.value}' while it is borrowed`,
              span: t.morph.source_span,
            });
          } else if (!COPY_TYPES.has(info.typeName)) {
            info.ownership = "Moved";
            info.movedLine = t.morph.source_span.line;
          }
        } else if (marker === "SharedBorrow") {
          if (info.ownership === "Moved") {
            diagnostics.push({
              level: "error",
              code: "E_BORROW_MOVED",
              message: `cannot borrow moved value '${target.value}' (moved at line ${info.movedLine})`,
              span: t.morph.source_span,
            });
          } else if (info.ownership === "ExclusiveBorrowed") {
            diagnostics.push({
              level: "error",
              code: "E_CONFLICT_BORROW",
              message: `cannot take shared borrow &${target.value} while exclusive borrow &!${target.value} is active`,
              span: t.morph.source_span,
            });
          } else {
            info.ownership = "SharedBorrowed";
            info.sharedCount += 1;
            activeBorrows.push({ targetName: target.value, mode: "SharedBorrow", scopeDepth: curDepth });
          }
        } else if (marker === "ExclusiveBorrow") {
          if (info.ownership === "Moved") {
            diagnostics.push({
              level: "error",
              code: "E_BORROW_MOVED",
              message: `cannot take exclusive borrow of moved value '${target.value}' (moved at line ${info.movedLine})`,
              span: t.morph.source_span,
            });
          } else if (info.ownership === "SharedBorrowed") {
            diagnostics.push({
              level: "error",
              code: "E_CONFLICT_BORROW",
              message: `cannot take exclusive borrow &!${target.value} while shared borrow &${target.value} is active`,
              span: t.morph.source_span,
            });
          } else if (info.ownership === "ExclusiveBorrowed") {
            diagnostics.push({
              level: "error",
              code: "E_DOUBLE_EXCL_BORROW",
              message: `cannot take multiple concurrent exclusive borrows &!${target.value}`,
              span: t.morph.source_span,
            });
          } else {
            info.ownership = "ExclusiveBorrowed";
            activeBorrows.push({ targetName: target.value, mode: "ExclusiveBorrow", scopeDepth: curDepth });
          }
        }
      }
      idx += 2;
      continue;
    }

    // Mutation & effect checks on assignment or calls
    if (t.kind === "IDENT" && ["=", "+=", "-=", "*=", "/="].includes(peek(1).value)) {
      const info = lookup(t.value);
      const curEff = activeEffectStack[activeEffectStack.length - 1] ?? new Set<EffectKind>(["ler"]);
      if (info?.immutable) {
        diagnostics.push({
          level: "error",
          code: "E_MUT_CONST",
          message: `cannot reassign immutable constant '${t.value}'`,
          span: t.morph.source_span,
        });
      }
      if (!curEff.has("lok")) {
        diagnostics.push({
          level: "error",
          code: curEff.has("ler") ? "E_EFFECT_PURE" : "E_EFFECT_MUT",
          message: `mutation of '${t.value}' requires !{lok} effect in !{${Array.from(curEff).join(", ")}} scope`,
          span: t.morph.source_span,
        });
      }
      if (info?.ownership === "Moved") {
        diagnostics.push({
          level: "error",
          code: "E_USE_AFTER_MOVE",
          message: `cannot assign to moved value '${t.value}' (moved at line ${info.movedLine})`,
          span: t.morph.source_span,
        });
      } else if (info?.ownership === "SharedBorrowed") {
        diagnostics.push({
          level: "error",
          code: "E_MUT_THROUGH_SHARED",
          message: `cannot mutate '${t.value}' through a shared borrow (&)`,
          span: t.morph.source_span,
        });
      }
      idx += 2;
      continue;
    }

    if (t.kind === "IDENT" && peek(1).value === "(") {
      const calleeEff = fnEffects.get(t.value);
      const curEff = activeEffectStack[activeEffectStack.length - 1] ?? new Set<EffectKind>(["ler"]);
      if (calleeEff) {
        for (const e of calleeEff) {
          if (e !== "ler" && !curEff.has(e)) {
            diagnostics.push({
              level: "error",
              code: "E_EFFECT_CALL",
              message: `!{${Array.from(curEff).join(", ")}} context cannot call '${t.value}' requiring !{${e}}`,
              span: t.morph.source_span,
            });
          }
        }
      }
      idx += 1;
      continue;
    }

    if (t.kind === "IDENT") {
      const info = lookup(t.value);
      if (info?.ownership === "Moved") {
        diagnostics.push({
          level: "error",
          code: "E_USE_AFTER_MOVE",
          message: `use of moved value '${t.value}' (previously moved at line ${info.movedLine})`,
          span: t.morph.source_span,
        });
      }
    }

    idx += 1;
  }

  return {
    ok: diagnostics.every((d) => d.level !== "error"),
    specVersion: "0.2.0",
    tokens: tokens.filter((t) => t.kind !== "EOF").map((t) => t.morph),
    diagnostics,
    summary: {
      tokenCount: tokens.length - 1,
      ownershipMarkers,
      effectAnnotations: Array.from(effectSet),
      atrAllomorphsDetected,
      toneMetadataTokens,
      adtDeclarations,
      exhaustivenessChecks,
    },
  };
}
