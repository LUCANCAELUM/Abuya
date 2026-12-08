export interface FileTreeNode {
  name: string;
  path: string;
  type: "file" | "folder";
  children?: FileTreeNode[];
}

export interface SourceSpan {
  byteStart: number;
  byteEnd: number;
  scalarStart: number;
  scalarEnd: number;
  graphemeStart: number;
  graphemeEnd: number;
  line: number;
  col: number;
}

export interface TokenEntry {
  kind: string;
  value: string;
  morph: {
    canonicalKeyword: string;
    atrClass: string | null;
    toneMetadata: string | null;
    ownershipMarker: string | null;
    effectMarker: string[] | null;
    lexeme: string;
    normalizedLexeme: string;
    sourceSpan: SourceSpan;
  };
}

export interface FunctionLensMetric {
  name: string;
  line: number;
  col: number;
  isCoroutine: boolean;
  effects: string[];
  astNodes: number;
  mirInstrs: number;
  bytecodeOps: number;
  registers: number;
  dropCount: number;
  borrowCount: number;
  compileTimeMs: number;
  memoryHint: string;
}

export interface InspectDiagnostic {
  file: string;
  line: number;
  col: number;
  code: string;
  severity: "error" | "warning";
  message: string;
  hint?: string;
}

export interface InspectResult {
  ok: boolean;
  elapsedMs: number;
  tokens: TokenEntry[];
  ast: { items: unknown[] };
  diagnostics: InspectDiagnostic[];
  ssaText: string;
  ssaSvg: string;
  ssaDot: string;
  mirText: string;
  optimizationStats: Record<string, unknown>;
  disassembly: string;
  wasmWat: string;
  llvmIr: string;
  codeLenses: FunctionLensMetric[];
  execution?: {
    ok: boolean;
    stdout: string[];
    steps: number;
    error?: string;
    returnValue: string;
    abycBytes: number;
  };
}

export interface OpenBuffer {
  path: string;
  content: string;
  savedContent: string;
  isDirty: boolean;
  language: string;
}

export interface EditorGroupState {
  id: string;
  tabs: string[];
  activeTab: string | null;
}

export interface GutterDiffHunk {
  added: number[];
  modified: number[];
  deleted: number[];
}

export interface GitStatusPayload {
  gitAvailable: boolean;
  branch: string;
  changes: Array<{ status: string; path: string }>;
}

export interface AbuyaTomlInfo {
  raw: string;
  name: string;
  version: string;
  entry: string;
  targets: string[];
  capabilities: string[];
}

export type CompileTargetOption = "vm" | "wasm" | "llvm" | "all";
export type ThemeId = "obsidian" | "lolwe-dusk" | "daylight";
