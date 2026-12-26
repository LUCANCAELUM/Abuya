/**
 * Abuya In-Browser Compiler (Algorithmic BI-tonal Unified Yield Architecture)
 * Self-contained browser tokenizer, parser, bi-tonal semantic checker,
 * SSA graph lowerer, and WebAssembly / C99 / LLVM IR / SSA compiler.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.AbuyaBrowserCompiler = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this, function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // 1. Lexer & Vocabulary
  // ---------------------------------------------------------------------------
  var KEYWORDS = {
    ket: "LET",
    chik: "CONST",
    nyis: "PRINT",
    ka: "IF",
    nyiso: "IF",
    to: "ELSE",
    kinde: "WHILE",
    kendo: "REPEAT",
    sa: "TIMES",
    tich: "FUNC",
    tich_machiegni: "ASYNC",
    rit_nyaka: "AWAIT",
    dok: "RETURN",
    miyo: "YIELD",
    wuok: "BREAK",
    dhi_nyime: "CONTINUE",
    kod: "AND",
    kata: "OR",
    ok: "NOT",
    adier: "TRUE",
    miriambo: "FALSE",
    onge: "NULL",
    moloyo: "GT_KW",
    kuom: "FOR",
    dwoko: "FOR",
    chwech: "SEQ",
    e: "IN",
    tem: "TRY",
    kawo: "CATCH",
    chiw: "THROW",
    kel: "IMPORT",
    kaka: "AS",
    gikone: "FINALLY",
    pimo: "MATCH",
    kaka_ni: "CASE",
    kido_gik: "CLASS",
    chik_tich: "INTERFACE",
  };

  function setVocabulary(entries) {
    if (!Array.isArray(entries)) return;
    var conceptToTag = {
      let: "LET",
      const: "CONST",
      print: "PRINT",
      if: "IF",
      branch: "IF",
      else: "ELSE",
      while: "WHILE",
      repeat: "REPEAT",
      times: "TIMES",
      func: "FUNC",
      async: "ASYNC",
      await: "AWAIT",
      return: "RETURN",
      yield: "YIELD",
      break: "BREAK",
      continue: "CONTINUE",
      and: "AND",
      or: "OR",
      not: "NOT",
      true: "TRUE",
      false: "FALSE",
      null: "NULL",
      gt: "GT_KW",
      for: "FOR",
      loop_iter: "FOR",
      seq_block: "SEQ",
      in: "IN",
      try: "TRY",
      catch: "CATCH",
      throw: "THROW",
      import: "IMPORT",
      as: "AS",
      finally: "FINALLY",
      match: "MATCH",
      case: "CASE",
      class: "CLASS",
      interface: "INTERFACE",
    };
    for (var i = 0; i < entries.length; i++) {
      var ent = entries[i];
      if (!ent || !ent.dholuo_term || !ent.concept) continue;
      var tag = conceptToTag[ent.concept];
      if (tag) KEYWORDS[ent.dholuo_term] = tag;
    }
  }

  function CompileError(kind, msg, line, col, hint) {
    this.name = "CompileError";
    this.kind = kind || "syntax";
    this.msg = msg;
    this.message = msg;
    this.line = line || 1;
    this.col = col || 1;
    this.hint = hint || null;
  }
  CompileError.prototype = Object.create(Error.prototype);
  CompileError.prototype.render = function (source, filename) {
    var srcLine = (source || "").split(/\r?\n/)[this.line - 1] || "";
    var pad = " ".repeat(Math.max(0, (this.col || 1) - 1));
    var out =
      (filename || "main.abu") +
      ":" +
      this.line +
      ":" +
      this.col +
      ": ketho (" +
      this.kind +
      "): " +
      this.msg +
      "\n  " +
      this.line +
      " | " +
      srcLine +
      "\n  " +
      " ".repeat(String(this.line).length) +
      " | " +
      pad +
      "^";
    if (this.hint) out += "\n  paro: " + this.hint;
    return out;
  };
  CompileError.prototype.toDiagnostic = function (severity) {
    return {
      severity: severity || "error",
      kind: this.kind,
      message: this.msg,
      hint: this.hint,
      line: this.line,
      col: this.col,
    };
  };

  var TOKEN_RE =
    /(?<WS>[ \t]+)|(?<COMMENT>#[^\n]*)|(?<STR>"(?:\\.|[^"\\])*")|(?<NUM>\d+(?:\.\d+)?)|(?<OP>==|!=|<=|>=|\/\/|->|\|>|[+\-*/%<>=!])|(?<DELIM>[()[\]{}.,:;])|(?<IDENT>[\p{L}_][\p{L}\p{M}\p{N}_]*)|(?<BAD>.)/gu;

  var UNESCAPE = { n: "\n", t: "\t", '"': '"', "\\": "\\" };

  function decodeStr(raw, line, col) {
    var inner = raw.slice(1, -1);
    var out = "";
    for (var i = 0; i < inner.length; i++) {
      var ch = inner[i];
      if (ch !== "\\") {
        out += ch;
        continue;
      }
      i++;
      if (i >= inner.length) throw new CompileError("syntax", "unterminated escape sequence", line, col);
      var rep = UNESCAPE[inner[i]];
      if (rep === undefined) throw new CompileError("syntax", "unknown escape '\\" + inner[i] + "'", line, col);
      out += rep;
    }
    return out;
  }

  function tokenize(source) {
    var lines = source.split(/\r\n|\n|\r/);
    var indents = [0];
    var tokens = [];
    var depth = 0;

    for (var idx = 0; idx < lines.length; idx++) {
      var ln = idx + 1;
      var line = lines[idx];
      var mLead = /^[ \t]*/.exec(line);
      var lead = mLead ? mLead[0] : "";
      if (lead.indexOf("\t") !== -1) {
        throw new CompileError("syntax", "tabs are not allowed in indentation", ln, lead.indexOf("\t") + 1);
      }
      var rest = line.slice(lead.length);
      if (rest === "" || rest[0] === "#") continue;

      if (depth === 0) {
        var indent = lead.length;
        if (indent > indents[indents.length - 1]) {
          indents.push(indent);
          tokens.push({ tag: "INDENT", lexeme: "", value: null, line: ln, col: 1 });
        } else {
          while (indent < indents[indents.length - 1]) {
            indents.pop();
            tokens.push({ tag: "DEDENT", lexeme: "", value: null, line: ln, col: 1 });
          }
          if (indent !== indents[indents.length - 1]) {
            throw new CompileError("syntax", "inconsistent indentation", ln, 1);
          }
        }
      }

      var pos = lead.length;
      TOKEN_RE.lastIndex = pos;
      var m;
      while ((m = TOKEN_RE.exec(line)) !== null) {
        var col = m.index + 1;
        var g = m.groups;
        if (g.WS || g.COMMENT) continue;
        if (g.BAD) {
          if (g.BAD === "'" || g.BAD === '"') {
            throw new CompileError("syntax", "unterminated string literal", ln, col);
          }
          throw new CompileError("syntax", "unexpected character '" + g.BAD + "'", ln, col);
        }
        if (g.STR !== undefined) {
          tokens.push({ tag: "STRING", lexeme: g.STR, value: decodeStr(g.STR, ln, col), line: ln, col: col });
        } else if (g.NUM !== undefined) {
          var v = g.NUM.indexOf(".") !== -1 ? Number(g.NUM) : BigInt(g.NUM);
          tokens.push({ tag: "NUMBER", lexeme: g.NUM, value: v, line: ln, col: col });
        } else if (g.OP !== undefined) {
          var opTag = g.OP === "|>" ? "PIPE" : g.OP === "->" ? "ARROW" : "OP";
          tokens.push({ tag: opTag, lexeme: g.OP, value: null, line: ln, col: col });
        } else if (g.DELIM !== undefined) {
          if (g.DELIM === "(" || g.DELIM === "[" || g.DELIM === "{") depth++;
          else if (g.DELIM === ")" || g.DELIM === "]" || g.DELIM === "}") depth = Math.max(0, depth - 1);
          tokens.push({ tag: g.DELIM, lexeme: g.DELIM, value: null, line: ln, col: col });
        } else if (g.IDENT !== undefined) {
          var kw = KEYWORDS[g.IDENT];
          var tag = kw || "IDENT";
          var val =
            tag === "TRUE" ? true : tag === "FALSE" ? false : tag === "NULL" ? null : null;
          tokens.push({ tag: tag, lexeme: g.IDENT, value: val, line: ln, col: col });
        }
      }
      if (depth === 0) {
        tokens.push({ tag: "NEWLINE", lexeme: "", value: null, line: ln, col: line.length + 1 });
      }
    }

    var eofLn = Math.max(1, lines.length);
    while (indents.length > 1) {
      indents.pop();
      tokens.push({ tag: "DEDENT", lexeme: "", value: null, line: eofLn, col: 1 });
    }
    tokens.push({ tag: "EOF", lexeme: "", value: null, line: eofLn, col: 1 });
    return tokens;
  }

  // ---------------------------------------------------------------------------
  // 2. Recursive-Descent Parser
  // ---------------------------------------------------------------------------
  var PRECEDENCE = {
    PIPE: 1,
    OR: 2,
    AND: 3,
    EQ: 4,
    CMP: 4,
    ADD: 5,
    MUL: 6,
  };

  function opGroup(tok) {
    if (tok.tag === "PIPE") return "PIPE";
    if (tok.tag === "OR") return "OR";
    if (tok.tag === "AND") return "AND";
    if (tok.tag === "GT_KW") return "CMP";
    if (tok.tag !== "OP") return null;
    if (tok.lexeme === "==" || tok.lexeme === "!=") return "EQ";
    if (tok.lexeme === "<" || tok.lexeme === "<=" || tok.lexeme === ">" || tok.lexeme === ">=") return "CMP";
    if (tok.lexeme === "+" || tok.lexeme === "-") return "ADD";
    if (tok.lexeme === "*" || tok.lexeme === "/" || tok.lexeme === "//" || tok.lexeme === "%") return "MUL";
    return null;
  }

  function parse(tokens) {
    var pos = 0;

    function cur() {
      return tokens[pos] || tokens[tokens.length - 1];
    }
    function peek(k) {
      return tokens[pos + (k || 0)] || tokens[tokens.length - 1];
    }
    function at(tag, lexeme) {
      var t = cur();
      return t.tag === tag && (lexeme === undefined || t.lexeme === lexeme);
    }
    function eat(tag, lexeme) {
      var t = cur();
      if (t.tag !== tag || (lexeme !== undefined && t.lexeme !== lexeme)) {
        throw new CompileError(
          "syntax",
          "expected " + (lexeme || tag) + ", got " + (t.lexeme || t.tag),
          t.line,
          t.col,
        );
      }
      pos++;
      return t;
    }
    function skipNewlines() {
      while (at("NEWLINE")) pos++;
    }

    function parseBlock(afterInline) {
      if (at("NEWLINE")) {
        pos++;
        eat("INDENT");
        var body = [];
        skipNewlines();
        while (!at("DEDENT") && !at("EOF")) {
          body.push(parseStmt());
          skipNewlines();
        }
        eat("DEDENT");
        return body;
      }
      if (afterInline) {
        var stmt = parseSimpleStmt();
        if (at("NEWLINE")) pos++;
        return [stmt];
      }
      throw new CompileError("syntax", "expected indented block", cur().line, cur().col);
    }

    function parseSimpleStmt() {
      var t = cur();
      if (at("LET") || at("CONST")) {
        pos++;
        var isConst = t.tag === "CONST";
        var id = eat("IDENT");
        var typeAnn = null;
        if (at(":")) {
          pos++;
          typeAnn = parseType();
        }
        eat("OP", "=");
        var val = parseExpr(0);
        return { kind: "Let", const: isConst, name: id.lexeme, typeAnn: typeAnn, value: val, line: t.line, col: t.col };
      }
      if (at("PRINT")) {
        pos++;
        var args = [parseExpr(0)];
        while (at(",")) {
          pos++;
          args.push(parseExpr(0));
        }
        return { kind: "Print", args: args, line: t.line, col: t.col };
      }
      if (at("RETURN")) {
        pos++;
        var rv = at("NEWLINE") || at("EOF") || at("DEDENT") ? null : parseExpr(0);
        return { kind: "Return", value: rv, line: t.line, col: t.col };
      }
      if (at("YIELD")) {
        pos++;
        var yv = at("NEWLINE") || at("EOF") || at("DEDENT") ? null : parseExpr(0);
        return { kind: "Yield", value: yv, line: t.line, col: t.col };
      }
      if (at("BREAK")) {
        pos++;
        return { kind: "Break", line: t.line, col: t.col };
      }
      if (at("CONTINUE")) {
        pos++;
        return { kind: "Continue", line: t.line, col: t.col };
      }
      if (at("THROW")) {
        pos++;
        return { kind: "Throw", value: parseExpr(0), line: t.line, col: t.col };
      }
      if (at("IMPORT")) {
        pos++;
        var pTok = eat("STRING");
        var alias = null;
        if (at("AS")) {
          pos++;
          alias = eat("IDENT").lexeme;
        } else {
          var rawP = pTok.value.replace(/^@/, "").replace(/\.abu$/, "");
          alias = rawP.split("/").pop() || "mod";
        }
        return { kind: "Import", path: pTok.value, alias: alias, line: t.line, col: t.col };
      }

      var expr = parseExpr(0);
      if (at("OP", "=")) {
        pos++;
        var rhs = parseExpr(0);
        if (expr.kind === "Name") {
          return { kind: "Assign", name: expr.name, value: rhs, line: t.line, col: t.col };
        }
        if (expr.kind === "Index") {
          return { kind: "IndexAssign", target: expr.target, index: expr.index, value: rhs, line: t.line, col: t.col };
        }
        if (expr.kind === "Member") {
          return { kind: "MemberAssign", target: expr.target, name: expr.name, value: rhs, line: t.line, col: t.col };
        }
        throw new CompileError("syntax", "invalid assignment target", t.line, t.col);
      }
      return { kind: "ExprStmt", expr: expr, line: t.line, col: t.col };
    }

    function parseType() {
      var id = eat("IDENT").lexeme;
      if (at("[")) {
        pos++;
        var inner = [parseType()];
        while (at(",")) {
          pos++;
          inner.push(parseType());
        }
        eat("]");
        return id + "[" + inner.join(", ") + "]";
      }
      return id;
    }

    function parseIfChain() {
      var t = cur();
      pos++;
      var cond = parseExpr(0);
      eat(":");
      var thenBody = parseBlock(true);
      var orelse = null;
      skipNewlines();
      if (at("ELSE")) {
        pos++;
        if (at("IF")) {
          orelse = [parseIfChain()];
        } else {
          eat(":");
          orelse = parseBlock(true);
        }
      }
      return { kind: "If", cond: cond, then: thenBody, orelse: orelse, line: t.line, col: t.col };
    }

    function parseFuncDef(isAsync) {
      var t = eat("FUNC");
      var name = eat("IDENT").lexeme;
      var typeParams = [];
      if (at("[")) {
        pos++;
        while (!at("]")) {
          typeParams.push(eat("IDENT").lexeme);
          if (at(",")) pos++;
          else break;
        }
        eat("]");
      }
      eat("(");
      var params = [];
      var paramTypes = [];
      var defaults = [];
      while (!at(")")) {
        var pn = eat("IDENT").lexeme;
        var pt = null;
        if (at(":")) {
          pos++;
          pt = parseType();
        }
        var defVal = null;
        if (at("OP", "=")) {
          pos++;
          defVal = parseExpr(0);
        }
        params.push(pn);
        paramTypes.push(pt);
        defaults.push(defVal);
        if (at(",")) pos++;
        else break;
      }
      eat(")");
      var returnType = null;
      if (at("ARROW")) {
        pos++;
        returnType = parseType();
      }
      eat(":");
      var body = parseBlock(true);
      return {
        kind: "FuncDef",
        name: name,
        params: params,
        paramTypes: paramTypes,
        defaults: defaults,
        typeParams: typeParams,
        returnType: returnType,
        async: Boolean(isAsync),
        body: body,
        line: t.line,
        col: t.col,
      };
    }

    function parseStmt() {
      skipNewlines();
      var t = cur();
      if (at("ASYNC") && peek(1).tag === "FUNC") {
        pos++;
        return parseFuncDef(true);
      }
      if (at("FUNC")) return parseFuncDef(false);
      if (at("IF")) return parseIfChain();
      if (at("WHILE")) {
        pos++;
        var cond = parseExpr(0);
        eat(":");
        var body = parseBlock(true);
        return { kind: "While", cond: cond, body: body, line: t.line, col: t.col };
      }
      if (at("REPEAT")) {
        pos++;
        var cnt = parseExpr(0);
        if (at("TIMES")) pos++;
        eat(":");
        var rbody = parseBlock(true);
        return { kind: "Repeat", count: cnt, body: rbody, line: t.line, col: t.col };
      }
      if (at("FOR")) {
        pos++;
        var varName = eat("IDENT").lexeme;
        eat("IN");
        var iter = parseExpr(0);
        eat(":");
        var fbody = parseBlock(true);
        return { kind: "For", var: varName, iterable: iter, body: fbody, line: t.line, col: t.col };
      }
      if (at("SEQ")) {
        if (peek(1).tag === ":") {
          pos++;
          eat(":");
          return { kind: "SeqBlock", label: null, body: parseBlock(true), line: t.line, col: t.col };
        }
        if (peek(1).tag === "IDENT" && peek(2).tag === ":") {
          pos++;
          var lbl = eat("IDENT").lexeme;
          eat(":");
          return { kind: "SeqBlock", label: lbl, body: parseBlock(true), line: t.line, col: t.col };
        }
      }
      if (at("TRY")) {
        pos++;
        eat(":");
        var tbody = parseBlock(true);
        skipNewlines();
        var cvar = null;
        var handler = null;
        if (at("CATCH")) {
          pos++;
          if (at("IDENT")) cvar = eat("IDENT").lexeme;
          eat(":");
          handler = parseBlock(true);
          skipNewlines();
        }
        var fin = null;
        if (at("FINALLY")) {
          pos++;
          eat(":");
          fin = parseBlock(true);
        }
        return { kind: "Try", body: tbody, var: cvar, handler: handler, final: fin, line: t.line, col: t.col };
      }
      if (at("INTERFACE")) {
        pos++;
        var iname = eat("IDENT").lexeme;
        eat(":");
        var sigs = [];
        pos++;
        eat("INDENT");
        skipNewlines();
        while (!at("DEDENT") && !at("EOF")) {
          var mt = eat("FUNC");
          var mn = eat("IDENT").lexeme;
          eat("(");
          var mp = [];
          while (!at(")")) {
            mp.push(eat("IDENT").lexeme);
            if (at(":")) { pos++; parseType(); }
            if (at(",")) pos++; else break;
          }
          eat(")");
          if (at("ARROW")) { pos++; parseType(); }
          sigs.push({ name: mn, params: mp, line: mt.line, col: mt.col });
          if (at("NEWLINE")) pos++;
          skipNewlines();
        }
        eat("DEDENT");
        return { kind: "InterfaceDef", name: iname, methods: sigs, line: t.line, col: t.col };
      }
      if (at("CLASS")) {
        pos++;
        var cname = eat("IDENT").lexeme;
        var bases = [];
        if (at("(")) {
          pos++;
          while (!at(")")) {
            bases.push(eat("IDENT").lexeme);
            if (at(",")) pos++; else break;
          }
          eat(")");
        }
        eat(":");
        var clsBody = parseBlock(false);
        var methods = [];
        for (var i = 0; i < clsBody.length; i++) {
          if (clsBody[i].kind === "FuncDef") methods.push(clsBody[i]);
        }
        return { kind: "ClassDef", name: cname, base: bases[0] || null, bases: bases, methods: methods, line: t.line, col: t.col };
      }
      var simple = parseSimpleStmt();
      if (at("NEWLINE")) pos++;
      return simple;
    }

    function parseExpr(minPrec) {
      var left = parseUnary();
      while (true) {
        var grp = opGroup(cur());
        if (!grp) break;
        var prec = PRECEDENCE[grp];
        if (prec < minPrec) break;
        var opTok = cur();
        pos++;
        var right = parseExpr(prec + 1);
        if (grp === "PIPE") {
          if (right.kind === "Call") {
            left = {
              kind: "Call",
              callee: right.callee,
              args: [left].concat(right.args),
              line: opTok.line,
              col: opTok.col,
            };
          } else {
            left = {
              kind: "Call",
              callee: right,
              args: [left],
              line: opTok.line,
              col: opTok.col,
            };
          }
        } else {
          var op =
            opTok.tag === "AND"
              ? "and"
              : opTok.tag === "OR"
                ? "or"
                : opTok.tag === "GT_KW"
                  ? ">"
                  : opTok.lexeme;
          left = { kind: "Binary", op: op, left: left, right: right, line: opTok.line, col: opTok.col };
        }
      }
      return left;
    }

    function parseUnary() {
      var t = cur();
      if (at("NOT") || at("OP", "-")) {
        pos++;
        return { kind: "Unary", op: t.tag === "NOT" ? "not" : "-", operand: parseUnary(), line: t.line, col: t.col };
      }
      if (at("AWAIT")) {
        pos++;
        return { kind: "Await", expr: parseUnary(), line: t.line, col: t.col };
      }
      return parsePostfix();
    }

    function parsePostfix() {
      var expr = parsePrimary();
      while (true) {
        var t = cur();
        if (at("(")) {
          pos++;
          var args = [];
          while (!at(")")) {
            args.push(parseExpr(0));
            if (at(",")) pos++; else break;
          }
          eat(")");
          expr = { kind: "Call", callee: expr, args: args, line: t.line, col: t.col };
        } else if (at("[")) {
          pos++;
          var idx = parseExpr(0);
          eat("]");
          expr = { kind: "Index", target: expr, index: idx, line: t.line, col: t.col };
        } else if (at(".")) {
          pos++;
          var nm = eat("IDENT").lexeme;
          expr = { kind: "Member", target: expr, name: nm, line: t.line, col: t.col };
        } else {
          break;
        }
      }
      return expr;
    }

    function parsePrimary() {
      var t = cur();
      if (t.tag === "NUMBER") {
        pos++;
        return { kind: "Num", value: t.value, line: t.line, col: t.col };
      }
      if (t.tag === "STRING") {
        pos++;
        return { kind: "Str", value: t.value, line: t.line, col: t.col };
      }
      if (t.tag === "TRUE" || t.tag === "FALSE") {
        pos++;
        return { kind: "Bool", value: t.value, line: t.line, col: t.col };
      }
      if (t.tag === "NULL") {
        pos++;
        return { kind: "Null", line: t.line, col: t.col };
      }
      if (t.tag === "SEQ") {
        pos++;
        return { kind: "Name", name: t.lexeme, line: t.line, col: t.col };
      }
      if (t.tag === "IDENT") {
        pos++;
        return { kind: "Name", name: t.lexeme, line: t.line, col: t.col };
      }
      if (at("(")) {
        pos++;
        if (at(")")) {
          pos++;
          return { kind: "TupleLit", items: [], line: t.line, col: t.col };
        }
        var first = parseExpr(0);
        if (at(",")) {
          var items = [first];
          while (at(",")) {
            pos++;
            if (at(")")) break;
            items.push(parseExpr(0));
          }
          eat(")");
          return { kind: "TupleLit", items: items, line: t.line, col: t.col };
        }
        eat(")");
        return first;
      }
      if (at("[")) {
        pos++;
        var litems = [];
        while (!at("]")) {
          litems.push(parseExpr(0));
          if (at(",")) pos++; else break;
        }
        eat("]");
        return { kind: "ListLit", items: litems, line: t.line, col: t.col };
      }
      if (at("{")) {
        pos++;
        if (at("}")) {
          pos++;
          return { kind: "MapLit", pairs: [], line: t.line, col: t.col };
        }
        var f = parseExpr(0);
        if (at(":")) {
          pos++;
          var fv = parseExpr(0);
          var pairs = [[f, fv]];
          while (at(",")) {
            pos++;
            if (at("}")) break;
            var k = parseExpr(0);
            eat(":");
            var v = parseExpr(0);
            pairs.push([k, v]);
          }
          eat("}");
          return { kind: "MapLit", pairs: pairs, line: t.line, col: t.col };
        }
        var sitems = [f];
        while (at(",")) {
          pos++;
          if (at("}")) break;
          sitems.push(parseExpr(0));
        }
        eat("}");
        return { kind: "SetLit", items: sitems, line: t.line, col: t.col };
      }
      throw new CompileError("syntax", "unexpected token " + (t.lexeme || t.tag), t.line, t.col);
    }

    var body = [];
    skipNewlines();
    while (!at("EOF")) {
      body.push(parseStmt());
      skipNewlines();
    }
    return { kind: "Program", body: body };
  }

  // ---------------------------------------------------------------------------
  // 3. Bi-tonal Morphology & Semantic Checker
  // ---------------------------------------------------------------------------
  function analyzeBiTonal(name) {
    var nfd = String(name || "").normalize("NFD");
    var hasHigh = /\u0301/.test(nfd);
    var hasLow = /\u0300/.test(nfd);
    var hasPlusAtr = /[\u0302\u0304]/.test(nfd);
    var hasMinusAtr = /[\u0308\u025B\u0254\u0269\u028B\u0190\u0186]/.test(nfd);
    var markers = [];
    if (hasHigh) markers.push("high-tone(\u0301)");
    if (hasLow) markers.push("low-tone(\u0300)");
    if (hasPlusAtr) markers.push("+ATR(close)");
    if (hasMinusAtr) markers.push("-ATR(open)");
    var tone = hasHigh && hasLow ? "clash" : hasHigh ? "high" : hasLow ? "low" : "neutral";
    var atr = hasPlusAtr && hasMinusAtr ? "clash" : hasPlusAtr ? "+ATR" : hasMinusAtr ? "-ATR" : "neutral";
    var mutability =
      tone === "high" || atr === "+ATR"
        ? "immutable_owned"
        : tone === "low" || atr === "-ATR"
          ? "mutable_shared"
          : "neutral";
    var effect = tone === "low" || atr === "-ATR" ? "effectful" : tone === "high" || atr === "+ATR" ? "pure" : "neutral";
    return { name: name, tone: tone, atr: atr, mutability: mutability, effect: effect, markers: markers };
  }

  function analyze(prog) {
    var errors = [];
    var warnings = [];
    var biTonalProfiles = [];

    function checkIdent(name, posNode, ctxLabel) {
      var prof = analyzeBiTonal(name);
      if (prof.tone === "clash") {
        errors.push(
          new CompileError(
            "semantic",
            "bi-tonal tone clash in " + ctxLabel + " '" + name + "': cannot combine high and low tone markers",
            posNode.line,
            posNode.col,
          ),
        );
      }
      if (prof.atr === "clash") {
        errors.push(
          new CompileError(
            "semantic",
            "bi-tonal ATR harmony clash in " + ctxLabel + " '" + name + "': cannot mix +ATR and -ATR vowels",
            posNode.line,
            posNode.col,
          ),
        );
      }
      if (prof.markers.length > 0) biTonalProfiles.push(prof);
      return prof;
    }

    var globalScope = { parent: null, entries: Object.create(null) };
    function def(scope, name, isConst, posNode) {
      var prof = checkIdent(name, posNode, isConst ? "constant" : "binding");
      scope.entries[name] = { const: Boolean(isConst), biTonal: prof };
    }
    function lookup(scope, name) {
      var cur = scope;
      while (cur) {
        if (Object.prototype.hasOwnProperty.call(cur.entries, name)) return { scope: cur, info: cur.entries[name] };
        cur = cur.parent;
      }
      return null;
    }

    var EFFECT_CALLS = {
      nyis: true,
      cwako_tich: true,
      ja_tich: true,
      or_ni: true,
      yud_ka: true,
      or_e_yo: true,
      yud_e_yo: true,
      lor_yo: true,
      yo_oro: true,
      kiful_tich: true,
    };

    function walkExpr(e, scope, pureFnName) {
      if (!e || typeof e !== "object") return;
      if (e.kind === "Unary") walkExpr(e.operand, scope, pureFnName);
      else if (e.kind === "Await") walkExpr(e.expr, scope, pureFnName);
      else if (e.kind === "Binary") {
        walkExpr(e.left, scope, pureFnName);
        walkExpr(e.right, scope, pureFnName);
      } else if (e.kind === "Call") {
        if (pureFnName && e.callee && e.callee.kind === "Name" && EFFECT_CALLS[e.callee.name]) {
          errors.push(
            new CompileError(
              "semantic",
              "pure function '" + pureFnName + "' (high-tone/+ATR) cannot call effectful '" + e.callee.name + "'",
              e.line,
              e.col,
            ),
          );
        }
        walkExpr(e.callee, scope, pureFnName);
        for (var i = 0; i < e.args.length; i++) walkExpr(e.args[i], scope, pureFnName);
      } else if (e.kind === "Member") {
        walkExpr(e.target, scope, pureFnName);
      } else if (e.kind === "Index") {
        walkExpr(e.target, scope, pureFnName);
        walkExpr(e.index, scope, pureFnName);
      } else if (e.kind === "ListLit" || e.kind === "TupleLit" || e.kind === "SetLit") {
        for (var i = 0; i < e.items.length; i++) walkExpr(e.items[i], scope, pureFnName);
      } else if (e.kind === "MapLit") {
        for (var i = 0; i < e.pairs.length; i++) {
          walkExpr(e.pairs[i][0], scope, pureFnName);
          walkExpr(e.pairs[i][1], scope, pureFnName);
        }
      }
    }

    function walkStmts(stmts, scope, loopDepth, fnDepth, pureFnName) {
      var dead = false;
      for (var i = 0; i < stmts.length; i++) {
        if (stmts[i].kind === "FuncDef") def(scope, stmts[i].name, true, stmts[i]);
      }
      for (var i = 0; i < stmts.length; i++) {
        var s = stmts[i];
        if (dead && s.kind !== "FuncDef" && s.kind !== "ClassDef" && s.kind !== "InterfaceDef") {
          warnings.push(new CompileError("semantic", "unreachable statement after return/break", s.line, s.col));
          dead = false;
        }
        switch (s.kind) {
          case "Let": {
            walkExpr(s.value, scope, pureFnName);
            var p = checkIdent(s.name, s, "variable");
            if (s.const && (p.tone === "low" || p.atr === "-ATR")) {
              errors.push(
                new CompileError(
                  "semantic",
                  "constant 'chik " + s.name + "' cannot carry mutable low-tone/-ATR morphology",
                  s.line,
                  s.col,
                ),
              );
            }
            var forcedImmutable = s.const || p.mutability === "immutable_owned";
            scope.entries[s.name] = { const: forcedImmutable, biTonal: p };
            break;
          }
          case "Assign": {
            walkExpr(s.value, scope, pureFnName);
            var found = lookup(scope, s.name);
            if (found) {
              if (found.info.const) {
                var why =
                  found.info.biTonal.mutability === "immutable_owned" && found.info.biTonal.markers.length > 0
                    ? "cannot reassign immutable high-tone/+ATR variable '" + s.name + "'"
                    : "cannot assign to constant '" + s.name + "'";
                errors.push(new CompileError("semantic", why, s.line, s.col));
              }
              if (pureFnName && found.scope !== scope) {
                errors.push(
                  new CompileError(
                    "semantic",
                    "pure function '" + pureFnName + "' cannot mutate outer state '" + s.name + "'",
                    s.line,
                    s.col,
                  ),
                );
              }
            }
            break;
          }
          case "IndexAssign":
          case "MemberAssign":
            walkExpr(s.target, scope, pureFnName);
            walkExpr(s.value, scope, pureFnName);
            break;
          case "ExprStmt":
            walkExpr(s.expr, scope, pureFnName);
            break;
          case "Print":
            for (var ai = 0; ai < s.args.length; ai++) walkExpr(s.args[ai], scope, pureFnName);
            if (pureFnName) {
              errors.push(
                new CompileError(
                  "semantic",
                  "pure function '" + pureFnName + "' (high-tone/+ATR) cannot invoke side-effecting 'nyis'",
                  s.line,
                  s.col,
                ),
              );
            }
            break;
          case "Import":
            def(scope, s.alias, true, s);
            break;
          case "FuncDef": {
            var fnProf = analyzeBiTonal(s.name);
            var childPure = fnProf.effect === "pure" ? s.name : null;
            var fscope = { parent: scope, entries: Object.create(null) };
            for (var pi = 0; pi < s.params.length; pi++) {
              def(fscope, s.params[pi], false, s);
            }
            walkStmts(s.body, fscope, 0, fnDepth + 1, childPure);
            break;
          }
          case "If":
            walkExpr(s.cond, scope, pureFnName);
            walkStmts(s.then, { parent: scope, entries: Object.create(null) }, loopDepth, fnDepth, pureFnName);
            if (s.orelse) walkStmts(s.orelse, { parent: scope, entries: Object.create(null) }, loopDepth, fnDepth, pureFnName);
            break;
          case "While":
            walkExpr(s.cond, scope, pureFnName);
            walkStmts(s.body, { parent: scope, entries: Object.create(null) }, loopDepth + 1, fnDepth, pureFnName);
            break;
          case "Repeat":
            walkExpr(s.count, scope, pureFnName);
            walkStmts(s.body, { parent: scope, entries: Object.create(null) }, loopDepth + 1, fnDepth, pureFnName);
            break;
          case "For": {
            walkExpr(s.iterable, scope, pureFnName);
            var fsc = { parent: scope, entries: Object.create(null) };
            def(fsc, s.var, false, s);
            walkStmts(s.body, fsc, loopDepth + 1, fnDepth, pureFnName);
            break;
          }
          case "SeqBlock":
            walkStmts(s.body, { parent: scope, entries: Object.create(null) }, loopDepth, fnDepth, pureFnName);
            break;
          case "Try":
            walkStmts(s.body, { parent: scope, entries: Object.create(null) }, loopDepth, fnDepth, pureFnName);
            if (s.handler) {
              var hsc = { parent: scope, entries: Object.create(null) };
              if (s.var) def(hsc, s.var, false, s);
              walkStmts(s.handler, hsc, loopDepth, fnDepth, pureFnName);
            }
            if (s.final) walkStmts(s.final, { parent: scope, entries: Object.create(null) }, loopDepth, fnDepth, pureFnName);
            break;
          case "Return":
            if (s.value) walkExpr(s.value, scope, pureFnName);
            if (fnDepth === 0) errors.push(new CompileError("semantic", "'dok' outside function", s.line, s.col));
            dead = true;
            break;
          case "Yield":
            if (s.value) walkExpr(s.value, scope, pureFnName);
            if (fnDepth === 0) errors.push(new CompileError("semantic", "'miyo' outside function", s.line, s.col));
            break;
          case "Break":
          case "Continue":
            if (loopDepth === 0) errors.push(new CompileError("semantic", "loop control outside loop", s.line, s.col));
            dead = true;
            break;
          case "Throw":
            walkExpr(s.value, scope, pureFnName);
            dead = true;
            break;
        }
      }
    }

    walkStmts(prog.body, globalScope, 0, 0, null);
    return { errors: errors, warnings: warnings, biTonalProfiles: biTonalProfiles };
  }

  // ---------------------------------------------------------------------------
  // 4. SSA Lowering (A - Algorithmic CFG + phi nodes)
  // ---------------------------------------------------------------------------
  function lowerToSSA(prog) {
    function buildFn(name, params, body) {
      var blocks = [];
      var blockById = Object.create(null);
      var reg = 0;
      var lbl = 0;
      var versions = Object.create(null);
      var active = Object.create(null);
      var isGen = false;

      function newBlk(prefix) {
        var id = blockById[prefix] ? prefix + "." + lbl++ : prefix;
        var b = { id: id, preds: [], succs: [], phis: [], instrs: [], terminator: "" };
        blocks.push(b);
        blockById[id] = b;
        return b;
      }
      function link(a, b) {
        if (a.succs.indexOf(b.id) === -1) a.succs.push(b.id);
        if (b.preds.indexOf(a.id) === -1) b.preds.push(a.id);
      }
      function nextVar(v) {
        versions[v] = (versions[v] || 0) + 1;
        var r = "%" + v + "." + versions[v];
        active[v] = r;
        return r;
      }
      function snap() {
        return Object.assign({}, active);
      }
      function restore(s) {
        active = Object.assign({}, s);
      }

      var curBlk = newBlk("entry");
      for (var i = 0; i < params.length; i++) nextVar(params[i]);

      function emitExpr(e) {
        if (e.kind === "Num") return String(e.value);
        if (e.kind === "Bool") return e.value ? "adier" : "miriambo";
        if (e.kind === "Null") return "onge";
        if (e.kind === "Str") return JSON.stringify(e.value);
        if (e.kind === "Name") return active[e.name] || "@" + e.name;
        if (e.kind === "Unary") {
          var o = emitExpr(e.operand);
          var d = "%t" + reg++;
          curBlk.instrs.push({ op: e.op === "not" ? "bool_not" : "neg", dest: d, args: [o], line: e.line });
          return d;
        }
        if (e.kind === "Binary") {
          var l = emitExpr(e.left);
          var r = emitExpr(e.right);
          var d = "%t" + reg++;
          curBlk.instrs.push({ op: "bin(" + e.op + ")", dest: d, args: [l, r], line: e.line });
          return d;
        }
        if (e.kind === "Call") {
          var fn = emitExpr(e.callee);
          var args = e.args.map(emitExpr);
          var d = "%t" + reg++;
          curBlk.instrs.push({ op: "call", dest: d, args: [fn].concat(args), line: e.line });
          return d;
        }
        if (e.kind === "Member") {
          var t = emitExpr(e.target);
          var d = "%t" + reg++;
          curBlk.instrs.push({ op: "get_member", dest: d, args: [t, e.name], line: e.line });
          return d;
        }
        if (e.kind === "Index") {
          var t = emitExpr(e.target);
          var ix = emitExpr(e.index);
          var d = "%t" + reg++;
          curBlk.instrs.push({ op: "get_index", dest: d, args: [t, ix], line: e.line });
          return d;
        }
        if (e.kind === "ListLit" || e.kind === "TupleLit" || e.kind === "SetLit") {
          var d = "%t" + reg++;
          curBlk.instrs.push({ op: e.kind.toLowerCase(), dest: d, args: e.items.map(emitExpr), line: e.line });
          return d;
        }
        return "%t" + reg++;
      }

      function emitStmts(stmts, bTgt, cTgt) {
        for (var i = 0; i < stmts.length; i++) {
          if (curBlk.terminator) break;
          var s = stmts[i];
          if (s.kind === "FuncDef" || s.kind === "ClassDef" || s.kind === "InterfaceDef") continue;
          if (s.kind === "Import") {
            var d = nextVar(s.alias);
            curBlk.instrs.push({ op: "import", dest: d, args: [JSON.stringify(s.path)], line: s.line });
          } else if (s.kind === "Let" || s.kind === "Assign") {
            var v = emitExpr(s.value);
            var d = nextVar(s.name);
            var op = s.kind === "Assign" ? "assign" : s.const ? "const_bind" : "let_bind";
            var prof = analyzeBiTonal(s.name);
            curBlk.instrs.push({
              op: op,
              dest: d,
              args: [v],
              meta: prof.markers.length ? "[" + prof.mutability + "]" : undefined,
              line: s.line,
            });
          } else if (s.kind === "Print") {
            curBlk.instrs.push({ op: "nyis", args: s.args.map(emitExpr), line: s.line });
          } else if (s.kind === "ExprStmt") {
            emitExpr(s.expr);
          } else if (s.kind === "Yield") {
            isGen = true;
            curBlk.instrs.push({ op: "miyo_yield", args: [s.value ? emitExpr(s.value) : "onge"], line: s.line });
          } else if (s.kind === "SeqBlock") {
            var sb = newBlk(s.label ? "chwech." + s.label : "chwech");
            var ab = newBlk("chwech.done");
            curBlk.terminator = "br %" + sb.id;
            link(curBlk, sb);
            curBlk = sb;
            emitStmts(s.body, bTgt, cTgt);
            if (!curBlk.terminator) {
              curBlk.terminator = "br %" + ab.id;
              link(curBlk, ab);
            }
            curBlk = ab;
          } else if (s.kind === "If") {
            var condReg = emitExpr(s.cond);
            var pre = snap();
            var tb = newBlk("nyiso.then");
            var eb = s.orelse ? newBlk("nyiso.else") : null;
            var jb = newBlk("nyiso.join");
            curBlk.terminator = "br_cond " + condReg + ", %" + tb.id + ", %" + (eb || jb).id;
            link(curBlk, tb);
            link(curBlk, eb || jb);

            curBlk = tb;
            emitStmts(s.then, bTgt, cTgt);
            var tEnd = curBlk;
            var tSnap = snap();
            var tLive = !tEnd.terminator;
            if (tLive) {
              tEnd.terminator = "br %" + jb.id;
              link(tEnd, jb);
            }

            var eEnd = curBlk;
            var eSnap = pre;
            var eLive = !eb;
            if (eb) {
              restore(pre);
              curBlk = eb;
              emitStmts(s.orelse, bTgt, cTgt);
              eEnd = curBlk;
              eSnap = snap();
              eLive = !eEnd.terminator;
              if (eLive) {
                eEnd.terminator = "br %" + jb.id;
                link(eEnd, jb);
              }
            }

            restore(pre);
            curBlk = jb;
            var keys = Object.keys(Object.assign({}, tSnap, eSnap));
            for (var kIdx = 0; kIdx < keys.length; kIdx++) {
              var k = keys[kIdx];
              if (tSnap[k] && eSnap[k] && tSnap[k] !== eSnap[k] && tLive && eLive) {
                var pd = nextVar(k);
                jb.phis.push({
                  dest: pd,
                  variable: k,
                  incoming: [
                    [tEnd.id, tSnap[k]],
                    [eb ? eEnd.id : jb.preds[0] || "entry", eSnap[k]],
                  ],
                });
              } else if (tLive && tSnap[k] && !eLive) {
                active[k] = tSnap[k];
              } else if (eLive && eSnap[k] && !tLive) {
                active[k] = eSnap[k];
              }
            }
          } else if (s.kind === "While" || s.kind === "Repeat" || s.kind === "For") {
            var preLoop = snap();
            var hb = newBlk("dwoko.head");
            var bb = newBlk("dwoko.body");
            var xb = newBlk("dwoko.exit");
            if (s.kind === "For") curBlk.instrs.push({ op: "iter_init", args: [emitExpr(s.iterable)], line: s.line });
            else if (s.kind === "Repeat") curBlk.instrs.push({ op: "repeat_init", args: [emitExpr(s.count)], line: s.line });
            var ent = curBlk;
            ent.terminator = "br %" + hb.id;
            link(ent, hb);
            curBlk = hb;
            var cr = s.kind === "While" ? emitExpr(s.cond) : s.kind === "Repeat" ? "%t" + reg++ : nextVar(s.var);
            if (s.kind === "Repeat") hb.instrs.push({ op: "repeat_has_next", dest: cr, args: [], line: s.line });
            else if (s.kind === "For") hb.instrs.push({ op: "iter_next", dest: cr, args: [], line: s.line });
            hb.terminator = "br_cond " + cr + ", %" + bb.id + ", %" + xb.id;
            link(hb, bb);
            link(hb, xb);

            curBlk = bb;
            emitStmts(s.body, xb.id, hb.id);
            var bEnd = curBlk;
            var bSnap = snap();
            if (!bEnd.terminator) {
              bEnd.terminator = "br %" + hb.id;
              link(bEnd, hb);
            }
            var preKeys = Object.keys(preLoop);
            for (var pk = 0; pk < preKeys.length; pk++) {
              var vn = preKeys[pk];
              if (bSnap[vn] && bSnap[vn] !== preLoop[vn]) {
                var pr = "%" + vn + ".phi." + hb.id;
                hb.phis.push({
                  dest: pr,
                  variable: vn,
                  incoming: [
                    [ent.id, preLoop[vn]],
                    [bEnd.id, bSnap[vn]],
                  ],
                });
                active[vn] = pr;
              }
            }
            curBlk = xb;
          } else if (s.kind === "Break" && bTgt) {
            curBlk.terminator = "br %" + bTgt;
            if (blockById[bTgt]) link(curBlk, blockById[bTgt]);
          } else if (s.kind === "Continue" && cTgt) {
            curBlk.terminator = "br %" + cTgt;
            if (blockById[cTgt]) link(curBlk, blockById[cTgt]);
          } else if (s.kind === "Return") {
            curBlk.terminator = "ret " + (s.value ? emitExpr(s.value) : "onge");
          } else if (s.kind === "Throw") {
            curBlk.terminator = "throw " + emitExpr(s.value);
          }
        }
      }

      emitStmts(body);
      if (!curBlk.terminator) curBlk.terminator = name === "__main__" ? "halt" : "ret onge";
      var fnProf = analyzeBiTonal(name);
      return {
        name: name,
        params: params,
        isGenerator: isGen,
        tone: fnProf.tone,
        atr: fnProf.atr,
        effect: fnProf.effect,
        blocks: blocks,
      };
    }

    var functions = [];
    for (var i = 0; i < prog.body.length; i++) {
      var s = prog.body[i];
      if (s.kind === "FuncDef") functions.push(buildFn(s.name, s.params, s.body));
    }
    functions.push(buildFn("__main__", [], prog.body));

    var blocks = 0;
    var instructions = 0;
    var phis = 0;
    var generators = 0;
    var pureFunctions = 0;
    for (var f = 0; f < functions.length; f++) {
      var fn = functions[f];
      blocks += fn.blocks.length;
      if (fn.isGenerator) generators++;
      if (fn.effect === "pure") pureFunctions++;
      for (var b = 0; b < fn.blocks.length; b++) {
        phis += fn.blocks[b].phis.length;
        instructions += fn.blocks[b].instrs.length;
      }
    }
    return {
      functions: functions,
      stats: { blocks: blocks, instructions: instructions, phis: phis, generators: generators, pureFunctions: pureFunctions },
    };
  }

  function formatSSAGraph(mod) {
    var lines = [
      "; === ABUYA BROWSER SSA GRAPH (" +
        mod.functions.length +
        " fn, " +
        mod.stats.blocks +
        " blocks, " +
        mod.stats.phis +
        " phi, " +
        mod.stats.instructions +
        " instrs, " +
        mod.stats.generators +
        " streams) ===",
    ];
    for (var i = 0; i < mod.functions.length; i++) {
      var fn = mod.functions[i];
      var flags = [
        fn.isGenerator ? "yield:miyo" : null,
        fn.tone !== "neutral" ? "tone:" + fn.tone : null,
        fn.atr !== "neutral" ? "atr:" + fn.atr : null,
        fn.effect !== "neutral" ? "effect:" + fn.effect : null,
      ]
        .filter(Boolean)
        .join(", ");
      lines.push("\nfn " + fn.name + "(" + fn.params.join(", ") + ")" + (flags ? " [" + flags + "]" : "") + " {");
      for (var b = 0; b < fn.blocks.length; b++) {
        var blk = fn.blocks[b];
        var predInfo = blk.preds.length ? "  ; preds: " + blk.preds.join(", ") : "";
        lines.push("  " + blk.id + ":" + predInfo);
        for (var p = 0; p < blk.phis.length; p++) {
          var phi = blk.phis[p];
          lines.push(
            "    " +
              phi.dest +
              " = phi " +
              phi.variable +
              " " +
              phi.incoming.map(function (it) { return "[%" + it[0] + ": " + it[1] + "]"; }).join(", "),
          );
        }
        for (var insIdx = 0; insIdx < blk.instrs.length; insIdx++) {
          var ins = blk.instrs[insIdx];
          var lhs = ins.dest ? ins.dest + " = " : "";
          var meta = ins.meta ? " " + ins.meta : "";
          lines.push("    " + lhs + ins.op + " " + ins.args.join(", ") + meta);
        }
        if (blk.terminator) lines.push("    " + blk.terminator);
      }
      lines.push("}");
    }
    return lines.join("\n");
  }

  // ---------------------------------------------------------------------------
  // 5. WebAssembly Binary & WAT Compiler
  // ---------------------------------------------------------------------------
  var WASM_I32 = 0x7f;
  var WASM_I64 = 0x7e;
  var WASM_F64 = 0x7c;
  var WASM_VOID = 0x40;
  var textEncoder = new TextEncoder();

  function encodeU32(n) {
    var out = [];
    var v = n >>> 0;
    do {
      var b = v & 0x7f;
      v >>>= 7;
      if (v !== 0) b |= 0x80;
      out.push(b);
    } while (v !== 0);
    return out;
  }
  function encodeS64(v) {
    var out = [];
    var n = BigInt.asIntN(64, v);
    while (true) {
      var byte = Number(n & 0x7fn);
      n >>= 7n;
      var done = (n === 0n && (byte & 0x40) === 0) || (n === -1n && (byte & 0x40) !== 0);
      out.push(done ? byte : byte | 0x80);
      if (done) break;
    }
    return out;
  }
  function encodeS32(v) {
    return encodeS64(BigInt(Math.trunc(v)));
  }
  function encodeF64(v) {
    var buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, v, true);
    return Array.from(new Uint8Array(buf));
  }
  function encodeStr(s) {
    var b = Array.from(textEncoder.encode(s));
    return encodeU32(b.length).concat(b);
  }
  function encodeVec(items) {
    var out = encodeU32(items.length);
    for (var i = 0; i < items.length; i++) out = out.concat(items[i]);
    return out;
  }
  function encodeSection(id, payload) {
    return [id].concat(encodeU32(payload.length), payload);
  }
  function wtypeByte(t) {
    if (t === "f64") return WASM_F64;
    if (t === "i32" || t === "str") return WASM_I32;
    return WASM_I64;
  }
  function mapTypeAnn(ann) {
    if (!ann) return null;
    if (ann === "int" || ann === "namba_lilo") return "i64";
    if (ann === "float" || ann === "ratong") return "f64";
    if (ann === "bool" || ann === "adier_miriambo") return "i32";
    if (ann === "string" || ann === "wach") return "str";
    return null;
  }

  function compileToWasm(prog) {
    var warnings = [];
    var strings = [];
    var strMap = Object.create(null);
    var dataOffset = 0;
    var globals = [];
    var globalByName = Object.create(null);
    var funcs = [];
    var funcByName = Object.create(null);
    var importCount = 6;

    function pushBytes(arr, seq) {
      for (var i = 0; i < seq.length; i++) arr.push(seq[i]);
    }

    function internStr(s) {
      if (strMap["\0" + s]) return strMap["\0" + s];
      var b = Array.from(textEncoder.encode(s));
      var entry = { ptr: dataOffset, len: b.length, bytes: b };
      strings.push(entry);
      strMap["\0" + s] = entry;
      dataOffset += b.length;
      return entry;
    }

    function inferType(e, locals) {
      if (e.kind === "Num") return typeof e.value === "bigint" ? "i64" : "f64";
      if (e.kind === "Bool") return "i32";
      if (e.kind === "Str") return "str";
      if (e.kind === "Null") return "i64";
      if (e.kind === "Name") return (locals[e.name] && locals[e.name].type) || (globalByName[e.name] && globalByName[e.name].type) || "i64";
      if (e.kind === "Unary") return e.op === "not" ? "i32" : inferType(e.operand, locals);
      if (e.kind === "Binary") {
        if (["==", "!=", "<", ">", "<=", ">=", "and", "or"].indexOf(e.op) !== -1) return "i32";
        if (e.op === "/") return "f64";
        return inferType(e.left, locals) === "f64" || inferType(e.right, locals) === "f64" ? "f64" : "i64";
      }
      if (e.kind === "Call" && e.callee.kind === "Name") {
        return funcByName[e.callee.name] ? funcByName[e.callee.name].retType : "i64";
      }
      return "i64";
    }

    function coerceTo(bytes, from, to) {
      if (from === to) return;
      if (from === "i64" && to === "f64") bytes.push(0xb9);
      else if (from === "f64" && to === "i64") bytes.push(0xb0);
      else if (from === "i32" && to === "i64") bytes.push(0xac);
      else if (from === "i64" && to === "i32") bytes.push(0xa7);
    }

    function emitExpr(e, bytes, locals) {
      if (e.kind === "Num") {
        if (typeof e.value === "bigint") {
          bytes.push(0x42);
          pushBytes(bytes, encodeS64(e.value));
          return "i64";
        }
        bytes.push(0x44);
        pushBytes(bytes, encodeF64(e.value));
        return "f64";
      }
      if (e.kind === "Bool") {
        bytes.push(0x41);
        pushBytes(bytes, encodeS32(e.value ? 1 : 0));
        return "i32";
      }
      if (e.kind === "Null") {
        bytes.push(0x42, 0x00);
        return "i64";
      }
      if (e.kind === "Str") {
        var loc = internStr(e.value);
        bytes.push(0x41);
        pushBytes(bytes, encodeS32(loc.ptr));
        return "str";
      }
      if (e.kind === "Name") {
        if (locals[e.name]) {
          bytes.push(0x20);
          pushBytes(bytes, encodeU32(locals[e.name].idx));
          return locals[e.name].type;
        }
        if (globalByName[e.name]) {
          bytes.push(0x23);
          pushBytes(bytes, encodeU32(globalByName[e.name].idx));
          return globalByName[e.name].type;
        }
        warnings.push("WASM compiler: unknown variable '" + e.name + "', defaulting to 0");
        bytes.push(0x42, 0x00);
        return "i64";
      }
      if (e.kind === "Unary") {
        if (e.op === "not") {
          var t = emitExpr(e.operand, bytes, locals);
          coerceTo(bytes, t, "i32");
          bytes.push(0x45);
          return "i32";
        }
        var ut = emitExpr(e.operand, bytes, locals);
        if (ut === "f64") {
          bytes.push(0x9a);
          return "f64";
        }
        bytes.push(0x42);
        pushBytes(bytes, encodeS64(-1n));
        bytes.push(0x7e);
        return "i64";
      }
      if (e.kind === "Binary") {
        if (e.op === "and" || e.op === "or") {
          var lt = emitExpr(e.left, bytes, locals);
          coerceTo(bytes, lt, "i32");
          bytes.push(0x04, WASM_I32);
          if (e.op === "and") {
            var rt = emitExpr(e.right, bytes, locals);
            coerceTo(bytes, rt, "i32");
            bytes.push(0x05, 0x41, 0x00, 0x0b);
          } else {
            bytes.push(0x41, 0x01, 0x05);
            var rt2 = emitExpr(e.right, bytes, locals);
            coerceTo(bytes, rt2, "i32");
            bytes.push(0x0b);
          }
          return "i32";
        }
        if (["==", "!=", "<", ">", "<=", ">="].indexOf(e.op) !== -1) {
          var il = inferType(e.left, locals);
          var ir = inferType(e.right, locals);
          if (il === "f64" || ir === "f64") {
            coerceTo(bytes, emitExpr(e.left, bytes, locals), "f64");
            coerceTo(bytes, emitExpr(e.right, bytes, locals), "f64");
            bytes.push({ "==": 0x61, "!=": 0x62, "<": 0x63, ">": 0x64, "<=": 0x65, ">=": 0x66 }[e.op]);
            return "i32";
          }
          if (il === "i32" && ir === "i32") {
            emitExpr(e.left, bytes, locals);
            emitExpr(e.right, bytes, locals);
            bytes.push({ "==": 0x46, "!=": 0x47, "<": 0x48, ">": 0x4a, "<=": 0x4c, ">=": 0x4e }[e.op]);
            return "i32";
          }
          coerceTo(bytes, emitExpr(e.left, bytes, locals), "i64");
          coerceTo(bytes, emitExpr(e.right, bytes, locals), "i64");
          bytes.push({ "==": 0x51, "!=": 0x52, "<": 0x53, ">": 0x55, "<=": 0x57, ">=": 0x59 }[e.op]);
          return "i32";
        }
        if (e.op === "/") {
          coerceTo(bytes, emitExpr(e.left, bytes, locals), "f64");
          coerceTo(bytes, emitExpr(e.right, bytes, locals), "f64");
          bytes.push(0xa3);
          return "f64";
        }
        var bl = inferType(e.left, locals);
        var br = inferType(e.right, locals);
        if ((bl === "f64" || br === "f64") && (e.op === "+" || e.op === "-" || e.op === "*")) {
          coerceTo(bytes, emitExpr(e.left, bytes, locals), "f64");
          coerceTo(bytes, emitExpr(e.right, bytes, locals), "f64");
          bytes.push(e.op === "+" ? 0xa0 : e.op === "-" ? 0xa1 : 0xa2);
          return "f64";
        }
        coerceTo(bytes, emitExpr(e.left, bytes, locals), "i64");
        coerceTo(bytes, emitExpr(e.right, bytes, locals), "i64");
        bytes.push({ "+": 0x7c, "-": 0x7d, "*": 0x7e, "//": 0x7f, "%": 0x81 }[e.op] || 0x7c);
        return "i64";
      }
      if (e.kind === "Call" && e.callee.kind === "Name") {
        var fn = funcByName[e.callee.name];
        if (fn) {
          for (var i = 0; i < fn.params.length; i++) {
            if (i < e.args.length) {
              coerceTo(bytes, emitExpr(e.args[i], bytes, locals), fn.paramTypes[i]);
            } else {
              bytes.push(0x42, 0x00);
            }
          }
          bytes.push(0x10);
          pushBytes(bytes, encodeU32(fn.idx));
          return fn.retType;
        }
        if (e.callee.name === "duong_mar" && e.args.length === 1) {
          var at = emitExpr(e.args[0], bytes, locals);
          if (at === "f64") {
            bytes.push(0x99);
            return "f64";
          }
          coerceTo(bytes, at, "f64");
          bytes.push(0x99, 0xb0);
          return "i64";
        }
      }
      warnings.push("WASM compiler: unsupported expression '" + e.kind + "' at line " + e.line + ", emitted 0");
      bytes.push(0x42, 0x00);
      return "i64";
    }

    function emitStmt(s, bytes, locals, extra, inFn, depth, loops, retType) {
      if (s.kind === "FuncDef") return;
      if (s.kind === "Let") {
        var inf = mapTypeAnn(s.typeAnn) || inferType(s.value, locals);
        coerceTo(bytes, emitExpr(s.value, bytes, locals), inf);
        if (inFn) {
          var loc = locals[s.name];
          if (!loc) {
            loc = { idx: extra.n++, type: inf };
            extra.extraTypes.push(wtypeByte(inf));
            locals[s.name] = loc;
          }
          bytes.push(0x21);
          pushBytes(bytes, encodeU32(loc.idx));
        } else {
          var g = globalByName[s.name];
          if (!g) {
            g = { type: inf, idx: globals.length };
            globals.push({ name: s.name, type: inf, idx: g.idx });
            globalByName[s.name] = g;
          }
          bytes.push(0x24);
          pushBytes(bytes, encodeU32(g.idx));
        }
        return;
      }
      if (s.kind === "Assign") {
        if (locals[s.name]) {
          coerceTo(bytes, emitExpr(s.value, bytes, locals), locals[s.name].type);
          bytes.push(0x21);
          pushBytes(bytes, encodeU32(locals[s.name].idx));
          return;
        }
        if (globalByName[s.name]) {
          coerceTo(bytes, emitExpr(s.value, bytes, locals), globalByName[s.name].type);
          bytes.push(0x24);
          pushBytes(bytes, encodeU32(globalByName[s.name].idx));
          return;
        }
        warnings.push("WASM compiler: assignment to unknown '" + s.name + "' ignored");
        return;
      }
      if (s.kind === "Print") {
        for (var i = 0; i < s.args.length; i++) {
          if (i > 0) bytes.push(0x10, 0x04);
          var a = s.args[i];
          if (a.kind === "Str") {
            var st = internStr(a.value);
            bytes.push(0x41);
            pushBytes(bytes, encodeS32(st.ptr));
            bytes.push(0x41);
            pushBytes(bytes, encodeS32(st.len));
            bytes.push(0x10, 0x03);
          } else {
            var pt = emitExpr(a, bytes, locals);
            if (pt === "i64") bytes.push(0x10, 0x00);
            else if (pt === "f64") bytes.push(0x10, 0x01);
            else if (pt === "i32") bytes.push(0x10, 0x02);
            else bytes.push(0xac, 0x10, 0x00);
          }
        }
        bytes.push(0x10, 0x05);
        return;
      }
      if (s.kind === "ExprStmt") {
        emitExpr(s.expr, bytes, locals);
        bytes.push(0x1a);
        return;
      }
      if (s.kind === "SeqBlock") {
        for (var bi = 0; bi < s.body.length; bi++) emitStmt(s.body[bi], bytes, locals, extra, inFn, depth, loops, retType);
        return;
      }
      if (s.kind === "If") {
        coerceTo(bytes, emitExpr(s.cond, bytes, locals), "i32");
        bytes.push(0x04, WASM_VOID);
        depth.n++;
        for (var ti = 0; ti < s.then.length; ti++) emitStmt(s.then[ti], bytes, locals, extra, inFn, depth, loops, retType);
        if (s.orelse && s.orelse.length) {
          bytes.push(0x05);
          for (var ei = 0; ei < s.orelse.length; ei++) emitStmt(s.orelse[ei], bytes, locals, extra, inFn, depth, loops, retType);
        }
        depth.n--;
        bytes.push(0x0b);
        return;
      }
      if (s.kind === "While") {
        bytes.push(0x02, WASM_VOID);
        var bDepth = depth.n++;
        bytes.push(0x03, WASM_VOID);
        var cDepth = depth.n++;
        loops.push({ breakAbsDepth: bDepth, continueAbsDepth: cDepth });
        coerceTo(bytes, emitExpr(s.cond, bytes, locals), "i32");
        bytes.push(0x45, 0x0d, 0x01);
        for (var wi = 0; wi < s.body.length; wi++) emitStmt(s.body[wi], bytes, locals, extra, inFn, depth, loops, retType);
        bytes.push(0x0c, 0x00);
        loops.pop();
        depth.n -= 2;
        bytes.push(0x0b, 0x0b);
        return;
      }
      if (s.kind === "Repeat") {
        var cntIdx = extra.n++;
        extra.extraTypes.push(WASM_I64);
        coerceTo(bytes, emitExpr(s.count, bytes, locals), "i64");
        bytes.push(0x21);
        pushBytes(bytes, encodeU32(cntIdx));
        bytes.push(0x02, WASM_VOID);
        var rb = depth.n++;
        bytes.push(0x03, WASM_VOID);
        var rc = depth.n++;
        loops.push({ breakAbsDepth: rb, continueAbsDepth: rc });
        bytes.push(0x20);
        pushBytes(bytes, encodeU32(cntIdx));
        bytes.push(0x42, 0x00, 0x57, 0x0d, 0x01); // i64.le_s -> br_if outer break
        bytes.push(0x20);
        pushBytes(bytes, encodeU32(cntIdx));
        bytes.push(0x42, 0x01, 0x7d, 0x21);
        pushBytes(bytes, encodeU32(cntIdx));
        for (var ri = 0; ri < s.body.length; ri++) emitStmt(s.body[ri], bytes, locals, extra, inFn, depth, loops, retType);
        bytes.push(0x0c, 0x00);
        loops.pop();
        depth.n -= 2;
        bytes.push(0x0b, 0x0b);
        return;
      }
      if (
        s.kind === "For" &&
        s.iterable.kind === "Call" &&
        s.iterable.callee.kind === "Name" &&
        (s.iterable.callee.name === "tong" || s.iterable.callee.name === "range") &&
        s.iterable.args.length === 1
      ) {
        var limIdx = extra.n++;
        extra.extraTypes.push(WASM_I64);
        coerceTo(bytes, emitExpr(s.iterable.args[0], bytes, locals), "i64");
        bytes.push(0x21);
        pushBytes(bytes, encodeU32(limIdx));

        var varIsLocal = inFn;
        var varLoc = null;
        var varGlob = null;
        if (inFn) {
          varLoc = locals[s.var];
          if (!varLoc) {
            varLoc = { idx: extra.n++, type: "i64" };
            extra.extraTypes.push(WASM_I64);
            locals[s.var] = varLoc;
          }
          bytes.push(0x42, 0x00, 0x21);
          pushBytes(bytes, encodeU32(varLoc.idx));
        } else {
          varGlob = globalByName[s.var];
          if (!varGlob) {
            varGlob = { type: "i64", idx: globals.length };
            globals.push({ name: s.var, type: "i64", idx: varGlob.idx });
            globalByName[s.var] = varGlob;
          }
          bytes.push(0x42, 0x00, 0x24);
          pushBytes(bytes, encodeU32(varGlob.idx));
        }

        bytes.push(0x02, WASM_VOID);
        var fb = depth.n++;
        bytes.push(0x03, WASM_VOID);
        var fc = depth.n++;
        loops.push({ breakAbsDepth: fb, continueAbsDepth: fc });

        // cond: var < limit
        bytes.push(varIsLocal ? 0x20 : 0x23);
        pushBytes(bytes, encodeU32(varIsLocal ? varLoc.idx : varGlob.idx));
        bytes.push(0x20);
        pushBytes(bytes, encodeU32(limIdx));
        bytes.push(0x59, 0x0d, 0x01); // i64.ge_s -> br_if outer break

        for (var fi = 0; fi < s.body.length; fi++) emitStmt(s.body[fi], bytes, locals, extra, inFn, depth, loops, retType);

        // step: var = var + 1
        bytes.push(varIsLocal ? 0x20 : 0x23);
        pushBytes(bytes, encodeU32(varIsLocal ? varLoc.idx : varGlob.idx));
        bytes.push(0x42, 0x01, 0x7c);
        bytes.push(varIsLocal ? 0x21 : 0x24);
        pushBytes(bytes, encodeU32(varIsLocal ? varLoc.idx : varGlob.idx));

        bytes.push(0x0c, 0x00);
        loops.pop();
        depth.n -= 2;
        bytes.push(0x0b, 0x0b);
        return;
      }
      if (s.kind === "Break") {
        var lp = loops[loops.length - 1];
        if (lp) {
          bytes.push(0x0c);
          pushBytes(bytes, encodeU32(depth.n - lp.breakAbsDepth - 1));
        }
        return;
      }
      if (s.kind === "Continue") {
        var lpc = loops[loops.length - 1];
        if (lpc) {
          bytes.push(0x0c);
          pushBytes(bytes, encodeU32(depth.n - lpc.continueAbsDepth - 1));
        }
        return;
      }
      if (s.kind === "Return") {
        if (retType !== "void") {
          if (s.value) coerceTo(bytes, emitExpr(s.value, bytes, locals), retType);
          else bytes.push(0x42, 0x00);
        }
        bytes.push(0x0f);
        return;
      }
      warnings.push("WASM compiler: statement '" + s.kind + "' at line " + s.line + " is not compiled natively");
    }

    var nextFuncIdx = importCount;
    for (var i = 0; i < prog.body.length; i++) {
      var st = prog.body[i];
      if (st.kind === "FuncDef") {
        var pTypes = st.params.map(function (_, idx) {
          return mapTypeAnn(st.paramTypes && st.paramTypes[idx]) || "i64";
        });
        var rType = mapTypeAnn(st.returnType) || "i64";
        var sig = { idx: nextFuncIdx++, name: st.name, params: st.params, paramTypes: pTypes, retType: rType, def: st };
        funcs.push(sig);
        funcByName[st.name] = sig;
      }
    }
    var mainIdx = nextFuncIdx++;

    var funcBodies = [];
    for (var fi = 0; fi < funcs.length; fi++) {
      var f = funcs[fi];
      var fLocals = Object.create(null);
      for (var pi = 0; pi < f.def.params.length; pi++) {
        fLocals[f.def.params[pi]] = { idx: pi, type: f.paramTypes[pi] };
      }
      var fExtra = { n: f.def.params.length, extraTypes: [] };
      var fCode = [];
      var fDepth = { n: 0 };
      for (var bi = 0; bi < f.def.body.length; bi++) {
        emitStmt(f.def.body[bi], fCode, fLocals, fExtra, true, fDepth, [], f.retType);
      }
      if (f.retType === "f64") {
        fCode.push(0x44);
        pushBytes(fCode, encodeF64(0));
      } else if (f.retType === "i32") fCode.push(0x41, 0x00);
      else fCode.push(0x42, 0x00);
      fCode.push(0x0b);
      funcBodies.push({ locals: fExtra.extraTypes, code: fCode });
    }

    var mainCode = [];
    var mainLocals = Object.create(null);
    var mainExtra = { n: 0, extraTypes: [] };
    var mainDepth = { n: 0 };
    for (var mi = 0; mi < prog.body.length; mi++) {
      emitStmt(prog.body[mi], mainCode, mainLocals, mainExtra, false, mainDepth, [], "void");
    }
    mainCode.push(0x0b);
    funcBodies.push({ locals: mainExtra.extraTypes, code: mainCode });

    var typeEntries = [
      [0x60, 0x01, WASM_I64, 0x00],
      [0x60, 0x01, WASM_F64, 0x00],
      [0x60, 0x01, WASM_I32, 0x00],
      [0x60, 0x02, WASM_I32, WASM_I32, 0x00],
      [0x60, 0x00, 0x00],
    ];
    var userFuncTypes = [];
    for (var fi = 0; fi < funcs.length; fi++) {
      var ti = typeEntries.length;
      var pb = funcs[fi].paramTypes.map(wtypeByte);
      typeEntries.push([0x60].concat(encodeU32(pb.length), pb, [0x01, wtypeByte(funcs[fi].retType)]));
      userFuncTypes.push(ti);
    }
    userFuncTypes.push(4);

    var importEntries = [
      encodeStr("env").concat(encodeStr("print_i64"), [0x00, 0x00]),
      encodeStr("env").concat(encodeStr("print_f64"), [0x00, 0x01]),
      encodeStr("env").concat(encodeStr("print_bool"), [0x00, 0x02]),
      encodeStr("env").concat(encodeStr("print_str"), [0x00, 0x03]),
      encodeStr("env").concat(encodeStr("print_space"), [0x00, 0x04]),
      encodeStr("env").concat(encodeStr("print_nl"), [0x00, 0x04]),
    ];

    var globalEntries = globals.map(function (g) {
      var init =
        g.type === "f64"
          ? [0x44].concat(encodeF64(0), [0x0b])
          : g.type === "i32" || g.type === "str"
            ? [0x41, 0x00, 0x0b]
            : [0x42, 0x00, 0x0b];
      return [wtypeByte(g.type), 0x01].concat(init);
    });

    var exportEntries = [
      encodeStr("memory").concat([0x02, 0x00]),
      encodeStr("main").concat([0x00], encodeU32(mainIdx)),
    ];
    for (var fi = 0; fi < funcs.length; fi++) {
      exportEntries.push(encodeStr(funcs[fi].name).concat([0x00], encodeU32(funcs[fi].idx)));
    }

    var codeEntries = funcBodies.map(function (fb) {
      var locVec = encodeVec(fb.locals.map(function (t) { return [0x01, t]; }));
      var body = locVec.concat(fb.code);
      return encodeU32(body.length).concat(body);
    });

    var dataEntries = strings.map(function (st) {
      return [0x00, 0x41].concat(encodeS32(st.ptr), [0x0b], encodeU32(st.bytes.length), st.bytes);
    });

    var raw = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00].concat(
      encodeSection(1, encodeVec(typeEntries)),
      encodeSection(2, encodeVec(importEntries)),
      encodeSection(3, encodeVec(userFuncTypes.map(encodeU32))),
      encodeSection(5, encodeVec([[0x00, 0x01]])),
      globalEntries.length ? encodeSection(6, encodeVec(globalEntries)) : [],
      encodeSection(7, encodeVec(exportEntries)),
      encodeSection(10, encodeVec(codeEntries)),
      dataEntries.length ? encodeSection(11, encodeVec(dataEntries)) : [],
    );

    var wat = [
      "(module",
      '  (import "env" "print_i64" (func $print_i64 (param i64)))',
      '  (import "env" "print_f64" (func $print_f64 (param f64)))',
      '  (import "env" "print_bool" (func $print_bool (param i32)))',
      '  (import "env" "print_str" (func $print_str (param i32 i32)))',
      '  (import "env" "print_space" (func $print_space))',
      '  (import "env" "print_nl" (func $print_nl))',
      '  (memory (export "memory") 1)',
    ]
      .concat(
        globals.map(function (g) {
          var wt = g.type === "str" ? "i32" : g.type;
          return "  (global $" + g.name + " (mut " + wt + ") (" + wt + ".const 0))";
        }),
        funcs.map(function (f) {
          var ps = f.params.map(function (p, i) {
            return "(param $" + p + " " + (f.paramTypes[i] === "str" ? "i32" : f.paramTypes[i]) + ")";
          }).join(" ");
          return '  (func $' + f.name + ' (export "' + f.name + '") ' + ps + " (result " + (f.retType === "str" ? "i32" : f.retType) + "))";
        }),
        ['  (func $main (export "main") ;; ' + mainCode.length + " wasm bytes)", ")"],
      )
      .join("\n");

    return { bytes: new Uint8Array(raw), text: wat, warnings: warnings };
  }

  // ---------------------------------------------------------------------------
  // 6. Browser C99 & LLVM IR Generators
  // ---------------------------------------------------------------------------
  function compileToC(prog) {
    var warnings = [];
    var fnLines = [];
    var mainLines = [];
    var env = Object.create(null);
    var tmpId = 0;

    function mapCType(ann) {
      if (ann === "int" || ann === "namba_lilo") return "int64_t";
      if (ann === "float" || ann === "ratong") return "double";
      if (ann === "bool" || ann === "adier_miriambo") return "bool";
      if (ann === "string" || ann === "wach") return "const char*";
      return null;
    }
    function infer(e, loc) {
      if (e.kind === "Num") return typeof e.value === "bigint" ? "int64_t" : "double";
      if (e.kind === "Bool") return "bool";
      if (e.kind === "Str") return "const char*";
      if (e.kind === "Name") return loc[e.name] || env[e.name] || "int64_t";
      if (e.kind === "Unary") return e.op === "not" ? "bool" : infer(e.operand, loc);
      if (e.kind === "Binary") {
        if (["==", "!=", "<", ">", "<=", ">=", "and", "or"].indexOf(e.op) !== -1) return "bool";
        if (e.op === "/") return "double";
        return infer(e.left, loc) === "double" || infer(e.right, loc) === "double" ? "double" : "int64_t";
      }
      return "int64_t";
    }
    function cExpr(e, loc) {
      if (e.kind === "Num") return typeof e.value === "bigint" ? String(e.value) + "LL" : String(e.value);
      if (e.kind === "Bool") return e.value ? "true" : "false";
      if (e.kind === "Null") return "0";
      if (e.kind === "Str") return JSON.stringify(e.value);
      if (e.kind === "Name") return e.name;
      if (e.kind === "Unary") return e.op === "not" ? "(!" + cExpr(e.operand, loc) + ")" : "(-" + cExpr(e.operand, loc) + ")";
      if (e.kind === "Binary") {
        var l = cExpr(e.left, loc);
        var r = cExpr(e.right, loc);
        if (e.op === "and") return "(" + l + " && " + r + ")";
        if (e.op === "or") return "(" + l + " || " + r + ")";
        if (e.op === "//") return "((int64_t)" + l + " / (int64_t)" + r + ")";
        if (e.op === "/") return "((double)" + l + " / (double)" + r + ")";
        return "(" + l + " " + e.op + " " + r + ")";
      }
      if (e.kind === "Call" && e.callee.kind === "Name") {
        return e.callee.name + "(" + e.args.map(function (a) { return cExpr(a, loc); }).join(", ") + ")";
      }
      warnings.push("C compiler: unsupported expression '" + e.kind + "' at line " + e.line);
      return "0";
    }
    function cStmts(stmts, out, ind, loc) {
      for (var i = 0; i < stmts.length; i++) {
        var s = stmts[i];
        if (s.kind === "FuncDef") continue;
        if (s.kind === "Let") {
          var ct = mapCType(s.typeAnn) || infer(s.value, loc);
          loc[s.name] = ct;
          out.push(ind + (s.const ? "const " : "") + ct + " " + s.name + " = " + cExpr(s.value, loc) + ";");
        } else if (s.kind === "Assign") {
          out.push(ind + s.name + " = " + cExpr(s.value, loc) + ";");
        } else if (s.kind === "Print") {
          for (var j = 0; j < s.args.length; j++) {
            var a = s.args[j];
            var t = infer(a, loc);
            var sp = j > 0 ? " " : "";
            if (t === "const char*") out.push(ind + 'printf("' + sp + '%s", ' + cExpr(a, loc) + ");");
            else if (t === "double") out.push(ind + 'printf("' + sp + '%g", (double)' + cExpr(a, loc) + ");");
            else if (t === "bool") out.push(ind + 'printf("' + sp + '%s", (' + cExpr(a, loc) + ') ? "adier" : "miriambo");');
            else out.push(ind + 'printf("' + sp + '%lld", (long long)' + cExpr(a, loc) + ");");
          }
          out.push(ind + 'printf("\\n");');
        } else if (s.kind === "SeqBlock") {
          out.push(ind + "{");
          cStmts(s.body, out, ind + "    ", Object.assign({}, loc));
          out.push(ind + "}");
        } else if (s.kind === "If") {
          out.push(ind + "if (" + cExpr(s.cond, loc) + ") {");
          cStmts(s.then, out, ind + "    ", Object.assign({}, loc));
          if (s.orelse) {
            out.push(ind + "} else {");
            cStmts(s.orelse, out, ind + "    ", Object.assign({}, loc));
          }
          out.push(ind + "}");
        } else if (s.kind === "While") {
          out.push(ind + "while (" + cExpr(s.cond, loc) + ") {");
          cStmts(s.body, out, ind + "    ", Object.assign({}, loc));
          out.push(ind + "}");
        } else if (s.kind === "Repeat") {
          var v = "_abuya_r_" + tmpId++;
          out.push(ind + "for (int64_t " + v + " = 0; " + v + " < " + cExpr(s.count, loc) + "; " + v + "++) {");
          cStmts(s.body, out, ind + "    ", Object.assign({}, loc));
          out.push(ind + "}");
        } else if (
          s.kind === "For" &&
          s.iterable.kind === "Call" &&
          s.iterable.callee.kind === "Name" &&
          (s.iterable.callee.name === "tong" || s.iterable.callee.name === "range") &&
          s.iterable.args.length === 1
        ) {
          var nloc = Object.assign({}, loc);
          nloc[s.var] = "int64_t";
          out.push(ind + "for (int64_t " + s.var + " = 0; " + s.var + " < " + cExpr(s.iterable.args[0], loc) + "; " + s.var + "++) {");
          cStmts(s.body, out, ind + "    ", nloc);
          out.push(ind + "}");
        } else if (s.kind === "Break") out.push(ind + "break;");
        else if (s.kind === "Continue") out.push(ind + "continue;");
        else if (s.kind === "Return") out.push(ind + "return " + (s.value ? cExpr(s.value, loc) : "0") + ";");
        else if (s.kind === "ExprStmt") out.push(ind + cExpr(s.expr, loc) + ";");
        else warnings.push("C compiler: unsupported statement '" + s.kind + "' at line " + s.line);
      }
    }

    for (var i = 0; i < prog.body.length; i++) {
      var st = prog.body[i];
      if (st.kind === "FuncDef") {
        var rt = mapCType(st.returnType) || "int64_t";
        var fl = Object.create(null);
        var ps = st.params.map(function (p, idx) {
          var pt = mapCType(st.paramTypes && st.paramTypes[idx]) || "int64_t";
          fl[p] = pt;
          return pt + " " + p;
        });
        fnLines.push(rt + " " + st.name + "(" + ps.join(", ") + ") {");
        cStmts(st.body, fnLines, "    ", fl);
        fnLines.push("    return 0;\n}");
      }
    }
    cStmts(prog.body, mainLines, "    ", env);

    var code = [
      "/* Generated by Abuya Browser C99 Compiler */",
      "#include <stdio.h>",
      "#include <stdint.h>",
      "#include <stdbool.h>",
      "",
    ]
      .concat(fnLines, ["", "int main(void) {"], mainLines, ["    return 0;", "}", ""])
      .join("\n");

    return { code: code, warnings: warnings };
  }

  function llvmEscapeBytes(bytes) {
    var out = "";
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if (b === 0x22) out += "\\22";
      else if (b === 0x5c) out += "\\5C";
      else if (b >= 32 && b <= 126) out += String.fromCharCode(b);
      else out += "\\" + b.toString(16).toUpperCase().padStart(2, "0");
    }
    return out;
  }

  function llvmSafeIdent(name) {
    return String(name).replace(/[^A-Za-z0-9_$.]/g, "_");
  }

  function compileToLLVM(prog) {
    var warnings = [];
    var strDecls = [
      '@.fmt_i64 = private unnamed_addr constant [5 x i8] c"%lld\\00"',
      '@.fmt_str = private unnamed_addr constant [3 x i8] c"%s\\00"',
      '@.str_true = private unnamed_addr constant [6 x i8] c"adier\\00"',
      '@.str_false = private unnamed_addr constant [9 x i8] c"miriambo\\00"',
    ];
    var strIdx = 0;
    var irFuncs = [];

    function isBoolExpr(e, boolVars) {
      if (e.kind === "Bool") return true;
      if (e.kind === "Name") return Boolean(boolVars[e.name]);
      if (e.kind === "Unary" && e.op === "not") return true;
      return e.kind === "Binary" && ["==", "!=", "<", ">", "<=", ">=", "and", "or"].indexOf(e.op) !== -1;
    }

    function emitFn(name, params, body, isMain) {
      var allocas = [];
      var lines = [];
      var reg = 0;
      var lbl = 0;
      var terminated = false;
      var vars = Object.create(null);
      var boolVars = Object.create(null);
      function nextReg() { return "%t" + reg++; }
      function nextLbl(p) { return p + "." + lbl++; }
      function startBlk(l) { lines.push(l + ":"); terminated = false; }
      function ensureVar(vn) {
        if (!vars[vn]) {
          vars[vn] = "%ptr_" + llvmSafeIdent(vn) + "_" + reg++;
          allocas.push("  " + vars[vn] + " = alloca i64");
        }
        return vars[vn];
      }
      for (var pi = 0; pi < params.length; pi++) {
        var sp = llvmSafeIdent(params[pi]);
        var ptr = "%ptr_" + sp;
        allocas.push("  " + ptr + " = alloca i64");
        allocas.push("  store i64 %arg_" + sp + ", i64* " + ptr);
        vars[params[pi]] = ptr;
      }

      function evalIR(e) {
        if (e.kind === "Num") return String(typeof e.value === "bigint" ? e.value : Math.trunc(e.value));
        if (e.kind === "Bool") return e.value ? "1" : "0";
        if (e.kind === "Null") return "0";
        if (e.kind === "Name") {
          if (!vars[e.name]) {
            warnings.push("LLVM IR: undefined variable '" + e.name + "'");
            return "0";
          }
          var r = nextReg();
          lines.push("  " + r + " = load i64, i64* " + vars[e.name]);
          return r;
        }
        if (e.kind === "Unary") {
          var v = evalIR(e.operand);
          var r = nextReg();
          if (e.op === "not") {
            var c = nextReg();
            lines.push("  " + c + " = icmp eq i64 " + v + ", 0");
            lines.push("  " + r + " = zext i1 " + c + " to i64");
          } else lines.push("  " + r + " = sub i64 0, " + v);
          return r;
        }
        if (e.kind === "Binary") {
          if (e.op === "and" || e.op === "or") {
            var resPtr = "%logic_" + reg++;
            allocas.push("  " + resPtr + " = alloca i64");
            var l = evalIR(e.left);
            var lb = nextReg();
            lines.push("  " + lb + " = icmp ne i64 " + l + ", 0");
            var lRhs = nextLbl(e.op + ".rhs");
            var lShort = nextLbl(e.op + ".short");
            var lDone = nextLbl(e.op + ".done");
            lines.push("  br i1 " + lb + ", label %" + (e.op === "and" ? lRhs : lShort) + ", label %" + (e.op === "and" ? lShort : lRhs));
            startBlk(lRhs);
            var rv = evalIR(e.right);
            var rb = nextReg();
            var re = nextReg();
            lines.push("  " + rb + " = icmp ne i64 " + rv + ", 0");
            lines.push("  " + re + " = zext i1 " + rb + " to i64");
            lines.push("  store i64 " + re + ", i64* " + resPtr);
            lines.push("  br label %" + lDone);
            startBlk(lShort);
            lines.push("  store i64 " + (e.op === "and" ? "0" : "1") + ", i64* " + resPtr);
            lines.push("  br label %" + lDone);
            startBlk(lDone);
            var out = nextReg();
            lines.push("  " + out + " = load i64, i64* " + resPtr);
            return out;
          }
          var l = evalIR(e.left);
          var r = evalIR(e.right);
          var out = nextReg();
          var arith = { "+": "add", "-": "sub", "*": "mul", "//": "sdiv", "/": "sdiv", "%": "srem" };
          if (arith[e.op]) {
            lines.push("  " + out + " = " + arith[e.op] + " i64 " + l + ", " + r);
            return out;
          }
          var cmp = { "==": "eq", "!=": "ne", "<": "slt", ">": "sgt", "<=": "sle", ">=": "sge" };
          if (cmp[e.op]) {
            var b = nextReg();
            lines.push("  " + b + " = icmp " + cmp[e.op] + " i64 " + l + ", " + r);
            lines.push("  " + out + " = zext i1 " + b + " to i64");
            return out;
          }
        }
        if (e.kind === "Call" && e.callee.kind === "Name") {
          var args = e.args.map(function (a) { return "i64 " + evalIR(a); });
          var out = nextReg();
          lines.push("  " + out + " = call i64 @" + llvmSafeIdent(e.callee.name) + "(" + args.join(", ") + ")");
          return out;
        }
        warnings.push("LLVM IR: expression '" + e.kind + "' at line " + e.line + " fell back to 0");
        return "0";
      }

      function emitPrintBool(vReg) {
        var b = nextReg();
        var lT = nextLbl("bool.true");
        var lF = nextLbl("bool.false");
        var lD = nextLbl("bool.done");
        lines.push("  " + b + " = icmp ne i64 " + vReg + ", 0");
        lines.push("  br i1 " + b + ", label %" + lT + ", label %" + lF);
        startBlk(lT);
        var pf1 = nextReg(); var ps1 = nextReg();
        lines.push("  " + pf1 + " = getelementptr [3 x i8], [3 x i8]* @.fmt_str, i32 0, i32 0");
        lines.push("  " + ps1 + " = getelementptr [6 x i8], [6 x i8]* @.str_true, i32 0, i32 0");
        lines.push("  call i32 (i8*, ...) @printf(i8* " + pf1 + ", i8* " + ps1 + ")");
        lines.push("  br label %" + lD);
        startBlk(lF);
        var pf2 = nextReg(); var ps2 = nextReg();
        lines.push("  " + pf2 + " = getelementptr [3 x i8], [3 x i8]* @.fmt_str, i32 0, i32 0");
        lines.push("  " + ps2 + " = getelementptr [9 x i8], [9 x i8]* @.str_false, i32 0, i32 0");
        lines.push("  call i32 (i8*, ...) @printf(i8* " + pf2 + ", i8* " + ps2 + ")");
        lines.push("  br label %" + lD);
        startBlk(lD);
      }

      function stmtsIR(stmts, bLbl, cLbl) {
        for (var i = 0; i < stmts.length; i++) {
          var s = stmts[i];
          if (s.kind === "FuncDef") continue;
          if (terminated) break;
          if (s.kind === "Let" || s.kind === "Assign") {
            var val = evalIR(s.value);
            var ptr = s.kind === "Let" ? ensureVar(s.name) : vars[s.name];
            if (isBoolExpr(s.value, boolVars)) boolVars[s.name] = true;
            else delete boolVars[s.name];
            if (ptr) lines.push("  store i64 " + val + ", i64* " + ptr);
          } else if (s.kind === "ExprStmt") {
            evalIR(s.expr);
          } else if (s.kind === "SeqBlock") {
            stmtsIR(s.body, bLbl, cLbl);
          } else if (s.kind === "Print") {
            for (var ai = 0; ai < s.args.length; ai++) {
              if (ai > 0) lines.push("  call i32 @putchar(i32 32)");
              var a = s.args[ai];
              if (a.kind === "Str") {
                var sn = "@.str." + strIdx++;
                var bytes = textEncoder.encode(a.value);
                strDecls.push(sn + " = private unnamed_addr constant [" + (bytes.length + 1) + ' x i8] c"' + llvmEscapeBytes(bytes) + '\\00"');
                var p1 = nextReg(); var p2 = nextReg();
                lines.push("  " + p1 + " = getelementptr [3 x i8], [3 x i8]* @.fmt_str, i32 0, i32 0");
                lines.push("  " + p2 + " = getelementptr [" + (bytes.length + 1) + " x i8], [" + (bytes.length + 1) + " x i8]* " + sn + ", i32 0, i32 0");
                lines.push("  call i32 (i8*, ...) @printf(i8* " + p1 + ", i8* " + p2 + ")");
              } else if (isBoolExpr(a, boolVars)) {
                emitPrintBool(evalIR(a));
              } else {
                var pv = evalIR(a);
                var pp = nextReg();
                lines.push("  " + pp + " = getelementptr [5 x i8], [5 x i8]* @.fmt_i64, i32 0, i32 0");
                lines.push("  call i32 (i8*, ...) @printf(i8* " + pp + ", i64 " + pv + ")");
              }
            }
            lines.push("  call i32 @putchar(i32 10)");
          } else if (s.kind === "If") {
            var cv = evalIR(s.cond);
            var cb = nextReg();
            var lT = nextLbl("if.then");
            var lE = s.orelse ? nextLbl("if.else") : "";
            var lD = nextLbl("if.end");
            lines.push("  " + cb + " = icmp ne i64 " + cv + ", 0");
            lines.push("  br i1 " + cb + ", label %" + lT + ", label %" + (s.orelse ? lE : lD));
            startBlk(lT);
            stmtsIR(s.then, bLbl, cLbl);
            var tTerm = terminated;
            if (!tTerm) lines.push("  br label %" + lD);
            var eTerm = false;
            if (s.orelse) {
              startBlk(lE);
              stmtsIR(s.orelse, bLbl, cLbl);
              eTerm = terminated;
              if (!eTerm) lines.push("  br label %" + lD);
            }
            if (s.orelse && tTerm && eTerm) terminated = true;
            else startBlk(lD);
          } else if (s.kind === "While") {
            var lC = nextLbl("while.cond"); var lB = nextLbl("while.body"); var lX = nextLbl("while.end");
            lines.push("  br label %" + lC);
            startBlk(lC);
            var wc = evalIR(s.cond); var wb = nextReg();
            lines.push("  " + wb + " = icmp ne i64 " + wc + ", 0");
            lines.push("  br i1 " + wb + ", label %" + lB + ", label %" + lX);
            startBlk(lB);
            stmtsIR(s.body, lX, lC);
            if (!terminated) lines.push("  br label %" + lC);
            startBlk(lX);
          } else if (s.kind === "Repeat") {
            var cPtr = "%rep_" + reg++;
            allocas.push("  " + cPtr + " = alloca i64");
            lines.push("  store i64 " + evalIR(s.count) + ", i64* " + cPtr);
            var rC = nextLbl("rep.cond"); var rB = nextLbl("rep.body"); var rS = nextLbl("rep.step"); var rX = nextLbl("rep.end");
            lines.push("  br label %" + rC);
            startBlk(rC);
            var curC = nextReg(); var cmpR = nextReg();
            lines.push("  " + curC + " = load i64, i64* " + cPtr);
            lines.push("  " + cmpR + " = icmp sgt i64 " + curC + ", 0");
            lines.push("  br i1 " + cmpR + ", label %" + rB + ", label %" + rX);
            startBlk(rB);
            stmtsIR(s.body, rX, rS);
            if (!terminated) lines.push("  br label %" + rS);
            startBlk(rS);
            var c2 = nextReg(); var cN = nextReg();
            lines.push("  " + c2 + " = load i64, i64* " + cPtr);
            lines.push("  " + cN + " = sub i64 " + c2 + ", 1");
            lines.push("  store i64 " + cN + ", i64* " + cPtr);
            lines.push("  br label %" + rC);
            startBlk(rX);
          } else if (
            s.kind === "For" &&
            s.iterable.kind === "Call" &&
            s.iterable.callee.kind === "Name" &&
            (s.iterable.callee.name === "tong" || s.iterable.callee.name === "range") &&
            s.iterable.args.length === 1
          ) {
            var lim = evalIR(s.iterable.args[0]);
            var idxPtr = ensureVar(s.var);
            var limPtr = "%lim_" + reg++;
            allocas.push("  " + limPtr + " = alloca i64");
            lines.push("  store i64 0, i64* " + idxPtr);
            lines.push("  store i64 " + lim + ", i64* " + limPtr);
            var fC = nextLbl("for.cond"); var fB = nextLbl("for.body"); var fS = nextLbl("for.step"); var fX = nextLbl("for.end");
            lines.push("  br label %" + fC);
            startBlk(fC);
            var iv = nextReg(); var lv = nextReg(); var fb = nextReg();
            lines.push("  " + iv + " = load i64, i64* " + idxPtr);
            lines.push("  " + lv + " = load i64, i64* " + limPtr);
            lines.push("  " + fb + " = icmp slt i64 " + iv + ", " + lv);
            lines.push("  br i1 " + fb + ", label %" + fB + ", label %" + fX);
            startBlk(fB);
            stmtsIR(s.body, fX, fS);
            if (!terminated) lines.push("  br label %" + fS);
            startBlk(fS);
            var iv2 = nextReg(); var nxt = nextReg();
            lines.push("  " + iv2 + " = load i64, i64* " + idxPtr);
            lines.push("  " + nxt + " = add i64 " + iv2 + ", 1");
            lines.push("  store i64 " + nxt + ", i64* " + idxPtr);
            lines.push("  br label %" + fC);
            startBlk(fX);
          } else if (s.kind === "Break" && bLbl) {
            lines.push("  br label %" + bLbl);
            terminated = true;
          } else if (s.kind === "Continue" && cLbl) {
            lines.push("  br label %" + cLbl);
            terminated = true;
          } else if (s.kind === "Return") {
            var rv = s.value ? evalIR(s.value) : "0";
            lines.push("  ret " + (isMain ? "i32 0" : "i64 " + rv));
            terminated = true;
          } else {
            warnings.push("LLVM IR: statement '" + s.kind + "' at line " + s.line + " is outside the numeric/control subset");
          }
        }
      }

      stmtsIR(body);
      if (!terminated) lines.push(isMain ? "  ret i32 0" : "  ret i64 0");
      var hdr = isMain
        ? "define i32 @main() {"
        : "define i64 @" + llvmSafeIdent(name) + "(" + params.map(function (p) { return "i64 %arg_" + llvmSafeIdent(p); }).join(", ") + ") {";
      irFuncs.push([hdr, "entry:"].concat(allocas, lines, ["}"]).join("\n"));
    }

    for (var i = 0; i < prog.body.length; i++) {
      var st = prog.body[i];
      if (st.kind === "FuncDef") emitFn(st.name, st.params, st.body, false);
    }
    emitFn("main", [], prog.body, true);

    var ir = ["; ModuleID = 'abuya_browser_module'", "declare i32 @printf(i8*, ...)", "declare i32 @putchar(i32)"]
      .concat(strDecls, [""], irFuncs, [""])
      .join("\n");
    return { ir: ir, warnings: warnings };
  }

  // ---------------------------------------------------------------------------
  // 7. Public Browser Compiler & WASM Runner API
  // ---------------------------------------------------------------------------
  function compile(source, options) {
    var target = (options && options.target) || "wasm";
    try {
      var tokens = tokenize(source);
      var prog = parse(tokens);
      var sem = analyze(prog);
      var diagnostics = sem.warnings
        .map(function (w) { return w.toDiagnostic("warning"); })
        .concat(sem.errors.map(function (e) { return e.toDiagnostic("error"); }));
      if (sem.errors.length > 0) {
        return {
          ok: false,
          target: target,
          source: "browser",
          diagnostics: diagnostics,
          warnings: sem.warnings.map(function (w) { return w.msg; }),
          stderr: sem.errors.map(function (e) { return e.render(source, "main.abu"); }).join("\n"),
        };
      }
      var ssa = lowerToSSA(prog);
      var ssaText = formatSSAGraph(ssa);
      if (target === "ssa") {
        return {
          ok: true,
          target: "ssa",
          source: "browser",
          ssa: ssa,
          ssaText: ssaText,
          text: ssaText,
          biTonal: sem.biTonalProfiles,
          warnings: sem.warnings.map(function (w) { return w.msg; }),
          diagnostics: diagnostics,
        };
      }
      if (target === "c") {
        var cOut = compileToC(prog);
        return {
          ok: true,
          target: "c",
          source: "browser",
          code: cOut.code,
          text: cOut.code,
          ssa: ssa,
          biTonal: sem.biTonalProfiles,
          warnings: sem.warnings.map(function (w) { return w.msg; }).concat(cOut.warnings),
          diagnostics: diagnostics,
        };
      }
      if (target === "llvm") {
        var lOut = compileToLLVM(prog);
        return {
          ok: true,
          target: "llvm",
          source: "browser",
          ir: lOut.ir,
          text: lOut.ir,
          ssa: ssa,
          biTonal: sem.biTonalProfiles,
          warnings: sem.warnings.map(function (w) { return w.msg; }).concat(lOut.warnings),
          diagnostics: diagnostics,
        };
      }
      var wOut = compileToWasm(prog);
      return {
        ok: true,
        target: "wasm",
        source: "browser",
        bytes: wOut.bytes,
        text: wOut.text,
        ssa: ssa,
        ssaText: ssaText,
        biTonal: sem.biTonalProfiles,
        warnings: sem.warnings.map(function (w) { return w.msg; }).concat(wOut.warnings),
        diagnostics: diagnostics,
      };
    } catch (ex) {
      if (ex instanceof CompileError) {
        return {
          ok: false,
          target: target,
          source: "browser",
          diagnostics: [ex.toDiagnostic("error")],
          stderr: ex.render(source, "main.abu"),
        };
      }
      return {
        ok: false,
        target: target,
        source: "browser",
        diagnostics: [],
        error: ex && ex.message ? ex.message : String(ex),
      };
    }
  }

  async function runWasmBytes(bytes) {
    var lines = [];
    var cur = "";
    var mem = null;
    var dec = new TextDecoder("utf-8");
    var res = await WebAssembly.instantiate(bytes, {
      env: {
        print_i64: function (v) { cur += String(v); },
        print_f64: function (v) { cur += Number.isInteger(v) ? v + ".0" : String(v); },
        print_bool: function (v) { cur += v ? "adier" : "miriambo"; },
        print_str: function (ptr, len) {
          if (mem) cur += dec.decode(new Uint8Array(mem.buffer, ptr, len));
        },
        print_space: function () { cur += " "; },
        print_nl: function () { lines.push(cur); cur = ""; },
      },
    });
    mem = res.instance.exports.memory || null;
    if (typeof res.instance.exports.main === "function") res.instance.exports.main();
    if (cur.length > 0) lines.push(cur);
    return { stdout: lines.join("\n") + (lines.length ? "\n" : ""), exports: res.instance.exports };
  }

  async function compileAndRunWasm(source) {
    var comp = compile(source, { target: "wasm" });
    if (!comp.ok) return comp;
    var exec = await runWasmBytes(comp.bytes);
    comp.stdout = exec.stdout;
    return comp;
  }

  return {
    version: "0.2.0-browser",
    setVocabulary: setVocabulary,
    tokenize: tokenize,
    parse: parse,
    analyzeBiTonal: analyzeBiTonal,
    analyze: analyze,
    lowerToSSA: lowerToSSA,
    formatSSAGraph: formatSSAGraph,
    compileToWasm: compileToWasm,
    compileToC: compileToC,
    compileToLLVM: compileToLLVM,
    compile: compile,
    runWasmBytes: runWasmBytes,
    compileAndRunWasm: compileAndRunWasm,
  };
});
