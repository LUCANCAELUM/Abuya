//! Recursive-descent parser, a direct port of abuya/parser.py. It builds `serde_json::Value` nodes in exactly the
//! shape of `abuya ast` (phase R1). A typed AST arrives with the analyzer in phase R2.
use crate::error::{py_repr_str, AbuyaError};
use crate::lexer::Tok;
use serde_json::{Map, Value};

type R<T> = Result<T, AbuyaError>;

fn node(kind: &str, line: usize, col: usize, fields: Vec<(&str, Value)>) -> Value {
    let mut m = Map::new();
    m.insert("type".to_string(), Value::from(kind));
    m.insert("line".to_string(), Value::from(line));
    m.insert("col".to_string(), Value::from(col));
    for (k, v) in fields {
        m.insert(k.to_string(), v);
    }
    Value::Object(m)
}

fn pos_of(v: &Value) -> (usize, usize) {
    (v["line"].as_u64().unwrap_or(0) as usize, v["col"].as_u64().unwrap_or(0) as usize)
}

fn describe(t: &Tok) -> String {
    match t.kind {
        "EOF" => "end of file".to_string(),
        "NL" => "end of line".to_string(),
        "INDENT" | "DEDENT" => "indentation change".to_string(),
        "KW" => format!("keyword '{}' (concept)", t.value.as_str().unwrap_or("")),
        _ => match &t.value {
            Value::String(s) => py_repr_str(s),
            other => other.to_string(),
        },
    }
}

fn negate(v: &Value) -> Value {
    match v.as_i64() {
        Some(i) => Value::from(-i),
        None => Value::from(-v.as_f64().unwrap_or(0.0)),
    }
}

const CMP_OPS: [&str; 6] = ["==", "!=", "<", ">", "<=", ">="];

pub struct Parser {
    toks: Vec<Tok>,
    i: usize,
}

pub fn parse(tokens: Vec<Tok>) -> R<Value> {
    Parser { toks: tokens, i: 0 }.program()
}

impl Parser {
    fn peek(&self, k: usize) -> &Tok {
        let idx = std::cmp::min(self.i + k, self.toks.len() - 1);
        &self.toks[idx]
    }
    fn advance(&mut self) -> Tok {
        let t = self.peek(0).clone();
        self.i += 1;
        t
    }
    fn is_op(&self, v: &str, k: usize) -> bool {
        let t = self.peek(k);
        t.kind == "OP" && t.value.as_str() == Some(v)
    }
    fn is_kw(&self, c: &str, k: usize) -> bool {
        let t = self.peek(k);
        t.kind == "KW" && t.value.as_str() == Some(c)
    }
    fn err(&self, msg: impl Into<String>) -> AbuyaError {
        let t = self.peek(0);
        AbuyaError::new("syntax", msg, t.line, t.col)
    }
    fn err_at(&self, msg: impl Into<String>, t: &Tok) -> AbuyaError {
        AbuyaError::new("syntax", msg, t.line, t.col)
    }
    fn expect_op(&mut self, v: &str, ctx: &str) -> R<Tok> {
        if !self.is_op(v, 0) {
            return Err(self.err(format!("expected '{}'{}, found {}", v, ctx, describe(self.peek(0)))));
        }
        Ok(self.advance())
    }
    fn expect(&mut self, kind: &str, msg: &str) -> R<Tok> {
        if self.peek(0).kind != kind {
            return Err(self.err(format!("{}, found {}", msg, describe(self.peek(0)))));
        }
        Ok(self.advance())
    }
    fn text(t: &Tok) -> Value {
        t.value.clone()
    }

    fn program(&mut self) -> R<Value> {
        let mut body = Vec::new();
        while self.peek(0).kind != "EOF" {
            body.push(self.statement()?);
        }
        Ok(node("Program", 1, 1, vec![("body", Value::Array(body))]))
    }

    fn block_vec(&mut self, what: &str) -> R<Vec<Value>> {
        self.expect_op(":", &format!(" after {}", what))?;
        self.expect("NL", "expected end of line after ':'")?;
        self.expect("INDENT", "expected an indented block")?;
        let mut stmts = Vec::new();
        while self.peek(0).kind != "DEDENT" && self.peek(0).kind != "EOF" {
            stmts.push(self.statement()?);
        }
        self.expect("DEDENT", "expected end of block")?;
        Ok(stmts)
    }
    fn block(&mut self, what: &str) -> R<Value> {
        Ok(Value::Array(self.block_vec(what)?))
    }

