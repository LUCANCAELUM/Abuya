import type { OwnershipMarker, SourceSpan } from "./lexer.js";
import type { EffectKind } from "./spec.js";

export type EffectToken = `!{${EffectKind}}`;

export interface EffectAnnotation {
  effects: EffectKind[];
  tokens: EffectToken[];
  explicit: boolean;
  span: SourceSpan;
}

export function createEffectAnnotation(
  effects: EffectKind[],
  explicit: boolean,
  span: SourceSpan,
): EffectAnnotation {
  const unique: EffectKind[] = [];
  for (const eff of effects) {
    if (!unique.includes(eff)) {
      unique.push(eff);
    }
  }
  return {
    effects: unique,
    tokens: unique.map((e) => `!{${e}}` as EffectToken),
    explicit,
    span,
  };
}

export interface TypeExpr {
  name: string;
  genericArgs: TypeExpr[];
  ownership: OwnershipMarker | null;
}

export interface ParamDecl {
  ownership: OwnershipMarker | null;
  name: string;
  ty: TypeExpr;
  span: SourceSpan;
}

export interface TypeVariantDecl {
  name: string;
  fields: TypeExpr[];
  span: SourceSpan;
}

export type PatternNode =
  | { kind: "Wildcard"; span: SourceSpan }
  | { kind: "Ident"; name: string; span: SourceSpan }
  | { kind: "IntLit"; value: bigint; span: SourceSpan }
  | { kind: "StrLit"; value: string; span: SourceSpan }
  | { kind: "BoolLit"; value: boolean; span: SourceSpan }
  | { kind: "Ctor"; name: string; args: PatternNode[]; span: SourceSpan };

export interface PatternArm {
  pattern: PatternNode;
  guard: ExprNode | null;
  body: ExprNode;
  span: SourceSpan;
}

export type ExprNode =
  | { kind: "Int"; value: bigint; span: SourceSpan }
  | { kind: "Float"; value: number; span: SourceSpan }
  | { kind: "Str"; value: string; span: SourceSpan }
  | { kind: "Bool"; value: boolean; span: SourceSpan }
  | { kind: "Ident"; name: string; span: SourceSpan }
  | { kind: "Array"; items: ExprNode[]; span: SourceSpan }
  | { kind: "Unary"; op: "-" | "not"; expr: ExprNode; span: SourceSpan }
  | { kind: "Morph"; marker: OwnershipMarker; expr: ExprNode; span: SourceSpan }
  | { kind: "Binary"; op: string; left: ExprNode; right: ExprNode; span: SourceSpan }
  | { kind: "Assign"; op: string; target: ExprNode; value: ExprNode; span: SourceSpan }
  | { kind: "Pipe"; left: ExprNode; right: ExprNode; span: SourceSpan }
  | { kind: "Call"; callee: ExprNode; args: ExprNode[]; span: SourceSpan }
  | { kind: "Field"; target: ExprNode; field: string; span: SourceSpan }
  | { kind: "Index"; target: ExprNode; index: ExprNode; span: SourceSpan }
  | { kind: "Match"; subject: ExprNode; arms: PatternArm[]; span: SourceSpan }
  | { kind: "ResultOk"; value: ExprNode; span: SourceSpan }
  | { kind: "ResultErr"; value: ExprNode; span: SourceSpan };

export interface BlockNode {
  kind: "Block";
  effectAnnotation: EffectAnnotation;
  stmts: StmtNode[];
  span: SourceSpan;
}

export type StmtNode =
  | {
      kind: "Binding";
      ownership: OwnershipMarker | null;
      name: string;
      ty: TypeExpr | null;
      value: ExprNode;
      span: SourceSpan;
    }
  | { kind: "AssignStmt"; op: string; target: ExprNode; value: ExprNode; span: SourceSpan }
  | { kind: "Conditional"; cond: ExprNode; thenBlock: StmtNode[]; elseBlock: StmtNode[] | null; span: SourceSpan }
  | { kind: "While"; cond: ExprNode; body: StmtNode[]; span: SourceSpan }
  | { kind: "For"; variable: string; iterable: ExprNode; body: StmtNode[]; span: SourceSpan }
  | { kind: "Repeat"; count: ExprNode; body: StmtNode[]; span: SourceSpan }
  | { kind: "Return"; value: ExprNode | null; span: SourceSpan }
  | { kind: "Yield"; value: ExprNode; span: SourceSpan }
  | { kind: "Break"; span: SourceSpan }
  | { kind: "Continue"; span: SourceSpan }
  | { kind: "ExprStmt"; expr: ExprNode; span: SourceSpan }
  | BlockNode;

export interface FuncDeclNode {
  kind: "FuncDecl";
  name: string;
  params: ParamDecl[];
  returnType: TypeExpr | null;
  effects: EffectKind[];
  effectAnnotation: EffectAnnotation;
  body: StmtNode[];
  isCoroutine: boolean;
  span: SourceSpan;
}

export type ModuleItem =
  | { kind: "Import"; path: string[]; alias: string | null; span: SourceSpan }
  | { kind: "TypeDecl"; name: string; typeParams: string[]; variants: TypeVariantDecl[]; span: SourceSpan }
  | FuncDeclNode
  | { kind: "Stmt"; stmt: StmtNode };

export interface ProgramAst {
  items: ModuleItem[];
}
