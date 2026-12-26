export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspDiagnostic {
  severity: "error" | "warning";
  code: string;
  message: string;
  hint?: string;
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
}

export interface LspDocumentSymbol {
  name: string;
  kind: "function" | "coroutine" | "type" | "constructor" | "variable" | "parameter";
  line: number;
  col: number;
  endCol?: number;
  detail?: string;
  scopeStartLine?: number;
  scopeEndLine?: number;
}

export interface LspHoverResult {
  contents: string;
  token: string;
  validationStatus?: string;
}

export interface LspDefinitionLocation {
  uri: string;
  range: LspRange;
  symbolName: string;
  kind: LspDocumentSymbol["kind"];
}

export interface LspCompletionItem {
  label: string;
  kind: "variable" | "function" | "type" | "constructor" | "keyword" | "effect";
  detail?: string;
  documentation?: string;
}
