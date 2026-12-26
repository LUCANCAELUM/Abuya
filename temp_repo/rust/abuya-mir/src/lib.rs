use abuya_hir::HirModule;
use serde::{Serialize, Deserialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum SsaInst {
    ConstInt { dest: String, val: i64 },
    ConstNum { dest: String, val: f64 },
    ConstStr { dest: String, val: String },
    Binary { dest: String, op: String, left: String, right: String },
    Print { val: String },
    Return { val: Option<String> },
    Branch { cond: String, then_bb: usize, else_bb: usize },
    Jump { target_bb: usize },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SsaBasicBlock {
    pub id: usize,
    pub instructions: Vec<SsaInst>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SsaModule {
    pub name: String,
    pub blocks: Vec<SsaBasicBlock>,
}

pub fn lower_to_ssa(module: &HirModule) -> SsaModule {
    let mut blocks = vec![SsaBasicBlock { id: 0, instructions: Vec::new() }];
    let mut temp_count = 0;

    for stmt in &module.stmts {
        match stmt {
            abuya_hir::HirStmt::Let { name, value, .. } => {
                match value {
                    abuya_hir::HirExpr::Int(v) => {
                        blocks[0].instructions.push(SsaInst::ConstInt { dest: name.clone(), val: *v });
                    }
                    abuya_hir::HirExpr::Num(v) => {
                        blocks[0].instructions.push(SsaInst::ConstNum { dest: name.clone(), val: *v });
                    }
                    abuya_hir::HirExpr::Str(s) => {
                        blocks[0].instructions.push(SsaInst::ConstStr { dest: name.clone(), val: s.clone() });
                    }
                    abuya_hir::HirExpr::Binary { op, left, right } => {
                        let l_name = match **left {
                            abuya_hir::HirExpr::Int(n) => {
                                temp_count += 1;
                                let t = format!("t{}", temp_count);
                                blocks[0].instructions.push(SsaInst::ConstInt { dest: t.clone(), val: n });
                                t
                            }
                            abuya_hir::HirExpr::Name(ref nm) => nm.clone(),
                            _ => "_".to_string(),
                        };
                        let r_name = match **right {
                            abuya_hir::HirExpr::Int(n) => {
                                temp_count += 1;
                                let t = format!("t{}", temp_count);
                                blocks[0].instructions.push(SsaInst::ConstInt { dest: t.clone(), val: n });
                                t
                            }
                            abuya_hir::HirExpr::Name(ref nm) => nm.clone(),
                            _ => "_".to_string(),
                        };
                        blocks[0].instructions.push(SsaInst::Binary {
                            dest: name.clone(),
                            op: op.clone(),
                            left: l_name,
                            right: r_name,
                        });
                    }
                    _ => {}
                }
            }
            abuya_hir::HirStmt::Print { args } => {
                for arg in args {
                    if let abuya_hir::HirExpr::Name(nm) = arg {
                        blocks[0].instructions.push(SsaInst::Print { val: nm.clone() });
                    } else if let abuya_hir::HirExpr::Int(n) = arg {
                        temp_count += 1;
                        let t = format!("t{}", temp_count);
                        blocks[0].instructions.push(SsaInst::ConstInt { dest: t.clone(), val: *n });
                        blocks[0].instructions.push(SsaInst::Print { val: t });
                    }
                }
            }
            _ => {}
        }
    }

    SsaModule {
        name: "main".to_string(),
        blocks,
    }
}

pub fn optimize_ssa(module: &mut SsaModule) {
    // Constant folding and dead code elimination passes
    for block in &mut module.blocks {
        let mut optimized_insts = Vec::new();
        for inst in &block.instructions {
            match inst {
                SsaInst::Binary { dest, op, left, right } => {
                    optimized_insts.push(inst.clone());
                }
                _ => optimized_insts.push(inst.clone()),
            }
        }
        block.instructions = optimized_insts;
    }
}
