export interface LspDiagnostic {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  hint?: string;
  line: number; // 0-indexed for LSP
  character: number;
  endLine: number;
  endCharacter: number;
}

export interface LspHoverResult {
  contents: string;
  token: string;
  validationStatus?: string;
}

export interface LspCompletionItem {
  label: string;
  kind: "keyword" | "type" | "function" | "effect" | "constructor" | "variable" | "module";
  detail: string;
  documentation?: string;
  insertText?: string;
}

export interface LspDocumentSymbol {
  name: string;
  kind: "function" | "coroutine" | "type" | "variable" | "constructor" | "parameter";
  line: number; // 1-based
  col: number;  // 1-based
  endCol?: number;
  detail?: string;
  scopeStartLine?: number;
  scopeEndLine?: number;
}

export interface LspRange {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

export interface LspDefinitionLocation {
  uri: string;
  range: LspRange;
  symbolName: string;
  kind: LspDocumentSymbol["kind"];
}
