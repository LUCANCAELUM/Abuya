use unicode_normalization::UnicodeNormalization;
use serde::{Serialize, Deserialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Span {
    pub start: usize,
    pub end: usize,
    pub line: usize,
    pub col: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum TokenKind {
    // Keywords & Dholuo Vocabulary
    Ket,         // let (immutable/owned)
    Chik,        // const (constant)
    Siko,        // fixed state
    Loko,        // mutable binding
    Nyis,        // print
    Ka,          // if
    To,          // else
    Kinde,       // while
    Kendo,       // repeat
    Sa,          // times
    Tich,        // func
    TichMachiegni, // async
    RitNyaka,    // await
    Dok,         // return
    Miyo,        // yield
    Wuok,        // break
    DhiNyime,    // continue
    Kod,         // and
    Kata,        // or
    Ok,          // not
    Adier,       // true
    Miriambo,    // false
    Onge,        // null
    Moloyo,      // >
    Kuom,        // for / in
    Tem,         // try
    Kawo,        // catch
    Gikone,      // finally
    Pimo,        // match
    KakaNi,      // case
    KidoGik,     // class
    ChikTich,    // interface
    Kel,         // import
    Kaka,        // as

    // Literals & Identifiers
    Ident(String),
    Num(f64),
    Int(i64),
    Str(String),

    // Operators & Punctuation
    Assign,      // =
    Eq,          // ==
    NotEq,       // !=
    Lt,          // <
    Gt,          // >
    Leq,         // <=
    Geq,         // >=
    Plus,        // +
    Minus,       // -
    Star,        // *
    Slash,       // /
    SlashSlash,  // //
    Percent,     // %
    Arrow,       // ->
    PipeOp,      // |>
    Colon,       // :
    Comma,       // ,
    Dot,         // .
    LParen,      // (
    RParen,      // )
    LBrack,      // [
    RBrack,      // ]
    LBrace,      // {
    RBrace,      // }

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

    while i < chars.chars().count() && i < chars.len() {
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
            if ch == '\t' {
                col += 4;
            } else {
                col += 1;
            }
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

        // String literals
        if ch == '"' {
            let start_line = line;
            let start_c = col;
            i += 1;
            col += 1;
            let mut s = String::new();
            while i < chars.len() && chars[i] != '"' {
                if chars[i] == '\n' {
                    line += 1;
                    col = 1;
                }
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
            if i < chars.len() {
                i += 1;
                col += 1;
            }
            tokens.push(Token {
                kind: TokenKind::Str(s.clone()),
                lexeme: format!("\"{}\"", s),
                span: Span { start: start_idx, end: i, line: start_line, col: start_c },
                morphological_profile: analyze_morphology(&s),
            });
            continue;
        }

        // Numbers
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

        // Identifiers & Keywords
        if ch.is_alphabetic() || ch == '_' {
            let mut id_str = String::new();
            while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_' || chars[i] >= '\u{0300}' && chars[i] <= '\u{036f}') {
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
                lexeme: id_str.clone(),
                span: Span { start: start_idx, end: i, line, col: start_col },
                morphological_profile: morph,
            });
            continue;
        }

        // Operators & Punctuation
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
