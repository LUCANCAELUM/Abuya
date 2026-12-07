use abuya_hir::HirModule;
use abuya_lexer::Span;
use serde::{Serialize, Deserialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Type {
    Int,
    Num,
    Str,
    Bool,
    Null,
    Function(Vec<Type>, Box<Type>),
    List(Box<Type>),
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Diagnostic {
    pub level: String, // "error" or "warning"
    pub message_dholuo: String,
    pub gloss_english: String,
    pub span: Span,
}

pub struct SemaContext {
    pub diagnostics: Vec<Diagnostic>,
    pub symbol_table: std::collections::HashMap<String, Type>,
}

impl SemaContext {
    pub fn new() -> Self {
        Self {
            diagnostics: Vec::new(),
            symbol_table: std::collections::HashMap::new(),
        }
    }

    pub fn report_error(&mut self, luo: &str, eng: &str, span: Span) {
        self.diagnostics.push(Diagnostic {
            level: "error".to_string(),
            message_dholuo: luo.to_string(),
            gloss_english: eng.to_string(),
            span,
        });
    }

    pub fn check_module(&mut self, _module: &HirModule) {
        // Semantic analysis pass: type checking, borrow & effect validation
    }
}

pub fn analyze_module(module: &HirModule) -> Result<Vec<Diagnostic>, Vec<Diagnostic>> {
    let mut ctx = SemaContext::new();
    ctx.check_module(module);
    if ctx.diagnostics.is_empty() {
        Ok(vec![])
    } else {
        Err(ctx.diagnostics)
    }
}
