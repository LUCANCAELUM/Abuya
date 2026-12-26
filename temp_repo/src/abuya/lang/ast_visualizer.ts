import fs from "node:fs";
import path from "node:path";
import type {
  Expr as LegacyExpr,
  Pattern as LegacyPattern,
  Program as LegacyProgram,
  Stmt as LegacyStmt,
} from "../ast.js";
import { tokenize as tokenizeLegacy } from "../lexer.js";
import { parse as parseLegacy } from "../parser.js";
import type {
  ExprNode,
  ModuleItem,
  PatternNode,
  ProgramAst,
  StmtNode,
  TypeExpr,
} from "./ast.js";
import { tokenizeAbuya, type LexError, type SourceSpan } from "./lexer.js";
import { AbuyaParser, type ParseError } from "./parser.js";

export type AstNodeCategory =
  | "program"
  | "declaration"
  | "statement"
  | "expression"
  | "pattern"
  | "type"
  | "literal";

export interface AstVisualNode {
  id: string;
  kind: string;
  label: string;
  detail?: string;
  category: AstNodeCategory;
  span?: { line: number; col: number };
  badges?: string[];
  children: AstVisualNode[];
}

export interface AstVisualStats {
  totalNodes: number;
  maxDepth: number;
  declarations: number;
  statements: number;
  expressions: number;
  patterns: number;
  literals: number;
}

export interface AstVisualTree {
  languageMode: "aby" | "abu";
  root: AstVisualNode;
  stats: AstVisualStats;
}

export interface AstVisualizeOptions {
  mode?: "auto" | "aby" | "abu";
  title?: string;
  showSpans?: boolean;
  maxDepth?: number;
}

export interface AstSnippetVisualizationResult {
  ok: boolean;
  mode: "aby" | "abu";
  lexErrors: LexError[];
  parseErrors: ParseError[];
  error?: string;
  tree?: AstVisualTree;
  json: string;
  ascii: string;
  svg: string;
  dot: string;
}

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function shortSpan(span?: SourceSpan): { line: number; col: number } | undefined {
  return span ? { line: span.line, col: span.col } : undefined;
}

function formatTypeExpr(te: TypeExpr): string {
  const prefix =
    te.ownership === "Owned"
      ? "^"
      : te.ownership === "ExclusiveBorrow"
        ? "&!"
        : te.ownership === "SharedBorrow"
          ? "&"
          : "";
  const generics = te.genericArgs.length > 0 ? `<${te.genericArgs.map(formatTypeExpr).join(", ")}>` : "";
  return `${prefix}${te.name}${generics}`;
}

function ownershipSymbol(marker: string | null | undefined): string | null {
  if (marker === "Owned") return "^";
  if (marker === "SharedBorrow") return "&";
  if (marker === "ExclusiveBorrow") return "&!";
  return null;
}

class AstTreeBuilder {
  private counter = 0;

  private nextId(): string {
    this.counter += 1;
    return `ast_${this.counter}`;
  }

  private node(
    kind: string,
    label: string,
    category: AstNodeCategory,
    children: AstVisualNode[] = [],
    opts: { detail?: string; span?: { line: number; col: number }; badges?: string[] } = {},
  ): AstVisualNode {
    return {
      id: this.nextId(),
      kind,
      label,
      category,
      detail: opts.detail,
      span: opts.span,
      badges: opts.badges && opts.badges.length > 0 ? opts.badges : undefined,
      children,
    };
  }

  // ==================== .aby (ABUYA Independent AST) ====================

  buildAbyProgram(program: ProgramAst): AstVisualTree {
    const children = program.items.map((item) => this.visitAbyModuleItem(item));
    const root = this.node("ProgramAst", "Program", "program", children, {
      detail: `${program.items.length} item(s)`,
    });
    return {
      languageMode: "aby",
      root,
      stats: computeTreeStats(root),
    };
  }

