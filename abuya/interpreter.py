import queue, sys, threading, time
from types import SimpleNamespace
from pathlib import Path
from . import ast_nodes as A
from .errors import AbuyaError
from .lexer import load_builtins

I64_MIN, I64_MAX = -2**63, 2**63 - 1
MAX_DEPTH = 400
sys.setrecursionlimit(20000)

class BreakSig(Exception): pass
class ContinueSig(Exception): pass
class ThrowSig(Exception):
    def __init__(self, v, node): self.v, self.node = v, node
class Module:
    def __init__(self, name, env): self.name, self.env = name, env
class ReturnSig(Exception):
    def __init__(self, v): self.v = v

class Env:
    def __init__(self, parent=None): self.vars, self.parent = {}, parent
    def find(self, name):
        e = self
        while e:
            if name in e.vars: return e
            e = e.parent
        return None

class Function:
    def __init__(self, d, env): self.d, self.env = d, env

def valid_key(k):
    if isinstance(k, bool): return False
    if isinstance(k, (int, str)): return True
    return isinstance(k, tuple) and all(valid_key(x) for x in k)

class CSet:
    """Insertion-ordered set of valid keys."""
    def __init__(self, items=()): self.d = dict.fromkeys(items)
    def __iter__(self): return iter(self.d)
    def __len__(self): return len(self.d)
    def __contains__(self, x): return x in self.d
    def __eq__(self, o): return isinstance(o, CSet) and set(self.d) == set(o.d)
    __hash__ = None

class ClassObj:
    def __init__(self, name, base, methods): self.name, self.base, self.methods = name, base, methods
    ifaces = ()
    def all_ifaces(self):
        out, c = [], self
        while c: out += list(c.ifaces); c = c.base
        return out
    def find(self, n):
        c = self
        while c:
            if n in c.methods: return c.methods[n]
            c = c.base
        return None
class Instance:
    def __init__(self, cls): self.cls, self.fields = cls, {}
class BoundMethod:
    def __init__(self, inst, fn): self.inst, self.fn = inst, fn

class InterfaceObj:
    def __init__(self, name, methods): self.name, self.methods = name, methods
class Task:
    def __init__(self): self.thread, self.result, self.error = None, None, None
class Chan:
    def __init__(self, maxsize=0): self.q, self.closed = queue.Queue(maxsize), False

class Builtin:
    def __init__(self, name, arity, fn): self.name, self.arity, self.fn = name, arity, fn

def tname(v):
    if isinstance(v, list): return "list"
    if isinstance(v, dict): return "map"
    if isinstance(v, tuple): return "tuple"
    if isinstance(v, CSet): return "set"
    if isinstance(v, Instance): return "object"
    if isinstance(v, ClassObj): return "class"
    if isinstance(v, BoundMethod): return "function"
    if isinstance(v, InterfaceObj): return "interface"
    if isinstance(v, Task): return "task"
    if isinstance(v, Chan): return "channel"
    if isinstance(v, Module): return "module"
    if v is None: return "null"
    if isinstance(v, bool): return "bool"
    if isinstance(v, int): return "int"
    if isinstance(v, float): return "float"
    if isinstance(v, str): return "string"
    return "function"

def show(v):
    if v is None: return "onge"
    if v is True: return "adier"
    if v is False: return "miriambo"
    if isinstance(v, Function): return f"<tich {v.d.name}>"
    if isinstance(v, Builtin): return f"<builtin {v.name}>"
    if isinstance(v, Module): return f"<module {v.name}>"
    if isinstance(v, Instance): return f"<object {v.cls.name}>"
    if isinstance(v, InterfaceObj): return f"<interface {v.name}>"
    if isinstance(v, Task): return "<task>"
    if isinstance(v, Chan): return "<channel>"
    if isinstance(v, ClassObj): return f"<class {v.name}>"
    if isinstance(v, BoundMethod): return f"<method {v.fn.d.name}>"
    if isinstance(v, tuple): return "(" + ", ".join(inner(x) for x in v) + ("," if len(v) == 1 else "") + ")"
    if isinstance(v, CSet): return "{" + ", ".join(inner(x) for x in v) + "}" if len(v) else "set()"
    if isinstance(v, dict): return "{" + ", ".join((repr(k) if isinstance(k, str) else show(k)) + ": " + (repr(x) if isinstance(x, str) else show(x)) for k, x in v.items()) + "}"
    if isinstance(v, list): return "[" + ", ".join(repr(x) if isinstance(x, str) else show(x) for x in v) + "]"
    return str(v)

