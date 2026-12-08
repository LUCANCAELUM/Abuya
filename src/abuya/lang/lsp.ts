import fs from "node:fs";
import path from "node:path";
import { defaultTerminologyRegistry, type TerminologyRegistry } from "../TerminologyRegistry.js";
import type { ProgramAst, StmtNode } from "./ast.js";
import { formatAbuya } from "./formatter.js";
import { tokenizeAbuya, type AbuyaToken, type SourceSpan } from "./lexer.js";
import type {
  LspCompletionItem,
  LspDefinitionLocation,
  LspDiagnostic,
  LspDocumentSymbol,
  LspHoverResult,
  LspRange,
} from "./lspTypes.js";
import { AbuyaParser } from "./parser.js";
import { AbuyaSemanticAnalyzer, formatAbuyaType, type SemaResult } from "./sema.js";
import { EFFECT_KINDS } from "./spec.js";
import { FfiRegistry } from "./stdlib_ffi.js";

export type {
  LspCompletionItem,
  LspDefinitionLocation,
  LspDiagnostic,
  LspDocumentSymbol,
  LspHoverResult,
  LspRange,
};

interface OpenDocument {
  uri: string;
  version: number;
  text: string;
  tokens: AbuyaToken[];
  sema?: SemaResult;
  diagnostics: LspDiagnostic[];
  symbols: LspDocumentSymbol[];
  locals: LspDocumentSymbol[];
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "dist-electron", "target", ".aistudio", "release"]);

export class AbuyaLspServer {
  private docs = new Map<string, OpenDocument>();
  private workspaceDocs = new Map<string, OpenDocument>();
  private readonly registry: TerminologyRegistry;
  private readonly ffi = new FfiRegistry(true);

  constructor(registry: TerminologyRegistry = defaultTerminologyRegistry) {
    this.registry = registry;
  }

  didOpen(uri: string, text: string, version = 1): LspDiagnostic[] {
    const diags = this.analyzeAndStore(uri, text, version, true);
    return diags;
  }

  didChange(uri: string, text: string, version: number): LspDiagnostic[] {
    return this.analyzeAndStore(uri, text, version, true);
  }

  didClose(uri: string): void {
    this.docs.delete(uri);
  }

