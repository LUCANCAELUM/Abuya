pub fn handle_lsp_request(req: &str) -> String {
    format!("{{\"jsonrpc\": \"2.0\", \"result\": \"acknowledged: {}\"}}", req)
}
