import * as A from "./ast.js";
import { AbuyaError } from "./errors.js";
import { Tok, TokType } from "./lexer.js";

function describe(t: Tok): string {
  if (t.type === "EOF") return "end of file";
  if (t.type === "NL") return "end of line";
  if (t.type === "INDENT" || t.type === "DEDENT") return "indentation change";
  if (t.type === "KW") return `keyword '${t.value}' (concept)`;
  return typeof t.value === "string" ? `'${t.value}'` : String(t.value);
}

class Parser {
  private readonly toks: Tok[];
  private i = 0;

  constructor(toks: Tok[]) {
    this.toks = toks;
  }

  private peek(k = 0): Tok {
    return this.toks[Math.min(this.i + k, this.toks.length - 1)];
  }

  private advance(): Tok {
    const t = this.peek();
    this.i += 1;
    return t;
  }

  private isOp(v: string, k = 0): boolean {
    const t = this.peek(k);
    return t.type === "OP" && t.value === v;
  }

  private isKw(c: string, k = 0): boolean {
    const t = this.peek(k);
    return t.type === "KW" && t.value === c;
  }

  private err(msg: string, t?: Tok): AbuyaError {
    const tok = t ?? this.peek();
    return new AbuyaError("syntax", msg, tok.line, tok.col);
  }

  private expectOp(v: string, ctx = ""): Tok {
    if (!this.isOp(v)) {
      throw this.err(`expected '${v}'${ctx}, found ${describe(this.peek())}`);
    }
    return this.advance();
  }

  private expect(typ: TokType, msg: string): Tok {
    if (this.peek().type !== typ) {
      throw this.err(`${msg}, found ${describe(this.peek())}`);
    }
    return this.advance();
  }

  program(): A.Program {
    const body: A.Stmt[] = [];
    while (this.peek().type !== "EOF") {
      body.push(this.statement());
    }
    return { kind: "Program", body, line: 1, col: 1 };
  }

  private block(what: string): A.Stmt[] {
    this.expectOp(":", ` after ${what}`);
    this.expect("NL", "expected end of line after ':'");
    this.expect("INDENT", "expected an indented block");
    const stmts: A.Stmt[] = [];
    while (this.peek().type !== "DEDENT" && this.peek().type !== "EOF") {
      stmts.push(this.statement());
    }
    this.expect("DEDENT", "expected end of block");
    return stmts;
  }

