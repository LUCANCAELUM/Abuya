# abuya-core (Rust Lexer & Parser)

**STATUS: COMPILED AND TESTED.** `abuya-core` implements the Abuya lexer and recursive-descent parser in Rust, producing the exact token streams, AST JSON shapes, and lexical/syntax error diagnostics of the Python reference implementation (`abuya/lexer.py` + `abuya/parser.py`).

## Verified Conformance

- `cargo test` compiles cleanly and passes unit tests in `src/lexer.rs` and `src/parser.rs` plus `tests/golden.rs`.
- `tests/golden.rs` compares Rust's tokens, ASTs, and syntax/lexical errors against all 77 golden fixtures in `../tests/golden/*.json` AND cross-checks modern Abuya constructs (optional static type annotations, `[T]` generics, `tich_machiegni`/`rit_nyaka` async/await, and authentic Dholuo keywords `gikone`, `pimo`, `kaka_ni`, `kido_gik`, `chik_tich`) directly against `python3 -m abuya.dump`.

## Usage

```bash
cd rust && cargo test
cargo run -- ast ../examples/acceptance.abu
cargo run -- tokens ../examples/acceptance.abu
```
