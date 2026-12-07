use crate::error::{py_repr_str, AbuyaError};
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Clone)]
pub struct Tok {
    pub kind: &'static str, // INDENT DEDENT NL EOF NUM STR ID KW OP
    pub value: Value,
    pub line: usize,
    pub col: usize,
}

impl Tok {
    pub fn to_json(&self) -> Value {
        Value::Array(vec![Value::from(self.kind), self.value.clone(), Value::from(self.line), Value::from(self.col)])
    }
}

/// surface form -> concept, from terminology/vocabulary.json (aliases included).
pub fn load_vocabulary(path: &Path) -> Result<HashMap<String, String>, String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("cannot read {}: {}", path.display(), e))?;
    let data: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let mut table: HashMap<String, String> = HashMap::new();
    for e in data["entries"].as_array().ok_or("entries missing")? {
        let concept = e["concept"].as_str().ok_or("concept missing")?.to_string();
        let mut forms: Vec<String> = vec![e["dholuo_term"].as_str().ok_or("term missing")?.to_string()];
        if let Some(al) = e["aliases"].as_array() {
            for a in al {
                if let Some(s) = a.as_str() {
                    forms.push(s.to_string());
                }
            }
        }
        for form in forms {
            let form: String = form.nfc().collect();
            if let Some(prev) = table.get(&form) {
                if prev != &concept {
                    return Err(format!("ambiguous term {}: {} vs {}", py_repr_str(&form), prev, concept));
                }
            }
            table.insert(form, concept.clone());
        }
    }
    Ok(table)
}

fn is_word(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}
fn is_id_start(c: char) -> bool {
    c.is_alphabetic() || c == '_'
}

fn unescape(body: &[char], ln: usize, col: usize) -> Result<String, AbuyaError> {
    let mut out = String::new();
    let mut i = 0;
    while i < body.len() {
        if body[i] == '\\' {
            i += 1;
            match body[i] {
                'n' => out.push('\n'),
                't' => out.push('\t'),
                '"' => out.push('"'),
                '\\' => out.push('\\'),
                other => return Err(AbuyaError::new("lexical", format!("invalid escape '\\{}'", other), ln, col + i)),
            }
        } else {
            out.push(body[i]);
        }
        i += 1;
    }
    Ok(out)
}

pub fn tokenize(src: &str, vocab: &HashMap<String, String>) -> Result<Vec<Tok>, AbuyaError> {
    let src: String = src.nfc().collect();
    let mut toks: Vec<Tok> = Vec::new();
    let mut indents: Vec<usize> = vec![0];
    let lines: Vec<&str> = src.split('\n').collect();
    let mk = |kind: &'static str, value: Value, line: usize, col: usize| Tok { kind, value, line, col };

    for (idx, raw) in lines.iter().enumerate() {
        let ln = idx + 1;
        let line: Vec<char> = raw.trim_end_matches('\r').chars().collect();
        let lead_len = line.iter().take_while(|c| **c == ' ' || **c == '\t').count();
        if line[..lead_len].contains(&'\t') {
            return Err(AbuyaError::new("lexical", "tabs are not allowed for indentation; use spaces", ln, 1));
        }
        let body_start = line.iter().take_while(|c| **c == ' ').count();
        let body = &line[body_start..];
        if body.iter().all(|c| c.is_whitespace()) || body.first() == Some(&'#') {
            continue;
        }
        let ind = lead_len;
        if ind > *indents.last().unwrap() {
            indents.push(ind);
            toks.push(mk("INDENT", Value::Null, ln, 1));
        } else {
            while ind < *indents.last().unwrap() {
                indents.pop();
                toks.push(mk("DEDENT", Value::Null, ln, 1));
            }
            if ind != *indents.last().unwrap() {
                return Err(AbuyaError::new("lexical", "inconsistent indentation", ln, 1));
            }
        }
        let mut pos = ind;
        while pos < line.len() {
            let c = line[pos];
            let col = pos + 1;
            if c == ' ' {
                pos += 1;
                continue;
            }
            if c == '#' {
                break;
            }
            if c.is_ascii_digit() {
                let start = pos;
                while pos < line.len() && line[pos].is_ascii_digit() {
                    pos += 1;
                }
                let mut is_float = false;
                if pos + 1 < line.len() && line[pos] == '.' && line[pos + 1].is_ascii_digit() {
                    is_float = true;
                    pos += 1;
                    while pos < line.len() && line[pos].is_ascii_digit() {
                        pos += 1;
                    }
                }
                let text: String = line[start..pos].iter().collect();
                if is_float {
                    let f: f64 = text.parse().unwrap();
                    toks.push(mk("NUM", serde_json::Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null), ln, col));
                } else {
                    match text.parse::<u64>() {
                        Ok(v) if v <= i64::MAX as u64 => toks.push(mk("NUM", Value::from(v as i64), ln, col)),
                        _ => return Err(AbuyaError::new("lexical", "integer literal too large (max 2^63-1)", ln, col)),
                    }
                }
                continue;
            }
            if c == '"' {
                let mut j = pos + 1;
                loop {
                    if j >= line.len() {
                        return Err(AbuyaError::new("lexical", "unterminated string", ln, col));
                    }
                    let ch = line[j];
                    if ch == '"' {
                        break;
                    }
                    if ch == '\\' {
                        if j + 1 >= line.len() {
                            return Err(AbuyaError::new("lexical", "unterminated string", ln, col));
                        }
                        j += 2;
                        continue;
                    }
                    j += 1;
                }
                let s = unescape(&line[pos + 1..j], ln, col)?;
                toks.push(mk("STR", Value::from(s), ln, col));
                pos = j + 1;
                continue;
            }
            if is_id_start(c) {
                let start = pos;
                while pos < line.len() && is_word(line[pos]) {
                    pos += 1;
                }
                let text: String = line[start..pos].iter().collect();
                match vocab.get(&text).map(|s| s.as_str()) {
                    Some("gt") => toks.push(mk("OP", Value::from(">"), ln, col)),
                    Some(concept) => toks.push(mk("KW", Value::from(concept), ln, col)),
                    None => toks.push(mk("ID", Value::from(text), ln, col)),
                }
                continue;
            }
            // operators
            if pos + 1 < line.len() {
                let two: String = line[pos..pos + 2].iter().collect();
                if ["==", "!=", "<=", ">=", "//"].contains(&two.as_str()) {
                    toks.push(mk("OP", Value::from(two), ln, col));
                    pos += 2;
                    continue;
                }
            }
            if "+-*/%()[]{}.<>=,:".contains(c) {
                toks.push(mk("OP", Value::from(c.to_string()), ln, col));
                pos += 1;
                continue;
            }
            return Err(AbuyaError::new("lexical", format!("unexpected character {}", py_repr_str(&c.to_string())), ln, col));
        }
        toks.push(mk("NL", Value::Null, ln, line.len() + 1));
    }
    while indents.len() > 1 {
        indents.pop();
        toks.push(mk("DEDENT", Value::Null, lines.len(), 1));
    }
    toks.push(mk("EOF", Value::Null, lines.len() + 1, 1));
    Ok(toks)
}
