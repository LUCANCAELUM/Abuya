# ABUYA — Phase 2: Lexical Analysis, UTF-8 / NFC Normalization & Source Mapping

**Specification Version:** `0.1.0`  
**Phase:** `PHASE 2 · COMPLETE`  
**Module(s):** `src/abuya/lang/lexer.ts`, `src/TerminologyRegistry.ts`, `src/abuya/TerminologyRegistry.ts`  

---

## 1. Objectives & Architectural Guarantees

Phase 2 establishes a single deterministic lexical frontend for `.aby` source files.

1. **Strict UTF-8 Validation:** Reject malformed byte sequences via fatal UTF-8 decoding (`E_INVALID_UTF8`) before scanning.
2. **NFC Identifier Canonicalization:** Every identifier and keyword is normalized to Unicode NFC before comparison and symbol lookup.
3. **Literal Byte Preservation:** String literal payloads (`"..."`) are never silently altered by Unicode normalization.
4. **Triple-Unit Source Spans:** Every token records byte offsets, Unicode scalar offsets, grapheme cluster offsets, and 1-based `(line, col)` coordinates.
5. **Linguistic Separation:** ATR vowel harmony (`Positive`/`Negative`) and lexical tone (`High`/`Low`/`Contour`) are recorded as `MorphologicalToken` metadata and never alter mutability or ownership.

---

## 2. Token Categories & Morphological Record

| Token Kind | Examples | Canonical Mapping |
| --- | --- | --- |
| `KW` | `chwech`, `chwêch`, `chwɛch`, `nyiso`, `dwoko`, `miyo`, `Yie`, `Ketho` | Resolved via NFC + ATR allomorph map (`Chwech`, `Nyiso`, `Dwoko`, `Miyo`, `Yie`, `Ketho`) |
| `BOOL` | `adiera`, `ma adiera`, `miriambo` | `Adiera`, `MaAdiera`, `Miriambo` (`provisional` status) |
| `OWN` | `^`, `&`, `&!` | `Owned`, `SharedBorrow`, `ExclusiveBorrow` (`formal_convention`) |
| `EFFECT` | `!{pure}`, `!{mut, io}`, `!{net, sys, clock, unsafe}` | Validated `EffectKind[]` set (`E_UNKNOWN_EFFECT` on invalid tag) |
| `IDENT` | `kwan_duto`, `café` | Unicode letter/underscore start, NFC-normalized |
| `INT` / `FLOAT` | `42`, `1_000`, `3.14` | Signed 64-bit decimal literal (`bigint`) or IEEE-754 float |
| `STR` | `"ber\n"` | UTF-8 string literal (`\n`, `\t`, `\"`, `\\`, `\u{...}`) |
| `OP` / `PUNCT` | `\|>`, `->`, `=>`, `==`, `!=`, `<=`, `>=`, `+=`, `=`, `(`, `)`, `{`, `}`, `[`, `]`, `:`, `;`, `,`, `.` | Operator / punctuation token |

### SourceSpan Structure

```ts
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
```

---

## 3. Lexer Error Codes & Invariants

| Error Code | Condition | Recovery |
| --- | --- | --- |
| `E_INVALID_UTF8` | Malformed UTF-8 byte sequence on input buffer | Abort tokenization with byte offset |
| `E_UNTERM_STR` | Unterminated string literal before EOF | Emit diagnostic at opening quote span |
| `E_BAD_ESCAPE` | Unknown escape sequence or out-of-range `\u{...}` | Record error and continue scanning |
| `E_UNKNOWN_EFFECT` | Unknown tag inside `!{...}` effect annotation | Record error and preserve valid tags |
| `E_LEX_CHAR` | Unexpected source character outside comments/strings | Advance one scalar and continue |

---

## 4. Verification Criteria

- Two identifiers differing only in NFC vs NFD decomposition resolve identically.
- `"keep_e\u0301"` preserves exact codepoints inside string literals while surrounding identifiers normalize to NFC.
- `chwêch` (`+ATR`) and `chwɛch` (`-ATR`) both produce `canonicalKeyword: "Chwech"` while retaining distinct `atrClass` metadata (`"Positive"` vs `"Negative"`).
- Multi-word boolean literal `"ma adiera"` lexes atomically as `BOOL("MaAdiera")` when followed by non-identifier boundaries.
