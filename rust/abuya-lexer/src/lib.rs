use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

/// Legacy span preserved for existing workspace crates.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Span {
    pub start: usize,
    pub end: usize,
    pub line: usize,
    pub col: usize,
}

/// Phase 1 authoritative span distinguishing UTF-8 byte offsets,
/// Unicode scalar positions, and grapheme positions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SourceSpan {
    pub byte_start: usize,
    pub byte_end: usize,
    pub scalar_start: usize,
    pub scalar_end: usize,
    pub grapheme_start: usize,
    pub grapheme_end: usize,
    pub line: usize,
    pub col: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AtrClass {
    Positive,
    Negative,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OwnershipMarker {
    Owned,           // ^value
    SharedBorrow,    // &value
    ExclusiveBorrow, // &!value
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum EffectKind {
    Pure,
    Mut,
    Io,
    Net,
    Sys,
    Clock,
    Unsafe,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EffectMarker {
    pub effects: Vec<EffectKind>,
}

/// Optional pronunciation/linguistic metadata only.
/// Phase 1 specification: tone must NEVER affect parsing or mutability.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum TonePattern {
    High,
    Low,
    Contour,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Keyword {
    // Proposed native constructs (validation: Pending)
    Chwech,   // binding / declaration
    Nyiso,    // conditional / pattern selection
    Dwoko,    // return
    Miyo,     // coroutine / actor operation
    Yie,      // successful Result constructor
    Ketho,    // error Result constructor
    // Provisional / grammar placeholders
    Adiera,   // boolean true (provisional)
    MaAdiera, // boolean compound (provisional)
    Import,
    As,
    Function,
    Type,
    Else,
    While,
    For,
    In,
    Repeat,
    Times,
    Yield,
    If,
    And,
    Or,
    Not,
    // Non-keyword token carrier
    Identifier(String),
    Literal,
    Operator,
    Punctuation,
    Eof,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MorphologicalToken {
    pub canonical_keyword: Keyword,
    pub atr_class: Option<AtrClass>,
    pub tone_metadata: Option<TonePattern>,
    pub ownership_marker: Option<OwnershipMarker>,
    pub effect_marker: Option<EffectMarker>,
    pub lexeme: String,
    pub normalized_lexeme: String,
    pub source_span: SourceSpan,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Phase1TokenKind {
    Keyword(Keyword),
    Ident(String),
    IntLit(i64),
    FloatLit(f64),
    StrLit(String),
    BoolLit(bool),
    Ownership(OwnershipMarker),
    Effect(EffectMarker),
    // Operators & punctuation
    Assign,
    PlusAssign,
    MinusAssign,
    StarAssign,
    SlashAssign,
    PipeOp,
    Arrow,
    FatArrow,
    Eq,
    NotEq,
    Lt,
    Gt,
    Leq,
    Geq,
    Plus,
    Minus,
    Star,
    Slash,
    Percent,
    Colon,
    Semi,
    Comma,
    Dot,
    Pipe,
    Underscore,
    LParen,
    RParen,
    LBrace,
    RBrace,
    LBrack,
    RBrack,
    Eof,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Phase1Token {
    pub kind: Phase1TokenKind,
    pub morph: MorphologicalToken,
}

/// Validates UTF-8 bytes and rejects malformed Unicode (Section 3.1).
pub fn validate_utf8(bytes: &[u8]) -> Result<&str, String> {
    std::str::from_utf8(bytes).map_err(|e| format!("malformed UTF-8 at byte {}: {}", e.valid_up_to(), e))
}

fn is_combining_mark(c: char) -> bool {
    let u = c as u32;
    (0x0300..=0x036F).contains(&u)
        || (0x1AB0..=0x1AFF).contains(&u)
        || (0x1DC0..=0x1DFF).contains(&u)
        || (0x20D0..=0x20FF).contains(&u)
        || (0xFE20..=0xFE2F).contains(&u)
}

fn detect_atr_class(word: &str) -> Option<AtrClass> {
    let nfd: String = word.nfd().collect();
    let has_pos = nfd.contains('\u{0302}') || nfd.contains('\u{0304}');
    let has_neg = nfd.contains('\u{0308}')
        || nfd.contains('\u{025B}')
        || nfd.contains('\u{0254}')
        || nfd.contains('\u{0269}')
        || nfd.contains('\u{028B}');
    match (has_pos, has_neg) {
        (true, false) => Some(AtrClass::Positive),
        (false, true) => Some(AtrClass::Negative),
        _ => None,
    }
}

fn detect_tone_metadata(word: &str) -> Option<TonePattern> {
    let nfd: String = word.nfd().collect();
    let has_high = nfd.contains('\u{0301}');
    let has_low = nfd.contains('\u{0300}');
    match (has_high, has_low) {
        (true, true) => Some(TonePattern::Contour),
        (true, false) => Some(TonePattern::High),
        (false, true) => Some(TonePattern::Low),
        (false, false) => None,
    }
}

/// Strip optional tone/ATR diacritics only when resolving canonical keyword allomorphs,
/// so both ATR-positive and ATR-negative keyword allomorphs map to the exact same Keyword.
fn canonical_keyword_for_ident(nfc_ident: &str) -> Option<Keyword> {
    match nfc_ident {
        "chwech" | "chwêch" | "chwɛch" => Some(Keyword::Chwech),
        "nyiso" | "nyîso" | "nyïso" => Some(Keyword::Nyiso),
        "dwoko" | "dwôko" | "dwɔkɔ" => Some(Keyword::Dwoko),
        "miyo" | "mîyo" | "mïyo" => Some(Keyword::Miyo),
        "Yie" => Some(Keyword::Yie),
        "Ketho" => Some(Keyword::Ketho),
        "adiera" => Some(Keyword::Adiera),
        "import" => Some(Keyword::Import),
        "as" => Some(Keyword::As),
        "function" => Some(Keyword::Function),
        "type" => Some(Keyword::Type),
        "else" => Some(Keyword::Else),
        "while" => Some(Keyword::While),
        "for" => Some(Keyword::For),
        "in" => Some(Keyword::In),
        "repeat" => Some(Keyword::Repeat),
        "times" => Some(Keyword::Times),
        "yield" => Some(Keyword::Yield),
        "if" => Some(Keyword::If),
        "and" => Some(Keyword::And),
        "or" => Some(Keyword::Or),
        "not" => Some(Keyword::Not),
        _ => None,
    }
}

struct PositionIndex {
    byte_to_scalar: Vec<usize>,
    byte_to_grapheme: Vec<usize>,
    total_scalars: usize,
    total_graphemes: usize,
}

impl PositionIndex {
    fn build(src: &str) -> Self {
        let len = src.len();
        let mut byte_to_scalar = vec![0usize; len + 1];
        let mut byte_to_grapheme = vec![0usize; len + 1];
        let mut scalars = 0usize;
        let mut graphemes = 0usize;
        let mut prev_was_zwj = false;
        for (byte_idx, ch) in src.char_indices() {
            let is_ext = is_combining_mark(ch) || ch == '\u{200D}' || prev_was_zwj;
            if !is_ext {
                graphemes += 1;
            }
            for b in byte_idx..(byte_idx + ch.len_utf8()) {
                byte_to_scalar[b] = scalars;
                byte_to_grapheme[b] = graphemes.saturating_sub(1);
            }
            scalars += 1;
            prev_was_zwj = ch == '\u{200D}';
        }
        byte_to_scalar[len] = scalars;
        byte_to_grapheme[len] = graphemes;
        Self {
            byte_to_scalar,
            byte_to_grapheme,
            total_scalars: scalars,
            total_graphemes: graphemes,
        }
    }

    fn span(&self, byte_start: usize, byte_end: usize, line: usize, col: usize) -> SourceSpan {
        let bs = byte_start.min(self.byte_to_scalar.len() - 1);
        let be = byte_end.min(self.byte_to_scalar.len() - 1);
        SourceSpan {
            byte_start,
            byte_end,
            scalar_start: self.byte_to_scalar[bs],
            scalar_end: self.byte_to_scalar[be],
            grapheme_start: self.byte_to_grapheme[bs],
            grapheme_end: self.byte_to_grapheme[be],
            line,
            col,
        }
    }
}

/// Phase 1 lexer: validates UTF-8, preserves original byte offsets, normalizes
/// identifiers to Unicode NFC without altering string literals, and emits
/// canonical MorphologicalToken records.
pub fn tokenize_phase1_bytes(bytes: &[u8]) -> Result<Vec<Phase1Token>, String> {
    let src = validate_utf8(bytes)?;
    tokenize_phase1(src)
}

pub fn tokenize_phase1(src: &str) -> Result<Vec<Phase1Token>, String> {
    let pos_idx = PositionIndex::build(src);
    let mut out = Vec::new();
    let bytes = src.as_bytes();
    let mut i = 0usize;
    let mut line = 1usize;
    let mut col = 1usize;

    let slice_char = |idx: usize| -> Option<(char, usize)> {
        if idx >= src.len() {
            return None;
        }
        let ch = src[idx..].chars().next()?;
        Some((ch, idx + ch.len_utf8()))
    };

    while let Some((ch, next_i)) = slice_char(i) {
        if ch == '\n' {
            i = next_i;
            line += 1;
            col = 1;
            continue;
        }
        if ch.is_whitespace() {
            i = next_i;
            col += 1;
            continue;
        }
        // Comments (# ... or // ...)
        if ch == '#' || (ch == '/' && bytes.get(next_i) == Some(&b'/')) {
            while let Some((c2, ni2)) = slice_char(i) {
                if c2 == '\n' {
                    break;
                }
                i = ni2;
            }
            continue;
        }

        let start_byte = i;
        let start_col = col;

        // String literal — preserve contents without NFC normalization alteration
        if ch == '"' {
            i = next_i;
            col += 1;
            let mut val = String::new();
            let mut closed = false;
            while let Some((c2, ni2)) = slice_char(i) {
                if c2 == '"' {
                    i = ni2;
                    col += 1;
                    closed = true;
                    break;
                }
                if c2 == '\\' {
                    i = ni2;
                    col += 1;
                    let (esc, ni3) = slice_char(i)
                        .ok_or_else(|| format!("unterminated escape at line {}, col {}", line, col))?;
                    match esc {
                        'n' => val.push('\n'),
                        't' => val.push('\t'),
                        'r' => val.push('\r'),
                        '"' => val.push('"'),
                        '\\' => val.push('\\'),
                        other => val.push(other),
                    }
                    i = ni3;
                    col += 1;
                } else {
                    if c2 == '\n' {
                        line += 1;
                        col = 1;
                    } else {
                        col += 1;
                    }
                    val.push(c2);
                    i = ni2;
                }
            }
            if !closed {
                return Err(format!("unterminated string literal at line {}, col {}", line, start_col));
            }
            let raw = src[start_byte..i].to_string();
            let span = pos_idx.span(start_byte, i, line, start_col);
            out.push(Phase1Token {
                kind: Phase1TokenKind::StrLit(val.clone()),
                morph: MorphologicalToken {
                    canonical_keyword: Keyword::Literal,
                    atr_class: None,
                    tone_metadata: None,
                    ownership_marker: None,
                    effect_marker: None,
                    lexeme: raw,
                    normalized_lexeme: val,
                    source_span: span,
                },
            });
            continue;
        }

        // Numbers
        if ch.is_ascii_digit() {
            let mut is_float = false;
            while let Some((c2, ni2)) = slice_char(i) {
                if c2.is_ascii_digit() {
                    i = ni2;
                    col += 1;
                } else if c2 == '.' && !is_float {
                    if let Some((c3, _)) = slice_char(ni2) {
                        if c3.is_ascii_digit() {
                            is_float = true;
                            i = ni2;
                            col += 1;
                            continue;
                        }
                    }
                    break;
                } else {
                    break;
                }
            }
            let lex = &src[start_byte..i];
            let span = pos_idx.span(start_byte, i, line, start_col);
            let kind = if is_float {
                let v = lex.parse::<f64>().map_err(|e| format!("invalid float '{}': {}", lex, e))?;
                Phase1TokenKind::FloatLit(v)
            } else {
                let v = lex.parse::<i64>().map_err(|e| format!("invalid integer '{}': {}", lex, e))?;
                Phase1TokenKind::IntLit(v)
            };
            out.push(Phase1Token {
                kind,
                morph: MorphologicalToken {
                    canonical_keyword: Keyword::Literal,
                    atr_class: None,
                    tone_metadata: None,
                    ownership_marker: None,
                    effect_marker: None,
                    lexeme: lex.to_string(),
                    normalized_lexeme: lex.to_string(),
                    source_span: span,
                },
            });
            continue;
        }

        // Explicit Ownership Markers: ^, &, &!
        if ch == '^' {
            i = next_i;
            col += 1;
            let span = pos_idx.span(start_byte, i, line, start_col);
            out.push(Phase1Token {
                kind: Phase1TokenKind::Ownership(OwnershipMarker::Owned),
                morph: MorphologicalToken {
                    canonical_keyword: Keyword::Operator,
                    atr_class: None,
                    tone_metadata: None,
                    ownership_marker: Some(OwnershipMarker::Owned),
                    effect_marker: None,
                    lexeme: "^".to_string(),
                    normalized_lexeme: "^".to_string(),
                    source_span: span,
                },
            });
            continue;
        }
        if ch == '&' {
            if bytes.get(next_i) == Some(&b'!') {
                i = next_i + 1;
                col += 2;
                let span = pos_idx.span(start_byte, i, line, start_col);
                out.push(Phase1Token {
                    kind: Phase1TokenKind::Ownership(OwnershipMarker::ExclusiveBorrow),
                    morph: MorphologicalToken {
                        canonical_keyword: Keyword::Operator,
                        atr_class: None,
                        tone_metadata: None,
                        ownership_marker: Some(OwnershipMarker::ExclusiveBorrow),
                        effect_marker: None,
                        lexeme: "&!".to_string(),
                        normalized_lexeme: "&!".to_string(),
                        source_span: span,
                    },
                });
            } else {
                i = next_i;
                col += 1;
                let span = pos_idx.span(start_byte, i, line, start_col);
                out.push(Phase1Token {
                    kind: Phase1TokenKind::Ownership(OwnershipMarker::SharedBorrow),
                    morph: MorphologicalToken {
                        canonical_keyword: Keyword::Operator,
                        atr_class: None,
                        tone_metadata: None,
                        ownership_marker: Some(OwnershipMarker::SharedBorrow),
                        effect_marker: None,
                        lexeme: "&".to_string(),
                        normalized_lexeme: "&".to_string(),
                        source_span: span,
                    },
                });
            }
            continue;
        }

        // Effect annotation: !{pure, mut, io, net, sys, clock, unsafe}
        if ch == '!' && bytes.get(next_i) == Some(&b'{') {
            i = next_i + 1;
            col += 2;
            let mut body = String::new();
            let mut closed = false;
            while let Some((c2, ni2)) = slice_char(i) {
                i = ni2;
                col += 1;
                if c2 == '}' {
                    closed = true;
                    break;
                }
                if c2 == '\n' {
                    return Err(format!("unterminated effect annotation at line {}, col {}", line, start_col));
                }
                body.push(c2);
            }
            if !closed {
                return Err(format!("unterminated effect annotation at line {}, col {}", line, start_col));
            }
            let mut effects = Vec::new();
            for item in body.split(',').map(|s| s.trim()).filter(|s| !s.is_empty()) {
                let eff = match item {
                    "pure" => EffectKind::Pure,
                    "mut" => EffectKind::Mut,
                    "io" => EffectKind::Io,
                    "net" => EffectKind::Net,
                    "sys" => EffectKind::Sys,
                    "clock" => EffectKind::Clock,
                    "unsafe" => EffectKind::Unsafe,
                    other => return Err(format!("unknown effect '{}' at line {}, col {}", other, line, start_col)),
                };
                effects.push(eff);
            }
            let lex = src[start_byte..i].to_string();
            let span = pos_idx.span(start_byte, i, line, start_col);
            let marker = EffectMarker { effects };
            out.push(Phase1Token {
                kind: Phase1TokenKind::Effect(marker.clone()),
                morph: MorphologicalToken {
                    canonical_keyword: Keyword::Operator,
                    atr_class: None,
                    tone_metadata: None,
                    ownership_marker: None,
                    effect_marker: Some(marker),
                    lexeme: lex.clone(),
                    normalized_lexeme: lex,
                    source_span: span,
                },
            });
            continue;
        }

        // Identifiers & Keywords (Unicode NFC normalized, preserving original bytes)
        if ch.is_alphabetic() || ch == '_' {
            while let Some((c2, ni2)) = slice_char(i) {
                if c2.is_alphanumeric() || c2 == '_' || is_combining_mark(c2) {
                    i = ni2;
                    if !is_combining_mark(c2) {
                        col += 1;
                    }
                } else {
                    break;
                }
            }
            let raw = &src[start_byte..i];
            if raw == "_" {
                let span = pos_idx.span(start_byte, i, line, start_col);
                out.push(Phase1Token {
                    kind: Phase1TokenKind::Underscore,
                    morph: MorphologicalToken {
                        canonical_keyword: Keyword::Punctuation,
                        atr_class: None,
                        tone_metadata: None,
                        ownership_marker: None,
                        effect_marker: None,
                        lexeme: "_".to_string(),
                        normalized_lexeme: "_".to_string(),
                        source_span: span,
                    },
                });
                continue;
            }
            let nfc: String = raw.nfc().collect();

            // Check provisional compound boolean "ma adiera"
            if nfc == "ma" && src[i..].starts_with(" adiera") {
                let after = i + " adiera".len();
                let boundary = src[after..]
                    .chars()
                    .next()
                    .map(|c| !(c.is_alphanumeric() || c == '_'))
                    .unwrap_or(true);
                if boundary {
                    i = after;
                    col += 7;
                    let full_raw = &src[start_byte..i];
                    let full_nfc: String = full_raw.nfc().collect();
                    let span = pos_idx.span(start_byte, i, line, start_col);
                    out.push(Phase1Token {
                        kind: Phase1TokenKind::BoolLit(true),
                        morph: MorphologicalToken {
                            canonical_keyword: Keyword::MaAdiera,
                            atr_class: detect_atr_class(&full_nfc),
                            tone_metadata: detect_tone_metadata(&full_nfc),
                            ownership_marker: None,
                            effect_marker: None,
                            lexeme: full_raw.to_string(),
                            normalized_lexeme: full_nfc,
                            source_span: span,
                        },
                    });
                    continue;
                }
            }

            let atr_class = detect_atr_class(&nfc);
            let tone_metadata = detect_tone_metadata(&nfc);
            let span = pos_idx.span(start_byte, i, line, start_col);

            let (kind, canonical_keyword) = match canonical_keyword_for_ident(&nfc) {
                Some(Keyword::Adiera) => (Phase1TokenKind::BoolLit(true), Keyword::Adiera),
                Some(kw) => (Phase1TokenKind::Keyword(kw.clone()), kw),
                None => (
                    Phase1TokenKind::Ident(nfc.clone()),
                    Keyword::Identifier(nfc.clone()),
                ),
            };

            out.push(Phase1Token {
                kind,
                morph: MorphologicalToken {
                    canonical_keyword,
                    atr_class,
                    tone_metadata,
                    ownership_marker: None,
                    effect_marker: None,
                    lexeme: raw.to_string(),
                    normalized_lexeme: nfc,
                    source_span: span,
                },
            });
            continue;
        }

        // Multi-character & single-character operators/punctuation
        let two = src.get(i..i + 2);
        let (kind, advance_bytes, advance_cols) = match two {
            Some("|>") => (Phase1TokenKind::PipeOp, 2, 2),
            Some("->") => (Phase1TokenKind::Arrow, 2, 2),
            Some("=>") => (Phase1TokenKind::FatArrow, 2, 2),
            Some("==") => (Phase1TokenKind::Eq, 2, 2),
            Some("!=") => (Phase1TokenKind::NotEq, 2, 2),
            Some("<=") => (Phase1TokenKind::Leq, 2, 2),
            Some(">=") => (Phase1TokenKind::Geq, 2, 2),
            Some("+=") => (Phase1TokenKind::PlusAssign, 2, 2),
            Some("-=") => (Phase1TokenKind::MinusAssign, 2, 2),
            Some("*=") => (Phase1TokenKind::StarAssign, 2, 2),
            Some("/=") => (Phase1TokenKind::SlashAssign, 2, 2),
            _ => match ch {
                '=' => (Phase1TokenKind::Assign, ch.len_utf8(), 1),
                '<' => (Phase1TokenKind::Lt, ch.len_utf8(), 1),
                '>' => (Phase1TokenKind::Gt, ch.len_utf8(), 1),
                '+' => (Phase1TokenKind::Plus, ch.len_utf8(), 1),
                '-' => (Phase1TokenKind::Minus, ch.len_utf8(), 1),
                '*' => (Phase1TokenKind::Star, ch.len_utf8(), 1),
                '/' => (Phase1TokenKind::Slash, ch.len_utf8(), 1),
                '%' => (Phase1TokenKind::Percent, ch.len_utf8(), 1),
                ':' => (Phase1TokenKind::Colon, ch.len_utf8(), 1),
                ';' => (Phase1TokenKind::Semi, ch.len_utf8(), 1),
                ',' => (Phase1TokenKind::Comma, ch.len_utf8(), 1),
                '.' => (Phase1TokenKind::Dot, ch.len_utf8(), 1),
                '|' => (Phase1TokenKind::Pipe, ch.len_utf8(), 1),
                '(' => (Phase1TokenKind::LParen, ch.len_utf8(), 1),
                ')' => (Phase1TokenKind::RParen, ch.len_utf8(), 1),
                '{' => (Phase1TokenKind::LBrace, ch.len_utf8(), 1),
                '}' => (Phase1TokenKind::RBrace, ch.len_utf8(), 1),
                '[' => (Phase1TokenKind::LBrack, ch.len_utf8(), 1),
                ']' => (Phase1TokenKind::RBrack, ch.len_utf8(), 1),
                other => {
                    return Err(format!("unexpected character '{}' at line {}, col {}", other, line, start_col));
                }
            },
        };

        i += advance_bytes;
        col += advance_cols;
        let lex = src[start_byte..i].to_string();
        let span = pos_idx.span(start_byte, i, line, start_col);
        out.push(Phase1Token {
            kind,
            morph: MorphologicalToken {
                canonical_keyword: Keyword::Operator,
                atr_class: None,
                tone_metadata: None,
                ownership_marker: None,
                effect_marker: None,
                lexeme: lex.clone(),
                normalized_lexeme: lex,
                source_span: span,
            },
        });
    }

    let eof_span = SourceSpan {
        byte_start: src.len(),
        byte_end: src.len(),
        scalar_start: pos_idx.total_scalars,
        scalar_end: pos_idx.total_scalars,
        grapheme_start: pos_idx.total_graphemes,
        grapheme_end: pos_idx.total_graphemes,
        line,
        col,
    };
    out.push(Phase1Token {
        kind: Phase1TokenKind::Eof,
        morph: MorphologicalToken {
            canonical_keyword: Keyword::Eof,
            atr_class: None,
            tone_metadata: None,
            ownership_marker: None,
            effect_marker: None,
            lexeme: String::new(),
            normalized_lexeme: String::new(),
            source_span: eof_span,
        },
    });

    Ok(out)
}

// ============================================================================
// Legacy 0.2.0-dholuo Lexer API preserved for existing workspace crates
// ============================================================================

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum TokenKind {
    Ket,
    Chik,
    Siko,
    Loko,
    Nyis,
    Ka,
    To,
    Kinde,
    Kendo,
    Sa,
    Tich,
    TichMachiegni,
    RitNyaka,
    Dok,
    Miyo,
    Wuok,
    DhiNyime,
    Kod,
    Kata,
    Ok,
    Adier,
    Miriambo,
    Onge,
    Moloyo,
    Kuom,
    Tem,
    Kawo,
    Gikone,
    Pimo,
    KakaNi,
    KidoGik,
    ChikTich,
    Kel,
    Kaka,
    Ident(String),
    Num(f64),
    Int(i64),
    Str(String),
    Assign,
    Eq,
    NotEq,
    Lt,
    Gt,
    Leq,
    Geq,
    Plus,
    Minus,
    Star,
    Slash,
    SlashSlash,
    Percent,
    Arrow,
    PipeOp,
    Colon,
    Comma,
    Dot,
    LParen,
    RParen,
    LBrack,
    RBrack,
    LBrace,
    RBrace,
    Indent,
    Dedent,
    Newline,
    Eof,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Token {
    pub kind: TokenKind,
    pub lexeme: String,
    pub span: Span,
    pub morphological_profile: MorphologicalProfile,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MorphologicalProfile {
    pub has_high_tone: bool,
    pub has_low_tone: bool,
    pub is_plus_atr: bool,
    pub is_minus_atr: bool,
}

pub fn analyze_morphology(word: &str) -> MorphologicalProfile {
    let nfd: String = word.nfd().collect();
    let has_high_tone = nfd.contains('\u{0301}');
    let has_low_tone = nfd.contains('\u{0300}');
    let is_plus_atr = nfd.contains('\u{0302}') || nfd.contains('\u{0304}');
    let is_minus_atr = nfd.contains('\u{0308}') || nfd.contains('\u{025B}') || nfd.contains('\u{0254}');
    MorphologicalProfile {
        has_high_tone,
        has_low_tone,
        is_plus_atr,
        is_minus_atr,
    }
}

pub fn tokenize(input: &str) -> Result<Vec<Token>, String> {
    let normalized: String = input.nfc().collect();
    let chars: Vec<char> = normalized.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;
    let mut line = 1;
    let mut col = 1;

    while i < chars.len() {
        let ch = chars[i];
        let start_col = col;
        let start_idx = i;

        if ch == '\n' {
            tokens.push(Token {
                kind: TokenKind::Newline,
                lexeme: "\n".to_string(),
                span: Span { start: start_idx, end: i + 1, line, col },
                morphological_profile: analyze_morphology(""),
            });
            line += 1;
            col = 1;
            i += 1;
            continue;
        }

        if ch.is_whitespace() {
            if ch == '\t' { col += 4; } else { col += 1; }
            i += 1;
            continue;
        }

        if ch == '#' {
            while i < chars.len() && chars[i] != '\n' {
                i += 1;
                col += 1;
            }
            continue;
        }

        if ch == '"' {
            let start_line = line;
            let start_c = col;
            i += 1;
            col += 1;
            let mut s = String::new();
            while i < chars.len() && chars[i] != '"' {
                if chars[i] == '\n' { line += 1; col = 1; }
                if chars[i] == '\\' && i + 1 < chars.len() {
                    i += 1;
                    match chars[i] {
                        'n' => s.push('\n'),
                        't' => s.push('\t'),
                        '"' => s.push('"'),
                        '\\' => s.push('\\'),
                        other => s.push(other),
                    }
                } else {
                    s.push(chars[i]);
                }
                i += 1;
                col += 1;
            }
            if i < chars.len() { i += 1; col += 1; }
            tokens.push(Token {
                kind: TokenKind::Str(s.clone()),
                lexeme: format!("\"{}\"", s),
                span: Span { start: start_idx, end: i, line: start_line, col: start_c },
                morphological_profile: analyze_morphology(&s),
            });
            continue;
        }

        if ch.is_ascii_digit() {
            let mut num_str = String::new();
            let mut is_float = false;
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                if chars[i] == '.' {
                    if is_float { break; }
                    is_float = true;
                }
                num_str.push(chars[i]);
                i += 1;
                col += 1;
            }
            if is_float {
                let val = num_str.parse::<f64>().unwrap_or(0.0);
                tokens.push(Token {
                    kind: TokenKind::Num(val),
                    lexeme: num_str.clone(),
                    span: Span { start: start_idx, end: i, line, col: start_col },
                    morphological_profile: analyze_morphology(&num_str),
                });
            } else {
                let val = num_str.parse::<i64>().unwrap_or(0);
                tokens.push(Token {
                    kind: TokenKind::Int(val),
                    lexeme: num_str.clone(),
                    span: Span { start: start_idx, end: i, line, col: start_col },
                    morphological_profile: analyze_morphology(&num_str),
                });
            }
            continue;
        }

        if ch.is_alphabetic() || ch == '_' {
            let mut id_str = String::new();
            while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_' || (chars[i] >= '\u{0300}' && chars[i] <= '\u{036f}')) {
                id_str.push(chars[i]);
                i += 1;
                col += 1;
            }
            let morph = analyze_morphology(&id_str);
            let kind = match id_str.as_str() {
                "ket" => TokenKind::Ket,
                "chik" => TokenKind::Chik,
                "siko" => TokenKind::Siko,
                "loko" => TokenKind::Loko,
                "nyis" => TokenKind::Nyis,
                "ka" | "nyiso" => TokenKind::Ka,
                "to" => TokenKind::To,
                "kinde" => TokenKind::Kinde,
                "kendo" => TokenKind::Kendo,
                "sa" => TokenKind::Sa,
                "tich" => TokenKind::Tich,
                "tich_machiegni" => TokenKind::TichMachiegni,
                "rit_nyaka" => TokenKind::RitNyaka,
                "dok" => TokenKind::Dok,
                "miyo" => TokenKind::Miyo,
                "wuok" => TokenKind::Wuok,
                "dhi_nyime" => TokenKind::DhiNyime,
                "kod" | "and" => TokenKind::Kod,
                "kata" | "or" => TokenKind::Kata,
                "ok" | "not" => TokenKind::Ok,
                "adier" => TokenKind::Adier,
                "miriambo" => TokenKind::Miriambo,
                "onge" => TokenKind::Onge,
                "moloyo" => TokenKind::Moloyo,
                "kuom" | "dwoko" => TokenKind::Kuom,
                "tem" => TokenKind::Tem,
                "kawo" => TokenKind::Kawo,
                "gikone" => TokenKind::Gikone,
                "pimo" => TokenKind::Pimo,
                "kaka_ni" => TokenKind::KakaNi,
                "kido_gik" => TokenKind::KidoGik,
                "chik_tich" => TokenKind::ChikTich,
                "kel" => TokenKind::Kel,
                "kaka" => TokenKind::Kaka,
                _ => TokenKind::Ident(id_str.clone()),
            };
            tokens.push(Token {
                kind,
                lexeme: id_str,
                span: Span { start: start_idx, end: i, line, col: start_col },
                morphological_profile: morph,
            });
            continue;
        }

        let lexeme_str = match ch {
            '=' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    i += 2; col += 2;
                    tokens.push(Token { kind: TokenKind::Eq, lexeme: "==".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology("==") });
                    continue;
                }
                i += 1; col += 1;
                tokens.push(Token { kind: TokenKind::Assign, lexeme: "=".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology("=") });
                continue;
            }
            '!' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    i += 2; col += 2;
                    tokens.push(Token { kind: TokenKind::NotEq, lexeme: "!=".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology("!=") });
                    continue;
                }
                i += 1; col += 1;
                tokens.push(Token { kind: TokenKind::NotEq, lexeme: "!".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology("!") });
                continue;
            }
            '<' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    i += 2; col += 2;
                    tokens.push(Token { kind: TokenKind::Leq, lexeme: "<=".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology("<=") });
                    continue;
                }
                i += 1; col += 1;
                tokens.push(Token { kind: TokenKind::Lt, lexeme: "<".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology("<") });
                continue;
            }
            '>' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    i += 2; col += 2;
                    tokens.push(Token { kind: TokenKind::Geq, lexeme: ">=".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology(">=") });
                    continue;
                }
                i += 1; col += 1;
                tokens.push(Token { kind: TokenKind::Gt, lexeme: ">".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology(">") });
                continue;
            }
            '|' => {
                if i + 1 < chars.len() && chars[i + 1] == '>' {
                    i += 2; col += 2;
                    tokens.push(Token { kind: TokenKind::PipeOp, lexeme: "|>".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology("|>") });
                    continue;
                }
                i += 1; col += 1;
                continue;
            }
            '-' => {
                if i + 1 < chars.len() && chars[i + 1] == '>' {
                    i += 2; col += 2;
                    tokens.push(Token { kind: TokenKind::Arrow, lexeme: "->".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology("->") });
                    continue;
                }
                i += 1; col += 1;
                tokens.push(Token { kind: TokenKind::Minus, lexeme: "-".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology("-") });
                continue;
            }
            '+' => { i += 1; col += 1; TokenKind::Plus }
            '*' => { i += 1; col += 1; TokenKind::Star }
            '/' => {
                if i + 1 < chars.len() && chars[i + 1] == '/' {
                    i += 2; col += 2;
                    tokens.push(Token { kind: TokenKind::SlashSlash, lexeme: "//".to_string(), span: Span { start: start_idx, end: i, line, col: start_col }, morphological_profile: analyze_morphology("//") });
                    continue;
                }
                i += 1; col += 1;
                TokenKind::Slash
            }
            '%' => { i += 1; col += 1; TokenKind::Percent }
            ':' => { i += 1; col += 1; TokenKind::Colon }
            ',' => { i += 1; col += 1; TokenKind::Comma }
            '.' => { i += 1; col += 1; TokenKind::Dot }
            '(' => { i += 1; col += 1; TokenKind::LParen }
            ')' => { i += 1; col += 1; TokenKind::RParen }
            '[' => { i += 1; col += 1; TokenKind::LBrack }
            ']' => { i += 1; col += 1; TokenKind::RBrack }
            '{' => { i += 1; col += 1; TokenKind::LBrace }
            '}' => { i += 1; col += 1; TokenKind::RBrace }
            _ => {
                return Err(format!("unexpected character '{}' at line {}, col {}", ch, line, col));
            }
        };

        tokens.push(Token {
            kind: lexeme_str,
            lexeme: ch.to_string(),
            span: Span { start: start_idx, end: i, line, col: start_col },
            morphological_profile: analyze_morphology(&ch.to_string()),
        });
    }

    tokens.push(Token {
        kind: TokenKind::Eof,
        lexeme: "".to_string(),
        span: Span { start: chars.len(), end: chars.len(), line, col },
        morphological_profile: analyze_morphology(""),
    });

    Ok(tokens)
}
