from dataclasses import dataclass, field
from typing import Any, List, Optional

@dataclass
class Node:
    line: int = field(default=0, kw_only=True)
    col: int = field(default=0, kw_only=True)

@dataclass
class Program(Node): body: List[Any]
@dataclass
class Let(Node): name: str; value: Any; const: bool = False
@dataclass
class Assign(Node): name: str; value: Any
@dataclass
class Print(Node): args: List[Any]
@dataclass
class If(Node): cond: Any; then: List[Any]; orelse: Optional[List[Any]]
@dataclass
class While(Node): cond: Any; body: List[Any]
@dataclass
class Repeat(Node): count: Any; body: List[Any]
@dataclass
class FuncDef(Node): name: str; params: List[str]; body: List[Any]; defaults: Optional[List[Any]] = None
@dataclass
class Return(Node): value: Optional[Any]
@dataclass
class Break(Node): pass
@dataclass
class Continue(Node): pass
@dataclass
class ExprStmt(Node): expr: Any
@dataclass
class Num(Node): value: Any
@dataclass
class Str(Node): value: str
@dataclass
class Bool(Node): value: bool
@dataclass
class Null(Node): pass
@dataclass
class Name(Node): name: str
@dataclass
class Unary(Node): op: str; operand: Any
@dataclass
class Binary(Node): op: str; left: Any; right: Any
@dataclass
class Call(Node): callee: Any; args: List[Any]
@dataclass
class ListLit(Node): items: List[Any]
@dataclass
class Index(Node): target: Any; index: Any
@dataclass
class IndexAssign(Node): target: Any; index: Any; value: Any
@dataclass
class For(Node): var: str; iterable: Any; body: List[Any]
@dataclass
class Try(Node): body: List[Any]; var: Optional[str]; handler: Optional[List[Any]]; final: Optional[List[Any]] = None
@dataclass
class Throw(Node): value: Any
@dataclass
class Import(Node): path: str; alias: str
@dataclass
class MapLit(Node): pairs: List[Any]
@dataclass
class Member(Node): target: Any; name: str
@dataclass
class TupleLit(Node): items: List[Any]
@dataclass
class SetLit(Node): items: List[Any]
@dataclass
class MemberAssign(Node): target: Any; name: str; value: Any
@dataclass
class ClassDef(Node): name: str; base: Optional[Any]; methods: List[Any]; ifaces: List[Any] = field(default_factory=list)
@dataclass
class PLit(Node): value: Any
@dataclass
class PBind(Node): name: Optional[str]
@dataclass
class PSeq(Node): kind: str; items: List[Any]
@dataclass
class POr(Node): alts: List[Any]
@dataclass
class Match(Node): subject: Any; cases: List[Any]
@dataclass
class InterfaceDef(Node): name: str; methods: List[Any]
