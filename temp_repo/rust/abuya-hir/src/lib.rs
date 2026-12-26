pub use abuya_parser::{Stmt, Expr};

#[derive(Debug, Clone)]
pub struct HirModule {
    pub stmts: Vec<HirStmt>,
}

#[derive(Debug, Clone)]
pub enum HirStmt {
    Let { name: String, value: HirExpr, is_const: bool },
    Assign { target: HirExpr, value: HirExpr },
    Print { args: Vec<HirExpr> },
    If { cond: HirExpr, then_branch: Vec<HirStmt>, else_branch: Option<Vec<HirStmt>> },
    While { cond: HirExpr, body: Vec<HirStmt> },
    Repeat { count: HirExpr, body: Vec<HirStmt> },
    FuncDef { name: String, params: Vec<String>, body: Vec<HirStmt>, return_type: Option<String> },
    Return { value: Option<HirExpr> },
    ExprStmt { expr: HirExpr },
}

#[derive(Debug, Clone)]
pub enum HirExpr {
    Int(i64),
    Num(f64),
    Str(String),
    Bool(bool),
    Null,
    Name(String),
    Binary { op: String, left: Box<HirExpr>, right: Box<HirExpr> },
    Call { callee: Box<HirExpr>, args: Vec<HirExpr> },
    Pipe { left: Box<HirExpr>, right: Box<HirExpr> },
    List(Vec<HirExpr>),
}

pub fn lower_to_hir(stmts: Vec<Stmt>) -> HirModule {
    let lower_stmts = stmts.into_iter().map(lower_stmt).collect();
    HirModule { stmts: lower_stmts }
}

fn lower_stmt(stmt: Stmt) -> HirStmt {
    match stmt {
        Stmt::Let { name, value, is_const, .. } => HirStmt::Let { name, value: lower_expr(value), is_const },
        Stmt::Assign { target, value, .. } => HirStmt::Assign { target: lower_expr(target), value: lower_expr(value) },
        Stmt::Print { args, .. } => HirStmt::Print { args: args.into_iter().map(lower_expr).collect() },
        Stmt::If { cond, then_branch, else_branch, .. } => HirStmt::If {
            cond: lower_expr(cond),
            then_branch: then_branch.into_iter().map(lower_stmt).collect(),
            else_branch: else_branch.map(|eb| eb.into_iter().map(lower_stmt).collect()),
        },
        Stmt::While { cond, body, .. } => HirStmt::While {
            cond: lower_expr(cond),
            body: body.into_iter().map(lower_stmt).collect(),
        },
        Stmt::Repeat { count, body, .. } => HirStmt::Repeat {
            count: lower_expr(count),
            body: body.into_iter().map(lower_stmt).collect(),
        },
        Stmt::FuncDef { name, params, body, return_type, .. } => HirStmt::FuncDef {
            name,
            params,
            body: body.into_iter().map(lower_stmt).collect(),
            return_type,
        },
        Stmt::Return { value, .. } => HirStmt::Return { value: value.map(lower_expr) },
        Stmt::Yield { value, .. } => HirStmt::Return { value: value.map(lower_expr) },
        Stmt::ExprStmt { expr, .. } => HirStmt::ExprStmt { expr: lower_expr(expr) },
    }
}

fn lower_expr(expr: Expr) -> HirExpr {
    match expr {
        Expr::Int(v, _) => HirExpr::Int(v),
        Expr::Num(v, _) => HirExpr::Num(v),
        Expr::Str(s, _) => HirExpr::Str(s),
        Expr::Bool(v, _) => HirExpr::Bool(v),
        Expr::Null(_) => HirExpr::Null,
        Expr::Name(s, _) => HirExpr::Name(s),
        Expr::Binary { op, left, right, .. } => HirExpr::Binary {
            op,
            left: Box::new(lower_expr(*left)),
            right: Box::new(lower_expr(*right)),
        },
        Expr::Call { callee, args, .. } => HirExpr::Call {
            callee: Box::new(lower_expr(*callee)),
            args: args.into_iter().map(lower_expr).collect(),
        },
        Expr::Pipe { left, right, .. } => HirExpr::Pipe {
            left: Box::new(lower_expr(*left)),
            right: Box::new(lower_expr(*right)),
        },
        Expr::List(items, _) => HirExpr::List(items.into_iter().map(lower_expr).collect()),
        _ => HirExpr::Null,
    }
}