  private visitAbyModuleItem(item: ModuleItem): AstVisualNode {
    switch (item.kind) {
      case "Import":
        return this.node("Import", `import ${item.path.join(".")}`, "declaration", [], {
          detail: item.alias ? `as ${item.alias}` : undefined,
          span: shortSpan(item.span),
        });
      case "TypeDecl": {
        const variantNodes = item.variants.map((v) =>
          this.node(
            "TypeVariant",
            v.name,
            "type",
            v.fields.map((f) => this.node("TypeExpr", formatTypeExpr(f), "type")),
            { span: shortSpan(v.span) },
          ),
        );
        const generics = item.typeParams.length > 0 ? `<${item.typeParams.join(", ")}>` : "";
        return this.node("TypeDecl", `type ${item.name}${generics}`, "declaration", variantNodes, {
          span: shortSpan(item.span),
        });
      }
      case "FuncDecl": {
        const paramNodes = item.params.map((p) => {
          const own = ownershipSymbol(p.ownership);
          return this.node("Param", `${own ?? ""}${p.name}: ${formatTypeExpr(p.ty)}`, "type", [], {
            span: shortSpan(p.span),
            badges: own ? [own] : undefined,
          });
        });
        const retNode = item.returnType
          ? [this.node("ReturnType", `-> ${formatTypeExpr(item.returnType)}`, "type")]
          : [];
        const bodyNodes = item.body.map((s) => this.visitAbyStmt(s));
        const effBadge = `!{${item.effectAnnotation.effects.join(", ")}}`;
        const badges = item.isCoroutine ? ["miyo", effBadge] : [effBadge];
        return this.node(
          item.isCoroutine ? "CoroutineDecl" : "FuncDecl",
          `${item.isCoroutine ? "miyo" : "fn"} ${item.name}()`,
          "declaration",
          [...paramNodes, ...retNode, ...bodyNodes],
          {
            span: shortSpan(item.span),
            badges,
          },
        );
      }
      case "Stmt":
        return this.visitAbyStmt(item.stmt);
    }
  }

  private visitAbyStmt(stmt: StmtNode): AstVisualNode {
    switch (stmt.kind) {
      case "Binding": {
        const own = ownershipSymbol(stmt.ownership);
        const tyStr = stmt.ty ? `: ${formatTypeExpr(stmt.ty)}` : "";
        return this.node(
          "Binding",
          `chwech ${own ?? ""}${stmt.name}${tyStr}`,
          "statement",
          [this.visitAbyExpr(stmt.value)],
          {
            span: shortSpan(stmt.span),
            badges: own ? [own] : undefined,
          },
        );
      }
      case "AssignStmt":
        return this.node(
          "AssignStmt",
          `Assign (${stmt.op})`,
          "statement",
          [this.visitAbyExpr(stmt.target), this.visitAbyExpr(stmt.value)],
          { span: shortSpan(stmt.span) },
        );
      case "Conditional": {
        const children: AstVisualNode[] = [
          this.node("Condition", "cond", "expression", [this.visitAbyExpr(stmt.cond)]),
          this.node(
            "ThenBranch",
            "then",
            "statement",
            stmt.thenBlock.map((s) => this.visitAbyStmt(s)),
          ),
        ];
        if (stmt.elseBlock) {
          children.push(
            this.node(
              "ElseBranch",
              "else",
              "statement",
              stmt.elseBlock.map((s) => this.visitAbyStmt(s)),
            ),
          );
        }
        return this.node("Conditional", "nyiso (if)", "statement", children, {
          span: shortSpan(stmt.span),
        });
      }
      case "While":
        return this.node(
          "While",
          "while",
          "statement",
          [
            this.visitAbyExpr(stmt.cond),
            ...stmt.body.map((s) => this.visitAbyStmt(s)),
          ],
          { span: shortSpan(stmt.span) },
        );
      case "For":
        return this.node(
          "For",
          `for ${stmt.variable}`,
          "statement",
          [
            this.visitAbyExpr(stmt.iterable),
            ...stmt.body.map((s) => this.visitAbyStmt(s)),
          ],
          { span: shortSpan(stmt.span) },
        );
      case "Repeat":
        return this.node(
          "Repeat",
          "repeat",
          "statement",
          [
            this.visitAbyExpr(stmt.count),
            ...stmt.body.map((s) => this.visitAbyStmt(s)),
          ],
          { span: shortSpan(stmt.span) },
        );
      case "Return":
        return this.node(
          "Return",
          "dwoko",
          "statement",
          stmt.value ? [this.visitAbyExpr(stmt.value)] : [],
          { span: shortSpan(stmt.span) },
        );
      case "Yield":
        return this.node("Yield", "chiw_achiel", "statement", [this.visitAbyExpr(stmt.value)], {
          span: shortSpan(stmt.span),
        });
      case "Break":
        return this.node("Break", "wuok", "statement", [], {
          span: shortSpan(stmt.span),
        });
      case "Continue":
        return this.node("Continue", "dhi_nyime", "statement", [], {
          span: shortSpan(stmt.span),
        });
      case "ExprStmt":
        return this.node("ExprStmt", "ExprStmt", "statement", [this.visitAbyExpr(stmt.expr)], {
          span: shortSpan(stmt.span),
        });
      case "Block": {
        const effBadge = stmt.effectAnnotation.explicit
          ? `!{${stmt.effectAnnotation.effects.join(", ")}}`
          : undefined;
        return this.node(
          "Block",
          "Block",
          "statement",
          stmt.stmts.map((s) => this.visitAbyStmt(s)),
          {
            span: shortSpan(stmt.span),
            badges: effBadge ? [effBadge] : undefined,
          },
        );
      }
    }
  }

