use abuya_lexer::{
    EffectKind, EffectMarker, Keyword, OwnershipMarker, Phase1Token, Phase1TokenKind, SourceSpan,
    Span, Token, TokenKind,
};
use serde::{Deserialize, Serialize};

// ============================================================================
// Phase 1 Formal AST & Pratt Expression Parser
// ============================================================================

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TypeExpr {
    pub name: String,
    pub generic_args: Vec<TypeExpr>,
    pub ownership: Option<OwnershipMarker>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Phase1Param {
    pub ownership: Option<OwnershipMarker>,
    pub name: String,
    pub ty: TypeExpr,
    pub span: SourceSpan,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TypeVariant {
    pub name: String,
    pub fields: Vec<TypeExpr>,
    pub span: SourceSpan,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Phase1Pattern {
    Wildcard(SourceSpan),
    Ident(String, SourceSpan),
    IntLit(i64, SourceSpan),
    StrLit(String, SourceSpan),
    BoolLit(bool, SourceSpan),
    Constructor {
        name: String,
        args: Vec<Phase1Pattern>,
        span: SourceSpan,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PatternArm {
    pub pattern: Phase1Pattern,
    pub guard: Option<Phase1Expr>,
    pub body: Phase1Expr,
    pub span: SourceSpan,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Phase1Expr {
    Int(i64, SourceSpan),
    Float(f64, SourceSpan),
    Str(String, SourceSpan),
    Bool(bool, SourceSpan),
    Ident(String, SourceSpan),
    Array(Vec<Phase1Expr>, SourceSpan),
    Unary {
        op: String,
        expr: Box<Phase1Expr>,
        span: SourceSpan,
    },
    MorphExpr {
        marker: OwnershipMarker,
        expr: Box<Phase1Expr>,
        span: SourceSpan,
    },
    Binary {
        op: String,
        left: Box<Phase1Expr>,
        right: Box<Phase1Expr>,
        span: SourceSpan,
    },
    Assign {
        op: String,
        target: Box<Phase1Expr>,
        value: Box<Phase1Expr>,
        span: SourceSpan,
    },
    Pipe {
        left: Box<Phase1Expr>,
        right: Box<Phase1Expr>,
        span: SourceSpan,
    },
    Call {
        callee: Box<Phase1Expr>,
        args: Vec<Phase1Expr>,
        span: SourceSpan,
    },
    Field {
        target: Box<Phase1Expr>,
        field: String,
        span: SourceSpan,
    },
    Index {
        target: Box<Phase1Expr>,
        index: Box<Phase1Expr>,
        span: SourceSpan,
    },
    Match {
        subject: Box<Phase1Expr>,
        arms: Vec<PatternArm>,
        span: SourceSpan,
    },
    ResultOk {
        value: Box<Phase1Expr>,
        span: SourceSpan,
    },
    ResultErr {
        value: Box<Phase1Expr>,
        span: SourceSpan,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Phase1Stmt {
    Binding {
        ownership: Option<OwnershipMarker>,
        name: String,
        ty: Option<TypeExpr>,
        value: Phase1Expr,
        span: SourceSpan,
    },
    AssignStmt {
        op: String,
        target: Phase1Expr,
        value: Phase1Expr,
        span: SourceSpan,
    },
    Conditional {
        cond: Phase1Expr,
        then_block: Vec<Phase1Stmt>,
        else_block: Option<Vec<Phase1Stmt>>,
        span: SourceSpan,
    },
    While {
        cond: Phase1Expr,
        body: Vec<Phase1Stmt>,
        span: SourceSpan,
    },
    For {
        var: String,
        iterable: Phase1Expr,
        body: Vec<Phase1Stmt>,
        span: SourceSpan,
    },
    Repeat {
        count: Phase1Expr,
        body: Vec<Phase1Stmt>,
        span: SourceSpan,
    },
    Return {
        value: Option<Phase1Expr>,
        span: SourceSpan,
    },
    Yield {
        value: Phase1Expr,
        span: SourceSpan,
    },
    ExprStmt {
        expr: Phase1Expr,
        span: SourceSpan,
    },
    Block(Vec<Phase1Stmt>, SourceSpan),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum ModuleItem {
    Import {
        path: Vec<String>,
        alias: Option<String>,
        span: SourceSpan,
    },
    TypeDecl {
        name: String,
        type_params: Vec<String>,
        variants: Vec<TypeVariant>,
        span: SourceSpan,
    },
    FuncDecl {
        name: String,
        params: Vec<Phase1Param>,
        return_type: Option<TypeExpr>,
        effects: Vec<EffectKind>,
        body: Vec<Phase1Stmt>,
        is_coroutine: bool,
        span: SourceSpan,
    },
    ConstDecl {
        name: String,
        ty: TypeExpr,
        value: Phase1Expr,
        span: SourceSpan,
    },
    Stmt(Phase1Stmt),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Phase1Program {
    pub items: Vec<ModuleItem>,
}

pub struct Phase1Parser {
    tokens: Vec<Phase1Token>,
    pos: usize,
}

impl Phase1Parser {
    pub fn new(tokens: Vec<Phase1Token>) -> Self {
        Self { tokens, pos: 0 }
    }

    fn peek(&self) -> &Phase1Token {
        &self.tokens[self.pos.min(self.tokens.len().saturating_sub(1))]
    }

    fn peek_next(&self) -> Option<&Phase1Token> {
        self.tokens.get(self.pos + 1)
    }

    fn is_eof(&self) -> bool {
        matches!(self.peek().kind, Phase1TokenKind::Eof)
    }

    fn advance(&mut self) -> Phase1Token {
        let tok = self.peek().clone();
        if !self.is_eof() {
            self.pos += 1;
        }
        tok
    }

    fn check_kw(&self, kw: &Keyword) -> bool {
        matches!(&self.peek().kind, Phase1TokenKind::Keyword(k) if k == kw)
    }

    fn match_kw(&mut self, kw: &Keyword) -> bool {
        if self.check_kw(kw) {
            self.advance();
            true
        } else {
            false
        }
    }

    fn check_kind(&self, kind: &Phase1TokenKind) -> bool {
        &self.peek().kind == kind
    }

    fn expect_kind(&mut self, kind: &Phase1TokenKind, msg: &str) -> Result<Phase1Token, String> {
        if self.check_kind(kind) {
            Ok(self.advance())
        } else {
            let p = self.peek();
            Err(format!("{} (found '{}' at line {}, col {})", msg, p.morph.lexeme, p.morph.source_span.line, p.morph.source_span.col))
        }
    }

    fn expect_ident(&mut self, msg: &str) -> Result<(String, SourceSpan), String> {
        let t = self.advance();
        match t.kind {
            Phase1TokenKind::Ident(s) => Ok((s, t.morph.source_span)),
            Phase1TokenKind::Keyword(Keyword::Yie) => Ok(("Yie".to_string(), t.morph.source_span)),
            Phase1TokenKind::Keyword(Keyword::Ketho) => Ok(("Ketho".to_string(), t.morph.source_span)),
            _ => Err(format!("{} (found '{}' at line {}, col {})", msg, t.morph.lexeme, t.morph.source_span.line, t.morph.source_span.col)),
        }
    }

    pub fn parse_program(&mut self) -> Result<Phase1Program, String> {
        let mut items = Vec::new();
        while !self.is_eof() {
            items.push(self.parse_module_item()?);
        }
        Ok(Phase1Program { items })
    }

    fn parse_module_item(&mut self) -> Result<ModuleItem, String> {
        if self.check_kw(&Keyword::Import) {
            return self.parse_import();
        }
        if self.check_kw(&Keyword::Type) {
            return self.parse_type_decl();
        }
        if self.check_kw(&Keyword::Function) {
            return self.parse_func_decl(false);
        }
        if self.check_kw(&Keyword::Miyo) {
            return self.parse_func_decl(true);
        }
        Ok(ModuleItem::Stmt(self.parse_stmt()?))
    }

    fn parse_import(&mut self) -> Result<ModuleItem, String> {
        let start = self.advance().morph.source_span;
        let mut path = Vec::new();
        let (first, _) = self.expect_ident("expected module name after 'import'")?;
        path.push(first);
        while self.check_kind(&Phase1TokenKind::Dot) {
            self.advance();
            let (seg, _) = self.expect_ident("expected identifier after '.' in module path")?;
            path.push(seg);
        }
        let alias = if self.match_kw(&Keyword::As) {
            Some(self.expect_ident("expected alias after 'as'")?.0)
        } else {
            None
        };
        self.expect_kind(&Phase1TokenKind::Semi, "expected ';' after import declaration")?;
        Ok(ModuleItem::Import { path, alias, span: start })
    }

    fn parse_type_decl(&mut self) -> Result<ModuleItem, String> {
        let start = self.advance().morph.source_span;
        let (name, _) = self.expect_ident("expected type name after 'type'")?;
        let mut type_params = Vec::new();
        if self.check_kind(&Phase1TokenKind::Lt) {
            self.advance();
            while !self.check_kind(&Phase1TokenKind::Gt) && !self.is_eof() {
                if !type_params.is_empty() {
                    self.expect_kind(&Phase1TokenKind::Comma, "expected ',' between generic type parameters")?;
                }
                type_params.push(self.expect_ident("expected generic type parameter")?.0);
            }
            self.expect_kind(&Phase1TokenKind::Gt, "expected '>' closing generic parameters")?;
        }
        self.expect_kind(&Phase1TokenKind::Assign, "expected '=' in type declaration")?;
        let mut variants = Vec::new();
        loop {
            let (v_name, v_span) = self.expect_ident("expected variant name")?;
            let mut fields = Vec::new();
            if self.check_kind(&Phase1TokenKind::LParen) {
                self.advance();
                if !self.check_kind(&Phase1TokenKind::RParen) {
                    loop {
                        fields.push(self.parse_type_expr()?);
                        if self.check_kind(&Phase1TokenKind::Comma) {
                            self.advance();
                        } else {
                            break;
                        }
                    }
                }
                self.expect_kind(&Phase1TokenKind::RParen, "expected ')' after variant fields")?;
            }
            variants.push(TypeVariant { name: v_name, fields, span: v_span });
            if self.check_kind(&Phase1TokenKind::Pipe) {
                self.advance();
            } else {
                break;
            }
        }
        let _ = self.check_kind(&Phase1TokenKind::Semi) && { self.advance(); true };
        Ok(ModuleItem::TypeDecl { name, type_params, variants, span: start })
    }

    fn parse_type_expr(&mut self) -> Result<TypeExpr, String> {
        let ownership = if let Phase1TokenKind::Ownership(m) = self.peek().kind {
            self.advance();
            Some(m)
        } else {
            None
        };
        let (name, _) = self.expect_ident("expected type name")?;
        let mut generic_args = Vec::new();
        if self.check_kind(&Phase1TokenKind::Lt) {
            self.advance();
            while !self.check_kind(&Phase1TokenKind::Gt) && !self.is_eof() {
                if !generic_args.is_empty() {
                    self.expect_kind(&Phase1TokenKind::Comma, "expected ',' in generic type list")?;
                }
                generic_args.push(self.parse_type_expr()?);
            }
            self.expect_kind(&Phase1TokenKind::Gt, "expected '>' closing generic type arguments")?;
        }
        Ok(TypeExpr { name, generic_args, ownership })
    }

    fn parse_func_decl(&mut self, is_coroutine: bool) -> Result<ModuleItem, String> {
        let start = self.advance().morph.source_span;
        let (name, _) = self.expect_ident("expected function/coroutine name")?;
        self.expect_kind(&Phase1TokenKind::LParen, "expected '(' after function name")?;
        let mut params = Vec::new();
        if !self.check_kind(&Phase1TokenKind::RParen) {
            loop {
                let p_start = self.peek().morph.source_span.clone();
                let ownership = if let Phase1TokenKind::Ownership(m) = self.peek().kind {
                    self.advance();
                    Some(m)
                } else {
                    None
                };
                let (p_name, _) = self.expect_ident("expected parameter name")?;
                self.expect_kind(&Phase1TokenKind::Colon, "expected ':' before parameter type")?;
                let ty = self.parse_type_expr()?;
                params.push(Phase1Param { ownership, name: p_name, ty, span: p_start });
                if self.check_kind(&Phase1TokenKind::Comma) {
                    self.advance();
                } else {
                    break;
                }
            }
        }
        self.expect_kind(&Phase1TokenKind::RParen, "expected ')' after parameter list")?;
        let return_type = if self.check_kind(&Phase1TokenKind::Arrow) {
            self.advance();
            Some(self.parse_type_expr()?)
        } else {
            None
        };
        let effects = if let Phase1TokenKind::Effect(EffectMarker { effects }) = &self.peek().kind {
            let eff = effects.clone();
            self.advance();
            eff
        } else {
            Vec::new()
        };
        let body = self.parse_block()?;
        Ok(ModuleItem::FuncDecl {
            name,
            params,
            return_type,
            effects,
            body,
            is_coroutine,
            span: start,
        })
    }

    fn parse_block(&mut self) -> Result<Vec<Phase1Stmt>, String> {
        self.expect_kind(&Phase1TokenKind::LBrace, "expected '{' to start block")?;
        let mut stmts = Vec::new();
        while !self.check_kind(&Phase1TokenKind::RBrace) && !self.is_eof() {
            stmts.push(self.parse_stmt()?);
        }
        self.expect_kind(&Phase1TokenKind::RBrace, "expected '}' to close block")?;
        Ok(stmts)
    }

    fn parse_stmt(&mut self) -> Result<Phase1Stmt, String> {
        if self.check_kind(&Phase1TokenKind::LBrace) {
            let span = self.peek().morph.source_span.clone();
            return Ok(Phase1Stmt::Block(self.parse_block()?, span));
        }
        if self.check_kw(&Keyword::Chwech) {
            let start = self.advance().morph.source_span;
            let ownership = if let Phase1TokenKind::Ownership(m) = self.peek().kind {
                self.advance();
                Some(m)
            } else {
                None
            };
            let (name, _) = self.expect_ident("expected variable name after 'chwech'")?;
            let ty = if self.check_kind(&Phase1TokenKind::Colon) {
                self.advance();
                Some(self.parse_type_expr()?)
            } else {
                None
            };
            self.expect_kind(&Phase1TokenKind::Assign, "expected '=' in 'chwech' binding")?;
            let value = self.parse_expr()?;
            self.expect_kind(&Phase1TokenKind::Semi, "expected ';' after binding statement")?;
            return Ok(Phase1Stmt::Binding { ownership, name, ty, value, span: start });
        }
        if self.check_kw(&Keyword::Nyiso) {
            // Disambiguate conditional `nyiso expr { stmts }` vs match expression `nyiso expr { pat => expr, }`
            let start = self.advance().morph.source_span;
            let subject = self.parse_expr()?;
            if self.is_match_block_ahead() {
                let arms = self.parse_match_arms()?;
                let _ = self.check_kind(&Phase1TokenKind::Semi) && { self.advance(); true };
                let expr = Phase1Expr::Match {
                    subject: Box::new(subject),
                    arms,
                    span: start.clone(),
                };
                return Ok(Phase1Stmt::ExprStmt { expr, span: start });
            } else {
                let then_block = self.parse_block()?;
                let else_block = if self.match_kw(&Keyword::Else) {
                    Some(self.parse_block()?)
                } else {
                    None
                };
                return Ok(Phase1Stmt::Conditional {
                    cond: subject,
                    then_block,
                    else_block,
                    span: start,
                });
            }
        }
        if self.check_kw(&Keyword::While) {
            let start = self.advance().morph.source_span;
            let cond = self.parse_expr()?;
            let body = self.parse_block()?;
            return Ok(Phase1Stmt::While { cond, body, span: start });
        }
        if self.check_kw(&Keyword::For) {
            let start = self.advance().morph.source_span;
            let (var, _) = self.expect_ident("expected loop variable after 'for'")?;
            if !self.match_kw(&Keyword::In) {
                return Err(format!("expected 'in' after loop variable at line {}", start.line));
            }
            let iterable = self.parse_expr()?;
            let body = self.parse_block()?;
            return Ok(Phase1Stmt::For { var, iterable, body, span: start });
        }
        if self.check_kw(&Keyword::Repeat) {
            let start = self.advance().morph.source_span;
            let count = self.parse_expr()?;
            if !self.match_kw(&Keyword::Times) {
                return Err(format!("expected 'times' after repeat count at line {}", start.line));
            }
            let body = self.parse_block()?;
            return Ok(Phase1Stmt::Repeat { count, body, span: start });
        }
        if self.check_kw(&Keyword::Dwoko) {
            let start = self.advance().morph.source_span;
            let value = if self.check_kind(&Phase1TokenKind::Semi) {
                None
            } else {
                Some(self.parse_expr()?)
            };
            self.expect_kind(&Phase1TokenKind::Semi, "expected ';' after 'dwoko'")?;
            return Ok(Phase1Stmt::Return { value, span: start });
        }
        if self.check_kw(&Keyword::Yield) {
            let start = self.advance().morph.source_span;
            let value = self.parse_expr()?;
            self.expect_kind(&Phase1TokenKind::Semi, "expected ';' after 'yield'")?;
            return Ok(Phase1Stmt::Yield { value, span: start });
        }

        let expr = self.parse_expr()?;
        let span = expr.span().clone();
        self.expect_kind(&Phase1TokenKind::Semi, "expected ';' after statement")?;
        if let Phase1Expr::Assign { op, target, value, .. } = expr {
            Ok(Phase1Stmt::AssignStmt { op, target: *target, value: *value, span })
        } else {
            Ok(Phase1Stmt::ExprStmt { expr, span })
        }
    }

    fn is_match_block_ahead(&self) -> bool {
        if !self.check_kind(&Phase1TokenKind::LBrace) {
            return false;
        }
        // Scan forward at brace depth 1 for top-level '=>' before matching '}'
        let mut depth = 0usize;
        let mut j = self.pos;
        while j < self.tokens.len() {
            match self.tokens[j].kind {
                Phase1TokenKind::LBrace => depth += 1,
                Phase1TokenKind::RBrace => {
                    if depth <= 1 {
                        return false;
                    }
                    depth -= 1;
                }
                Phase1TokenKind::FatArrow if depth == 1 => return true,
                Phase1TokenKind::Semi if depth == 1 => return false,
                Phase1TokenKind::Eof => return false,
                _ => {}
            }
            j += 1;
        }
        false
    }

    fn parse_match_arms(&mut self) -> Result<Vec<PatternArm>, String> {
        self.expect_kind(&Phase1TokenKind::LBrace, "expected '{' in match expression")?;
        let mut arms = Vec::new();
        while !self.check_kind(&Phase1TokenKind::RBrace) && !self.is_eof() {
            let p_start = self.peek().morph.source_span.clone();
            let pattern = self.parse_pattern()?;
            let guard = if self.match_kw(&Keyword::If) {
                Some(self.parse_expr()?)
            } else {
                None
            };
            self.expect_kind(&Phase1TokenKind::FatArrow, "expected '=>' in match arm")?;
            let body = self.parse_expr()?;
            let _ = self.check_kind(&Phase1TokenKind::Comma) && { self.advance(); true };
            arms.push(PatternArm { pattern, guard, body, span: p_start });
        }
        self.expect_kind(&Phase1TokenKind::RBrace, "expected '}' closing match expression")?;
        Ok(arms)
    }

    fn parse_pattern(&mut self) -> Result<Phase1Pattern, String> {
        let t = self.advance();
        let span = t.morph.source_span.clone();
        match t.kind {
            Phase1TokenKind::Underscore => Ok(Phase1Pattern::Wildcard(span)),
            Phase1TokenKind::IntLit(v) => Ok(Phase1Pattern::IntLit(v, span)),
            Phase1TokenKind::StrLit(s) => Ok(Phase1Pattern::StrLit(s, span)),
            Phase1TokenKind::BoolLit(b) => Ok(Phase1Pattern::BoolLit(b, span)),
            Phase1TokenKind::Ident(name) => self.parse_pattern_after_ident(name, span),
            Phase1TokenKind::Keyword(Keyword::Yie) => self.parse_pattern_after_ident("Yie".to_string(), span),
            Phase1TokenKind::Keyword(Keyword::Ketho) => self.parse_pattern_after_ident("Ketho".to_string(), span),
            _ => Err(format!("invalid pattern '{}' at line {}", t.morph.lexeme, span.line)),
        }
    }

    fn parse_pattern_after_ident(&mut self, name: String, span: SourceSpan) -> Result<Phase1Pattern, String> {
        if self.check_kind(&Phase1TokenKind::LParen) {
            self.advance();
            let mut args = Vec::new();
            if !self.check_kind(&Phase1TokenKind::RParen) {
                loop {
                    args.push(self.parse_pattern()?);
                    if self.check_kind(&Phase1TokenKind::Comma) {
                        self.advance();
                    } else {
                        break;
                    }
                }
            }
            self.expect_kind(&Phase1TokenKind::RParen, "expected ')' in constructor pattern")?;
            Ok(Phase1Pattern::Constructor { name, args, span })
        } else {
            Ok(Phase1Pattern::Ident(name, span))
        }
    }

    // Pratt Expression Parser (Section 5 exact 10-level precedence table)
    pub fn parse_expr(&mut self) -> Result<Phase1Expr, String> {
        self.parse_pratt(0)
    }

    fn infix_binding_power(&self) -> Option<(u8, u8, &'static str, bool)> {
        // Returns (left_bp, right_bp, op_name, is_non_assoc)
        match &self.peek().kind {
            // Level 1: Right-associative assignment
            Phase1TokenKind::Assign => Some((2, 1, "=")),
            Phase1TokenKind::PlusAssign => Some((2, 1, "+=")),
            Phase1TokenKind::MinusAssign => Some((2, 1, "-=")),
            Phase1TokenKind::StarAssign => Some((2, 1, "*=")),
            Phase1TokenKind::SlashAssign => Some((2, 1, "/=")),
            // Level 2: Left-associative pipeline
            Phase1TokenKind::PipeOp => Some((3, 4, "|>")),
            // Level 3: Left-associative or
            Phase1TokenKind::Keyword(Keyword::Or) => Some((5, 6, "or")),
            // Level 4: Left-associative and
            Phase1TokenKind::Keyword(Keyword::And) => Some((7, 8, "and")),
            // Level 5: Non-associative equality
            Phase1TokenKind::Eq => Some((9, 10, "==")),
            Phase1TokenKind::NotEq => Some((9, 10, "!=")),
            // Level 6: Non-associative comparison
            Phase1TokenKind::Lt => Some((11, 12, "<")),
            Phase1TokenKind::Gt => Some((11, 12, ">")),
            Phase1TokenKind::Leq => Some((11, 12, "<=")),
            Phase1TokenKind::Geq => Some((11, 12, ">=")),
            // Level 7: Left-associative additive
            Phase1TokenKind::Plus => Some((13, 14, "+")),
            Phase1TokenKind::Minus => Some((13, 14, "-")),
            // Level 8: Left-associative multiplicative
            Phase1TokenKind::Star => Some((15, 16, "*")),
            Phase1TokenKind::Slash => Some((15, 16, "/")),
            Phase1TokenKind::Percent => Some((15, 16, "%")),
            _ => None,
        }
        .map(|(l, r, op)| {
            let non_assoc = matches!(op, "==" | "!=" | "<" | ">" | "<=" | ">=");
            (l, r, op, non_assoc)
        })
    }

    fn parse_pratt(&mut self, min_bp: u8) -> Result<Phase1Expr, String> {
        let mut lhs = self.parse_prefix_and_postfix()?;
        let mut last_non_assoc_bp: Option<u8> = None;

        while let Some((l_bp, r_bp, op, non_assoc)) = self.infix_binding_power() {
            if l_bp < min_bp {
                break;
            }
            if non_assoc && last_non_assoc_bp == Some(l_bp) {
                let sp = self.peek().morph.source_span.clone();
                return Err(format!("operator '{}' is non-associative at line {}, col {}", op, sp.line, sp.col));
            }
            self.advance();
            let rhs = self.parse_pratt(r_bp)?;
            let span = lhs.span().clone();
            lhs = match op {
                "=" | "+=" | "-=" | "*=" | "/=" => Phase1Expr::Assign {
                    op: op.to_string(),
                    target: Box::new(lhs),
                    value: Box::new(rhs),
                    span,
                },
                "|>" => Phase1Expr::Pipe {
                    left: Box::new(lhs),
                    right: Box::new(rhs),
                    span,
                },
                _ => Phase1Expr::Binary {
                    op: op.to_string(),
                    left: Box::new(lhs),
                    right: Box::new(rhs),
                    span,
                },
            };
            last_non_assoc_bp = if non_assoc { Some(l_bp) } else { None };
        }
        Ok(lhs)
    }

    fn parse_prefix_and_postfix(&mut self) -> Result<Phase1Expr, String> {
        let t = self.peek().clone();
        let mut expr = match t.kind {
            // Level 9: Right-associative unary & explicit morphological operators (^, &, &!)
            Phase1TokenKind::Ownership(marker) => {
                self.advance();
                let operand = self.parse_pratt(17)?;
                Phase1Expr::MorphExpr {
                    marker,
                    expr: Box::new(operand),
                    span: t.morph.source_span,
                }
            }
            Phase1TokenKind::Minus => {
                self.advance();
                let operand = self.parse_pratt(17)?;
                Phase1Expr::Unary {
                    op: "-".to_string(),
                    expr: Box::new(operand),
                    span: t.morph.source_span,
                }
            }
            Phase1TokenKind::Keyword(Keyword::Not) => {
                self.advance();
                let operand = self.parse_pratt(17)?;
                Phase1Expr::Unary {
                    op: "not".to_string(),
                    expr: Box::new(operand),
                    span: t.morph.source_span,
                }
            }
            Phase1TokenKind::IntLit(v) => {
                self.advance();
                Phase1Expr::Int(v, t.morph.source_span)
            }
            Phase1TokenKind::FloatLit(v) => {
                self.advance();
                Phase1Expr::Float(v, t.morph.source_span)
            }
            Phase1TokenKind::StrLit(s) => {
                self.advance();
                Phase1Expr::Str(s, t.morph.source_span)
            }
            Phase1TokenKind::BoolLit(b) => {
                self.advance();
                Phase1Expr::Bool(b, t.morph.source_span)
            }
            Phase1TokenKind::Ident(s) => {
                self.advance();
                Phase1Expr::Ident(s, t.morph.source_span)
            }
            Phase1TokenKind::Keyword(Keyword::Yie) => {
                self.advance();
                self.expect_kind(&Phase1TokenKind::LParen, "expected '(' after 'Yie'")?;
                let val = self.parse_expr()?;
                self.expect_kind(&Phase1TokenKind::RParen, "expected ')' after 'Yie' value")?;
                Phase1Expr::ResultOk { value: Box::new(val), span: t.morph.source_span }
            }
            Phase1TokenKind::Keyword(Keyword::Ketho) => {
                self.advance();
                self.expect_kind(&Phase1TokenKind::LParen, "expected '(' after 'Ketho'")?;
                let val = self.parse_expr()?;
                self.expect_kind(&Phase1TokenKind::RParen, "expected ')' after 'Ketho' error")?;
                Phase1Expr::ResultErr { value: Box::new(val), span: t.morph.source_span }
            }
            Phase1TokenKind::Keyword(Keyword::Nyiso) => {
                self.advance();
                let subject = self.parse_expr()?;
                let arms = self.parse_match_arms()?;
                Phase1Expr::Match {
                    subject: Box::new(subject),
                    arms,
                    span: t.morph.source_span,
                }
            }
            Phase1TokenKind::LParen => {
                self.advance();
                let inner = self.parse_expr()?;
                self.expect_kind(&Phase1TokenKind::RParen, "expected ')' after expression")?;
                inner
            }
            Phase1TokenKind::LBrack => {
                self.advance();
                let mut items = Vec::new();
                if !self.check_kind(&Phase1TokenKind::RBrack) {
                    loop {
                        items.push(self.parse_expr()?);
                        if self.check_kind(&Phase1TokenKind::Comma) {
                            self.advance();
                        } else {
                            break;
                        }
                    }
                }
                self.expect_kind(&Phase1TokenKind::RBrack, "expected ']' closing array literal")?;
                Phase1Expr::Array(items, t.morph.source_span)
            }
            _ => {
                return Err(format!(
                    "unexpected token '{}' at line {}, col {}",
                    t.morph.lexeme, t.morph.source_span.line, t.morph.source_span.col
                ));
            }
        };

        // Level 10: Postfix call, field access, indexing
        loop {
            if self.check_kind(&Phase1TokenKind::LParen) {
                self.advance();
                let mut args = Vec::new();
                if !self.check_kind(&Phase1TokenKind::RParen) {
                    loop {
                        args.push(self.parse_expr()?);
                        if self.check_kind(&Phase1TokenKind::Comma) {
                            self.advance();
                        } else {
                            break;
                        }
                    }
                }
                self.expect_kind(&Phase1TokenKind::RParen, "expected ')' closing call arguments")?;
                let span = expr.span().clone();
                expr = Phase1Expr::Call { callee: Box::new(expr), args, span };
            } else if self.check_kind(&Phase1TokenKind::Dot) {
                self.advance();
                let (field, _) = self.expect_ident("expected field name after '.'")?;
                let span = expr.span().clone();
                expr = Phase1Expr::Field { target: Box::new(expr), field, span };
            } else if self.check_kind(&Phase1TokenKind::LBrack) {
                self.advance();
                let index = self.parse_expr()?;
                self.expect_kind(&Phase1TokenKind::RBrack, "expected ']' closing index")?;
                let span = expr.span().clone();
                expr = Phase1Expr::Index {
                    target: Box::new(expr),
                    index: Box::new(index),
                    span,
                };
            } else {
                break;
            }
        }
        let _ = self.peek_next();
        Ok(expr)
    }
}

impl Phase1Expr {
    pub fn span(&self) -> &SourceSpan {
        match self {
            Phase1Expr::Int(_, s) => s,
            Phase1Expr::Float(_, s) => s,
            Phase1Expr::Str(_, s) => s,
            Phase1Expr::Bool(_, s) => s,
            Phase1Expr::Ident(_, s) => s,
            Phase1Expr::Array(_, s) => s,
            Phase1Expr::Unary { span, .. } => span,
            Phase1Expr::MorphExpr { span, .. } => span,
            Phase1Expr::Binary { span, .. } => span,
            Phase1Expr::Assign { span, .. } => span,
            Phase1Expr::Pipe { span, .. } => span,
            Phase1Expr::Call { span, .. } => span,
            Phase1Expr::Field { span, .. } => span,
            Phase1Expr::Index { span, .. } => span,
            Phase1Expr::Match { span, .. } => span,
            Phase1Expr::ResultOk { span, .. } => span,
            Phase1Expr::ResultErr { span, .. } => span,
        }
    }
}

// ============================================================================
// Legacy 0.2.0-dholuo Parser API preserved for existing workspace crates
// ============================================================================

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
                    if let TokenKind::Ident(ref s) = rt.kind { Some(s.clone()) } else { None }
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
            let stmt = self.parse_stmt()?;
            stmts.push(stmt);
            break;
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
