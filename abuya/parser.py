from . import ast_nodes as A
from .errors import AbuyaError

def describe(t):
    if t.type == "EOF": return "end of file"
    if t.type == "NL": return "end of line"
    if t.type in ("INDENT", "DEDENT"): return "indentation change"
    if t.type == "KW": return f"keyword '{t.value}' (concept)"
    return repr(t.value)

class Parser:
    def __init__(self, toks):
        self.toks, self.i = toks, 0

    def peek(self, k=0): return self.toks[min(self.i + k, len(self.toks) - 1)]
    def advance(self):
        t = self.peek(); self.i += 1; return t
    def is_op(self, v, k=0):
        t = self.peek(k); return t.type == "OP" and t.value == v
    def is_kw(self, c, k=0):
        t = self.peek(k); return t.type == "KW" and t.value == c
    def err(self, msg, t=None):
        t = t or self.peek(); return AbuyaError("syntax", msg, t.line, t.col)
    def expect_op(self, v, ctx=""):
        if not self.is_op(v):
            raise self.err(f"expected '{v}'{ctx}, found {describe(self.peek())}")
        return self.advance()
    def expect(self, typ, msg):
        if self.peek().type != typ:
            raise self.err(f"{msg}, found {describe(self.peek())}")
        return self.advance()

    def program(self):
        body = []
        while self.peek().type != "EOF":
            body.append(self.statement())
        return A.Program(body, line=1, col=1)

    def block(self, what):
        self.expect_op(":", f" after {what}")
        self.expect("NL", "expected end of line after ':'")
        self.expect("INDENT", "expected an indented block")
        stmts = []
        while self.peek().type not in ("DEDENT", "EOF"):
            stmts.append(self.statement())
        self.expect("DEDENT", "expected end of block")
        return stmts

    def statement(self):
        t = self.peek()
        pos = dict(line=t.line, col=t.col)
        if t.type == "INDENT":
            raise self.err("unexpected indentation")
        if t.type == "KW":
            c = t.value
            if c in ("let", "const"):
                self.advance()
                name = self.expect("ID", "expected a name").value
                self.expect_op("=", " in declaration")
                node = A.Let(name, self.expr(), c == "const", **pos)
                self.expect("NL", "expected end of line"); return node
            if c == "print":
                self.advance(); args = [self.expr()]
                while self.is_op(","):
                    self.advance(); args.append(self.expr())
                self.expect("NL", "expected end of line"); return A.Print(args, **pos)
            if c == "if": return self.if_stmt()
            if c == "while":
                self.advance(); cond = self.expr()
                return A.While(cond, self.block("loop condition"), **pos)
            if c == "for":
                self.advance(); var = self.expect("ID", "expected loop variable name").value
                if not self.is_kw("in"):
                    raise self.err(f"expected the 'in' keyword after loop variable, found {describe(self.peek())}")
                self.advance(); it = self.expr()
                return A.For(var, it, self.block("for header"), **pos)
            if c == "repeat":
                self.advance(); n = self.expr()
                if not self.is_kw("times"):
                    raise self.err(f"expected the 'times' keyword after repeat count, found {describe(self.peek())}")
                self.advance()
                return A.Repeat(n, self.block("repeat header"), **pos)
            if c == "func":
                self.advance(); name = self.expect("ID", "expected function name").value
                self.expect_op("(", " after function name"); params, defaults = [], []
                while not self.is_op(")"):
                    if params: self.expect_op(",", " between parameters")
                    pt = self.expect("ID", "expected parameter name"); params.append(pt.value)
                    if self.is_op("="):
                        self.advance(); defaults.append(self.expr())
                    elif any(x is not None for x in defaults):
                        raise self.err("non-default parameter follows a default parameter", pt)
                    else: defaults.append(None)
                self.expect_op(")", " after parameters")
                return A.FuncDef(name, params, self.block("function header"), defaults, **pos)
            if c == "try":
                self.advance(); body = self.block("'try'"); var = handler = final = None
                if self.is_kw("catch"):
                    self.advance(); var = self.expect("ID", "expected error variable name").value
                    handler = self.block("catch header")
                if self.is_kw("finally"):
                    self.advance(); final = self.block("'finally'")
                if handler is None and final is None:
                    raise self.err("expected the 'catch' or 'finally' keyword after the try block")
                return A.Try(body, var, handler, final, **pos)
            if c == "class":
                self.advance(); name = self.expect("ID", "expected class name").value; base = None
                ifaces = []
                if self.is_op("("):
                    self.advance(); names = []
                    while not self.is_op(")"):
                        if names: self.expect_op(",", " between base names")
                        bt = self.expect("ID", "expected base class or interface name"); names.append(A.Name(bt.value, line=bt.line, col=bt.col))
                    self.advance()
                    if names: base, ifaces = names[0], names[1:]
                self.expect_op(":", " after class header"); self.expect("NL", "expected end of line after ':'")
                self.expect("INDENT", "expected an indented class body"); methods = []
                while self.peek().type not in ("DEDENT", "EOF"):
                    t0 = self.peek(); st = self.statement()
                    if not isinstance(st, A.FuncDef):
                        raise self.err("only methods (function definitions) are allowed in a class body", t0)
                    methods.append(st)
                self.expect("DEDENT", "expected end of class body")
                return A.ClassDef(name, base, methods, ifaces, **pos)
            if c == "interface":
                self.advance(); name = self.expect("ID", "expected interface name").value
                self.expect_op(":", " after interface header"); self.expect("NL", "expected end of line after ':'")
                self.expect("INDENT", "expected an indented interface body"); methods = []
                while self.peek().type not in ("DEDENT", "EOF"):
                    if not self.is_kw("func"): raise self.err("only method signatures (func name(params)) are allowed in an interface")
                    self.advance(); mn = self.expect("ID", "expected method name").value
                    self.expect_op("(", " after method name"); ps = []
                    while not self.is_op(")"):
                        if ps: self.expect_op(",", " between parameters")
                        ps.append(self.expect("ID", "expected parameter name").value)
                    self.advance(); self.expect("NL", "expected end of line after method signature"); methods.append((mn, len(ps)))
                self.expect("DEDENT", "expected end of interface body")
                return A.InterfaceDef(name, methods, **pos)
            if c == "match":
                self.advance(); subj = self.expr(); self.expect_op(":", " after match subject")
                self.expect("NL", "expected end of line after ':'"); self.expect("INDENT", "expected an indented block")
                cases = []
                while self.is_kw("case"):
                    self.advance(); pat = self.pattern(); cases.append((pat, self.block("case pattern")))
                if not cases: raise self.err("expected at least one 'case' in match")
                self.expect("DEDENT", "expected 'case' or end of match block")
                return A.Match(subj, cases, **pos)
            if c == "throw":
                self.advance(); v = self.expr(); self.expect("NL", "expected end of line"); return A.Throw(v, **pos)
            if c == "import":
                self.advance(); path = self.expect("STR", "expected a module path string").value
                if not self.is_kw("as"): raise self.err("expected the 'as' keyword after module path")
                self.advance(); alias = self.expect("ID", "expected a module alias").value
                self.expect("NL", "expected end of line"); return A.Import(path, alias, **pos)
            if c == "return":
                self.advance(); v = None
                if self.peek().type != "NL": v = self.expr()
                self.expect("NL", "expected end of line"); return A.Return(v, **pos)
            if c in ("break", "continue"):
                self.advance(); self.expect("NL", "expected end of line")
                return (A.Break if c == "break" else A.Continue)(**pos)
            if c == "else":
                raise self.err("'else' keyword without a matching 'if'")
        if t.type == "ID" and self.is_op("=", 1):
            self.advance(); self.advance()
            node = A.Assign(t.value, self.expr(), **pos)
            self.expect("NL", "expected end of line"); return node
        e = self.expr()
        if self.is_op("=") and isinstance(e, A.Index):
            self.advance(); node = A.IndexAssign(e.target, e.index, self.expr(), **pos)
        elif self.is_op("=") and isinstance(e, A.Member):
            self.advance(); node = A.MemberAssign(e.target, e.name, self.expr(), **pos)
        else:
            node = A.ExprStmt(e, **pos)
        self.expect("NL", "expected end of line"); return node

    def if_stmt(self):
        t = self.advance()
        cond = self.expr()
        then = self.block("condition")
        orelse = None
        if self.is_kw("else"):
            self.advance()
            orelse = [self.if_stmt()] if self.is_kw("if") else self.block("else")
        return A.If(cond, then, orelse, line=t.line, col=t.col)

    def pattern(self):
        alts = [self.pattern1()]
        while self.is_kw("or"):
            self.advance(); alts.append(self.pattern1())
        return alts[0] if len(alts) == 1 else A.POr(alts, line=alts[0].line, col=alts[0].col)
    def pattern1(self):
        t = self.peek(); pos = dict(line=t.line, col=t.col)
        if t.type in ("NUM", "STR"): self.advance(); return A.PLit(t.value, **pos)
        if self.is_op("-") and self.peek(1).type == "NUM":
            self.advance(); return A.PLit(-self.advance().value, **pos)
        if t.type == "KW" and t.value in ("true", "false"): self.advance(); return A.PLit(t.value == "true", **pos)
        if t.type == "KW" and t.value == "null": self.advance(); return A.PLit(None, **pos)
        if t.type == "ID": self.advance(); return A.PBind(None if t.value == "_" else t.value, **pos)
        if self.is_op("["):
            self.advance(); items = []
            while not self.is_op("]"):
                if items: self.expect_op(",", " between patterns")
                items.append(self.pattern())
            self.advance(); return A.PSeq("list", items, **pos)
        if self.is_op("("):
            self.advance(); items = []; comma = False
            while not self.is_op(")"):
                if items: self.expect_op(",", " between patterns")
                items.append(self.pattern())
                if self.is_op(","): comma = True
            self.advance()
            if len(items) == 1 and not comma: return items[0]
            return A.PSeq("tuple", items, **pos)
        raise self.err(f"expected a pattern, found {describe(t)}")

    # expressions: or < and < not < comparison < + - < * / // % < unary - < call
    def expr(self): return self.or_()
    def or_(self):
        l = self.and_()
        while self.is_kw("or"):
            t = self.advance(); l = A.Binary("or", l, self.and_(), line=t.line, col=t.col)
        return l
    def and_(self):
        l = self.not_()
        while self.is_kw("and"):
            t = self.advance(); l = A.Binary("and", l, self.not_(), line=t.line, col=t.col)
        return l
    def not_(self):
        if self.is_kw("not"):
            t = self.advance(); return A.Unary("not", self.not_(), line=t.line, col=t.col)
        return self.cmp()
    def cmp(self):
        l = self.arith()
        t = self.peek()
        if t.type == "OP" and t.value in ("==", "!=", "<", ">", "<=", ">="):
            self.advance(); l = A.Binary(t.value, l, self.arith(), line=t.line, col=t.col)
            n = self.peek()
            if n.type == "OP" and n.value in ("==", "!=", "<", ">", "<=", ">="):
                raise self.err("comparison chaining is not supported; combine comparisons with the logical 'and'", n)
        return l
    def arith(self):
        l = self.term()
        while self.peek().type == "OP" and self.peek().value in ("+", "-"):
            t = self.advance(); l = A.Binary(t.value, l, self.term(), line=t.line, col=t.col)
        return l
    def term(self):
        l = self.unary()
        while self.peek().type == "OP" and self.peek().value in ("*", "/", "//", "%"):
            t = self.advance(); l = A.Binary(t.value, l, self.unary(), line=t.line, col=t.col)
        return l
    def unary(self):
        if self.is_op("-"):
            t = self.advance(); return A.Unary("-", self.unary(), line=t.line, col=t.col)
        return self.call()
    def call(self):
        e = self.primary()
        while self.is_op("(") or self.is_op("[") or self.is_op("."):
            if self.is_op("."):
                t = self.advance(); nm = self.expect("ID", "expected a member name after '.'").value
                e = A.Member(e, nm, line=t.line, col=t.col); continue
            if self.is_op("["):
                t = self.advance(); ix = self.expr(); self.expect_op("]", " to close '['")
                e = A.Index(e, ix, line=t.line, col=t.col); continue
            t = self.advance(); args = []
            if not self.is_op(")"):
                args.append(self.expr())
                while self.is_op(","):
                    self.advance(); args.append(self.expr())
            self.expect_op(")", " after arguments")
            e = A.Call(e, args, line=t.line, col=t.col)
        return e
    def primary(self):
        t = self.peek(); pos = dict(line=t.line, col=t.col)
        if t.type == "NUM": self.advance(); return A.Num(t.value, **pos)
        if t.type == "STR": self.advance(); return A.Str(t.value, **pos)
        if t.type == "ID": self.advance(); return A.Name(t.value, **pos)
        if t.type == "KW" and t.value in ("true", "false"):
            self.advance(); return A.Bool(t.value == "true", **pos)
        if t.type == "KW" and t.value == "null": self.advance(); return A.Null(**pos)
        if self.is_op("{"):
            self.advance(); pairs = []
            if self.is_op("}"): self.advance(); return A.MapLit([], **pos)
            first = self.expr()
            if not self.is_op(":"):  # set literal
                items = [first]
                while self.is_op(","):
                    self.advance()
                    if self.is_op("}"): break
                    items.append(self.expr())
                self.expect_op("}", " to close set"); return A.SetLit(items, **pos)
            self.advance(); pairs.append((first, self.expr()))
            while self.is_op(","):
                self.advance()
                if self.is_op("}"): break
                k = self.expr(); self.expect_op(":", " after map key"); pairs.append((k, self.expr()))
            self.expect_op("}", " to close map"); return A.MapLit(pairs, **pos)
        if self.is_op("["):
            self.advance(); items = []
            if not self.is_op("]"):
                items.append(self.expr())
                while self.is_op(","):
                    self.advance(); items.append(self.expr())
            self.expect_op("]", " to close list"); return A.ListLit(items, **pos)
        if self.is_op("("):
            self.advance()
            if self.is_op(")"): self.advance(); return A.TupleLit([], **pos)
            e = self.expr()
            if self.is_op(","):
                items = [e]
                while self.is_op(","):
                    self.advance()
                    if self.is_op(")"): break
                    items.append(self.expr())
                self.expect_op(")", " to close tuple"); return A.TupleLit(items, **pos)
            self.expect_op(")", " to close '('"); return e
        raise self.err(f"expected an expression, found {describe(t)}")

def parse(tokens): return Parser(tokens).program()
