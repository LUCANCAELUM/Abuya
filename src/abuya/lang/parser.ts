import {
  createEffectAnnotation,
  type BlockNode,
  type EffectAnnotation,
  type ExprNode,
  type ModuleItem,
  type ParamDecl,
  type PatternArm,
  type PatternNode,
  type ProgramAst,
  type StmtNode,
  type TypeExpr,
  type TypeVariantDecl,
} from "./ast.js";
import type { AbuyaToken, Keyword, OwnershipMarker, SourceSpan } from "./lexer.js";
import type { EffectKind } from "./spec.js";

export interface ParseError {
  code: string;
  message: string;
  span: SourceSpan;
}

export class AbuyaParser {
  private pos = 0;
  readonly errors: ParseError[] = [];

  constructor(private readonly tokens: AbuyaToken[]) {}

  private peek(k = 0): AbuyaToken {
    return this.tokens[Math.min(this.pos + k, this.tokens.length - 1)];
  }

  private isEof(): boolean {
    return this.peek().kind === "EOF";
  }

  private advance(): AbuyaToken {
    const t = this.peek();
    if (!this.isEof()) this.pos += 1;
    return t;
  }

  private checkKw(kw: Keyword): boolean {
    const t = this.peek();
    return t.kind === "KW" && t.value === kw;
  }

  private matchKw(kw: Keyword): boolean {
    if (this.checkKw(kw)) {
      this.advance();
      return true;
    }
    return false;
  }

  private checkVal(val: string): boolean {
    const t = this.peek();
    return (t.kind === "OP" || t.kind === "PUNCT") && t.value === val;
  }

  private matchVal(val: string): boolean {
    if (this.checkVal(val)) {
      this.advance();
      return true;
    }
    return false;
  }

  private expectVal(val: string, msg: string): AbuyaToken {
    if (this.checkVal(val)) return this.advance();
    const t = this.peek();
    throw { code: "E_PARSE", message: `${msg}, found '${t.morph.lexeme || "EOF"}'`, span: t.morph.sourceSpan };
  }

  private expectIdent(msg: string): { name: string; span: SourceSpan } {
    const t = this.peek();
    if (t.kind === "IDENT") {
      this.advance();
      return { name: t.value, span: t.morph.sourceSpan };
    }
    if (
      t.kind === "KW" &&
      (t.value === "Yie" || t.value === "Ketho" || t.value === "Nitie" || t.value === "Onge")
    ) {
      this.advance();
      return { name: t.morph.normalizedLexeme === "onge" ? "Onge" : t.value, span: t.morph.sourceSpan };
    }
    throw { code: "E_PARSE_IDENT", message: `${msg}, found '${t.morph.lexeme || "EOF"}'`, span: t.morph.sourceSpan };
  }

  parseProgram(): { program: ProgramAst; errors: ParseError[] } {
    const items: ModuleItem[] = [];
    while (!this.isEof()) {
      try {
        items.push(this.parseModuleItem());
      } catch (err) {
        const pe = err as ParseError;
        this.errors.push(
          pe && pe.message
            ? pe
            : { code: "E_PARSE", message: String(err), span: this.peek().morph.sourceSpan },
        );
        // Panic-mode recovery to next ';' or '}' or EOF
        while (!this.isEof() && !this.checkVal(";") && !this.checkVal("}")) {
          this.advance();
        }
        this.matchVal(";");
        this.matchVal("}");
      }
    }
    return { program: { items }, errors: this.errors };
  }

  private parseModuleItem(): ModuleItem {
    if (this.checkKw("Import")) return this.parseImport();
    if (this.checkKw("Type") || this.checkKw("Struct")) return this.parseTypeDecl();
    if (this.checkKw("Function")) return this.parseFuncDecl(false);
    if (this.checkKw("Miyo")) return this.parseFuncDecl(true);
    return { kind: "Stmt", stmt: this.parseStmt() };
  }

  private parseImport(): ModuleItem {
    const start = this.advance().morph.sourceSpan;
    const path: string[] = [this.expectIdent("expected module name after 'kel'").name];
    while (this.matchVal(".")) {
      path.push(this.expectIdent("expected segment after '.'").name);
    }
    const alias = this.matchKw("As") ? this.expectIdent("expected alias after 'kaka'").name : null;
    this.expectVal(";", "expected ';' after 'kel' import");
    return { kind: "Import", path, alias, span: start };
  }