    fn statement(&mut self) -> R<Value> {
        let t = self.peek(0).clone();
        let (line, col) = (t.line, t.col);
        if t.kind == "INDENT" {
            return Err(self.err("unexpected indentation"));
        }
        if t.kind == "KW" {
            let c = t.value.as_str().unwrap_or("").to_string();
            match c.as_str() {
                "let" | "const" => {
                    self.advance();
                    let name = Self::text(&self.expect("ID", "expected a name")?);
                    self.expect_op("=", " in declaration")?;
                    let v = self.expr()?;
                    self.expect("NL", "expected end of line")?;
                    return Ok(node("Let", line, col, vec![("name", name), ("value", v), ("const", Value::Bool(c == "const"))]));
                }
                "print" => {
                    self.advance();
                    let mut args = vec![self.expr()?];
                    while self.is_op(",", 0) {
                        self.advance();
                        args.push(self.expr()?);
                    }
                    self.expect("NL", "expected end of line")?;
                    return Ok(node("Print", line, col, vec![("args", Value::Array(args))]));
                }
                "if" => return self.if_stmt(),
                "while" => {
                    self.advance();
                    let cond = self.expr()?;
                    let body = self.block("loop condition")?;
                    return Ok(node("While", line, col, vec![("cond", cond), ("body", body)]));
                }
                "for" => {
                    self.advance();
                    let var = Self::text(&self.expect("ID", "expected loop variable name")?);
                    if !self.is_kw("in", 0) {
                        return Err(self.err(format!("expected the 'in' keyword after loop variable, found {}", describe(self.peek(0)))));
                    }
                    self.advance();
                    let it = self.expr()?;
                    let body = self.block("for header")?;
                    return Ok(node("For", line, col, vec![("var", var), ("iterable", it), ("body", body)]));
                }
                "repeat" => {
                    self.advance();
                    let n = self.expr()?;
                    if !self.is_kw("times", 0) {
                        return Err(self.err(format!("expected the 'times' keyword after repeat count, found {}", describe(self.peek(0)))));
                    }
                    self.advance();
                    let body = self.block("repeat header")?;
                    return Ok(node("Repeat", line, col, vec![("count", n), ("body", body)]));
                }
                "func" => {
                    self.advance();
                    let name = Self::text(&self.expect("ID", "expected function name")?);
                    self.expect_op("(", " after function name")?;
                    let mut params: Vec<Value> = Vec::new();
                    let mut defaults: Vec<Value> = Vec::new();
                    while !self.is_op(")", 0) {
                        if !params.is_empty() {
                            self.expect_op(",", " between parameters")?;
                        }
                        let pt = self.expect("ID", "expected parameter name")?;
                        params.push(Self::text(&pt));
                        if self.is_op("=", 0) {
                            self.advance();
                            defaults.push(self.expr()?);
                        } else if defaults.iter().any(|x| !x.is_null()) {
                            return Err(self.err_at("non-default parameter follows a default parameter", &pt));
                        } else {
                            defaults.push(Value::Null);
                        }
                    }
                    self.expect_op(")", " after parameters")?;
                    let body = self.block("function header")?;
                    return Ok(node("FuncDef", line, col, vec![("name", name), ("params", Value::Array(params)), ("body", body), ("defaults", Value::Array(defaults))]));
                }
                "try" => {
                    self.advance();
                    let body = self.block("'try'")?;
                    let (mut var, mut handler, mut fin) = (Value::Null, Value::Null, Value::Null);
                    if self.is_kw("catch", 0) {
                        self.advance();
                        var = Self::text(&self.expect("ID", "expected error variable name")?);
                        handler = self.block("catch header")?;
                    }
                    if self.is_kw("finally", 0) {
                        self.advance();
                        fin = self.block("'finally'")?;
                    }
                    if handler.is_null() && fin.is_null() {
                        return Err(self.err("expected the 'catch' or 'finally' keyword after the try block"));
                    }
                    return Ok(node("Try", line, col, vec![("body", body), ("var", var), ("handler", handler), ("final", fin)]));
                }
                "class" => {
                    self.advance();
                    let name = Self::text(&self.expect("ID", "expected class name")?);
                    let mut base = Value::Null;
                    let mut ifaces: Vec<Value> = Vec::new();
                    if self.is_op("(", 0) {
                        self.advance();
                        let mut names: Vec<Value> = Vec::new();
                        while !self.is_op(")", 0) {
                            if !names.is_empty() {
                                self.expect_op(",", " between base names")?;
                            }
                            let bt = self.expect("ID", "expected base class or interface name")?;
                            names.push(node("Name", bt.line, bt.col, vec![("name", Self::text(&bt))]));
                        }
                        self.advance();
                        if !names.is_empty() {
                            base = names[0].clone();
                            ifaces = names[1..].to_vec();
                        }
                    }
                    self.expect_op(":", " after class header")?;
                    self.expect("NL", "expected end of line after ':'")?;
                    self.expect("INDENT", "expected an indented class body")?;
                    let mut methods: Vec<Value> = Vec::new();
                    while self.peek(0).kind != "DEDENT" && self.peek(0).kind != "EOF" {
                        let t0 = self.peek(0).clone();
                        let st = self.statement()?;
                        if st["type"].as_str() != Some("FuncDef") {
                            return Err(self.err_at("only methods (function definitions) are allowed in a class body", &t0));
                        }
                        methods.push(st);
                    }
                    self.expect("DEDENT", "expected end of class body")?;
                    return Ok(node("ClassDef", line, col, vec![("name", name), ("base", base), ("methods", Value::Array(methods)), ("ifaces", Value::Array(ifaces))]));
                }
                "interface" => {
                    self.advance();
                    let name = Self::text(&self.expect("ID", "expected interface name")?);
                    self.expect_op(":", " after interface header")?;
                    self.expect("NL", "expected end of line after ':'")?;
                    self.expect("INDENT", "expected an indented interface body")?;
                    let mut methods: Vec<Value> = Vec::new();
                    while self.peek(0).kind != "DEDENT" && self.peek(0).kind != "EOF" {
                        if !self.is_kw("func", 0) {
                            return Err(self.err("only method signatures (func name(params)) are allowed in an interface"));
                        }
                        self.advance();
                        let mn = Self::text(&self.expect("ID", "expected method name")?);
                        self.expect_op("(", " after method name")?;
                        let mut count = 0usize;
                        while !self.is_op(")", 0) {
                            if count > 0 {
                                self.expect_op(",", " between parameters")?;
                            }
                            self.expect("ID", "expected parameter name")?;
                            count += 1;
                        }
                        self.advance();
                        self.expect("NL", "expected end of line after method signature")?;
                        methods.push(Value::Array(vec![mn, Value::from(count)]));
                    }
                    self.expect("DEDENT", "expected end of interface body")?;
                    return Ok(node("InterfaceDef", line, col, vec![("name", name), ("methods", Value::Array(methods))]));
                }
                "match" => {
                    self.advance();
                    let subj = self.expr()?;
                    self.expect_op(":", " after match subject")?;
                    self.expect("NL", "expected end of line after ':'")?;
                    self.expect("INDENT", "expected an indented block")?;
                    let mut cases: Vec<Value> = Vec::new();
                    while self.is_kw("case", 0) {
                        self.advance();
                        let pat = self.pattern()?;
                        let body = self.block("case pattern")?;
                        cases.push(Value::Array(vec![pat, body]));
                    }
                    if cases.is_empty() {
                        return Err(self.err("expected at least one 'case' in match"));
                    }
                    self.expect("DEDENT", "expected 'case' or end of match block")?;
                    return Ok(node("Match", line, col, vec![("subject", subj), ("cases", Value::Array(cases))]));
                }
                "throw" => {
                    self.advance();
                    let v = self.expr()?;
                    self.expect("NL", "expected end of line")?;
                    return Ok(node("Throw", line, col, vec![("value", v)]));
                }
                "import" => {
                    self.advance();
                    let path = Self::text(&self.expect("STR", "expected a module path string")?);
                    if !self.is_kw("as", 0) {
                        return Err(self.err("expected the 'as' keyword after module path"));
                    }
                    self.advance();
                    let alias = Self::text(&self.expect("ID", "expected a module alias")?);
                    self.expect("NL", "expected end of line")?;
                    return Ok(node("Import", line, col, vec![("path", path), ("alias", alias)]));
                }
                "return" => {
                    self.advance();
                    let mut v = Value::Null;
                    if self.peek(0).kind != "NL" {
                        v = self.expr()?;
                    }
                    self.expect("NL", "expected end of line")?;
                    return Ok(node("Return", line, col, vec![("value", v)]));
                }
                "break" | "continue" => {
                    self.advance();
                    self.expect("NL", "expected end of line")?;
                    return Ok(node(if c == "break" { "Break" } else { "Continue" }, line, col, vec![]));
                }
                "else" => return Err(self.err("'else' keyword without a matching 'if'")),
                _ => {}
            }
        }
        if t.kind == "ID" && self.is_op("=", 1) {
            self.advance();
            self.advance();
            let v = self.expr()?;
            self.expect("NL", "expected end of line")?;
            return Ok(node("Assign", line, col, vec![("name", Self::text(&t)), ("value", v)]));
        }
        let e = self.expr()?;
        let result = if self.is_op("=", 0) && e["type"].as_str() == Some("Index") {
            self.advance();
            let v = self.expr()?;
            node("IndexAssign", line, col, vec![("target", e["target"].clone()), ("index", e["index"].clone()), ("value", v)])
        } else if self.is_op("=", 0) && e["type"].as_str() == Some("Member") {
            self.advance();
            let v = self.expr()?;
            node("MemberAssign", line, col, vec![("target", e["target"].clone()), ("name", e["name"].clone()), ("value", v)])
        } else {
            node("ExprStmt", line, col, vec![("expr", e)])
        };
        self.expect("NL", "expected end of line")?;
        Ok(result)
    }