  private visitAbyExpr(expr: ExprNode): AstVisualNode {
    switch (expr.kind) {
      case "Int":
        return this.node("Int", expr.value.toString(), "literal", [], { span: shortSpan(expr.span) });
      case "Float":
        return this.node("Float", String(expr.value), "literal", [], { span: shortSpan(expr.span) });
      case "Str":
        return this.node("Str", JSON.stringify(expr.value), "literal", [], { span: shortSpan(expr.span) });
      case "Bool":
        return this.node("Bool", expr.value ? "adiera" : "miriambo", "literal", [], {
          span: shortSpan(expr.span),
        });
      case "Ident":
        return this.node("Ident", expr.name, "expression", [], { span: shortSpan(expr.span) });
      case "Array":
        return this.node(
          "Array",
          `Array [${expr.items.length}]`,
          "expression",
          expr.items.map((it) => this.visitAbyExpr(it)),
          { span: shortSpan(expr.span) },
        );
      case "Unary":
        return this.node("Unary", `Unary (${expr.op})`, "expression", [this.visitAbyExpr(expr.expr)], {
          span: shortSpan(expr.span),
        });
      case "Morph": {
        const sym = ownershipSymbol(expr.marker) ?? expr.marker;
        return this.node("Morph", `Morph (${sym})`, "expression", [this.visitAbyExpr(expr.expr)], {
          span: shortSpan(expr.span),
          badges: [sym],
        });
      }
      case "Binary":
        return this.node(
          "Binary",
          `Binary (${expr.op})`,
          "expression",
          [this.visitAbyExpr(expr.left), this.visitAbyExpr(expr.right)],
          { span: shortSpan(expr.span) },
        );
      case "Assign":
        return this.node(
          "Assign",
          `Assign (${expr.op})`,
          "expression",
          [this.visitAbyExpr(expr.target), this.visitAbyExpr(expr.value)],
          { span: shortSpan(expr.span) },
        );
      case "Pipe":
        return this.node(
          "Pipe",
          "Pipe (|>)",
          "expression",
          [this.visitAbyExpr(expr.left), this.visitAbyExpr(expr.right)],
          { span: shortSpan(expr.span) },
        );
      case "Call":
        return this.node(
          "Call",
          "Call",
          "expression",
          [this.visitAbyExpr(expr.callee), ...expr.args.map((a) => this.visitAbyExpr(a))],
          { span: shortSpan(expr.span) },
        );
      case "Field":
        return this.node("Field", `.${expr.field}`, "expression", [this.visitAbyExpr(expr.target)], {
          span: shortSpan(expr.span),
        });
      case "Index":
        return this.node(
          "Index",
          "Index []",
          "expression",
          [this.visitAbyExpr(expr.target), this.visitAbyExpr(expr.index)],
          { span: shortSpan(expr.span) },
        );
      case "ResultOk":
        return this.node("ResultOk", "Yie(...)", "expression", [this.visitAbyExpr(expr.value)], {
          span: shortSpan(expr.span),
        });
      case "ResultErr":
        return this.node("ResultErr", "Ketho(...)", "expression", [this.visitAbyExpr(expr.value)], {
          span: shortSpan(expr.span),
        });
      case "Match": {
        const armNodes = expr.arms.map((arm) => {
          const armChildren: AstVisualNode[] = [this.visitAbyPattern(arm.pattern)];
          if (arm.guard) {
            armChildren.push(this.node("Guard", "if", "expression", [this.visitAbyExpr(arm.guard)]));
          }
          armChildren.push(this.visitAbyExpr(arm.body));
          return this.node("MatchArm", "Arm =>", "pattern", armChildren, {
            span: shortSpan(arm.span),
          });
        });
        return this.node(
          "Match",
          "nyiso (match)",
          "expression",
          [this.visitAbyExpr(expr.subject), ...armNodes],
          { span: shortSpan(expr.span) },
        );
      }
    }
  }

  private visitAbyPattern(pat: PatternNode): AstVisualNode {
    switch (pat.kind) {
      case "Wildcard":
        return this.node("Wildcard", "_", "pattern", [], { span: shortSpan(pat.span) });
      case "Ident":
        return this.node("PatIdent", pat.name, "pattern", [], { span: shortSpan(pat.span) });
      case "IntLit":
        return this.node("PatInt", pat.value.toString(), "pattern", [], { span: shortSpan(pat.span) });
      case "StrLit":
        return this.node("PatStr", JSON.stringify(pat.value), "pattern", [], {
          span: shortSpan(pat.span),
        });
      case "BoolLit":
        return this.node("PatBool", pat.value ? "adiera" : "miriambo", "pattern", [], {
          span: shortSpan(pat.span),
        });
      case "Ctor":
        return this.node(
          "PatCtor",
          `${pat.name}(...)`,
          "pattern",
          pat.args.map((a) => this.visitAbyPattern(a)),
          { span: shortSpan(pat.span) },
        );
    }
  }

