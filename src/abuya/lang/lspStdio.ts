import { AbuyaLspServer } from "./lsp.js";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

function writeLspMessage(payload: unknown): void {
  const json = JSON.stringify(payload);
  const byteLen = Buffer.byteLength(json, "utf-8");
  process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
}

function sendNotification(method: string, params: unknown): void {
  writeLspMessage({ jsonrpc: "2.0", method, params });
}

function sendResponse(id: number | string | null, result: unknown): void {
  writeLspMessage({ jsonrpc: "2.0", id, result });
}

function sendError(id: number | string | null, code: number, message: string): void {
  writeLspMessage({ jsonrpc: "2.0", id, error: { code, message } });
}

function uriToFsRoot(uriOrPath: unknown): string {
  if (typeof uriOrPath !== "string" || !uriOrPath) return process.cwd();
  if (uriOrPath.startsWith("file://")) {
    try {
      return decodeURIComponent(new URL(uriOrPath).pathname);
    } catch {
      return process.cwd();
    }
  }
  return uriOrPath;
}

export function startAbuyaLspStdioServer(): Promise<number> {
  const server = new AbuyaLspServer();
  let buffer = Buffer.alloc(0);
  let shutdownRequested = false;

  const handleRequest = (msg: JsonRpcRequest): boolean => {
    const id = msg.id ?? null;
    const params = msg.params ?? {};

    switch (msg.method) {
      case "initialize": {
        const rootUri = params.rootUri ?? params.rootPath;
        const rootDir = uriToFsRoot(rootUri);
        const indexedCount = server.indexWorkspace(rootDir);
        sendResponse(id, {
          serverInfo: {
            name: "abuya-lsp",
            version: "0.2.0",
            indexedFiles: indexedCount,
          },
          capabilities: {
            textDocumentSync: 1, // Full
            completionProvider: {
              resolveProvider: false,
              triggerCharacters: [".", "!", "@", "^", "&"],
            },
            definitionProvider: true,
            hoverProvider: true,
            documentFormattingProvider: true,
            documentSymbolProvider: true,
          },
        });
        return false;
      }
      case "initialized": {
        return false;
      }
      case "textDocument/didOpen": {
        const td = (params.textDocument ?? {}) as { uri?: string; text?: string; version?: number };
        if (td.uri && typeof td.text === "string") {
          const diags = server.didOpen(td.uri, td.text, td.version ?? 1);
          sendNotification("textDocument/publishDiagnostics", {
            uri: td.uri,
            diagnostics: diags,
          });
        }
        return false;
      }
      case "textDocument/didChange": {
        const td = (params.textDocument ?? {}) as { uri?: string; version?: number };
        const changes = (params.contentChanges ?? []) as Array<{ text?: string }>;
        const lastText = changes[changes.length - 1]?.text;
        if (td.uri && typeof lastText === "string") {
          const diags = server.didChange(td.uri, lastText, td.version ?? 1);
          sendNotification("textDocument/publishDiagnostics", {
            uri: td.uri,
            diagnostics: diags,
          });
        }
        return false;
      }
      case "textDocument/didClose": {
        const td = (params.textDocument ?? {}) as { uri?: string };
        if (td.uri) {
          server.didClose(td.uri);
        }
        return false;
      }
      case "textDocument/completion": {
        const td = (params.textDocument ?? {}) as { uri?: string };
        const pos = (params.position ?? {}) as { line?: number; character?: number };
        const prefix = typeof params.prefix === "string" ? params.prefix : "";
        const line1 = typeof pos.line === "number" ? pos.line + 1 : undefined;
        const items = server.completion(td.uri ?? "", prefix, line1);
        sendResponse(id, { isIncomplete: false, items });
        return false;
      }
      case "textDocument/definition": {
        const td = (params.textDocument ?? {}) as { uri?: string };
        const pos = (params.position ?? {}) as { line?: number; character?: number };
        const line1 = (pos.line ?? 0) + 1;
        const col1 = (pos.character ?? 0) + 1;
        const loc = server.definition(td.uri ?? "", line1, col1);
        sendResponse(id, loc);
        return false;
      }
      case "textDocument/hover": {
        const td = (params.textDocument ?? {}) as { uri?: string };
        const pos = (params.position ?? {}) as { line?: number; character?: number };
        const line1 = (pos.line ?? 0) + 1;
        const col1 = (pos.character ?? 0) + 1;
        const hv = server.hover(td.uri ?? "", line1, col1);
        sendResponse(id, hv);
        return false;
      }
      case "textDocument/formatting": {
        const td = (params.textDocument ?? {}) as { uri?: string };
        const formatted = server.formatDocument(td.uri ?? "");
        sendResponse(id, { formatted });
        return false;
      }
      case "textDocument/documentSymbol": {
        const td = (params.textDocument ?? {}) as { uri?: string };
        const symbols = server.getDocumentSymbols(td.uri ?? "");
        sendResponse(id, symbols);
        return false;
      }
      case "shutdown": {
        shutdownRequested = true;
        sendResponse(id, null);
        return false;
      }
      case "exit": {
        return true;
      }
      default: {
        if (id !== null && id !== undefined) {
          sendError(id, -32601, `Method not found: ${msg.method}`);
        }
        return false;
      }
    }
  };

  return new Promise<number>((resolve) => {
    const processBuffer = () => {
      while (true) {
        const headerEnd = buffer.indexOf("\r\n\r\n");
        if (headerEnd === -1) break;
        const headerStr = buffer.subarray(0, headerEnd).toString("ascii");
        const m = /Content-Length:\s*(\d+)/i.exec(headerStr);
        if (!m) {
          buffer = buffer.subarray(headerEnd + 4);
          continue;
        }
        const contentLen = Number(m[1]);
        const msgStart = headerEnd + 4;
        if (buffer.length < msgStart + contentLen) break;

        const bodyBytes = buffer.subarray(msgStart, msgStart + contentLen);
        buffer = buffer.subarray(msgStart + contentLen);

        try {
          const msg = JSON.parse(bodyBytes.toString("utf-8")) as JsonRpcRequest;
          const shouldExit = handleRequest(msg);
          if (shouldExit) {
            resolve(shutdownRequested ? 0 : 1);
            return;
          }
        } catch {
          // Ignore malformed JSON-RPC frame
        }
      }
    };

    process.stdin.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      processBuffer();
    });
    process.stdin.on("end", () => {
      resolve(shutdownRequested ? 0 : 0);
    });
  });
}
