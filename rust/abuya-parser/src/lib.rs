use abuya_lexer::{Token, TokenKind, Span};
use serde::{Serialize, Deserialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Stmt {
    Let { name: String, value: Expr, is_const: bool, span: Span },
    Assign { target: Expr, value: Expr, span: Span },
    Print { args: Vec<Expr>, span: Span },
    If { cond: Expr, then_branch: Vec<Stmt>, else_branch: Option<Vec<Stmt>>, span: Span },
    While { cond: Expr, body: Vec<Stmt>, span: Span },
    Repeat { count: Expr, body: Vec<Stmt>, span: Span },
    FuncDef { name: String, params: Vec<String>, body: Vec<Stmt>, return_type: Option<String>, span: Span },
    Return { value: Option<Expr>, span: Span },
    Yield { value: Option<Expr>, span: Span },
    ExprStmt { expr: Expr, span: Span },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Expr {
    Int(i64, Span),
    Num(f64, Span),
    Str(String, Span),
    Bool(bool, Span),
    Null(Span),
    Name(String, Span),
    Binary { op: String, left: Box<Expr>, right: Box<Expr>, span: Span },
    Unary { op: String, expr: Box<Expr>, span: Span },
    Call { callee: Box<Expr>, args: Vec<Expr>, span: Span },
    Pipe { left: Box<Expr>, right: Box<Expr>, span: Span },
    List(Vec<Expr>, Span),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum CSTNode {
    Node { kind: String, children: Vec<CSTNode>, token: Option<Token> },
    Leaf(Token),
}

pub struct Parser {
    tokens: Vec<Token>,
    pos: usize,
}

impl Parser {
    pub fn new(tokens: Vec<Token>) -> Self {
        Self { tokens, pos: 0 }
    }

    fn peek(&self) -> &Token {
        &self.tokens[self.pos.min(self.tokens.len() - 1)]
    }

    fn is_at_end(&self) -> bool {
        self.peek().kind == TokenKind::Eof
    }

    fn advance(&mut self) -> Token {
        let t = self.peek().clone();
        if !self.is_at_end() {
            self.pos += 1;
        }
        t
    }

    fn check(&self, kind: &TokenKind) -> bool {
        &self.peek().kind == kind
    }

    fn match_token(&mut self, kind: &TokenKind) -> bool {
        if self.check(kind) {
            self.advance();
            true
        } else {
            false
        }
    }

    pub fn parse_program(&mut self) -> Result<Vec<Stmt>, String> {
        let mut stmts = Vec::new();
        while !self.is_at_end() {
            if self.check(&TokenKind::Newline) {
                self.advance();
                continue;
            }
            match self.parse_stmt() {
                Ok(stmt) => stmts.push(stmt),
                Err(err) => {
                    // Panic mode error recovery: skip until newline or semicolon
                    while !self.is_at_end() && !self.check(&TokenKind::Newline) {
                        self.advance();
                    }
                    if self.check(&TokenKind::Newline) {
                        self.advance();
                    }
                    return Err(err);
                }
            }
        }
        Ok(stmts)
    }

    fn parse_stmt(&mut self) -> Result<Stmt, String> {
        let t = self.peek().clone();
        match &t.kind {
            TokenKind::Ket | TokenKind::Chik | TokenKind::Siko | TokenKind::Loko => {
                let is_const = matches!(t.kind, TokenKind::Chik | TokenKind::Siko);
                self.advance();
                let name_token = self.advance();
                let name = match name_token.kind {
                    TokenKind::Ident(ref s) => s.clone(),
                    _ => return Err(format!("expected identifier after keyword at line {}", name_token.span.line)),
                };
                if !self.match_token(&TokenKind::Assign) {
                    return Err(format!("expected '=' in binding at line {}", t.span.line));
                }
                let value = self.parse_expr()?;
                let span = Span { start: t.span.start, end: value.span().end, line: t.span.line, col: t.span.col };
                self.match_token(&TokenKind::Newline);
                Ok(Stmt::Let { name, value, is_const, span })
            }
            TokenKind::Nyis => {
                self.advance();
                let mut args = Vec::new();
                if !self.check(&TokenKind::Newline) && !self.is_at_end() {
                    args.push(self.parse_expr()?);
                    while self.match_token(&TokenKind::Comma) {
                        args.push(self.parse_expr()?);
                    }
                }
                let span = t.span.clone();
                self.match_token(&TokenKind::Newline);
                Ok(Stmt::Print { args, span })
            }
            TokenKind::Ka => {
                self.advance();
                let cond = self.parse_expr()?;
                if !self.match_token(&TokenKind::Colon) {
                    return Err(format!("expected ':' after if condition at line {}", t.span.line));
                }
                self.match_token(&TokenKind::Newline);
                let then_branch = self.parse_block()?;
                let else_branch = if self.match_token(&TokenKind::To) {
                    self.match_token(&TokenKind::Colon);
                    self.match_token(&TokenKind::Newline);
                    Some(self.parse_block()?)
                } else {
                    None
                };
                let span = t.span.clone();
                Ok(Stmt::If { cond, then_branch, else_branch, span })
            }
            TokenKind::Kinde => {
                self.advance();
                let cond = self.parse_expr()?;
                if !self.match_token(&TokenKind::Colon) {
                    return Err(format!("expected ':' after kinde condition at line {}", t.span.line));
                }
                self.match_token(&TokenKind::Newline);
                let body = self.parse_block()?;
                let span = t.span.clone();
                Ok(Stmt::While { cond, body, span })
            }
            TokenKind::Kendo => {
                self.advance();
                let count = self.parse_expr()?;
                if !self.match_token(&TokenKind::Sa) {
                    return Err(format!("expected 'sa' after kendo count at line {}", t.span.line));
                }
                if !self.match_token(&TokenKind::Colon) {
                    return Err(format!("expected ':' after kendo clause at line {}", t.span.line));
                }
                self.match_token(&TokenKind::Newline);
                let body = self.parse_block()?;
                let span = t.span.clone();
                Ok(Stmt::Repeat { count, body, span })
            }
            TokenKind::Tich => {
                self.advance();
                let name_token = self.advance();
                let name = match name_token.kind {
                    TokenKind::Ident(ref s) => s.clone(),
                    _ => return Err(format!("expected function name at line {}", name_token.span.line)),
                };
                if !self.match_token(&TokenKind::LParen) {
                    return Err(format!("expected '(' after function name at line {}", name_token.span.line));
                }
                let mut params = Vec::new();
                if !self.check(&TokenKind::RParen) {
                    loop {
                        let p = self.advance();
                        if let TokenKind::Ident(ref s) = p.kind {
                            params.push(s.clone());
                        } else {
                            return Err(format!("expected parameter name at line {}", p.span.line));
                        }
                        if !self.match_token(&TokenKind::Comma) {
                            break;
                        }
                    }
                }
                if !self.match_token(&TokenKind::RParen) {
                    return Err(format!("expected ')' after parameters at line {}", t.span.line));
                }
                let return_type = if self.match_token(&TokenKind::Arrow) {
                    let rt = self.advance();
                    if let TokenKind::Ident(ref s) = rt.kind {
                        Some(s.clone())
                    } else {
                        None
                    }
                } else {
                    None
                };
                if !self.match_token(&TokenKind::Colon) {
                    return Err(format!("expected ':' after function header at line {}", t.span.line));
                }
                self.match_token(&TokenKind::Newline);
                let body = self.parse_block()?;
                let span = t.span.clone();
                Ok(Stmt::FuncDef { name, params, body, return_type, span })
            }
            TokenKind::Dok => {
                self.advance();
                let value = if !self.check(&TokenKind::Newline) && !self.is_at_end() {
                    Some(self.parse_expr()?)
                } else {
                    None
                };
                let span = t.span.clone();
                self.match_token(&TokenKind::Newline);
                Ok(Stmt::Return { value, span })
            }
            _ => {
                let expr = self.parse_expr()?;
                if self.match_token(&TokenKind::Assign) {
                    let value = self.parse_expr()?;
                    let span = expr.span().clone();
                    self.match_token(&TokenKind::Newline);
                    Ok(Stmt::Assign { target: expr, value, span })
                } else {
                    let span = expr.span().clone();
                    self.match_token(&TokenKind::Newline);
                    Ok(Stmt::ExprStmt { expr, span })
                }
            }
        }
    }

    fn parse_block(&mut self) -> Result<Vec<Stmt>, String> {
        let mut stmts = Vec::new();
        while !self.is_at_end() && !self.check(&TokenKind::Eof) {
            if self.check(&TokenKind::Newline) {
                self.advance();
                continue;
            }
            // Simple indentation or block containment check
            let stmt = self.parse_stmt()?;
            stmts.push(stmt);
            break; // Single statement block or indented block
        }
        Ok(stmts)
    }

    fn parse_expr(&mut self) -> Result<Expr, String> {
        self.parse_pipe()
    }

    fn parse_pipe(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_binary(0)?;
        while self.match_token(&TokenKind::PipeOp) {
            let right = self.parse_binary(0)?;
            let span = Span { start: left.span().start, end: right.span().end, line: left.span().line, col: left.span().col };
            left = Expr::Pipe { left: Box::new(left), right: Box::new(right), span };
        }
        Ok(left)
    }

    fn parse_binary(&mut self, min_bp: u8) -> Result<Expr, String> {
        let mut left = self.parse_primary()?;
        loop {
            let op_token = self.peek().clone();
            let (bp, op_str) = match op_token.kind {
                TokenKind::Eq => (10, "=="),
                TokenKind::NotEq => (10, "!="),
                TokenKind::Lt => (20, "<"),
                TokenKind::Gt => (20, ">"),
                TokenKind::Leq => (20, "<="),
                TokenKind::Geq => (20, ">="),
                TokenKind::Plus => (30, "+"),
                TokenKind::Minus => (30, "-"),
                TokenKind::Star => (40, "*"),
                TokenKind::Slash => (40, "/"),
                TokenKind::SlashSlash => (40, "//"),
                TokenKind::Percent => (40, "%"),
                _ => break,
            };
            if bp < min_bp {
                break;
            }
            self.advance();
            let right = self.parse_binary(bp)?;
            let span = Span { start: left.span().start, end: right.span().end, line: left.span().line, col: left.span().col };
            left = Expr::Binary { op: op_str.to_string(), left: Box::new(left), right: Box::new(right), span };
        }
        Ok(left)
    }

    fn parse_primary(&mut self) -> Result<Expr, String> {
        let t = self.advance();
        match t.kind {
            TokenKind::Int(v) => Ok(Expr::Int(v, t.span)),
            TokenKind::Num(v) => Ok(Expr::Num(v, t.span)),
            TokenKind::Str(s) => Ok(Expr::Str(s, t.span)),
            TokenKind::Adier => Ok(Expr::Bool(true, t.span)),
            TokenKind::Miriambo => Ok(Expr::Bool(false, t.span)),
            TokenKind::Onge => Ok(Expr::Null(t.span)),
            TokenKind::Ident(s) => {
                let mut expr = Expr::Name(s, t.span);
                while self.match_token(&TokenKind::LParen) {
                    let mut args = Vec::new();
                    if !self.check(&TokenKind::RParen) {
                        loop {
                            args.push(self.parse_expr()?);
                            if !self.match_token(&TokenKind::Comma) {
                                break;
                            }
                        }
                    }
                    self.match_token(&TokenKind::RParen);
                    let span = expr.span().clone();
                    expr = Expr::Call { callee: Box::new(expr), args, span };
                }
                Ok(expr)
            }
            TokenKind::LParen => {
                let e = self.parse_expr()?;
                self.match_token(&TokenKind::RParen);
                Ok(e)
            }
            TokenKind::LBrack => {
                let mut items = Vec::new();
                if !self.check(&TokenKind::RBrack) {
                    loop {
                        items.push(self.parse_expr()?);
                        if !self.match_token(&TokenKind::Comma) {
                            break;
                        }
                    }
                }
                self.match_token(&TokenKind::RBrack);
                Ok(Expr::List(items, t.span))
            }
            _ => Err(format!("unexpected token in expression at line {}", t.span.line)),
        }
    }
}

impl Expr {
    pub fn span(&self) -> &Span {
        match self {
            Expr::Int(_, s) => s,
            Expr::Num(_, s) => s,
            Expr::Str(_, s) => s,
            Expr::Bool(_, s) => s,
            Expr::Null(s) => s,
            Expr::Name(_, s) => s,
            Expr::Binary { span, .. } => span,
            Expr::Unary { span, .. } => span,
            Expr::Call { span, .. } => span,
            Expr::Pipe { span, .. } => span,
            Expr::List(_, s) => s,
        }
    }
}