  private statement(): A.Stmt {
    const t = this.peek();
    const pos = { line: t.line, col: t.col };
    if (t.type === "INDENT") {
      throw this.err("unexpected indentation");
    }
    if (t.type === "KW") {
      const c = String(t.value);
      if (c === "let" || c === "const") {
        this.advance();
        const name = String(this.expect("ID", "expected a name").value);
        this.expectOp("=", " in declaration");
        const node: A.Let = { kind: "Let", name, value: this.expr(), const: c === "const", ...pos };
        this.expect("NL", "expected end of line");
        return node;
      }
      if (c === "print") {
        this.advance();
        const args: A.Expr[] = [this.expr()];
        while (this.isOp(",")) {
          this.advance();
          args.push(this.expr());
        }
        this.expect("NL", "expected end of line");
        return { kind: "Print", args, ...pos };
      }
      if (c === "if") return this.ifStmt();
      if (c === "while") {
        this.advance();
        const cond = this.expr();
        return { kind: "While", cond, body: this.block("loop condition"), ...pos };
      }
      if (c === "for") {
        this.advance();
        const varName = String(this.expect("ID", "expected loop variable name").value);
        if (!this.isKw("in")) {
          throw this.err(`expected the 'in' keyword after loop variable, found ${describe(this.peek())}`);
        }
        this.advance();
        const iterable = this.expr();
        return { kind: "For", var: varName, iterable, body: this.block("for header"), ...pos };
      }
      if (c === "repeat") {
        this.advance();
        const n = this.expr();
        if (!this.isKw("times")) {
          throw this.err(`expected the 'times' keyword after repeat count, found ${describe(this.peek())}`);
        }
        this.advance();
        return { kind: "Repeat", count: n, body: this.block("repeat header"), ...pos };
      }
      if (c === "func") {
        this.advance();
        const name = String(this.expect("ID", "expected function name").value);
        this.expectOp("(", " after function name");
        const params: string[] = [];
        const defaults: (A.Expr | null)[] = [];
        while (!this.isOp(")")) {
          if (params.length > 0) this.expectOp(",", " between parameters");
          const pt = this.expect("ID", "expected parameter name");
          params.push(String(pt.value));
          if (this.isOp("=")) {
            this.advance();
            defaults.push(this.expr());
          } else if (defaults.some((x) => x !== null)) {
            throw this.err("non-default parameter follows a default parameter", pt);
          } else {
            defaults.push(null);
          }
        }
        this.expectOp(")", " after parameters");
        return { kind: "FuncDef", name, params, body: this.block("function header"), defaults, ...pos };
      }
      if (c === "try") {
        this.advance();
        const body = this.block("'try'");
        let varName: string | null = null;
        let handler: A.Stmt[] | null = null;
        let finalBlock: A.Stmt[] | null = null;
        if (this.isKw("catch")) {
          this.advance();
          varName = String(this.expect("ID", "expected error variable name").value);
          handler = this.block("catch header");
        }
        if (this.isKw("finally")) {
          this.advance();
          finalBlock = this.block("'finally'");
        }
        if (handler === null && finalBlock === null) {
          throw this.err("expected the 'catch' or 'finally' keyword after the try block");
        }
        return { kind: "Try", body, var: varName, handler, final: finalBlock, ...pos };
      }
      if (c === "class") {
        this.advance();
        const name = String(this.expect("ID", "expected class name").value);
        let base: A.Name | null = null;
        let ifaces: A.Name[] = [];
        if (this.isOp("(")) {
          this.advance();
          const names: A.Name[] = [];
          while (!this.isOp(")")) {
            if (names.length > 0) this.expectOp(",", " between base names");
            const bt = this.expect("ID", "expected base class or interface name");
            names.push({ kind: "Name", name: String(bt.value), line: bt.line, col: bt.col });
          }
          this.advance();
          if (names.length > 0) {
            base = names[0];
            ifaces = names.slice(1);
          }
        }
        this.expectOp(":", " after class header");
        this.expect("NL", "expected end of line after ':'");
        this.expect("INDENT", "expected an indented class body");
        const methods: A.FuncDef[] = [];
        while (this.peek().type !== "DEDENT" && this.peek().type !== "EOF") {
          const t0 = this.peek();
          const st = this.statement();
          if (st.kind !== "FuncDef") {
            throw this.err("only methods (function definitions) are allowed in a class body", t0);
          }
          methods.push(st);
        }
        this.expect("DEDENT", "expected end of class body");
        return { kind: "ClassDef", name, base, methods, ifaces, ...pos };
      }
      if (c === "interface") {
        this.advance();
        const name = String(this.expect("ID", "expected interface name").value);
        this.expectOp(":", " after interface header");
        this.expect("NL", "expected end of line after ':'");
        this.expect("INDENT", "expected an indented interface body");
        const methods: [string, number][] = [];
        while (this.peek().type !== "DEDENT" && this.peek().type !== "EOF") {
          if (!this.isKw("func")) {
            throw this.err("only method signatures (func name(params)) are allowed in an interface");
          }
          this.advance();
          const mn = String(this.expect("ID", "expected method name").value);
          this.expectOp("(", " after method name");
          const ps: string[] = [];
          while (!this.isOp(")")) {
            if (ps.length > 0) this.expectOp(",", " between parameters");
            ps.push(String(this.expect("ID", "expected parameter name").value));
          }
          this.advance();
          this.expect("NL", "expected end of line after method signature");
          methods.push([mn, ps.length]);
        }
        this.expect("DEDENT", "expected end of interface body");
        return { kind: "InterfaceDef", name, methods, ...pos };
      }
      if (c === "match") {
        this.advance();
        const subj = this.expr();
        this.expectOp(":", " after match subject");
        this.expect("NL", "expected end of line after ':'");
        this.expect("INDENT", "expected an indented block");
        const cases: [A.Pattern, A.Stmt[]][] = [];
        while (this.isKw("case")) {
          this.advance();
          const pat = this.pattern();
          cases.push([pat, this.block("case pattern")]);
        }
        if (cases.length === 0) throw this.err("expected at least one 'case' in match");
        this.expect("DEDENT", "expected 'case' or end of match block");
        return { kind: "Match", subject: subj, cases, ...pos };
      }
      if (c === "throw") {
        this.advance();
        const v = this.expr();
        this.expect("NL", "expected end of line");
        return { kind: "Throw", value: v, ...pos };
      }
      if (c === "import") {
        this.advance();
        const modPath = String(this.expect("STR", "expected a module path string").value);
        if (!this.isKw("as")) throw this.err("expected the 'as' keyword after module path");
        this.advance();
        const alias = String(this.expect("ID", "expected a module alias").value);
        this.expect("NL", "expected end of line");
        return { kind: "Import", path: modPath, alias, ...pos };
      }
      if (c === "return") {
        this.advance();
        let v: A.Expr | null = null;
        if (this.peek().type !== "NL") v = this.expr();
        this.expect("NL", "expected end of line");
        return { kind: "Return", value: v, ...pos };
      }
      if (c === "break" || c === "continue") {
        this.advance();
        this.expect("NL", "expected end of line");
        return c === "break" ? { kind: "Break", ...pos } : { kind: "Continue", ...pos };
      }
      if (c === "else") {
        throw this.err("'else' keyword without a matching 'if'");
      }
    }

    if (t.type === "ID" && this.isOp("=", 1)) {
      this.advance();
      this.advance();
      const node: A.Assign = { kind: "Assign", name: String(t.value), value: this.expr(), ...pos };
      this.expect("NL", "expected end of line");
      return node;
    }

    const e = this.expr();
    let node: A.Stmt;
    if (this.isOp("=") && e.kind === "Index") {
      this.advance();
      node = { kind: "IndexAssign", target: e.target, index: e.index, value: this.expr(), ...pos };
    } else if (this.isOp("=") && e.kind === "Member") {
      this.advance();
      node = { kind: "MemberAssign", target: e.target, name: e.name, value: this.expr(), ...pos };
    } else {
      node = { kind: "ExprStmt", expr: e, ...pos };
    }
    this.expect("NL", "expected end of line");
    return node;
  }

