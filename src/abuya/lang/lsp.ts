import { defaultTerminologyRegistry, type TerminologyRegistry } from "../TerminologyRegistry.js";
import { formatAbuya } from "./formatter.js";
import { tokenizeAbuya, type AbuyaToken, type SourceSpan } from "./lexer.js";
import { AbuyaParser } from "./parser.js";
import { AbuyaSemanticAnalyzer, formatAbuyaType, type SemaResult } from "./sema.js";
import { EFFECT_KINDS } from "./spec.js";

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
  kind: "keyword" | "type" | "function" | "effect" | "constructor";
  detail: string;
}

export interface LspDocumentSymbol {
  name: string;
  kind: "function" | "coroutine" | "type" | "variable";
  line: number;
  col: number;
}

interface OpenDocument {
  uri: string;
  version: number;
  text: string;
  tokens: AbuyaToken[];
  sema?: SemaResult;
  diagnostics: LspDiagnostic[];
  symbols: LspDocumentSymbol[];
}

export class AbuyaLspServer {
  private docs = new Map<string, OpenDocument>();
  private readonly registry: TerminologyRegistry;

  constructor(registry: TerminologyRegistry = defaultTerminologyRegistry) {
    this.registry = registry;
  }

  didOpen(uri: string, text: string, version = 1): LspDiagnostic[] {
    return this.analyzeDoc(uri, text, version);
  }

  didChange(uri: string, text: string, version: number): LspDiagnostic[] {
    return this.analyzeDoc(uri, text, version);
  }

  getDiagnostics(uri: string): LspDiagnostic[] {
    return this.docs.get(uri)?.diagnostics ?? [];
  }

  getDocumentSymbols(uri: string): LspDocumentSymbol[] {
    return this.docs.get(uri)?.symbols ?? [];
  }

  formatDocument(uri: string): string | null {
    const doc = this.docs.get(uri);
    if (!doc) return null;
    return formatAbuya(doc.text);
  }

  hover(uri: string, line1Based: number, col1Based: number): LspHoverResult | null {
    const doc = this.docs.get(uri);
    if (!doc) return null;

    const tok = doc.tokens.find((t) => {
      const sp = t.morph.sourceSpan;
      if (sp.line !== line1Based) return false;
      const len = Math.max(1, [...t.morph.lexeme].length);
      return col1Based >= sp.col && col1Based < sp.col + len;
    });
    if (!tok || tok.kind === "EOF") return null;

    const termInfo =
      this.registry.lookupBySurface(tok.morph.lexeme) ??
      this.registry.lookupBySurface(tok.morph.normalizedLexeme);

    const lines: string[] = [];
    lines.push(`**${tok.morph.lexeme}** (${tok.morph.canonicalKeyword})`);
    if (tok.morph.ownershipMarker) {
      lines.push(`Ownership: \`${tok.morph.ownershipMarker}\``);
    }
    if (tok.morph.effectMarker) {
      lines.push(`Effects: \`!{${tok.morph.effectMarker.join(", ")}}\``);
    }
    if (tok.kind === "IDENT" && doc.sema) {
      const sym = doc.sema.symbols.get(tok.value);
      if (sym) {
        lines.push(`Type: \`${formatAbuyaType(sym.ty)}\` | State: \`${sym.ownership}\``);
      }
    }
    if (termInfo) {
      lines.push(
        `Terminology Registry: \`${termInfo.validationStatus}\` — ${termInfo.proposedMeaning}`,
      );
    }

    return {
      contents: lines.join("\n\n"),
      token: tok.morph.lexeme,
      validationStatus: termInfo?.validationStatus,
    };
  }

  completion(uri: string, prefix = ""): LspCompletionItem[] {
    const items: LspCompletionItem[] = [];
    for (const rec of this.registry.all()) {
      items.push({
        label: rec.surface,
        kind: rec.category === "result_constructor" ? "constructor" : "keyword",
        detail: `${rec.proposedMeaning} [${rec.validationStatus}]`,
      });
    }
    for (const eff of EFFECT_KINDS) {
      items.push({
        label: `!{${eff}}`,
        kind: "effect",
        detail: `ABUYA effect capability '${eff}'`,
      });
    }
    const doc = this.docs.get(uri);
    if (doc?.sema) {
      for (const [name, sym] of doc.sema.symbols.entries()) {
        items.push({
          label: name,
          kind: sym.ty.kind === "Func" ? "function" : "keyword",
          detail: formatAbuyaType(sym.ty),
        });
      }
    }
    const normPrefix = prefix.normalize("NFC").toLowerCase();
    return normPrefix
      ? items.filter((it) => it.label.toLowerCase().startsWith(normPrefix))
      : items;
  }

  private analyzeDoc(uri: string, text: string, version: number): LspDiagnostic[] {
    const diagnostics: LspDiagnostic[] = [];
    const symbols: LspDocumentSymbol[] = [];
    const { tokens, errors: lexErrors } = tokenizeAbuya(text, this.registry);

    for (const e of lexErrors) {
      diagnostics.push(toLspDiag("error", e.code, e.message, e.span));
    }

    const parser = new AbuyaParser(tokens);
    const { program, errors: parseErrors } = parser.parseProgram();
    for (const e of parseErrors) {
      diagnostics.push(toLspDiag("error", e.code, e.message, e.span));
    }

    for (const item of program.items) {
      if (item.kind === "FuncDecl") {
        symbols.push({
          name: item.name,
          kind: item.isCoroutine ? "coroutine" : "function",
          line: item.span.line,
          col: item.span.col,
        });
      } else if (item.kind === "TypeDecl") {
        symbols.push({
          name: item.name,
          kind: "type",
          line: item.span.line,
          col: item.span.col,
        });
      } else if (item.kind === "Stmt" && item.stmt.kind === "Binding") {
        symbols.push({
          name: item.stmt.name,
          kind: "variable",
          line: item.stmt.span.line,
          col: item.stmt.span.col,
        });
      }
    }

    const sema = new AbuyaSemanticAnalyzer().analyze(program);
    for (const d of sema.diagnostics) {
      diagnostics.push(toLspDiag(d.level, d.code, d.message, d.span, d.hint));
    }

    this.docs.set(uri, {
      uri,
      version,
      text,
      tokens,
      sema,
      diagnostics,
      symbols,
    });
    return diagnostics;
  }
}

function toLspDiag(
  severity: "error" | "warning",
  code: string,
  message: string,
  span: SourceSpan,
  hint?: string,
): LspDiagnostic {
  const line = Math.max(0, span.line - 1);
  const character = Math.max(0, span.col - 1);
  const width = Math.max(1, span.graphemeEnd - span.graphemeStart);
  return {
    severity,
    code,
    message,
    hint,
    line,
    character,
    endLine: line,
    endCharacter: character + width,
  };
}