  // ==================== .abu (Dholuo Classic AST) ====================

  buildAbuProgram(program: LegacyProgram): AstVisualTree {
    const children = program.body.map((s) => this.visitAbuStmt(s));
    const root = this.node("Program", "Program (.abu)", "program", children, {
      detail: `${program.body.length} stmt(s)`,
      span: { line: program.line, col: program.col },
    });
    return {
      languageMode: "abu",
      root,
      stats: computeTreeStats(root),
    };
  }

  private visitAbuStmt(stmt: LegacyStmt): AstVisualNode {
    const span = { line: stmt.line, col: stmt.col };
    switch (stmt.kind) {
      case "Program":
        return this.node(
          "Program",
          "Program",
          "program",
          stmt.body.map((s) => this.visitAbuStmt(s)),
          { span },
        );
      case "Let":
        return this.node(
          stmt.const ? "Const" : "Let",
          `${stmt.const ? "chik" : "ket"} ${stmt.name}${stmt.typeAnn ? `: ${stmt.typeAnn}` : ""}`,
          "statement",
          [this.visitAbuExpr(stmt.value)],
          { span },
        );
      case "Assign":
        return this.node("Assign", `${stmt.name} =`, "statement", [this.visitAbuExpr(stmt.value)], { span });
      case "IndexAssign":
        return this.node(
          "IndexAssign",
          "IndexAssign []=",
          "statement",
          [this.visitAbuExpr(stmt.target), this.visitAbuExpr(stmt.index), this.visitAbuExpr(stmt.value)],
          { span },
        );
      case "MemberAssign":
        return this.node(
          "MemberAssign",
          `.${stmt.name} =`,
          "statement",
          [this.visitAbuExpr(stmt.target), this.visitAbuExpr(stmt.value)],
          { span },
        );
      case "Print":
        return this.node("Print", "nyis", "statement", stmt.args.map((a) => this.visitAbuExpr(a)), { span });
      case "If": {
        const ch = [
          this.node("Cond", "ka", "expression", [this.visitAbuExpr(stmt.cond)]),
          this.node(
            "Then",
            "then",
            "statement",
            stmt.then.map((s) => this.visitAbuStmt(s)),
          ),
        ];
        if (stmt.orelse) {
          ch.push(
            this.node(
              "Else",
              "to",
              "statement",
              stmt.orelse.map((s) => this.visitAbuStmt(s)),
            ),
          );
        }
        return this.node("If", "ka / to", "statement", ch, { span });
      }
      case "While":
        return this.node(
          "While",
          "kinde",
          "statement",
          [this.visitAbuExpr(stmt.cond), ...stmt.body.map((s) => this.visitAbuStmt(s))],
          { span },
        );
      case "Repeat":
        return this.node(
          "Repeat",
          "kendo ... sa",
          "statement",
          [this.visitAbuExpr(stmt.count), ...stmt.body.map((s) => this.visitAbuStmt(s))],
          { span },
        );
      case "For":
        return this.node(
          "For",
          `kuom ${stmt.var}`,
          "statement",
          [this.visitAbuExpr(stmt.iterable), ...stmt.body.map((s) => this.visitAbuStmt(s))],
          { span },
        );
      case "FuncDef": {
        const effBadge = `!{${stmt.effectAnnotation.effects.join(", ")}}`;
        return this.node(
          "FuncDef",
          `tich ${stmt.name}(${stmt.params.join(", ")})`,
          "declaration",
          stmt.body.map((s) => this.visitAbuStmt(s)),
          { span, badges: [effBadge] },
        );
      }
      case "Return":
        return this.node("Return", "dok", "statement", stmt.value ? [this.visitAbuExpr(stmt.value)] : [], {
          span,
        });
      case "Yield":
        return this.node("Yield", "miyo", "statement", stmt.value ? [this.visitAbuExpr(stmt.value)] : [], {
          span,
        });
      case "Break":
        return this.node("Break", "we", "statement", [], { span });
      case "Continue":
        return this.node("Continue", "dhi nyime", "statement", [], { span });
      case "Import":
        return this.node("Import", `kel ${JSON.stringify(stmt.path)}`, "declaration", [], {
          detail: stmt.alias ? `kaka ${stmt.alias}` : undefined,
          span,
        });
      case "ClassDef":
        return this.node(
          "ClassDef",
          `kido ${stmt.name}`,
          "declaration",
          stmt.methods.map((m) => this.visitAbuStmt(m)),
          { span },
        );
      case "InterfaceDef":
        return this.node("InterfaceDef", `chike ${stmt.name}`, "declaration", [], {
          detail: `${stmt.methods.length} method(s)`,
          span,
        });
      case "Try":
        return this.node(
          "Try",
          "tem",
          "statement",
          [
            ...stmt.body.map((s) => this.visitAbuStmt(s)),
            ...(stmt.handler ?? []).map((s) => this.visitAbuStmt(s)),
            ...(stmt.final ?? []).map((s) => this.visitAbuStmt(s)),
          ],
          { span },
        );
      case "Throw":
        return this.node("Throw", "wito", "statement", [this.visitAbuExpr(stmt.value)], { span });
      case "Match":
        return this.node(
          "Match",
          "pimo",
          "statement",
          [
            this.visitAbuExpr(stmt.subject),
            ...stmt.cases.map(([pat, body]) =>
              this.node("Case", "ka", "pattern", [
                this.visitAbuPattern(pat),
                ...body.map((s) => this.visitAbuStmt(s)),
              ]),
            ),
          ],
          { span },
        );
      case "SeqBlock":
        return this.node(
          "SeqBlock",
          stmt.label ?? "SeqBlock",
          "statement",
          stmt.body.map((s) => this.visitAbuStmt(s)),
          {
            span,
            badges: stmt.effectAnnotation.explicit
              ? [`!{${stmt.effectAnnotation.effects.join(", ")}}`]
              : undefined,
          },
        );
      case "ExprStmt":
        return this.node("ExprStmt", "ExprStmt", "statement", [this.visitAbuExpr(stmt.expr)], { span });
    }
  }

