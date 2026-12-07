use abuya_mir::{SsaModule, SsaInst};
use serde::{Serialize, Deserialize};
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Value {
    Int(i64),
    Num(f64),
    Str(String),
    Bool(bool),
    Null,
}

pub struct Vm {
    pub globals: HashMap<String, Value>,
    pub stdout: Vec<String>,
}

impl Vm {
    pub fn new() -> Self {
        Self {
            globals: HashMap::new(),
            stdout: Vec::new(),
        }
    }

    pub fn execute(&mut self, module: &SsaModule) -> Result<Vec<String>, String> {
        for block in &module.blocks {
            for inst in &block.instructions {
                match inst {
                    SsaInst::ConstInt { dest, val } => {
                        self.globals.insert(dest.clone(), Value::Int(*val));
                    }
                    SsaInst::ConstNum { dest, val } => {
                        self.globals.insert(dest.clone(), Value::Num(*val));
                    }
                    SsaInst::ConstStr { dest, val } => {
                        self.globals.insert(dest.clone(), Value::Str(val.clone()));
                    }
                    SsaInst::Binary { dest, op, left, right } => {
                        let l_val = self.globals.get(left).cloned().unwrap_or(Value::Int(0));
                        let r_val = self.globals.get(right).cloned().unwrap_or(Value::Int(0));
                        let result = match (l_val, r_val) {
                            (Value::Int(l), Value::Int(r)) => {
                                match op.as_str() {
                                    "+" => Value::Int(l + r),
                                    "-" => Value::Int(l - r),
                                    "*" => Value::Int(l * r),
                                    "/" if r != 0 => Value::Int(l / r),
                                    _ => Value::Int(0),
                                }
                            }
                            _ => Value::Int(0),
                        };
                        self.globals.insert(dest.clone(), result);
                    }
                    SsaInst::Print { val } => {
                        if let Some(v) = self.globals.get(val) {
                            let s = match v {
                                Value::Int(n) => n.to_string(),
                                Value::Num(n) => n.to_string(),
                                Value::Str(st) => st.clone(),
                                Value::Bool(b) => b.to_string(),
                                Value::Null => "onge".to_string(),
                            };
                            self.stdout.push(s);
                        }
                    }
                    _ => {}
                }
            }
        }
        Ok(self.stdout.clone())
    }
}