  private parseTypeDecl(): ModuleItem {
    const start = this.advance().morph.sourceSpan;
    const { name } = this.expectIdent("expected type name after 'kido'");
    const typeParams: string[] = [];
    if (this.matchVal("<")) {
      while (!this.checkVal(">") && !this.isEof()) {
        if (typeParams.length > 0) this.expectVal(",", "expected ',' between generic type parameters");
        typeParams.push(this.expectIdent("expected generic type parameter").name);
      }
      this.expectVal(">", "expected '>' closing generic type parameters");
    }
    this.expectVal("=", "expected '=' in 'kido' type declaration");
    const variants: TypeVariantDecl[] = [];
    do {
      const v = this.expectIdent("expected variant name");
      const fields: TypeExpr[] = [];
      if (this.matchVal("(")) {
        if (!this.checkVal(")")) {
          do {
            fields.push(this.parseTypeExpr());
          } while (this.matchVal(","));
        }
        this.expectVal(")", "expected ')' closing variant fields");
      }
      variants.push({ name: v.name, fields, span: v.span });
    } while (this.matchVal("|"));
    this.matchVal(";");
    return { kind: "TypeDecl", name, typeParams, variants, span: start };
  }

  private parseTypeExpr(): TypeExpr {
    let ownership: OwnershipMarker | null = null;
    if (this.peek().kind === "OWN") {
      ownership = this.advance().morph.ownershipMarker;
    }
    const { name } = this.expectIdent("expected type name");
    const genericArgs: TypeExpr[] = [];
    if (this.matchVal("<")) {
      while (!this.checkVal(">") && !this.isEof()) {
        if (genericArgs.length > 0) this.expectVal(",", "expected ',' between generic type arguments");
        genericArgs.push(this.parseTypeExpr());
      }
      this.expectVal(">", "expected '>' closing generic type arguments");
    }
    return { name, genericArgs, ownership };
  }

  private parseFuncDecl(isCoroutine: boolean): ModuleItem {
    const start = this.advance().morph.sourceSpan;
    const { name } = this.expectIdent("expected function/coroutine name");
    this.expectVal("(", "expected '(' after function name");
    const params: ParamDecl[] = [];
    if (!this.checkVal(")")) {
      do {
        const pSpan = this.peek().morph.sourceSpan;
        let ownership: OwnershipMarker | null = null;
        if (this.peek().kind === "OWN") {
          ownership = this.advance().morph.ownershipMarker;
        }
        const { name: pName } = this.expectIdent("expected parameter name");
        this.expectVal(":", "expected ':' before parameter type");
        const ty = this.parseTypeExpr();
        params.push({ ownership, name: pName, ty, span: pSpan });
      } while (this.matchVal(","));
    }
    this.expectVal(")", "expected ')' after parameter list");
    let returnType: TypeExpr | null = null;
    if (this.matchVal("->")) {
      returnType = this.parseTypeExpr();
    }
    let effects: EffectKind[] = ["ler"];
    let effectExplicit = false;
    let effectSpan = start;
    if (this.peek().kind === "EFFECT") {
      const effTok = this.advance();
      effects = effTok.morph.effectMarker ?? [];
      effectExplicit = true;
      effectSpan = effTok.morph.sourceSpan;
    }
    const effectAnnotation = createEffectAnnotation(
      effects.length > 0 ? effects : ["ler"],
      effectExplicit,
      effectSpan,
    );
    const body = this.parseBlock();
    return {
      kind: "FuncDecl",
      name,
      params,
      returnType,
      effects: effectAnnotation.effects,
      effectAnnotation,
      body,
      isCoroutine,
      span: start,
    };
  }

  private parseBlock(): StmtNode[] {
    this.expectVal("{", "expected '{' to start block");
    const stmts: StmtNode[] = [];
    while (!this.checkVal("}") && !this.isEof()) {
      stmts.push(this.parseStmt());
    }
    this.expectVal("}", "expected '}' to close block");
    return stmts;
  }

  private parseBlockNode(): BlockNode {
    let effectAnnotation: EffectAnnotation;
    let span: SourceSpan;
    if (this.peek().kind === "EFFECT") {
      const effTok = this.advance();
      const effs = effTok.morph.effectMarker ?? [];
      effectAnnotation = createEffectAnnotation(effs, true, effTok.morph.sourceSpan);
      span = effTok.morph.sourceSpan;
    } else {
      span = this.peek().morph.sourceSpan;
      effectAnnotation = createEffectAnnotation([], false, span);
    }
    const stmts = this.parseBlock();
    return { kind: "Block", effectAnnotation, stmts, span };
  }

