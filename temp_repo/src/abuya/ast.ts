import type { EffectAnnotation, EffectToken } from "./lang/ast.js";
import type { EffectKind } from "./lang/spec.js";

export type { EffectAnnotation, EffectKind, EffectToken };

export function makeLegacyEffectAnnotation(
  effects: EffectKind[],
  explicit: boolean,
  line: number,
  col: number,
): EffectAnnotation {
  const unique: EffectKind[] = [];
  for (const e of effects) {
    if (!unique.includes(e)) unique.push(e);
  }
  return {
    effects: unique,
    tokens: unique.map((e) => `!{${e}}` as EffectToken),
    explicit,
    span: {
      byteStart: 0,
      byteEnd: 0,
      scalarStart: 0,
      scalarEnd: 0,
      graphemeStart: 0,
      graphemeEnd: 0,
      line,
      col,
    },
  };
}

export interface Pos {
  line: number;
  col: number;
  file?: "main" | "tests";
}

export type Stmt =
  | Program
  | Let
  | Assign
  | Print
  | If
  | While
  | Repeat
  | FuncDef
  | Return
  | Break
  | Continue
  | ExprStmt
  | IndexAssign
  | For
  | Try
  | Throw
  | Import
  | MemberAssign
  | ClassDef
  | Match
  | InterfaceDef
  | Yield
  | SeqBlock;

export type Expr =
  | Num
  | Str
  | Bool
  | Null
  | Name
  | Unary
  | Binary
  | Call
  | ListLit
  | Index
  | MapLit
  | Member
  | TupleLit
  | SetLit
  | Await;

export type Pattern = PLit | PBind | PSeq | POr;

export interface Program extends Pos { kind: "Program"; body: Stmt[] }
export interface Let extends Pos {
  kind: "Let";
  name: string;
  value: Expr;
  const: boolean;
  typeAnn?: string | null;
}
export interface Assign extends Pos { kind: "Assign"; name: string; value: Expr }
export interface Print extends Pos { kind: "Print"; args: Expr[] }
export interface If extends Pos { kind: "If"; cond: Expr; then: Stmt[]; orelse: Stmt[] | null }
export interface While extends Pos { kind: "While"; cond: Expr; body: Stmt[] }
export interface Repeat extends Pos { kind: "Repeat"; count: Expr; body: Stmt[] }
export interface FuncDef extends Pos {
  kind: "FuncDef";
  name: string;
  params: string[];
  body: Stmt[];
  defaults: (Expr | null)[];
  typeParams?: string[];
  paramTypes?: (string | null)[];
  returnType?: string | null;
  async?: boolean;
  effectAnnotation: EffectAnnotation;
}
export interface Return extends Pos { kind: "Return"; value: Expr | null }
export interface Break extends Pos { kind: "Break" }
export interface Continue extends Pos { kind: "Continue" }
export interface ExprStmt extends Pos { kind: "ExprStmt"; expr: Expr }
export interface Num extends Pos { kind: "Num"; value: bigint | number }
export interface Str extends Pos { kind: "Str"; value: string }
export interface Bool extends Pos { kind: "Bool"; value: boolean }
export interface Null extends Pos { kind: "Null" }
export interface Name extends Pos { kind: "Name"; name: string }
export interface Unary extends Pos { kind: "Unary"; op: string; operand: Expr }
export interface Binary extends Pos { kind: "Binary"; op: string; left: Expr; right: Expr }
export interface Call extends Pos { kind: "Call"; callee: Expr; args: Expr[] }
export interface ListLit extends Pos { kind: "ListLit"; items: Expr[] }
export interface Index extends Pos { kind: "Index"; target: Expr; index: Expr }
export interface IndexAssign extends Pos { kind: "IndexAssign"; target: Expr; index: Expr; value: Expr }
export interface For extends Pos { kind: "For"; var: string; iterable: Expr; body: Stmt[] }
export interface Try extends Pos {
  kind: "Try";
  body: Stmt[];
  var: string | null;
  handler: Stmt[] | null;
  final: Stmt[] | null;
}
export interface Throw extends Pos { kind: "Throw"; value: Expr }
export interface Import extends Pos { kind: "Import"; path: string; alias: string }
export interface MapLit extends Pos { kind: "MapLit"; pairs: [Expr, Expr][] }
export interface Member extends Pos { kind: "Member"; target: Expr; name: string }
export interface TupleLit extends Pos { kind: "TupleLit"; items: Expr[] }
export interface SetLit extends Pos { kind: "SetLit"; items: Expr[] }
export interface Await extends Pos { kind: "Await"; expr: Expr }
export interface MemberAssign extends Pos { kind: "MemberAssign"; target: Expr; name: string; value: Expr }
export interface ClassDef extends Pos {
  kind: "ClassDef";
  name: string;
  base: Name | null;
  methods: FuncDef[];
  ifaces: Name[];
  typeParams?: string[];
}
export interface PLit extends Pos { kind: "PLit"; value: bigint | number | string | boolean | null }
export interface PBind extends Pos { kind: "PBind"; name: string | null }
export interface PSeq extends Pos { kind: "PSeq"; seqKind: "list" | "tuple"; items: Pattern[] }
export interface POr extends Pos { kind: "POr"; alts: Pattern[] }
export interface Match extends Pos { kind: "Match"; subject: Expr; cases: [Pattern, Stmt[]][] }
export interface InterfaceDef extends Pos { kind: "InterfaceDef"; name: string; methods: [string, number][] }
export interface Yield extends Pos { kind: "Yield"; value: Expr | null }
export interface SeqBlock extends Pos {
  kind: "SeqBlock";
  label: string | null;
  body: Stmt[];
  effectAnnotation: EffectAnnotation;
}