def inner(x): return repr(x) if isinstance(x, str) else show(x)

def isnum(v): return isinstance(v, (int, float)) and not isinstance(v, bool)

class Interpreter:
    def __init__(self, out=None):
        self.out = out or (lambda s: sys.stdout.write(s + "\n"))
        self.builtin_env = Env(); self.globals = Env(self.builtin_env); self.depth = 0
        self.base_dir = Path.cwd(); self.module_cache = {}; self.loading = []; self.trace = None; self.stack = []; self.permissions = set()
        impl = {"len": (lambda a: len(a[0]) if isinstance(a[0], (list, str, dict, tuple, CSet)) else self.bad("len", a[0])),
                "push": self.push, "set": self.mkset,
                "spawn": self.b_spawn, "join": self.b_join, "chan": self.b_chan, "send": self.b_send, "recv": self.b_recv, "close": self.b_close,
                "implements": (lambda a: isinstance(a[0], Instance) and isinstance(a[1], InterfaceObj) and a[1] in a[0].cls.all_ifaces()),
                "keys": (lambda a: list(a[0].keys()) if isinstance(a[0], dict) else self.bad("keys", a[0])),
                "has": (lambda a: (a[1] in a[0]) if isinstance(a[0], (dict, CSet)) and valid_key(a[1]) else self.bad("has", a[0])),
                "range": (lambda a: list(range(a[0])) if isinstance(a[0], int) and not isinstance(a[0], bool) else self.bad("range", a[0]))}
        for concept, (term, arity) in load_builtins().items():
            fn = impl.get(concept, lambda a, c=concept: f"<{c}>")
            self.builtin_env.vars[term] = (Builtin(term, arity, fn), True)

    def push(self, a):
        if isinstance(a[0], list): a[0].append(a[1]); return None
        if isinstance(a[0], CSet):
            if not valid_key(a[1]): raise AbuyaError("runtime", "set element must be int, string or tuple of those", 0, 0)
            a[0].d[a[1]] = None; return None
        return self.bad("push", a[0])
    def mkset(self, a):
        items = list(a[0]) if a and isinstance(a[0], (list, tuple, str, CSet)) else ([] if not a else self.bad("set", a[0]))
        if not all(valid_key(x) for x in items): raise AbuyaError("runtime", "set element must be int, string or tuple of those", 0, 0)
        return CSet(items)

    def fork(self):
        c = Interpreter(self.out); c.builtin_env, c.globals = self.builtin_env, self.globals
        c.base_dir, c.module_cache, c.permissions = self.base_dir, self.module_cache, self.permissions
        return c
    def b_spawn(self, a):
        fn, args, task, child = a[0], a[1:], Task(), self.fork()
        if not isinstance(fn, (Function, BoundMethod, Builtin)): raise AbuyaError("runtime", f"cannot spawn a value of type {tname(fn)}", 0, 0)
        def run():
            try: task.result = child.call_value(fn, args, SimpleNamespace(line=0, col=0))
            except ThrowSig as t: task.error = show(t.v)
            except AbuyaError as e: task.error = e.msg
            except RecursionError: task.error = "stack overflow"
        task.thread = threading.Thread(target=run, daemon=True); task.thread.start(); return task
    def b_join(self, a):
        t = a[0]
        if not isinstance(t, Task): self.bad("join", t)
        t.thread.join(30)
        if t.thread.is_alive(): raise AbuyaError("runtime", "join timed out (task still running)", 0, 0)
        if t.error is not None: raise AbuyaError("runtime", f"task failed: {t.error}", 0, 0)
        return t.result
    def b_chan(self, a):
        n = a[0] if a else 0
        if not isinstance(n, int) or isinstance(n, bool) or n < 0: raise AbuyaError("runtime", "channel capacity must be a non-negative int", 0, 0)
        return Chan(n)
    def b_send(self, a):
        if not isinstance(a[0], Chan): self.bad("send", a[0])
        if a[0].closed: raise AbuyaError("runtime", "send on a closed channel", 0, 0)
        try: a[0].q.put(a[1], timeout=10)
        except queue.Full: raise AbuyaError("runtime", "send timed out (possible deadlock)", 0, 0)
    def b_recv(self, a):
        ch = a[0]
        if not isinstance(ch, Chan): self.bad("recv", ch)
        end = time.time() + 10
        while True:
            try: return ch.q.get(timeout=0.05)
            except queue.Empty:
                if ch.closed: return None
                if time.time() > end: raise AbuyaError("runtime", "recv timed out (possible deadlock)", 0, 0)
    def b_close(self, a):
        if not isinstance(a[0], Chan): self.bad("close", a[0])
        a[0].closed = True

    def bad(self, name, v): raise AbuyaError("runtime", f"'{name}' does not accept {tname(v)}", 0, 0)

    def err(self, n, msg): return AbuyaError("runtime", msg, n.line, n.col)

    def run(self, program, echo=False):
        try: self._run(program, echo)
        except ThrowSig as t:
            raise AbuyaError("runtime", f"uncaught error: {show(t.v)}", t.node.line, t.node.col)

    def _run(self, program, echo=False):
        self.hoist(program.body, self.globals)
        for s in program.body:
            if echo and isinstance(s, A.ExprStmt):
                v = self.eval(s.expr, self.globals)
                if v is not None: self.out(show(v))
            else:
                self.exec(s, self.globals)

    def hoist(self, stmts, env):
        for s in stmts:
            if isinstance(s, A.FuncDef): env.vars[s.name] = (Function(s, env), False)

    def block(self, stmts, env):
        env = Env(env); self.hoist(stmts, env)
        for s in stmts: self.exec(s, env)

    def exec(self, s, env):
        if self.trace is not None: self.trace(self, s, env)
        if isinstance(s, A.Let): env.vars[s.name] = (self.eval(s.value, env), s.const)
        elif isinstance(s, A.Assign):
            v = self.eval(s.value, env); e = env.find(s.name)
            if e is None: raise self.err(s, f"undefined name '{s.name}'")
            if e.vars[s.name][1]: raise self.err(s, f"cannot assign to constant '{s.name}'")
            e.vars[s.name] = (v, False)
        elif isinstance(s, A.Print): self.out(" ".join(show(self.eval(a, env)) for a in s.args))
        elif isinstance(s, A.If):
            if self.cond(s.cond, env): self.block(s.then, env)
            elif s.orelse is not None: self.block(s.orelse, env)
        elif isinstance(s, A.While):
            while self.cond(s.cond, env):
                try: self.block(s.body, env)
                except BreakSig: break
                except ContinueSig: continue
        elif isinstance(s, A.Repeat):
            n = self.eval(s.count, env)
            if not isinstance(n, int) or isinstance(n, bool):
                raise self.err(s, f"repeat count must be an int, got {tname(n)}")
            for _ in range(max(n, 0)):
                try: self.block(s.body, env)
                except BreakSig: break
                except ContinueSig: continue
        elif isinstance(s, A.For):
            it = self.eval(s.iterable, env)
            if not isinstance(it, (list, str, dict, tuple, CSet)): raise self.err(s, f"cannot iterate over {tname(it)}")
            for item in list(it):
                local = Env(env); local.vars[s.var] = (item, False)
                try: self.block(s.body, local)
                except BreakSig: break
                except ContinueSig: continue
        elif isinstance(s, A.IndexAssign):
            t = self.eval(s.target, env); i = self.index(s, t, self.eval(s.index, env), True)
            t[i] = self.eval(s.value, env)
        elif isinstance(s, A.Throw): raise ThrowSig(self.eval(s.value, env), s)
        elif isinstance(s, A.Try): self.exec_try(s, env)
        elif isinstance(s, A.MemberAssign):
            t = self.eval(s.target, env)
            if not isinstance(t, Instance): raise self.err(s, f"cannot set member of {tname(t)}")
            t.fields[s.name] = self.eval(s.value, env)
        elif isinstance(s, A.InterfaceDef): env.vars[s.name] = (InterfaceObj(s.name, dict(s.methods)), True)
        elif isinstance(s, A.ClassDef):
            base, ifs = None, []
            for b in ([s.base] if s.base is not None else []) + s.ifaces:
                v = self.eval(b, env)
                if isinstance(v, InterfaceObj): ifs.append(v)
                elif isinstance(v, ClassObj):
                    if base is not None: raise self.err(s, "a class can have only one base class")
                    base = v
                else: raise self.err(s, f"'{b.name}' is not a class or interface")
            cls = ClassObj(s.name, base, {m.name: Function(m, env) for m in s.methods}); cls.ifaces = ifs
            for i in ifs:
                for mn, n in i.methods.items():
                    f = cls.find(mn)
                    if f is None or len(f.d.params) != n:
                        raise self.err(s, f"class '{s.name}' does not implement '{mn}' ({n} parameter(s)) required by interface '{i.name}'")
            env.vars[s.name] = (cls, True)
        elif isinstance(s, A.Match):
            v = self.eval(s.subject, env)
            for pat, body in s.cases:
                b = {}
                if self.match_pat(pat, v, b):
                    local = Env(env)
                    for k, x in b.items(): local.vars[k] = (x, False)
                    self.block(body, local); break
        elif isinstance(s, A.Import): self.do_import(s, env)
        elif isinstance(s, A.FuncDef): pass
        elif isinstance(s, A.Return): raise ReturnSig(self.eval(s.value, env) if s.value else None)
        elif isinstance(s, A.Break): raise BreakSig()
        elif isinstance(s, A.Continue): raise ContinueSig()
        elif isinstance(s, A.ExprStmt): self.eval(s.expr, env)

    def index(self, n, t, i, assign=False):
        if isinstance(t, dict):
            if not valid_key(i): raise self.err(n, f"map key must be int, string or tuple of those, got {tname(i)}")
            if not assign and i not in t: raise self.err(n, f"key {i!r} not found")
            return i
        if not isinstance(t, (list, str, tuple)): raise self.err(n, f"cannot index {tname(t)}")
        if isinstance(t, (str, tuple)) and assign: raise self.err(n, "strings and tuples are immutable")
        if not isinstance(i, int) or isinstance(i, bool): raise self.err(n, f"index must be int, got {tname(i)}")
        if not 0 <= i < len(t): raise self.err(n, f"index {i} out of bounds (length {len(t)})")
        return i

    def exec_try(self, s, env):
        try:
            try: self.block(s.body, env)
            except (ThrowSig, AbuyaError) as ex:
                if s.handler is None: raise
                if isinstance(ex, AbuyaError):
                    if ex.kind != "runtime": raise
                    val = ex.msg
                else: val = ex.v
                local = Env(env); local.vars[s.var] = (val, False)
                self.block(s.handler, local)
        finally:
            if s.final is not None: self.block(s.final, env)

    def values_equal(self, l, r):
        return (isinstance(l, bool) == isinstance(r, bool)) and not isinstance(l, (Function, Builtin)) and l == r

    def match_pat(self, p, v, binds):
        if isinstance(p, A.PLit): return self.values_equal(p.value, v)
        if isinstance(p, A.PBind):
            if p.name: binds[p.name] = v
            return True
        if isinstance(p, A.PSeq):
            want = list if p.kind == "list" else tuple
            return isinstance(v, want) and len(v) == len(p.items) and all(self.match_pat(i, x, binds) for i, x in zip(p.items, v))
        return any(self.match_pat(a, v, binds) for a in p.alts)

    def do_import(self, s, env):
        if s.path.startswith("@"):
            from .stdlib import make_module
            mod = make_module(s.path[1:], self)
            if mod is None: raise self.err(s, f"unknown standard module '{s.path}'")
            env.vars[s.alias] = (mod, True); return
        if "/" not in s.path and "\\" not in s.path and not s.path.endswith(".abu"):
            from .pkg import resolve_package
            try: p = resolve_package(s.path, self.base_dir)
            except AbuyaError as pe: raise self.err(s, pe.msg)
        else: p = (self.base_dir / s.path).resolve()
        key = str(p)
        if key in self.loading: raise self.err(s, f"circular import of '{s.path}'")
        if key not in self.module_cache:
            from .lexer import tokenize; from .parser import parse; from .semantic import Analyzer
            try: src = p.read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError) as ex: raise self.err(s, f"cannot read module '{s.path}': {ex}")
            try:
                prog = parse(tokenize(src)); an = Analyzer(); an.analyze(prog)
                if an.errors: raise an.errors[0]
                sub = Interpreter(self.out); sub.base_dir = p.parent
                sub.module_cache = self.module_cache; sub.loading = self.loading
                self.loading.append(key)
                try: sub.run(prog)
                finally: self.loading.pop()
            except AbuyaError as ce:
                raise self.err(s, f"in module '{s.path}' line {ce.line}: {ce.msg}")
            self.module_cache[key] = Module(s.alias, sub.globals)
        env.vars[s.alias] = (self.module_cache[key], True)

    def cond(self, e, env):
        v = self.eval(e, env)
        if not isinstance(v, bool): raise self.err(e, f"condition must be bool, got {tname(v)}")
        return v

    def chk(self, n, v):
        if isinstance(v, int) and not isinstance(v, bool) and not (I64_MIN <= v <= I64_MAX):
            raise self.err(n, "integer overflow (64-bit signed)")
        return v

    def eval(self, e, env):
        if isinstance(e, (A.Num, A.Str, A.Bool)): return e.value
        if isinstance(e, A.Null): return None
        if isinstance(e, A.Name):
            f = env.find(e.name)
            if f is None: raise self.err(e, f"undefined name '{e.name}'")
            return f.vars[e.name][0]
        if isinstance(e, A.Unary):
            v = self.eval(e.operand, env)
            if e.op == "not":
                if not isinstance(v, bool): raise self.err(e, f"'ok' needs a bool, got {tname(v)}")
                return not v
            if not isnum(v): raise self.err(e, f"cannot negate {tname(v)}")
            return self.chk(e, -v)
        if isinstance(e, A.MapLit):
            m = {}
            for k, v in e.pairs:
                kk = self.eval(k, env)
                if not valid_key(kk): raise self.err(k, f"map key must be int, string or tuple of those, got {tname(kk)}")
                m[kk] = self.eval(v, env)
            return m
        if isinstance(e, A.Member):
            t = self.eval(e.target, env)
            if isinstance(t, Instance):
                if e.name in t.fields: return t.fields[e.name]
                m = t.cls.find(e.name)
                if m is None: raise self.err(e, f"object of class '{t.cls.name}' has no member '{e.name}'")
                return BoundMethod(t, m)
            if isinstance(t, ClassObj):
                m = t.find(e.name)
                if m is None: raise self.err(e, f"class '{t.name}' has no member '{e.name}'")
                return m
            if not isinstance(t, Module): raise self.err(e, f"cannot access member of {tname(t)}")
            if e.name not in t.env.vars: raise self.err(e, f"module '{t.name}' has no member '{e.name}'")
            return t.env.vars[e.name][0]
        if isinstance(e, A.TupleLit): return tuple(self.eval(i, env) for i in e.items)
        if isinstance(e, A.SetLit):
            items = [self.eval(i, env) for i in e.items]
            for it, n in zip(items, e.items):
                if not valid_key(it): raise self.err(n, "set element must be int, string or tuple of those")
            return CSet(items)
        if isinstance(e, A.ListLit): return [self.eval(i, env) for i in e.items]
        if isinstance(e, A.Index):
            t = self.eval(e.target, env); return t[self.index(e, t, self.eval(e.index, env))]
        if isinstance(e, A.Binary): return self.binary(e, env)
        if isinstance(e, A.Call): return self.call(e, env)
        raise self.err(e, "unknown expression")

    def call(self, e, env):
        f = self.eval(e.callee, env)
        args = [self.eval(a, env) for a in e.args]
        return self.call_value(f, args, e)

    def call_value(self, f, args, e):
        if isinstance(f, Builtin):
            lo, hi = f.arity if isinstance(f.arity, tuple) else (f.arity, f.arity)
            if not lo <= len(args) <= hi:
                want = f"{lo}" if lo == hi else f"{lo} to {hi}"
                raise self.err(e, f"'{f.name}' expects {want} argument(s), got {len(args)}")
            try: return f.fn(args)
            except AbuyaError as ce: raise self.err(e, ce.msg)
        if isinstance(f, BoundMethod): return self.invoke(f.fn, [f.inst] + args, e)
        if isinstance(f, ClassObj):
            inst = Instance(f); init = f.find("init")
            if init is not None: self.invoke(init, [inst] + args, e)
            elif args: raise self.err(e, f"class '{f.name}' has no 'init' method but got {len(args)} argument(s)")
            return inst
        if not isinstance(f, Function): raise self.err(e, f"cannot call a value of type {tname(f)}")
        return self.invoke(f, args, e)

    def invoke(self, f, args, e):
        d = f.d; lo, hi = sum(1 for x in d.defaults if x is None), len(d.params)
        if not lo <= len(args) <= hi:
            want = f"{lo}" if lo == hi else f"{lo} to {hi}"
            raise self.err(e, f"function '{d.name}' expects {want} argument(s), got {len(args)}")
        if self.depth >= MAX_DEPTH: raise self.err(e, "stack overflow (call depth exceeded)")
        local = Env(f.env); self.hoist(d.body, local)
        for i, p in enumerate(d.params):
            local.vars[p] = (args[i] if i < len(args) else self.eval(d.defaults[i], local), False)
        self.depth += 1; self.stack.append((d.name, e.line))
        try:
            for s in d.body: self.exec(s, local)
        except ReturnSig as r: return r.v
        finally: self.depth -= 1; self.stack.pop()
        return None

    def binary(self, e, env):
        op = e.op
        if op in ("and", "or"):
            l = self.eval(e.left, env)
            if not isinstance(l, bool): raise self.err(e, f"logical operator needs bool, got {tname(l)}")
            if (op == "and" and not l) or (op == "or" and l): return l
            r = self.eval(e.right, env)
            if not isinstance(r, bool): raise self.err(e, f"logical operator needs bool, got {tname(r)}")
            return r
        l, r = self.eval(e.left, env), self.eval(e.right, env)
        return self.apply(e, op, l, r)

    def apply(self, e, op, l, r):
        if op in ("==", "!="):
            eq = (isinstance(l, bool) == isinstance(r, bool)) and not isinstance(l, Function) and l == r
            return eq if op == "==" else not eq
        if op in ("<", ">", "<=", ">="):
            if not ((isnum(l) and isnum(r)) or (isinstance(l, str) and isinstance(r, str))):
                raise self.err(e, f"cannot compare {tname(l)} with {tname(r)}")
            return {"<": l < r, ">": l > r, "<=": l <= r, ">=": l >= r}[op]
        if op == "+" and isinstance(l, str) and isinstance(r, str): return l + r
        if op == "+" and isinstance(l, list) and isinstance(r, list): return l + r
        if op == "+" and isinstance(l, tuple) and isinstance(r, tuple): return l + r
        if isinstance(l, CSet) and isinstance(r, CSet) and op in ("+", "-", "*"):
            if op == "+": return CSet(list(l) + list(r))
            if op == "-": return CSet(x for x in l if x not in r)
            return CSet(x for x in l if x in r)
        if op == "*" and ((isinstance(l, str) and isinstance(r, int) and not isinstance(r, bool))
                          or (isinstance(r, str) and isinstance(l, int) and not isinstance(l, bool))):
            s, n = (l, r) if isinstance(l, str) else (r, l)
            return s * max(n, 0)
        if not (isnum(l) and isnum(r)):
            raise self.err(e, f"unsupported operands for '{op}': {tname(l)} and {tname(r)}")
        if op in ("/", "//", "%") and r == 0: raise self.err(e, "division by zero")
        if op == "+": return self.chk(e, l + r)
        if op == "-": return self.chk(e, l - r)
        if op == "*": return self.chk(e, l * r)
        if op == "/": return l / r
        if op in ("//", "%"):
            if not (isinstance(l, int) and isinstance(r, int)):
                raise self.err(e, f"'{op}' requires int operands")
            return self.chk(e, l // r if op == "//" else l % r)