  private parseConditionalChain(span: SourceSpan): StmtNode {
    const cond = this.parseExpr();
    const thenBlock = this.parseBlock();
    let elseBlock: StmtNode[] | null = null;
    if (this.matchKw("Elif")) {
      const elifSpan = this.peek().morph.sourceSpan;
      elseBlock = [this.parseConditionalChain(elifSpan)];
    } else if (this.matchKw("Else")) {
      elseBlock = this.parseBlock();
    }
    return { kind: "Conditional", cond, thenBlock, elseBlock, span };
  }

  private parseStmt(): StmtNode {
    if (this.peek().kind === "EFFECT" || this.checkVal("{")) {
      return this.parseBlockNode();
    }
    if (this.checkKw("Chwech")) {
      const span = this.advance().morph.sourceSpan;
      let ownership: OwnershipMarker | null = null;
      if (this.peek().kind === "OWN") {
        ownership = this.advance().morph.ownershipMarker;
      }
      const { name } = this.expectIdent("expected identifier after 'ket'/'chwech'");
      let ty: TypeExpr | null = null;
      if (this.matchVal(":")) {
        ty = this.parseTypeExpr();
      }
      this.expectVal("=", "expected '=' in binding statement");
      const value = this.parseExpr();
      this.expectVal(";", "expected ';' after binding statement");
      return { kind: "Binding", ownership, name, ty, value, span };
    }
    if (this.checkKw("Nyiso") || this.checkKw("Match")) {
      const span = this.advance().morph.sourceSpan;
      const subject = this.parseExpr();
      if (this.isMatchBlockAhead()) {
        const arms = this.parseMatchArms();
        this.matchVal(";");
        return { kind: "ExprStmt", expr: { kind: "Match", subject, arms, span }, span };
      }
      const thenBlock = this.parseBlock();
      let elseBlock: StmtNode[] | null = null;
      if (this.matchKw("Elif")) {
        const elifSpan = this.peek().morph.sourceSpan;
        elseBlock = [this.parseConditionalChain(elifSpan)];
      } else if (this.matchKw("Else")) {
        elseBlock = this.parseBlock();
      }
      return { kind: "Conditional", cond: subject, thenBlock, elseBlock, span };
    }
    if (this.checkKw("While")) {
      const span = this.advance().morph.sourceSpan;
      const cond = this.parseExpr();
      const body = this.parseBlock();
      return { kind: "While", cond, body, span };
    }
    if (this.checkKw("For")) {
      const span = this.advance().morph.sourceSpan;
      const { name: variable } = this.expectIdent("expected loop variable after 'kuom'");
      if (!this.matchKw("In")) {
        throw { code: "E_PARSE", message: "expected 'e' after loop variable", span };
      }
      const iterable = this.parseExpr();
      const body = this.parseBlock();
      return { kind: "For", variable, iterable, body, span };
    }
    if (this.checkKw("Repeat")) {
      const span = this.advance().morph.sourceSpan;
      const count = this.parseExpr();
      if (!this.matchKw("Times")) {
        throw { code: "E_PARSE", message: "expected 'sa' after repeat count", span };
      }
      const body = this.parseBlock();
      return { kind: "Repeat", count, body, span };
    }
    if (this.checkKw("Print")) {
      const span = this.advance().morph.sourceSpan;
      const args: ExprNode[] = [];
      if (!this.checkVal(";")) {
        do {
          args.push(this.parseExpr());
        } while (this.matchVal(","));
      }
      this.expectVal(";", "expected ';' after 'nyis' statement");
      return { kind: "ExprStmt", expr: { kind: "Call", callee: { kind: "Ident", name: "nyis", span }, args, span }, span };
    }
    if (this.checkKw("Dwoko")) {
      const span = this.advance().morph.sourceSpan;
      const value = this.checkVal(";") ? null : this.parseExpr();
      this.expectVal(";", "expected ';' after 'dok'/'dwoko'");
      return { kind: "Return", value, span };
    }
    if (this.checkKw("Yield")) {
      const span = this.advance().morph.sourceSpan;
      const value = this.parseExpr();
      this.expectVal(";", "expected ';' after 'chiw_achiel'");
      return { kind: "Yield", value, span };
    }
    if (this.checkKw("Break")) {
      const span = this.advance().morph.sourceSpan;
      this.expectVal(";", "expected ';' after 'wuok'");
      return { kind: "Break", span };
    }
    if (this.checkKw("Continue")) {
      const span = this.advance().morph.sourceSpan;
      this.expectVal(";", "expected ';' after 'dhi_nyime'");
      return { kind: "Continue", span };
    }
    const expr = this.parseExpr();
    this.expectVal(";", "expected ';' after statement");
    if (expr.kind === "Assign") {
      return { kind: "AssignStmt", op: expr.op, target: expr.target, value: expr.value, span: expr.span };
    }
    return { kind: "ExprStmt", expr, span: expr.span };
  }