  private ifStmt(): A.If {
    const t = this.advance();
    const cond = this.expr();
    const then = this.block("condition");
    let orelse: A.Stmt[] | null = null;
    if (this.isKw("else")) {
      this.advance();
      orelse = this.isKw("if") ? [this.ifStmt()] : this.block("else");
    }
    return { kind: "If", cond, then, orelse, line: t.line, col: t.col };
  }

  private pattern(): A.Pattern {
    const alts: A.Pattern[] = [this.pattern1()];
    while (this.isKw("or")) {
      this.advance();
      alts.push(this.pattern1());
    }
    return alts.length === 1 ? alts[0] : { kind: "POr", alts, line: alts[0].line, col: alts[0].col };
  }

  private pattern1(): A.Pattern {
    const t = this.peek();
    const pos = { line: t.line, col: t.col };
    if (t.type === "NUM" || t.type === "STR") {
      this.advance();
      return { kind: "PLit", value: t.value as bigint | number | string, ...pos };
    }
    if (this.isOp("-") && this.peek(1).type === "NUM") {
      this.advance();
      const numTok = this.advance();
      const val = typeof numTok.value === "bigint" ? -numTok.value : -Number(numTok.value);
      return { kind: "PLit", value: val, ...pos };
    }
    if (t.type === "KW" && (t.value === "true" || t.value === "false")) {
      this.advance();
      return { kind: "PLit", value: t.value === "true", ...pos };
    }
    if (t.type === "KW" && t.value === "null") {
      this.advance();
      return { kind: "PLit", value: null, ...pos };
    }
    if (t.type === "ID") {
      this.advance();
      return { kind: "PBind", name: t.value === "_" ? null : String(t.value), ...pos };
    }
    if (this.isOp("[")) {
      this.advance();
      const items: A.Pattern[] = [];
      while (!this.isOp("]")) {
        if (items.length > 0) this.expectOp(",", " between patterns");
        items.push(this.pattern());
      }
      this.advance();
      return { kind: "PSeq", seqKind: "list", items, ...pos };
    }
    if (this.isOp("(")) {
      this.advance();
      const items: A.Pattern[] = [];
      let comma = false;
      while (!this.isOp(")")) {
        if (items.length > 0) this.expectOp(",", " between patterns");
        items.push(this.pattern());
        if (this.isOp(",")) comma = true;
      }
      this.advance();
      if (items.length === 1 && !comma) return items[0];
      return { kind: "PSeq", seqKind: "tuple", items, ...pos };
    }
    throw this.err(`expected a pattern, found ${describe(t)}`);
  }

  private expr(): A.Expr {
    return this.orExpr();
  }

  private orExpr(): A.Expr {
    let l = this.andExpr();
    while (this.isKw("or")) {
      const t = this.advance();
      l = { kind: "Binary", op: "or", left: l, right: this.andExpr(), line: t.line, col: t.col };
    }
    return l;
  }

  private andExpr(): A.Expr {
    let l = this.notExpr();
    while (this.isKw("and")) {
      const t = this.advance();
      l = { kind: "Binary", op: "and", left: l, right: this.notExpr(), line: t.line, col: t.col };
    }
    return l;
  }

  private notExpr(): A.Expr {
    if (this.isKw("not")) {
      const t = this.advance();
      return { kind: "Unary", op: "not", operand: this.notExpr(), line: t.line, col: t.col };
    }
    return this.cmp();
  }

  private cmp(): A.Expr {
    let l = this.arith();
    const t = this.peek();
    const cmpOps = new Set(["==", "!=", "<", ">", "<=", ">="]);
    if (t.type === "OP" && typeof t.value === "string" && cmpOps.has(t.value)) {
      this.advance();
      l = { kind: "Binary", op: t.value, left: l, right: this.arith(), line: t.line, col: t.col };
      const n = this.peek();
      if (n.type === "OP" && typeof n.value === "string" && cmpOps.has(n.value)) {
        throw this.err("comparison chaining is not supported; combine comparisons with the logical 'and'", n);
      }
    }
    return l;
  }

