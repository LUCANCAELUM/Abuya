use std::env;
use std::fs;
use abuya_lexer::tokenize;
use abuya_parser::Parser;
use abuya_hir::lower_to_hir;
use abuya_mir::lower_to_ssa;
use abuya_vm::Vm;

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        println!("abuya 0.2.0-dholuo (Rust core)");
        println!("Usage: abuya-cli <command> <file>");
        return;
    }

    let cmd = &args[1];
    if cmd == "run" && args.len() > 2 {
        let path = &args[2];
        let code = match fs::read_to_string(path) {
            Ok(c) => c,
            Err(e) => {
                eprintln!("ketho: ok nyal somo '{}': {}", path, e);
                std::process::exit(1);
            }
        };

        match tokenize(&code) {
            Ok(tokens) => {
                let mut parser = Parser::new(tokens);
                match parser.parse_program() {
                    Ok(stmts) => {
                        let hir = lower_to_hir(stmts);
                        let ssa = lower_to_ssa(&hir);
                        let mut vm = Vm::new();
                        match vm.execute(&ssa) {
                            Ok(output) => {
                                for line in output {
                                    println!("{}", line);
                                }
                            }
                            Err(e) => {
                                eprintln!("ketho vm: {}", e);
                                std::process::exit(1);
                            }
                        }
                    }
                    Err(e) => {
                        eprintln!("ketho parse: {}", e);
                        std::process::exit(1);
                    }
                }
            }
            Err(e) => {
                eprintln!("ketho lex: {}", e);
                std::process::exit(1);
            }
        }
    } else {
        println!("Unknown command: {}", cmd);
    }
}
