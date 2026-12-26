use abuya_hir::HirModule;
use abuya_lexer::{EffectKind, OwnershipMarker, SourceSpan, Span};
use abuya_parser::{
    ModuleItem, Phase1Expr, Phase1Pattern, Phase1Program, Phase1Stmt, TypeExpr,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

// ============================================================================
// Phase 1 Hybrid Type System, Ownership/Borrowing & Effect Semantics
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Phase1Type {
    I8,
    I16,
    I32,
    I64,
    I128,
    U8,
    U16,
    U32,
    U64,
    U128,
    F32,
    F64,
    Bool,
    Char,
    String,
    Unit,
    Never,
    Array(Box<Phase1Type>),
    Slice(Box<Phase1Type>),
    List(Box<Phase1Type>),
    Map(Box<Phase1Type>, Box<Phase1Type>),
    Set(Box<Phase1Type>),
    Tuple(Vec<Phase1Type>),
    Option(Box<Phase1Type>),
    Result(Box<Phase1Type>, Box<Phase1Type>),
    Stream(Box<Phase1Type>),
    Actor(Box<Phase1Type>),
    Adt(String, Vec<Phase1Type>),
    Func {
        params: Vec<(Option<OwnershipMarker>, Phase1Type)>,
        ret: Box<Phase1Type>,
        effects: Vec<EffectKind>,
    },
    Generic(String),
    Unknown,
}

impl Phase1Type {
    pub fn is_copy(&self) -> bool {
        matches!(
            self,
            Phase1Type::I8
                | Phase1Type::I16
                | Phase1Type::I32
                | Phase1Type::I64
                | Phase1Type::I128
                | Phase1Type::U8
                | Phase1Type::U16
                | Phase1Type::U32
                | Phase1Type::U64
                | Phase1Type::U128
                | Phase1Type::F32
                | Phase1Type::F64
                | Phase1Type::Bool
                | Phase1Type::Char
                | Phase1Type::Unit
                | Phase1Type::Never
        )
    }

    pub fn from_type_expr(te: &TypeExpr) -> Self {
        let args: Vec<Phase1Type> = te.generic_args.iter().map(Self::from_type_expr).collect();
        match te.name.as_str() {
            "I8" => Phase1Type::I8,
            "I16" => Phase1Type::I16,
            "I32" => Phase1Type::I32,
            "I64" => Phase1Type::I64,
            "I128" => Phase1Type::I128,
            "U8" => Phase1Type::U8,
            "U16" => Phase1Type::U16,
            "U32" => Phase1Type::U32,
            "U64" => Phase1Type::U64,
            "U128" => Phase1Type::U128,
            "F32" => Phase1Type::F32,
            "F64" => Phase1Type::F64,
            "Bool" => Phase1Type::Bool,
            "Char" => Phase1Type::Char,
            "String" => Phase1Type::String,
            "Unit" => Phase1Type::Unit,
            "Never" => Phase1Type::Never,
            "Array" => Phase1Type::Array(Box::new(args.into_iter().next().unwrap_or(Phase1Type::Unknown))),
            "Slice" => Phase1Type::Slice(Box::new(args.into_iter().next().unwrap_or(Phase1Type::Unknown))),
            "List" => Phase1Type::List(Box::new(args.into_iter().next().unwrap_or(Phase1Type::Unknown))),
            "Map" => {
                let mut it = args.into_iter();
                let k = it.next().unwrap_or(Phase1Type::Unknown);
                let v = it.next().unwrap_or(Phase1Type::Unknown);
                Phase1Type::Map(Box::new(k), Box::new(v))
            }
            "Set" => Phase1Type::Set(Box::new(args.into_iter().next().unwrap_or(Phase1Type::Unknown))),
            "Tuple" => Phase1Type::Tuple(args),
            "Option" => Phase1Type::Option(Box::new(args.into_iter().next().unwrap_or(Phase1Type::Unknown))),
            "Result" => {
                let mut it = args.into_iter();
                let ok = it.next().unwrap_or(Phase1Type::Unknown);
                let err = it.next().unwrap_or(Phase1Type::Unknown);
                Phase1Type::Result(Box::new(ok), Box::new(err))
            }
            "Stream" => Phase1Type::Stream(Box::new(args.into_iter().next().unwrap_or(Phase1Type::Unknown))),
            "Actor" => Phase1Type::Actor(Box::new(args.into_iter().next().unwrap_or(Phase1Type::Unknown))),
            other => Phase1Type::Adt(other.to_string(), args),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum OwnershipState {
    Owned,
    Moved { at_line: usize },
    SharedBorrowed { count: usize, lifetime: usize },
    ExclusiveBorrowed { lifetime: usize },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BindingInfo {
    pub ty: Phase1Type,
    pub ownership: OwnershipState,
    pub scope_depth: usize,
    pub is_mutable_binding: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Phase1Diagnostic {
    pub level: String,
    pub code: String,
    pub message: String,
    pub span: SourceSpan,
}

/// Typing Environment Γ ; Ω ; Λ ⊢ e : T ! ε
pub struct Phase1Analyzer {
    pub gamma: Vec<HashMap<String, BindingInfo>>,
    pub adt_variants: HashMap<String, Vec<String>>,
    pub diagnostics: Vec<Phase1Diagnostic>,
    pub active_effects: Vec<EffectKind>,
    pub current_lifetime: usize,
}

impl Phase1Analyzer {
    pub fn new() -> Self {
        let mut adt_variants = HashMap::new();
        adt_variants.insert("Result".to_string(), vec!["Yie".to_string(), "Ketho".to_string()]);
        adt_variants.insert("Option".to_string(), vec!["Some".to_string(), "None".to_string()]);
        Self {
            gamma: vec![HashMap::new()],
            adt_variants,
            diagnostics: Vec::new(),
            active_effects: vec![EffectKind::Pure],
            current_lifetime: 0,
        }
    }

    fn err(&mut self, code: &str, msg: String, span: SourceSpan) {
        self.diagnostics.push(Phase1Diagnostic {
            level: "error".to_string(),
            code: code.to_string(),
            message: msg,
            span,
        });
    }

    fn push_scope(&mut self) {
        self.gamma.push(HashMap::new());
        self.current_lifetime += 1;
    }

    fn pop_scope(&mut self) {
        self.gamma.pop();
        self.current_lifetime = self.current_lifetime.saturating_sub(1);
    }

    fn lookup_mut(&mut self, name: &str) -> Option<&mut BindingInfo> {
        for scope in self.gamma.iter_mut().rev() {
            if let Some(b) = scope.get_mut(name) {
                return Some(b);
            }
        }
        None
    }

    fn lookup(&self, name: &str) -> Option<&BindingInfo> {
        for scope in self.gamma.iter().rev() {
            if let Some(b) = scope.get(name) {
                return Some(b);
            }
        }
        None
    }

    pub fn check_program(&mut self, prog: &Phase1Program) -> Result<(), Vec<Phase1Diagnostic>> {
        for item in &prog.items {
            if let ModuleItem::TypeDecl { name, variants, .. } = item {
                let vnames = variants.iter().map(|v| v.name.clone()).collect();
                self.adt_variants.insert(name.clone(), vnames);
            } else if let ModuleItem::FuncDecl {
                name,
                params,
                return_type,
                effects,
                ..
            } = item
            {
                let ty = Phase1Type::Func {
                    params: params
                        .iter()
                        .map(|p| (p.ownership, Phase1Type::from_type_expr(&p.ty)))
                        .collect(),
                    ret: Box::new(
                        return_type
                            .as_ref()
                            .map(Phase1Type::from_type_expr)
                            .unwrap_or(Phase1Type::Unit),
                    ),
                    effects: effects.clone(),
                };
                if let Some(top) = self.gamma.last_mut() {
                    top.insert(
                        name.clone(),
                        BindingInfo {
                            ty,
                            ownership: OwnershipState::Owned,
                            scope_depth: 0,
                            is_mutable_binding: false,
                        },
                    );
                }
            }
        }

        for item in &prog.items {
            self.check_module_item(item);
        }

        if self.diagnostics.is_empty() {
            Ok(())
        } else {
            Err(self.diagnostics.clone())
        }
    }

    fn check_module_item(&mut self, item: &ModuleItem) {
        match item {
            ModuleItem::FuncDecl { params, effects, body, .. } => {
                let saved_effects = self.active_effects.clone();
                self.active_effects = if effects.is_empty() {
                    vec![EffectKind::Pure]
                } else {
                    effects.clone()
                };
                self.push_scope();
                let depth = self.gamma.len() - 1;
                for p in params {
                    let is_mut = matches!(p.ownership, Some(OwnershipMarker::ExclusiveBorrow) | Some(OwnershipMarker::Owned));
                    let own = match p.ownership {
                        Some(OwnershipMarker::SharedBorrow) => OwnershipState::SharedBorrowed {
                            count: 1,
                            lifetime: self.current_lifetime,
                        },
                        Some(OwnershipMarker::ExclusiveBorrow) => OwnershipState::ExclusiveBorrowed {
                            lifetime: self.current_lifetime,
                        },
                        _ => OwnershipState::Owned,
                    };
                    if let Some(top) = self.gamma.last_mut() {
                        top.insert(
                            p.name.clone(),
                            BindingInfo {
                                ty: Phase1Type::from_type_expr(&p.ty),
                                ownership: own,
                                scope_depth: depth,
                                is_mutable_binding: is_mut,
                            },
                        );
                    }
                }
                for stmt in body {
                    self.check_stmt(stmt);
                }
                self.pop_scope();
                self.active_effects = saved_effects;
            }
            ModuleItem::Stmt(s) => self.check_stmt(s),
            _ => {}
        }
    }

    fn check_stmt(&mut self, stmt: &Phase1Stmt) {
        match stmt {
            Phase1Stmt::Binding { ownership, name, ty, value, span } => {
                let (val_ty, _) = self.check_expr(value);
                let declared_ty = ty.as_ref().map(Phase1Type::from_type_expr).unwrap_or(val_ty);
                let depth = self.gamma.len() - 1;
                let is_mut = matches!(ownership, Some(OwnershipMarker::ExclusiveBorrow) | Some(OwnershipMarker::Owned) | None);
                if let Some(top) = self.gamma.last_mut() {
                    if top.contains_key(name) {
                        self.err("E_REDECL", format!("'{}' is already declared in this scope", name), span.clone());
                    } else {
                        top.insert(
                            name.clone(),
                            BindingInfo {
                                ty: declared_ty,
                                ownership: OwnershipState::Owned,
                                scope_depth: depth,
                                is_mutable_binding: is_mut,
                            },
                        );
                    }
                }
            }
            Phase1Stmt::AssignStmt { target, value, span, .. } => {
                if self.active_effects.contains(&EffectKind::Pure) && !self.active_effects.contains(&EffectKind::Mut) {
                    self.err(
                        "E_EFFECT_PURE",
                        "mutation inside a !{pure} context is forbidden without !{mut}".to_string(),
                        span.clone(),
                    );
                }
                if let Phase1Expr::Ident(name, _) = target {
                    if let Some(info) = self.lookup(name) {
                        match &info.ownership {
                            OwnershipState::Moved { at_line } => {
                                self.err(
                                    "E_USE_AFTER_MOVE",
                                    format!("cannot assign to moved value '{}' (moved at line {})", name, at_line),
                                    span.clone(),
                                );
                            }
                            OwnershipState::SharedBorrowed { .. } => {
                                self.err(
                                    "E_MUT_THROUGH_SHARED",
                                    format!("cannot mutate '{}' through a shared borrow (&)", name),
                                    span.clone(),
                                );
                            }
                            _ => {}
                        }
                    } else {
                        self.err("E_UNDEF", format!("undefined binding '{}'", name), span.clone());
                    }
                }
                self.check_expr(value);
            }
            Phase1Stmt::Conditional { cond, then_block, else_block, .. } => {
                let (cty, _) = self.check_expr(cond);
                if cty != Phase1Type::Bool && cty != Phase1Type::Unknown {
                    self.err(
                        "E_COND_TYPE",
                        format!("conditional expression must be Bool, found {:?}", cty),
                        cond.span().clone(),
                    );
                }
                self.push_scope();
                for s in then_block { self.check_stmt(s); }
                self.pop_scope();
                if let Some(eb) = else_block {
                    self.push_scope();
                    for s in eb { self.check_stmt(s); }
                    self.pop_scope();
                }
            }
            Phase1Stmt::While { cond, body, .. } => {
                self.check_expr(cond);
                self.push_scope();
                for s in body { self.check_stmt(s); }
                self.pop_scope();
            }
            Phase1Stmt::For { var, iterable, body, .. } => {
                self.check_expr(iterable);
                self.push_scope();
                let depth = self.gamma.len() - 1;
                if let Some(top) = self.gamma.last_mut() {
                    top.insert(
                        var.clone(),
                        BindingInfo {
                            ty: Phase1Type::Unknown,
                            ownership: OwnershipState::Owned,
                            scope_depth: depth,
                            is_mutable_binding: false,
                        },
                    );
                }
                for s in body { self.check_stmt(s); }
                self.pop_scope();
            }
            Phase1Stmt::Repeat { count, body, .. } => {
                self.check_expr(count);
                self.push_scope();
                for s in body { self.check_stmt(s); }
                self.pop_scope();
            }
            Phase1Stmt::Return { value, .. } => {
                if let Some(v) = value {
                    // Enforce no dangling reference outliving local owner
                    if let Phase1Expr::MorphExpr {
                        marker: OwnershipMarker::SharedBorrow | OwnershipMarker::ExclusiveBorrow,
                        expr: inner,
                        span,
                    } = v
                    {
                        if let Phase1Expr::Ident(nm, _) = inner.as_ref() {
                            if let Some(info) = self.lookup(nm) {
                                if info.scope_depth > 0 {
                                    self.err(
                                        "E_DANGLING_REF",
                                        format!("cannot return borrow of local binding '{}' that outlives its owner", nm),
                                        span.clone(),
                                    );
                                }
                            }
                        }
                    }
                    self.check_expr(v);
                }
            }
            Phase1Stmt::Yield { value, .. } => {
                self.check_expr(value);
            }
            Phase1Stmt::ExprStmt { expr, .. } => {
                self.check_expr(expr);
            }
            Phase1Stmt::Block(stmts, _) => {
                self.push_scope();
                for s in stmts { self.check_stmt(s); }
                self.pop_scope();
            }
        }
    }

    fn check_expr(&mut self, expr: &Phase1Expr) -> (Phase1Type, Vec<EffectKind>) {
        match expr {
            Phase1Expr::Int(_, _) => (Phase1Type::I64, vec![]),
            Phase1Expr::Float(_, _) => (Phase1Type::F64, vec![]),
            Phase1Expr::Str(_, _) => (Phase1Type::String, vec![]),
            Phase1Expr::Bool(_, _) => (Phase1Type::Bool, vec![]),
            Phase1Expr::Ident(name, span) => {
                if let Some(info) = self.lookup(name) {
                    if let OwnershipState::Moved { at_line } = info.ownership {
                        self.err(
                            "E_USE_AFTER_MOVE",
                            format!("use of moved value '{}' (previously moved at line {})", name, at_line),
                            span.clone(),
                        );
                    }
                    (info.ty.clone(), vec![])
                } else {
                    (Phase1Type::Unknown, vec![])
                }
            }
            Phase1Expr::MorphExpr { marker, expr: inner, span } => {
                if let Phase1Expr::Ident(name, _) = inner.as_ref() {
                    let lt = self.current_lifetime;
                    if let Some(info) = self.lookup_mut(name) {
                        match marker {
                            OwnershipMarker::Owned => {
                                match info.ownership {
                                    OwnershipState::Moved { at_line } => {
                                        self.err(
                                            "E_DOUBLE_MOVE",
                                            format!("cannot move '{}' twice (already moved at line {})", name, at_line),
                                            span.clone(),
                                        );
                                    }
                                    OwnershipState::SharedBorrowed { .. } | OwnershipState::ExclusiveBorrowed { .. } => {
                                        self.err(
                                            "E_MOVE_WHILE_BORROWED",
                                            format!("cannot move '{}' while it is borrowed", name),
                                            span.clone(),
                                        );
                                    }
                                    OwnershipState::Owned => {
                                        if !info.ty.is_copy() {
                                            info.ownership = OwnershipState::Moved { at_line: span.line };
                                        }
                                    }
                                }
                            }
                            OwnershipMarker::SharedBorrow => {
                                match &mut info.ownership {
                                    OwnershipState::Moved { at_line } => {
                                        let al = *at_line;
                                        self.err(
                                            "E_BORROW_MOVED",
                                            format!("cannot borrow moved value '{}' (moved at line {})", name, al),
                                            span.clone(),
                                        );
                                    }
                                    OwnershipState::ExclusiveBorrowed { .. } => {
                                        self.err(
                                            "E_CONFLICT_BORROW",
                                            format!("cannot take shared borrow &{} while exclusive borrow &!{} is active", name, name),
                                            span.clone(),
                                        );
                                    }
                                    OwnershipState::Owned => {
                                        info.ownership = OwnershipState::SharedBorrowed { count: 1, lifetime: lt };
                                    }
                                    OwnershipState::SharedBorrowed { count, .. } => {
                                        *count += 1;
                                    }
                                }
                            }
                            OwnershipMarker::ExclusiveBorrow => {
                                match info.ownership {
                                    OwnershipState::Moved { at_line } => {
                                        self.err(
                                            "E_BORROW_MOVED",
                                            format!("cannot take exclusive borrow of moved value '{}' (moved at line {})", name, at_line),
                                            span.clone(),
                                        );
                                    }
                                    OwnershipState::SharedBorrowed { .. } => {
                                        self.err(
                                            "E_CONFLICT_BORROW",
                                            format!("cannot take exclusive borrow &!{} while shared borrow &{} is active", name, name),
                                            span.clone(),
                                        );
                                    }
                                    OwnershipState::ExclusiveBorrowed { .. } => {
                                        self.err(
                                            "E_DOUBLE_EXCL_BORROW",
                                            format!("cannot take multiple concurrent exclusive borrows &!{}", name),
                                            span.clone(),
                                        );
                                    }
                                    OwnershipState::Owned => {
                                        info.ownership = OwnershipState::ExclusiveBorrowed { lifetime: lt };
                                    }
                                }
                            }
                        }
                        return (info.ty.clone(), vec![]);
                    }
                }
                self.check_expr(inner)
            }
            Phase1Expr::Binary { op, left, right, .. } => {
                let (lt, _) = self.check_expr(left);
                let (_rt, _) = self.check_expr(right);
                let ty = match op.as_str() {
                    "==" | "!=" | "<" | ">" | "<=" | ">=" | "and" | "or" => Phase1Type::Bool,
                    _ => lt,
                };
                (ty, vec![])
            }
            Phase1Expr::Call { callee, args, span } => {
                for a in args {
                    self.check_expr(a);
                }
                if let Phase1Expr::Ident(name, _) = callee.as_ref() {
                    if let Some(info) = self.lookup(name).cloned() {
                        if let Phase1Type::Func { ret, effects, .. } = info.ty {
                            if self.active_effects.contains(&EffectKind::Pure) {
                                for eff in &effects {
                                    if *eff != EffectKind::Pure {
                                        self.err(
                                            "E_EFFECT_CALL",
                                            format!("!{{pure}} context cannot call '{}' requiring !{{{:?}}}", name, eff),
                                            span.clone(),
                                        );
                                    }
                                }
                            }
                            return (*ret, effects);
                        }
                    }
                }
                (Phase1Type::Unknown, vec![])
            }
            Phase1Expr::Match { subject, arms, span } => {
                let (subj_ty, _) = self.check_expr(subject);
                let mut covered = HashSet::new();
                let mut has_wildcard = false;
                for arm in arms {
                    match &arm.pattern {
                        Phase1Pattern::Wildcard(_) | Phase1Pattern::Ident(_, _) => {
                            if arm.guard.is_none() {
                                has_wildcard = true;
                            }
                        }
                        Phase1Pattern::Constructor { name, .. } => {
                            if arm.guard.is_none() {
                                covered.insert(name.clone());
                            }
                        }
                        _ => {}
                    }
                    self.check_expr(&arm.body);
                }
                if !has_wildcard {
                    let expected: Option<Vec<String>> = match &subj_ty {
                        Phase1Type::Result(_, _) => Some(vec!["Yie".to_string(), "Ketho".to_string()]),
                        Phase1Type::Option(_) => Some(vec!["Some".to_string(), "None".to_string()]),
                        Phase1Type::Adt(n, _) => self.adt_variants.get(n).cloned(),
                        _ => None,
                    };
                    if let Some(variants) = expected {
                        let missing: Vec<String> = variants.into_iter().filter(|v| !covered.contains(v)).collect();
                        if !missing.is_empty() {
                            self.err(
                                "E_NON_EXHAUSTIVE",
                                format!("non-exhaustive match on {:?}; missing variants: {}", subj_ty, missing.join(", ")),
                                span.clone(),
                            );
                        }
                    }
                }
                (Phase1Type::Unknown, vec![])
            }
            Phase1Expr::ResultOk { value, .. } => {
                let (ok_ty, _) = self.check_expr(value);
                (Phase1Type::Result(Box::new(ok_ty), Box::new(Phase1Type::Unknown)), vec![])
            }
            Phase1Expr::ResultErr { value, .. } => {
                let (err_ty, _) = self.check_expr(value);
                (Phase1Type::Result(Box::new(Phase1Type::Unknown), Box::new(err_ty)), vec![])
            }
            Phase1Expr::Pipe { left, right, .. } => {
                self.check_expr(left);
                self.check_expr(right)
            }
            Phase1Expr::Assign { target, value, span, .. } => {
                self.check_expr(target);
                self.check_expr(value);
                if self.active_effects.contains(&EffectKind::Pure) && !self.active_effects.contains(&EffectKind::Mut) {
                    self.err("E_EFFECT_PURE", "assignment requires !{mut} effect".to_string(), span.clone());
                }
                (Phase1Type::Unit, vec![EffectKind::Mut])
            }
            Phase1Expr::Unary { expr: inner, .. } => self.check_expr(inner),
            Phase1Expr::Array(items, _) => {
                let mut elem_ty = Phase1Type::Unknown;
                for it in items {
                    elem_ty = self.check_expr(it).0;
                }
                (Phase1Type::Array(Box::new(elem_ty)), vec![])
            }
            Phase1Expr::Field { target, .. } => {
                self.check_expr(target);
                (Phase1Type::Unknown, vec![])
            }
            Phase1Expr::Index { target, index, .. } => {
                self.check_expr(target);
                self.check_expr(index);
                (Phase1Type::Unknown, vec![])
            }
        }
    }
}

// ============================================================================
// Legacy 0.2.0-dholuo Sema API preserved for existing workspace crates
// ============================================================================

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
    pub level: String,
    pub message_dholuo: String,
    pub gloss_english: String,
    pub span: Span,
}

pub struct SemaContext {
    pub diagnostics: Vec<Diagnostic>,
    pub symbol_table: HashMap<String, Type>,
}

impl SemaContext {
    pub fn new() -> Self {
        Self {
            diagnostics: Vec::new(),
            symbol_table: HashMap::new(),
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

    pub fn check_module(&mut self, _module: &HirModule) {}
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