  private arith(): A.Expr {
    let l = this.term();
    while (this.peek().type === "OP" && (this.peek().value === "+" || this.peek().value === "-")) {
      const t = this.advance();
      l = { kind: "Binary", op: String(t.value), left: l, right: this.term(), line: t.line, col: t.col };
    }
    return l;
  }

  private term(): A.Expr {
    let l = this.unary();
    const termOps = new Set(["*", "/", "//", "%"]);
    while (this.peek().type === "OP" && typeof this.peek().value === "string" && termOps.has(String(this.peek().value))) {
      const t = this.advance();
      l = { kind: "Binary", op: String(t.value), left: l, right: this.unary(), line: t.line, col: t.col };
    }
    return l;
  }

  private unary(): A.Expr {
    if (this.isOp("-")) {
      const t = this.advance();
      return { kind: "Unary", op: "-", operand: this.unary(), line: t.line, col: t.col };
    }
    return this.call();
  }

  private call(): A.Expr {
    let e = this.primary();
    while (this.isOp("(") || this.isOp("[") || this.isOp(".")) {
      if (this.isOp(".")) {
        const t = this.advance();
        const nm = String(this.expect("ID", "expected a member name after '.'").value);
        e = { kind: "Member", target: e, name: nm, line: t.line, col: t.col };
        continue;
      }
      if (this.isOp("[")) {
        const t = this.advance();
        const ix = this.expr();
        this.expectOp("]", " to close '['");
        e = { kind: "Index", target: e, index: ix, line: t.line, col: t.col };
        continue;
      }
      const t = this.advance();
      const args: A.Expr[] = [];
      if (!this.isOp(")")) {
        args.push(this.expr());
        while (this.isOp(",")) {
          this.advance();
          args.push(this.expr());
        }
      }
      this.expectOp(")", " after arguments");
      e = { kind: "Call", callee: e, args, line: t.line, col: t.col };
    }
    return e;
  }

  private primary(): A.Expr {
    const t = this.peek();
    const pos = { line: t.line, col: t.col };
    if (t.type === "NUM") {
      this.advance();
      return { kind: "Num", value: t.value as bigint | number, ...pos };
    }
    if (t.type === "STR") {
      this.advance();
      return { kind: "Str", value: String(t.value), ...pos };
    }
    if (t.type === "ID") {
      this.advance();
      return { kind: "Name", name: String(t.value), ...pos };
    }
    if (t.type === "KW" && (t.value === "true" || t.value === "false")) {
      this.advance();
      return { kind: "Bool", value: t.value === "true", ...pos };
    }
    if (t.type === "KW" && t.value === "null") {
      this.advance();
      return { kind: "Null", ...pos };
    }
    if (this.isOp("{")) {
      this.advance();
      if (this.isOp("}")) {
        this.advance();
        return { kind: "MapLit", pairs: [], ...pos };
      }
      const first = this.expr();
      if (!this.isOp(":")) {
        const items: A.Expr[] = [first];
        while (this.isOp(",")) {
          this.advance();
          if (this.isOp("}")) break;
          items.push(this.expr());
        }
        this.expectOp("}", " to close set");
        return { kind: "SetLit", items, ...pos };
      }
      this.advance();
      const pairs: [A.Expr, A.Expr][] = [[first, this.expr()]];
      while (this.isOp(",")) {
        this.advance();
        if (this.isOp("}")) break;
        const k = this.expr();
        this.expectOp(":", " after map key");
        pairs.push([k, this.expr()]);
      }
      this.expectOp("}", " to close map");
      return { kind: "MapLit", pairs, ...pos };
    }
    if (this.isOp("[")) {
      this.advance();
      const items: A.Expr[] = [];
      if (!this.isOp("]")) {
        items.push(this.expr());
        while (this.isOp(",")) {
          this.advance();
          items.push(this.expr());
        }
      }
      this.expectOp("]", " to close list");
      return { kind: "ListLit", items, ...pos };
    }
    if (this.isOp("(")) {
      this.advance();
      if (this.isOp(")")) {
        this.advance();
        return { kind: "TupleLit", items: [], ...pos };
      }
      const e = this.expr();
      if (this.isOp(",")) {
        const items: A.Expr[] = [e];
        while (this.isOp(",")) {
          this.advance();
          if (this.isOp(")")) break;
          items.push(this.expr());
        }
        this.expectOp(")", " to close tuple");
        return { kind: "TupleLit", items, ...pos };
      }
      this.expectOp(")", " to close '('");
      return e;
    }
    throw this.err(`expected an expression, found ${describe(t)}`);
  }
}

export function parse(tokens: Tok[]): A.Program {
  return new Parser(tokens).program();
}
