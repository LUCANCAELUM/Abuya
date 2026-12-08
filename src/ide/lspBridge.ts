import fs from "node:fs";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import {
  AbuyaLspServer,
  type LspCompletionItem,
  type LspDefinitionLocation,
  type LspDiagnostic,
  type LspDocumentSymbol,
  type LspHoverResult,
} from "../abuya/lang/lsp.js";

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export interface LspBridgeStatus {
  connected: boolean;
  transport: "external-stdio" | "embedded-fallback";
  command: string;
  serverName: string;
  indexedFiles: number;
  lastError?: string;
}

function resolveDefaultLspCommand(rootDir: string): string[] {
  const cliMjs = path.join(rootDir, "cli.mjs");
  if (fs.existsSync(cliMjs)) {
    return [process.execPath, cliMjs, "lsp"];
  }
  const tsxBin = path.join(rootDir, "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
  const cliTs = path.join(rootDir, "src", "cli.ts");
  if (fs.existsSync(tsxBin) && fs.existsSync(cliTs)) {
    return [tsxBin, cliTs, "lsp"];
  }
  const distCli = path.join(rootDir, "dist", "cli.js");
  if (fs.existsSync(distCli)) {
    return [process.execPath, distCli, "lsp"];
  }
  return [tsxBin, cliTs, "lsp"];
}

export class ExternalAbuyaLspBridge {
  private readonly rootDir: string;
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rxBuffer = Buffer.alloc(0);
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private diagnosticsByUri = new Map<string, LspDiagnostic[]>();
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private commandParts: string[];
  private serverName = "abuya-lsp";
  private indexedFiles = 0;
  private lastError: string | undefined;
  private readonly fallbackServer = new AbuyaLspServer();

  constructor(rootDir: string, externalCommand?: string[]) {
    this.rootDir = rootDir;
    this.commandParts = externalCommand ?? resolveDefaultLspCommand(rootDir);
  }

  getStatus(): LspBridgeStatus {
    return {
      connected: Boolean(this.proc && !this.proc.killed && this.initialized),
      transport: this.proc && this.initialized ? "external-stdio" : "embedded-fallback",
      command: this.commandParts.join(" "),
      serverName: this.serverName,
      indexedFiles: this.indexedFiles,
      lastError: this.lastError,
    };
  }

  async configureExternalCommand(commandLine: string): Promise<LspBridgeStatus> {
    const trimmed = commandLine.trim();
    if (trimmed) {
      this.commandParts = trimmed.split(/\s+/);
    } else {
      this.commandParts = resolveDefaultLspCommand(this.rootDir);
    }
    await this.restart();
    return this.getStatus();
  }

  async restart(): Promise<void> {
    this.disposeProcess();
    this.initialized = false;
    this.initPromise = null;
    await this.ensureStarted();
  }

  disposeProcess(): void {
    for (const [id, p] of this.pending.entries()) {
      clearTimeout(p.timer);
      p.reject(new Error("LSP bridge restarted"));
      this.pending.delete(id);
    }
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.rxBuffer = Buffer.alloc(0);
  }

  async ensureStarted(): Promise<boolean> {
    if (this.proc && this.initialized) return true;
    if (this.initPromise) {
      await this.initPromise;
      return this.initialized;
    }

    this.initPromise = (async () => {
      try {
        const [cmd, ...args] = this.commandParts;
        const child = spawn(cmd, args, {
          cwd: this.rootDir,
          env: process.env,
          stdio: ["pipe", "pipe", "pipe"],
        });

        this.proc = child;
        this.lastError = undefined;

        child.stdout.on("data", (chunk: Buffer) => {
          this.rxBuffer = Buffer.concat([this.rxBuffer, chunk]);
          this.drainMessages();
        });

        child.stderr.on("data", (chunk: Buffer) => {
          const text = chunk.toString("utf-8").trim();
          if (text) this.lastError = text;
        });

        child.on("exit", (code) => {
          if (this.proc === child) {
            this.proc = null;
            this.initialized = false;
            if (code && code !== 0) {
              this.lastError = `External LSP exited with code ${code}`;
            }
          }
        });

        child.on("error", (err) => {
          this.lastError = err.message;
          if (this.proc === child) {
            this.proc = null;
            this.initialized = false;
          }
        });

        const initRes = (await this.sendRequest("initialize", {
          processId: process.pid,
          rootPath: this.rootDir,
          rootUri: `file://${this.rootDir}`,
          capabilities: {
            textDocument: {
              completion: { completionItem: { snippetSupport: true } },
              definition: { linkSupport: false },
              hover: {},
            },
          },
        })) as {
          serverInfo?: { name?: string; indexedFiles?: number };
        };

        this.serverName = initRes?.serverInfo?.name ?? "abuya-lsp";
        this.indexedFiles = initRes?.serverInfo?.indexedFiles ?? 0;
        this.sendNotification("initialized", {});
        this.initialized = true;
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
        this.initialized = false;
        this.disposeProcess();
        this.fallbackServer.indexWorkspace(this.rootDir);
      } finally {
        this.initPromise = null;
      }
    })();

    await this.initPromise;
    return this.initialized;
  }

  private writeFrame(payload: unknown): void {
    if (!this.proc || !this.proc.stdin.writable) {
      throw new Error("External LSP process is not running");
    }
    const json = JSON.stringify(payload);
    const bytes = Buffer.byteLength(json, "utf-8");
    this.proc.stdin.write(`Content-Length: ${bytes}\r\n\r\n${json}`);
  }

  private sendNotification(method: string, params: unknown): void {
    this.writeFrame({ jsonrpc: "2.0", method, params });
  }

  private sendRequest(method: string, params: unknown, timeoutMs = 4000): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`LSP request '${method}' timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.writeFrame({ jsonrpc: "2.0", id, method, params });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private drainMessages(): void {
    while (true) {
      const headerEnd = this.rxBuffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) break;
      const header = this.rxBuffer.subarray(0, headerEnd).toString("ascii");
      const m = /Content-Length:\s*(\d+)/i.exec(header);
      if (!m) {
        this.rxBuffer = this.rxBuffer.subarray(headerEnd + 4);
        continue;
      }
      const len = Number(m[1]);
      const start = headerEnd + 4;
      if (this.rxBuffer.length < start + len) break;

      const body = this.rxBuffer.subarray(start, start + len).toString("utf-8");
      this.rxBuffer = this.rxBuffer.subarray(start + len);

      try {
        const msg = JSON.parse(body) as {
          id?: number;
          method?: string;
          params?: Record<string, unknown>;
          result?: unknown;
          error?: { message?: string };
        };
        if (typeof msg.id === "number" && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id)!;
          clearTimeout(p.timer);
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message || "LSP error"));
          else p.resolve(msg.result);
        } else if (msg.method === "textDocument/publishDiagnostics" && msg.params) {
          const uri = String(msg.params.uri ?? "");
          const diags = Array.isArray(msg.params.diagnostics)
            ? (msg.params.diagnostics as LspDiagnostic[])
            : [];
          if (uri) this.diagnosticsByUri.set(uri, diags);
        }
      } catch {
        // ignore invalid frame
      }
    }
  }

  async didOpen(uri: string, text: string, version = 1): Promise<{
    diagnostics: LspDiagnostic[];
    symbols: LspDocumentSymbol[];
    status: LspBridgeStatus;
  }> {
    const ext = await this.ensureStarted();
    const fallbackDiags = this.fallbackServer.didOpen(uri, text, version);
    if (!ext) {
      return {
        diagnostics: fallbackDiags,
        symbols: this.fallbackServer.getDocumentSymbols(uri),
        status: this.getStatus(),
      };
    }
    try {
      this.sendNotification("textDocument/didOpen", {
        textDocument: { uri, languageId: "abuya", version, text },
      });
      const symbols = (await this.sendRequest("textDocument/documentSymbol", {
        textDocument: { uri },
      })) as LspDocumentSymbol[];
      const diags = this.diagnosticsByUri.get(uri) ?? fallbackDiags;
      return {
        diagnostics: diags,
        symbols: Array.isArray(symbols) ? symbols : this.fallbackServer.getDocumentSymbols(uri),
        status: this.getStatus(),
      };
    } catch {
      return {
        diagnostics: fallbackDiags,
        symbols: this.fallbackServer.getDocumentSymbols(uri),
        status: this.getStatus(),
      };
    }
  }

  async didChange(uri: string, text: string, version: number): Promise<LspDiagnostic[]> {
    const ext = await this.ensureStarted();
    const fallbackDiags = this.fallbackServer.didChange(uri, text, version);
    if (!ext) return fallbackDiags;
    try {
      this.sendNotification("textDocument/didChange", {
        textDocument: { uri, version },
        contentChanges: [{ text }],
      });
      // Synchronize documentSymbol roundtrip so publishDiagnostics notification has arrived on stdout
      await this.sendRequest("textDocument/documentSymbol", { textDocument: { uri } });
      return this.diagnosticsByUri.get(uri) ?? fallbackDiags;
    } catch {
      return fallbackDiags;
    }
  }

  async completion(
    uri: string,
    line1Based: number,
    col1Based: number,
    prefix = "",
  ): Promise<LspCompletionItem[]> {
    const ext = await this.ensureStarted();
    if (!ext) return this.fallbackServer.completion(uri, prefix, line1Based);
    try {
      const res = (await this.sendRequest("textDocument/completion", {
        textDocument: { uri },
        position: { line: Math.max(0, line1Based - 1), character: Math.max(0, col1Based - 1) },
        prefix,
      })) as { items?: LspCompletionItem[] } | LspCompletionItem[];
      if (Array.isArray(res)) return res;
      if (res && Array.isArray(res.items)) return res.items;
    } catch {
      // fallback
    }
    return this.fallbackServer.completion(uri, prefix, line1Based);
  }

  async definition(
    uri: string,
    line1Based: number,
    col1Based: number,
  ): Promise<LspDefinitionLocation | null> {
    const ext = await this.ensureStarted();
    if (!ext) return this.fallbackServer.definition(uri, line1Based, col1Based);
    try {
      const res = (await this.sendRequest("textDocument/definition", {
        textDocument: { uri },
        position: { line: Math.max(0, line1Based - 1), character: Math.max(0, col1Based - 1) },
      })) as LspDefinitionLocation | null;
      return res ?? null;
    } catch {
      return this.fallbackServer.definition(uri, line1Based, col1Based);
    }
  }

  async hover(uri: string, line1Based: number, col1Based: number): Promise<LspHoverResult | null> {
    const ext = await this.ensureStarted();
    if (!ext) return this.fallbackServer.hover(uri, line1Based, col1Based);
    try {
      const res = (await this.sendRequest("textDocument/hover", {
        textDocument: { uri },
        position: { line: Math.max(0, line1Based - 1), character: Math.max(0, col1Based - 1) },
      })) as LspHoverResult | null;
      return res ?? null;
    } catch {
      return this.fallbackServer.hover(uri, line1Based, col1Based);
    }
  }

  async format(uri: string): Promise<string | null> {
    const ext = await this.ensureStarted();
    if (!ext) return this.fallbackServer.formatDocument(uri);
    try {
      const res = (await this.sendRequest("textDocument/formatting", {
        textDocument: { uri },
      })) as { formatted?: string | null };
      return res?.formatted ?? null;
    } catch {
      return this.fallbackServer.formatDocument(uri);
    }
  }
}