    fn if_stmt(&mut self) -> R<Value> {
        let t = self.advance();
        let cond = self.expr()?;
        let then = self.block("condition")?;
        let mut orelse = Value::Null;
        if self.is_kw("else", 0) {
            self.advance();
            orelse = if self.is_kw("if", 0) { Value::Array(vec![self.if_stmt()?]) } else { self.block("else")? };
        }
        Ok(node("If", t.line, t.col, vec![("cond", cond), ("then", then), ("orelse", orelse)]))
    }

    fn pattern(&mut self) -> R<Value> {
        let mut alts = vec![self.pattern1()?];
        while self.is_kw("or", 0) {
            self.advance();
            alts.push(self.pattern1()?);
        }
        if alts.len() == 1 {
            return Ok(alts.remove(0));
        }
        let (l, c) = pos_of(&alts[0]);
        Ok(node("POr", l, c, vec![("alts", Value::Array(alts))]))
    }

    fn pattern1(&mut self) -> R<Value> {
        let t = self.peek(0).clone();
        let (line, col) = (t.line, t.col);
        if t.kind == "NUM" || t.kind == "STR" {
            self.advance();
            return Ok(node("PLit", line, col, vec![("value", t.value.clone())]));
        }
        if self.is_op("-", 0) && self.peek(1).kind == "NUM" {
            self.advance();
            let n = self.advance();
            return Ok(node("PLit", line, col, vec![("value", negate(&n.value))]));
        }
        if t.kind == "KW" && (t.value.as_str() == Some("true") || t.value.as_str() == Some("false")) {
            self.advance();
            return Ok(node("PLit", line, col, vec![("value", Value::Bool(t.value.as_str() == Some("true")))]));
        }
        if t.kind == "KW" && t.value.as_str() == Some("null") {
            self.advance();
            return Ok(node("PLit", line, col, vec![("value", Value::Null)]));
        }
        if t.kind == "ID" {
            self.advance();
            let name = if t.value.as_str() == Some("_") { Value::Null } else { t.value.clone() };
            return Ok(node("PBind", line, col, vec![("name", name)]));
        }
        if self.is_op("[", 0) {
            self.advance();
            let mut items = Vec::new();
            while !self.is_op("]", 0) {
                if !items.is_empty() {
                    self.expect_op(",", " between patterns")?;
                }
                items.push(self.pattern()?);
            }
            self.advance();
            return Ok(node("PSeq", line, col, vec![("kind", Value::from("list")), ("items", Value::Array(items))]));
        }
        if self.is_op("(", 0) {
            self.advance();
            let mut items = Vec::new();
            let mut comma = false;
            while !self.is_op(")", 0) {
                if !items.is_empty() {
                    self.expect_op(",", " between patterns")?;
                }
                items.push(self.pattern()?);
                if self.is_op(",", 0) {
                    comma = true;
                }
            }
            self.advance();
            if items.len() == 1 && !comma {
                return Ok(items.remove(0));
            }
            return Ok(node("PSeq", line, col, vec![("kind", Value::from("tuple")), ("items", Value::Array(items))]));
        }
        Err(self.err(format!("expected a pattern, found {}", describe(&t))))
    }

