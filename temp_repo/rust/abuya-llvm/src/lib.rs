use abuya_mir::MirModule;

pub fn compile_to_llvm_ir(_module: &MirModule) -> String {
    "; ModuleID = 'abuya_main'\ndefine i64 @main() {\n  ret i64 0\n}\n".to_string()
}
