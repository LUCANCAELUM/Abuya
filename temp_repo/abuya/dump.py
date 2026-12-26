"""Language-neutral JSON dumps of tokens and AST. These are the golden contract a Rust (or any) port must reproduce."""
import dataclasses
from .lexer import tokenize
from .parser import parse

def dump_tokens(src): return [[t.type, t.value, t.line, t.col] for t in tokenize(src)]

def node(x):
    if dataclasses.is_dataclass(x):
        d = {"type": type(x).__name__}
        for f in dataclasses.fields(x): d[f.name] = node(getattr(x, f.name))
        return d
    if isinstance(x, (list, tuple)): return [node(i) for i in x]
    return x

def dump_ast(src): return node(parse(tokenize(src)))