    // expressions: or < and < not < comparison < + - < * / // % < unary - < call
    fn expr(&mut self) -> R<Value> {
        self.or_()
    }
    fn binary(op: &str, t: &Tok, l: Value, r: Value) -> Value {
        node("Binary", t.line, t.col, vec![("op", Value::from(op)), ("left", l), ("right", r)])
    }
    fn or_(&mut self) -> R<Value> {
        let mut l = self.and_()?;
        while self.is_kw("or", 0) {
            let t = self.advance();
            let r = self.and_()?;
            l = Self::binary("or", &t, l, r);
        }
        Ok(l)
    }
    fn and_(&mut self) -> R<Value> {
        let mut l = self.not_()?;
        while self.is_kw("and", 0) {
            let t = self.advance();
            let r = self.not_()?;
            l = Self::binary("and", &t, l, r);
        }
        Ok(l)
    }
    fn not_(&mut self) -> R<Value> {
        if self.is_kw("not", 0) {
            let t = self.advance();
            let operand = self.not_()?;
            return Ok(node("Unary", t.line, t.col, vec![("op", Value::from("not")), ("operand", operand)]));
        }
        self.cmp()
    }
    fn is_cmp(t: &Tok) -> bool {
        t.kind == "OP" && t.value.as_str().map_or(false, |v| CMP_OPS.contains(&v))
    }
    fn cmp(&mut self) -> R<Value> {
        let mut l = self.arith()?;
        let t = self.peek(0).clone();
        if Self::is_cmp(&t) {
            self.advance();
            let r = self.arith()?;
            l = Self::binary(t.value.as_str().unwrap_or(""), &t, l, r);
            let n = self.peek(0).clone();
            if Self::is_cmp(&n) {
                return Err(self.err_at("comparison chaining is not supported; combine comparisons with the logical 'and'", &n));
            }
        }
        Ok(l)
    }
    fn arith(&mut self) -> R<Value> {
        let mut l = self.term()?;
        while self.peek(0).kind == "OP" && matches!(self.peek(0).value.as_str(), Some("+") | Some("-")) {
            let t = self.advance();
            let r = self.term()?;
            l = Self::binary(t.value.as_str().unwrap_or(""), &t, l, r);
        }
        Ok(l)
    }
    fn term(&mut self) -> R<Value> {
        let mut l = self.unary()?;
        while self.peek(0).kind == "OP" && matches!(self.peek(0).value.as_str(), Some("*") | Some("/") | Some("//") | Some("%")) {
            let t = self.advance();
            let r = self.unary()?;
            l = Self::binary(t.value.as_str().unwrap_or(""), &t, l, r);
        }
        Ok(l)
    }
    fn unary(&mut self) -> R<Value> {
        if self.is_op("-", 0) {
            let t = self.advance();
            let operand = self.unary()?;
            return Ok(node("Unary", t.line, t.col, vec![("op", Value::from("-")), ("operand", operand)]));
        }
        self.call()
    }
    fn call(&mut self) -> R<Value> {
        let mut e = self.primary()?;
        loop {
            if self.is_op(".", 0) {
                let t = self.advance();
                let nm = Self::text(&self.expect("ID", "expected a member name after '.'")?);
                e = node("Member", t.line, t.col, vec![("target", e), ("name", nm)]);
            } else if self.is_op("[", 0) {
                let t = self.advance();
                let ix = self.expr()?;
                self.expect_op("]", " to close '['")?;
                e = node("Index", t.line, t.col, vec![("target", e), ("index", ix)]);
            } else if self.is_op("(", 0) {
                let t = self.advance();
                let mut args = Vec::new();
                if !self.is_op(")", 0) {
                    args.push(self.expr()?);
                    while self.is_op(",", 0) {
                        self.advance();
                        args.push(self.expr()?);
                    }
                }
                self.expect_op(")", " after arguments")?;
                e = node("Call", t.line, t.col, vec![("callee", e), ("args", Value::Array(args))]);
            } else {
                break;
            }
        }
        Ok(e)
    }
    fn primary(&mut self) -> R<Value> {
        let t = self.peek(0).clone();
        let (line, col) = (t.line, t.col);
        match t.kind {
            "NUM" => {
                self.advance();
                return Ok(node("Num", line, col, vec![("value", t.value.clone())]));
            }
            "STR" => {
                self.advance();
                return Ok(node("Str", line, col, vec![("value", t.value.clone())]));
            }
            "ID" => {
                self.advance();
                return Ok(node("Name", line, col, vec![("name", t.value.clone())]));
            }
            _ => {}
        }
        if t.kind == "KW" && (t.value.as_str() == Some("true") || t.value.as_str() == Some("false")) {
            self.advance();
            return Ok(node("Bool", line, col, vec![("value", Value::Bool(t.value.as_str() == Some("true")))]));
        }
        if t.kind == "KW" && t.value.as_str() == Some("null") {
            self.advance();
            return Ok(node("Null", line, col, vec![]));
        }
        if self.is_op("{", 0) {
            self.advance();
            if self.is_op("}", 0) {
                self.advance();
                return Ok(node("MapLit", line, col, vec![("pairs", Value::Array(vec![]))]));
            }
            let first = self.expr()?;
            if !self.is_op(":", 0) {
                let mut items = vec![first];
                while self.is_op(",", 0) {
                    self.advance();
                    if self.is_op("}", 0) {
                        break;
                    }
                    items.push(self.expr()?);
                }
                self.expect_op("}", " to close set")?;
                return Ok(node("SetLit", line, col, vec![("items", Value::Array(items))]));
            }
            self.advance();
            let mut pairs = vec![Value::Array(vec![first, self.expr()?])];
            while self.is_op(",", 0) {
                self.advance();
                if self.is_op("}", 0) {
                    break;
                }
                let k = self.expr()?;
                self.expect_op(":", " after map key")?;
                let v = self.expr()?;
                pairs.push(Value::Array(vec![k, v]));
            }
            self.expect_op("}", " to close map")?;
            return Ok(node("MapLit", line, col, vec![("pairs", Value::Array(pairs))]));
        }
        if self.is_op("[", 0) {
            self.advance();
            let mut items = Vec::new();
            if !self.is_op("]", 0) {
                items.push(self.expr()?);
                while self.is_op(",", 0) {
                    self.advance();
                    items.push(self.expr()?);
                }
            }
            self.expect_op("]", " to close list")?;
            return Ok(node("ListLit", line, col, vec![("items", Value::Array(items))]));
        }
        if self.is_op("(", 0) {
            self.advance();
            if self.is_op(")", 0) {
                self.advance();
                return Ok(node("TupleLit", line, col, vec![("items", Value::Array(vec![]))]));
            }
            let e = self.expr()?;
            if self.is_op(",", 0) {
                let mut items = vec![e];
                while self.is_op(",", 0) {
                    self.advance();
                    if self.is_op(")", 0) {
                        break;
                    }
                    items.push(self.expr()?);
                }
                self.expect_op(")", " to close tuple")?;
                return Ok(node("TupleLit", line, col, vec![("items", Value::Array(items))]));
            }
            self.expect_op(")", " to close '('")?;
            return Ok(e);
        }
        Err(self.err(format!("expected an expression, found {}", describe(&t))))
    }
}