  indexWorkspace(rootDir: string, maxFiles = 120): number {
    if (!rootDir || !fs.existsSync(rootDir)) return 0;
    const files: string[] = [];
    const walk = (dir: string) => {
      if (files.length >= maxFiles) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (files.length >= maxFiles) return;
        if (SKIP_DIRS.has(ent.name)) continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          walk(full);
        } else if (ent.isFile() && (ent.name.endsWith(".aby") || ent.name.endsWith(".abu"))) {
          files.push(full);
        }
      }
    };
    walk(rootDir);

    let indexed = 0;
    for (const absPath of files) {
      try {
        const rel = path.relative(rootDir, absPath).replace(/\\/g, "/");
        const uri = `inmemory://workspace/${rel}`;
        const text = fs.readFileSync(absPath, "utf-8");
        this.analyzeAndStore(uri, text, 1, false);
        indexed += 1;
      } catch {
        // skip unreadable file
      }
    }
    return indexed;
  }

  getDiagnostics(uri: string): LspDiagnostic[] {
    return (this.docs.get(uri) ?? this.workspaceDocs.get(uri))?.diagnostics ?? [];
  }

  getDocumentSymbols(uri: string): LspDocumentSymbol[] {
    return (this.docs.get(uri) ?? this.workspaceDocs.get(uri))?.symbols ?? [];
  }

  formatDocument(uri: string): string | null {
    const doc = this.docs.get(uri) ?? this.workspaceDocs.get(uri);
    if (!doc) return null;
    return formatAbuya(doc.text);
  }

  hover(uri: string, line1Based: number, col1Based: number): LspHoverResult | null {
    const doc = this.docs.get(uri) ?? this.workspaceDocs.get(uri);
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
    if (tok.kind === "IDENT") {
      const ffiFn = this.ffi.get(tok.value);
      if (ffiFn) {
        const effs = ffiFn.effects?.length ? ` !{${ffiFn.effects.join(", ")}}` : "";
        lines.push(
          `Stdlib \`@${ffiFn.module}\`: arity \`${ffiFn.arity}\`${effs} — ${ffiFn.description}`,
        );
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

  definition(uri: string, line1Based: number, col1Based: number): LspDefinitionLocation | null {
    const doc = this.docs.get(uri) ?? this.workspaceDocs.get(uri);
    if (!doc) return null;

    const tok = doc.tokens.find((t) => {
      const sp = t.morph.sourceSpan;
      if (sp.line !== line1Based) return false;
      const len = Math.max(1, [...t.morph.lexeme].length);
      return col1Based >= sp.col && col1Based < sp.col + len;
    });
    if (!tok || tok.kind === "EOF") return null;

    const name = tok.value || tok.morph.lexeme;
    if (!name) return null;

    // 1. Check local parameters/bindings active at line1Based
    const localMatch = doc.locals.find(
      (l) =>
        l.name === name &&
        (l.scopeStartLine === undefined ||
          (line1Based >= l.scopeStartLine && line1Based <= (l.scopeEndLine ?? Number.MAX_SAFE_INTEGER))),
    );
    if (localMatch) {
      return toDefinitionLocation(uri, localMatch);
    }

    // 2. Check top-level / module symbols in current document
    const docMatch = doc.symbols.find((s) => s.name === name);
    if (docMatch) {
      return toDefinitionLocation(uri, docMatch);
    }

    // 3. Check all other open documents and indexed workspace files
    const searchPool: Array<[string, OpenDocument]> = [
      ...this.docs.entries(),
      ...this.workspaceDocs.entries(),
    ];
    for (const [otherUri, otherDoc] of searchPool) {
      if (otherUri === uri) continue;
      const crossMatch = otherDoc.symbols.find((s) => s.name === name);
      if (crossMatch) {
        return toDefinitionLocation(otherUri, crossMatch);
      }
    }

    return null;
  }

  completion(uri: string, prefix = "", line1Based?: number): LspCompletionItem[] {
    const items: LspCompletionItem[] = [];
    const seen = new Set<string>();
    const pushUnique = (item: LspCompletionItem) => {
      const key = `${item.kind}:${item.label}`;
      if (seen.has(key)) return;
      seen.add(key);
      items.push(item);
    };

    const doc = this.docs.get(uri) ?? this.workspaceDocs.get(uri);

    // 1. Local scope variables & parameters in active function
    if (doc && line1Based !== undefined) {
      for (const loc of doc.locals) {
        if (
          loc.scopeStartLine === undefined ||
          (line1Based >= loc.scopeStartLine && line1Based <= (loc.scopeEndLine ?? Number.MAX_SAFE_INTEGER))
        ) {
          pushUnique({
            label: loc.name,
            kind: "variable",
            detail: loc.detail ?? `${loc.kind} (local scope)`,
          });
        }
      }
    }

    // 2. Current document AST symbols & semantic types
    if (doc) {
      for (const sym of doc.symbols) {
        pushUnique({
          label: sym.name,
          kind:
            sym.kind === "function" || sym.kind === "coroutine"
              ? "function"
              : sym.kind === "type"
                ? "type"
                : sym.kind === "constructor"
                  ? "constructor"
                  : "variable",
          detail: sym.detail ?? `${sym.kind} (line ${sym.line})`,
        });
      }
      if (doc.sema) {
        for (const [name, sym] of doc.sema.symbols.entries()) {
          pushUnique({
            label: name,
            kind: sym.ty.kind === "Func" ? "function" : "variable",
            detail: formatAbuyaType(sym.ty),
          });
        }
      }
    }

    // 3. Cross-file workspace functions & types
    for (const [otherUri, otherDoc] of [...this.docs.entries(), ...this.workspaceDocs.entries()]) {
      if (otherUri === uri) continue;
      for (const sym of otherDoc.symbols) {
        if (sym.kind === "function" || sym.kind === "coroutine" || sym.kind === "type" || sym.kind === "constructor") {
          const shortFile = otherUri.replace(/^inmemory:\/\/workspace\//, "").replace(/^file:\/\/\//, "");
          pushUnique({
            label: sym.name,
            kind: sym.kind === "type" ? "type" : sym.kind === "constructor" ? "constructor" : "function",
            detail: `${sym.detail ?? sym.kind} · ${shortFile}`,
          });
        }
      }
    }

    // 4. Built-in FFI Stdlib functions
    for (const fn of this.ffi.list()) {
      const effs = fn.effects?.length ? ` !{${fn.effects.join(", ")}}` : "";
      pushUnique({
        label: fn.name,
        kind: "function",
        detail: `@${fn.module}: (${fn.arity} args)${effs}`,
        documentation: fn.description,
      });
    }

    // 5. Language Registry keywords & constructors
    for (const rec of this.registry.all()) {
      pushUnique({
        label: rec.surface,
        kind: rec.category === "result_constructor" ? "constructor" : "keyword",
        detail: `${rec.proposedMeaning} [${rec.validationStatus}]`,
      });
    }

    // 6. Effect annotations
    for (const eff of EFFECT_KINDS) {
      pushUnique({
        label: `!{${eff}}`,
        kind: "effect",
        detail: `ABUYA effect capability '${eff}'`,
      });
    }

    const normPrefix = prefix.normalize("NFC").toLowerCase();
    return normPrefix
      ? items.filter((it) => it.label.toLowerCase().startsWith(normPrefix))
      : items;
  }

  private analyzeAndStore(uri: string, text: string, version: number, isOpen: boolean): LspDiagnostic[] {
    const diagnostics: LspDiagnostic[] = [];
    const symbols: LspDocumentSymbol[] = [];
    const locals: LspDocumentSymbol[] = [];
    const { tokens, errors: lexErrors } = tokenizeAbuya(text, this.registry);

    for (const e of lexErrors) {
      diagnostics.push(toLspDiag("error", e.code, e.message, e.span));
    }

    const parser = new AbuyaParser(tokens);
    const { program, errors: parseErrors } = parser.parseProgram();
    for (const e of parseErrors) {
      diagnostics.push(toLspDiag("error", e.code, e.message, e.span));
    }

    collectProgramSymbols(program, text, symbols, locals);

    const sema = new AbuyaSemanticAnalyzer().analyze(program);
    for (const d of sema.diagnostics) {
      diagnostics.push(toLspDiag(d.level, d.code, d.message, d.span, d.hint));
    }

    const record: OpenDocument = {
      uri,
      version,
      text,
      tokens,
      sema,
      diagnostics,
      symbols,
      locals,
    };

    if (isOpen) {
      this.docs.set(uri, record);
    } else {
      this.workspaceDocs.set(uri, record);
    }
    return diagnostics;
  }
}

function collectProgramSymbols(
  program: ProgramAst,
  text: string,
  symbols: LspDocumentSymbol[],
  locals: LspDocumentSymbol[],
): void {
  const totalLines = text.split(/\r?\n/).length;

  const collectStmtLocals = (stmts: StmtNode[], scopeStartLine: number, scopeEndLine: number) => {
    for (const s of stmts) {
      if (s.kind === "Binding") {
        locals.push({
          name: s.name,
          kind: "variable",
          line: s.span.line,
          col: s.span.col,
          endCol: s.span.col + s.name.length,
          detail: s.ty ? `binding : ${s.ty.name}` : "local binding",
          scopeStartLine,
          scopeEndLine,
        });
      } else if (s.kind === "For") {
        locals.push({
          name: s.variable,
          kind: "variable",
          line: s.span.line,
          col: s.span.col,
          endCol: s.span.col + s.variable.length,
          detail: "loop variable",
          scopeStartLine: s.span.line,
          scopeEndLine,
        });
        collectStmtLocals(s.body, s.span.line, scopeEndLine);
      } else if (s.kind === "Conditional") {
        collectStmtLocals(s.thenBlock, scopeStartLine, scopeEndLine);
        if (s.elseBlock) collectStmtLocals(s.elseBlock, scopeStartLine, scopeEndLine);
      } else if (s.kind === "While" || s.kind === "Repeat") {
        collectStmtLocals(s.body, scopeStartLine, scopeEndLine);
      } else if (s.kind === "Block") {
        collectStmtLocals(s.stmts, s.span.line, scopeEndLine);
      }
    }
  };

  for (let i = 0; i < program.items.length; i++) {
    const item = program.items[i];
    if (item.kind === "FuncDecl") {
      const nextItem = program.items[i + 1];
      const scopeEnd =
        nextItem && "span" in nextItem && nextItem.span
          ? Math.max(item.span.line, nextItem.span.line - 1)
          : totalLines;
      const paramStr = item.params.map((p) => `${p.ownership ?? ""}${p.name}: ${p.ty.name}`).join(", ");
      const retStr = item.returnType ? ` -> ${item.returnType.name}` : "";
      const effStr = item.effects.length ? ` !{${item.effects.join(", ")}}` : "";
      symbols.push({
        name: item.name,
        kind: item.isCoroutine ? "coroutine" : "function",
        line: item.span.line,
        col: item.span.col,
        endCol: item.span.col + item.name.length,
        detail: `${item.isCoroutine ? "miyo" : "tich"} ${item.name}(${paramStr})${retStr}${effStr}`,
      });
      for (const p of item.params) {
        locals.push({
          name: p.name,
          kind: "parameter",
          line: p.span.line,
          col: p.span.col,
          endCol: p.span.col + p.name.length,
          detail: `param ${p.ownership ?? ""}${p.name}: ${p.ty.name}`,
          scopeStartLine: item.span.line,
          scopeEndLine: scopeEnd,
        });
      }
      collectStmtLocals(item.body, item.span.line, scopeEnd);
    } else if (item.kind === "TypeDecl") {
      symbols.push({
        name: item.name,
        kind: "type",
        line: item.span.line,
        col: item.span.col,
        endCol: item.span.col + item.name.length,
        detail: `kido ${item.name} = ${item.variants.map((v) => v.name).join(" | ")}`,
      });
      for (const v of item.variants) {
        symbols.push({
          name: v.name,
          kind: "constructor",
          line: v.span.line,
          col: v.span.col,
          endCol: v.span.col + v.name.length,
          detail: `variant of ${item.name}`,
        });
      }
    } else if (item.kind === "Stmt" && item.stmt.kind === "Binding") {
      symbols.push({
        name: item.stmt.name,
        kind: "variable",
        line: item.stmt.span.line,
        col: item.stmt.span.col,
        endCol: item.stmt.span.col + item.stmt.name.length,
        detail: item.stmt.ty ? `kido ${item.stmt.ty.name}` : "top-level binding",
      });
    }
  }
}

function toDefinitionLocation(uri: string, sym: LspDocumentSymbol): LspDefinitionLocation {
  const line = Math.max(0, sym.line - 1);
  const startChar = Math.max(0, sym.col - 1);
  const endChar = Math.max(startChar + 1, (sym.endCol ?? sym.col + sym.name.length) - 1);
  return {
    uri,
    range: {
      start: { line, character: startChar },
      end: { line, character: endChar },
    },
    symbolName: sym.name,
    kind: sym.kind,
  };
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