  private isMatchBlockAhead(): boolean {
    if (!this.checkVal("{")) return false;
    let depth = 0;
    for (let j = this.pos; j < this.tokens.length; j++) {
      const t = this.tokens[j];
      if (t.value === "{") depth += 1;
      else if (t.value === "}") {
        if (depth <= 1) return false;
        depth -= 1;
      } else if (depth === 1 && t.value === "=>") {
        return true;
      } else if (depth === 1 && t.value === ";") {
        return false;
      } else if (t.kind === "EOF") {
        return false;
      }
    }
    return false;
  }

  private parseMatchArms(): PatternArm[] {
    this.expectVal("{", "expected '{' in match expression");
    const arms: PatternArm[] = [];
    while (!this.checkVal("}") && !this.isEof()) {
      const span = this.peek().morph.sourceSpan;
      const pattern = this.parsePattern();
      const guard = this.matchKw("If") || this.matchKw("Nyiso") ? this.parseExpr() : null;
      this.expectVal("=>", "expected '=>' in match arm");
      const body = this.parseExpr();
      this.matchVal(",");
      arms.push({ pattern, guard, body, span });
    }
    this.expectVal("}", "expected '}' closing match expression");
    return arms;
  }

  private parsePattern(): PatternNode {
    const t = this.advance();
    const span = t.morph.sourceSpan;
    if (t.kind === "UNDERSCORE") return { kind: "Wildcard", span };
    if (t.kind === "INT") return { kind: "IntLit", value: t.intVal ?? BigInt(t.value), span };
    if (t.kind === "STR") return { kind: "StrLit", value: t.value, span };
    if (t.kind === "BOOL") return { kind: "BoolLit", value: t.boolVal ?? true, span };
    if (
      t.kind === "IDENT" ||
      (t.kind === "KW" &&
        (t.value === "Yie" || t.value === "Ketho" || t.value === "Nitie" || t.value === "Onge"))
    ) {
      const name = t.value === "Onge" ? "Onge" : t.value;
      if (this.matchVal("(")) {
        const args: PatternNode[] = [];
        if (!this.checkVal(")")) {
          do {
            args.push(this.parsePattern());
          } while (this.matchVal(","));
        }
        this.expectVal(")", "expected ')' in constructor pattern");
        return { kind: "Ctor", name, args, span };
      }
      return { kind: "Ident", name, span };
    }
    throw { code: "E_PARSE_PAT", message: `invalid pattern '${t.morph.lexeme}'`, span };
  }

  parseExpr(): ExprNode {
    return this.parsePratt(0);
  }

  private infixBp(): [number, number, string, boolean] | null {
    const t = this.peek();
    if (t.kind === "OP") {
      switch (t.value) {
        case "=":
        case "+=":
        case "-=":
        case "*=":
        case "/=":
          return [2, 1, t.value, false];
        case "|>":
          return [3, 4, "|>", false];
        case "==":
        case "!=":
          return [9, 10, t.value, true];
        case "<":
        case ">":
        case "<=":
        case ">=":
          return [11, 12, t.value, true];
        case "+":
        case "-":
          return [13, 14, t.value, false];
        case "*":
        case "/":
        case "%":
          return [15, 16, t.value, false];
      }
    }
    if (t.kind === "KW" && t.value === "Or") return [5, 6, "or", false];
    if (t.kind === "KW" && t.value === "And") return [7, 8, "and", false];
    return null;
  }

  private parsePratt(minBp: number): ExprNode {
    let lhs = this.parsePrefixAndPostfix();
    let lastNonAssocBp: number | null = null;

    while (true) {
      const bp = this.infixBp();
      if (!bp) break;
      const [lBp, rBp, op, nonAssoc] = bp;
      if (lBp < minBp) break;
      if (nonAssoc && lastNonAssocBp === lBp) {
        throw {
          code: "E_NON_ASSOC",
          message: `operator '${op}' is non-associative`,
          span: this.peek().morph.sourceSpan,
        };
      }
      this.advance();
      const rhs = this.parsePratt(rBp);
      if (op === "=" || op === "+=" || op === "-=" || op === "*=" || op === "/=") {
        lhs = { kind: "Assign", op, target: lhs, value: rhs, span: lhs.span };
      } else if (op === "|>") {
        lhs = { kind: "Pipe", left: lhs, right: rhs, span: lhs.span };
      } else {
        lhs = { kind: "Binary", op, left: lhs, right: rhs, span: lhs.span };
      }
      lastNonAssocBp = nonAssoc ? lBp : null;
    }

    return lhs;
  }

