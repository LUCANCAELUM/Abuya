use wasm_bindgen::prelude::*;
use abuya_lexer::tokenize;
use abuya_parser::Parser;

#[wasm_bindgen]
pub fn compile_abuya_browser(source: &str) -> String {
    match tokenize(source) {
        Ok(tokens) => {
            let mut parser = Parser::new(tokens);
            match parser.parse_program() {
                Ok(stmts) => serde_json::to_string(&stmts).unwrap_or_else(|_| "[]".to_string()),
                Err(e) => format!("{{\"error\": \"{}\"}}", e),
            }
        }
        Err(e) => format!("{{\"error\": \"{}\"}}", e),
    }
}
