import type {
  LspCompletionItem,
  LspDefinitionLocation,
  LspDiagnostic,
  LspDocumentSymbol,
  LspHoverResult,
} from "../../../src/abuya/lang/lspTypes";

export interface LspServerStatus {
  connected: boolean;
  transport: "external-stdio" | "embedded-fallback";
  command: string;
  serverName: string;
  indexedFiles: number;
  lastError?: string;
}

const LSP_CMD_STORAGE_KEY = "abuya_external_lsp_command";

export function loadSavedLspCommand(): string {
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem(LSP_CMD_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function saveLspCommand(cmd: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LSP_CMD_STORAGE_KEY, cmd);
  } catch {
    // ignore storage quota errors
  }
}

export const lspClient = {
  async initialize(): Promise<{ ok: boolean; status: LspServerStatus | null }> {
    try {
      const savedCmd = loadSavedLspCommand().trim();
      if (savedCmd) {
        const cfgRes = await fetch("/api/ide/abuya/lsp/configure", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ command: savedCmd }),
        });
        if (cfgRes.ok) {
          return (await cfgRes.json()) as { ok: boolean; status: LspServerStatus };
        }
      }
      const res = await fetch("/api/ide/abuya/lsp/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) return { ok: false, status: null };
      return (await res.json()) as { ok: boolean; status: LspServerStatus };
    } catch {
      return { ok: false, status: null };
    }
  },

  async status(): Promise<LspServerStatus | null> {
    try {
      const res = await fetch("/api/ide/abuya/lsp/status");
      if (!res.ok) return null;
      return (await res.json()) as LspServerStatus;
    } catch {
      return null;
    }
  },

  async configure(command: string): Promise<{ ok: boolean; status: LspServerStatus | null }> {
    saveLspCommand(command);
    try {
      const res = await fetch("/api/ide/abuya/lsp/configure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command }),
      });
      if (!res.ok) return { ok: false, status: null };
      return (await res.json()) as { ok: boolean; status: LspServerStatus };
    } catch {
      return { ok: false, status: null };
    }
  },

  async didOpen(
    uri: string,
    text: string,
    version = 1,
  ): Promise<{ diagnostics: LspDiagnostic[]; symbols: LspDocumentSymbol[]; status?: LspServerStatus }> {
    try {
      const res = await fetch("/api/ide/abuya/lsp/didOpen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uri, text, version }),
      });
      if (!res.ok) return { diagnostics: [], symbols: [] };
      return (await res.json()) as {
        diagnostics: LspDiagnostic[];
        symbols: LspDocumentSymbol[];
        status?: LspServerStatus;
      };
    } catch {
      return { diagnostics: [], symbols: [] };
    }
  },

  async didChange(uri: string, text: string, version: number): Promise<LspDiagnostic[]> {
    try {
      const res = await fetch("/api/ide/abuya/lsp/didChange", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uri, text, version }),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { diagnostics?: LspDiagnostic[] };
      return data.diagnostics || [];
    } catch {
      return [];
    }
  },

  async completion(
    uri: string,
    line = 1,
    character = 1,
    prefix = "",
  ): Promise<LspCompletionItem[]> {
    try {
      const res = await fetch("/api/ide/abuya/lsp/completion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uri, line, character, prefix }),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { items?: LspCompletionItem[] };
      return data.items || [];
    } catch {
      return [];
    }
  },

  async definition(
    uri: string,
    line: number,
    character: number,
  ): Promise<LspDefinitionLocation | null> {
    try {
      const res = await fetch("/api/ide/abuya/lsp/definition", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uri, line, character }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { location?: LspDefinitionLocation | null };
      return data.location ?? null;
    } catch {
      return null;
    }
  },

  async hover(uri: string, line: number, character: number): Promise<LspHoverResult | null> {
    try {
      const res = await fetch("/api/ide/abuya/lsp/hover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uri, line, character }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { hover?: LspHoverResult | null };
      return data.hover || null;
    } catch {
      return null;
    }
  },

  async format(uri: string): Promise<string | null> {
    try {
      const res = await fetch("/api/ide/abuya/lsp/format", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uri }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { formatted?: string | null };
      return data.formatted || null;
    } catch {
      return null;
    }
  },
};
