import { defaultTerminologyRegistry } from "../TerminologyRegistry.js";
import { AbuyaLspServer } from "./lsp.js";

export async function startAbuyaLspStdioServer(): Promise<number> {
  const lsp = new AbuyaLspServer(defaultTerminologyRegistry);
  lsp.indexWorkspace(process.cwd());

  let buffer = Buffer.alloc(0);

  const sendMessage = (payload: unknown) => {
    const json = JSON.stringify(payload);
    const byteLen = Buffer.byteLength(json, "utf8");
    process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
  };

  const handleRequest = (msg: {
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  }) => {
    const id = msg.id ?? null;
    if (msg.method === "initialize") {
      sendMessage({
        jsonrpc: "2.0",
        id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            hoverProvider: true,
            definitionProvider: true,
            completionProvider: { triggerCharacters: [".", "!"] },
            documentFormattingProvider: true,
            documentSymbolProvider: true,
          },
          serverInfo: { name: "abuya-lsp", version: "0.2.0" },
        },
      });
      return;
    }

    if (msg.method === "shutdown") {
      sendMessage({ jsonrpc: "2.0", id, result: null });
      return;
    }

    if (msg.method === "exit") {
      process.exit(0);
    }

    const params = msg.params ?? {};
    const textDoc = (params.textDocument ?? {}) as { uri?: string; text?: string; version?: number };
    const uri = textDoc.uri ?? "file:///main.aby";

    if (msg.method === "textDocument/didOpen" && typeof textDoc.text === "string") {
      const diagnostics = lsp.didOpen(uri, textDoc.text, textDoc.version ?? 1);
      sendMessage({
        jsonrpc: "2.0",
        method: "textDocument/publishDiagnostics",
        params: { uri, diagnostics },
      });
      return;
    }

    if (msg.method === "textDocument/didChange") {
      const changes = Array.isArray(params.contentChanges)
        ? (params.contentChanges as Array<{ text?: string }>)
        : [];
      const text = changes[changes.length - 1]?.text;
      if (typeof text === "string") {
        const diagnostics = lsp.didChange(uri, text, textDoc.version ?? 2);
        sendMessage({
          jsonrpc: "2.0",
          method: "textDocument/publishDiagnostics",
          params: { uri, diagnostics },
        });
      }
      return;
    }

    if (msg.method === "textDocument/hover" && id !== null) {
      const pos = (params.position ?? {}) as { line?: number; character?: number };
      const res = lsp.hover(uri, (pos.line ?? 0) + 1, (pos.character ?? 0) + 1);
      sendMessage({ jsonrpc: "2.0", id, result: res ? { contents: { kind: "markdown", value: res.contents } } : null });
      return;
    }

    if (msg.method === "textDocument/definition" && id !== null) {
      const pos = (params.position ?? {}) as { line?: number; character?: number };
      const def = lsp.definition(uri, (pos.line ?? 0) + 1, (pos.character ?? 0) + 1);
      sendMessage({ jsonrpc: "2.0", id, result: def });
      return;
    }

    if (msg.method === "textDocument/completion" && id !== null) {
      const pos = (params.position ?? {}) as { line?: number };
      const items = lsp.completion(uri, "", (pos.line ?? 0) + 1);
      sendMessage({ jsonrpc: "2.0", id, result: items });
      return;
    }

    if (msg.method === "textDocument/documentSymbol" && id !== null) {
      sendMessage({ jsonrpc: "2.0", id, result: lsp.getDocumentSymbols(uri) });
      return;
    }

    if (msg.method === "textDocument/formatting" && id !== null) {
      const formatted = lsp.formatDocument(uri);
      sendMessage({ jsonrpc: "2.0", id, result: formatted ? [{ newText: formatted }] : [] });
      return;
    }

    if (id !== null) {
      sendMessage({ jsonrpc: "2.0", id, result: null });
    }
  };

  return await new Promise<number>((resolve) => {
    process.stdin.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (true) {
        const headerEnd = buffer.indexOf("\r\n\r\n");
        if (headerEnd === -1) break;
        const headerText = buffer.subarray(0, headerEnd).toString("ascii");
        const match = /Content-Length:\s*(\d+)/i.exec(headerText);
        if (!match) {
          buffer = buffer.subarray(headerEnd + 4);
          continue;
        }
        const len = Number(match[1]);
        const total = headerEnd + 4 + len;
        if (buffer.length < total) break;
        const body = buffer.subarray(headerEnd + 4, total).toString("utf8");
        buffer = buffer.subarray(total);
        try {
          handleRequest(JSON.parse(body));
        } catch {
          // ignore malformed JSON-RPC frame
        }
      }
    });
    process.stdin.on("end", () => resolve(0));
  });
}
