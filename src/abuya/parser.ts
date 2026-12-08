import * as A from "./ast.js";
import { AbuyaError, formatConceptTerm, suggestAbuyaConstruct } from "./errors.js";
import { Tok, TokType } from "./lexer.js";

function describe(t: Tok): string {
  if (t.type === "EOF") return "end of file";
  if (t.type === "NL") return "end of line";
  if (t.type === "INDENT" || t.type === "DEDENT") return "indentation change";
  if (t.type === "KW") {
    return `keyword ${t.surface ? `'${t.surface}'` : formatConceptTerm(String(t.value))}`;
  }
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

  private err(msg: string, t?: Tok, hint?: string): AbuyaError {
    const tok = t ?? this.peek();
    return new AbuyaError("syntax", msg, tok.line, tok.col, hint);
  }

  private expectOp(v: string, ctx = "", hint?: string): Tok {
    if (!this.isOp(v)) {
      throw this.err(`expected '${v}'${ctx}, found ${describe(this.peek())}`, undefined, hint);
    }
    return this.advance();
  }

  private expect(typ: TokType, msg: string, hint?: string): Tok {
    if (this.peek().type !== typ) {
      throw this.err(`${msg}, found ${describe(this.peek())}`, undefined, hint);
    }
    return this.advance();
  }

  private typeName(): string {
    const t = this.peek();
    if (t.type !== "ID" && t.type !== "KW") {
      throw this.err(`expected a type name, found ${describe(t)}`, t);
    }
    this.advance();
    let name = t.type === "KW" ? (t.surface ?? String(t.value)) : String(t.value);
    if (this.isOp("[")) {
      this.advance();
      const args: string[] = [];
      if (!this.isOp("]")) {
        args.push(this.typeName());
        while (this.isOp(",")) {
          this.advance();
          args.push(this.typeName());
        }
      }
      this.expectOp("]", " to close generic type");
      name += `[${args.join(", ")}]`;
    }
    return name;
  }

  private typeParams(): string[] {
    const params: string[] = [];
    if (!this.isOp("[")) return params;
    this.advance();
    while (!this.isOp("]")) {
      if (params.length > 0) this.expectOp(",", " between type parameters");
      params.push(String(this.expect("ID", "expected generic type parameter name").value));
    }
    this.expectOp("]", " to close type parameters");
    return params;
  }

  program(): A.Program {
    const body: A.Stmt[] = [];
    while (this.peek().type !== "EOF") {
      body.push(this.statement());
    }
    return { kind: "Program", body, line: 1, col: 1 };
  }

  private block(what: string, blockHint?: string): A.Stmt[] {
    this.expectOp(":", ` after ${what}`, blockHint ?? `Start a block with ':' followed by an indented body.`);
    this.expect("NL", "expected end of line after ':'", "Place the block body on the next indented line.");
    this.expect(
      "INDENT",
      "expected an indented block",
      blockHint ?? "Indent the statements inside the block with 4 spaces.",
    );
    const stmts: A.Stmt[] = [];
    while (this.peek().type !== "DEDENT" && this.peek().type !== "EOF") {
      stmts.push(this.statement());
    }
    this.expect("DEDENT", "expected end of block");
    return stmts;
  }

  private parseFuncDef(isAsync = false): A.FuncDef {
    const pos = { line: this.peek().line, col: this.peek().col };
    const funcHint = "Syntax: tich name(a, b = 0):\n    dok a + b";
    this.advance(); // consume 'tich'
    const name = String(this.expect("ID", "expected function name after 'tich'", funcHint).value);
    const tParams = this.typeParams();
    this.expectOp("(", " after function name", funcHint);
    const params: string[] = [];
    const defaults: (A.Expr | null)[] = [];
    const paramTypes: (string | null)[] = [];
    while (!this.isOp(")")) {
      if (params.length > 0) this.expectOp(",", " between parameters", funcHint);
      const pt = this.expect("ID", "expected parameter name", funcHint);
      params.push(String(pt.value));
      let pType: string | null = null;
      if (this.isOp(":")) {
        this.advance();
        pType = this.typeName();
      }
      paramTypes.push(pType);
      if (this.isOp("=")) {
        this.advance();
        defaults.push(this.expr());
      } else if (defaults.some((x) => x !== null)) {
        throw this.err(
          "non-default parameter follows a default parameter",
          pt,
          "Place parameters with '= default' after all required parameters in 'tich'.",
        );
      } else {
        defaults.push(null);
      }
    }
    this.expectOp(")", " after parameters", funcHint);
    let returnType: string | null = null;
    if (this.isOp("->")) {
      this.advance();
      returnType = this.typeName();
    }
    const effectAnnotation = this.parseOptionalEffectAnnotation(pos.line, pos.col);
    return {
      kind: "FuncDef",
      name,
      params,
      body: this.block("function header", funcHint),
      defaults,
      ...(tParams.length > 0 ? { typeParams: tParams } : {}),
      ...(paramTypes.some((x) => x !== null) ? { paramTypes } : {}),
      ...(returnType ? { returnType } : {}),
      ...(isAsync ? { async: true } : {}),
      effectAnnotation,
      ...pos,
    };
  }

  private parseOptionalEffectAnnotation(line: number, col: number): A.EffectAnnotation {
    if (this.peek().type === "EFFECT") {
      const tok = this.advance();
      const raw = String(tok.value ?? "");
      const inner = raw.slice(2, -1);
      const effs = inner
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as A.EffectKind[];
      return A.makeLegacyEffectAnnotation(effs.length > 0 ? effs : ["pure"], true, tok.line, tok.col);
    }
    return A.makeLegacyEffectAnnotation([], false, line, col);
  }

  private statement(): A.Stmt {
    const t = this.peek();
    const pos = { line: t.line, col: t.col };
    if (t.type === "INDENT") {
      throw this.err(
        "unexpected indentation",
        t,
        "Only indent lines inside a ':' block ('ka', 'tich', 'kinde', 'kendo', 'kuom', 'tem', etc.).",
      );
    }
    if (t.type === "KW") {
      const c = String(t.value);
      if (c === "let" || c === "const") {
        const kw = c === "let" ? "ket" : "chik";
        const declHint = `Syntax: ${kw} name = value`;
        this.advance();
        const name = String(this.expect("ID", `expected a name after '${kw}'`, declHint).value);
        let typeAnn: string | null = null;
        if (this.isOp(":")) {
          this.advance();
          typeAnn = this.typeName();
        }
        this.expectOp("=", ` in '${kw}' declaration`, declHint);
        const node: A.Let = {
          kind: "Let",
          name,
          value: this.expr(),
          const: c === "const",
          ...(typeAnn ? { typeAnn } : {}),
          ...pos,
        };
        this.expect("NL", "expected end of line", declHint);
        return node;
      }
      if (c === "print") {
        this.advance();
        const args: A.Expr[] = [this.expr()];
        while (this.isOp(",")) {
          this.advance();
          args.push(this.expr());
        }
        this.expect("NL", "expected end of line", "Separate multiple printed values with commas: nyis a, b");
        return { kind: "Print", args, ...pos };
      }
      if (c === "if") return this.ifStmt();
      if (c === "while") {
        this.advance();
        const cond = this.expr();
        return {
          kind: "While",
          cond,
          body: this.block("loop condition", "Syntax: kinde condition:\n    ..."),
          ...pos,
        };
      }
      if (c === "for") {
        this.advance();
        const varName = String(
          this.expect("ID", "expected loop variable name after 'kuom'", "Syntax: kuom item e collection:\n    ...").value,
        );
        if (!this.isKw("in")) {
          throw this.err(
            `expected the 'in' keyword ('e') after loop variable, found ${describe(this.peek())}`,
            undefined,
            "Abuya 'kuom' loops use 'e': kuom item e collection:",
          );
        }
        this.advance();
        const iterable = this.expr();
        return {
          kind: "For",
          var: varName,
          iterable,
          body: this.block("for header", "Syntax: kuom item e collection:\n    ..."),
          ...pos,
        };
      }
      if (c === "repeat") {
        this.advance();
        const n = this.expr();
        if (!this.isKw("times")) {
          throw this.err(
            `expected the 'times' keyword ('sa') after repeat count, found ${describe(this.peek())}`,
            undefined,
            "Abuya 'kendo' loops end with 'sa:': kendo 5 sa:",
          );
        }
        this.advance();
        return {
          kind: "Repeat",
          count: n,
          body: this.block("repeat header", "Syntax: kendo count sa:\n    ..."),
          ...pos,
        };
      }
      if (c === "async") {
        this.advance();
        if (!this.isKw("func")) {
          throw this.err(
            "expected 'tich' after 'tich_machiegni'",
            undefined,
            "Syntax: tich_machiegni tich name():\n    dok ...",
          );
        }
        const fn = this.parseFuncDef(true);
        fn.line = pos.line;
        fn.col = pos.col;
        return fn;
      }
      if (c === "func") {
        return this.parseFuncDef(false);
      }
      if (c === "try") {
        const tryHint = "Syntax:\ntem:\n    ...\nkawo err:\n    nyis err";
        this.advance();
        const body = this.block("'tem' ('try')", tryHint);
        let varName: string | null = null;
        let handler: A.Stmt[] | null = null;
        let finalBlock: A.Stmt[] | null = null;
        if (this.isKw("catch")) {
          this.advance();
          varName = String(
            this.expect("ID", "expected error variable name after 'kawo'", "Syntax: kawo err:\n    nyis err").value,
          );
          handler = this.block("catch header", "Syntax: kawo err:\n    ...");
        }
        if (this.isKw("finally")) {
          this.advance();
          finalBlock = this.block("'gikone'", "Syntax: gikone:\n    ...");
        }
        if (handler === null && finalBlock === null) {
          throw this.err(
            "expected 'kawo' or 'gikone' after 'tem' block",
            undefined,
            tryHint,
          );
        }
        return { kind: "Try", body, var: varName, handler, final: finalBlock, ...pos };
      }
      if (c === "class") {
        const classHint = "Syntax: kido_gik Name:\n    tich init(self):\n        ...";
        this.advance();
        const name = String(this.expect("ID", "expected class name", classHint).value);
        const typeParams = this.typeParams();
        let base: A.Name | null = null;
        let ifaces: A.Name[] = [];
        if (this.isOp("(")) {
          this.advance();
          const names: A.Name[] = [];
          while (!this.isOp(")")) {
            if (names.length > 0) this.expectOp(",", " between base names", classHint);
            const bt = this.expect("ID", "expected base class or interface name", classHint);
            names.push({ kind: "Name", name: String(bt.value), line: bt.line, col: bt.col });
          }
          this.advance();
          if (names.length > 0) {
            base = names[0];
            ifaces = names.slice(1);
          }
        }
        this.expectOp(":", " after class header", classHint);
        this.expect("NL", "expected end of line after ':'", classHint);
        this.expect("INDENT", "expected an indented class body", classHint);
        const methods: A.FuncDef[] = [];
        while (this.peek().type !== "DEDENT" && this.peek().type !== "EOF") {
          const t0 = this.peek();
          const st = this.statement();
          if (st.kind !== "FuncDef") {
            throw this.err(
              "only methods (function definitions) are allowed in a class body",
              t0,
              "Define instance fields inside 'tich init(self, ...):' rather than directly inside the class body.",
            );
          }
          methods.push(st);
        }
        this.expect("DEDENT", "expected end of class body");
        return {
          kind: "ClassDef",
          name,
          base,
          methods,
          ifaces,
          ...(typeParams.length > 0 ? { typeParams } : {}),
          ...pos,
        };
      }
      if (c === "interface") {
        const ifaceHint = "Syntax: chik_tich Name:\n    tich method(self, arg)";
        this.advance();
        const name = String(this.expect("ID", "expected interface name", ifaceHint).value);
        this.expectOp(":", " after interface header", ifaceHint);
        this.expect("NL", "expected end of line after ':'", ifaceHint);
        this.expect("INDENT", "expected an indented interface body", ifaceHint);
        const methods: [string, number][] = [];
        while (this.peek().type !== "DEDENT" && this.peek().type !== "EOF") {
          if (!this.isKw("func")) {
            throw this.err(
              "only method signatures (tich name(params)) are allowed in an interface",
              undefined,
              "Declare interface methods using 'tich name(self, ...)' without a body.",
            );
          }
          this.advance();
          const mn = String(this.expect("ID", "expected method name", ifaceHint).value);
          this.expectOp("(", " after method name", ifaceHint);
          const ps: string[] = [];
          while (!this.isOp(")")) {
            if (ps.length > 0) this.expectOp(",", " between parameters", ifaceHint);
            ps.push(String(this.expect("ID", "expected parameter name", ifaceHint).value));
            if (this.isOp(":")) {
              this.advance();
              this.typeName();
            }
          }
          this.advance();
          if (this.isOp("->")) {
            this.advance();
            this.typeName();
          }
          this.expect("NL", "expected end of line after method signature", ifaceHint);
          methods.push([mn, ps.length]);
        }
        this.expect("DEDENT", "expected end of interface body");
        return { kind: "InterfaceDef", name, methods, ...pos };
      }
      if (c === "match") {
        const matchHint = "Syntax:\npimo value:\n    kaka_ni 1:\n        ...";
        this.advance();
        const subj = this.expr();
        this.expectOp(":", " after match subject", matchHint);
        this.expect("NL", "expected end of line after ':'", matchHint);
        this.expect("INDENT", "expected an indented block", matchHint);
        const cases: [A.Pattern, A.Stmt[]][] = [];
        while (this.isKw("case")) {
          this.advance();
          const pat = this.pattern();
          cases.push([pat, this.block("case pattern", matchHint)]);
        }
        if (cases.length === 0) {
          throw this.err("expected at least one 'kaka_ni' in 'pimo'", undefined, matchHint);
        }
        this.expect("DEDENT", "expected 'kaka_ni' or end of match block", matchHint);
        return { kind: "Match", subject: subj, cases, ...pos };
      }
      if (c === "throw") {
        this.advance();
        const v = this.expr();
        this.expect("NL", "expected end of line", "Syntax: chiw \"error message\"");
        return { kind: "Throw", value: v, ...pos };
      }
      if (c === "import") {
        const impHint = 'Syntax: kel "@math" kaka math  or  kel "lib.abu" kaka lib';
        this.advance();
        const modPath = String(this.expect("STR", "expected a module path string after 'kel'", impHint).value);
        if (!this.isKw("as")) {
          throw this.err("expected the 'as' keyword ('kaka') after module path", undefined, impHint);
        }
        this.advance();
        const alias = String(this.expect("ID", "expected a module alias after 'kaka'", impHint).value);
        this.expect("NL", "expected end of line", impHint);
        return { kind: "Import", path: modPath, alias, ...pos };
      }
      if (c === "return") {
        this.advance();
        let v: A.Expr | null = null;
        if (this.peek().type !== "NL") v = this.expr();
        this.expect("NL", "expected end of line", "Syntax: dok expression");
        return { kind: "Return", value: v, ...pos };
      }
      if (c === "break" || c === "continue") {
        this.advance();
        this.expect("NL", "expected end of line");
        return c === "break" ? { kind: "Break", ...pos } : { kind: "Continue", ...pos };
      }
      if (c === "yield") {
        this.advance();
        let v: A.Expr | null = null;
        if (this.peek().type !== "NL") v = this.expr();
        this.expect("NL", "expected end of line", "Syntax: miyo expression");
        return { kind: "Yield", value: v, ...pos };
      }
      if (c === "seq_block") {
        if (this.isOp(":", 1) || this.peek(1).type === "EFFECT") {
          this.advance();
          const effectAnnotation = this.parseOptionalEffectAnnotation(pos.line, pos.col);
          return {
            kind: "SeqBlock",
            label: null,
            body: this.block("sequence ('chwech')", "Syntax: chwech:\n    ..."),
            effectAnnotation,
            ...pos,
          };
        }
        if (this.peek(1).type === "ID" && (this.isOp(":", 2) || this.peek(2).type === "EFFECT")) {
          this.advance();
          const label = String(this.advance().value);
          const effectAnnotation = this.parseOptionalEffectAnnotation(pos.line, pos.col);
          return {
            kind: "SeqBlock",
            label,
            body: this.block("sequence ('chwech')", "Syntax: chwech name:\n    ..."),
            effectAnnotation,
            ...pos,
          };
        }
        if (!this.isOp("(", 1)) {
          throw this.err(
            "expected ':' or '(' after 'chwech'",
            t,
            "Use 'chwech:' / 'chwech name:' for a sequence block, or 'chwech(a, b, ...)' for a sequence value.",
          );
        }
      }
      if (c === "loop_iter") {
        this.advance();
        if (this.peek().type === "ID" && this.isKw("in", 1)) {
          const varName = String(this.advance().value);
          this.advance();
          const iterable = this.expr();
          return {
            kind: "For",
            var: varName,
            iterable,
            body: this.block("iteration ('dwoko')", "Syntax: dwoko item e collection:\n    ..."),
            ...pos,
          };
        }
        const e = this.expr();
        if (this.isKw("times")) {
          this.advance();
          return {
            kind: "Repeat",
            count: e,
            body: this.block("iteration ('dwoko')", "Syntax: dwoko count sa:\n    ..."),
            ...pos,
          };
        }
        return {
          kind: "While",
          cond: e,
          body: this.block("iteration ('dwoko')", "Syntax: dwoko condition:\n    ..."),
          ...pos,
        };
      }
      if (c === "else") {
        throw this.err(
          "'else' ('to') keyword without a matching 'if' ('ka')",
          t,
          "Place 'to:' at the same indentation level immediately after a 'ka ...:' block.",
        );
      }
      const exprKw = new Set(["true", "false", "null", "not", "await", "seq_block"]);
      if (!exprKw.has(c)) {
        throw this.err(
          `keyword '${t.surface ?? c}' (${c}) is a proposed vocabulary term not yet supported as a statement`,
          t,
          "Check 'gwedo chik' for supported Abuya keywords.",
        );
      }
    }

    if (t.type === "ID" && this.isOp("=", 1)) {
      this.advance();
      this.advance();
      const node: A.Assign = { kind: "Assign", name: String(t.value), value: this.expr(), ...pos };
      this.expect("NL", "expected end of line");
      return node;
    }

    const englishSuggestion = t.type === "ID" ? suggestAbuyaConstruct(String(t.value)) : undefined;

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
    this.expect("NL", "expected end of line", englishSuggestion);
    return node;
  }

  private ifStmt(): A.If {
    const t = this.advance();
    const cond = this.expr();
    const then = this.block("condition", "Syntax: ka condition:\n    ...\nto:\n    ...");
    let orelse: A.Stmt[] | null = null;
    if (this.isKw("else")) {
      this.advance();
      orelse = this.isKw("if")
        ? [this.ifStmt()]
        : this.block("else ('to')", "Syntax:\nto:\n    ...");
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
    throw this.err(
      `expected a pattern, found ${describe(t)}`,
      t,
      "Patterns can be literals, variable names, '_', lists '[a, b]', tuples '(a, b)', or alternatives with 'kata'.",
    );
  }

  private expr(): A.Expr {
    return this.pipeExpr();
  }

  private pipeExpr(): A.Expr {
    let l = this.orExpr();
    while (this.isOp("|>")) {
      const t = this.advance();
      const rhs = this.orExpr();
      if (rhs.kind === "Call") {
        l = { kind: "Call", callee: rhs.callee, args: [l, ...rhs.args], line: t.line, col: t.col };
      } else {
        l = { kind: "Call", callee: rhs, args: [l], line: t.line, col: t.col };
      }
    }
    return l;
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
        throw this.err(
          "comparison chaining is not supported; combine comparisons with the logical 'and'",
          n,
          "Combine comparisons using 'kod', e.g. 'a < b kod b < c'.",
        );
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
    if (this.isKw("await")) {
      const t = this.advance();
      return { kind: "Await", expr: this.unary(), line: t.line, col: t.col };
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
    if (t.type === "KW" && t.value === "seq_block" && this.isOp("(", 1)) {
      this.advance();
      return { kind: "Name", name: t.surface ?? "chwech", ...pos };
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
    if (t.type === "KW") {
      const c = String(t.value);
      throw this.err(
        `expected an expression, found ${describe(t)}`,
        t,
        `Keyword '${t.surface ?? c}' cannot be used as a value or variable name.`,
      );
    }
    throw this.err(`expected an expression, found ${describe(t)}`, t);
  }
}

export function parse(tokens: Tok[]): A.Program {
  return new Parser(tokens).program();
}