  private parsePrefixAndPostfix(): ExprNode {
    const t = this.peek();
    let expr: ExprNode;
    if (t.kind === "OWN") {
      this.advance();
      const inner = this.parsePratt(17);
      expr = { kind: "Morph", marker: t.morph.ownershipMarker!, expr: inner, span: t.morph.sourceSpan };
    } else if (t.kind === "OP" && t.value === "-") {
      this.advance();
      expr = { kind: "Unary", op: "-", expr: this.parsePratt(17), span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && t.value === "Not") {
      this.advance();
      expr = { kind: "Unary", op: "not", expr: this.parsePratt(17), span: t.morph.sourceSpan };
    } else if (t.kind === "INT") {
      this.advance();
      expr = { kind: "Int", value: t.intVal ?? BigInt(t.value), span: t.morph.sourceSpan };
    } else if (t.kind === "FLOAT") {
      this.advance();
      expr = { kind: "Float", value: t.floatVal ?? Number(t.value), span: t.morph.sourceSpan };
    } else if (t.kind === "STR") {
      this.advance();
      expr = { kind: "Str", value: t.value, span: t.morph.sourceSpan };
    } else if (t.kind === "BOOL") {
      this.advance();
      expr = { kind: "Bool", value: t.boolVal ?? true, span: t.morph.sourceSpan };
    } else if (t.kind === "IDENT") {
      this.advance();
      expr = { kind: "Ident", name: t.value, span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && t.value === "Yie") {
      this.advance();
      this.expectVal("(", "expected '(' after 'Yie'");
      const value = this.parseExpr();
      this.expectVal(")", "expected ')' after 'Yie' value");
      expr = { kind: "ResultOk", value, span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && t.value === "Ketho") {
      this.advance();
      this.expectVal("(", "expected '(' after 'Ketho'");
      const value = this.parseExpr();
      this.expectVal(")", "expected ')' after 'Ketho' value");
      expr = { kind: "ResultErr", value, span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && t.value === "Nitie") {
      this.advance();
      expr = { kind: "Ident", name: "Nitie", span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && t.value === "Onge") {
      this.advance();
      expr = { kind: "Ident", name: "Onge", span: t.morph.sourceSpan };
    } else if (t.kind === "KW" && (t.value === "Nyiso" || t.value === "Match")) {
      this.advance();
      const subject = this.parseExpr();
      const arms = this.parseMatchArms();
      expr = { kind: "Match", subject, arms, span: t.morph.sourceSpan };
    } else if (this.matchVal("(")) {
      expr = this.parseExpr();
      this.expectVal(")", "expected ')' after expression");
    } else if (this.matchVal("[")) {
      const items: ExprNode[] = [];
      if (!this.checkVal("]")) {
        do {
          items.push(this.parseExpr());
        } while (this.matchVal(","));
      }
      this.expectVal("]", "expected ']' closing array literal");
      expr = { kind: "Array", items, span: t.morph.sourceSpan };
    } else {
      throw {
        code: "E_PARSE_EXPR",
        message: `unexpected token '${t.morph.lexeme || "EOF"}' in expression`,
        span: t.morph.sourceSpan,
      };
    }

    while (true) {
      if (this.matchVal("(")) {
        const args: ExprNode[] = [];
        if (!this.checkVal(")")) {
          do {
            args.push(this.parseExpr());
          } while (this.matchVal(","));
        }
        this.expectVal(")", "expected ')' closing call");
        expr = { kind: "Call", callee: expr, args, span: expr.span };
      } else if (this.matchVal(".")) {
        const { name: field } = this.expectIdent("expected field name after '.'");
        expr = { kind: "Field", target: expr, field, span: expr.span };
      } else if (this.matchVal("[")) {
        const index = this.parseExpr();
        this.expectVal("]", "expected ']' closing index");
        expr = { kind: "Index", target: expr, index, span: expr.span };
      } else {
        break;
      }
    }

    return expr;
  }
}