  private visitAbuExpr(expr: LegacyExpr): AstVisualNode {
    const span = { line: expr.line, col: expr.col };
    switch (expr.kind) {
      case "Num":
        return this.node("Num", String(expr.value), "literal", [], { span });
      case "Str":
        return this.node("Str", JSON.stringify(expr.value), "literal", [], { span });
      case "Bool":
        return this.node("Bool", expr.value ? "adier" : "miriambo", "literal", [], { span });
      case "Null":
        return this.node("Null", "onge", "literal", [], { span });
      case "Name":
        return this.node("Name", expr.name, "expression", [], { span });
      case "Unary":
        return this.node("Unary", `Unary (${expr.op})`, "expression", [this.visitAbuExpr(expr.operand)], {
          span,
        });
      case "Binary":
        return this.node(
          "Binary",
          `Binary (${expr.op})`,
          "expression",
          [this.visitAbuExpr(expr.left), this.visitAbuExpr(expr.right)],
          { span },
        );
      case "Call":
        return this.node(
          "Call",
          "Call",
          "expression",
          [this.visitAbuExpr(expr.callee), ...expr.args.map((a) => this.visitAbuExpr(a))],
          { span },
        );
      case "ListLit":
        return this.node("List", `List [${expr.items.length}]`, "expression", expr.items.map((x) => this.visitAbuExpr(x)), {
          span,
        });
      case "TupleLit":
        return this.node(
          "Tuple",
          `Tuple (${expr.items.length})`,
          "expression",
          expr.items.map((x) => this.visitAbuExpr(x)),
          { span },
        );
      case "SetLit":
        return this.node("Set", `Set {${expr.items.length}}`, "expression", expr.items.map((x) => this.visitAbuExpr(x)), {
          span,
        });
      case "MapLit":
        return this.node(
          "Map",
          `Map {${expr.pairs.length}}`,
          "expression",
          expr.pairs.flatMap(([k, v]) => [this.visitAbuExpr(k), this.visitAbuExpr(v)]),
          { span },
        );
      case "Index":
        return this.node(
          "Index",
          "Index []",
          "expression",
          [this.visitAbuExpr(expr.target), this.visitAbuExpr(expr.index)],
          { span },
        );
      case "Member":
        return this.node("Member", `.${expr.name}`, "expression", [this.visitAbuExpr(expr.target)], {
          span,
        });
      case "Await":
        return this.node("Await", "rit", "expression", [this.visitAbuExpr(expr.expr)], { span });
    }
  }

  private visitAbuPattern(pat: LegacyPattern): AstVisualNode {
    const span = { line: pat.line, col: pat.col };
    switch (pat.kind) {
      case "PLit":
        return this.node("PLit", String(pat.value), "pattern", [], { span });
      case "PBind":
        return this.node("PBind", pat.name ?? "_", "pattern", [], { span });
      case "PSeq":
        return this.node(
          "PSeq",
          pat.seqKind,
          "pattern",
          pat.items.map((i) => this.visitAbuPattern(i)),
          { span },
        );
      case "POr":
        return this.node(
          "POr",
          "|",
          "pattern",
          pat.alts.map((a) => this.visitAbuPattern(a)),
          { span },
        );
    }
  }
}

function computeTreeStats(root: AstVisualNode): AstVisualStats {
  let totalNodes = 0;
  let maxDepth = 0;
  let declarations = 0;
  let statements = 0;
  let expressions = 0;
  let patterns = 0;
  let literals = 0;

  const walk = (n: AstVisualNode, depth: number) => {
    totalNodes += 1;
    if (depth > maxDepth) maxDepth = depth;
    if (n.category === "declaration") declarations += 1;
    else if (n.category === "statement") statements += 1;
    else if (n.category === "expression") expressions += 1;
    else if (n.category === "pattern") patterns += 1;
    else if (n.category === "literal") literals += 1;
    for (const ch of n.children) walk(ch, depth + 1);
  };

  walk(root, 1);
  return { totalNodes, maxDepth, declarations, statements, expressions, patterns, literals };
}

/**
 * Builds a structured visual tree directly from a parsed .aby ProgramAst or .abu Program.
 */
export function buildAstVisualTree(ast: ProgramAst | LegacyProgram): AstVisualTree {
  const builder = new AstTreeBuilder();
  if ("items" in ast) {
    return builder.buildAbyProgram(ast);
  }
  return builder.buildAbuProgram(ast);
}

/**
 * Renders an AstVisualTree using crisp Unicode box-drawing characters.
 */
export function renderAstTreeAscii(
  tree: AstVisualTree,
  options: { showSpans?: boolean; maxDepth?: number } = {},
): string {
  const showSpans = options.showSpans ?? true;
  const maxDepth = options.maxDepth ?? Number.POSITIVE_INFINITY;
  const lines: string[] = [
    `ABUYA AST (${tree.languageMode === "aby" ? ".aby" : ".abu"}) — nodes: ${tree.stats.totalNodes}, depth: ${tree.stats.maxDepth}, decls: ${tree.stats.declarations}, stmts: ${tree.stats.statements}, exprs: ${tree.stats.expressions}`,
  ];

  const formatNode = (n: AstVisualNode): string => {
    const badges = n.badges?.length ? ` [${n.badges.join(" ")}]` : "";
    const detail = n.detail ? ` (${n.detail})` : "";
    const span = showSpans && n.span ? ` @${n.span.line}:${n.span.col}` : "";
    const main = n.label === n.kind ? n.kind : `${n.kind}: ${n.label}`;
    return `${main}${detail}${badges}${span}`;
  };

  lines.push(formatNode(tree.root));

  const walk = (children: AstVisualNode[], prefix: string, depth: number) => {
    if (depth > maxDepth) return;
    children.forEach((child, idx) => {
      const isLast = idx === children.length - 1;
      const connector = isLast ? "└── " : "├── ";
      lines.push(`${prefix}${connector}${formatNode(child)}`);
      if (child.children.length > 0 && depth < maxDepth) {
        const nextPrefix = prefix + (isLast ? "    " : "│   ");
        walk(child.children, nextPrefix, depth + 1);
      }
    });
  };

  walk(tree.root.children, "", 1);
  return lines.join("\n");
}

const CATEGORY_COLORS: Record<AstNodeCategory, { fill: string; stroke: string; text: string }> = {
  program: { fill: "#0f172a", stroke: "#38bdf8", text: "#f8fafc" },
  declaration: { fill: "#0c4a6e", stroke: "#38bdf8", text: "#f0f9ff" },
  statement: { fill: "#1e293b", stroke: "#818cf8", text: "#e2e8f0" },
  expression: { fill: "#064e3b", stroke: "#10b981", text: "#ecfdf5" },
  pattern: { fill: "#4c1d95", stroke: "#a855f7", text: "#f5f3ff" },
  type: { fill: "#312e81", stroke: "#6366f1", text: "#e0e7ff" },
  literal: { fill: "#78350f", stroke: "#f59e0b", text: "#fef3c7" },
};

/**
 * Renders a top-down hierarchical SVG diagram of the AST.
 */
export function renderAstTreeSvg(
  tree: AstVisualTree,
  options: { title?: string; showSpans?: boolean } = {},
): string {
  const showSpans = options.showSpans ?? true;
  const nodeW = 168;
  const nodeH = 46;
  const xGap = 24;
  const yGap = 42;
  const padX = 36;
  const padTop = 74;

  // Tidy leaf-slot tree layout
  const leafWidth = new Map<string, number>();
  const measureWidth = (n: AstVisualNode): number => {
    if (n.children.length === 0) {
      leafWidth.set(n.id, nodeW);
      return nodeW;
    }
    let sum = 0;
    n.children.forEach((c, idx) => {
      if (idx > 0) sum += xGap;
      sum += measureWidth(c);
    });
    const w = Math.max(nodeW, sum);
    leafWidth.set(n.id, w);
    return w;
  };
  const totalWidth = measureWidth(tree.root);

  const positions = new Map<string, { x: number; y: number }>();
  let maxY = padTop + nodeH;

  const assignPos = (n: AstVisualNode, leftX: number, depth: number) => {
    const w = leafWidth.get(n.id) ?? nodeW;
    const x = leftX + w / 2 - nodeW / 2;
    const y = padTop + depth * (nodeH + yGap);
    positions.set(n.id, { x, y });
    if (y + nodeH > maxY) maxY = y + nodeH;

    let cursor = leftX;
    if (n.children.length > 0) {
      let childrenTotal = 0;
      n.children.forEach((c, idx) => {
        if (idx > 0) childrenTotal += xGap;
        childrenTotal += leafWidth.get(c.id) ?? nodeW;
      });
      if (childrenTotal < w) cursor += (w - childrenTotal) / 2;
    }
    for (const c of n.children) {
      const cw = leafWidth.get(c.id) ?? nodeW;
      assignPos(c, cursor, depth + 1);
      cursor += cw + xGap;
    }
  };
  assignPos(tree.root, padX, 0);

  const svgW = Math.max(640, totalWidth + padX * 2);
  const svgH = Math.max(300, maxY + 40);

  const edges: string[] = [];
  const nodesSvg: string[] = [];

  const renderRec = (n: AstVisualNode) => {
    const pos = positions.get(n.id)!;
    const palette = CATEGORY_COLORS[n.category];

    for (const ch of n.children) {
      const cpos = positions.get(ch.id)!;
      const x1 = pos.x + nodeW / 2;
      const y1 = pos.y + nodeH;
      const x2 = cpos.x + nodeW / 2;
      const y2 = cpos.y;
      const midY = (y1 + y2) / 2;
      edges.push(
        `<path d="M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}" fill="none" stroke="#475569" stroke-width="1.6" />`,
      );
      renderRec(ch);
    }

    const rawLabel = n.label.length > 21 ? n.label.slice(0, 19) + ".." : n.label;
    const subParts: string[] = [n.kind];
    if (n.badges && n.badges.length > 0) subParts.push(n.badges.join(" "));
    if (showSpans && n.span) subParts.push(`L${n.span.line}:${n.span.col}`);
    const subText = subParts.join(" · ");
    const truncatedSub = subText.length > 26 ? subText.slice(0, 24) + ".." : subText;

    nodesSvg.push(`
      <g class="ast-node" data-id="${escapeXml(n.id)}" data-kind="${escapeXml(n.kind)}">
        <rect x="${pos.x}" y="${pos.y}" width="${nodeW}" height="${nodeH}" rx="7" fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="1.6" />
        <text x="${pos.x + nodeW / 2}" y="${pos.y + 19}" fill="${palette.text}" font-family="ui-monospace, monospace" font-size="11" font-weight="bold" text-anchor="middle">${escapeXml(rawLabel)}</text>
        <text x="${pos.x + nodeW / 2}" y="${pos.y + 35}" fill="#94a3b8" font-family="ui-monospace, monospace" font-size="9" text-anchor="middle">${escapeXml(truncatedSub)}</text>
      </g>
    `);
  };

  renderRec(tree.root);

  const title = options.title ?? `ABUYA Abstract Syntax Tree (${tree.languageMode === "aby" ? ".aby" : ".abu"})`;
  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" style="background-color:#020617;border-radius:8px;">
  <text x="28" y="30" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="15" font-weight="bold">${escapeXml(title)}</text>
  <text x="28" y="48" fill="#64748b" font-family="ui-monospace, monospace" font-size="11">Nodes: ${tree.stats.totalNodes} | Depth: ${tree.stats.maxDepth} | Decls: ${tree.stats.declarations} | Stmts: ${tree.stats.statements} | Exprs: ${tree.stats.expressions} | Literals: ${tree.stats.literals}</text>
  <g class="ast-edges">${edges.join("\n")}</g>
  <g class="ast-nodes">${nodesSvg.join("\n")}</g>
</svg>`.trim();
}

/**
 * Renders Graphviz DOT representation of the AST for external visualization or debugging.
 */
export function renderAstTreeDot(
  tree: AstVisualTree,
  options: { title?: string } = {},
): string {
  const lines: string[] = [
    "digraph AbuyaAST {",
    '  graph [rankdir=TB, bgcolor="#020617", fontname="monospace", pad="0.4"];',
    ...(options.title
      ? [`  labelloc="t"; label="${escapeXml(options.title)}"; fontcolor="#f8fafc"; fontsize=13;`]
      : []),
    '  node [shape=box, style="rounded,filled", fontname="monospace", fontsize=10];',
    '  edge [color="#64748b"];',
  ];

  const emitNode = (n: AstVisualNode) => {
    const pal = CATEGORY_COLORS[n.category];
    const spanTag = n.span ? `\\n@${n.span.line}:${n.span.col}` : "";
    const badgeTag = n.badges?.length ? ` [${n.badges.join(" ")}]` : "";
    const lbl = `${n.kind}: ${n.label}${badgeTag}${spanTag}`.replace(/"/g, '\\"');
    lines.push(
      `  ${n.id} [label="${lbl}", fillcolor="${pal.fill}", color="${pal.stroke}", fontcolor="${pal.text}"];`,
    );
    for (const ch of n.children) {
      emitNode(ch);
      lines.push(`  ${n.id} -> ${ch.id};`);
    }
  };

  emitNode(tree.root);
  lines.push("}");
  return lines.join("\n");
}

function detectLanguageMode(source: string): "aby" | "abu" {
  if (
    /\b(chwech|tich|kido|dwoko|Yie|Ketho|adiera)\b/.test(source) &&
    (/[;{}]/.test(source) || /!\{(?:ler|lok|nyis|neno|sim|mbui|kanyo|rieko|sawa|piny|keth|yath)/.test(source) || /->/.test(source))
  ) {
    return "aby";
  }
  if (/!\{(?:ler|lok|nyis|neno|sim|mbui|kanyo|rieko|sawa|piny|keth|yath)/.test(source) || /;\s*$/m.test(source)) {
    return "aby";
  }
  return "abu";
}

/**
 * Serializes an AstVisualTree into deterministic, BigInt-safe JSON for download or tooling inspection.
 */
export function renderAstTreeJson(
  tree: AstVisualTree,
  options: { pretty?: boolean; title?: string } = {},
): string {
  const payload = {
    schema: "abuya.ast.v1",
    ...(options.title ? { title: options.title } : {}),
    languageMode: tree.languageMode,
    stats: tree.stats,
    root: tree.root,
  };
  return JSON.stringify(
    payload,
    (_k, v) => (typeof v === "bigint" ? v.toString() : v),
    options.pretty === false ? undefined : 2,
  );
}

/**
 * Parses an Abuya source code snippet (.aby or .abu) and produces AST visualizations
 * in structured JSON, ASCII tree, interactive SVG, and Graphviz DOT formats.
 */
export function visualizeAbuyaAst(
  source: string,
  options: AstVisualizeOptions = {},
): AstSnippetVisualizationResult {
  const mode: "aby" | "abu" =
    options.mode === "aby" || options.mode === "abu" ? options.mode : detectLanguageMode(source);

  if (mode === "aby") {
    const { tokens, errors: lexErrors } = tokenizeAbuya(source);
    if (lexErrors.length > 0) {
      return {
        ok: false,
        mode,
        lexErrors,
        parseErrors: [],
        error: lexErrors.map((e) => `${e.code} (line ${e.span.line}:${e.span.col}): ${e.message}`).join("\n"),
        json: "",
        ascii: "",
        svg: "",
        dot: "",
      };
    }

    const { program, errors: parseErrors } = new AbuyaParser(tokens).parseProgram();
    const tree = buildAstVisualTree(program);
    return {
      ok: parseErrors.length === 0,
      mode,
      lexErrors,
      parseErrors,
      error:
        parseErrors.length > 0
          ? parseErrors.map((e) => `${e.code} (line ${e.span.line}:${e.span.col}): ${e.message}`).join("\n")
          : undefined,
      tree,
      json: renderAstTreeJson(tree, { title: options.title }),
      ascii: renderAstTreeAscii(tree, options),
      svg: renderAstTreeSvg(tree, options),
      dot: renderAstTreeDot(tree, options),
    };
  }

  try {
    const toks = tokenizeLegacy(source);
    const prog = parseLegacy(toks);
    const tree = buildAstVisualTree(prog);
    return {
      ok: true,
      mode,
      lexErrors: [],
      parseErrors: [],
      tree,
      json: renderAstTreeJson(tree, { title: options.title }),
      ascii: renderAstTreeAscii(tree, options),
      svg: renderAstTreeSvg(tree, options),
      dot: renderAstTreeDot(tree, options),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      mode,
      lexErrors: [],
      parseErrors: [],
      error: msg,
      json: "",
      ascii: "",
      svg: "",
      dot: "",
    };
  }
}

export type AstExportFormat = "json" | "svg" | "dot" | "ascii";

/**
 * Convenience file exporter for saving an AST visualization (JSON, SVG, DOT, or ASCII) to disk.
 */
export function exportAstVisualizationFile(
  source: string,
  outputPath: string,
  format: AstExportFormat = "svg",
  options: AstVisualizeOptions = {},
): { path: string; bytesWritten: number; format: AstExportFormat; content: string; result: AstSnippetVisualizationResult } {
  const result = visualizeAbuyaAst(source, options);
  if (!result.tree) {
    throw new Error(result.error ?? "Failed to parse snippet for AST visualization");
  }
  const content =
    format === "json"
      ? result.json
      : format === "svg"
        ? result.svg
        : format === "dot"
          ? result.dot
          : result.ascii;
  const resolvedPath = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  fs.writeFileSync(resolvedPath, content + "\n", "utf8");
  return {
    path: resolvedPath,
    bytesWritten: Buffer.byteLength(content + "\n", "utf8"),
    format,
    content,
    result,
  };
}
